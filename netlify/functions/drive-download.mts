/**
 * Netlify Function v2 (Streaming): /.netlify/functions/drive-download?fileId=XXX
 *
 * Streams Google Drive video files directly into the MovieKart UG browser app (IndexedDB)
 * with proper CORS headers and automatic virus-scan confirmation token handling for >100MB files.
 * Rejects quota errors and HTML pages with JSON errors — never returns HTML or fake video bytes.
 */

const FILE_ID_PATTERN = /^[A-Za-z0-9_-]{10,120}$/;
const DESKTOP_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

const ALLOWED_ORIGINS = new Set([
  'https://moviekart-ug.quraishmino927.workers.dev',
  'https://moviekartug.netlify.app',
  'http://localhost:3000',
  'http://localhost:5173',
  'http://127.0.0.1:3000',
]);

function getCorsOrigin(req: Request): string {
  const origin = req.headers.get('origin') || '';
  if (
    ALLOWED_ORIGINS.has(origin) ||
    /^https:\/\/moviekart-ug(?:\.[a-z0-9-]+)?\.workers\.dev$/i.test(origin) ||
    /^https:\/\/[a-z0-9-]+--moviekartug\.netlify\.app$/i.test(origin) ||
    /^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.run\.app$/i.test(origin)
  ) {
    return origin;
  }
  return 'https://moviekart-ug.quraishmino927.workers.dev';
}

function buildCorsHeaders(req: Request, extra: Record<string, string> = {}): Headers {
  const headers = new Headers({
    'Access-Control-Allow-Origin': getCorsOrigin(req),
    'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Range',
    'Access-Control-Expose-Headers': 'Content-Length, Content-Type, Content-Disposition, Content-Range, Accept-Ranges',
    Vary: 'Origin',
    ...extra,
  });
  return headers;
}

function jsonError(req: Request, status: number, error: string): Response {
  return new Response(JSON.stringify({ error }), {
    status,
    headers: buildCorsHeaders(req, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    }),
  });
}

function collectCookieHeader(res: Response, existingCookie = ''): string {
  const jar = new Map<string, string>();
  if (existingCookie) {
    for (const part of existingCookie.split(';')) {
      const idx = part.indexOf('=');
      if (idx > 0) {
        jar.set(part.slice(0, idx).trim(), part.slice(idx + 1).trim());
      }
    }
  }

  const getSetCookie = (res.headers as Headers & { getSetCookie?: () => string[] }).getSetCookie;
  const setCookies = typeof getSetCookie === 'function'
    ? getSetCookie.call(res.headers)
    : res.headers.get('set-cookie')
    ? [res.headers.get('set-cookie') as string]
    : [];

  for (const raw of setCookies) {
    const firstPair = raw.split(';')[0] || '';
    const idx = firstPair.indexOf('=');
    if (idx > 0) {
      jar.set(firstPair.slice(0, idx).trim(), firstPair.slice(idx + 1).trim());
    }
  }

  return Array.from(jar.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
}

function decodeHtmlAttr(val: string): string {
  return val
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

function detectDriveHtmlError(html: string): { status: number; error: string } | null {
  const lower = html.toLowerCase();
  if (
    lower.includes('download quota') ||
    lower.includes('too many users have viewed or downloaded') ||
    lower.includes('quota exceeded') ||
    lower.includes("sorry, you can't view or download this file at this time")
  ) {
    return { status: 429, error: 'Drive quota' };
  }
  if (
    lower.includes('you need access') ||
    lower.includes('request access') ||
    lower.includes('accounts.google.com/servicelogin') ||
    lower.includes('sign in to continue')
  ) {
    return { status: 403, error: 'Drive file is private. Set sharing to Anyone with the link.' };
  }
  if (
    lower.includes('sorry, the file you have requested does not exist') ||
    lower.includes('page not found')
  ) {
    return { status: 404, error: 'Drive file not found' };
  }
  return null;
}

const ALLOWED_DRIVE_HOSTS = new Set([
  'drive.google.com',
  'drive.usercontent.google.com',
]);

function validateTrustedDriveUrl(candidate: URL): string | null {
  if (candidate.protocol !== 'https:' || !ALLOWED_DRIVE_HOSTS.has(candidate.hostname.toLowerCase())) {
    return null;
  }
  return candidate.toString();
}

/**
 * Extracts Google Drive's virus-scan confirmation URL from the HTML interstitial page (>100MB files).
 */
function extractConfirmDownloadUrl(html: string, fileId: string, cookieHeader: string): string | null {
  // 1. Modern Google Drive form: <form id="download-form" action="https://drive.usercontent.google.com/download" method="get">
  const formMatch = html.match(/<form[^>]+id=["']download-form["'][^>]*action=["']([^"']+)["'][^>]*>([\s\S]*?)<\/form>/i);
  if (formMatch?.[1]) {
    try {
      const actionUrl = new URL(decodeHtmlAttr(formMatch[1]), 'https://drive.google.com');
      const formInner = formMatch[2] || '';
      const inputRegex = /<input[^>]+type=["']hidden["'][^>]*>/gi;
      let match: RegExpExecArray | null;
      while ((match = inputRegex.exec(formInner)) !== null) {
        const tag = match[0];
        const name = tag.match(/name=["']([^"']+)["']/i)?.[1];
        const value = tag.match(/value=["']([^"']*)["']/i)?.[1];
        if (name) {
          actionUrl.searchParams.set(decodeHtmlAttr(name), decodeHtmlAttr(value ?? ''));
        }
      }
      if (!actionUrl.searchParams.has('id')) {
        actionUrl.searchParams.set('id', fileId);
      }
      if (!actionUrl.searchParams.has('export')) {
        actionUrl.searchParams.set('export', 'download');
      }
      if (!actionUrl.searchParams.has('confirm')) {
        actionUrl.searchParams.set('confirm', 't');
      }
      const validated = validateTrustedDriveUrl(actionUrl);
      if (validated) return validated;
    } catch {
      // Fall through to legacy/fallback confirmation extraction
    }
  }

  // 2. Legacy confirmation link inside href="/uc?export=download&amp;confirm=XXXX&amp;id=..."
  const hrefMatch = html.match(/href=["'](\/uc\?export=download[^"']*confirm=[^"']+)["']/i);
  if (hrefMatch?.[1]) {
    try {
      const legacyUrl = new URL(decodeHtmlAttr(hrefMatch[1]), 'https://drive.google.com');
      const validated = validateTrustedDriveUrl(legacyUrl);
      if (validated) return validated;
    } catch {
      // Fall through
    }
  }

  // 3. Extract confirm token + uuid from HTML or download_warning cookie
  const confirmFromHtml =
    html.match(/name=["']confirm["']\s+value=["']([^"']+)["']/i)?.[1] ||
    html.match(/[?&]confirm=([0-9A-Za-z_-]+)/i)?.[1];
  const uuidFromHtml =
    html.match(/name=["']uuid["']\s+value=["']([^"']+)["']/i)?.[1] ||
    html.match(/[?&]uuid=([0-9A-Za-z_-]+)/i)?.[1];
  const warningCookieToken = cookieHeader.match(/download_warning_[^=]+=\s*([^;\s]+)/i)?.[1];

  const confirmToken = confirmFromHtml || warningCookieToken;
  if (confirmToken || html.toLowerCase().includes('virus scan') || html.toLowerCase().includes('download anyway')) {
    const confirmUrl = new URL('https://drive.usercontent.google.com/download');
    confirmUrl.searchParams.set('id', fileId);
    confirmUrl.searchParams.set('export', 'download');
    confirmUrl.searchParams.set('confirm', confirmToken || 't');
    if (uuidFromHtml) {
      confirmUrl.searchParams.set('uuid', uuidFromHtml);
    }
    return validateTrustedDriveUrl(confirmUrl);
  }

  return null;
}

const DRIVE_API_KEY = (typeof process !== 'undefined' ? process.env?.GOOGLE_DRIVE_API_KEY || '' : '').trim();

function detectContainerFromBytes(head: Uint8Array): {
  kind: 'html' | 'json' | 'mp4' | 'mkv' | 'webm' | 'unknown';
  mimeType: string;
} {
  if (head.length === 0) return { kind: 'unknown', mimeType: 'application/octet-stream' };

  // Decode up to 64 bytes for HTML / JSON sniffing (skip leading whitespace / BOM)
  const sample = new TextDecoder('utf-8', { fatal: false }).decode(head.subarray(0, 64)).trimStart().toLowerCase();
  if (
    sample.startsWith('<!doctype') ||
    sample.startsWith('<html') ||
    sample.startsWith('<head') ||
    sample.startsWith('<body') ||
    sample.startsWith('<script') ||
    sample.startsWith('<!--')
  ) {
    return { kind: 'html', mimeType: 'text/html' };
  }
  if (sample.startsWith('{"error"') || sample.startsWith('{"status"')) {
    return { kind: 'json', mimeType: 'application/json' };
  }

  // ISO BMFF / MP4: bytes 4..8 == 'ftyp'
  if (
    head.length >= 8 &&
    head[4] === 0x66 && // f
    head[5] === 0x74 && // t
    head[6] === 0x79 && // y
    head[7] === 0x70    // p
  ) {
    return { kind: 'mp4', mimeType: 'video/mp4' };
  }

  // EBML (Matroska / WebM): 0x1A 0x45 0xDF 0xA3
  if (
    head.length >= 4 &&
    head[0] === 0x1a &&
    head[1] === 0x45 &&
    head[2] === 0xdf &&
    head[3] === 0xa3
  ) {
    const ebmlText = new TextDecoder('ascii', { fatal: false }).decode(head.subarray(0, 64)).toLowerCase();
    if (ebmlText.includes('webm')) {
      return { kind: 'webm', mimeType: 'video/webm' };
    }
    return { kind: 'mkv', mimeType: 'video/x-matroska' };
  }

  return { kind: 'unknown', mimeType: 'application/octet-stream' };
}

async function fetchFromDriveApiV3(
  fileId: string,
  rangeHeader: string | null,
  signal: AbortSignal
): Promise<Response | null> {
  if (!DRIVE_API_KEY) return null;

  const apiUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media&acknowledgeAbuse=true&key=${encodeURIComponent(DRIVE_API_KEY)}`;
  const headers: Record<string, string> = {
    'User-Agent': DESKTOP_UA,
    Accept: '*/*',
  };
  if (rangeHeader) headers.Range = rangeHeader;

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(apiUrl, {
        method: 'GET',
        redirect: 'follow',
        signal,
        headers,
      });
      if (res.ok && res.body) {
        const ct = (res.headers.get('content-type') || '').toLowerCase();
        if (!ct.includes('text/html') && !ct.includes('application/json')) {
          return res;
        }
        await res.body.cancel().catch(() => {});
      } else if ((res.status === 403 || res.status === 429) && attempt === 0) {
        // Retry once on transient quota/403
        await res.body?.cancel().catch(() => {});
        await new Promise((r) => setTimeout(r, 350));
        continue;
      } else {
        await res.body?.cancel().catch(() => {});
        return null;
      }
    } catch {
      if (signal.aborted) throw new Error('Aborted');
      if (attempt === 1) return null;
    }
  }
  return null;
}

export default async function handler(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: buildCorsHeaders(req) });
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return jsonError(req, 405, 'Method not allowed');
  }

  const url = new URL(req.url);
  const fileId = (url.searchParams.get('fileId') || '').trim();
  const isInlineStream = url.searchParams.get('mode') === 'stream';

  if (!FILE_ID_PATTERN.test(fileId)) {
    return jsonError(req, 400, 'Missing or invalid Google Drive fileId');
  }

  const rangeHeader = req.headers.get('range');

  try {
    // 1. Prefer Google Drive API v3 (alt=media&key=...) when GOOGLE_DRIVE_API_KEY is configured
    let upstream: Response | null = await fetchFromDriveApiV3(fileId, rangeHeader, req.signal);
    let contentType = upstream ? (upstream.headers.get('content-type') || '').toLowerCase() : '';

    // 2. Fallback to cookie + virus-scan confirmation token flow
    if (!upstream) {
      const initialDriveUrl = `https://drive.google.com/uc?export=download&id=${encodeURIComponent(fileId)}`;
      let cookieHeader = '';
      const firstHeaders: Record<string, string> = {
        'User-Agent': DESKTOP_UA,
        Accept: '*/*',
      };
      if (rangeHeader) {
        firstHeaders.Range = rangeHeader;
      }

      upstream = await fetch(initialDriveUrl, {
        method: 'GET',
        redirect: 'follow',
        signal: req.signal,
        headers: firstHeaders,
      });

      cookieHeader = collectCookieHeader(upstream, cookieHeader);
      contentType = (upstream.headers.get('content-type') || '').toLowerCase();

      // If Drive returned HTML (virus-scan confirmation for >100MB files or quota/error page)
      if (contentType.includes('text/html')) {
        const html = await upstream.text();

        const htmlError = detectDriveHtmlError(html);
        if (htmlError) {
          return jsonError(req, htmlError.status, htmlError.error);
        }

        const confirmUrl = extractConfirmDownloadUrl(html, fileId, cookieHeader);
        if (!confirmUrl) {
          return jsonError(req, 429, 'Drive quota');
        }

        const confirmHeaders: Record<string, string> = {
          'User-Agent': DESKTOP_UA,
          Accept: '*/*',
        };
        if (cookieHeader) {
          confirmHeaders.Cookie = cookieHeader;
        }
        if (rangeHeader) {
          confirmHeaders.Range = rangeHeader;
        }

        upstream = await fetch(confirmUrl, {
          method: 'GET',
          redirect: 'follow',
          signal: req.signal,
          headers: confirmHeaders,
        });

        contentType = (upstream.headers.get('content-type') || '').toLowerCase();

        // Still HTML after confirmation -> retry once with direct usercontent confirm=t
        if (contentType.includes('text/html')) {
          const secondHtml = await upstream.text();
          const secondError = detectDriveHtmlError(secondHtml);
          if (secondError) {
            return jsonError(req, secondError.status, secondError.error);
          }

          const retryUrl = `https://drive.usercontent.google.com/download?id=${encodeURIComponent(fileId)}&export=download&confirm=t`;
          const retryRes = await fetch(retryUrl, {
            method: 'GET',
            redirect: 'follow',
            signal: req.signal,
            headers: confirmHeaders,
          });
          const retryCt = (retryRes.headers.get('content-type') || '').toLowerCase();
          if (retryCt.includes('text/html')) {
            const retryHtml = await retryRes.text();
            const retryErr = detectDriveHtmlError(retryHtml);
            return jsonError(req, retryErr?.status ?? 429, retryErr?.error ?? 'Google Drive returned HTML instead of video.');
          }
          upstream = retryRes;
          contentType = retryCt;
        }
      }
    }

    if (!upstream.ok || !upstream.body) {
      if (upstream.status === 429 || upstream.status === 403) {
        return jsonError(req, 429, 'Drive quota');
      }
      return jsonError(req, upstream.status >= 400 ? upstream.status : 502, `Video stream error (HTTP ${upstream.status})`);
    }

    if (req.method === 'HEAD') {
      const normalizedType = contentType.split(';')[0].trim();
      const responseHeaders = buildCorsHeaders(req, {
        'Content-Type': normalizedType.startsWith('video/') ? normalizedType : 'application/octet-stream',
        'Cache-Control': 'no-store',
        'X-Accel-Buffering': 'no',
        'X-Content-Type-Options': 'nosniff',
        'Accept-Ranges': upstream.headers.get('accept-ranges') || 'bytes',
      });
      const contentLength = upstream.headers.get('content-length');
      if (contentLength && /^\d+$/.test(contentLength)) responseHeaders.set('Content-Length', contentLength);
      const contentRange = upstream.headers.get('content-range');
      if (contentRange) responseHeaders.set('Content-Range', contentRange);
      await upstream.body.cancel().catch(() => {});
      return new Response(null, {
        status: upstream.status === 206 ? 206 : 200,
        headers: responseHeaders,
      });
    }

    // Peek the first bytes to GUARANTEE we never stream HTML and report the REAL container type
    const reader = upstream.body.getReader();
    let peekChunks: Uint8Array[] = [];
    let peekLen = 0;
    let streamDone = false;

    while (peekLen < 64) {
      const { done, value } = await reader.read();
      if (done) {
        streamDone = true;
        break;
      }
      if (value && value.byteLength > 0) {
        peekChunks.push(value);
        peekLen += value.byteLength;
      }
    }

    if (peekLen === 0) {
      reader.releaseLock();
      return jsonError(req, 502, 'Google Drive returned an empty file.');
    }

    const combinedHead = new Uint8Array(peekLen);
    let offset = 0;
    for (const c of peekChunks) {
      combinedHead.set(c, offset);
      offset += c.byteLength;
    }

    const detected = detectContainerFromBytes(combinedHead);
    if (detected.kind === 'html' || detected.kind === 'json') {
      await reader.cancel().catch(() => {});
      return jsonError(
        req,
        422,
        'Download failed: Google Drive returned a webpage instead of a video file.'
      );
    }

    const normalizedType = contentType.split(';')[0].trim();
    const outContentType =
      detected.kind !== 'unknown'
        ? detected.mimeType
        : normalizedType.startsWith('video/')
          ? normalizedType
          : 'application/octet-stream';

    const responseHeaders = buildCorsHeaders(req, {
      'Content-Type': outContentType,
      'Cache-Control': 'no-store',
      'X-Accel-Buffering': 'no',
      'X-Content-Type-Options': 'nosniff',
      'Accept-Ranges': upstream.headers.get('accept-ranges') || 'bytes',
      'X-Detected-Container': detected.kind,
    });

    const contentLength = upstream.headers.get('content-length');
    if (contentLength && /^\d+$/.test(contentLength)) {
      responseHeaders.set('Content-Length', contentLength);
    }

    const contentRange = upstream.headers.get('content-range');
    if (contentRange) {
      responseHeaders.set('Content-Range', contentRange);
    }

    if (isInlineStream) {
      responseHeaders.set('Content-Disposition', 'inline');
    } else {
      const disposition = upstream.headers.get('content-disposition');
      if (disposition) {
        responseHeaders.set('Content-Disposition', disposition);
      }
    }

    const replayedStream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(combinedHead);
        if (streamDone) {
          controller.close();
          reader.releaseLock();
        }
      },
      async pull(controller) {
        try {
          const { done, value } = await reader.read();
          if (done) {
            controller.close();
            reader.releaseLock();
            return;
          }
          if (value) controller.enqueue(value);
        } catch (err) {
          controller.error(err);
          reader.releaseLock();
        }
      },
      async cancel(reason) {
        try {
          await reader.cancel(reason);
        } catch {
          // ignore
        }
      },
    });

    return new Response(replayedStream, {
      status: upstream.status === 206 ? 206 : 200,
      headers: responseHeaders,
    });
  } catch (err) {
    if (req.signal?.aborted) {
      return new Response(null, { status: 499, headers: buildCorsHeaders(req) });
    }
    const message = err instanceof Error ? err.message : 'Failed to stream video';
    return jsonError(req, 502, message);
  }
}
