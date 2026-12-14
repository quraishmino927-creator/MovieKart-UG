/**
 * Netlify Function v2 (Streaming): /.netlify/functions/video-proxy?url=XXX
 *
 * Proxies HTTP & HTTPS direct video streams (e.g., Telegram bot links on http://...:8080/...)
 * over HTTPS so browsers on https://moviekartug.netlify.app do not block mixed content.
 *
 * Security:
 * - Only allows http: and https: public URLs (rejects file:, javascript:, embedded credentials)
 * - Blocks localhost, .local, .internal, loopback, private RFC1918, CGNAT, and cloud metadata IPs
 * - Validates every redirect hop manually (max 5 hops)
 * - Rejects HTML error pages cleanly with JSON error reasons instead of feeding HTML to <video>
 */

const MAX_REDIRECTS = 5;
const UPSTREAM_TIMEOUT_MS = 18000;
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
  return new Headers({
    'Access-Control-Allow-Origin': getCorsOrigin(req),
    'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Range, If-Range',
    'Access-Control-Expose-Headers':
      'Content-Length, Content-Type, Content-Disposition, Content-Range, Accept-Ranges',
    Vary: 'Origin',
    ...extra,
  });
}

function jsonResponse(
  req: Request,
  status: number,
  body: Record<string, unknown>
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: buildCorsHeaders(req, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    }),
  });
}

function isIpv4Literal(host: string): boolean {
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(host);
}

function isPrivateOrReservedIpv4(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a >= 224) return true;
  return false;
}

function isPrivateOrReservedIpLiteral(rawHost: string): boolean {
  const host = rawHost.replace(/^\[|\]$/g, '').toLowerCase();
  if (isIpv4Literal(host)) {
    return isPrivateOrReservedIpv4(host);
  }
  if (host.includes(':')) {
    if (host === '::' || host === '::1') return true;
    if (host.startsWith('fc') || host.startsWith('fd')) return true;
    if (/^fe[89ab]/.test(host)) return true;
    if (host.startsWith('ff')) return true;
    const v4MappedDotted = host.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (v4MappedDotted?.[1]) {
      return isPrivateOrReservedIpv4(v4MappedDotted[1]);
    }
    const v4MappedHex = host.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (v4MappedHex?.[1] && v4MappedHex?.[2]) {
      const hi = parseInt(v4MappedHex[1], 16);
      const lo = parseInt(v4MappedHex[2], 16);
      return isPrivateOrReservedIpv4(
        `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`
      );
    }
  }
  // Reject numeric integer / hex / octal shorthand IP literals (e.g., 2130706433, 0x7f000001)
  if (/^(0x[0-9a-f]+|0[0-7]+|\d+)$/i.test(host)) {
    return true;
  }
  return false;
}

export function validateProxyTargetUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('Invalid video stream URL');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only HTTP or HTTPS video URLs are allowed');
  }

  if (parsed.username || parsed.password) {
    throw new Error('URLs containing embedded credentials are not allowed');
  }

  const hostname = parsed.hostname.toLowerCase().replace(/\.$/, '');
  if (
    !hostname ||
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname === 'metadata.google.internal'
  ) {
    throw new Error('Private or local hostnames are not permitted');
  }

  if (isPrivateOrReservedIpLiteral(hostname)) {
    throw new Error('Private or loopback IP addresses are not permitted');
  }

  return parsed;
}

async function fetchWithSafeRedirects(
  initialUrl: string,
  method: 'GET' | 'HEAD',
  headers: Record<string, string>,
  signal: AbortSignal
): Promise<Response> {
  let currentUrl = initialUrl;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const validated = validateProxyTargetUrl(currentUrl);
    const upstream = await fetch(validated.toString(), {
      method,
      redirect: 'manual',
      signal,
      headers,
    });

    if (upstream.status >= 300 && upstream.status < 400) {
      const location = upstream.headers.get('location');
      if (!location) {
        throw new Error('Upstream redirect missing location header');
      }
      currentUrl = new URL(location, validated).toString();
      continue;
    }

    return upstream;
  }

  throw new Error('Too many redirects from video host');
}

function inferVideoContentType(rawType: string, targetUrl: string): string {
  const normalized = (rawType || '').split(';')[0].trim().toLowerCase();
  if (normalized.startsWith('video/') || normalized.startsWith('audio/')) {
    return normalized;
  }
  const lowerUrl = targetUrl.toLowerCase();
  if (lowerUrl.includes('.m3u8')) return 'application/vnd.apple.mpegurl';
  if (lowerUrl.includes('.webm')) return 'video/webm';
  if (lowerUrl.includes('.mkv')) return 'video/x-matroska';
  if (lowerUrl.includes('.mov')) return 'video/quicktime';
  return 'video/mp4';
}

function parseContentRangeTotal(contentRange: string | null): number | null {
  if (!contentRange) return null;
  const match = contentRange.match(/\/(\d+)\s*$/);
  if (match?.[1]) {
    const parsed = Number(match[1]);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  }
  return null;
}

function inspectMp4FastStartBytes(bytes: Uint8Array): {
  isMp4: boolean;
  isFastStart: boolean;
  moovPosition: 'start' | 'end' | 'unknown';
  moovOffset: number | null;
  mdatOffset: number | null;
} {
  let offset = 0;
  let sawFtyp = false;
  const knownTopAtoms = new Set([
    'ftyp',
    'moov',
    'mdat',
    'free',
    'skip',
    'wide',
    'pdin',
    'uuid',
    'meta',
    'styp',
    'sidx',
    'moof',
  ]);

  while (offset + 8 <= bytes.length) {
    const size32 =
      ((bytes[offset] << 24) |
        (bytes[offset + 1] << 16) |
        (bytes[offset + 2] << 8) |
        bytes[offset + 3]) >>>
      0;
    const type = String.fromCharCode(
      bytes[offset + 4],
      bytes[offset + 5],
      bytes[offset + 6],
      bytes[offset + 7]
    );

    if (offset === 0 && !knownTopAtoms.has(type)) {
      return {
        isMp4: false,
        isFastStart: true,
        moovPosition: 'unknown',
        moovOffset: null,
        mdatOffset: null,
      };
    }

    if (type === 'ftyp') {
      sawFtyp = true;
    }

    let boxSize = size32;
    if (size32 === 1) {
      if (offset + 16 > bytes.length) break;
      const hi =
        ((bytes[offset + 8] << 24) |
          (bytes[offset + 9] << 16) |
          (bytes[offset + 10] << 8) |
          bytes[offset + 11]) >>>
        0;
      const lo =
        ((bytes[offset + 12] << 24) |
          (bytes[offset + 13] << 16) |
          (bytes[offset + 14] << 8) |
          bytes[offset + 15]) >>>
        0;
      boxSize = hi * 4294967296 + lo;
    } else if (size32 === 0) {
      if (type === 'mdat') {
        return {
          isMp4: true,
          isFastStart: false,
          moovPosition: 'end',
          moovOffset: null,
          mdatOffset: offset,
        };
      }
      if (type === 'moov') {
        return {
          isMp4: true,
          isFastStart: true,
          moovPosition: 'start',
          moovOffset: offset,
          mdatOffset: null,
        };
      }
      break;
    }

    if (type === 'moov') {
      return {
        isMp4: true,
        isFastStart: true,
        moovPosition: 'start',
        moovOffset: offset,
        mdatOffset: null,
      };
    }

    if (type === 'mdat') {
      return {
        isMp4: true,
        isFastStart: false,
        moovPosition: 'end',
        moovOffset: null,
        mdatOffset: offset,
      };
    }

    if (!Number.isFinite(boxSize) || boxSize < 8) break;
    offset += boxSize;
  }

  return {
    isMp4: sawFtyp,
    isFastStart: true,
    moovPosition: 'unknown',
    moovOffset: null,
    mdatOffset: null,
  };
}

async function readHeadBytes(body: ReadableStream<Uint8Array> | null, maxBytes = 65536): Promise<Uint8Array> {
  if (!body) return new Uint8Array(0);
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (total < maxBytes) {
      const { done, value } = await reader.read();
      if (done || !value) break;
      const remaining = maxBytes - total;
      const slice = value.byteLength > remaining ? value.subarray(0, remaining) : value;
      chunks.push(slice);
      total += slice.byteLength;
      if (total >= maxBytes) break;
    }
  } finally {
    try {
      await reader.cancel();
    } catch {
      // ignore
    }
    reader.releaseLock();
  }
  const merged = new Uint8Array(total);
  let pos = 0;
  for (const chunk of chunks) {
    merged.set(chunk, pos);
    pos += chunk.byteLength;
  }
  return merged;
}

export default async function handler(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: buildCorsHeaders(req) });
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return jsonResponse(req, 405, { ok: false, error: 'Method not allowed' });
  }

  const reqUrl = new URL(req.url);
  const targetParam = (reqUrl.searchParams.get('url') || '').trim();
  const isProbe = reqUrl.searchParams.get('probe') === '1';
  const isFastStartCheck = reqUrl.searchParams.get('faststart') === '1';

  if (!targetParam) {
    return jsonResponse(req, 400, { ok: false, error: 'Missing url parameter' });
  }

  let validatedInitial: URL;
  try {
    validatedInitial = validateProxyTargetUrl(targetParam);
  } catch (err) {
    return jsonResponse(req, 400, {
      ok: false,
      error: err instanceof Error ? err.message : 'Blocked video URL',
    });
  }

  const upstreamHeaders: Record<string, string> = {
    'User-Agent': DESKTOP_UA,
    Accept: 'video/*,application/octet-stream;q=0.9,*/*;q=0.5',
    'Accept-Encoding': 'identity',
  };

  const rangeHeader = req.headers.get('range');
  if (rangeHeader) {
    upstreamHeaders.Range = rangeHeader;
  } else if (isFastStartCheck) {
    upstreamHeaders.Range = 'bytes=0-65535';
  } else if (isProbe) {
    upstreamHeaders.Range = 'bytes=0-1023';
  }

  const ifRange = req.headers.get('if-range');
  if (ifRange) {
    upstreamHeaders['If-Range'] = ifRange;
  }

  const abortController = new AbortController();
  const timeoutTimer = setTimeout(() => abortController.abort(), UPSTREAM_TIMEOUT_MS);
  const handleReqAbort = () => {
    abortController.abort();
  };
  if (req.signal) {
    if (req.signal.aborted) {
      clearTimeout(timeoutTimer);
      return new Response(null, { status: 499, headers: buildCorsHeaders(req) });
    }
    req.signal.addEventListener('abort', handleReqAbort, { once: true });
  }

  try {
    let upstream = await fetchWithSafeRedirects(
      validatedInitial.toString(),
      req.method === 'HEAD' && !isFastStartCheck ? 'HEAD' : 'GET',
      upstreamHeaders,
      abortController.signal
    );

    // Some origin servers reject HEAD (403/405); fall back to a tiny 1-byte Range GET for metadata
    if (req.method === 'HEAD' && !isFastStartCheck && (upstream.status === 403 || upstream.status === 405)) {
      try {
        await upstream.body?.cancel();
      } catch {
        // ignore
      }
      upstream = await fetchWithSafeRedirects(
        validatedInitial.toString(),
        'GET',
        { ...upstreamHeaders, Range: upstreamHeaders.Range || 'bytes=0-0' },
        abortController.signal
      );
    }

    if ((isProbe || isFastStartCheck) && (upstream.status === 416 || upstream.status === 501) && upstreamHeaders.Range) {
      try {
        await upstream.body?.cancel();
      } catch {
        // ignore
      }
      const noRangeHeaders = { ...upstreamHeaders };
      delete noRangeHeaders.Range;
      upstream = await fetchWithSafeRedirects(
        validatedInitial.toString(),
        'GET',
        noRangeHeaders,
        abortController.signal
      );
    }

    clearTimeout(timeoutTimer);

    const contentType = (upstream.headers.get('content-type') || '').toLowerCase();

    if (contentType.includes('text/html') || contentType.includes('application/xhtml+xml')) {
      try {
        await upstream.body?.cancel();
      } catch {
        // ignore
      }
      return jsonResponse(req, 502, {
        ok: false,
        status: upstream.status,
        error: `Video server (${validatedInitial.host}) returned a web/error page instead of a video stream (HTTP ${upstream.status}).`,
      });
    }

    if (upstream.status === 416 && !isProbe && !isFastStartCheck) {
      try {
        await upstream.body?.cancel();
      } catch {
        // ignore
      }
      const headers416 = buildCorsHeaders(req, {
        'Cache-Control': 'no-store',
        'Accept-Ranges': 'bytes',
      });
      const cr416 = upstream.headers.get('content-range');
      if (cr416) headers416.set('Content-Range', cr416);
      return new Response(null, { status: 416, headers: headers416 });
    }

    if (!upstream.ok) {
      try {
        await upstream.body?.cancel();
      } catch {
        // ignore
      }
      return jsonResponse(req, upstream.status >= 400 ? upstream.status : 502, {
        ok: false,
        status: upstream.status,
        error: `Video server (${validatedInitial.host}) returned HTTP ${upstream.status}${upstream.statusText ? ` (${upstream.statusText})` : ''}.`,
      });
    }

    const totalFromRange = parseContentRangeTotal(upstream.headers.get('content-range'));
    const rawContentLength = upstream.headers.get('content-length');
    const parsedLength = rawContentLength && /^\d+$/.test(rawContentLength) ? Number(rawContentLength) : null;
    const resolvedTotalBytes = totalFromRange || (upstream.status === 200 ? parsedLength : null);

    if (isFastStartCheck) {
      const headBytes = await readHeadBytes(upstream.body, 65536);
      const result = inspectMp4FastStartBytes(headBytes);
      return jsonResponse(req, 200, {
        ok: true,
        ...result,
        totalBytes: resolvedTotalBytes,
        warning:
          result.isMp4 && !result.isFastStart
            ? 'This MP4 will load slow - re-export with FastStart / Web Optimized'
            : null,
      });
    }

    if (isProbe) {
      try {
        await upstream.body?.cancel();
      } catch {
        // ignore
      }
      return jsonResponse(req, 200, {
        ok: true,
        status: upstream.status,
        contentType: inferVideoContentType(contentType, validatedInitial.toString()),
        contentLength: resolvedTotalBytes ? String(resolvedTotalBytes) : rawContentLength || null,
      });
    }

    const outContentType = inferVideoContentType(contentType, validatedInitial.toString());
    const responseHeaders = buildCorsHeaders(req, {
      'Content-Type': outContentType,
      'Content-Disposition': 'inline',
      'Cache-Control': 'no-store',
      'X-Accel-Buffering': 'no',
      'X-Content-Type-Options': 'nosniff',
      'Accept-Ranges': upstream.headers.get('accept-ranges') || 'bytes',
    });

    const contentLength = upstream.headers.get('content-length');
    if (contentLength && /^\d+$/.test(contentLength)) {
      responseHeaders.set('Content-Length', contentLength);
    }

    const contentRange = upstream.headers.get('content-range');
    if (contentRange) {
      responseHeaders.set('Content-Range', contentRange);
    }

    const etag = upstream.headers.get('etag');
    if (etag) {
      responseHeaders.set('ETag', etag);
    }

    const lastModified = upstream.headers.get('last-modified');
    if (lastModified) {
      responseHeaders.set('Last-Modified', lastModified);
    }

    if (req.method === 'HEAD' || !upstream.body) {
      if (upstream.body) {
        try {
          await upstream.body.cancel();
        } catch {
          // ignore
        }
      }
      return new Response(null, {
        status: upstream.status === 206 ? 206 : 200,
        headers: responseHeaders,
      });
    }

    return new Response(upstream.body, {
      status: upstream.status === 206 ? 206 : 200,
      headers: responseHeaders,
    });
  } catch (err) {
    clearTimeout(timeoutTimer);
    if (req.signal?.aborted) {
      return new Response(null, { status: 499, headers: buildCorsHeaders(req) });
    }
    const isTimeout = err instanceof Error && err.name === 'AbortError';
    const message = isTimeout
      ? `Connection to ${validatedInitial.host} timed out after ${Math.round(UPSTREAM_TIMEOUT_MS / 1000)}s.`
      : err instanceof Error
        ? `Stream server unreachable (${validatedInitial.host}): ${err.message}`
        : `Stream server unreachable (${validatedInitial.host}).`;
    return jsonResponse(req, isTimeout ? 504 : 502, {
      ok: false,
      error: message,
    });
  } finally {
    req.signal?.removeEventListener('abort', handleReqAbort);
  }
}
