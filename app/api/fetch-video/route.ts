import { NextRequest, NextResponse } from 'next/server';
import {
  getPageVisibilityMap,
  getPlatformConfigsCached,
  recordDownloadEvent,
} from '@/lib/cms-store';
import type { CmsManagedSubpageSlug, CmsPlatformKey } from '@/lib/cms-types';
import { getYtdlpBackendUrl } from '@/lib/ytdlp-backend';
import { buildSignedDownloadProxyUrl } from '@/lib/download-token';
import { checkRateLimit } from '@/lib/rate-limit';
import { checkPageApiAvailability } from '@/lib/page-visibility-guard';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const TIKTOK_FALLBACK_THUMB =
  'https://images.unsplash.com/photo-1598899134739-24c46f58b8c0?auto=format&fit=crop&w=800&q=80';
const DEFAULT_FALLBACK_THUMB =
  'https://images.unsplash.com/photo-1507525428034-b723cf961d3e?auto=format&fit=crop&w=800&q=80';

function extractHttpUrl(input: string): string {
  const trimmed = input.trim();
  const match = trimmed.match(/https?:\/\/[^\s"'<>]+/i);
  return match ? match[0] : trimmed;
}

function isAllowedHostOrSubdomain(hostname: string, rootDomain: string): boolean {
  const host = hostname.toLowerCase().replace(/\.+$/, '');
  return host === rootDomain || host.endsWith(`.${rootDomain}`);
}

function isAllowedRedditHost(hostname: string): boolean {
  return (
    isAllowedHostOrSubdomain(hostname, 'reddit.com') ||
    isAllowedHostOrSubdomain(hostname, 'redd.it') ||
    isAllowedHostOrSubdomain(hostname, 'rxddit.com') ||
    isAllowedHostOrSubdomain(hostname, 'vxreddit.com') ||
    isAllowedHostOrSubdomain(hostname, 'ddreddit.com') ||
    isAllowedHostOrSubdomain(hostname, 'redditmedia.com')
  );
}

function detectPlatform(url: string, fallbackPlatform: string): string {
  try {
    const host = new URL(url).hostname.toLowerCase();
    if (
      isAllowedHostOrSubdomain(host, 'youtube.com') ||
      isAllowedHostOrSubdomain(host, 'youtu.be') ||
      isAllowedHostOrSubdomain(host, 'youtube-nocookie.com')
    ) {
      return 'youtube';
    }
    if (
      isAllowedHostOrSubdomain(host, 'instagram.com') ||
      isAllowedHostOrSubdomain(host, 'instagr.am')
    ) {
      return 'instagram';
    }
    if (
      isAllowedHostOrSubdomain(host, 'tiktok.com') ||
      isAllowedHostOrSubdomain(host, 'tikwm.com')
    ) {
      return 'tiktok';
    }
    if (
      isAllowedHostOrSubdomain(host, 'facebook.com') ||
      isAllowedHostOrSubdomain(host, 'fb.watch') ||
      isAllowedHostOrSubdomain(host, 'fb.gg') ||
      isAllowedHostOrSubdomain(host, 'fb.com')
    ) {
      return 'facebook';
    }
    if (isAllowedRedditHost(host)) {
      return 'reddit';
    }
  } catch {
    // Fall back to default
  }
  return fallbackPlatform;
}

function formatDuration(seconds: unknown): string {
  const num = typeof seconds === 'number' ? seconds : Number(seconds);
  if (!Number.isFinite(num) || num <= 0) return 'Public Video';
  const total = Math.floor(num);
  const hours = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hours > 0) {
    return `${hours}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function formatBytes(bytes: unknown): string | null {
  const num = typeof bytes === 'number' ? bytes : Number(bytes);
  if (!Number.isFinite(num) || num <= 0) return null;
  const mb = num / (1024 * 1024);
  if (mb >= 1) return `${mb.toFixed(1)} MB`;
  const kb = num / 1024;
  return `${Math.round(kb)} KB`;
}

function sanitizeFileBase(title: string, fallbackId: string): string {
  const cleaned = title
    .replace(/[^\w.\-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
  return cleaned || `TikTok_${fallbackId}`;
}

function buildDownloadProxyUrl(mediaUrl: string, filename: string, inline: boolean = false): string {
  return buildSignedDownloadProxyUrl(mediaUrl, filename, inline);
}

interface TikwmAuthor {
  unique_id?: string;
  nickname?: string;
}

interface TikwmData {
  id?: string;
  title?: string;
  play?: string;
  hdplay?: string;
  wmplay?: string;
  size?: number;
  hd_size?: number;
  duration?: number;
  play_count?: number;
  cover?: string;
  origin_cover?: string;
  author?: TikwmAuthor;
}

interface TikwmResponse {
  code?: number;
  msg?: string;
  data?: TikwmData;
}

function resolveTikwmMediaUrl(raw?: string): string {
  if (!raw || typeof raw !== 'string') return '';
  if (raw.startsWith('/')) return `https://www.tikwm.com${raw}`;
  return raw;
}

async function fetchTikwmOnce(cleanUrl: string, signal: AbortSignal): Promise<TikwmResponse> {
  const body = new URLSearchParams({
    url: cleanUrl,
    hd: '1',
  });

  const res = await fetch('https://www.tikwm.com/api/', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      Accept: 'application/json, text/plain, */*',
    },
    body: body.toString(),
    signal,
    cache: 'no-store',
  });

  if (!res.ok) {
    throw new Error(`TikTok extractor returned HTTP ${res.status}.`);
  }

  return (await res.json()) as TikwmResponse;
}

async function extractTikTokVideo(cleanUrl: string, timeoutMs: number = 15000) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    let payload = await fetchTikwmOnce(cleanUrl, controller.signal);

    // tikwm free tier occasionally asks for 1 req/sec spacing
    if (payload?.code === -1 && String(payload?.msg || '').toLowerCase().includes('limit')) {
      await new Promise((resolve) => setTimeout(resolve, 1150));
      payload = await fetchTikwmOnce(cleanUrl, controller.signal);
    }

    if (payload?.code !== 0 || !payload?.data) {
      throw new Error(
        payload?.msg || 'Unable to extract TikTok video. Please verify the link is public and valid.'
      );
    }

    const d = payload.data;
    const videoId = String(d.id || Date.now());
    const standardRawUrl = resolveTikwmMediaUrl(d.play);
    const highRawUrl = resolveTikwmMediaUrl(d.hdplay) || standardRawUrl;

    if (!standardRawUrl && !highRawUrl) {
      throw new Error('No watermark-free MP4 stream was found for this TikTok link.');
    }

    const finalStandardUrl = standardRawUrl || highRawUrl;
    const finalHighUrl = highRawUrl || standardRawUrl;

    const title = (d.title || 'TikTok Video').replace(/\s+/g, ' ').trim().slice(0, 160);
    const author = d.author?.unique_id
      ? `@${d.author.unique_id}`
      : d.author?.nickname || '@tiktok';
    const thumbnail =
      resolveTikwmMediaUrl(d.origin_cover || d.cover) || TIKTOK_FALLBACK_THUMB;
    const duration = formatDuration(d.duration);
    const views =
      typeof d.play_count === 'number' && d.play_count > 0
        ? `${d.play_count.toLocaleString()} views`
        : 'Public Video';

    const standardSize = formatBytes(d.size) || 'Standard MP4';
    const highSize = formatBytes(d.hd_size || d.size) || 'HD MP4';
    const fileBase = sanitizeFileBase(title, videoId);

    const standardDownloadUrl = buildDownloadProxyUrl(
      finalStandardUrl,
      `${fileBase}_standard_no_watermark.mp4`,
      false
    );
    const standardPreviewUrl = buildDownloadProxyUrl(
      finalStandardUrl,
      `${fileBase}_standard_no_watermark.mp4`,
      true
    );

    const highDownloadUrl = buildDownloadProxyUrl(
      finalHighUrl,
      `${fileBase}_high_no_watermark.mp4`,
      false
    );
    const highPreviewUrl = buildDownloadProxyUrl(
      finalHighUrl,
      `${fileBase}_high_no_watermark.mp4`,
      true
    );

    return {
      id: `tiktok_${videoId}`,
      originalUrl: cleanUrl,
      title,
      author,
      views,
      duration,
      thumbnail,
      platform: 'TikTok',
      isSingleQuality: false,
      qualityList: [
        {
          id: 'sd',
          quality: 'Standard quality (without watermark)',
          label: 'Standard quality (without watermark)',
          sublabel: `Watermark-Free • ${standardSize}`,
          url: standardPreviewUrl,
          downloadUrl: standardDownloadUrl,
          qualityLabel: 'Standard quality (without watermark)',
          format: 'MP4',
          badge: 'NO WATERMARK',
        },
        {
          id: 'hd',
          quality: 'High quality (without watermark)',
          label: 'High quality (without watermark)',
          sublabel: `Watermark-Free • ${highSize}`,
          url: highPreviewUrl,
          downloadUrl: highDownloadUrl,
          qualityLabel: 'High quality (without watermark)',
          format: 'MP4',
          badge: 'HD • NO WATERMARK',
        },
      ],
      qualities: {
        hd: {
          quality: 'High quality (without watermark)',
          url: highPreviewUrl,
          downloadUrl: highDownloadUrl,
          size: highSize,
          format: 'MP4',
        },
        sd: {
          quality: 'Standard quality (without watermark)',
          url: standardPreviewUrl,
          downloadUrl: standardDownloadUrl,
          size: standardSize,
          format: 'MP4',
        },
      },
    };
  } finally {
    clearTimeout(timeout);
  }
}

function normalizeTikTokBackendData(
  data: Record<string, unknown>,
  cleanUrl: string
): Record<string, unknown> {
  const title = typeof data.title === 'string' && data.title.trim() ? data.title.trim() : 'TikTok Video';
  const fileBase = sanitizeFileBase(title, String(data.id || Date.now()));
  const existingList = Array.isArray(data.qualityList)
    ? (data.qualityList as Array<Record<string, unknown>>)
    : [];
  const qualities = (data.qualities || {}) as Record<string, Record<string, unknown>>;

  const wrapIfExternal = (rawUrl: unknown, suffix: string, inline: boolean) => {
    if (typeof rawUrl !== 'string' || !rawUrl) return '';
    if (rawUrl.startsWith('/api/') || rawUrl.includes('/api/proxy') || rawUrl.includes('/api/merge')) {
      return rawUrl;
    }
    return buildDownloadProxyUrl(rawUrl, `${fileBase}_${suffix}.mp4`, inline);
  };

  const hdSource =
    (qualities.hd?.downloadUrl as string) ||
    (qualities.hd?.url as string) ||
    (existingList[0]?.downloadUrl as string) ||
    (existingList[0]?.url as string) ||
    '';

  const sdSource =
    (qualities.sd?.downloadUrl as string) ||
    (qualities.sd?.url as string) ||
    (existingList[1]?.downloadUrl as string) ||
    (existingList[1]?.url as string) ||
    hdSource;

  const standardDownloadUrl = wrapIfExternal(sdSource, 'standard_no_watermark', false);
  const standardPreviewUrl = wrapIfExternal(sdSource, 'standard_no_watermark', true);
  const highDownloadUrl = wrapIfExternal(hdSource, 'high_no_watermark', false);
  const highPreviewUrl = wrapIfExternal(hdSource, 'high_no_watermark', true);

  const sdSize = (qualities.sd?.size as string) || 'Standard MP4';
  const hdSize = (qualities.hd?.size as string) || 'HD MP4';

  return {
    ...data,
    originalUrl: cleanUrl,
    platform: 'TikTok',
    isSingleQuality: false,
    thumbnail: data.thumbnail || TIKTOK_FALLBACK_THUMB,
    qualityList: [
      {
        id: 'sd',
        quality: 'Standard quality (without watermark)',
        label: 'Standard quality (without watermark)',
        sublabel: `Watermark-Free • ${sdSize}`,
        url: standardPreviewUrl,
        downloadUrl: standardDownloadUrl,
        qualityLabel: 'Standard quality (without watermark)',
        format: 'MP4',
        badge: 'NO WATERMARK',
      },
      {
        id: 'hd',
        quality: 'High quality (without watermark)',
        label: 'High quality (without watermark)',
        sublabel: `Watermark-Free • ${hdSize}`,
        url: highPreviewUrl,
        downloadUrl: highDownloadUrl,
        qualityLabel: 'High quality (without watermark)',
        format: 'MP4',
        badge: 'HD • NO WATERMARK',
      },
    ],
    qualities: {
      hd: {
        quality: 'High quality (without watermark)',
        url: highPreviewUrl,
        downloadUrl: highDownloadUrl,
        size: hdSize,
        format: 'MP4',
      },
      sd: {
        quality: 'Standard quality (without watermark)',
        url: standardPreviewUrl,
        downloadUrl: standardDownloadUrl,
        size: sdSize,
        format: 'MP4',
      },
    },
  };
}

interface RedditVideoMeta {
  fallback_url?: string;
  height?: number;
  width?: number;
  duration?: number;
  is_gif?: boolean;
  has_audio?: boolean;
}

interface RedditPostData {
  id?: string;
  title?: string;
  author?: string;
  subreddit?: string;
  subreddit_name_prefixed?: string;
  permalink?: string;
  score?: number;
  thumbnail?: string;
  is_video?: boolean;
  url?: string;
  url_overridden_by_dest?: string;
  secure_media?: { reddit_video?: RedditVideoMeta };
  media?: { reddit_video?: RedditVideoMeta };
  preview?: {
    images?: Array<{ source?: { url?: string } }>;
    reddit_video_preview?: RedditVideoMeta;
  };
  crosspost_parent_list?: RedditPostData[];
}

interface RedditDashVariant {
  height: number;
  width: number;
  bandwidth: number;
  codecs: string;
  url: string;
}

interface RedditDashManifest {
  durationSeconds: number | null;
  videos: RedditDashVariant[];
  audios: Array<{ bandwidth: number; codecs: string; url: string }>;
}

const REDDIT_BOT_USER_AGENTS = [
  'Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)',
  'WhatsApp/2.23.20.0',
  'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)',
];

const REDDIT_BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    });
}

function assertSafeRedditRedirectTarget(urlStr: string): URL {
  const parsed = new URL(urlStr);
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new Error('Unsupported redirect protocol.');
  }
  if (parsed.username || parsed.password || !isAllowedRedditHost(parsed.hostname)) {
    throw new Error('Blocked non-Reddit redirect target.');
  }
  return parsed;
}

async function fetchRedditWithSafeRedirects(
  initialUrl: string,
  headers: Record<string, string>,
  signal: AbortSignal,
  maxHops: number = 5
): Promise<{ res: Response; finalUrl: string }> {
  let currentUrl = assertSafeRedditRedirectTarget(initialUrl).toString();
  for (let hop = 0; hop <= maxHops; hop++) {
    const res = await fetch(currentUrl, {
      method: 'GET',
      headers,
      redirect: 'manual',
      signal,
      cache: 'no-store',
    });
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location');
      await res.body?.cancel().catch(() => {});
      if (!loc || hop === maxHops) {
        return { res, finalUrl: currentUrl };
      }
      const nextUrl = new URL(loc, currentUrl).toString();
      currentUrl = assertSafeRedditRedirectTarget(nextUrl).toString();
      continue;
    }
    return { res, finalUrl: currentUrl };
  }
  throw new Error('Too many Reddit redirects.');
}

function snapRedditHeight(rawHeight: number, rawWidth: number, baseUrlName: string): number {
  const fileNumMatch = baseUrlName.match(/(?:CMAF|DASH)_(\d+)/i);
  if (fileNumMatch) {
    const n = Number(fileNumMatch[1]);
    if (Number.isFinite(n) && n >= 100 && n <= 2160) return n;
  }
  const shortSide = rawWidth > 0 && rawHeight > 0 ? Math.min(rawWidth, rawHeight) : rawHeight;
  for (const std of [2160, 1440, 1080, 720, 540, 480, 360, 270, 240, 220, 144]) {
    if (Math.abs(shortSide - std) <= 16) return std;
  }
  return shortSide > 0 ? shortSide : rawHeight;
}

function parseIsoDurationSeconds(raw?: string): number | null {
  if (!raw) return null;
  const m = raw.match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:([\d.]+)S)?$/i);
  if (!m) return null;
  const h = Number(m[1] || 0);
  const mins = Number(m[2] || 0);
  const secs = Number(m[3] || 0);
  const total = h * 3600 + mins * 60 + secs;
  return Number.isFinite(total) && total > 0 ? total : null;
}

async function fetchRedditDashManifest(
  baseMediaUrl: string,
  signal: AbortSignal
): Promise<RedditDashManifest | null> {
  const parsedBase = new URL(baseMediaUrl);
  if (parsedBase.protocol !== 'https:' || parsedBase.hostname.toLowerCase() !== 'v.redd.it') {
    return null;
  }

  const mpdUrl = `${baseMediaUrl.replace(/\/+$/, '')}/DASHPlaylist.mpd`;
  try {
    const res = await fetch(mpdUrl, {
      method: 'GET',
      headers: {
        'User-Agent': REDDIT_BROWSER_UA,
        Referer: 'https://www.reddit.com/',
      },
      signal,
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const xml = await res.text();
    if (!xml.includes('<MPD')) return null;

    const durMatch = xml.match(/mediaPresentationDuration="([^"]+)"/i);
    const durationSeconds = parseIsoDurationSeconds(durMatch?.[1]);

    const videos: RedditDashVariant[] = [];
    const audios: Array<{ bandwidth: number; codecs: string; url: string }> = [];
    const asetRegex = /<AdaptationSet\b([^>]*)>([\s\S]*?)<\/AdaptationSet>/gi;
    let asetMatch: RegExpExecArray | null;

    while ((asetMatch = asetRegex.exec(xml)) !== null) {
      const asetAttrs = asetMatch[1];
      const asetBody = asetMatch[2];
      const isAudioSet = /contentType="audio"/i.test(asetAttrs);
      const isVideoSet = /contentType="video"/i.test(asetAttrs);

      const repRegex = /<Representation\b([^>]*)>([\s\S]*?)<\/Representation>/gi;
      let repMatch: RegExpExecArray | null;
      while ((repMatch = repRegex.exec(asetBody)) !== null) {
        const repAttrs = repMatch[1];
        const repBody = repMatch[2];
        const baseMatch = repBody.match(/<BaseURL>([^<]+)<\/BaseURL>/i);
        if (!baseMatch) continue;
        const relFile = decodeHtmlEntities(baseMatch[1].trim());
        if (!relFile || /^https?:\/\//i.test(relFile) || relFile.includes('..')) continue;

        const fullUrl = `${baseMediaUrl.replace(/\/+$/, '')}/${relFile.replace(/^\/+/, '')}`;
        const bw = Number(repAttrs.match(/\bbandwidth="(\d+)"/i)?.[1] || 0);
        const codecs = repAttrs.match(/\bcodecs="([^"]+)"/i)?.[1] || '';
        const rawH = Number(repAttrs.match(/\bheight="(\d+)"/i)?.[1] || 0);
        const rawW = Number(repAttrs.match(/\bwidth="(\d+)"/i)?.[1] || 0);

        if (isAudioSet || (!isVideoSet && /audio/i.test(relFile))) {
          audios.push({ bandwidth: bw, codecs, url: fullUrl });
        } else if (isVideoSet || rawH > 0) {
          const snappedH = snapRedditHeight(rawH, rawW, relFile);
          videos.push({
            height: snappedH,
            width: rawW,
            bandwidth: bw,
            codecs,
            url: fullUrl,
          });
        }
      }
    }

    videos.sort((a, b) => b.height - a.height || b.bandwidth - a.bandwidth);
    audios.sort((a, b) => b.bandwidth - a.bandwidth);
    return { durationSeconds, videos, audios };
  } catch {
    return null;
  }
}

async function probeRemoteStreamOk(
  targetUrl: string,
  signal: AbortSignal
): Promise<{ ok: boolean; bytes: number | null }> {
  try {
    const parsed = new URL(targetUrl);
    if (parsed.protocol !== 'https:' || !isAllowedRedditHost(parsed.hostname)) {
      return { ok: false, bytes: null };
    }
    const res = await fetch(targetUrl, {
      method: 'HEAD',
      headers: {
        'User-Agent': REDDIT_BROWSER_UA,
        Referer: 'https://www.reddit.com/',
      },
      redirect: 'follow',
      signal,
      cache: 'no-store',
    });
    if (!res.ok) return { ok: false, bytes: null };
    const len = Number(res.headers.get('content-length') || 0);
    return { ok: true, bytes: Number.isFinite(len) && len > 0 ? len : null };
  } catch {
    return { ok: false, bytes: null };
  }
}

function extractVreddItMediaId(rawUrl?: string | null): string | null {
  if (!rawUrl) return null;
  const m = rawUrl.match(/https?:\/\/v\.redd\.it\/([a-z0-9]+)/i);
  return m ? m[1] : null;
}

async function fetchRedditJsonViaCrawler(
  postId: string,
  subredditHint: string | null,
  signal: AbortSignal
): Promise<RedditPostData | null> {
  const candidatePaths = subredditHint
    ? [`/r/${subredditHint}/comments/${postId}/.json?raw_json=1`, `/comments/${postId}.json?raw_json=1`]
    : [`/comments/${postId}.json?raw_json=1`];

  for (const ua of REDDIT_BOT_USER_AGENTS) {
    for (const host of ['old.reddit.com', 'www.reddit.com']) {
      for (const path of candidatePaths) {
        try {
          const endpoint = `https://${host}${path}`;
          const { res } = await fetchRedditWithSafeRedirects(
            endpoint,
            {
              'User-Agent': ua,
              Accept: 'application/json',
              'Accept-Language': 'en-US,en;q=0.9',
              Cookie: 'over18=1',
            },
            signal
          );
          if (!res.ok) {
            await res.body?.cancel().catch(() => {});
            continue;
          }
          const json = await res.json().catch(() => null);
          if (Array.isArray(json)) {
            const child = json[0]?.data?.children?.[0]?.data as RedditPostData | undefined;
            if (child) return child;
          }
        } catch {
          // Try next combination
        }
      }
    }
  }
  return null;
}

async function fetchRedditArcticShiftPost(
  postId: string,
  signal: AbortSignal
): Promise<RedditPostData | null> {
  try {
    const res = await fetch(
      `https://arctic-shift.photon-reddit.com/api/posts/ids?ids=${encodeURIComponent(postId)}`,
      {
        method: 'GET',
        headers: {
          'User-Agent': REDDIT_BROWSER_UA,
          Accept: 'application/json',
        },
        signal,
        cache: 'no-store',
      }
    );
    if (!res.ok) return null;
    const payload = (await res.json().catch(() => null)) as { data?: RedditPostData[] } | null;
    const item = payload?.data?.[0];
    return item || null;
  } catch {
    return null;
  }
}

async function fetchRedditEmbedInfo(
  subreddit: string,
  postId: string,
  signal: AbortSignal
): Promise<{
  mediaId: string | null;
  title: string | null;
  thumbnail: string | null;
  subreddit: string | null;
} | null> {
  try {
    const embedUrl = `https://embed.reddit.com/r/${encodeURIComponent(subreddit)}/comments/${encodeURIComponent(postId)}/`;
    const res = await fetch(embedUrl, {
      method: 'GET',
      headers: {
        'User-Agent': REDDIT_BROWSER_UA,
        Accept: 'text/html,application/xhtml+xml,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
      },
      signal,
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const html = await res.text();
    const mediaMatch = html.match(/https:\/\/v\.redd\.it\/([a-z0-9]+)/i);
    const titleMatch =
      html.match(/id="embed-title"[\s\S]*?<h1[^>]*>([\s\S]*?)<\/h1>/i) ||
      html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
    const posterMatch = html.match(/<shreddit-player[^>]*\bposter="([^"]+)"/i);
    const subMatch = html.match(/\/r\/([a-z0-9_]+)\/comments\//i);

    const rawTitle = titleMatch?.[1] ? decodeHtmlEntities(titleMatch[1].replace(/<[^>]+>/g, '')).trim() : null;
    const rawPoster = posterMatch?.[1] ? decodeHtmlEntities(posterMatch[1]) : null;

    if (!mediaMatch && !rawTitle) return null;
    return {
      mediaId: mediaMatch?.[1] || null,
      title: rawTitle || null,
      thumbnail: rawPoster || null,
      subreddit: subMatch?.[1] || subreddit,
    };
  } catch {
    return null;
  }
}

async function resolveRedditShareOrShortUrl(
  rawUrl: string,
  signal: AbortSignal
): Promise<{ postId: string | null; subreddit: string | null; directMediaId: string | null }> {
  const parsed = assertSafeRedditRedirectTarget(rawUrl);
  const host = parsed.hostname.toLowerCase();

  // Direct v.redd.it/<mediaId>
  if (host === 'v.redd.it') {
    const seg = parsed.pathname.split('/').filter(Boolean)[0] || null;
    if (seg) {
      for (const ua of REDDIT_BOT_USER_AGENTS) {
        try {
          const { res, finalUrl } = await fetchRedditWithSafeRedirects(
            `https://v.redd.it/${seg}`,
            { 'User-Agent': ua, Cookie: 'over18=1' },
            signal
          );
          await res.body?.cancel().catch(() => {});
          const cm = finalUrl.match(/\/(?:r|user|u)\/([^/]+)\/comments\/([a-z0-9]+)/i);
          if (cm) {
            return { postId: cm[2], subreddit: cm[1], directMediaId: seg };
          }
          const cmOnly = finalUrl.match(/\/comments\/([a-z0-9]+)/i);
          if (cmOnly) {
            return { postId: cmOnly[1], subreddit: null, directMediaId: seg };
          }
        } catch {
          // keep directMediaId fallback
        }
      }
      return { postId: null, subreddit: null, directMediaId: seg };
    }
  }

  // Short redd.it/<postId>
  if (isAllowedHostOrSubdomain(host, 'redd.it') && host !== 'v.redd.it') {
    const shortId = parsed.pathname.split('/').filter(Boolean)[0];
    if (shortId && /^[a-z0-9]+$/i.test(shortId)) {
      return { postId: shortId, subreddit: null, directMediaId: null };
    }
  }

  // Already has /comments/<postId>
  const subAndComment = parsed.pathname.match(/\/r\/([^/]+)\/comments\/([a-z0-9]+)/i);
  if (subAndComment) {
    return { postId: subAndComment[2], subreddit: subAndComment[1], directMediaId: null };
  }
  const commentOnly = parsed.pathname.match(/\/comments\/([a-z0-9]+)/i);
  if (commentOnly) {
    return { postId: commentOnly[1], subreddit: null, directMediaId: null };
  }

  // Mobile share links (/r/<sub>/s/<shareId> or /user/<u>/s/<shareId>)
  if (parsed.pathname.includes('/s/')) {
    for (const ua of [...REDDIT_BOT_USER_AGENTS, REDDIT_BROWSER_UA]) {
      for (const tryHost of ['old.reddit.com', 'www.reddit.com', 'embed.reddit.com']) {
        try {
          const candidateUrl = `https://${tryHost}${parsed.pathname}${parsed.search}`;
          const { res, finalUrl } = await fetchRedditWithSafeRedirects(
            candidateUrl,
            {
              'User-Agent': ua,
              Accept: 'text/html,application/xhtml+xml,*/*;q=0.8',
              Cookie: 'over18=1',
            },
            signal
          );
          const subMatch = finalUrl.match(/\/r\/([^/]+)\/comments\/([a-z0-9]+)/i);
          if (subMatch) {
            await res.body?.cancel().catch(() => {});
            return { postId: subMatch[2], subreddit: subMatch[1], directMediaId: null };
          }
          const cMatch = finalUrl.match(/\/comments\/([a-z0-9]+)/i);
          if (cMatch) {
            await res.body?.cancel().catch(() => {});
            return { postId: cMatch[1], subreddit: null, directMediaId: null };
          }
          if (res.ok) {
            const html = await res.text();
            const htmlSubMatch = html.match(/https?:\/\/(?:www|old)\.reddit\.com\/r\/([^/'"&\s]+)\/comments\/([a-z0-9]+)/i);
            if (htmlSubMatch) {
              return { postId: htmlSubMatch[2], subreddit: htmlSubMatch[1], directMediaId: null };
            }
            const htmlCommentMatch = html.match(/\/comments\/([a-z0-9]+)/i);
            if (htmlCommentMatch) {
              return { postId: htmlCommentMatch[1], subreddit: null, directMediaId: null };
            }
          } else {
            await res.body?.cancel().catch(() => {});
          }
        } catch {
          // Try next host/UA
        }
      }
    }
  }

  return { postId: null, subreddit: null, directMediaId: null };
}

async function extractRedditVideoFallback(cleanUrl: string, timeoutMs: number = 18000) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const normalizedUrl = cleanUrl.replace(
      /^(https?:\/\/(?:www\.|old\.|new\.|m\.)?)(?:rxddit|vxreddit|ddreddit)\.com/i,
      '$1reddit.com'
    );

    const resolved = await resolveRedditShareOrShortUrl(normalizedUrl, controller.signal);
    const { postId, subreddit: initialSubreddit, directMediaId } = resolved;

    if (!postId && !directMediaId) {
      throw new Error('Unable to locate the Reddit post ID. Please paste a valid Reddit video post URL.');
    }

    let post: RedditPostData | null = null;
    let embedInfo: Awaited<ReturnType<typeof fetchRedditEmbedInfo>> = null;

    if (postId) {
      const jsonChild = await fetchRedditJsonViaCrawler(postId, initialSubreddit, controller.signal);
      if (jsonChild) {
        post =
          jsonChild.crosspost_parent_list && jsonChild.crosspost_parent_list.length > 0
            ? jsonChild.crosspost_parent_list[0]
            : jsonChild;
      }

      if (!post) {
        const archiveChild = await fetchRedditArcticShiftPost(postId, controller.signal);
        if (archiveChild) {
          post =
            archiveChild.crosspost_parent_list && archiveChild.crosspost_parent_list.length > 0
              ? archiveChild.crosspost_parent_list[0]
              : archiveChild;
        }
      }

      const knownSubreddit =
        initialSubreddit ||
        post?.subreddit ||
        post?.subreddit_name_prefixed?.replace(/^r\//i, '') ||
        post?.permalink?.match(/\/r\/([^/]+)\//i)?.[1] ||
        null;

      const existingVideo =
        post?.secure_media?.reddit_video ||
        post?.media?.reddit_video ||
        post?.preview?.reddit_video_preview;

      if (knownSubreddit && (!existingVideo?.fallback_url || !post)) {
        embedInfo = await fetchRedditEmbedInfo(knownSubreddit, postId, controller.signal);
      }
    }

    const redditVideo =
      post?.secure_media?.reddit_video ||
      post?.media?.reddit_video ||
      post?.preview?.reddit_video_preview;

    const mediaId =
      extractVreddItMediaId(redditVideo?.fallback_url) ||
      extractVreddItMediaId(post?.url) ||
      extractVreddItMediaId(post?.url_overridden_by_dest) ||
      embedInfo?.mediaId ||
      directMediaId;

    const directExternalUrl =
      (!mediaId && redditVideo?.fallback_url) ||
      (!mediaId && post?.url_overridden_by_dest?.match(/\.gifv$/i)
        ? post.url_overridden_by_dest.replace(/\.gifv$/i, '.mp4')
        : null);

    if (!mediaId && !directExternalUrl) {
      if (!post && !embedInfo) {
        throw new Error('Reddit post was not found or may have been deleted.');
      }
      throw new Error('No downloadable video stream was found in this Reddit post.');
    }

    const title = (
      post?.title ||
      embedInfo?.title ||
      'Reddit Video'
    )
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 160);

    const subPrefix =
      post?.subreddit_name_prefixed ||
      (embedInfo?.subreddit ? `r/${embedInfo.subreddit}` : initialSubreddit ? `r/${initialSubreddit}` : '');

    const author = post?.author
      ? `u/${post.author}${subPrefix ? ` • ${subPrefix}` : ''}`
      : subPrefix || 'Reddit User';

    const rawThumb =
      post?.preview?.images?.[0]?.source?.url ||
      embedInfo?.thumbnail ||
      (post?.thumbnail && post.thumbnail.startsWith('http') ? post.thumbnail : '');
    const thumbnail = rawThumb ? decodeHtmlEntities(rawThumb) : DEFAULT_FALLBACK_THUMB;

    const views =
      typeof post?.score === 'number' && post.score > 0
        ? `${post.score.toLocaleString()} upvotes`
        : 'Public Video';
    const fileBase = sanitizeFileBase(title, postId || mediaId || String(Date.now())).replace(
      /^TikTok_/,
      'Reddit_'
    );

    let durationSeconds: number | null =
      typeof redditVideo?.duration === 'number' && redditVideo.duration > 0
        ? redditVideo.duration
        : null;

    let audioUrl: string | null = null;
    let audioBytes: number | null = null;
    let audioCodec = 'mp4a';
    const availableVideos: Array<{
      height: number;
      url: string;
      bytes: number | null;
      codecs: string;
    }> = [];

    if (mediaId) {
      const baseMediaUrl = `https://v.redd.it/${mediaId}`;
      const manifest = await fetchRedditDashManifest(baseMediaUrl, controller.signal);

      if (manifest) {
        if (!durationSeconds && manifest.durationSeconds) {
          durationSeconds = manifest.durationSeconds;
        }
        if (!redditVideo?.is_gif && manifest.audios.length > 0) {
          const bestAudio = manifest.audios[0];
          audioUrl = bestAudio.url;
          audioCodec = bestAudio.codecs || 'mp4a';
          const aProbe = await probeRemoteStreamOk(bestAudio.url, controller.signal);
          audioBytes = aProbe.bytes || (durationSeconds ? Math.round((bestAudio.bandwidth * durationSeconds) / 8) : null);
        }

        const seenHeights = new Set<number>();
        for (const v of manifest.videos) {
          if (v.height > 0 && seenHeights.has(v.height)) continue;
          if (v.height > 0) seenHeights.add(v.height);
          const estBytes = durationSeconds && v.bandwidth > 0
            ? Math.round((v.bandwidth * durationSeconds) / 8)
            : null;
          availableVideos.push({
            height: v.height || 720,
            url: v.url,
            bytes: estBytes,
            codecs: v.codecs || 'avc1',
          });
        }

        await Promise.all(
          availableVideos.slice(0, 2).map(async (item) => {
            const p = await probeRemoteStreamOk(item.url, controller.signal);
            if (p.bytes) item.bytes = p.bytes;
          })
        );
      }

      if (availableVideos.length === 0) {
        if (!redditVideo?.is_gif) {
          const audioCandidates = [
            `${baseMediaUrl}/CMAF_AUDIO_128.mp4`,
            `${baseMediaUrl}/CMAF_AUDIO_64.mp4`,
            `${baseMediaUrl}/DASH_AUDIO_128.mp4`,
            `${baseMediaUrl}/DASH_AUDIO_64.mp4`,
            `${baseMediaUrl}/DASH_audio.mp4`,
            `${baseMediaUrl}/audio`,
          ];
          const audioProbes = await Promise.all(
            audioCandidates.map(async (url) => ({
              url,
              ...(await probeRemoteStreamOk(url, controller.signal)),
            }))
          );
          const hitAudio = audioProbes.find((p) => p.ok);
          if (hitAudio) {
            audioUrl = hitAudio.url;
            audioBytes = hitAudio.bytes;
          }
        }

        const maxHeight = Number(redditVideo?.height || 1080);
        const candidateHeights = [1080, 720, 480, 360, 240].filter((h) => h <= maxHeight);
        if (!candidateHeights.includes(maxHeight) && maxHeight > 0) {
          candidateHeights.unshift(maxHeight);
        }

        const videoProbes = await Promise.all(
          candidateHeights.flatMap((h) => [
            probeRemoteStreamOk(`${baseMediaUrl}/CMAF_${h}.mp4?source=fallback`, controller.signal).then(
              (p) => ({ height: h, url: `${baseMediaUrl}/CMAF_${h}.mp4?source=fallback`, ...p })
            ),
            probeRemoteStreamOk(`${baseMediaUrl}/DASH_${h}.mp4?source=fallback`, controller.signal).then(
              (p) => ({ height: h, url: `${baseMediaUrl}/DASH_${h}.mp4?source=fallback`, ...p })
            ),
          ])
        );

        const seenProbeHeights = new Set<number>();
        for (const p of videoProbes) {
          if (p.ok && !seenProbeHeights.has(p.height)) {
            seenProbeHeights.add(p.height);
            availableVideos.push({
              height: p.height,
              url: p.url,
              bytes: p.bytes,
              codecs: 'avc1',
            });
          }
        }
        availableVideos.sort((a, b) => b.height - a.height);
      }

      if (availableVideos.length === 0 && redditVideo?.fallback_url) {
        const fbProbe = await probeRemoteStreamOk(redditVideo.fallback_url, controller.signal);
        if (fbProbe.ok) {
          availableVideos.push({
            height: Number(redditVideo.height || 720),
            url: redditVideo.fallback_url,
            bytes: fbProbe.bytes,
            codecs: 'avc1',
          });
        }
      }
    } else if (directExternalUrl) {
      const extProbe = await probeRemoteStreamOk(directExternalUrl, controller.signal);
      if (extProbe.ok) {
        availableVideos.push({
          height: Number(redditVideo?.height || 720),
          url: directExternalUrl,
          bytes: extProbe.bytes,
          codecs: 'avc1',
        });
      }
    }

    if (availableVideos.length === 0) {
      throw new Error('No downloadable video stream was found in this Reddit post.');
    }

    const duration = formatDuration(durationSeconds);

    const qualityList: Array<Record<string, unknown>> = availableVideos.map((v, idx) => {
      const qLabel =
        v.height >= 1080
          ? `${v.height}p Full HD`
          : v.height >= 720
          ? `${v.height}p HD`
          : v.height >= 480
          ? `${v.height}p SD`
          : `${v.height}p`;
      const totalBytes =
        v.bytes && audioBytes ? v.bytes + audioBytes : v.bytes || null;
      const sizeStr = formatBytes(totalBytes) || (audioUrl ? 'HD Video + Audio' : 'Direct MP4');
      const proxiedVideoUrl = buildDownloadProxyUrl(v.url, `${fileBase}_${v.height}p.mp4`, true);
      const proxiedVideoDl = buildDownloadProxyUrl(v.url, `${fileBase}_${v.height}p.mp4`, false);

      if (audioUrl) {
        const proxiedAudioUrl = buildDownloadProxyUrl(audioUrl, `${fileBase}_audio.m4a`, true);
        return {
          id: `${v.height}p_${idx}`,
          quality: qLabel,
          label: qLabel,
          sublabel: `${sizeStr} • Video + Audio`,
          url: proxiedVideoUrl,
          downloadUrl: proxiedVideoDl,
          qualityLabel: qLabel,
          format: 'MP4',
          badge: qLabel,
          requiresClientMerge: true,
          videoUrl: proxiedVideoUrl,
          audioUrl: proxiedAudioUrl,
          videoProxyUrl: proxiedVideoUrl,
          audioProxyUrl: proxiedAudioUrl,
          vcodec: v.codecs || 'avc1',
          acodec: audioCodec || 'mp4a',
          videoExt: 'mp4',
          audioExt: 'm4a',
        };
      }

      return {
        id: `${v.height}p_${idx}`,
        quality: qLabel,
        label: qLabel,
        sublabel: `${sizeStr} • Direct MP4`,
        url: proxiedVideoUrl,
        downloadUrl: proxiedVideoDl,
        qualityLabel: qLabel,
        format: 'MP4',
        badge: qLabel,
        requiresClientMerge: false,
      };
    });

    const proxiedAudioDownload = audioUrl
      ? buildDownloadProxyUrl(audioUrl, `${fileBase}_audio.m4a`, false)
      : undefined;
    const proxiedAudioPreview = audioUrl
      ? buildDownloadProxyUrl(audioUrl, `${fileBase}_audio.m4a`, true)
      : undefined;

    if (audioUrl && proxiedAudioDownload && proxiedAudioPreview) {
      const aSize = formatBytes(audioBytes) || 'Direct Audio';
      qualityList.push({
        id: 'audio',
        quality: 'Audio',
        label: 'M4A - Audio Only',
        sublabel: `${aSize} • High Quality Audio`,
        url: proxiedAudioPreview,
        downloadUrl: proxiedAudioDownload,
        qualityLabel: 'M4A Audio Only',
        format: 'M4A',
        badge: 'AUDIO',
        requiresClientMerge: false,
      });
    }

    const hdItem = qualityList[0];
    const sdItem = qualityList.length > 1 && qualityList[1].id !== 'audio' ? qualityList[1] : undefined;

    return {
      id: `reddit_${postId || mediaId || Date.now()}`,
      originalUrl: cleanUrl,
      title,
      author,
      views,
      duration,
      thumbnail,
      platform: 'Reddit',
      isSingleQuality: false,
      previewUrl: hdItem.url,
      bestVideoUrl: hdItem.videoUrl || hdItem.downloadUrl,
      bestAudioUrl: proxiedAudioDownload,
      qualityList,
      qualities: {
        hd: {
          quality: hdItem.qualityLabel,
          url: hdItem.url,
          downloadUrl: hdItem.downloadUrl,
          size: hdItem.sublabel,
          format: 'MP4',
          requiresClientMerge: hdItem.requiresClientMerge,
          ...(hdItem.videoUrl ? { videoUrl: hdItem.videoUrl } : {}),
          ...(hdItem.audioUrl ? { audioUrl: hdItem.audioUrl } : {}),
          ...(hdItem.videoProxyUrl ? { videoProxyUrl: hdItem.videoProxyUrl } : {}),
          ...(hdItem.audioProxyUrl ? { audioProxyUrl: hdItem.audioProxyUrl } : {}),
          ...(hdItem.vcodec ? { vcodec: hdItem.vcodec } : {}),
          ...(hdItem.acodec ? { acodec: hdItem.acodec } : {}),
          ...(hdItem.videoExt ? { videoExt: hdItem.videoExt } : {}),
          ...(hdItem.audioExt ? { audioExt: hdItem.audioExt } : {}),
        },
        ...(sdItem
          ? {
              sd: {
                quality: sdItem.qualityLabel,
                url: sdItem.url,
                downloadUrl: sdItem.downloadUrl,
                size: sdItem.sublabel,
                format: 'MP4',
                requiresClientMerge: sdItem.requiresClientMerge,
                ...(sdItem.videoUrl ? { videoUrl: sdItem.videoUrl } : {}),
                ...(sdItem.audioUrl ? { audioUrl: sdItem.audioUrl } : {}),
                ...(sdItem.videoProxyUrl ? { videoProxyUrl: sdItem.videoProxyUrl } : {}),
                ...(sdItem.audioProxyUrl ? { audioProxyUrl: sdItem.audioProxyUrl } : {}),
                ...(sdItem.vcodec ? { vcodec: sdItem.vcodec } : {}),
                ...(sdItem.acodec ? { acodec: sdItem.acodec } : {}),
                ...(sdItem.videoExt ? { videoExt: sdItem.videoExt } : {}),
                ...(sdItem.audioExt ? { audioExt: sdItem.audioExt } : {}),
              },
            }
          : {}),
        ...(proxiedAudioDownload && proxiedAudioPreview
          ? {
              audio: {
                quality: 'M4A Audio',
                url: proxiedAudioPreview,
                downloadUrl: proxiedAudioDownload,
                size: formatBytes(audioBytes) || 'Audio Track',
                format: 'M4A',
                requiresClientMerge: false,
              },
            }
          : {}),
      },
    };
  } finally {
    clearTimeout(timeout);
  }
}


export async function POST(req: NextRequest) {
  const minRl = checkRateLimit(req, 'fetch-video-min', 25, 60_000);
  if (!minRl.allowed) {
    return NextResponse.json(
      { success: false, error: 'Too many requests. Please wait a minute and try again.' },
      { status: 429, headers: { 'Retry-After': String(minRl.retryAfterSeconds) } }
    );
  }
  const hourRl = checkRateLimit(req, 'fetch-video-hr', 120, 3_600_000);
  if (!hourRl.allowed) {
    return NextResponse.json(
      { success: false, error: 'Hourly request limit reached. Please try again later.' },
      { status: 429, headers: { 'Retry-After': String(hourRl.retryAfterSeconds) } }
    );
  }

  try {
    const body = await req.json();
    const rawUrl = body?.url;
    const requestedPlatform = typeof body?.platform === 'string' ? body.platform : 'facebook';

    if (!rawUrl || typeof rawUrl !== 'string' || !rawUrl.trim()) {
      return NextResponse.json(
        { success: false, error: 'Please enter a valid video URL.' },
        { status: 400 }
      );
    }

    if (rawUrl.length > 2048) {
      return NextResponse.json(
        { success: false, error: 'URL exceeds maximum allowed length.' },
        { status: 400 }
      );
    }

    const cleanUrl = extractHttpUrl(rawUrl);
    try {
      const parsed = new URL(cleanUrl);
      if (!['http:', 'https:'].includes(parsed.protocol)) {
        throw new Error('Invalid protocol');
      }
    } catch {
      return NextResponse.json(
        { success: false, error: 'Please enter a valid http:// or https:// video URL.' },
        { status: 400 }
      );
    }

    const detectedPlatform = detectPlatform(cleanUrl, requestedPlatform);
    const visibilityMap = await getPageVisibilityMap();
    const youtubeEnabled = visibilityMap.youtube === 'active';

    if (!['facebook', 'youtube', 'instagram', 'tiktok', 'reddit'].includes(detectedPlatform)) {
      return NextResponse.json(
        {
          success: false,
          error: youtubeEnabled
            ? 'Unsupported link. Please paste a valid Facebook, YouTube, Instagram, TikTok, or Reddit video URL.'
            : 'Unsupported link. Please paste a valid Facebook, Instagram, TikTok, or Reddit video URL.',
        },
        { status: 400 }
      );
    }

    const platformKey = detectedPlatform as CmsPlatformKey;
    const targetPageSlug: CmsManagedSubpageSlug =
      platformKey === 'instagram' && requestedPlatform === 'insta-audio'
        ? 'insta-audio'
        : platformKey;

    const visibilityBlocked = await checkPageApiAvailability(targetPageSlug);
    if (visibilityBlocked) {
      return visibilityBlocked;
    }

    const locale = typeof body?.locale === 'string' ? body.locale : 'en';

    const platformConfigs = await getPlatformConfigsCached();
    const activePlatformCfg = platformConfigs.find((p) => p.platform === platformKey);

    if (activePlatformCfg && !activePlatformCfg.isEnabled) {
      const pauseReason =
        activePlatformCfg.statusNote?.trim() ||
        `${platformKey.charAt(0).toUpperCase() + platformKey.slice(1)} downloads are temporarily paused for maintenance.`;
      await recordDownloadEvent({
        platform: platformKey,
        videoUrl: cleanUrl,
        status: 'FAILED',
        errorMessage: pauseReason,
        errorCode: 'PLATFORM_DISABLED',
        locale,
      });
      return NextResponse.json({ success: false, error: pauseReason }, { status: 503 });
    }

    const backendBaseUrl = getYtdlpBackendUrl();

    // For TikTok: extract watermark-free Standard & High quality streams directly first,
    // falling back to YTDLP_BACKEND_URL if configured.
    if (detectedPlatform === 'tiktok') {
      try {
        const tiktokData = await extractTikTokVideo(cleanUrl, backendBaseUrl ? 9000 : 16000);
        await recordDownloadEvent({
          platform: 'tiktok',
          videoUrl: cleanUrl,
          status: 'SUCCESS',
          quality: 'HD No Watermark',
          locale,
        });
        return NextResponse.json({ success: true, data: tiktokData });
      } catch (tiktokErr: unknown) {
        if (!backendBaseUrl) {
          const msg =
            tiktokErr instanceof Error
              ? tiktokErr.message
              : 'Unable to download this TikTok video. Please verify the link is public.';
          await recordDownloadEvent({
            platform: 'tiktok',
            videoUrl: cleanUrl,
            status: 'FAILED',
            errorMessage: msg,
            errorCode: 'TIKTOK_EXTRACT_FAILED',
            locale,
          });
          return NextResponse.json({ success: false, error: msg }, { status: 422 });
        }
        // Otherwise continue to YTDLP_BACKEND_URL fallback below
      }
    }

    if (!backendBaseUrl) {
      if (detectedPlatform === 'reddit') {
        try {
          const redditData = await extractRedditVideoFallback(cleanUrl, 18000);
          await recordDownloadEvent({
            platform: 'reddit',
            videoUrl: cleanUrl,
            status: 'SUCCESS',
            quality: 'HD',
            locale,
          });
          return NextResponse.json({ success: true, data: redditData });
        } catch (redditErr: unknown) {
          const msg =
            redditErr instanceof Error
              ? redditErr.message
              : 'Unable to extract Reddit video. Please verify the post link is public.';
          await recordDownloadEvent({
            platform: 'reddit',
            videoUrl: cleanUrl,
            status: 'FAILED',
            errorMessage: msg,
            errorCode: 'REDDIT_EXTRACT_FAILED',
            locale,
          });
          return NextResponse.json({ success: false, error: msg }, { status: 422 });
        }
      }

      const missingErr = 'Video extractor backend is not configured (missing YTDLP_BACKEND_URL).';
      await recordDownloadEvent({
        platform: platformKey,
        videoUrl: cleanUrl,
        status: 'FAILED',
        errorMessage: missingErr,
        errorCode: 'MISSING_BACKEND',
        locale,
      });
      return NextResponse.json(
        {
          success: false,
          error: missingErr,
        },
        { status: 500 }
      );
    }

    const apiSecret = process.env.YTDLP_API_SECRET?.trim() || '';
    const controller = new AbortController();
    const timeoutMs = detectedPlatform === 'youtube' ? 45000 : detectedPlatform === 'reddit' ? 10000 : 25000;
    const timeout = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (apiSecret) {
        headers['X-API-Key'] = apiSecret;
      }

      const requestBody = JSON.stringify({
        url: cleanUrl,
        platform: detectedPlatform,
        ...(activePlatformCfg?.cookies ? { cookies: activePlatformCfg.cookies } : {}),
        ...(activePlatformCfg?.proxyUrl ? { proxyUrl: activePlatformCfg.proxyUrl } : {}),
        ...(activePlatformCfg?.userAgent ? { userAgent: activePlatformCfg.userAgent } : {}),
      });

      let backendRes = await fetch(`${backendBaseUrl}/api/extract`, {
        method: 'POST',
        headers,
        body: requestBody,
        signal: controller.signal,
        cache: 'no-store',
      });

      // Retry once on transient Cloudflare/Altare gateway errors (502/503/504/520-524)
      if ([502, 503, 504, 520, 521, 522, 523, 524].includes(backendRes.status)) {
        await backendRes.body?.cancel().catch(() => {});
        await new Promise((resolve) => setTimeout(resolve, 650));
        backendRes = await fetch(`${backendBaseUrl}/api/extract`, {
          method: 'POST',
          headers,
          body: requestBody,
          signal: controller.signal,
          cache: 'no-store',
        });
      }

      clearTimeout(timeout);

      const payload = await backendRes.json().catch(() => null);

      if (!backendRes.ok || !payload?.success || !payload?.data) {
        let redditFallbackErr: string | null = null;
        if (detectedPlatform === 'reddit') {
          try {
            const redditData = await extractRedditVideoFallback(cleanUrl, 18000);
            await recordDownloadEvent({
              platform: 'reddit',
              videoUrl: cleanUrl,
              status: 'SUCCESS',
              quality: 'HD',
              locale,
            });
            return NextResponse.json({ success: true, data: redditData });
          } catch (redditErr: unknown) {
            redditFallbackErr =
              redditErr instanceof Error ? redditErr.message : null;
          }
        }
        const isGatewayFailure =
          !payload && [502, 503, 504, 520, 521, 522, 523, 524].includes(backendRes.status);
        const errMessage =
          redditFallbackErr ||
          payload?.detail ||
          payload?.error ||
          (isGatewayFailure
            ? `Video extractor backend is temporarily unavailable or timed out (HTTP ${backendRes.status}). Please try again in a moment.`
            : 'Unable to extract a direct download link for this video. Please verify the link is public.');
        await recordDownloadEvent({
          platform: platformKey,
          videoUrl: cleanUrl,
          status: 'FAILED',
          errorMessage: errMessage,
          errorCode: `HTTP_${backendRes.status}`,
          locale,
        });
        return NextResponse.json(
          { success: false, error: errMessage },
          { status: backendRes.status >= 400 && backendRes.status < 500 ? backendRes.status : 502 }
        );
      }

      const data = payload.data;
      const resolveBackendUrl = (maybeRelative: unknown) => {
        if (typeof maybeRelative === 'string' && maybeRelative.startsWith('/api/')) {
          return `${backendBaseUrl}${maybeRelative}`;
        }
        return maybeRelative;
      };

      const baseTitle = sanitizeFileBase(
        typeof data.title === 'string' ? data.title : 'SaveVibe_Video',
        String(data.id || Date.now())
      );

      const isBackendEndpointUrl = (val: string) =>
        val.startsWith('/api/') ||
        val.includes('/api/merge') ||
        val.includes('/api/proxy') ||
        val.includes('/api/download');

      const wrapSignedDownload = (
        resolved: unknown,
        suffix: string,
        ext: string,
        inline: boolean
      ) => {
        if (typeof resolved !== 'string' || !resolved) return resolved;
        if (isBackendEndpointUrl(resolved)) return resolved;
        if (/^https?:\/\//i.test(resolved)) {
          const cleanExt = (ext || 'mp4').toLowerCase().replace(/[^a-z0-9]/g, '') || 'mp4';
          return buildSignedDownloadProxyUrl(resolved, `${baseTitle}_${suffix}.${cleanExt}`, inline);
        }
        return resolved;
      };

      const normalizedQualityList = Array.isArray(data.qualityList)
        ? data.qualityList.map((item: Record<string, unknown>) => {
            const resolvedUrl = resolveBackendUrl(item.url);
            const resolvedDownloadUrl = resolveBackendUrl(item.downloadUrl);
            const resolvedVideoUrl = item.videoUrl ? resolveBackendUrl(item.videoUrl) : undefined;
            const resolvedAudioUrl = item.audioUrl ? resolveBackendUrl(item.audioUrl) : undefined;
            const itemId = String(item.id || 'media');
            const itemExt = String(item.format || 'mp4');
            const videoExt = String(item.videoExt || 'mp4');
            const audioExt = String(item.audioExt || 'm4a');

            return {
              ...item,
              url: resolvedUrl,
              downloadUrl:
                detectedPlatform === 'tiktok'
                  ? resolvedDownloadUrl
                  : wrapSignedDownload(resolvedDownloadUrl, itemId, itemExt, false),
              ...(resolvedVideoUrl
                ? {
                    videoUrl: resolvedVideoUrl,
                    videoProxyUrl: wrapSignedDownload(resolvedVideoUrl, `${itemId}_v`, videoExt, true),
                  }
                : {}),
              ...(resolvedAudioUrl
                ? {
                    audioUrl: resolvedAudioUrl,
                    audioProxyUrl: wrapSignedDownload(resolvedAudioUrl, `${itemId}_a`, audioExt, true),
                  }
                : {}),
            };
          })
        : data.qualityList;

      const normalizedQualities = data.qualities
        ? Object.fromEntries(
            Object.entries(data.qualities as Record<string, Record<string, unknown>>).map(
              ([key, val]) => {
                if (!val) return [key, val];
                const resolvedUrl = resolveBackendUrl(val.url);
                const resolvedDownloadUrl = resolveBackendUrl(val.downloadUrl);
                const resolvedVideoUrl = val.videoUrl ? resolveBackendUrl(val.videoUrl) : undefined;
                const resolvedAudioUrl = val.audioUrl ? resolveBackendUrl(val.audioUrl) : undefined;
                const itemExt = String(val.format || (key === 'audio' ? 'm4a' : 'mp4'));
                const videoExt = String(val.videoExt || 'mp4');
                const audioExt = String(val.audioExt || 'm4a');

                return [
                  key,
                  {
                    ...val,
                    url: resolvedUrl,
                    downloadUrl:
                      detectedPlatform === 'tiktok'
                        ? resolvedDownloadUrl
                        : wrapSignedDownload(resolvedDownloadUrl, key, itemExt, false),
                    ...(resolvedVideoUrl
                      ? {
                          videoUrl: resolvedVideoUrl,
                          videoProxyUrl: wrapSignedDownload(resolvedVideoUrl, `${key}_v`, videoExt, true),
                        }
                      : {}),
                    ...(resolvedAudioUrl
                      ? {
                          audioUrl: resolvedAudioUrl,
                          audioProxyUrl: wrapSignedDownload(resolvedAudioUrl, `${key}_a`, audioExt, true),
                        }
                      : {}),
                  },
                ];
              }
            )
          )
        : data.qualities;

      const fallbackThumb =
        detectedPlatform === 'tiktok' ? TIKTOK_FALLBACK_THUMB : DEFAULT_FALLBACK_THUMB;

      const preparedData = {
        ...data,
        previewUrl: data.previewUrl ? resolveBackendUrl(data.previewUrl) : undefined,
        bestVideoUrl: data.bestVideoUrl ? resolveBackendUrl(data.bestVideoUrl) : data.bestVideoUrl,
        bestAudioUrl: data.bestAudioUrl ? resolveBackendUrl(data.bestAudioUrl) : data.bestAudioUrl,
        qualityList: normalizedQualityList,
        qualities: normalizedQualities,
        thumbnail: data.thumbnail || fallbackThumb,
      };

      await recordDownloadEvent({
        platform: platformKey,
        videoUrl: cleanUrl,
        status: 'SUCCESS',
        quality: 'HD',
        locale,
      });

      return NextResponse.json({
        success: true,
        data:
          detectedPlatform === 'tiktok'
            ? normalizeTikTokBackendData(preparedData, cleanUrl)
            : preparedData,
      });
    } catch (fetchErr: unknown) {
      clearTimeout(timeout);
      if (detectedPlatform === 'reddit') {
        try {
          const redditData = await extractRedditVideoFallback(cleanUrl, 18000);
          await recordDownloadEvent({
            platform: 'reddit',
            videoUrl: cleanUrl,
            status: 'SUCCESS',
            quality: 'HD',
            locale,
          });
          return NextResponse.json({ success: true, data: redditData });
        } catch (redditErr: unknown) {
          if (redditErr instanceof Error && redditErr.message) {
            await recordDownloadEvent({
              platform: 'reddit',
              videoUrl: cleanUrl,
              status: 'FAILED',
              errorMessage: redditErr.message,
              errorCode: 'REDDIT_EXTRACT_FAILED',
              locale,
            });
            return NextResponse.json({ success: false, error: redditErr.message }, { status: 422 });
          }
        }
      }
      if (fetchErr instanceof Error && fetchErr.name === 'AbortError') {
        const timeoutMsg = 'The extraction request timed out. Please try again.';
        await recordDownloadEvent({
          platform: platformKey,
          videoUrl: cleanUrl,
          status: 'FAILED',
          errorMessage: timeoutMsg,
          errorCode: 'TIMEOUT',
          locale,
        });
        return NextResponse.json(
          { success: false, error: timeoutMsg },
          { status: 504 }
        );
      }
      const msg =
        fetchErr instanceof Error ? fetchErr.message : 'Failed to connect to the extractor backend.';
      await recordDownloadEvent({
        platform: platformKey,
        videoUrl: cleanUrl,
        status: 'FAILED',
        errorMessage: msg,
        errorCode: 'BACKEND_UNREACHABLE',
        locale,
      });
      return NextResponse.json({ success: false, error: msg }, { status: 502 });
    }
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to process video link.';
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
