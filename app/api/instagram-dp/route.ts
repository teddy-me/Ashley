import { NextRequest, NextResponse } from 'next/server';
import { getPlatformConfigsCached, recordDownloadEvent } from '@/lib/cms-store';
import { buildSignedDownloadProxyUrl } from '@/lib/download-token';
import { checkRateLimit } from '@/lib/rate-limit';
import { getYtdlpBackendUrl } from '@/lib/ytdlp-backend';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const IG_BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const IG_APP_ID = '936619743392459';
const MAX_REDIRECTS = 4;
const DP_CACHE_TTL_MS = 10 * 60 * 1000;
const DP_CACHE_MAX_SIZE = 500;

interface CachedDpProfile {
  username: string;
  fullName: string;
  bio: string;
  isPrivate: boolean;
  isVerified: boolean;
  imageUrl: string;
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
  const ext = inferImageExt(profile.imageUrl);
  const fileBase = sanitizeFileBase(profile.username);
  const filename = `${fileBase}_instagram_dp_hd.${ext}`;
  // Always re-sign preview & download URLs so cached responses never serve expired tokens
  const previewUrl = buildSignedDownloadProxyUrl(profile.imageUrl, filename, true);
  const downloadUrl = buildSignedDownloadProxyUrl(profile.imageUrl, filename, false);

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

interface CookieJar {
  map: Map<string, string>;
  header(): string;
  get(name: string): string;
}

function sanitizeHeaderValue(raw: string, maxLen: number = 400): string {
  return raw.replace(/[\r\n]+/g, ' ').trim().slice(0, maxLen);
}

function createCookieJar(rawCookies: string): CookieJar {
  const map = new Map<string, string>();

  if (rawCookies && rawCookies.trim()) {
    const lines = rawCookies.split(/\r?\n/);
    const looksNetscape =
      rawCookies.includes('# Netscape') ||
      lines.some((l) => {
        const t = l.trim();
        return t && !t.startsWith('#') && t.split('\t').length >= 7;
      });

    if (looksNetscape) {
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        const normalized = trimmed.startsWith('#HttpOnly_')
          ? trimmed.slice('#HttpOnly_'.length)
          : trimmed.startsWith('#')
          ? ''
          : trimmed;
        if (!normalized) continue;
        const parts = normalized.split('\t');
        if (parts.length >= 7) {
          const domain = parts[0].toLowerCase();
          if (domain.includes('instagram') || domain.includes('instagr.am')) {
            const name = sanitizeHeaderValue(parts[5], 128);
            const val = sanitizeHeaderValue(parts.slice(6).join('\t'), 2048);
            if (name && val && !/[;\s]/.test(name)) {
              map.set(name, val);
            }
          }
        }
      }
    } else {
      const cleaned = rawCookies.replace(/\r?\n/g, '; ');
      for (const pair of cleaned.split(';')) {
        const eqIdx = pair.indexOf('=');
        if (eqIdx <= 0) continue;
        const name = sanitizeHeaderValue(pair.slice(0, eqIdx), 128);
        const val = sanitizeHeaderValue(pair.slice(eqIdx + 1), 2048);
        if (name && val && !/^cookie$/i.test(name) && !/[;\s]/.test(name)) {
          map.set(name, val);
        }
      }
    }
  }

  return {
    map,
    header() {
      return Array.from(map.entries())
        .map(([k, v]) => `${k}=${v}`)
        .join('; ');
    },
    get(name: string) {
      return map.get(name) || '';
    },
  };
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

function isAllowedInstagramCdnUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
      return false;
    }
    const host = parsed.hostname.toLowerCase().replace(/\.+$/, '');
    return (
      host === 'cdninstagram.com' ||
      host.endsWith('.cdninstagram.com') ||
      host === 'fbcdn.net' ||
      host.endsWith('.fbcdn.net') ||
      host === 'instagram.com' ||
      host.endsWith('.instagram.com')
    );
  } catch {
    return false;
  }
}

function assertSafeInstagramUrl(urlStr: string): URL {
  const parsed = new URL(urlStr);
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Unsupported URL protocol.');
  }
  if (parsed.username || parsed.password || !isAllowedInstagramHost(parsed.hostname)) {
    throw new Error('Blocked non-Instagram URL target.');
  }
  return parsed;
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

function isLoginWallUrl(urlStr: string): boolean {
  return /\/accounts\/login/i.test(urlStr) || /\/challenge\//i.test(urlStr);
}

function responseLooksLikeLoginJson(json: unknown): boolean {
  if (!json || typeof json !== 'object') return false;
  const rec = json as Record<string, unknown>;
  const msg = String(rec.message || '').toLowerCase();
  const title = String(rec.error_title || '').toLowerCase();
  const status = String(rec.status || '').toLowerCase();
  return (
    msg.includes('login_required') ||
    msg.includes('checkpoint_required') ||
    msg.includes('useragent mismatch') ||
    msg.includes('please wait a few minutes') ||
    title.includes('logged out') ||
    (status === 'fail' && Boolean(rec.require_login))
  );
}

function inferImageExt(urlStr: string): string {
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

async function fetchProfileWithSafeRedirects(
  initialUrl: string,
  headers: Record<string, string>,
  signal: AbortSignal
): Promise<{ res: Response; finalUrl: string }> {
  let currentUrl = assertSafeInstagramUrl(initialUrl).toString();

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const res = await fetch(currentUrl, {
      method: 'GET',
      headers,
      redirect: 'manual',
      signal,
      cache: 'no-store',
    });

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      await res.body?.cancel().catch(() => {});
      if (!location || hop === MAX_REDIRECTS) {
        return {
          res,
          finalUrl: location ? new URL(location, currentUrl).toString() : currentUrl,
        };
      }
      const nextUrl = new URL(location, currentUrl).toString();
      if (isLoginWallUrl(nextUrl)) {
        return { res, finalUrl: nextUrl };
      }
      currentUrl = assertSafeInstagramUrl(nextUrl).toString();
      continue;
    }

    return { res, finalUrl: currentUrl };
  }

  throw new Error('Too many redirects from Instagram.');
}

interface IgProfilePicInfo {
  url: string;
  width?: number;
  height?: number;
}

interface IgWebProfileUser {
  id?: string;
  pk?: string | number;
  username?: string;
  full_name?: string;
  biography?: string;
  is_private?: boolean;
  is_verified?: boolean;
  profile_pic_url?: string;
  profile_pic_url_hd?: string;
  hd_profile_pic_url_info?: {
    url?: string;
    width?: number;
    height?: number;
  };
  hd_profile_pic_versions?: Array<{
    url?: string;
    width?: number;
    height?: number;
  }>;
  edge_followed_by?: { count?: number };
  follower_count?: number;
  edge_follow?: { count?: number };
  following_count?: number;
  edge_owner_to_timeline_media?: { count?: number };
  media_count?: number;
}

function pickBestHdProfilePic(user: IgWebProfileUser): IgProfilePicInfo | null {
  const candidates: IgProfilePicInfo[] = [];

  if (
    user.hd_profile_pic_url_info?.url &&
    typeof user.hd_profile_pic_url_info.url === 'string' &&
    isAllowedInstagramCdnUrl(user.hd_profile_pic_url_info.url)
  ) {
    candidates.push({
      url: user.hd_profile_pic_url_info.url,
      width: Number(user.hd_profile_pic_url_info.width) || undefined,
      height: Number(user.hd_profile_pic_url_info.height) || undefined,
    });
  }

  if (Array.isArray(user.hd_profile_pic_versions)) {
    const sortedVersions = [...user.hd_profile_pic_versions]
      .filter((v) => typeof v?.url === 'string' && isAllowedInstagramCdnUrl(v.url))
      .sort(
        (a, b) =>
          (Number(b.width) || 0) * (Number(b.height) || 0) -
          (Number(a.width) || 0) * (Number(a.height) || 0)
      );
    for (const v of sortedVersions) {
      candidates.push({
        url: v.url!,
        width: Number(v.width) || undefined,
        height: Number(v.height) || undefined,
      });
    }
  }

  if (
    typeof user.profile_pic_url_hd === 'string' &&
    isAllowedInstagramCdnUrl(user.profile_pic_url_hd)
  ) {
    candidates.push({ url: user.profile_pic_url_hd });
  }

  if (
    typeof user.profile_pic_url === 'string' &&
    isAllowedInstagramCdnUrl(user.profile_pic_url)
  ) {
    candidates.push({ url: user.profile_pic_url });
  }

  if (candidates.length === 0) return null;

  // Prefer the first candidate with explicit largest dimensions, otherwise keep priority order
  const withDims = candidates.filter((c) => c.width && c.height);
  if (withDims.length > 0) {
    withDims.sort((a, b) => (b.width || 0) * (b.height || 0) - (a.width || 0) * (a.height || 0));
    return withDims[0];
  }

  return candidates[0];
}

function buildProfileHeaders(
  cookieJar: CookieJar,
  userAgent: string,
  username: string
): Record<string, string> {
  const csrf = cookieJar.get('csrftoken');
  const cookieHeader = cookieJar.header();
  const headers: Record<string, string> = {
    'User-Agent': userAgent,
    'x-ig-app-id': IG_APP_ID,
    Accept: '*/*',
    'Accept-Language': 'en-US,en;q=0.9',
    'X-ASBD-ID': '129477',
    'X-Requested-With': 'XMLHttpRequest',
    Origin: 'https://www.instagram.com',
    Referer: `https://www.instagram.com/${encodeURIComponent(username)}/`,
    'Sec-Fetch-Dest': 'empty',
    'Sec-Fetch-Mode': 'cors',
    'Sec-Fetch-Site': 'same-origin',
  };

  if (cookieHeader) {
    headers['Cookie'] = cookieHeader;
  }
  if (csrf) {
    headers['X-CSRFToken'] = csrf;
  }

  return headers;
}

export async function POST(req: NextRequest) {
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

    const cacheKey = username.toLowerCase();
    const cachedProfile = getCachedDpProfile(cacheKey);
    if (cachedProfile) {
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

    const rawCookies = igCfg?.cookies?.trim() || '';
    const configuredUa = igCfg?.userAgent?.trim() ? sanitizeHeaderValue(igCfg.userAgent) : '';
    const proxyUrl = igCfg?.proxyUrl?.trim() || '';

    // Prefer the sticky residential proxy route on the backend (pure HTTP, zero yt-dlp)
    const backendBaseUrl = getYtdlpBackendUrl();
    if (backendBaseUrl) {
      const backendController = new AbortController();
      const backendTimeout = setTimeout(() => backendController.abort(), 18000);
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
          data?: {
            username?: unknown;
            fullName?: unknown;
            bio?: unknown;
            isPrivate?: unknown;
            isVerified?: unknown;
            imageUrl?: unknown;
            width?: unknown;
            height?: unknown;
            followerCount?: unknown;
            followingCount?: unknown;
            mediaCount?: unknown;
          };
        } | null;

        if (
          backendRes.ok &&
          backendJson?.success === true &&
          typeof backendJson.data?.imageUrl === 'string' &&
          isAllowedInstagramCdnUrl(backendJson.data.imageUrl)
        ) {
          const d = backendJson.data;
          const profile: CachedDpProfile = {
            username:
              typeof d.username === 'string' && d.username.trim() ? d.username.trim() : username,
            fullName: typeof d.fullName === 'string' ? d.fullName.trim() : '',
            bio: typeof d.bio === 'string' ? d.bio.trim() : '',
            isPrivate: Boolean(d.isPrivate),
            isVerified: Boolean(d.isVerified),
            imageUrl: d.imageUrl as string,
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

        if (
          backendJson?.success === false &&
          typeof backendJson.errorCode === 'string' &&
          backendJson.errorCode
        ) {
          const rawStatus = Number(backendJson.status);
          const status =
            Number.isInteger(rawStatus) && rawStatus >= 400 && rawStatus <= 599 ? rawStatus : 422;
          const errorMessage =
            typeof backendJson.error === 'string' && backendJson.error.trim()
              ? backendJson.error.trim()
              : 'Could not fetch this Instagram profile right now. Please try again.';
          await recordDownloadEvent({
            platform: 'instagram',
            videoUrl: profileUrl,
            status: 'FAILED',
            errorMessage,
            errorCode: backendJson.errorCode,
            locale,
          });
          return NextResponse.json(
            { success: false, error: errorMessage, errorCode: backendJson.errorCode },
            { status }
          );
        }
        // 404/401 without errorCode (route not yet deployed or key mismatch) falls through to direct HTTP
      } catch {
        // Network/timeout on backend falls through to direct HTTP fallback
      } finally {
        clearTimeout(backendTimeout);
      }
    }

    const userAgent = configuredUa || IG_BROWSER_UA;
    const cookieJar = createCookieJar(rawCookies);
    const hasSessionCookies = Boolean(cookieJar.get('sessionid'));
    const headers = buildProfileHeaders(cookieJar, userAgent, username);

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);

    try {
      const endpoints = [
        `https://www.instagram.com/api/v1/users/web_profile_info/?username=${encodeURIComponent(username)}`,
        `https://i.instagram.com/api/v1/users/web_profile_info/?username=${encodeURIComponent(username)}`,
      ];

      let userObj: IgWebProfileUser | null = null;
      let userNotFound = false;
      let loginRequired = false;
      let rateLimited = false;
      let lastStatus = 0;

      for (const endpoint of endpoints) {
        try {
          const { res, finalUrl } = await fetchProfileWithSafeRedirects(
            endpoint,
            headers,
            controller.signal
          );
          lastStatus = res.status;

          if (res.status === 404) {
            userNotFound = true;
            await res.body?.cancel().catch(() => {});
            break;
          }

          if (res.status === 429) {
            rateLimited = true;
            await res.body?.cancel().catch(() => {});
            continue;
          }

          if (isLoginWallUrl(finalUrl) || res.status === 401 || res.status === 403) {
            loginRequired = true;
            await res.body?.cancel().catch(() => {});
            continue;
          }

          const contentType = (res.headers.get('content-type') || '').toLowerCase();
          if (!res.ok) {
            await res.body?.cancel().catch(() => {});
            continue;
          }

          if (!contentType.includes('json')) {
            // Instagram frequently serves an HTML login wall with HTTP 200 when cookies expire
            loginRequired = true;
            await res.body?.cancel().catch(() => {});
            continue;
          }

          const json = (await res.json().catch(() => null)) as {
            data?: { user?: IgWebProfileUser | null };
            message?: string;
            status?: string;
            require_login?: boolean;
          } | null;

          if (!json) continue;

          if (responseLooksLikeLoginJson(json)) {
            loginRequired = true;
            continue;
          }

          if (json.data && 'user' in json.data) {
            if (!json.data.user) {
              userNotFound = true;
              break;
            }
            userObj = json.data.user;
            break;
          }
        } catch (err: unknown) {
          if (err instanceof Error && err.name === 'AbortError') {
            throw err;
          }
          // Try next direct HTTP endpoint
        }
      }

      clearTimeout(timeout);

      if (!userObj) {
        let errorCode = 'IG_DP_FETCH_FAILED';
        let errorMessage =
          'Could not fetch this Instagram profile right now. Please verify the username and try again.';
        let status = 502;

        if (userNotFound) {
          errorCode = 'IG_DP_USER_NOT_FOUND';
          errorMessage = `Instagram account "@${username}" was not found. Please check the username spelling and try again.`;
          status = 404;
        } else if (rateLimited) {
          errorCode = 'IG_RATE_LIMITED';
          errorMessage =
            'Instagram temporarily rate-limited requests from this server. Please wait a minute and try again.';
          status = 429;
        } else if (loginRequired && hasSessionCookies) {
          errorCode = 'IG_DP_COOKIES_EXPIRED';
          errorMessage =
            'Instagram rejected the configured session cookies (expired or verification required). Please refresh the Instagram cookies in Admin → Downloader settings.';
          status = 401;
        } else if (loginRequired) {
          errorCode = 'IG_DP_LOGIN_REQUIRED';
          errorMessage =
            'Instagram requires valid session cookies to fetch profile details. Please add Instagram cookies in Admin → Downloader settings.';
          status = 401;
        } else if (lastStatus === 0) {
          errorMessage = 'Could not connect to Instagram profile endpoint. Please try again shortly.';
        }

        await recordDownloadEvent({
          platform: 'instagram',
          videoUrl: profileUrl,
          status: 'FAILED',
          errorMessage,
          errorCode,
          locale,
        });

        return NextResponse.json({ success: false, error: errorMessage, errorCode }, { status });
      }

      const bestPic = pickBestHdProfilePic(userObj);
      const resolvedUsername =
        (typeof userObj.username === 'string' && userObj.username.trim()) || username;
      const isPrivate = Boolean(userObj.is_private);
      const isVerified = Boolean(userObj.is_verified);

      if (!bestPic) {
        const errorCode = isPrivate ? 'IG_DP_PRIVATE_ACCOUNT' : 'IG_DP_NO_IMAGE';
        const errorMessage = isPrivate
          ? `The account "@${resolvedUsername}" is private and Instagram did not return a downloadable profile picture.`
          : `No high-resolution profile picture was found for "@${resolvedUsername}".`;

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
          { status: isPrivate ? 403 : 404 }
        );
      }

      const profile: CachedDpProfile = {
        username: resolvedUsername,
        fullName: typeof userObj.full_name === 'string' ? userObj.full_name.trim() : '',
        bio: typeof userObj.biography === 'string' ? userObj.biography.trim() : '',
        isPrivate,
        isVerified,
        imageUrl: bestPic.url,
        width: parseOptionalDimension(bestPic.width),
        height: parseOptionalDimension(bestPic.height),
        followerCount:
          parseOptionalCount(userObj.edge_followed_by?.count) ??
          parseOptionalCount(userObj.follower_count),
        followingCount:
          parseOptionalCount(userObj.edge_follow?.count) ??
          parseOptionalCount(userObj.following_count),
        mediaCount:
          parseOptionalCount(userObj.edge_owner_to_timeline_media?.count) ??
          parseOptionalCount(userObj.media_count),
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

      return NextResponse.json(buildDpSuccessPayload(profile, false));
    } finally {
      clearTimeout(timeout);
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
