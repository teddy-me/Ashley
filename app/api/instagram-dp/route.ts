import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { getPlatformConfigsCached, recordDownloadEvent } from '@/lib/cms-store';
import { buildSignedDownloadProxyUrl } from '@/lib/download-token';
import { checkRateLimit } from '@/lib/rate-limit';
import { getYtdlpBackendUrl } from '@/lib/ytdlp-backend';
import { checkPageApiAvailability } from '@/lib/page-visibility-guard';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const DP_CACHE_TTL_MS = 10 * 60 * 1000;
const DP_CACHE_MAX_SIZE = 500;
const DEFAULT_AVATAR_MARKERS = [
  '/rsrc.php/',
  '/static/images/',
  'instagram_logo',
  '44884218_345707102825519',
  '464760996_1254146839119862',
  'default_profile',
  'anonymous_profile',
  'ig_cache_key=anonymous',
];

interface CachedDpProfile {
  username: string;
  fullName: string;
  bio: string;
  isPrivate: boolean;
  isVerified: boolean;
  imageUrl: string;
  streamUrl: string;
  format?: string;
  width?: number;
  height?: number;
  followerCount?: number;
  followingCount?: number;
  mediaCount?: number;
}

const dpCache = new Map<string, { value: CachedDpProfile; expiresAt: number }>();

function getCachedDpProfile(cacheKey: string): CachedDpProfile | null {
  const entry = dpCache.get(cacheKey);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    dpCache.delete(cacheKey);
    return null;
  }
  return entry.value;
}

function setCachedDpProfile(cacheKey: string, value: CachedDpProfile): void {
  const now = Date.now();
  if (dpCache.size >= DP_CACHE_MAX_SIZE) {
    for (const [key, entry] of dpCache.entries()) {
      if (entry.expiresAt <= now) {
        dpCache.delete(key);
      }
    }
    while (dpCache.size >= DP_CACHE_MAX_SIZE) {
      const oldestKey = dpCache.keys().next().value;
      if (oldestKey === undefined) break;
      dpCache.delete(oldestKey);
    }
  }
  dpCache.set(cacheKey, { value, expiresAt: now + DP_CACHE_TTL_MS });
}

function buildDpSuccessPayload(profile: CachedDpProfile, cached: boolean) {
  const ext = inferImageExt(profile.imageUrl, profile.format);
  const fileBase = sanitizeFileBase(profile.username);
  const filename = `${fileBase}_instagram_dp_hd.${ext}`;
  const targetUrl = profile.streamUrl || profile.imageUrl;
  // Always re-sign preview & download URLs so cached responses never serve expired tokens
  const previewUrl = buildSignedDownloadProxyUrl(targetUrl, filename, true);
  const downloadUrl = buildSignedDownloadProxyUrl(targetUrl, filename, false);

  return {
    success: true,
    ...(cached ? { cached: true } : {}),
    data: {
      username: profile.username,
      fullName: profile.fullName,
      bio: profile.bio,
      isPrivate: profile.isPrivate,
      isVerified: profile.isVerified,
      profileUrl: `https://www.instagram.com/${encodeURIComponent(profile.username)}/`,
      privacyNotice: profile.isPrivate
        ? 'This account is private. Only the public profile picture is available.'
        : undefined,
      ...(profile.followerCount !== undefined ? { followerCount: profile.followerCount } : {}),
      ...(profile.followingCount !== undefined ? { followingCount: profile.followingCount } : {}),
      ...(profile.mediaCount !== undefined ? { mediaCount: profile.mediaCount } : {}),
      previewUrl,
      downloadUrl,
      filename,
      format: ext.toUpperCase(),
      ...(profile.width ? { width: profile.width } : {}),
      ...(profile.height ? { height: profile.height } : {}),
    },
  };
}

function parseOptionalCount(val: unknown): number | undefined {
  return typeof val === 'number' && Number.isFinite(val) && val >= 0
    ? Math.floor(val)
    : undefined;
}

function parseOptionalDimension(val: unknown): number | undefined {
  return typeof val === 'number' && Number.isFinite(val) && val > 0
    ? Math.round(val)
    : undefined;
}

const RESERVED_IG_PATHS = new Set([
  'p',
  'reel',
  'reels',
  'tv',
  'stories',
  'story',
  's',
  'explore',
  'accounts',
  'direct',
  'about',
  'legal',
  'developer',
  'developers',
  'help',
  'privacy',
  'terms',
  'press',
  'api',
  'graphql',
  'directory',
  'download',
  'challenge',
  'emails',
  'web',
  'nametag',
  'ar',
  'topics',
  'audio',
]);

function sanitizeHeaderValue(raw: string, maxLen: number = 400): string {
  return raw.replace(/[\r\n]+/g, ' ').trim().slice(0, maxLen);
}

function isAllowedInstagramHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.+$/, '');
  return (
    host === 'instagram.com' ||
    host.endsWith('.instagram.com') ||
    host === 'instagr.am' ||
    host.endsWith('.instagr.am')
  );
}

function isValidRealInstagramDpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
      return false;
    }
    const host = parsed.hostname.toLowerCase().replace(/\.+$/, '');
    if (host === 'static.cdninstagram.com' || host.endsWith('.static.cdninstagram.com')) {
      return false;
    }
    const allowedHost =
      host === 'cdninstagram.com' ||
      host.endsWith('.cdninstagram.com') ||
      host === 'fbcdn.net' ||
      host.endsWith('.fbcdn.net');
    if (!allowedHost) return false;
    const lowerUrl = rawUrl.toLowerCase();
    if (DEFAULT_AVATAR_MARKERS.some((marker) => lowerUrl.includes(marker))) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function resolveSafeBackendProxyUrl(
  backendBaseUrl: string,
  proxyPath: unknown
): string | null {
  if (typeof proxyPath !== 'string') return null;
  const trimmed = proxyPath.trim();
  if (!trimmed.startsWith('/api/proxy?') || trimmed.includes('..') || /[\r\n]/.test(trimmed)) {
    return null;
  }
  try {
    const combined = new URL(trimmed, `${backendBaseUrl}/`);
    const base = new URL(backendBaseUrl);
    if (combined.origin !== base.origin || combined.pathname !== '/api/proxy') {
      return null;
    }
    if (!combined.searchParams.get('token')) {
      return null;
    }
    return combined.toString();
  } catch {
    return null;
  }
}

function isValidInstagramUsername(username: string): boolean {
  if (!username || username.length < 1 || username.length > 30) return false;
  if (!/^[A-Za-z0-9._]+$/.test(username)) return false;
  if (username.includes('..') || username === '.') return false;
  if (RESERVED_IG_PATHS.has(username.toLowerCase())) return false;
  return true;
}

function extractInstagramUsername(rawInput: string): {
  username?: string;
  error?: string;
  errorCode?: string;
} {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return {
      error: 'Please enter an Instagram username or profile URL.',
      errorCode: 'IG_DP_INVALID_INPUT',
    };
  }

  // Case 1: Full URL or domain-only URL (e.g. instagram.com/cristiano)
  const looksLikeUrl =
    /^https?:\/\//i.test(trimmed) ||
    /^(?:www\.|m\.)?(?:instagram\.com|instagr\.am)\//i.test(trimmed);

  if (looksLikeUrl) {
    const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    let parsed: URL;
    try {
      parsed = new URL(withProto);
    } catch {
      return {
        error: 'Please enter a valid Instagram profile URL (e.g. https://instagram.com/username).',
        errorCode: 'IG_DP_INVALID_INPUT',
      };
    }

    if (parsed.username || parsed.password || !isAllowedInstagramHost(parsed.hostname)) {
      return {
        error: 'Only Instagram profile URLs (instagram.com/username) or usernames are supported.',
        errorCode: 'IG_DP_INVALID_INPUT',
      };
    }

    const segments = parsed.pathname.split('/').filter(Boolean);
    if (segments.length === 0) {
      return {
        error: 'The URL does not contain an Instagram username. Paste a profile URL like instagram.com/username.',
        errorCode: 'IG_DP_INVALID_INPUT',
      };
    }

    const firstSeg = segments[0].replace(/^@/, '').trim();
    if (RESERVED_IG_PATHS.has(firstSeg.toLowerCase())) {
      return {
        error: 'That looks like a post, Reel, or Story link. Please enter an Instagram username or profile URL instead.',
        errorCode: 'IG_DP_INVALID_INPUT',
      };
    }

    if (!isValidInstagramUsername(firstSeg)) {
      return {
        error: 'Could not extract a valid Instagram username from that URL.',
        errorCode: 'IG_DP_INVALID_INPUT',
      };
    }

    return { username: firstSeg };
  }

  // Case 2: Plain username (with optional leading @ and trailing slash/whitespace)
  const cleaned = trimmed.replace(/^@+/, '').replace(/\/+$/, '').trim();
  if (!isValidInstagramUsername(cleaned)) {
    return {
      error: 'Please enter a valid Instagram username (letters, numbers, dots, underscores) or profile URL.',
      errorCode: 'IG_DP_INVALID_INPUT',
    };
  }

  return { username: cleaned };
}

function inferImageExt(urlStr: string, explicitFormat?: string): string {
  if (explicitFormat) {
    const fmt = explicitFormat.trim().toLowerCase();
    if (fmt === 'png' || fmt === 'webp' || fmt === 'avif' || fmt === 'jpg') return fmt;
    if (fmt === 'jpeg') return 'jpg';
  }
  try {
    const pathname = new URL(urlStr).pathname.toLowerCase();
    if (pathname.endsWith('.png')) return 'png';
    if (pathname.endsWith('.webp')) return 'webp';
    if (pathname.endsWith('.avif')) return 'avif';
    if (pathname.endsWith('.jpeg')) return 'jpg';
  } catch {
    // default jpg
  }
  return 'jpg';
}

function sanitizeFileBase(text: string): string {
  const cleaned = text
    .replace(/[^\w.\-]+/g, '_')
    .replace(/^[_\.]+|[_\.]+$/g, '')
    .slice(0, 36);
  return cleaned || 'instagram_user';
}

export async function POST(req: NextRequest) {
  const blocked = await checkPageApiAvailability('instagram-dp-downloader');
  if (blocked) return blocked;

  const minRl = checkRateLimit(req, 'ig-dp-min', 30, 60_000);
  if (!minRl.allowed) {
    return NextResponse.json(
      {
        success: false,
        error: 'Too many requests. Please wait a minute and try again.',
        errorCode: 'IG_RATE_LIMITED',
      },
      { status: 429, headers: { 'Retry-After': String(minRl.retryAfterSeconds) } }
    );
  }
  const hourRl = checkRateLimit(req, 'ig-dp-hr', 150, 3_600_000);
  if (!hourRl.allowed) {
    return NextResponse.json(
      {
        success: false,
        error: 'Hourly request limit reached. Please try again later.',
        errorCode: 'IG_RATE_LIMITED',
      },
      { status: 429, headers: { 'Retry-After': String(hourRl.retryAfterSeconds) } }
    );
  }

  try {
    const body = await req.json().catch(() => null);
    const rawInput =
      typeof body?.input === 'string'
        ? body.input
        : typeof body?.url === 'string'
        ? body.url
        : typeof body?.username === 'string'
        ? body.username
        : '';
    const locale = typeof body?.locale === 'string' ? body.locale : 'en';

    if (!rawInput.trim()) {
      return NextResponse.json(
        {
          success: false,
          error: 'Please enter an Instagram username or profile URL.',
          errorCode: 'IG_DP_INVALID_INPUT',
        },
        { status: 400 }
      );
    }

    if (rawInput.length > 512) {
      return NextResponse.json(
        {
          success: false,
          error: 'Input exceeds the maximum allowed length.',
          errorCode: 'IG_DP_INVALID_INPUT',
        },
        { status: 400 }
      );
    }

    const extracted = extractInstagramUsername(rawInput);
    if (!extracted.username) {
      return NextResponse.json(
        {
          success: false,
          error: extracted.error || 'Please enter a valid Instagram username or profile URL.',
          errorCode: extracted.errorCode || 'IG_DP_INVALID_INPUT',
        },
        { status: 400 }
      );
    }

    const username = extracted.username;
    const profileUrl = `https://www.instagram.com/${encodeURIComponent(username)}/`;

    // Load existing Instagram platform configuration & session cookies from CMS
    const platformConfigs = await getPlatformConfigsCached();
    const igCfg = platformConfigs.find((p) => p.platform === 'instagram');
    if (igCfg && !igCfg.isEnabled) {
      const pauseReason =
        igCfg.statusNote?.trim() || 'Instagram downloads are temporarily paused for maintenance.';
      await recordDownloadEvent({
        platform: 'instagram',
        videoUrl: profileUrl,
        status: 'FAILED',
        errorMessage: pauseReason,
        errorCode: 'PLATFORM_DISABLED',
        locale,
      });
      return NextResponse.json(
        { success: false, error: pauseReason, errorCode: 'PLATFORM_DISABLED' },
        { status: 503 }
      );
    }

    const rawCookies = igCfg?.cookies?.trim() || '';
    const configuredUa = igCfg?.userAgent?.trim() ? sanitizeHeaderValue(igCfg.userAgent) : '';
    const proxyUrl = igCfg?.proxyUrl?.trim() || '';

    // Scope cache key by cookies + proxy + UA so Admin settings updates take effect immediately
    const configFp = crypto
      .createHash('sha256')
      .update(`${rawCookies}\0${proxyUrl}\0${configuredUa}`)
      .digest('hex')
      .slice(0, 12);
    const cacheKey = `${username.toLowerCase()}:${configFp}`;

    // Always route through the Python VPS backend (no direct Vercel Instagram scraping)
    const backendBaseUrl = getYtdlpBackendUrl();
    if (!backendBaseUrl) {
      const errorMessage =
        'Instagram DP backend is not configured. Please set YTDLP_BACKEND_URL on the server.';
      await recordDownloadEvent({
        platform: 'instagram',
        videoUrl: profileUrl,
        status: 'FAILED',
        errorMessage,
        errorCode: 'IG_DP_BACKEND_NOT_CONFIGURED',
        locale,
      });
      return NextResponse.json(
        { success: false, error: errorMessage, errorCode: 'IG_DP_BACKEND_NOT_CONFIGURED' },
        { status: 503 }
      );
    }

    const cachedProfile = getCachedDpProfile(cacheKey);
    if (cachedProfile && isValidRealInstagramDpUrl(cachedProfile.imageUrl)) {
      await recordDownloadEvent({
        platform: 'instagram',
        videoUrl: profileUrl,
        status: 'SUCCESS',
        quality:
          cachedProfile.width && cachedProfile.height
            ? `${cachedProfile.width}x${cachedProfile.height} DP`
            : 'HD DP',
        locale,
      });
      return NextResponse.json(buildDpSuccessPayload(cachedProfile, true));
    }

    const backendController = new AbortController();
    const backendTimeout = setTimeout(() => backendController.abort(), 27000);
    try {
      const backendHeaders: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      const apiSecret = process.env.YTDLP_API_SECRET?.trim();
      if (apiSecret) {
        backendHeaders['X-API-Key'] = apiSecret;
      }

      const backendRes = await fetch(`${backendBaseUrl}/api/instagram-dp`, {
        method: 'POST',
        headers: backendHeaders,
        body: JSON.stringify({
          username,
          cookies: rawCookies,
          userAgent: configuredUa,
          proxyUrl,
        }),
        signal: backendController.signal,
        cache: 'no-store',
      });

      const backendJson = (await backendRes.json().catch(() => null)) as {
        success?: boolean;
        cached?: boolean;
        status?: number;
        errorCode?: string;
        error?: string;
        detail?: string;
        data?: {
          username?: unknown;
          fullName?: unknown;
          bio?: unknown;
          isPrivate?: unknown;
          isVerified?: unknown;
          imageUrl?: unknown;
          proxyPath?: unknown;
          format?: unknown;
          width?: unknown;
          height?: unknown;
          followerCount?: unknown;
          followingCount?: unknown;
          mediaCount?: unknown;
        };
      } | null;

      if (backendRes.ok && backendJson?.success === true && backendJson.data) {
        const d = backendJson.data;
        const rawImageUrl = typeof d.imageUrl === 'string' ? d.imageUrl.trim() : '';

        if (!isValidRealInstagramDpUrl(rawImageUrl)) {
          const errorMessage = `Instagram only returned a default placeholder avatar for "@${username}". Please verify the username or refresh the Instagram cookies and sticky proxy.`;
          await recordDownloadEvent({
            platform: 'instagram',
            videoUrl: profileUrl,
            status: 'FAILED',
            errorMessage,
            errorCode: 'IG_DP_NO_IMAGE',
            locale,
          });
          return NextResponse.json(
            { success: false, error: errorMessage, errorCode: 'IG_DP_NO_IMAGE' },
            { status: 404 }
          );
        }

        const safeProxyUrl = resolveSafeBackendProxyUrl(backendBaseUrl, d.proxyPath);
        const profile: CachedDpProfile = {
          username:
            typeof d.username === 'string' && d.username.trim() ? d.username.trim() : username,
          fullName: typeof d.fullName === 'string' ? d.fullName.trim() : '',
          bio: typeof d.bio === 'string' ? d.bio.trim() : '',
          isPrivate: Boolean(d.isPrivate),
          isVerified: Boolean(d.isVerified),
          imageUrl: rawImageUrl,
          streamUrl: safeProxyUrl || rawImageUrl,
          format: typeof d.format === 'string' ? d.format.trim() : undefined,
          width: parseOptionalDimension(d.width),
          height: parseOptionalDimension(d.height),
          followerCount: parseOptionalCount(d.followerCount),
          followingCount: parseOptionalCount(d.followingCount),
          mediaCount: parseOptionalCount(d.mediaCount),
        };
        setCachedDpProfile(cacheKey, profile);
        await recordDownloadEvent({
          platform: 'instagram',
          videoUrl: profileUrl,
          status: 'SUCCESS',
          quality:
            profile.width && profile.height ? `${profile.width}x${profile.height} DP` : 'HD DP',
          locale,
        });
        return NextResponse.json(buildDpSuccessPayload(profile, Boolean(backendJson.cached)));
      }

      const rawStatus = Number(backendJson?.status || backendRes.status);
      const status =
        Number.isInteger(rawStatus) && rawStatus >= 400 && rawStatus <= 599 ? rawStatus : 502;
      const errorCode =
        typeof backendJson?.errorCode === 'string' && backendJson.errorCode.trim()
          ? backendJson.errorCode.trim()
          : backendRes.status === 401
          ? 'IG_DP_BACKEND_AUTH_ERROR'
          : backendRes.status === 404
          ? 'IG_DP_BACKEND_ROUTE_MISSING'
          : 'IG_DP_FETCH_FAILED';
      const errorMessage =
        typeof backendJson?.error === 'string' && backendJson.error.trim()
          ? backendJson.error.trim()
          : typeof backendJson?.detail === 'string' && backendJson.detail.trim()
          ? backendJson.detail.trim()
          : backendRes.status === 401
          ? 'Backend API authentication failed. Please verify YTDLP_API_SECRET matches on both Vercel and the VPS.'
          : backendRes.status === 404
          ? 'Backend /api/instagram-dp endpoint was not found. Please deploy the latest ytdlp-backend/main.py to the VPS.'
          : 'Could not fetch this Instagram profile right now. Please check the VPS backend logs and try again.';

      await recordDownloadEvent({
        platform: 'instagram',
        videoUrl: profileUrl,
        status: 'FAILED',
        errorMessage,
        errorCode,
        locale,
      });
      return NextResponse.json({ success: false, error: errorMessage, errorCode }, { status });
    } catch (err: unknown) {
      const isAbort = err instanceof Error && err.name === 'AbortError';
      const errorCode = isAbort ? 'IG_DP_TIMEOUT' : 'IG_DP_BACKEND_UNREACHABLE';
      const errorMessage = isAbort
        ? 'Request timed out while fetching the Instagram profile picture from the backend. Please try again.'
        : 'Could not reach the Instagram DP backend server. Please verify the VPS is running and YTDLP_BACKEND_URL is correct.';
      await recordDownloadEvent({
        platform: 'instagram',
        videoUrl: profileUrl,
        status: 'FAILED',
        errorMessage,
        errorCode,
        locale,
      });
      return NextResponse.json(
        { success: false, error: errorMessage, errorCode },
        { status: isAbort ? 504 : 502 }
      );
    } finally {
      clearTimeout(backendTimeout);
    }
  } catch (err: unknown) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    const message = isAbort
      ? 'Request timed out while fetching the Instagram profile picture. Please try again.'
      : err instanceof Error
      ? err.message
      : 'Failed to fetch Instagram profile picture.';
    return NextResponse.json(
      {
        success: false,
        error: message,
        errorCode: isAbort ? 'IG_DP_TIMEOUT' : 'IG_DP_ERROR',
      },
      { status: isAbort ? 504 : 500 }
    );
  }
}
