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

export interface ExtractedSlide {
  index: number;
  id: string;
  type: 'image' | 'video';
  previewUrl: string;
  downloadUrl: string;
  width?: number;
  height?: number;
  format: string;
  filename: string;
}

interface RawMediaSlide {
  id: string;
  type: 'image' | 'video';
  imageUrl: string;
  videoUrl?: string;
  width?: number;
  height?: number;
}

interface ParsedPostResult {
  shortcode: string;
  username: string;
  caption: string;
  slides: RawMediaSlide[];
  structured: boolean;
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
        // Support #HttpOnly_ prefix used in Netscape cookie exports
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
      // Raw "name=value; name2=value2" header string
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
        if (name && val && val !== '""' && val !== "''") {
          if (!map.has(name)) {
            map.set(name, val);
          }
        }
      }
    },
  };
}

function shortcodeToMediaId(shortcode: string): string | null {
  try {
    // Strip private-post suffix if longer than standard 11 chars
    const clean = shortcode.slice(0, 11);
    let id = BigInt(0);
    for (let i = 0; i < clean.length; i++) {
      const ch = clean[i];
      const idx = IG_SHORTCODE_ALPHABET.indexOf(ch);
      if (idx === -1) return null;
      id = id * BigInt(64) + BigInt(idx);
    }
    return id.toString();
  } catch {
    return null;
  }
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

function extractShortcodeFromUrl(urlStr: string): string | null {
  try {
    const parsed = new URL(urlStr);
    const match = parsed.pathname.match(/\/(?:p|reel|reels|tv)\/([A-Za-z0-9_-]{5,30})/i);
    if (match) return match[1];
  } catch {
    // ignore
  }
  return null;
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

function inferImageExt(urlStr: string): string {
  try {
    const pathname = new URL(urlStr).pathname.toLowerCase();
    if (pathname.endsWith('.png')) return 'png';
    if (pathname.endsWith('.webp')) return 'webp';
    if (pathname.endsWith('.avif')) return 'avif';
  } catch {
    // default jpg
  }
  return 'jpg';
}

function isSafeHttpsImageUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' && !parsed.username && !parsed.password;
  } catch {
    return false;
  }
}

function getImageDedupKey(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    return `${parsed.hostname}${parsed.pathname}`.toLowerCase();
  } catch {
    return rawUrl.split('?')[0].toLowerCase();
  }
}

function sanitizeFileBase(text: string, fallback: string): string {
  const cleaned = text
    .replace(/[^\w.\-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32);
  return cleaned || `instagram_${fallback}`;
}

/**
 * Extracts a balanced JSON object/array starting at `startIdx` (`{` or `[`),
 * safely respecting JSON string literals and backslash escapes.
 */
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
      if (depth === 0) {
        return text.slice(startIdx, i + 1);
      }
    }
  }

  return null;
}

/**
 * Extracts a balanced JSON string literal starting at the opening `"` quote index.
 */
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

function considerResult(
  current: ParsedPostResult | null,
  candidate: ParsedPostResult | null
): ParsedPostResult | null {
  if (!candidate || candidate.slides.length === 0) return current;
  if (!current) return candidate;
  if (candidate.slides.length > current.slides.length) return candidate;
  if (
    candidate.slides.length === current.slides.length &&
    candidate.structured &&
    !current.structured
  ) {
    return candidate;
  }
  return current;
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
        return { res, finalUrl: currentUrl };
      }
      const nextUrl = new URL(location, currentUrl).toString();
      currentUrl = assertSafeInstagramUrl(nextUrl).toString();
      continue;
    }

    return { res, finalUrl: currentUrl };
  }

  throw new Error('Too many redirects from Instagram.');
}

async function resolveShortcode(
  cleanUrl: string,
  cookieJar: CookieJar,
  signal: AbortSignal
): Promise<string | null> {
  const direct = extractShortcodeFromUrl(cleanUrl);
  if (direct) return direct;

  try {
    const headers: Record<string, string> = {
      'User-Agent': IG_MOBILE_UA,
      Accept: 'text/html,application/xhtml+xml,*/*;q=0.8',
    };

    const { res, finalUrl } = await fetchIgWithSafeRedirects(cleanUrl, headers, signal, cookieJar);
    const fromFinal = extractShortcodeFromUrl(finalUrl);
    if (fromFinal) {
      await res.body?.cancel().catch(() => {});
      return fromFinal;
    }
    if (res.ok) {
      const html = await res.text();
      const m = html.match(/instagram\.com\/(?:p|reel|reels|tv)\/([A-Za-z0-9_-]{5,30})/i);
      if (m) return m[1];
    } else {
      await res.body?.cancel().catch(() => {});
    }
  } catch {
    // ignore
  }
  return null;
}

function pickBestCandidateImage(node: Record<string, unknown>): {
  url: string;
  width?: number;
  height?: number;
} | null {
  const resources = node.display_resources;
  if (Array.isArray(resources) && resources.length > 0) {
    const sorted = [...resources]
      .filter(
        (r): r is Record<string, unknown> =>
          Boolean(r && typeof r === 'object' && typeof (r as Record<string, unknown>).src === 'string')
      )
      .sort((a, b) => Number(b.config_width || 0) - Number(a.config_width || 0));
    if (sorted.length > 0) {
      return {
        url: String(sorted[0].src),
        width: Number(sorted[0].config_width) || undefined,
        height: Number(sorted[0].config_height) || undefined,
      };
    }
  }

  const imageVersions = node.image_versions2 as { candidates?: Array<Record<string, unknown>> } | undefined;
  if (Array.isArray(imageVersions?.candidates) && imageVersions.candidates.length > 0) {
    const sorted = [...imageVersions.candidates]
      .filter((c) => typeof c.url === 'string')
      .sort((a, b) => Number(b.width || 0) - Number(a.width || 0));
    if (sorted.length > 0) {
      return {
        url: String(sorted[0].url),
        width: Number(sorted[0].width) || undefined,
        height: Number(sorted[0].height) || undefined,
      };
    }
  }

  if (typeof node.display_url === 'string' && node.display_url) {
    const dims = node.dimensions as { width?: number; height?: number } | undefined;
    return {
      url: node.display_url,
      width: Number(dims?.width) || Number(node.original_width) || undefined,
      height: Number(dims?.height) || Number(node.original_height) || undefined,
    };
  }

  return null;
}

function parseMediaNode(media: Record<string, unknown>, fallbackShortcode: string): ParsedPostResult | null {
  const shortcode =
    (typeof media.shortcode === 'string' && media.shortcode) ||
    (typeof media.code === 'string' && media.code) ||
    fallbackShortcode;
  const owner = media.owner as Record<string, unknown> | undefined;
  const user = media.user as Record<string, unknown> | undefined;
  const username =
    (typeof owner?.username === 'string' && owner.username) ||
    (typeof user?.username === 'string' && user.username) ||
    'instagram';

  let caption = '';
  const edgeCaption = media.edge_media_to_caption as { edges?: Array<{ node?: { text?: string } }> } | undefined;
  if (edgeCaption?.edges?.[0]?.node?.text) {
    caption = edgeCaption.edges[0].node.text;
  } else if (media.caption && typeof media.caption === 'object') {
    const capObj = media.caption as { text?: string };
    if (typeof capObj.text === 'string') caption = capObj.text;
  } else if (typeof media.caption === 'string') {
    caption = media.caption;
  }

  const slides: RawMediaSlide[] = [];
  const seenKeys = new Set<string>();
  const pushSlide = (slide: RawMediaSlide) => {
    const key = getImageDedupKey(slide.imageUrl);
    if (!slide.imageUrl || seenKeys.has(key)) return;
    seenKeys.add(key);
    slides.push(slide);
  };

  let structured = false;

  // Format 1: GraphQL / Embed edge_sidecar_to_children
  const sidecar = media.edge_sidecar_to_children as { edges?: Array<{ node?: Record<string, unknown> }> } | undefined;
  if (Array.isArray(sidecar?.edges) && sidecar.edges.length > 0) {
    structured = true;
    for (const edge of sidecar.edges) {
      const node = edge?.node;
      if (!node || typeof node !== 'object') continue;
      const bestImg = pickBestCandidateImage(node);
      if (!bestImg) continue;
      const isVideo = Boolean(node.is_video) || typeof node.video_url === 'string';
      pushSlide({
        id: String(node.id || node.shortcode || `slide_${slides.length + 1}`),
        type: isVideo ? 'video' : 'image',
        imageUrl: bestImg.url,
        videoUrl: typeof node.video_url === 'string' ? node.video_url : undefined,
        width: bestImg.width,
        height: bestImg.height,
      });
    }
  }

  // Format 2: Private / Web API v1 carousel_media
  if (slides.length === 0 && Array.isArray(media.carousel_media) && media.carousel_media.length > 0) {
    structured = true;
    for (const rawItem of media.carousel_media) {
      if (!rawItem || typeof rawItem !== 'object') continue;
      const node = rawItem as Record<string, unknown>;
      const bestImg = pickBestCandidateImage(node);
      if (!bestImg) continue;
      const videoVersions = node.video_versions as Array<{ url?: string }> | undefined;
      const isVideo = node.media_type === 2 || (Array.isArray(videoVersions) && videoVersions.length > 0);
      pushSlide({
        id: String(node.id || node.pk || `slide_${slides.length + 1}`),
        type: isVideo ? 'video' : 'image',
        imageUrl: bestImg.url,
        videoUrl: isVideo && videoVersions?.[0]?.url ? String(videoVersions[0].url) : undefined,
        width: bestImg.width,
        height: bestImg.height,
      });
    }
  }

  // Format 3: Single post fallback
  if (slides.length === 0) {
    const bestImg = pickBestCandidateImage(media);
    if (bestImg) {
      const videoVersions = media.video_versions as Array<{ url?: string }> | undefined;
      const isVideo =
        Boolean(media.is_video) ||
        media.media_type === 2 ||
        (Array.isArray(videoVersions) && videoVersions.length > 0);
      pushSlide({
        id: String(media.id || media.pk || shortcode),
        type: isVideo ? 'video' : 'image',
        imageUrl: bestImg.url,
        videoUrl:
          typeof media.video_url === 'string'
            ? media.video_url
            : videoVersions?.[0]?.url
            ? String(videoVersions[0].url)
            : undefined,
        width: bestImg.width,
        height: bestImg.height,
      });
    }
  }

  if (slides.length === 0) return null;

  return {
    shortcode,
    username,
    caption: caption.replace(/\s+/g, ' ').trim().slice(0, 200),
    slides,
    structured,
  };
}

/**
 * Walks a parsed JSON payload and collects the best ParsedPostResult matching `shortcode`,
 * preferring nodes whose shortcode/code matches exactly and that carry the most slides.
 */
function findBestPostInJson(root: unknown, shortcode: string): ParsedPostResult | null {
  let bestExact: ParsedPostResult | null = null;
  let bestAny: ParsedPostResult | null = null;
  const visited = new Set<object>();

  const walk = (node: unknown, depth: number) => {
    if (!node || typeof node !== 'object' || depth > 14) return;
    if (visited.has(node as object)) return;
    visited.add(node as object);

    if (Array.isArray(node)) {
      for (const item of node) {
        walk(item, depth + 1);
      }
      return;
    }

    const rec = node as Record<string, unknown>;
    const nodeCode =
      (typeof rec.shortcode === 'string' && rec.shortcode) ||
      (typeof rec.code === 'string' && rec.code) ||
      '';
    const hasMediaPayload =
      Boolean(rec.edge_sidecar_to_children) ||
      Array.isArray(rec.carousel_media) ||
      Boolean(rec.image_versions2) ||
      typeof rec.display_url === 'string';

    if (hasMediaPayload) {
      const parsed = parseMediaNode(rec, shortcode);
      if (parsed) {
        if (nodeCode && nodeCode === shortcode) {
          bestExact = considerResult(bestExact, parsed);
        } else {
          bestAny = considerResult(bestAny, parsed);
        }
      }
    }

    for (const val of Object.values(rec)) {
      if (val && typeof val === 'object') {
        walk(val, depth + 1);
      }
    }
  };

  walk(root, 0);
  return bestExact || bestAny;
}

/**
 * Parses HTML from /embed/captioned/, /embed/, or the main post page using
 * bracket-balanced JSON extraction and `<script type="application/json">` scanning.
 */
function parseInstagramHtml(html: string, shortcode: string): ParsedPostResult | null {
  let best: ParsedPostResult | null = null;

  // 1. Parse ALL <script type="application/json"...> blocks (Relay/SJS payloads)
  const scriptJsonRegex = /<script[^>]+type=["']application\/json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let scriptMatch: RegExpExecArray | null;
  while ((scriptMatch = scriptJsonRegex.exec(html)) !== null) {
    const rawContent = scriptMatch[1]?.trim();
    if (!rawContent || rawContent.length < 30) continue;
    if (
      !rawContent.includes('edge_sidecar_to_children') &&
      !rawContent.includes('carousel_media') &&
      !rawContent.includes('shortcode_media') &&
      !rawContent.includes('image_versions2') &&
      !rawContent.includes('display_url')
    ) {
      continue;
    }
    try {
      const parsed = JSON.parse(rawContent) as unknown;
      best = considerResult(best, findBestPostInJson(parsed, shortcode));
    } catch {
      // skip malformed script block
    }
  }

  // 2. Parse ALL "contextJSON": "..." escaped JSON strings (embed/captioned format)
  const contextKeyRegex = /"contextJSON"\s*:\s*"/g;
  let ctxMatch: RegExpExecArray | null;
  while ((ctxMatch = contextKeyRegex.exec(html)) !== null) {
    const quoteIdx = ctxMatch.index + ctxMatch[0].length - 1;
    const strLiteral = extractJsonStringLiteral(html, quoteIdx);
    if (!strLiteral) continue;
    try {
      const decodedStr = JSON.parse(strLiteral) as string;
      const parsedCtx = JSON.parse(decodedStr) as unknown;
      best = considerResult(best, findBestPostInJson(parsedCtx, shortcode));
    } catch {
      // skip
    }
  }

  // 3. Parse ALL "gql_data": { ... } using bracket-balanced extraction (no truncation!)
  const gqlKeyRegex = /"gql_data"\s*:\s*\{/g;
  let gqlMatch: RegExpExecArray | null;
  while ((gqlMatch = gqlKeyRegex.exec(html)) !== null) {
    const braceIdx = gqlMatch.index + gqlMatch[0].length - 1;
    const objStr = extractBalancedJson(html, braceIdx);
    if (!objStr) continue;
    try {
      const parsedGql = JSON.parse(objStr) as unknown;
      best = considerResult(best, findBestPostInJson(parsedGql, shortcode));
    } catch {
      // skip
    }
  }

  // 4. Parse window.__additionalDataLoaded(..., { ... }) using bracket-balanced extraction
  const addKeyRegex = /window\.__additionalDataLoaded\s*\([^,]+,\s*\{/g;
  let addMatch: RegExpExecArray | null;
  while ((addMatch = addKeyRegex.exec(html)) !== null) {
    const braceIdx = addMatch.index + addMatch[0].length - 1;
    const objStr = extractBalancedJson(html, braceIdx);
    if (!objStr) continue;
    try {
      const parsedAdd = JSON.parse(objStr) as unknown;
      best = considerResult(best, findBestPostInJson(parsedAdd, shortcode));
    } catch {
      // skip
    }
  }

  // 5. Parse inline "xdt_shortcode_media": { ... } or "shortcode_media": { ... } anywhere in scripts
  const mediaKeyRegex = /"(?:xdt_shortcode_media|shortcode_media)"\s*:\s*\{/g;
  let mediaKeyMatch: RegExpExecArray | null;
  while ((mediaKeyMatch = mediaKeyRegex.exec(html)) !== null) {
    const braceIdx = mediaKeyMatch.index + mediaKeyMatch[0].length - 1;
    const objStr = extractBalancedJson(html, braceIdx);
    if (!objStr) continue;
    try {
      const parsedMedia = JSON.parse(objStr) as unknown;
      best = considerResult(best, findBestPostInJson(parsedMedia, shortcode));
    } catch {
      // skip
    }
  }

  // If we already found a rich structured carousel result, return it right away
  if (best && best.structured && best.slides.length >= 2) {
    return best;
  }

  // 6. Unstructured HTML / string fallback (scans all carousel display_url / img tags)
  const urls: string[] = [];
  const seen = new Set<string>();
  const addUrl = (raw: string) => {
    const clean = decodeHtmlEntities(unescapeJsonString(raw)).trim();
    if (!/^https:\/\/[a-z0-9.-]*(?:cdninstagram\.com|fbcdn\.net)\//i.test(clean)) return;
    if (/profile_pic|s150x150|s320x320|\/t51\.2885-19\//i.test(clean)) return;
    const dedupKey = getImageDedupKey(clean);
    if (seen.has(dedupKey)) return;
    seen.add(dedupKey);
    urls.push(clean);
  };

  // Prefer scoping inside edge_sidecar_to_children block if present in raw text
  const sidecarIdx = html.indexOf('edge_sidecar_to_children');
  if (sidecarIdx !== -1) {
    const sidecarBrace = html.indexOf('{', sidecarIdx);
    if (sidecarBrace !== -1) {
      const sidecarBlock = extractBalancedJson(html, sidecarBrace);
      if (sidecarBlock) {
        const displayInSidecar = sidecarBlock.matchAll(/"display_url"\s*:\s*"([^"]+)"/g);
        for (const m of displayInSidecar) {
          addUrl(m[1]);
        }
      }
    }
  }

  if (urls.length === 0) {
    const displayMatches = html.matchAll(/"display_url"\s*:\s*"([^"]+)"/g);
    for (const m of displayMatches) {
      addUrl(m[1]);
    }
  }

  if (urls.length === 0) {
    const imgMatches = html.matchAll(/<img[^>]+class="[^"]*EmbeddedMediaImage[^"]*"[^>]+src="([^"]+)"/gi);
    for (const m of imgMatches) {
      addUrl(m[1]);
    }
  }

  if (urls.length > 0) {
    const userMatch = html.match(/class="UsernameText"[^>]*>([^<]+)</i);
    const username = userMatch ? decodeHtmlEntities(userMatch[1]).trim() : best?.username || 'instagram';
    const fallbackRes: ParsedPostResult = {
      shortcode,
      username,
      caption: best?.caption || '',
      slides: urls.map((u, idx) => ({
        id: `${shortcode}_${idx + 1}`,
        type: 'image',
        imageUrl: u,
      })),
      structured: false,
    };
    best = considerResult(best, fallbackRes);
  }

  return best;
}

async function tryInstagramEmbed(
  shortcode: string,
  cookieJar: CookieJar,
  signal: AbortSignal
): Promise<ParsedPostResult | null> {
  const endpoints = [
    `https://www.instagram.com/p/${shortcode}/embed/captioned/`,
    `https://www.instagram.com/p/${shortcode}/embed/`,
  ];

  let best: ParsedPostResult | null = null;
  for (const url of endpoints) {
    try {
      const { res } = await fetchIgWithSafeRedirects(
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
      if (!res.ok) {
        await res.body?.cancel().catch(() => {});
        continue;
      }
      const html = await res.text();
      best = considerResult(best, parseInstagramHtml(html, shortcode));
      if (best && best.structured && best.slides.length >= 2) {
        return best;
      }
    } catch {
      // try next
    }
  }
  return best;
}

async function tryInstagramPostHtml(
  shortcode: string,
  cookieJar: CookieJar,
  signal: AbortSignal
): Promise<ParsedPostResult | null> {
  try {
    const { res } = await fetchIgWithSafeRedirects(
      `https://www.instagram.com/p/${shortcode}/`,
      {
        'User-Agent': IG_BROWSER_UA,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
        'Sec-Fetch-Dest': 'document',
        'Sec-Fetch-Mode': 'navigate',
        'Sec-Fetch-Site': 'none',
        'Upgrade-Insecure-Requests': '1',
      },
      signal,
      cookieJar
    );
    if (!res.ok) {
      await res.body?.cancel().catch(() => {});
      return null;
    }
    const html = await res.text();
    return parseInstagramHtml(html, shortcode);
  } catch {
    return null;
  }
}

async function tryInstagramGraphql(
  shortcode: string,
  cookieJar: CookieJar,
  signal: AbortSignal
): Promise<ParsedPostResult | null> {
  const csrf = cookieJar.get('csrftoken');
  const baseHeaders: Record<string, string> = {
    'User-Agent': IG_BROWSER_UA,
    Accept: '*/*',
    'Accept-Language': 'en-US,en;q=0.9',
    'X-IG-App-ID': IG_APP_ID,
    'X-ASBD-ID': '129477',
    'X-Requested-With': 'XMLHttpRequest',
    Origin: 'https://www.instagram.com',
    Referer: `https://www.instagram.com/p/${shortcode}/`,
    'Sec-Fetch-Dest': 'empty',
    'Sec-Fetch-Mode': 'cors',
    'Sec-Fetch-Site': 'same-origin',
    ...(csrf ? { 'X-CSRFToken': csrf } : {}),
  };

  let best: ParsedPostResult | null = null;

  // Modern doc_id POST GraphQL endpoint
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

      const { res } = await fetchIgWithSafeRedirects(
        'https://www.instagram.com/graphql/query',
        {
          ...baseHeaders,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        signal,
        cookieJar,
        'POST',
        formBody
      );
      if (!res.ok) {
        await res.body?.cancel().catch(() => {});
        continue;
      }
      const json = (await res.json().catch(() => null)) as unknown;
      if (!json) continue;
      best = considerResult(best, findBestPostInJson(json, shortcode));
      if (best && best.structured && best.slides.length >= 2) {
        return best;
      }
    } catch {
      // try next doc_id
    }
  }

  // Legacy GET query_hash fallback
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
      const { res } = await fetchIgWithSafeRedirects(endpoint, baseHeaders, signal, cookieJar);
      if (!res.ok) {
        await res.body?.cancel().catch(() => {});
        continue;
      }
      const json = (await res.json().catch(() => null)) as unknown;
      if (!json) continue;
      best = considerResult(best, findBestPostInJson(json, shortcode));
      if (best && best.structured && best.slides.length >= 2) {
        return best;
      }
    } catch {
      // continue
    }
  }

  return best;
}

async function tryInstagramV1MediaInfo(
  shortcode: string,
  cookieJar: CookieJar,
  signal: AbortSignal
): Promise<ParsedPostResult | null> {
  const mediaId = shortcodeToMediaId(shortcode);
  if (!mediaId) return null;

  const csrf = cookieJar.get('csrftoken');
  try {
    const { res } = await fetchIgWithSafeRedirects(
      `https://www.instagram.com/api/v1/media/${mediaId}/info/`,
      {
        'User-Agent': IG_BROWSER_UA,
        Accept: '*/*',
        'Accept-Language': 'en-US,en;q=0.9',
        'X-IG-App-ID': IG_APP_ID,
        'X-ASBD-ID': '129477',
        'X-Requested-With': 'XMLHttpRequest',
        Referer: `https://www.instagram.com/p/${shortcode}/`,
        ...(csrf ? { 'X-CSRFToken': csrf } : {}),
      },
      signal,
      cookieJar
    );
    if (!res.ok) {
      await res.body?.cancel().catch(() => {});
      return null;
    }
    const json = (await res.json().catch(() => null)) as unknown;
    if (!json) return null;
    return findBestPostInJson(json, shortcode);
  } catch {
    return null;
  }
}

async function tryInstagramJsonEndpoint(
  shortcode: string,
  cookieJar: CookieJar,
  signal: AbortSignal
): Promise<ParsedPostResult | null> {
  const csrf = cookieJar.get('csrftoken');
  try {
    const { res } = await fetchIgWithSafeRedirects(
      `https://www.instagram.com/p/${shortcode}/?__a=1&__d=dis`,
      {
        'User-Agent': IG_BROWSER_UA,
        Accept: 'application/json',
        'X-IG-App-ID': IG_APP_ID,
        'X-Requested-With': 'XMLHttpRequest',
        Referer: `https://www.instagram.com/p/${shortcode}/`,
        ...(csrf ? { 'X-CSRFToken': csrf } : {}),
      },
      signal,
      cookieJar
    );
    if (!res.ok) {
      await res.body?.cancel().catch(() => {});
      return null;
    }
    const json = (await res.json().catch(() => null)) as unknown;
    if (!json) return null;
    return findBestPostInJson(json, shortcode);
  } catch {
    return null;
  }
}

async function tryInstagramMetaFallback(
  shortcode: string,
  signal: AbortSignal
): Promise<ParsedPostResult | null> {
  for (const ua of IG_CRAWLER_UAS) {
    try {
      const { res } = await fetchIgWithSafeRedirects(
        `https://www.instagram.com/p/${shortcode}/`,
        {
          'User-Agent': ua,
          Accept: 'text/html,application/xhtml+xml,*/*;q=0.8',
          'Accept-Language': 'en-US,en;q=0.9',
        },
        signal
      );
      if (!res.ok) {
        await res.body?.cancel().catch(() => {});
        continue;
      }
      const html = await res.text();
      // Try full JSON parsing first in case crawler HTML includes carousel data
      const parsedFromHtml = parseInstagramHtml(html, shortcode);
      if (parsedFromHtml && parsedFromHtml.slides.length >= 2) {
        return parsedFromHtml;
      }

      const ogImageMatch =
        html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i) ||
        html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i);
      const ogTitleMatch =
        html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i) ||
        html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:title["']/i);

      if (ogImageMatch?.[1]) {
        const imgUrl = decodeHtmlEntities(ogImageMatch[1]);
        if (!isSafeHttpsImageUrl(imgUrl)) continue;
        const titleRaw = ogTitleMatch?.[1] ? decodeHtmlEntities(ogTitleMatch[1]) : '';
        const authorMatch = titleRaw.match(/\(@?([A-Za-z0-9._]+)\)/);
        const username = authorMatch?.[1] || 'instagram';
        const caption = titleRaw
          .replace(/^[^:]+:\s*/, '')
          .replace(/^["']|["']$/g, '')
          .trim()
          .slice(0, 200);
        return {
          shortcode,
          username,
          caption,
          slides: [
            {
              id: `${shortcode}_1`,
              type: 'image',
              imageUrl: imgUrl,
            },
          ],
          structured: false,
        };
      }
    } catch {
      // try next crawler UA
    }
  }
  return null;
}

async function tryBackendFallback(
  cleanUrl: string,
  shortcode: string,
  cookies: string,
  proxyUrl: string,
  userAgent: string,
  signal: AbortSignal
): Promise<ParsedPostResult | null> {
  const backendBaseUrl = getYtdlpBackendUrl();
  if (!backendBaseUrl) return null;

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

    if (!res.ok) return null;
    const json = (await res.json().catch(() => null)) as {
      success?: boolean;
      data?: {
        author?: string;
        title?: string;
        thumbnail?: string;
        slides?: Array<{ imageUrl?: string; url?: string; width?: number; height?: number; type?: string }>;
      };
    } | null;

    const data = json?.data;
    if (!data) return null;

    const rawSlides: RawMediaSlide[] = [];
    const seen = new Set<string>();
    if (Array.isArray(data.slides) && data.slides.length > 0) {
      data.slides.forEach((s, idx) => {
        const u = s.imageUrl || s.url;
        if (u && isSafeHttpsImageUrl(u)) {
          const key = getImageDedupKey(u);
          if (seen.has(key)) return;
          seen.add(key);
          rawSlides.push({
            id: `${shortcode}_${idx + 1}`,
            type: s.type === 'video' ? 'video' : 'image',
            imageUrl: u,
            width: s.width,
            height: s.height,
          });
        }
      });
    } else if (data.thumbnail && isSafeHttpsImageUrl(data.thumbnail)) {
      rawSlides.push({
        id: `${shortcode}_1`,
        type: 'image',
        imageUrl: data.thumbnail,
      });
    }

    if (rawSlides.length === 0) return null;

    return {
      shortcode,
      username: (data.author || 'instagram').replace(/^@/, ''),
      caption: (data.title || '').slice(0, 200),
      slides: rawSlides,
      structured: Array.isArray(data.slides) && data.slides.length > 1,
    };
  } catch {
    return null;
  }
}

export async function POST(req: NextRequest) {
  const blocked = await checkPageApiAvailability('instagram-photo-download');
  if (blocked) return blocked;

  const minRl = checkRateLimit(req, 'ig-photos-min', 25, 60_000);
  if (!minRl.allowed) {
    return NextResponse.json(
      { success: false, error: 'Too many requests. Please wait a minute and try again.' },
      { status: 429, headers: { 'Retry-After': String(minRl.retryAfterSeconds) } }
    );
  }
  const hourRl = checkRateLimit(req, 'ig-photos-hr', 120, 3_600_000);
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
        { success: false, error: 'Please paste a valid Instagram photo or carousel post link.' },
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
          error: 'Please paste a valid public Instagram link (instagram.com/p/... or /reel/...).',
        },
        { status: 400 }
      );
    }

    if (/\/reels?\/audio\//i.test(parsedUrl.pathname)) {
      return NextResponse.json(
        {
          success: false,
          error: 'Instagram audio library links do not contain photos. Paste a photo or carousel post link instead.',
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
      const shortcode = await resolveShortcode(cleanUrl, cookieJar, controller.signal);
      if (!shortcode) {
        return NextResponse.json(
          {
            success: false,
            error: 'Could not detect an Instagram post ID. Please make sure the link points to a public post (/p/...).',
          },
          { status: 400 }
        );
      }

      let bestResult: ParsedPostResult | null = null;
      const hasRichCarousel = () => Boolean(bestResult && bestResult.structured && bestResult.slides.length >= 2);

      // 1. Embed page first (also primes anonymous csrftoken/ig_did cookies for GraphQL!)
      bestResult = considerResult(bestResult, await tryInstagramEmbed(shortcode, cookieJar, controller.signal));

      // 2. Main post HTML page (<script type="application/json"> Relay payloads)
      if (!hasRichCarousel()) {
        bestResult = considerResult(
          bestResult,
          await tryInstagramPostHtml(shortcode, cookieJar, controller.signal)
        );
      }

      // 3. GraphQL query using primed/CMS cookies + X-CSRFToken
      if (!hasRichCarousel()) {
        bestResult = considerResult(
          bestResult,
          await tryInstagramGraphql(shortcode, cookieJar, controller.signal)
        );
      }

      // 4. Web API v1 media/{id}/info/ (great when session cookies are available)
      if (!hasRichCarousel()) {
        bestResult = considerResult(
          bestResult,
          await tryInstagramV1MediaInfo(shortcode, cookieJar, controller.signal)
        );
      }

      // 5. Legacy ?__a=1&__d=dis JSON endpoint
      if (!hasRichCarousel()) {
        bestResult = considerResult(
          bestResult,
          await tryInstagramJsonEndpoint(shortcode, cookieJar, controller.signal)
        );
      }

      // 6. VPS backend fallback (returns slides[] if updated backend exposes carousel entries)
      if (!hasRichCarousel()) {
        bestResult = considerResult(
          bestResult,
          await tryBackendFallback(
            cleanUrl,
            shortcode,
            rawCookies,
            proxyUrl,
            userAgent,
            controller.signal
          )
        );
      }

      // 7. Last-resort OpenGraph meta fallback (single cover image only if everything else failed)
      if (!bestResult || bestResult.slides.length === 0) {
        bestResult = considerResult(
          bestResult,
          await tryInstagramMetaFallback(shortcode, controller.signal)
        );
      }

      clearTimeout(timeout);

      if (!bestResult || bestResult.slides.length === 0) {
        const failMsg =
          'Could not extract photos from this Instagram post. Make sure the account is public and the link is valid.';
        await recordDownloadEvent({
          platform: 'instagram',
          videoUrl: cleanUrl,
          status: 'FAILED',
          errorMessage: failMsg,
          errorCode: 'IG_PHOTOS_EXTRACT_FAILED',
          locale,
        });
        return NextResponse.json({ success: false, error: failMsg }, { status: 422 });
      }

      const fileBase = sanitizeFileBase(bestResult.username, bestResult.shortcode);
      const validSlides = bestResult.slides.filter((s) => isSafeHttpsImageUrl(s.imageUrl));
      if (validSlides.length === 0) {
        return NextResponse.json(
          { success: false, error: 'No valid photo URLs were found for this Instagram post.' },
          { status: 422 }
        );
      }

      const slides: ExtractedSlide[] = validSlides.map((s, idx) => {
        const slideNum = String(idx + 1).padStart(2, '0');
        const ext = inferImageExt(s.imageUrl);
        const filename = `${fileBase}_${bestResult!.shortcode}_${slideNum}.${ext}`;
        const previewUrl = buildSignedDownloadProxyUrl(s.imageUrl, filename, true);
        const downloadUrl = buildSignedDownloadProxyUrl(s.imageUrl, filename, false);

        return {
          index: idx + 1,
          id: `${bestResult!.shortcode}_${idx + 1}`,
          type: s.type,
          previewUrl,
          downloadUrl,
          ...(s.width ? { width: s.width } : {}),
          ...(s.height ? { height: s.height } : {}),
          format: ext.toUpperCase(),
          filename,
        };
      });

      const title =
        bestResult.caption ||
        (slides.length > 1
          ? `Instagram Carousel (${slides.length} Photos) by @${bestResult.username}`
          : `Instagram Photo by @${bestResult.username}`);

      await recordDownloadEvent({
        platform: 'instagram',
        videoUrl: cleanUrl,
        status: 'SUCCESS',
        quality: `${slides.length} photo${slides.length > 1 ? 's' : ''}`,
        locale,
      });

      return NextResponse.json({
        success: true,
        data: {
          id: `ig_photos_${bestResult.shortcode}`,
          shortcode: bestResult.shortcode,
          originalUrl: cleanUrl,
          title,
          author: `@${bestResult.username}`,
          username: bestResult.username,
          caption: bestResult.caption,
          totalSlides: slides.length,
          zipFilename: `${fileBase}_${bestResult.shortcode}_${slides.length}_photos.zip`,
          thumbnail: slides[0].previewUrl,
          slides,
        },
      });
    } finally {
      clearTimeout(timeout);
    }
  } catch (err: unknown) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    const message = isAbort
      ? 'Request timed out while loading Instagram photos. Please try again.'
      : err instanceof Error
      ? err.message
      : 'Failed to process Instagram photo link.';
    return NextResponse.json(
      { success: false, error: message },
      { status: isAbort ? 504 : 500 }
    );
  }
}
