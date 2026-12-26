import { NextRequest, NextResponse } from 'next/server';
import { getPlatformConfigsCached, recordDownloadEvent } from '@/lib/cms-store';
import { buildSignedDownloadProxyUrl } from '@/lib/download-token';
import { checkRateLimit } from '@/lib/rate-limit';
import { getYtdlpBackendUrl } from '@/lib/ytdlp-backend';
import { checkPageApiAvailability } from '@/lib/page-visibility-guard';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const IG_BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const IG_MOBILE_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.6 Mobile/15E148 Safari/604.1';
const IG_ANDROID_UA =
  'Instagram 275.0.0.27.98 Android (33/13; 420dpi; 1080x2400; Google/google; Pixel 7; panther; panther; en_US; 458229237)';
const IG_CRAWLER_UAS = [
  'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)',
  'Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)',
  'Twitterbot/1.0',
];
const IG_APP_ID = '936619743392459';
const IG_GRAPHQL_DOC_IDS = [
  '8845758582119845',
  '10015901848480474',
  '9510064595728286',
  '27029608833339970',
  '7153676471419372',
];
const IG_QUERY_HASHES = [
  'b3055c01b4b222b8a47dc12b090e4e64',
  '2b0673e0dc4580674a88d426fe00ea90',
];
const IG_SHORTCODE_ALPHABET =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const MAX_REDIRECTS = 5;

interface DiagnosticState {
  loginRequired: boolean;
  rateLimited: boolean;
  hasSessionCookies: boolean;
  backendConfigured: boolean;
  backendError?: string;
}

export interface StoryQualityOption {
  id: string;
  label: string;
  sublabel: string;
  qualityKey: string;
  kind: 'video' | 'image';
  format: string;
  width?: number;
  height?: number;
  fileSize?: string;
  downloadUrl: string;
  previewUrl: string;
  filename: string;
  isDefault?: boolean;
}

export interface ExtractedStoryItem {
  id: string;
  index: number;
  type: 'video' | 'image';
  username: string;
  caption: string;
  takenAt?: number;
  duration?: number;
  thumbnailUrl: string;
  previewUrl: string;
  qualities: StoryQualityOption[];
}

interface RawCandidate {
  url: string;
  width?: number;
  height?: number;
  type?: number;
  label?: string;
  fileSize?: string;
  format?: string;
}

interface RawStoryItem {
  id: string;
  type: 'video' | 'image';
  username: string;
  caption: string;
  takenAt?: number;
  duration?: number;
  videoCandidates: RawCandidate[];
  imageCandidates: RawCandidate[];
}

interface CookieJar {
  map: Map<string, string>;
  header(): string;
  get(name: string): string;
  mergeFromResponse(res: Response): void;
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
            const name = parts[5].trim();
            const val = parts.slice(6).join('\t').trim();
            if (name && val) map.set(name, val);
          }
        }
      }
    } else {
      const cleaned = rawCookies.replace(/\r?\n/g, '; ');
      for (const pair of cleaned.split(';')) {
        const eqIdx = pair.indexOf('=');
        if (eqIdx <= 0) continue;
        const name = pair.slice(0, eqIdx).trim();
        const val = pair.slice(eqIdx + 1).trim();
        if (name && val && !/^cookie$/i.test(name)) {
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
    mergeFromResponse(res: Response) {
      const headersAny = res.headers as unknown as {
        getSetCookie?: () => string[];
      };
      const setCookies =
        typeof headersAny.getSetCookie === 'function'
          ? headersAny.getSetCookie()
          : (res.headers.get('set-cookie') || '').split(/,(?=[^;,\s]+=)/);

      for (const cookieStr of setCookies) {
        if (!cookieStr) continue;
        const firstPart = cookieStr.split(';')[0]?.trim();
        if (!firstPart) continue;
        const eqIdx = firstPart.indexOf('=');
        if (eqIdx <= 0) continue;
        const name = firstPart.slice(0, eqIdx).trim();
        const val = firstPart.slice(eqIdx + 1).trim();
        if (name && val && val !== '""' && val !== "''" && !map.has(name)) {
          map.set(name, val);
        }
      }
    },
  };
}

function extractHttpUrl(input: string): string {
  const trimmed = input.trim();
  const match = trimmed.match(/https?:\/\/[^\s"'<>]+/i);
  return match ? match[0] : trimmed;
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

function assertSafeInstagramUrl(urlStr: string): URL {
  const parsed = new URL(urlStr);
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new Error('Unsupported URL protocol.');
  }
  if (parsed.username || parsed.password || !isAllowedInstagramHost(parsed.hostname)) {
    throw new Error('Blocked non-Instagram URL target.');
  }
  return parsed;
}

function isSafeHttpsMediaUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' && !parsed.username && !parsed.password;
  } catch {
    return false;
  }
}

function isAllowedBackendMediaUrl(raw: string, backendBaseUrl?: string): boolean {
  if (isSafeHttpsMediaUrl(raw)) return true;
  if (!backendBaseUrl) return false;
  try {
    const candidate = new URL(raw);
    const backend = new URL(backendBaseUrl);
    return (
      ['http:', 'https:'].includes(candidate.protocol) &&
      !candidate.username &&
      !candidate.password &&
      candidate.origin === backend.origin
    );
  } catch {
    return false;
  }
}

function shortcodeToMediaId(shortcode: string): string | null {
  try {
    const clean = shortcode.slice(0, 11);
    let id = BigInt(0);
    for (let i = 0; i < clean.length; i++) {
      const idx = IG_SHORTCODE_ALPHABET.indexOf(clean[i]);
      if (idx === -1) return null;
      id = id * BigInt(64) + BigInt(idx);
    }
    return id.toString();
  } catch {
    return null;
  }
}

function unescapeJsonString(raw: string): string {
  return raw
    .replace(/\\u0026/g, '&')
    .replace(/\\u003C/gi, '<')
    .replace(/\\u003E/gi, '>')
    .replace(/\\u002F/gi, '/')
    .replace(/\\\//g, '/')
    .replace(/\\"/g, '"')
    .replace(/\\\\/g, '\\');
}

function extractBalancedJson(text: string, startIdx: number): string | null {
  const openChar = text[startIdx];
  if (openChar !== '{' && openChar !== '[') return null;
  const closeChar = openChar === '{' ? '}' : ']';

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = startIdx; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === openChar || (openChar === '{' && ch === '[') || (openChar === '[' && ch === '{')) {
      depth += 1;
    } else if (ch === closeChar || (openChar === '{' && ch === ']') || (openChar === '[' && ch === '}')) {
      depth -= 1;
      if (depth === 0) return text.slice(startIdx, i + 1);
    }
  }
  return null;
}

function extractJsonStringLiteral(text: string, openQuoteIdx: number): string | null {
  if (text[openQuoteIdx] !== '"') return null;
  let escaped = false;
  for (let i = openQuoteIdx + 1; i < text.length; i++) {
    const ch = text[i];
    if (escaped) {
      escaped = false;
    } else if (ch === '\\') {
      escaped = true;
    } else if (ch === '"') {
      return text.slice(openQuoteIdx, i + 1);
    }
  }
  return null;
}

function isLoginWallUrl(urlStr: string): boolean {
  return /\/accounts\/login/i.test(urlStr) || /\/challenge\//i.test(urlStr);
}

function responseLooksLikeLoginJson(json: unknown): boolean {
  if (!json || typeof json !== 'object') return false;
  const rec = json as Record<string, unknown>;
  const msg = String(rec.message || '').toLowerCase();
  const title = String(rec.error_title || '').toLowerCase();
  return (
    msg.includes('login_required') ||
    msg.includes('checkpoint_required') ||
    msg.includes('useragent mismatch') ||
    title.includes('logged out')
  );
}

function inferExtFromUrl(urlStr: string, fallback: 'mp4' | 'jpg'): string {
  try {
    const pathname = new URL(urlStr).pathname.toLowerCase();
    if (pathname.endsWith('.mp4')) return 'mp4';
    if (pathname.endsWith('.webm')) return 'webm';
    if (pathname.endsWith('.mov')) return 'mov';
    if (pathname.endsWith('.png')) return 'png';
    if (pathname.endsWith('.webp')) return 'webp';
    if (pathname.endsWith('.avif')) return 'avif';
    if (pathname.endsWith('.jpg') || pathname.endsWith('.jpeg')) return 'jpg';
  } catch {
    // ignore
  }
  return fallback;
}

function sanitizeFileBase(text: string, fallback: string): string {
  const cleaned = text
    .replace(/[^\w.\-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32);
  return cleaned || `ig_story_${fallback}`;
}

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

function parseStoryTarget(parsed: URL): {
  kind: 'story' | 'highlight' | 'user_stories' | 'post' | 'share' | 'unknown';
  username?: string;
  storyId?: string;
  highlightId?: string;
  shortcode?: string;
} {
  const path = parsed.pathname;

  // /stories/highlights/179876543210/
  const hlMatch = path.match(/^\/stories\/highlights\/(\d+)/i);
  if (hlMatch) {
    return { kind: 'highlight', highlightId: hlMatch[1] };
  }

  // /stories/username/1234567890123456789/
  const storyMatch = path.match(/^\/stories\/([A-Za-z0-9._]+)\/(\d+)/i);
  if (storyMatch) {
    return { kind: 'story', username: storyMatch[1], storyId: storyMatch[2] };
  }

  // /stories/username/
  const userStoriesMatch = path.match(/^\/stories\/([A-Za-z0-9._]+)\/?$/i);
  if (userStoriesMatch && userStoriesMatch[1].toLowerCase() !== 'highlights') {
    return { kind: 'user_stories', username: userStoriesMatch[1] };
  }

  // /s/aGlnaGxpZ2h0OjE3... share link (base64 highlight:<id>)
  const shareMatch = path.match(/^\/s\/([A-Za-z0-9_\-+=]+)/i);
  if (shareMatch) {
    try {
      const decoded = Buffer.from(shareMatch[1], 'base64').toString('utf-8');
      const idMatch = decoded.match(/highlight:(\d+)/i);
      if (idMatch) {
        return { kind: 'highlight', highlightId: idMatch[1] };
      }
    } catch {
      // fall through
    }
    return { kind: 'share' };
  }

  // /p/, /reel/, /reels/, /tv/
  const postMatch = path.match(/^\/(?:p|reel|reels|tv)\/([A-Za-z0-9_-]{5,30})/i);
  if (postMatch) {
    return { kind: 'post', shortcode: postMatch[1] };
  }

  // /username/ fallback
  const profileMatch = path.match(/^\/([A-Za-z0-9._]{2,35})\/?$/);
  if (profileMatch) {
    const seg = profileMatch[1].toLowerCase();
    if (!['explore', 'accounts', 'direct', 'reels', 'about', 'legal', 'developer'].includes(seg)) {
      return { kind: 'user_stories', username: profileMatch[1] };
    }
  }

  return { kind: 'unknown' };
}

async function fetchIgWithSafeRedirects(
  initialUrl: string,
  headers: Record<string, string>,
  signal: AbortSignal,
  cookieJar?: CookieJar,
  method: 'GET' | 'POST' = 'GET',
  body?: string
): Promise<{ res: Response; finalUrl: string }> {
  let currentUrl = assertSafeInstagramUrl(initialUrl).toString();

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const reqHeaders = { ...headers };
    if (cookieJar) {
      const hdr = cookieJar.header();
      if (hdr) reqHeaders['Cookie'] = hdr;
    }

    const res = await fetch(currentUrl, {
      method: hop === 0 ? method : 'GET',
      headers: reqHeaders,
      body: hop === 0 ? body : undefined,
      redirect: 'manual',
      signal,
      cache: 'no-store',
    });

    if (cookieJar) {
      cookieJar.mergeFromResponse(res);
    }

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      await res.body?.cancel().catch(() => {});
      if (!location || hop === MAX_REDIRECTS) {
        return { res, finalUrl: location ? new URL(location, currentUrl).toString() : currentUrl };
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

function buildApiHeaders(cookieJar: CookieJar, referer: string): Record<string, string> {
  const csrf = cookieJar.get('csrftoken');
  return {
    'User-Agent': IG_BROWSER_UA,
    Accept: '*/*',
    'Accept-Language': 'en-US,en;q=0.9',
    'X-IG-App-ID': IG_APP_ID,
    'X-ASBD-ID': '129477',
    'X-Requested-With': 'XMLHttpRequest',
    Origin: 'https://www.instagram.com',
    Referer: referer,
    'Sec-Fetch-Dest': 'empty',
    'Sec-Fetch-Mode': 'cors',
    'Sec-Fetch-Site': 'same-origin',
    ...(csrf ? { 'X-CSRFToken': csrf } : {}),
  };
}

function extractRawItemsFromMediaNode(
  node: Record<string, unknown>,
  fallbackUsername: string
): RawStoryItem | null {
  const videoVersionsRaw = Array.isArray(node.video_versions)
    ? (node.video_versions as Array<Record<string, unknown>>)
    : [];
  const imageVersionsObj = node.image_versions2 as { candidates?: Array<Record<string, unknown>> } | undefined;
  const imageCandidatesRaw = Array.isArray(imageVersionsObj?.candidates)
    ? imageVersionsObj!.candidates!
    : [];

  const videoCandidates: RawCandidate[] = [];
  for (const v of videoVersionsRaw) {
    if (typeof v?.url === 'string' && isSafeHttpsMediaUrl(v.url)) {
      videoCandidates.push({
        url: v.url,
        width: Number(v.width) || undefined,
        height: Number(v.height) || undefined,
        type: Number(v.type) || undefined,
        format: inferExtFromUrl(v.url, 'mp4').toUpperCase(),
      });
    }
  }
  if (videoCandidates.length === 0 && typeof node.video_url === 'string' && isSafeHttpsMediaUrl(node.video_url)) {
    const dims = node.dimensions as { width?: number; height?: number } | undefined;
    videoCandidates.push({
      url: node.video_url,
      width: Number(dims?.width) || Number(node.original_width) || undefined,
      height: Number(dims?.height) || Number(node.original_height) || undefined,
      format: inferExtFromUrl(node.video_url, 'mp4').toUpperCase(),
    });
  }

  const imageCandidates: RawCandidate[] = [];
  for (const img of imageCandidatesRaw) {
    if (typeof img?.url === 'string' && isSafeHttpsMediaUrl(img.url)) {
      imageCandidates.push({
        url: img.url,
        width: Number(img.width) || undefined,
        height: Number(img.height) || undefined,
        format: inferExtFromUrl(img.url, 'jpg').toUpperCase(),
      });
    }
  }
  if (imageCandidates.length === 0 && Array.isArray(node.display_resources)) {
    for (const r of node.display_resources as Array<Record<string, unknown>>) {
      if (typeof r?.src === 'string' && isSafeHttpsMediaUrl(r.src)) {
        imageCandidates.push({
          url: r.src,
          width: Number(r.config_width) || undefined,
          height: Number(r.config_height) || undefined,
          format: inferExtFromUrl(r.src, 'jpg').toUpperCase(),
        });
      }
    }
  }
  if (imageCandidates.length === 0 && typeof node.display_url === 'string' && isSafeHttpsMediaUrl(node.display_url)) {
    const dims = node.dimensions as { width?: number; height?: number } | undefined;
    imageCandidates.push({
      url: node.display_url,
      width: Number(dims?.width) || Number(node.original_width) || undefined,
      height: Number(dims?.height) || Number(node.original_height) || undefined,
      format: inferExtFromUrl(node.display_url, 'jpg').toUpperCase(),
    });
  }

  const isVideo =
    node.media_type === 2 || Boolean(node.is_video) || videoCandidates.length > 0;

  if (isVideo && videoCandidates.length === 0 && imageCandidates.length === 0) return null;
  if (!isVideo && imageCandidates.length === 0) return null;

  const user = node.user as Record<string, unknown> | undefined;
  const owner = node.owner as Record<string, unknown> | undefined;
  const username =
    (typeof user?.username === 'string' && user.username) ||
    (typeof owner?.username === 'string' && owner.username) ||
    fallbackUsername ||
    'instagram';

  let caption = '';
  if (node.caption && typeof node.caption === 'object') {
    const c = node.caption as { text?: string };
    if (typeof c.text === 'string') caption = c.text;
  } else if (typeof node.caption === 'string') {
    caption = node.caption;
  }

  const id = String(node.pk || node.id || node.code || node.shortcode || Date.now()).split('_')[0];
  const takenAt = Number(node.taken_at || node.taken_at_timestamp) || undefined;
  const duration = Number(node.video_duration) || undefined;

  return {
    id,
    type: isVideo && videoCandidates.length > 0 ? 'video' : 'image',
    username,
    caption: caption.replace(/\s+/g, ' ').trim().slice(0, 180),
    takenAt,
    duration,
    videoCandidates,
    imageCandidates,
  };
}

function collectStoriesFromJson(
  root: unknown,
  fallbackUsername: string,
  targetStoryId?: string
): RawStoryItem[] {
  const results: RawStoryItem[] = [];
  const seenIds = new Set<string>();
  const visited = new Set<object>();

  const pushItem = (item: RawStoryItem | null) => {
    if (!item || seenIds.has(item.id)) return;
    seenIds.add(item.id);
    results.push(item);
  };

  const walk = (node: unknown, depth: number) => {
    if (!node || typeof node !== 'object' || depth > 14) return;
    if (visited.has(node as object)) return;
    visited.add(node as object);

    if (Array.isArray(node)) {
      for (const el of node) walk(el, depth + 1);
      return;
    }

    const rec = node as Record<string, unknown>;
    const hasReelItems = Array.isArray(rec.items);
    if (hasReelItems) {
      const reelUser = rec.user as Record<string, unknown> | undefined;
      const reelUsername =
        (typeof reelUser?.username === 'string' && reelUser.username) || fallbackUsername;
      for (const rawItem of rec.items as unknown[]) {
        if (rawItem && typeof rawItem === 'object') {
          const parsed = extractRawItemsFromMediaNode(
            rawItem as Record<string, unknown>,
            reelUsername
          );
          if (parsed) pushItem(parsed);
        }
      }
    }

    const edgeCaption = rec.edge_media_to_caption as { edges?: Array<{ node?: { text?: string } }> } | undefined;
    const edgeCaptionText = edgeCaption?.edges?.[0]?.node?.text;
    const effectiveFallbackUser =
      typeof (rec.owner as Record<string, unknown> | undefined)?.username === 'string'
        ? String((rec.owner as Record<string, unknown>).username)
        : fallbackUsername;

    const sidecar = rec.edge_sidecar_to_children as { edges?: Array<{ node?: Record<string, unknown> }> } | undefined;
    if (Array.isArray(sidecar?.edges) && sidecar.edges.length > 0) {
      for (const edge of sidecar.edges) {
        if (edge?.node && typeof edge.node === 'object') {
          const parsed = extractRawItemsFromMediaNode(edge.node, effectiveFallbackUser);
          if (parsed) {
            if (!parsed.caption && edgeCaptionText) {
              parsed.caption = edgeCaptionText.replace(/\s+/g, ' ').trim().slice(0, 180);
            }
            pushItem(parsed);
          }
        }
      }
    }

    if (Array.isArray(rec.carousel_media) && rec.carousel_media.length > 0) {
      for (const rawItem of rec.carousel_media as unknown[]) {
        if (rawItem && typeof rawItem === 'object') {
          const parsed = extractRawItemsFromMediaNode(
            rawItem as Record<string, unknown>,
            effectiveFallbackUser
          );
          if (parsed) pushItem(parsed);
        }
      }
    }

    if (
      Array.isArray(rec.video_versions) ||
      typeof rec.video_url === 'string' ||
      Boolean(rec.image_versions2) ||
      typeof rec.display_url === 'string'
    ) {
      const parsed = extractRawItemsFromMediaNode(rec, effectiveFallbackUser);
      if (parsed) {
        if (!parsed.caption && edgeCaptionText) {
          parsed.caption = edgeCaptionText.replace(/\s+/g, ' ').trim().slice(0, 180);
        }
        pushItem(parsed);
      }
    }

    for (const val of Object.values(rec)) {
      if (val && typeof val === 'object') {
        walk(val, depth + 1);
      }
    }
  };

  walk(root, 0);

  if (targetStoryId && results.length > 1) {
    const exact = results.filter((item) => item.id === targetStoryId);
    if (exact.length > 0) return exact;
  }

  return results;
}

function classifyVideoQualityLabel(width?: number, height?: number, rank: number = 0): {
  label: string;
  key: string;
} {
  const shortSide = width && height ? Math.min(width, height) : width || 0;
  if (shortSide >= 1000) return { label: 'Full HD 1080p', key: '1080p' };
  if (shortSide >= 700) return { label: 'HD 720p', key: '720p' };
  if (shortSide >= 500) return { label: 'SD 540p', key: '540p' };
  if (shortSide >= 400) return { label: 'SD 480p', key: '480p' };
  if (shortSide >= 300) return { label: 'Compact 360p', key: '360p' };
  if (rank === 0) return { label: 'Original HD', key: 'hd' };
  return { label: 'Standard SD', key: 'sd' };
}

function classifyImageQualityLabel(width?: number, height?: number, rank: number = 0): {
  label: string;
  key: string;
} {
  const shortSide = width && height ? Math.min(width, height) : width || 0;
  if (rank === 0 && shortSide >= 1000) return { label: 'Original Full HD', key: 'original' };
  if (rank === 0) return { label: 'Original Quality', key: 'original' };
  if (shortSide >= 700) return { label: 'HD Quality', key: 'hd' };
  if (shortSide >= 450) return { label: 'Medium Quality', key: 'medium' };
  return { label: 'Compact Size', key: 'compact' };
}

function buildQualityOptions(raw: RawStoryItem, idx: number): {
  thumbnailUrl: string;
  previewUrl: string;
  qualities: StoryQualityOption[];
} {
  const fileBase = sanitizeFileBase(raw.username, raw.id);
  const slideTag = String(idx + 1).padStart(2, '0');

  // Sort images largest area first & deduplicate by dimensions + url path
  const sortedImages = [...raw.imageCandidates].sort((a, b) => {
    const areaA = (a.width || 0) * (a.height || 0);
    const areaB = (b.width || 0) * (b.height || 0);
    return areaB - areaA;
  });

  const uniqueImages: RawCandidate[] = [];
  const seenImgKey = new Set<string>();
  for (const img of sortedImages) {
    const dimKey =
      img.width && img.height ? `${img.width}x${img.height}` : img.url.split('?')[0];
    if (seenImgKey.has(dimKey)) continue;
    seenImgKey.add(dimKey);
    uniqueImages.push(img);
  }

  // Sort videos largest area first & deduplicate by dimensions + url path
  const sortedVideos = [...raw.videoCandidates].sort((a, b) => {
    const areaA = (a.width || 0) * (a.height || 0);
    const areaB = (b.width || 0) * (b.height || 0);
    return areaB - areaA;
  });

  const uniqueVideos: RawCandidate[] = [];
  const seenVidKey = new Set<string>();
  for (const vid of sortedVideos) {
    const dimKey =
      vid.width && vid.height ? `${vid.width}x${vid.height}` : vid.url.split('?')[0];
    if (seenVidKey.has(dimKey)) continue;
    seenVidKey.add(dimKey);
    uniqueVideos.push(vid);
  }

  const qualities: StoryQualityOption[] = [];

  if (raw.type === 'video' && uniqueVideos.length > 0) {
    uniqueVideos.forEach((v, vIdx) => {
      const ext = (v.format || inferExtFromUrl(v.url, 'mp4')).toLowerCase();
      const fmt = ext.toUpperCase();
      const info = classifyVideoQualityLabel(v.width, v.height, vIdx);
      const label = v.label || info.label;
      const dims = v.width && v.height ? `${v.width}×${v.height}` : '';
      const subParts = [fmt, ...(dims ? [dims] : []), ...(v.fileSize ? [v.fileSize] : [])];
      const filename = `${fileBase}_story_${slideTag}_${info.key}.${ext}`;
      qualities.push({
        id: `vid_${vIdx}_${info.key}`,
        label,
        sublabel: subParts.join(' • '),
        qualityKey: info.key,
        kind: 'video',
        format: fmt,
        ...(v.width ? { width: v.width } : {}),
        ...(v.height ? { height: v.height } : {}),
        ...(v.fileSize ? { fileSize: v.fileSize } : {}),
        downloadUrl: buildSignedDownloadProxyUrl(v.url, filename, false),
        previewUrl: buildSignedDownloadProxyUrl(v.url, filename, true),
        filename,
        isDefault: vIdx === 0,
      });
    });

    // Also provide best cover photo as an additional downloadable quality option
    if (uniqueImages.length > 0) {
      const cover = uniqueImages[0];
      const ext = (cover.format || inferExtFromUrl(cover.url, 'jpg')).toLowerCase();
      const fmt = ext.toUpperCase();
      const dims = cover.width && cover.height ? `${cover.width}×${cover.height}` : '';
      const filename = `${fileBase}_story_${slideTag}_cover.${ext}`;
      qualities.push({
        id: 'cover_photo',
        label: 'Cover Photo',
        sublabel: [fmt, ...(dims ? [dims] : [])].join(' • '),
        qualityKey: 'cover',
        kind: 'image',
        format: fmt,
        ...(cover.width ? { width: cover.width } : {}),
        ...(cover.height ? { height: cover.height } : {}),
        downloadUrl: buildSignedDownloadProxyUrl(cover.url, filename, false),
        previewUrl: buildSignedDownloadProxyUrl(cover.url, filename, true),
        filename,
      });
    }
  } else {
    // Photo story: cap to top 4 clean distinct sizes
    uniqueImages.slice(0, 4).forEach((img, iIdx) => {
      const ext = (img.format || inferExtFromUrl(img.url, 'jpg')).toLowerCase();
      const fmt = ext.toUpperCase();
      const info = classifyImageQualityLabel(img.width, img.height, iIdx);
      const label = img.label || info.label;
      const dims = img.width && img.height ? `${img.width}×${img.height}` : '';
      const subParts = [fmt, ...(dims ? [dims] : []), ...(img.fileSize ? [img.fileSize] : [])];
      const filename = `${fileBase}_story_${slideTag}_${info.key}.${ext}`;
      qualities.push({
        id: `img_${iIdx}_${info.key}`,
        label,
        sublabel: subParts.join(' • '),
        qualityKey: info.key,
        kind: 'image',
        format: fmt,
        ...(img.width ? { width: img.width } : {}),
        ...(img.height ? { height: img.height } : {}),
        ...(img.fileSize ? { fileSize: img.fileSize } : {}),
        downloadUrl: buildSignedDownloadProxyUrl(img.url, filename, false),
        previewUrl: buildSignedDownloadProxyUrl(img.url, filename, true),
        filename,
        isDefault: iIdx === 0,
      });
    });
  }

  const bestThumbRaw = uniqueImages[0]?.url;
  const bestThumbExt = bestThumbRaw ? inferExtFromUrl(bestThumbRaw, 'jpg') : 'jpg';
  const thumbnailUrl = bestThumbRaw
    ? buildSignedDownloadProxyUrl(bestThumbRaw, `${fileBase}_story_${slideTag}_thumb.${bestThumbExt}`, true)
    : qualities[0]?.previewUrl || '';

  const previewUrl = qualities[0]?.previewUrl || thumbnailUrl;

  return { thumbnailUrl, previewUrl, qualities };
}

async function resolveShareRedirect(
  cleanUrl: string,
  cookieJar: CookieJar,
  signal: AbortSignal
): Promise<URL> {
  try {
    const { res, finalUrl } = await fetchIgWithSafeRedirects(
      cleanUrl,
      {
        'User-Agent': IG_MOBILE_UA,
        Accept: 'text/html,application/xhtml+xml,*/*;q=0.8',
      },
      signal,
      cookieJar
    );
    await res.body?.cancel().catch(() => {});
    return new URL(finalUrl);
  } catch {
    return new URL(cleanUrl);
  }
}

function buildMobileApiHeaders(cookieJar: CookieJar, customUa?: string): Record<string, string> {
  const csrf = cookieJar.get('csrftoken');
  return {
    'User-Agent': customUa || IG_ANDROID_UA,
    Accept: '*/*',
    'Accept-Language': 'en-US,en;q=0.9',
    'X-IG-App-ID': IG_APP_ID,
    'X-ASBD-ID': '129477',
    ...(csrf ? { 'X-CSRFToken': csrf } : {}),
  };
}

function parseStoriesFromHtml(
  html: string,
  fallbackUsername: string,
  targetStoryId?: string
): RawStoryItem[] {
  const collected: RawStoryItem[] = [];
  const seen = new Set<string>();
  const addItems = (items: RawStoryItem[]) => {
    for (const item of items) {
      if (!seen.has(item.id)) {
        seen.add(item.id);
        collected.push(item);
      }
    }
  };

  // 1. Relay / SJS JSON script blocks
  const scriptRegex = /<script[^>]+type=["']application\/json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m: RegExpExecArray | null;
  while ((m = scriptRegex.exec(html)) !== null) {
    const content = m[1]?.trim();
    if (!content || content.length < 30) continue;
    if (
      !content.includes('video_versions') &&
      !content.includes('video_url') &&
      !content.includes('image_versions2') &&
      !content.includes('reels_media') &&
      !content.includes('carousel_media') &&
      !content.includes('edge_sidecar_to_children') &&
      !content.includes('display_url')
    ) {
      continue;
    }
    try {
      const parsed = JSON.parse(content) as unknown;
      addItems(collectStoriesFromJson(parsed, fallbackUsername, targetStoryId));
    } catch {
      // skip malformed script
    }
  }

  // 2. Embed/captioned escaped contextJSON
  const contextKeyRegex = /"contextJSON"\s*:\s*"/g;
  let ctxMatch: RegExpExecArray | null;
  while ((ctxMatch = contextKeyRegex.exec(html)) !== null) {
    const quoteIdx = ctxMatch.index + ctxMatch[0].length - 1;
    const strLiteral = extractJsonStringLiteral(html, quoteIdx);
    if (!strLiteral) continue;
    try {
      const decodedStr = JSON.parse(strLiteral) as string;
      const parsedCtx = JSON.parse(decodedStr) as unknown;
      addItems(collectStoriesFromJson(parsedCtx, fallbackUsername, targetStoryId));
    } catch {
      // skip
    }
  }

  // 3. gql_data / additionalDataLoaded / shortcode_media blocks
  const blockRegexes = [
    /"gql_data"\s*:\s*\{/g,
    /window\.__additionalDataLoaded\s*\([^,]+,\s*\{/g,
    /"(?:xdt_shortcode_media|shortcode_media)"\s*:\s*\{/g,
  ];
  for (const regex of blockRegexes) {
    let blkMatch: RegExpExecArray | null;
    while ((blkMatch = regex.exec(html)) !== null) {
      const braceIdx = blkMatch.index + blkMatch[0].length - 1;
      const objStr = extractBalancedJson(html, braceIdx);
      if (!objStr) continue;
      try {
        const parsedObj = JSON.parse(objStr) as unknown;
        addItems(collectStoriesFromJson(parsedObj, fallbackUsername, targetStoryId));
      } catch {
        // skip
      }
    }
  }

  if (collected.length > 0) return collected;

  // 4. Direct video_url / display_url / OpenGraph fallback
  const videoUrlMatch = html.match(/"video_url"\s*:\s*"([^"]+)"/);
  const ogVideo =
    html.match(/<meta[^>]+property=["']og:video:secure_url["'][^>]+content=["']([^"']+)["']/i)?.[1] ||
    html.match(/<meta[^>]+property=["']og:video["'][^>]+content=["']([^"']+)["']/i)?.[1] ||
    html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:video(?::secure_url)?["']/i)?.[1];
  const ogImage =
    html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i)?.[1] ||
    html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i)?.[1];
  const displayUrlMatch = html.match(/"display_url"\s*:\s*"([^"]+)"/);

  const vUrl = videoUrlMatch?.[1]
    ? decodeHtmlEntities(unescapeJsonString(videoUrlMatch[1]))
    : ogVideo
    ? decodeHtmlEntities(ogVideo)
    : '';
  const iUrl = ogImage
    ? decodeHtmlEntities(ogImage)
    : displayUrlMatch?.[1]
    ? decodeHtmlEntities(unescapeJsonString(displayUrlMatch[1]))
    : '';

  const hasValidVideo = Boolean(vUrl && isSafeHttpsMediaUrl(vUrl));
  const hasValidImage = Boolean(iUrl && isSafeHttpsMediaUrl(iUrl));
  if (hasValidVideo || hasValidImage) {
    const userMatch = html.match(/class="UsernameText"[^>]*>([^<]+)</i);
    const username = userMatch
      ? decodeHtmlEntities(userMatch[1]).trim()
      : fallbackUsername || 'instagram';
    return [
      {
        id: targetStoryId || `story_${Date.now()}`,
        type: hasValidVideo ? 'video' : 'image',
        username,
        caption: '',
        videoCandidates: hasValidVideo
          ? [{ url: vUrl, format: inferExtFromUrl(vUrl, 'mp4').toUpperCase() }]
          : [],
        imageCandidates: hasValidImage
          ? [{ url: iUrl, format: inferExtFromUrl(iUrl, 'jpg').toUpperCase() }]
          : [],
      },
    ];
  }

  return [];
}

async function fetchUserIdByUsername(
  username: string,
  cookieJar: CookieJar,
  signal: AbortSignal,
  diag: DiagnosticState,
  customUa?: string
): Promise<string | null> {
  const attempts = [
    {
      url: `https://www.instagram.com/api/v1/users/web_profile_info/?username=${encodeURIComponent(username)}`,
      headers: buildApiHeaders(cookieJar, `https://www.instagram.com/${encodeURIComponent(username)}/`),
    },
    {
      url: `https://i.instagram.com/api/v1/users/web_profile_info/?username=${encodeURIComponent(username)}`,
      headers: buildMobileApiHeaders(cookieJar, customUa),
    },
  ];

  for (const attempt of attempts) {
    try {
      const { res, finalUrl } = await fetchIgWithSafeRedirects(
        attempt.url,
        attempt.headers,
        signal,
        cookieJar
      );
      if (isLoginWallUrl(finalUrl) || res.status === 401 || res.status === 403) {
        diag.loginRequired = true;
        await res.body?.cancel().catch(() => {});
        continue;
      }
      if (res.status === 429) {
        diag.rateLimited = true;
        await res.body?.cancel().catch(() => {});
        continue;
      }
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (!res.ok || !ct.includes('json')) {
        if (res.ok && !ct.includes('json')) diag.loginRequired = true;
        await res.body?.cancel().catch(() => {});
        continue;
      }
      const json = (await res.json().catch(() => null)) as {
        data?: { user?: { id?: string } };
      } | null;
      if (responseLooksLikeLoginJson(json)) {
        diag.loginRequired = true;
        continue;
      }
      const id = json?.data?.user?.id;
      if (typeof id === 'string' && /^\d+$/.test(id)) return id;
    } catch {
      // try next host
    }
  }
  return null;
}

async function tryReelsMediaEndpoint(
  reelId: string,
  fallbackUsername: string,
  referer: string,
  cookieJar: CookieJar,
  signal: AbortSignal,
  diag: DiagnosticState,
  targetStoryId?: string,
  customUa?: string
): Promise<RawStoryItem[]> {
  const attempts: Array<{ url: string; headers: Record<string, string> }> = [
    {
      url: `https://www.instagram.com/api/v1/feed/reels_media/?reel_ids=${encodeURIComponent(reelId)}`,
      headers: buildApiHeaders(cookieJar, referer),
    },
    {
      url: `https://i.instagram.com/api/v1/feed/reels_media/?reel_ids=${encodeURIComponent(reelId)}`,
      headers: buildMobileApiHeaders(cookieJar, customUa),
    },
  ];

  if (/^\d+$/.test(reelId)) {
    attempts.push(
      {
        url: `https://i.instagram.com/api/v1/feed/user/${encodeURIComponent(reelId)}/reel_media/`,
        headers: buildMobileApiHeaders(cookieJar, customUa),
      },
      {
        url: `https://i.instagram.com/api/v1/feed/user/${encodeURIComponent(reelId)}/story/`,
        headers: buildMobileApiHeaders(cookieJar, customUa),
      }
    );
  }

  for (const attempt of attempts) {
    try {
      const { res, finalUrl } = await fetchIgWithSafeRedirects(
        attempt.url,
        attempt.headers,
        signal,
        cookieJar
      );
      if (isLoginWallUrl(finalUrl) || res.status === 401 || res.status === 403) {
        diag.loginRequired = true;
        await res.body?.cancel().catch(() => {});
        continue;
      }
      if (res.status === 429) {
        diag.rateLimited = true;
        await res.body?.cancel().catch(() => {});
        continue;
      }
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (!res.ok || !ct.includes('json')) {
        if (res.ok && !ct.includes('json')) diag.loginRequired = true;
        await res.body?.cancel().catch(() => {});
        continue;
      }
      const json = (await res.json().catch(() => null)) as unknown;
      if (!json) continue;
      if (responseLooksLikeLoginJson(json)) {
        diag.loginRequired = true;
        continue;
      }
      const items = collectStoriesFromJson(json, fallbackUsername, targetStoryId);
      if (items.length > 0) return items;
    } catch {
      // try next endpoint
    }
  }
  return [];
}

async function tryStoryMediaInfo(
  storyId: string,
  fallbackUsername: string,
  referer: string,
  cookieJar: CookieJar,
  signal: AbortSignal,
  diag: DiagnosticState,
  customUa?: string
): Promise<RawStoryItem[]> {
  const attempts = [
    {
      url: `https://www.instagram.com/api/v1/media/${encodeURIComponent(storyId)}/info/`,
      headers: buildApiHeaders(cookieJar, referer),
    },
    {
      url: `https://i.instagram.com/api/v1/media/${encodeURIComponent(storyId)}/info/`,
      headers: buildMobileApiHeaders(cookieJar, customUa),
    },
  ];

  for (const attempt of attempts) {
    try {
      const { res, finalUrl } = await fetchIgWithSafeRedirects(
        attempt.url,
        attempt.headers,
        signal,
        cookieJar
      );
      if (isLoginWallUrl(finalUrl) || res.status === 401 || res.status === 403) {
        diag.loginRequired = true;
        await res.body?.cancel().catch(() => {});
        continue;
      }
      if (res.status === 429) {
        diag.rateLimited = true;
        await res.body?.cancel().catch(() => {});
        continue;
      }
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (!res.ok || !ct.includes('json')) {
        if (res.ok && !ct.includes('json')) diag.loginRequired = true;
        await res.body?.cancel().catch(() => {});
        continue;
      }
      const json = (await res.json().catch(() => null)) as unknown;
      if (!json) continue;
      if (responseLooksLikeLoginJson(json)) {
        diag.loginRequired = true;
        continue;
      }
      const items = collectStoriesFromJson(json, fallbackUsername, storyId);
      if (items.length > 0) return items;
    } catch {
      // try next
    }
  }
  return [];
}

async function tryHtmlRelayExtraction(
  targetUrl: string,
  fallbackUsername: string,
  cookieJar: CookieJar,
  signal: AbortSignal,
  diag: DiagnosticState,
  targetStoryId?: string
): Promise<RawStoryItem[]> {
  try {
    const { res, finalUrl } = await fetchIgWithSafeRedirects(
      targetUrl,
      {
        'User-Agent': IG_BROWSER_UA,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
        'Upgrade-Insecure-Requests': '1',
      },
      signal,
      cookieJar
    );
    if (isLoginWallUrl(finalUrl) || res.status === 401 || res.status === 403) {
      diag.loginRequired = true;
      await res.body?.cancel().catch(() => {});
      return [];
    }
    if (res.status === 429) {
      diag.rateLimited = true;
      await res.body?.cancel().catch(() => {});
      return [];
    }
    if (!res.ok) {
      await res.body?.cancel().catch(() => {});
      return [];
    }
    const html = await res.text();
    const items = parseStoriesFromHtml(html, fallbackUsername, targetStoryId);
    if (items.length === 0 && /login_required|accounts\/login/i.test(html)) {
      diag.loginRequired = true;
    }
    return items;
  } catch {
    return [];
  }
}

async function tryPostOrReelExtraction(
  shortcode: string,
  cookieJar: CookieJar,
  signal: AbortSignal,
  diag: DiagnosticState,
  customUa?: string
): Promise<RawStoryItem[]> {
  // 1. Embed pages (often work publicly without login cookies)
  const embedUrls = [
    `https://www.instagram.com/p/${shortcode}/embed/captioned/`,
    `https://www.instagram.com/p/${shortcode}/embed/`,
  ];
  for (const url of embedUrls) {
    try {
      const { res, finalUrl } = await fetchIgWithSafeRedirects(
        url,
        {
          'User-Agent': IG_BROWSER_UA,
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
          'Accept-Language': 'en-US,en;q=0.9',
          Referer: 'https://www.instagram.com/',
          'Sec-Fetch-Dest': 'iframe',
          'Sec-Fetch-Mode': 'navigate',
          'Sec-Fetch-Site': 'cross-site',
        },
        signal,
        cookieJar
      );
      if (isLoginWallUrl(finalUrl)) {
        diag.loginRequired = true;
        await res.body?.cancel().catch(() => {});
        continue;
      }
      if (res.status === 429) {
        diag.rateLimited = true;
        await res.body?.cancel().catch(() => {});
        continue;
      }
      if (!res.ok) {
        await res.body?.cancel().catch(() => {});
        continue;
      }
      const html = await res.text();
      const items = parseStoriesFromHtml(html, 'instagram');
      if (items.some((i) => i.type === 'video' && i.videoCandidates.length > 0) || items.length > 0) {
        return items;
      }
    } catch {
      // try next
    }
  }

  // 2. GraphQL doc_id POST
  const gqlHeaders = buildApiHeaders(cookieJar, `https://www.instagram.com/p/${shortcode}/`);
  for (const docId of IG_GRAPHQL_DOC_IDS) {
    try {
      const formBody = new URLSearchParams({
        variables: JSON.stringify({
          shortcode,
          fetch_tagged_user_count: null,
          hoisted_comment_id: null,
          hoisted_reply_id: null,
        }),
        doc_id: docId,
      }).toString();

      const { res, finalUrl } = await fetchIgWithSafeRedirects(
        'https://www.instagram.com/graphql/query',
        {
          ...gqlHeaders,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        signal,
        cookieJar,
        'POST',
        formBody
      );
      if (isLoginWallUrl(finalUrl) || res.status === 401 || res.status === 403) {
        diag.loginRequired = true;
        await res.body?.cancel().catch(() => {});
        continue;
      }
      if (res.status === 429) {
        diag.rateLimited = true;
        await res.body?.cancel().catch(() => {});
        continue;
      }
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (!res.ok || !ct.includes('json')) {
        await res.body?.cancel().catch(() => {});
        continue;
      }
      const json = (await res.json().catch(() => null)) as unknown;
      if (!json) continue;
      if (responseLooksLikeLoginJson(json)) {
        diag.loginRequired = true;
        continue;
      }
      const items = collectStoriesFromJson(json, 'instagram');
      if (items.length > 0) return items;
    } catch {
      // try next doc_id
    }
  }

  // 3. Legacy GraphQL query_hash GET
  for (const queryHash of IG_QUERY_HASHES) {
    try {
      const endpoint = `https://www.instagram.com/graphql/query/?query_hash=${queryHash}&variables=${encodeURIComponent(
        JSON.stringify({
          shortcode,
          child_comment_count: 0,
          fetch_comment_count: 0,
          parent_comment_count: 0,
          has_threaded_comments: false,
        })
      )}`;
      const { res } = await fetchIgWithSafeRedirects(endpoint, gqlHeaders, signal, cookieJar);
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (!res.ok || !ct.includes('json')) {
        await res.body?.cancel().catch(() => {});
        continue;
      }
      const json = (await res.json().catch(() => null)) as unknown;
      if (!json) continue;
      const items = collectStoriesFromJson(json, 'instagram');
      if (items.length > 0) return items;
    } catch {
      // try next
    }
  }

  // 4. v1 media/{mediaId}/info/
  const mediaId = shortcodeToMediaId(shortcode);
  if (mediaId) {
    const items = await tryStoryMediaInfo(
      mediaId,
      'instagram',
      `https://www.instagram.com/p/${shortcode}/`,
      cookieJar,
      signal,
      diag,
      customUa
    );
    if (items.length > 0) return items;
  }

  // 5. ?__a=1&__d=dis JSON fallback
  try {
    const { res } = await fetchIgWithSafeRedirects(
      `https://www.instagram.com/p/${shortcode}/?__a=1&__d=dis`,
      {
        ...gqlHeaders,
        Accept: 'application/json',
      },
      signal,
      cookieJar
    );
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (res.ok && ct.includes('json')) {
      const json = (await res.json().catch(() => null)) as unknown;
      if (json && !responseLooksLikeLoginJson(json)) {
        const items = collectStoriesFromJson(json, 'instagram');
        if (items.length > 0) return items;
      }
    } else {
      await res.body?.cancel().catch(() => {});
    }
  } catch {
    // ignore
  }

  // 6. Crawler OpenGraph fallback
  for (const ua of IG_CRAWLER_UAS) {
    try {
      const { res, finalUrl } = await fetchIgWithSafeRedirects(
        `https://www.instagram.com/p/${shortcode}/`,
        {
          'User-Agent': ua,
          Accept: 'text/html,application/xhtml+xml,*/*;q=0.8',
          'Accept-Language': 'en-US,en;q=0.9',
        },
        signal
      );
      if (isLoginWallUrl(finalUrl) || !res.ok) {
        await res.body?.cancel().catch(() => {});
        continue;
      }
      const html = await res.text();
      const items = parseStoriesFromHtml(html, 'instagram');
      if (items.length > 0) return items;
    } catch {
      // try next crawler UA
    }
  }

  return [];
}

async function tryBackendFallback(
  cleanUrl: string,
  fallbackUsername: string,
  cookies: string,
  proxyUrl: string,
  userAgent: string,
  signal: AbortSignal,
  diag: DiagnosticState
): Promise<RawStoryItem[]> {
  const backendBaseUrl = getYtdlpBackendUrl();
  if (!backendBaseUrl) {
    diag.backendConfigured = false;
    return [];
  }
  diag.backendConfigured = true;

  try {
    const apiSecret = process.env.YTDLP_API_SECRET?.trim() || '';
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (apiSecret) headers['X-API-Key'] = apiSecret;

    const res = await fetch(`${backendBaseUrl}/api/extract`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        url: cleanUrl,
        platform: 'instagram',
        ...(cookies ? { cookies } : {}),
        ...(proxyUrl ? { proxyUrl } : {}),
        ...(userAgent ? { userAgent } : {}),
      }),
      signal,
      cache: 'no-store',
    });

    if (!res.ok) {
      const errJson = (await res.json().catch(() => null)) as { detail?: string; error?: string } | null;
      const safeDetail = String(errJson?.detail || errJson?.error || `HTTP ${res.status}`)
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 180);
      diag.backendError = safeDetail;
      if (/login|private|cookie|sign in/i.test(safeDetail)) {
        diag.loginRequired = true;
      } else if (/429|rate/i.test(safeDetail)) {
        diag.rateLimited = true;
      }
      return [];
    }

    const payload = (await res.json().catch(() => null)) as {
      success?: boolean;
      data?: {
        id?: string;
        author?: string;
        title?: string;
        thumbnail?: string;
        duration?: string | number;
        slides?: Array<{ imageUrl?: string; url?: string; width?: number; height?: number; type?: string }>;
        qualityList?: Array<{
          id?: string;
          label?: string;
          qualityLabel?: string;
          sublabel?: string;
          url?: string;
          downloadUrl?: string;
          format?: string;
          width?: number;
          height?: number;
        }>;
        qualities?: {
          hd?: { url?: string; downloadUrl?: string; size?: string; format?: string };
          sd?: { url?: string; downloadUrl?: string; size?: string; format?: string };
        };
      };
    } | null;

    const d = payload?.data;
    if (!d) return [];

    const resolveUrl = (raw?: string) => {
      if (!raw || typeof raw !== 'string') return '';
      if (raw.startsWith('/api/')) return `${backendBaseUrl}${raw}`;
      return raw;
    };

    const videoCandidates: RawCandidate[] = [];
    const imageCandidates: RawCandidate[] = [];

    if (d.thumbnail && isAllowedBackendMediaUrl(d.thumbnail, backendBaseUrl)) {
      imageCandidates.push({
        url: d.thumbnail,
        format: inferExtFromUrl(d.thumbnail, 'jpg').toUpperCase(),
      });
    }

    if (Array.isArray(d.qualityList) && d.qualityList.length > 0) {
      for (const q of d.qualityList) {
        const candidateUrl = resolveUrl(q.downloadUrl || q.url);
        const fmt = (q.format || '').toUpperCase();
        if (!candidateUrl || !isAllowedBackendMediaUrl(candidateUrl, backendBaseUrl)) continue;
        if (['M4A', 'MP3', 'AAC', 'OPUS', 'OGG', 'WAV'].includes(fmt)) continue;
        if (['JPG', 'JPEG', 'PNG', 'WEBP', 'AVIF'].includes(fmt)) {
          imageCandidates.push({
            url: candidateUrl,
            label: q.label || q.qualityLabel,
            width: q.width,
            height: q.height,
            fileSize: q.sublabel,
            format: fmt,
          });
        } else {
          const heightMatch = `${q.label || ''} ${q.id || ''}`.match(/(\d{3,4})p/i);
          const inferredH = q.height || (heightMatch ? Number(heightMatch[1]) : undefined);
          videoCandidates.push({
            url: candidateUrl,
            label: q.label || q.qualityLabel,
            width: q.width,
            height: inferredH,
            fileSize: q.sublabel,
            format: fmt || 'MP4',
          });
        }
      }
    } else {
      for (const entry of [d.qualities?.hd, d.qualities?.sd]) {
        const candidateUrl = resolveUrl(entry?.downloadUrl || entry?.url);
        if (candidateUrl && isAllowedBackendMediaUrl(candidateUrl, backendBaseUrl)) {
          videoCandidates.push({
            url: candidateUrl,
            fileSize: entry?.size,
            format: (entry?.format || 'MP4').toUpperCase(),
          });
        }
      }
    }

    if (videoCandidates.length === 0 && imageCandidates.length === 0 && Array.isArray(d.slides)) {
      for (const slide of d.slides) {
        const slideUrl = resolveUrl(slide.imageUrl || slide.url);
        if (!slideUrl || !isAllowedBackendMediaUrl(slideUrl, backendBaseUrl)) continue;
        imageCandidates.push({
          url: slideUrl,
          width: slide.width,
          height: slide.height,
          format: inferExtFromUrl(slideUrl, 'jpg').toUpperCase(),
        });
      }
    }

    if (videoCandidates.length === 0 && imageCandidates.length === 0) return [];

    return [
      {
        id: String(d.id || Date.now()).replace(/[^\w-]/g, '_'),
        type: videoCandidates.length > 0 ? 'video' : 'image',
        username: (d.author || fallbackUsername || 'instagram').replace(/^@/, ''),
        caption: (d.title || '').slice(0, 180),
        videoCandidates,
        imageCandidates,
      },
    ];
  } catch (err: unknown) {
    diag.backendError = err instanceof Error ? err.message.slice(0, 140) : 'Backend request failed';
    return [];
  }
}

export async function POST(req: NextRequest) {
  const blocked = await checkPageApiAvailability('instagram-story-downloader');
  if (blocked) return blocked;

  const minRl = checkRateLimit(req, 'ig-stories-min', 25, 60_000);
  if (!minRl.allowed) {
    return NextResponse.json(
      { success: false, error: 'Too many requests. Please wait a minute and try again.' },
      { status: 429, headers: { 'Retry-After': String(minRl.retryAfterSeconds) } }
    );
  }
  const hourRl = checkRateLimit(req, 'ig-stories-hr', 120, 3_600_000);
  if (!hourRl.allowed) {
    return NextResponse.json(
      { success: false, error: 'Hourly request limit reached. Please try again later.' },
      { status: 429, headers: { 'Retry-After': String(hourRl.retryAfterSeconds) } }
    );
  }

  try {
    const body = await req.json();
    const rawUrl = body?.url;
    const locale = typeof body?.locale === 'string' ? body.locale : 'en';

    if (!rawUrl || typeof rawUrl !== 'string' || !rawUrl.trim()) {
      return NextResponse.json(
        { success: false, error: 'Please paste a valid Instagram Story or Highlight link.' },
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
    let parsedUrl: URL;
    try {
      parsedUrl = assertSafeInstagramUrl(cleanUrl);
    } catch {
      return NextResponse.json(
        {
          success: false,
          error:
            'Please paste a valid public Instagram Story link (instagram.com/stories/username/... or highlights).',
        },
        { status: 400 }
      );
    }

    const platformConfigs = await getPlatformConfigsCached();
    const igCfg = platformConfigs.find((p) => p.platform === 'instagram');
    if (igCfg && !igCfg.isEnabled) {
      const pauseReason =
        igCfg.statusNote?.trim() || 'Instagram downloads are temporarily paused for maintenance.';
      await recordDownloadEvent({
        platform: 'instagram',
        videoUrl: cleanUrl,
        status: 'FAILED',
        errorMessage: pauseReason,
        errorCode: 'PLATFORM_DISABLED',
        locale,
      });
      return NextResponse.json({ success: false, error: pauseReason }, { status: 503 });
    }

    const rawCookies = igCfg?.cookies?.trim() || '';
    const proxyUrl = igCfg?.proxyUrl?.trim() || '';
    const userAgent = igCfg?.userAgent?.trim() || '';
    const cookieJar = createCookieJar(rawCookies);

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 28000);

    try {
      let target = parseStoryTarget(parsedUrl);
      if (target.kind === 'share') {
        parsedUrl = await resolveShareRedirect(cleanUrl, cookieJar, controller.signal);
        target = parseStoryTarget(parsedUrl);
      }

      if (target.kind === 'unknown') {
        return NextResponse.json(
          {
            success: false,
            error:
              'Could not recognize an Instagram Story link. Paste a link like instagram.com/stories/username/... or a Highlight link.',
          },
          { status: 400 }
        );
      }

      const fallbackUsername = target.username || 'instagram';
      const diag: DiagnosticState = {
        loginRequired: false,
        rateLimited: false,
        hasSessionCookies: Boolean(cookieJar.get('sessionid')),
        backendConfigured: Boolean(getYtdlpBackendUrl()),
      };
      let rawStories: RawStoryItem[] = [];

      // 1. Prime anonymous cookies from target HTML and check for Relay/embed JSON
      rawStories = await tryHtmlRelayExtraction(
        parsedUrl.toString(),
        fallbackUsername,
        cookieJar,
        controller.signal,
        diag,
        target.storyId
      );

      // 2. If user pasted a Reel / Post / Video link (/p/, /reel/, /reels/, /tv/), run full embed + GraphQL extraction
      if (rawStories.length === 0 && target.kind === 'post' && target.shortcode) {
        rawStories = await tryPostOrReelExtraction(
          target.shortcode,
          cookieJar,
          controller.signal,
          diag,
          userAgent
        );
      }

      // 3. Specific story ID via v1 media info API (www + i.instagram.com)
      if (rawStories.length === 0 && target.storyId) {
        rawStories = await tryStoryMediaInfo(
          target.storyId,
          fallbackUsername,
          parsedUrl.toString(),
          cookieJar,
          controller.signal,
          diag,
          userAgent
        );
      }

      // 4. Highlight reel via v1 feed/reels_media (www + i.instagram.com)
      if (rawStories.length === 0 && target.highlightId) {
        rawStories = await tryReelsMediaEndpoint(
          `highlight:${target.highlightId}`,
          fallbackUsername,
          parsedUrl.toString(),
          cookieJar,
          controller.signal,
          diag,
          undefined,
          userAgent
        );
      }

      // 5. User stories via web_profile_info -> feed/reels_media & user/{id}/story
      if (rawStories.length === 0 && target.username) {
        const userId = await fetchUserIdByUsername(
          target.username,
          cookieJar,
          controller.signal,
          diag,
          userAgent
        );
        if (userId) {
          rawStories = await tryReelsMediaEndpoint(
            userId,
            target.username,
            parsedUrl.toString(),
            cookieJar,
            controller.signal,
            diag,
            target.storyId,
            userAgent
          );
        }
      }

      // 6. Optional VPS backend fallback (yt-dlp with CMS cookies/proxy/UA)
      if (rawStories.length === 0) {
        rawStories = await tryBackendFallback(
          parsedUrl.toString(),
          fallbackUsername,
          rawCookies,
          proxyUrl,
          userAgent,
          controller.signal,
          diag
        );
      }

      clearTimeout(timeout);

      if (rawStories.length === 0) {
        const isLiveStoryTarget =
          target.kind === 'story' || target.kind === 'highlight' || target.kind === 'user_stories';

        let failMsg =
          'Could not extract this Instagram Story. Make sure the account is public, the story has not expired, and the link is valid.';
        let errorCode = 'IG_STORY_EXTRACT_FAILED';
        let status = 422;

        if (isLiveStoryTarget && diag.loginRequired && !diag.hasSessionCookies) {
          failMsg =
            'Instagram requires a logged-in session to load live Stories (even for public accounts). Add Instagram session cookies in Admin → Downloader settings, or paste a public Reel/Post link (/reel/ or /p/).';
          errorCode = 'IG_STORY_LOGIN_REQUIRED';
        } else if (isLiveStoryTarget && diag.loginRequired && diag.hasSessionCookies) {
          failMsg =
            'Instagram rejected the configured session cookies (expired or verification needed). Please refresh the Instagram cookies in Admin → Downloader settings.';
          errorCode = 'IG_STORY_COOKIES_EXPIRED';
        } else if (diag.rateLimited) {
          failMsg =
            'Instagram temporarily rate-limited requests from this server. Please wait a minute and try again.';
          errorCode = 'IG_RATE_LIMITED';
          status = 429;
        } else if (diag.loginRequired) {
          failMsg =
            'Instagram blocked anonymous access to this link. Try again after adding Instagram session cookies in Admin → Downloader settings.';
          errorCode = 'IG_LOGIN_REQUIRED';
        }

        await recordDownloadEvent({
          platform: 'instagram',
          videoUrl: cleanUrl,
          status: 'FAILED',
          errorMessage: diag.backendError ? `${failMsg} [${diag.backendError}]` : failMsg,
          errorCode,
          locale,
        });
        return NextResponse.json({ success: false, error: failMsg, errorCode }, { status });
      }

      const stories: ExtractedStoryItem[] = rawStories
        .map((raw, idx) => {
          const built = buildQualityOptions(raw, idx);
          if (built.qualities.length === 0) return null;
          return {
            id: raw.id,
            index: idx + 1,
            type: raw.type,
            username: raw.username,
            caption: raw.caption,
            ...(raw.takenAt ? { takenAt: raw.takenAt } : {}),
            ...(raw.duration ? { duration: raw.duration } : {}),
            thumbnailUrl: built.thumbnailUrl,
            previewUrl: built.previewUrl,
            qualities: built.qualities,
          } satisfies ExtractedStoryItem;
        })
        .filter((s): s is ExtractedStoryItem => s !== null);

      if (stories.length === 0) {
        return NextResponse.json(
          { success: false, error: 'No downloadable story media was found for this link.' },
          { status: 422 }
        );
      }

      const authorUsername = stories[0].username || fallbackUsername;
      await recordDownloadEvent({
        platform: 'instagram',
        videoUrl: cleanUrl,
        status: 'SUCCESS',
        quality: `${stories.length} ${stories.length === 1 ? 'story' : 'stories'}`,
        locale,
      });

      return NextResponse.json({
        success: true,
        data: {
          id: `ig_story_${stories[0].id}`,
          originalUrl: parsedUrl.toString(),
          author: `@${authorUsername}`,
          username: authorUsername,
          totalStories: stories.length,
          stories,
        },
      });
    } finally {
      clearTimeout(timeout);
    }
  } catch (err: unknown) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    const message = isAbort
      ? 'Request timed out while loading the Instagram Story. Please try again.'
      : err instanceof Error
      ? err.message
      : 'Failed to process Instagram Story link.';
    return NextResponse.json(
      { success: false, error: message },
      { status: isAbort ? 504 : 500 }
    );
  }
}
