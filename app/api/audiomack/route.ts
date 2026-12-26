import { NextRequest, NextResponse } from 'next/server';
import { buildSignedDownloadProxyUrl } from '@/lib/download-token';
import { checkRateLimit } from '@/lib/rate-limit';
import { getYtdlpBackendUrl } from '@/lib/ytdlp-backend';
import { checkPageApiAvailability } from '@/lib/page-visibility-guard';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export interface AudiomackFormatOption {
  id: string;
  label: string;
  format: string;
  bitrate: number | null;
  size: string;
  playUrl: string;
  downloadUrl: string;
  isHighest: boolean;
  isMp3: boolean;
}

export interface AudiomackTrackResult {
  id: string;
  url: string;
  title: string;
  artist: string;
  featuring: string[];
  album: string;
  duration: string;
  durationSeconds: number;
  coverUrl: string;
  coverPreviewUrl: string;
  coverDownloadUrl: string;
  coverExt: string;
  coverWidth: number | null;
  coverHeight: number | null;
  playUrl: string;
  bestDownload: AudiomackFormatOption;
  formats: AudiomackFormatOption[];
}

export interface AudiomackResponseData {
  isCollection: boolean;
  collectionType: 'song' | 'album' | 'playlist';
  collectionTitle: string;
  primaryTrack: AudiomackTrackResult;
  tracks: AudiomackTrackResult[];
}

function extractHttpUrl(input: string): string {
  const trimmed = input.trim();
  const match = trimmed.match(/https?:\/\/[^\s"'<>]+/i);
  return match ? match[0] : trimmed;
}

function isAllowedAudiomackHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.+$/, '');
  return host === 'audiomack.com' || host.endsWith('.audiomack.com');
}

function sanitizeFileBase(input: string): string {
  const cleaned = input
    .replace(/[^\w.\- ]+/g, '_')
    .replace(/\s+/g, '_')
    .replace(/^[_\.]+|[_\.]+$/g, '')
    .slice(0, 60);
  return cleaned || 'audiomack_track';
}

function resolveSafeBackendPath(
  backendBaseUrl: string,
  rawPath: unknown,
  allowedPaths: ReadonlyArray<string>
): string | null {
  if (typeof rawPath !== 'string') return null;
  const trimmed = rawPath.trim();
  if (!trimmed || trimmed.includes('..') || /[\r\n]/.test(trimmed)) return null;
  const matchesAllowed = allowedPaths.some((prefix) => trimmed.startsWith(`${prefix}?`));
  if (!matchesAllowed) return null;

  try {
    const combined = new URL(trimmed, `${backendBaseUrl}/`);
    const base = new URL(backendBaseUrl);
    if (combined.origin !== base.origin) return null;
    if (!allowedPaths.includes(combined.pathname)) return null;
    if (!combined.searchParams.get('token')) return null;
    return combined.toString();
  } catch {
    return null;
  }
}

function signTrackPayload(
  rawTrack: Record<string, unknown>,
  backendBaseUrl: string
): AudiomackTrackResult | null {
  const title = typeof rawTrack.title === 'string' && rawTrack.title.trim()
    ? rawTrack.title.trim()
    : 'Audiomack Track';
  const artist = typeof rawTrack.artist === 'string' && rawTrack.artist.trim()
    ? rawTrack.artist.trim()
    : 'Unknown Artist';
  const featuring = Array.isArray(rawTrack.featuring)
    ? rawTrack.featuring.filter((f): f is string => typeof f === 'string' && f.trim().length > 0)
    : [];
  const album = typeof rawTrack.album === 'string' ? rawTrack.album.trim() : '';
  const duration = typeof rawTrack.duration === 'string' && rawTrack.duration.trim()
    ? rawTrack.duration.trim()
    : '00:00';
  const durationSeconds =
    typeof rawTrack.durationSeconds === 'number' && Number.isFinite(rawTrack.durationSeconds)
      ? Math.max(0, Math.round(rawTrack.durationSeconds))
      : 0;
  const trackUrl = typeof rawTrack.url === 'string' ? rawTrack.url.trim() : '';

  const coverExt =
    typeof rawTrack.coverExt === 'string' && ['JPG', 'JPEG', 'PNG', 'WEBP'].includes(rawTrack.coverExt.toUpperCase())
      ? rawTrack.coverExt.toUpperCase()
      : 'JPG';
  const fileBase = sanitizeFileBase(`${artist} - ${title}`);
  const coverFilename = `${fileBase}_cover.${coverExt.toLowerCase() === 'jpeg' ? 'jpg' : coverExt.toLowerCase()}`;

  const safeCoverProxy = resolveSafeBackendPath(backendBaseUrl, rawTrack.coverProxyPath, ['/api/proxy']);
  const safeCoverDl = resolveSafeBackendPath(backendBaseUrl, rawTrack.coverDownloadPath, ['/api/proxy']);
  const rawCoverUrl = typeof rawTrack.coverUrl === 'string' ? rawTrack.coverUrl.trim() : '';
  let validCoverUrl = '';
  if (rawCoverUrl) {
    try {
      const parsed = new URL(rawCoverUrl);
      if (parsed.protocol === 'https:' && !parsed.username && !parsed.password) {
        validCoverUrl = parsed.toString();
      }
    } catch {
      validCoverUrl = '';
    }
  }

  const coverPreviewSource = safeCoverProxy || validCoverUrl;
  const coverDownloadSource = safeCoverDl || safeCoverProxy || validCoverUrl;
  const coverPreviewUrl = coverPreviewSource
    ? buildSignedDownloadProxyUrl(coverPreviewSource, coverFilename, true)
    : '';
  const coverDownloadUrl = coverDownloadSource
    ? buildSignedDownloadProxyUrl(coverDownloadSource, coverFilename, false)
    : '';

  const rawFormats = Array.isArray(rawTrack.formats) ? rawTrack.formats : [];
  const signedFormats: AudiomackFormatOption[] = [];

  for (const item of rawFormats) {
    if (!item || typeof item !== 'object') continue;
    const f = item as Record<string, unknown>;
    const ext = typeof f.format === 'string' && f.format.trim() ? f.format.trim().toUpperCase() : 'MP3';
    const safeExt = /^[A-Z0-9]{2,5}$/.test(ext) ? ext : 'MP3';
    const bitrate =
      typeof f.bitrate === 'number' && Number.isFinite(f.bitrate) && f.bitrate > 0
        ? Math.round(f.bitrate)
        : null;
    const suffix = bitrate ? `${bitrate}kbps` : 'hd';
    const filename = `${fileBase}_${suffix}.${safeExt.toLowerCase()}`;

    const safePlayPath = resolveSafeBackendPath(backendBaseUrl, f.proxyPath, [
      '/api/proxy',
      '/api/audiomack-audio',
    ]);
    const safeDownloadPath = resolveSafeBackendPath(backendBaseUrl, f.downloadPath, [
      '/api/proxy',
      '/api/audiomack-audio',
    ]);

    if (!safePlayPath && !safeDownloadPath) continue;

    const playTarget = safePlayPath || safeDownloadPath!;
    const dlTarget = safeDownloadPath || safePlayPath!;

    signedFormats.push({
      id: typeof f.id === 'string' && f.id.trim() ? f.id.trim() : `fmt_${signedFormats.length}`,
      label: typeof f.label === 'string' && f.label.trim() ? f.label.trim() : `${safeExt} Audio`,
      format: safeExt,
      bitrate,
      size: typeof f.size === 'string' && f.size.trim() ? f.size.trim() : safeExt,
      playUrl: buildSignedDownloadProxyUrl(playTarget, filename, true),
      downloadUrl: buildSignedDownloadProxyUrl(dlTarget, filename, false),
      isHighest: Boolean(f.isHighest),
      isMp3: Boolean(f.isMp3 || safeExt === 'MP3'),
    });
  }

  if (signedFormats.length === 0) return null;

  const safeTopPlay = resolveSafeBackendPath(backendBaseUrl, rawTrack.playProxyPath, [
    '/api/proxy',
    '/api/audiomack-audio',
  ]);
  const playUrl = safeTopPlay
    ? buildSignedDownloadProxyUrl(
        safeTopPlay,
        `${fileBase}_preview.${signedFormats[0].format.toLowerCase()}`,
        true
      )
    : signedFormats[0].playUrl;

  const bestDownload = signedFormats.find((f) => f.isHighest) || signedFormats[0];

  return {
    id: typeof rawTrack.id === 'string' && rawTrack.id.trim() ? rawTrack.id.trim() : `am_${Date.now()}`,
    url: trackUrl,
    title,
    artist,
    featuring,
    album,
    duration,
    durationSeconds,
    coverUrl: validCoverUrl,
    coverPreviewUrl,
    coverDownloadUrl,
    coverExt,
    coverWidth:
      typeof rawTrack.coverWidth === 'number' && rawTrack.coverWidth > 0
        ? Math.round(rawTrack.coverWidth)
        : null,
    coverHeight:
      typeof rawTrack.coverHeight === 'number' && rawTrack.coverHeight > 0
        ? Math.round(rawTrack.coverHeight)
        : null,
    playUrl,
    bestDownload,
    formats: signedFormats,
  };
}

export async function POST(req: NextRequest) {
  const blocked = await checkPageApiAvailability('audiomack-downloader');
  if (blocked) return blocked;

  const minRl = checkRateLimit(req, 'audiomack-min', 25, 60_000);
  if (!minRl.allowed) {
    return NextResponse.json(
      {
        success: false,
        error: 'Too many requests. Please wait a minute and try again.',
        errorCode: 'AUDIOMACK_RATE_LIMITED',
      },
      { status: 429, headers: { 'Retry-After': String(minRl.retryAfterSeconds) } }
    );
  }
  const hourRl = checkRateLimit(req, 'audiomack-hr', 120, 3_600_000);
  if (!hourRl.allowed) {
    return NextResponse.json(
      {
        success: false,
        error: 'Hourly request limit reached. Please try again later.',
        errorCode: 'AUDIOMACK_RATE_LIMITED',
      },
      { status: 429, headers: { 'Retry-After': String(hourRl.retryAfterSeconds) } }
    );
  }

  try {
    const body = await req.json().catch(() => null);
    const rawUrl = typeof body?.url === 'string' ? body.url : '';

    if (!rawUrl.trim()) {
      return NextResponse.json(
        {
          success: false,
          error: 'Please paste a valid Audiomack track, album, or playlist URL.',
          errorCode: 'AUDIOMACK_INVALID_URL',
        },
        { status: 400 }
      );
    }

    if (rawUrl.length > 2048) {
      return NextResponse.json(
        {
          success: false,
          error: 'URL exceeds the maximum allowed length.',
          errorCode: 'AUDIOMACK_INVALID_URL',
        },
        { status: 400 }
      );
    }

    const cleanUrl = extractHttpUrl(rawUrl);
    let parsed: URL;
    try {
      parsed = new URL(cleanUrl);
      if (
        (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') ||
        parsed.username ||
        parsed.password ||
        !isAllowedAudiomackHost(parsed.hostname)
      ) {
        throw new Error('Invalid Audiomack URL');
      }
    } catch {
      return NextResponse.json(
        {
          success: false,
          error: 'Only Audiomack URLs (audiomack.com) are supported on this page.',
          errorCode: 'AUDIOMACK_INVALID_URL',
        },
        { status: 400 }
      );
    }

    const backendBaseUrl = getYtdlpBackendUrl();
    if (!backendBaseUrl) {
      return NextResponse.json(
        {
          success: false,
          error: 'Audio extraction backend is not configured. Please set YTDLP_BACKEND_URL on the server.',
          errorCode: 'AUDIOMACK_BACKEND_NOT_CONFIGURED',
        },
        { status: 503 }
      );
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 45000);

    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      const apiSecret = process.env.YTDLP_API_SECRET?.trim();
      if (apiSecret) {
        headers['X-API-Key'] = apiSecret;
      }

      const backendRes = await fetch(`${backendBaseUrl}/api/audiomack`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ url: parsed.toString() }),
        signal: controller.signal,
        cache: 'no-store',
      });

      const backendJson = (await backendRes.json().catch(() => null)) as {
        success?: boolean;
        cached?: boolean;
        error?: string;
        detail?: string;
        data?: {
          isCollection?: unknown;
          collectionType?: unknown;
          collectionTitle?: unknown;
          primaryTrack?: Record<string, unknown>;
          tracks?: Array<Record<string, unknown>>;
        };
      } | null;

      if (!backendRes.ok || !backendJson?.success || !backendJson.data) {
        const status =
          backendRes.status >= 400 && backendRes.status <= 599 ? backendRes.status : 502;
        const message =
          backendJson?.error ||
          backendJson?.detail ||
          (backendRes.status === 401
            ? 'Backend API authentication failed. Please check YTDLP_API_SECRET.'
            : backendRes.status === 404
            ? 'Backend /api/audiomack endpoint was not found. Please deploy the latest ytdlp-backend/main.py.'
            : 'Unable to fetch this Audiomack track. Please verify the link is public and valid.');
        return NextResponse.json(
          {
            success: false,
            error: message,
            errorCode:
              backendRes.status === 404
                ? 'AUDIOMACK_NOT_FOUND'
                : backendRes.status === 401
                ? 'AUDIOMACK_BACKEND_AUTH_ERROR'
                : 'AUDIOMACK_FETCH_FAILED',
          },
          { status }
        );
      }

      const rawTracks = Array.isArray(backendJson.data.tracks)
        ? backendJson.data.tracks
        : backendJson.data.primaryTrack
        ? [backendJson.data.primaryTrack]
        : [];

      const signedTracks = rawTracks
        .map((t) => signTrackPayload(t, backendBaseUrl))
        .filter((t): t is AudiomackTrackResult => t !== null);

      if (signedTracks.length === 0) {
        return NextResponse.json(
          {
            success: false,
            error: 'No downloadable audio stream was found for this Audiomack link.',
            errorCode: 'AUDIOMACK_NO_AUDIO',
          },
          { status: 422 }
        );
      }

      const rawType = backendJson.data.collectionType;
      const collectionType: 'song' | 'album' | 'playlist' =
        rawType === 'album' || rawType === 'playlist' ? rawType : 'song';

      const payload: AudiomackResponseData = {
        isCollection: Boolean(backendJson.data.isCollection && signedTracks.length > 1),
        collectionType,
        collectionTitle:
          typeof backendJson.data.collectionTitle === 'string'
            ? backendJson.data.collectionTitle.trim()
            : signedTracks[0].album,
        primaryTrack: signedTracks[0],
        tracks: signedTracks,
      };

      return NextResponse.json({
        success: true,
        cached: Boolean(backendJson.cached),
        data: payload,
      });
    } catch (err: unknown) {
      const isAbort = err instanceof Error && err.name === 'AbortError';
      return NextResponse.json(
        {
          success: false,
          error: isAbort
            ? 'Request timed out while fetching the Audiomack track from the backend. Please try again.'
            : 'Could not reach the yt-dlp backend server. Please verify the VPS is running and YTDLP_BACKEND_URL is configured.',
          errorCode: isAbort ? 'AUDIOMACK_TIMEOUT' : 'AUDIOMACK_BACKEND_UNREACHABLE',
        },
        { status: isAbort ? 504 : 502 }
      );
    } finally {
      clearTimeout(timeout);
    }
  } catch (err: unknown) {
    return NextResponse.json(
      {
        success: false,
        error: err instanceof Error ? err.message : 'Failed to process Audiomack URL.',
        errorCode: 'AUDIOMACK_ERROR',
      },
      { status: 500 }
    );
  }
}
