import { NextRequest, NextResponse } from 'next/server';
import { getYtdlpBackendUrl } from '@/lib/ytdlp-backend';
import {
  assertSafeRemoteMediaUrl,
  verifyDownloadUrlSignature,
} from '@/lib/download-token';
import { checkRateLimit } from '@/lib/rate-limit';
import { getPageVisibilityMap } from '@/lib/cms-store';
import {
  DRAFT_UNAVAILABLE_MESSAGE,
  PAUSED_MAINTENANCE_MESSAGE,
} from '@/lib/page-visibility';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const MAX_PROXY_BYTES = 512 * 1024 * 1024; // 512 MB hard stream cap
const MAX_REDIRECTS = 5;

function makeDownloadErrorResponse(
  req: NextRequest,
  status: number,
  message: string,
  dl: string
) {
  const accept = (req.headers.get('accept') || '').toLowerCase();
  if (dl !== '0' && accept.includes('text/html')) {
    const safeMsg = message
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
    const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Download Error</title><style>body{font-family:system-ui,-apple-system,sans-serif;background:#f8fafc;color:#0f172a;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:16px}.card{background:#fff;border:1px solid #e2e8f0;border-radius:16px;padding:24px;max-width:420px;text-align:center;box-shadow:0 8px 24px rgba(15,23,42,.06)}h1{font-size:18px;margin:0 0 8px}p{font-size:14px;color:#475569;margin:0 0 18px;line-height:1.5}button{background:#0f172a;color:#fff;border:0;border-radius:10px;padding:10px 18px;font-size:14px;font-weight:600;cursor:pointer}</style></head><body><div class="card"><h1>Download Failed</h1><p>${safeMsg}</p><button onclick="history.back()">Go Back</button></div></body></html>`;
    return new NextResponse(html, {
      status,
      headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }
  return NextResponse.json({ success: false, error: message }, { status });
}

const DEFAULT_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

function sanitizeFilename(rawName: string): string {
  const cleaned = rawName
    .replace(/[^\w.\- ]+/g, '_')
    .replace(/\s+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 80);

  if (!cleaned) return 'SaveVibe_Video.mp4';
  if (/\.(mp4|m4a|mp3|webm|mkv|jpg|jpeg|png|webp|avif|gif|zip)$/i.test(cleaned)) return cleaned;
  return `${cleaned}.mp4`;
}

function buildUpstreamHeaders(req: NextRequest, parsedUrl: URL): Record<string, string> {
  const headers: Record<string, string> = {
    'User-Agent': DEFAULT_USER_AGENT,
    Accept: '*/*',
    'Accept-Language': 'en-US,en;q=0.9',
  };

  const lowerHost = parsedUrl.hostname.toLowerCase();
  if (lowerHost.includes('youtube') || lowerHost.includes('youtu.be') || lowerHost.includes('googlevideo')) {
    headers['Referer'] = 'https://www.youtube.com/';
  } else if (lowerHost.includes('tiktok') || lowerHost.includes('tikwm') || lowerHost.includes('byteoversea')) {
    headers['Referer'] = 'https://www.tiktok.com/';
  } else if (lowerHost.includes('fbcdn') || lowerHost.includes('facebook')) {
    headers['Referer'] = 'https://www.facebook.com/';
  } else if (lowerHost.includes('instagram') || lowerHost.includes('cdninstagram')) {
    headers['Referer'] = 'https://www.instagram.com/';
  } else if (lowerHost.includes('redd.it') || lowerHost.includes('reddit')) {
    headers['Referer'] = 'https://www.reddit.com/';
  } else if (lowerHost.includes('audiomack')) {
    headers['Referer'] = 'https://audiomack.com/';
  }

  const rangeHeader = req.headers.get('range');
  if (rangeHeader) {
    headers['Range'] = rangeHeader;
  }

  return headers;
}

async function validateDownloadParams(req: NextRequest) {
  const { searchParams } = req.nextUrl;
  const rawUrl = searchParams.get('url')?.trim();
  const rawFilename = searchParams.get('filename')?.trim() || 'SaveVibe_Video.mp4';
  const dl = searchParams.get('dl') ?? '1';
  const exp = searchParams.get('exp');
  const sig = searchParams.get('sig');

  if (!rawUrl) {
    return {
      error: makeDownloadErrorResponse(req, 400, 'Missing url parameter.', dl),
    };
  }

  if (rawUrl.length > 4096) {
    return {
      error: makeDownloadErrorResponse(req, 400, 'Media URL exceeds allowed length.', dl),
    };
  }

  if (!verifyDownloadUrlSignature(rawUrl, exp, sig)) {
    return {
      error: makeDownloadErrorResponse(
        req,
        403,
        'Download link signature is missing or expired. Please fetch the video link again.',
        dl
      ),
    };
  }

  const backendBaseUrl = getYtdlpBackendUrl();
  try {
    const parsedUrl = await assertSafeRemoteMediaUrl(rawUrl, backendBaseUrl);
    const visibility = await getPageVisibilityMap();
    const host = parsedUrl.hostname.toLowerCase();

    const checkStatus = (status: 'active' | 'paused' | 'draft') => {
      if (status === 'active') return null;
      return makeDownloadErrorResponse(
        req,
        status === 'paused' ? 503 : 403,
        status === 'paused' ? PAUSED_MAINTENANCE_MESSAGE : DRAFT_UNAVAILABLE_MESSAGE,
        dl
      );
    };

    if (
      host.includes('youtube') ||
      host.includes('youtu.be') ||
      host.includes('googlevideo')
    ) {
      const errResp = checkStatus(visibility.youtube);
      if (errResp) return { error: errResp };
    } else if (
      host.includes('tiktok') ||
      host.includes('tikwm') ||
      host.includes('tiktokcdn')
    ) {
      const errResp = checkStatus(visibility.tiktok);
      if (errResp) return { error: errResp };
    } else if (
      host.includes('redd.it') ||
      host.includes('redditmedia') ||
      host.includes('reddit.com')
    ) {
      const errResp = checkStatus(visibility.reddit);
      if (errResp) return { error: errResp };
    } else if (host.includes('audiomack')) {
      const errResp = checkStatus(visibility['audiomack-downloader']);
      if (errResp) return { error: errResp };
    } else if (host.includes('fbcdn') || host.includes('facebook.com')) {
      const errResp = checkStatus(visibility.facebook);
      if (errResp) return { error: errResp };
    } else if (host.includes('cdninstagram') || host.includes('instagram.com')) {
      const igStatuses = [
        visibility.instagram,
        visibility['insta-audio'],
        visibility['instagram-photo-download'],
        visibility['instagram-story-downloader'],
        visibility['instagram-dp-downloader'],
      ];
      if (igStatuses.every((s) => s !== 'active')) {
        const status = igStatuses.includes('paused') ? 'paused' : 'draft';
        const errResp = checkStatus(status);
        if (errResp) return { error: errResp };
      }
    }

    return { parsedUrl, rawFilename, dl, backendBaseUrl };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Access to media URL is blocked.';
    const status = msg.includes('blocked') || msg.includes('Credentials') ? 403 : 400;
    return { error: makeDownloadErrorResponse(req, status, msg, dl) };
  }
}

async function fetchWithSafeRedirects(
  initialUrl: URL,
  method: 'GET' | 'HEAD',
  req: NextRequest,
  signal: AbortSignal,
  backendBaseUrl?: string,
  extraHeaders?: Record<string, string>
): Promise<Response> {
  let currentUrl = initialUrl;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const headers = {
      ...buildUpstreamHeaders(req, currentUrl),
      ...(extraHeaders || {}),
    };

    const res = await fetch(currentUrl.toString(), {
      method,
      headers,
      redirect: 'manual',
      signal,
      cache: 'no-store',
    });

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      await res.body?.cancel().catch(() => {});
      if (!location) {
        throw new Error('Upstream returned redirect without Location header.');
      }
      if (hop === MAX_REDIRECTS) {
        throw new Error('Too many redirects from upstream media host.');
      }
      const nextUrlStr = new URL(location, currentUrl).toString();
      currentUrl = await assertSafeRemoteMediaUrl(nextUrlStr, backendBaseUrl);
      continue;
    }

    return res;
  }

  throw new Error('Too many redirects from upstream media host.');
}

function inferMimeFromFilename(filename: string): string {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.avif')) return 'image/avif';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.zip')) return 'application/zip';
  if (lower.endsWith('.m4a')) return 'audio/mp4';
  if (lower.endsWith('.mp3')) return 'audio/mpeg';
  return 'video/mp4';
}

function buildDownloadResponseHeaders(
  upstreamRes: Response,
  rawFilename: string,
  dl: string
): Headers {
  const safeFilename = sanitizeFilename(rawFilename);
  const fallbackMime = inferMimeFromFilename(safeFilename);
  const upstreamType = upstreamRes.headers.get('content-type') || fallbackMime;
  const disposition = dl === '0' ? 'inline' : 'attachment';

  const responseHeaders = new Headers();
  responseHeaders.set(
    'Content-Type',
    upstreamType.includes('octet-stream') ? fallbackMime : upstreamType
  );
  responseHeaders.set(
    'Content-Disposition',
    `${disposition}; filename="${safeFilename}"; filename*=UTF-8''${encodeURIComponent(safeFilename)}`
  );
  responseHeaders.set('Cache-Control', 'private, no-store');
  responseHeaders.set('X-Content-Type-Options', 'nosniff');

  const contentLength = upstreamRes.headers.get('content-length');
  if (contentLength) {
    responseHeaders.set('Content-Length', contentLength);
  }

  const contentRange = upstreamRes.headers.get('content-range');
  if (contentRange) {
    responseHeaders.set('Content-Range', contentRange);
  }

  const acceptRanges = upstreamRes.headers.get('accept-ranges');
  responseHeaders.set('Accept-Ranges', acceptRanges || 'bytes');

  return responseHeaders;
}

function createCappedStream(
  body: ReadableStream<Uint8Array>,
  maxBytes: number
): ReadableStream<Uint8Array> {
  let bytesTransferred = 0;
  const reader = body.getReader();

  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      const { done, value } = await reader.read();
      if (done) {
        controller.close();
        return;
      }
      if (value) {
        bytesTransferred += value.byteLength;
        if (bytesTransferred > maxBytes) {
          await reader.cancel('Stream exceeded maximum allowed proxy size.').catch(() => {});
          controller.error(new Error('Media stream exceeded maximum allowed size.'));
          return;
        }
        controller.enqueue(value);
      }
    },
    async cancel(reason) {
      await reader.cancel(reason).catch(() => {});
    },
  });
}

export async function HEAD(req: NextRequest) {
  const rl = checkRateLimit(req, 'download', 60, 60_000);
  if (!rl.allowed) {
    return new NextResponse(null, {
      status: 429,
      headers: { 'Retry-After': String(rl.retryAfterSeconds) },
    });
  }

  const validated = await validateDownloadParams(req);
  if ('error' in validated) {
    return validated.error;
  }

  const { parsedUrl, rawFilename, dl, backendBaseUrl } = validated;
  const controller = new AbortController();
  const connectTimeout = setTimeout(() => controller.abort(), 15000);

  try {
    let upstreamRes = await fetchWithSafeRedirects(
      parsedUrl,
      'HEAD',
      req,
      controller.signal,
      backendBaseUrl
    );

    // Some CDNs reject HEAD with 403/405; probe safely with 1-byte Range GET
    if (upstreamRes.status === 403 || upstreamRes.status === 405 || upstreamRes.status === 501) {
      await upstreamRes.body?.cancel().catch(() => {});
      upstreamRes = await fetchWithSafeRedirects(
        parsedUrl,
        'GET',
        req,
        controller.signal,
        backendBaseUrl,
        { Range: 'bytes=0-0' }
      );
    }

    clearTimeout(connectTimeout);
    await upstreamRes.body?.cancel().catch(() => {});

    if (!upstreamRes.ok && upstreamRes.status !== 206) {
      return new NextResponse(null, {
        status: upstreamRes.status === 403 || upstreamRes.status === 404 ? 410 : 502,
      });
    }

    const responseHeaders = buildDownloadResponseHeaders(upstreamRes, rawFilename, dl);
    const contentRange = upstreamRes.headers.get('content-range');
    if (upstreamRes.status === 206 && contentRange) {
      const totalMatch = contentRange.match(/\/(\d+)$/);
      if (totalMatch) {
        responseHeaders.set('Content-Length', totalMatch[1]);
        responseHeaders.delete('Content-Range');
      }
    }

    return new NextResponse(null, {
      status: 200,
      headers: responseHeaders,
    });
  } catch {
    clearTimeout(connectTimeout);
    return new NextResponse(null, { status: 504 });
  }
}

export async function GET(req: NextRequest) {
  const rl = checkRateLimit(req, 'download', 60, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { success: false, error: 'Too many download requests. Please slow down.' },
      {
        status: 429,
        headers: { 'Retry-After': String(rl.retryAfterSeconds) },
      }
    );
  }

  const validated = await validateDownloadParams(req);
  if ('error' in validated) {
    return validated.error;
  }

  const { parsedUrl, rawFilename, dl, backendBaseUrl } = validated;
  const controller = new AbortController();
  const connectTimeout = setTimeout(() => controller.abort(), 25000);

  try {
    const upstreamRes = await fetchWithSafeRedirects(
      parsedUrl,
      'GET',
      req,
      controller.signal,
      backendBaseUrl
    );

    clearTimeout(connectTimeout);

    if (!upstreamRes.ok && upstreamRes.status !== 206) {
      await upstreamRes.body?.cancel().catch(() => {});
      return makeDownloadErrorResponse(
        req,
        upstreamRes.status === 403 || upstreamRes.status === 404 ? 410 : 502,
        `Media source returned HTTP ${upstreamRes.status}. Please fetch the link again.`,
        dl
      );
    }

    const declaredLen = Number(upstreamRes.headers.get('content-length') || 0);
    if (Number.isFinite(declaredLen) && declaredLen > MAX_PROXY_BYTES) {
      await upstreamRes.body?.cancel().catch(() => {});
      return makeDownloadErrorResponse(
        req,
        413,
        'Media file exceeds the 512 MB proxy download limit.',
        dl
      );
    }

    const upstreamType = upstreamRes.headers.get('content-type') || 'video/mp4';
    if (upstreamType.toLowerCase().includes('text/html')) {
      await upstreamRes.body?.cancel().catch(() => {});
      return makeDownloadErrorResponse(
        req,
        502,
        'Upstream media link expired or returned an invalid response. Please fetch again.',
        dl
      );
    }

    const responseHeaders = buildDownloadResponseHeaders(upstreamRes, rawFilename, dl);
    const bodyStream = upstreamRes.body
      ? createCappedStream(upstreamRes.body, MAX_PROXY_BYTES)
      : null;

    return new NextResponse(bodyStream, {
      status: upstreamRes.status,
      headers: responseHeaders,
    });
  } catch (err: unknown) {
    clearTimeout(connectTimeout);
    if (err instanceof Error && err.name === 'AbortError') {
      return makeDownloadErrorResponse(
        req,
        504,
        'Timed out while connecting to media server.',
        dl
      );
    }
    const msg = err instanceof Error ? err.message : 'Failed to stream video download.';
    return makeDownloadErrorResponse(req, 502, msg, dl);
  }
}
