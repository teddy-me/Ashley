import { NextRequest, NextResponse } from 'next/server';
import { getPlatformConfigsCached, recordDownloadEvent } from '@/lib/cms-store';
import { buildSignedDownloadProxyUrl } from '@/lib/download-token';
import { checkRateLimit } from '@/lib/rate-limit';
import { getYtdlpBackendUrl } from '@/lib/ytdlp-backend';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const IG_BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';
const IG_MOBILE_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const IG_CRAWLER_UAS = [
  'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)',
  'Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)',
  'Twitterbot/1.0',
];

const IG_APP_ID = '936619743392459';
const IG_GRAPHQL_DOC_IDS = ['10015901848480474', '8845758582119845', '7153676471419372'];
const IG_QUERY_HASHES = ['b3055c01b4b222b8a47dc12b090e4e64', '2b0673e0dc4580674a88d426fe00ea90'];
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

function sanitizeFileBase(text: string, fallback: string): string {
  const cleaned = text
    .replace(/[^\w.\-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32);
  return cleaned || `instagram_${fallback}`;
}

async function fetchIgWithSafeRedirects(
  initialUrl: string,
  headers: Record<string, string>,
  signal: AbortSignal,
  method: 'GET' | 'POST' = 'GET',
  body?: string
): Promise<{ res: Response; finalUrl: string }> {
  let currentUrl = assertSafeInstagramUrl(initialUrl).toString();

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const res = await fetch(currentUrl, {
      method: hop === 0 ? method : 'GET',
      headers,
      body: hop === 0 ? body : undefined,
      redirect: 'manual',
      signal,
      cache: 'no-store',
    });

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
  cookies: string,
  signal: AbortSignal
): Promise<string | null> {
  const direct = extractShortcodeFromUrl(cleanUrl);
  if (direct) return direct;

  try {
    const headers: Record<string, string> = {
      'User-Agent': IG_MOBILE_UA,
      Accept: 'text/html,application/xhtml+xml,*/*;q=0.8',
    };
    if (cookies) headers['Cookie'] = cookies;

    const { res, finalUrl } = await fetchIgWithSafeRedirects(cleanUrl, headers, signal);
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
      .filter((r): r is Record<string, unknown> => Boolean(r && typeof r === 'object' && typeof (r as Record<string, unknown>).src === 'string'))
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
  const shortcode = typeof media.shortcode === 'string' && media.shortcode ? media.shortcode : fallbackShortcode;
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

  // Format 1: GraphQL / Embed edge_sidecar_to_children
  const sidecar = media.edge_sidecar_to_children as { edges?: Array<{ node?: Record<string, unknown> }> } | undefined;
  if (Array.isArray(sidecar?.edges) && sidecar.edges.length > 0) {
    for (const edge of sidecar.edges) {
      const node = edge?.node;
      if (!node || typeof node !== 'object') continue;
      const bestImg = pickBestCandidateImage(node);
      if (!bestImg) continue;
      const isVideo = Boolean(node.is_video) || typeof node.video_url === 'string';
      slides.push({
        id: String(node.id || node.shortcode || `slide_${slides.length + 1}`),
        type: isVideo ? 'video' : 'image',
        imageUrl: bestImg.url,
        videoUrl: typeof node.video_url === 'string' ? node.video_url : undefined,
        width: bestImg.width,
        height: bestImg.height,
      });
    }
  }

  // Format 2: Private/Web API v1 carousel_media
  if (slides.length === 0 && Array.isArray(media.carousel_media) && media.carousel_media.length > 0) {
    for (const rawItem of media.carousel_media) {
      if (!rawItem || typeof rawItem !== 'object') continue;
      const node = rawItem as Record<string, unknown>;
      const bestImg = pickBestCandidateImage(node);
      if (!bestImg) continue;
      const videoVersions = node.video_versions as Array<{ url?: string }> | undefined;
      const isVideo = node.media_type === 2 || (Array.isArray(videoVersions) && videoVersions.length > 0);
      slides.push({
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
      slides.push({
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
  };
}

function findShortcodeMediaRecursive(obj: unknown, depth: number = 0): Record<string, unknown> | null {
  if (!obj || typeof obj !== 'object' || depth > 8) return null;
  const rec = obj as Record<string, unknown>;

  if (rec.xdt_shortcode_media && typeof rec.xdt_shortcode_media === 'object') {
    return rec.xdt_shortcode_media as Record<string, unknown>;
  }
  if (rec.shortcode_media && typeof rec.shortcode_media === 'object') {
    return rec.shortcode_media as Record<string, unknown>;
  }
  if (Array.isArray(rec.items) && rec.items.length > 0 && rec.items[0] && typeof rec.items[0] === 'object') {
    const item = rec.items[0] as Record<string, unknown>;
    if (item.carousel_media || item.image_versions2 || item.display_url) {
      return item;
    }
  }
  if (rec.edge_sidecar_to_children || rec.carousel_media) {
    return rec;
  }

  for (const val of Object.values(rec)) {
    if (val && typeof val === 'object') {
      const hit = findShortcodeMediaRecursive(val, depth + 1);
      if (hit) return hit;
    }
  }
  return null;
}

function parseEmbedHtml(html: string, shortcode: string): ParsedPostResult | null {
  // 1. Parse JSON string passed to __additionalDataLoaded or contextJSON
  const contextMatch = html.match(/"contextJSON"\s*:\s*"((?:\\.|[^"\\])*)"/);
  if (contextMatch) {
    try {
      const decodedStr = JSON.parse(`"${contextMatch[1]}"`) as string;
      const parsedCtx = JSON.parse(decodedStr) as unknown;
      const mediaNode = findShortcodeMediaRecursive(parsedCtx);
      if (mediaNode) {
        const res = parseMediaNode(mediaNode, shortcode);
        if (res && res.slides.length > 0) return res;
      }
    } catch {
      // continue to next strategy
    }
  }

  // 2. Parse gql_data embedded in script tag
  const gqlMatch = html.match(/"gql_data"\s*:\s*(\{[\s\S]*?\})\s*,\s*"/);
  if (gqlMatch) {
    try {
      const parsedGql = JSON.parse(gqlMatch[1]) as unknown;
      const mediaNode = findShortcodeMediaRecursive(parsedGql);
      if (mediaNode) {
        const res = parseMediaNode(mediaNode, shortcode);
        if (res && res.slides.length > 0) return res;
      }
    } catch {
      // ignore
    }
  }

  // 3. Parse window.__additionalDataLoaded(...) payload
  const additionalMatch = html.match(/window\.__additionalDataLoaded\([^,]+,\s*(\{[\s\S]*?\})\s*\);/);
  if (additionalMatch) {
    try {
      const parsedAdd = JSON.parse(additionalMatch[1]) as unknown;
      const mediaNode = findShortcodeMediaRecursive(parsedAdd);
      if (mediaNode) {
        const res = parseMediaNode(mediaNode, shortcode);
        if (res && res.slides.length > 0) return res;
      }
    } catch {
      // ignore
    }
  }

  // 4. Fallback: scrape EmbeddedMediaImage src URLs + username from embed HTML
  const urls: string[] = [];
  const seen = new Set<string>();
  const addUrl = (raw: string) => {
    const clean = decodeHtmlEntities(unescapeJsonString(raw)).trim();
    if (!/^https:\/\/[a-z0-9.-]*(?:cdninstagram\.com|fbcdn\.net)\//i.test(clean)) return;
    if (/profile_pic|s150x150|s320x320|\/t51\.2885-19\//i.test(clean)) return;
    const baseKey = clean.split('?')[0];
    if (seen.has(baseKey)) return;
    seen.add(baseKey);
    urls.push(clean);
  };

  const displayMatches = html.matchAll(/"display_url"\s*:\s*"([^"]+)"/g);
  for (const m of displayMatches) {
    addUrl(m[1]);
  }

  if (urls.length === 0) {
    const imgMatches = html.matchAll(/<img[^>]+class="[^"]*EmbeddedMediaImage[^"]*"[^>]+src="([^"]+)"/gi);
    for (const m of imgMatches) {
      addUrl(m[1]);
    }
  }

  if (urls.length === 0) return null;

  const userMatch = html.match(/class="UsernameText"[^>]*>([^<]+)</i);
  const username = userMatch ? decodeHtmlEntities(userMatch[1]).trim() : 'instagram';

  return {
    shortcode,
    username,
    caption: '',
    slides: urls.map((u, idx) => ({
      id: `${shortcode}_${idx + 1}`,
      type: 'image',
      imageUrl: u,
    })),
  };
}

async function tryInstagramGraphql(
  shortcode: string,
  cookies: string,
  signal: AbortSignal
): Promise<ParsedPostResult | null> {
  const baseHeaders: Record<string, string> = {
    'User-Agent': IG_BROWSER_UA,
    Accept: '*/*',
    'Accept-Language': 'en-US,en;q=0.9',
    'X-IG-App-ID': IG_APP_ID,
    'X-ASBD-ID': '129477',
    'X-Requested-With': 'XMLHttpRequest',
    Origin: 'https://www.instagram.com',
    Referer: `https://www.instagram.com/p/${shortcode}/`,
  };
  if (cookies) baseHeaders['Cookie'] = cookies;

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
        'POST',
        formBody
      );
      if (!res.ok) {
        await res.body?.cancel().catch(() => {});
        continue;
      }
      const json = (await res.json().catch(() => null)) as unknown;
      const mediaNode = findShortcodeMediaRecursive(json);
      if (mediaNode) {
        const parsed = parseMediaNode(mediaNode, shortcode);
        if (parsed && parsed.slides.length > 0) return parsed;
      }
    } catch {
      // try next doc_id
    }
  }

  // Legacy GET query_hash fallback
  for (const queryHash of IG_QUERY_HASHES) {
    try {
      const endpoint = `https://www.instagram.com/graphql/query/?query_hash=${queryHash}&variables=${encodeURIComponent(
        JSON.stringify({ shortcode, child_comment_count: 0, fetch_comment_count: 0, parent_comment_count: 0, has_threaded_comments: false })
      )}`;
      const { res } = await fetchIgWithSafeRedirects(endpoint, baseHeaders, signal);
      if (!res.ok) {
        await res.body?.cancel().catch(() => {});
        continue;
      }
      const json = (await res.json().catch(() => null)) as unknown;
      const mediaNode = findShortcodeMediaRecursive(json);
      if (mediaNode) {
        const parsed = parseMediaNode(mediaNode, shortcode);
        if (parsed && parsed.slides.length > 0) return parsed;
      }
    } catch {
      // continue
    }
  }

  return null;
}

async function tryInstagramEmbed(
  shortcode: string,
  cookies: string,
  signal: AbortSignal
): Promise<ParsedPostResult | null> {
  const endpoints = [
    `https://www.instagram.com/p/${shortcode}/embed/captioned/`,
    `https://www.instagram.com/p/${shortcode}/embed/`,
  ];

  for (const url of endpoints) {
    try {
      const headers: Record<string, string> = {
        'User-Agent': IG_BROWSER_UA,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
        Referer: 'https://www.instagram.com/',
      };
      if (cookies) headers['Cookie'] = cookies;

      const { res } = await fetchIgWithSafeRedirects(url, headers, signal);
      if (!res.ok) {
        await res.body?.cancel().catch(() => {});
        continue;
      }
      const html = await res.text();
      const parsed = parseEmbedHtml(html, shortcode);
      if (parsed && parsed.slides.length > 0) return parsed;
    } catch {
      // try next
    }
  }
  return null;
}

async function tryInstagramJsonEndpoint(
  shortcode: string,
  cookies: string,
  signal: AbortSignal
): Promise<ParsedPostResult | null> {
  try {
    const headers: Record<string, string> = {
      'User-Agent': IG_BROWSER_UA,
      Accept: 'application/json',
      'X-IG-App-ID': IG_APP_ID,
      Referer: `https://www.instagram.com/p/${shortcode}/`,
    };
    if (cookies) headers['Cookie'] = cookies;

    const { res } = await fetchIgWithSafeRedirects(
      `https://www.instagram.com/p/${shortcode}/?__a=1&__d=dis`,
      headers,
      signal
    );
    if (!res.ok) {
      await res.body?.cancel().catch(() => {});
      return null;
    }
    const json = (await res.json().catch(() => null)) as unknown;
    const mediaNode = findShortcodeMediaRecursive(json);
    if (!mediaNode) return null;
    return parseMediaNode(mediaNode, shortcode);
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
        const caption = titleRaw.replace(/^[^:]+:\s*/, '').replace(/^["']|["']$/g, '').trim().slice(0, 200);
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
        slides?: Array<{ imageUrl?: string; url?: string; width?: number; height?: number }>;
      };
    } | null;

    const data = json?.data;
    if (!data) return null;

    const rawSlides: RawMediaSlide[] = [];
    if (Array.isArray(data.slides) && data.slides.length > 0) {
      data.slides.forEach((s, idx) => {
        const u = s.imageUrl || s.url;
        if (u && /^https?:\/\//i.test(u)) {
          rawSlides.push({
            id: `${shortcode}_${idx + 1}`,
            type: 'image',
            imageUrl: u,
            width: s.width,
            height: s.height,
          });
        }
      });
    } else if (data.thumbnail && /^https?:\/\//i.test(data.thumbnail)) {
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
    };
  } catch {
    return null;
  }
}

export async function POST(req: NextRequest) {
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

    const cookies = igCfg?.cookies?.trim() || '';
    const proxyUrl = igCfg?.proxyUrl?.trim() || '';
    const userAgent = igCfg?.userAgent?.trim() || '';

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 24000);

    try {
      const shortcode = await resolveShortcode(cleanUrl, cookies, controller.signal);
      if (!shortcode) {
        return NextResponse.json(
          {
            success: false,
            error: 'Could not detect an Instagram post ID. Please make sure the link points to a public post (/p/...).',
          },
          { status: 400 }
        );
      }

      // Run extraction cascade from richest carousel source to single-image fallback
      let result: ParsedPostResult | null = await tryInstagramGraphql(
        shortcode,
        cookies,
        controller.signal
      );

      if (!result || result.slides.length === 0) {
        result = await tryInstagramEmbed(shortcode, cookies, controller.signal);
      }

      if (!result || result.slides.length === 0) {
        result = await tryInstagramJsonEndpoint(shortcode, cookies, controller.signal);
      }

      if (!result || result.slides.length === 0) {
        result = await tryInstagramMetaFallback(shortcode, controller.signal);
      }

      if (!result || result.slides.length === 0) {
        result = await tryBackendFallback(
          cleanUrl,
          shortcode,
          cookies,
          proxyUrl,
          userAgent,
          controller.signal
        );
      }

      clearTimeout(timeout);

      if (!result || result.slides.length === 0) {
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

      const fileBase = sanitizeFileBase(result.username, result.shortcode);
      const validSlides = result.slides.filter((s) => isSafeHttpsImageUrl(s.imageUrl));
      if (validSlides.length === 0) {
        return NextResponse.json(
          { success: false, error: 'No valid photo URLs were found for this Instagram post.' },
          { status: 422 }
        );
      }
      const slides: ExtractedSlide[] = validSlides.map((s, idx) => {
        const slideNum = String(idx + 1).padStart(2, '0');
        const ext = inferImageExt(s.imageUrl);
        const filename = `${fileBase}_${result.shortcode}_${slideNum}.${ext}`;
        const previewUrl = buildSignedDownloadProxyUrl(s.imageUrl, filename, true);
        const downloadUrl = buildSignedDownloadProxyUrl(s.imageUrl, filename, false);

        return {
          index: idx + 1,
          id: `${result!.shortcode}_${idx + 1}`,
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
        result.caption ||
        (slides.length > 1
          ? `Instagram Carousel (${slides.length} Photos) by @${result.username}`
          : `Instagram Photo by @${result.username}`);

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
          id: `ig_photos_${result.shortcode}`,
          shortcode: result.shortcode,
          originalUrl: cleanUrl,
          title,
          author: `@${result.username}`,
          username: result.username,
          caption: result.caption,
          totalSlides: slides.length,
          zipFilename: `${fileBase}_${result.shortcode}_${slides.length}_photos.zip`,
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
