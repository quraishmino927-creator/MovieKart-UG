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

const UPSTREAM_TIMEOUT_MS = 8000;
const DESKTOP_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

function buildCorsHeaders(_req: Request, extra: Record<string, string> = {}): Headers {
  return new Headers({
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
    'Access-Control-Allow-Headers': 'Range, Content-Type, If-Range',
    'Access-Control-Expose-Headers':
      'Content-Range, Content-Length, Content-Type, Content-Disposition, Accept-Ranges',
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

const MAX_PROXY_REDIRECTS = 5;

async function fetchWithSafeRedirects(
  initialUrl: string,
  method: 'GET' | 'HEAD',
  headers: Record<string, string>,
  signal: AbortSignal
): Promise<Response> {
  let currentUrl = initialUrl;
  let currentMethod: 'GET' | 'HEAD' = method;

  for (let hop = 0; hop <= MAX_PROXY_REDIRECTS; hop++) {
    const validated = validateProxyTargetUrl(currentUrl);
    const upstream = await fetch(validated.toString(), {
      method: currentMethod,
      redirect: 'manual',
      signal,
      headers,
    });

    if (upstream.status >= 300 && upstream.status < 400) {
      const location = upstream.headers.get('location');
      try {
        await upstream.body?.cancel();
      } catch {
        // ignore
      }
      if (!location) {
        throw new Error('Upstream redirect missing Location header');
      }
      const nextUrl = new URL(location, validated).toString();
      validateProxyTargetUrl(nextUrl);
      currentUrl = nextUrl;
      if (upstream.status === 303 && currentMethod === 'HEAD') {
        currentMethod = 'GET';
      }
      continue;
    }

    return upstream;
  }

  throw new Error('Too many redirects while fetching video stream');
}

function isDisallowedOriginContentType(rawType: string): boolean {
  const normalized = (rawType || '').split(';')[0].trim().toLowerCase();
  if (!normalized) return false;
  return (
    normalized.startsWith('text/') ||
    normalized.includes('html') ||
    normalized.includes('xhtml') ||
    normalized.includes('json') ||
    normalized.includes('xml') ||
    normalized.includes('javascript') ||
    normalized.startsWith('image/')
  );
}

function inferVideoContentType(rawType: string, targetUrl: string): string {
  const normalized = (rawType || '').split(';')[0].trim().toLowerCase();
  if (normalized.startsWith('video/') || normalized.startsWith('audio/')) {
    return normalized;
  }
  if (normalized === 'application/mp4') {
    return 'video/mp4';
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

function looksLikeHtmlOrErrorPayload(bytes: Uint8Array): boolean {
  if (!bytes || bytes.byteLength === 0) return false;
  const textSample = new TextDecoder().decode(bytes.subarray(0, 128)).trim().toLowerCase();
  return (
    textSample.startsWith('<!doctype') ||
    textSample.startsWith('<html') ||
    textSample.startsWith('<head') ||
    textSample.startsWith('<body') ||
    textSample.startsWith('<?xml') ||
    (textSample.startsWith('{') && (textSample.includes('"ok"') || textSample.includes('"error"')))
  );
}

function prependFirstChunkStream(
  firstChunk: Uint8Array,
  reader: ReadableStreamDefaultReader<Uint8Array>
): ReadableStream<Uint8Array> {
  let sentFirst = false;
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (!sentFirst) {
        sentFirst = true;
        if (firstChunk.byteLength > 0) {
          controller.enqueue(firstChunk);
          return;
        }
      }
      const { done, value } = await reader.read();
      if (done) {
        reader.releaseLock();
        controller.close();
        return;
      }
      if (value) {
        controller.enqueue(value);
      }
    },
    async cancel(reason) {
      try {
        await reader.cancel(reason);
      } catch {
        // ignore
      }
      try {
        reader.releaseLock();
      } catch {
        // ignore
      }
    },
  });
}

export default async function handler(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 200, headers: buildCorsHeaders(req) });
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

    const rawCt = upstream.headers.get('content-type') || '';
    const contentType = rawCt.split(';')[0].trim().toLowerCase();
    const finalUrlStr = upstream.url || validatedInitial.toString();
    const finalHost = (() => {
      try {
        return new URL(finalUrlStr).host;
      } catch {
        return validatedInitial.host;
      }
    })();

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
      const isExpiredOrMissing =
        upstream.status === 404 ||
        upstream.status === 410 ||
        upstream.status === 403 ||
        upstream.status === 401;
      return jsonResponse(req, 502, {
        ok: false,
        status: upstream.status,
        isExpiredOrMissing,
        error: isExpiredOrMissing
          ? 'Link is HTML / 404 / Expired'
          : `Worker got HTTP ${upstream.status}${upstream.statusText ? ` (${upstream.statusText})` : ''} from ${finalHost}`,
      });
    }

    if (isDisallowedOriginContentType(contentType)) {
      try {
        await upstream.body?.cancel();
      } catch {
        // ignore
      }
      return jsonResponse(req, 502, {
        ok: false,
        status: upstream.status,
        contentType,
        isHtml: true,
        error: 'Link is HTML / 404 / Expired',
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
      // Peek up to 128 bytes when MIME is generic so disguised HTML/JSON error pages are caught
      if (
        upstream.body &&
        (!contentType || contentType === 'application/octet-stream' || contentType === 'binary/octet-stream')
      ) {
        const peek = await readHeadBytes(upstream.body, 128);
        if (looksLikeHtmlOrErrorPayload(peek)) {
          return jsonResponse(req, 502, {
            ok: false,
            status: upstream.status,
            isHtml: true,
            error: 'Link is HTML / 404 / Expired',
          });
        }
      } else {
        try {
          await upstream.body?.cancel();
        } catch {
          // ignore
        }
      }
      return jsonResponse(req, 200, {
        ok: true,
        status: upstream.status,
        contentType: inferVideoContentType(contentType, finalUrlStr),
        contentLength: resolvedTotalBytes ? String(resolvedTotalBytes) : rawContentLength || null,
      });
    }

    const outContentType = inferVideoContentType(contentType, finalUrlStr);
    const responseHeaders = buildCorsHeaders(req, {
      'Content-Type': outContentType,
      'Content-Disposition': 'inline',
      'Cache-Control': 'no-store',
      'X-Accel-Buffering': 'no',
      'X-Content-Type-Options': 'nosniff',
      'Accept-Ranges': 'bytes',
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

    // If browser requested a bounded range starting at 0 (e.g. bytes=0-1000) and origin ignored Range (200),
    // return 206 + exact requested slice and cancel the remaining upstream stream immediately.
    const boundedRangeMatch = rangeHeader ? rangeHeader.match(/^bytes=0-(\d+)$/i) : null;
    if (upstream.status === 200 && boundedRangeMatch?.[1]) {
      const reqEnd = Number(boundedRangeMatch[1]);
      if (Number.isFinite(reqEnd) && reqEnd >= 0 && reqEnd <= 4 * 1024 * 1024) {
        const sliced = await readHeadBytes(upstream.body, reqEnd + 1);
        if (looksLikeHtmlOrErrorPayload(sliced)) {
          return jsonResponse(req, 502, {
            ok: false,
            status: upstream.status,
            isHtml: true,
            error: 'Link is HTML / 404 / Expired',
          });
        }
        const actualEnd = Math.max(0, sliced.byteLength - 1);
        responseHeaders.set('Content-Length', String(sliced.byteLength));
        responseHeaders.set(
          'Content-Range',
          `bytes 0-${actualEnd}/${parsedLength ? String(parsedLength) : '*'}`
        );
        return new Response(sliced.slice().buffer, {
          status: 206,
          headers: responseHeaders,
        });
      }
    }

    // Check first chunk if origin returned generic binary/empty Content-Type so HTML error pages return 502 JSON instead of fake video
    let streamBody: ReadableStream<Uint8Array> = upstream.body;
    if (!contentType || contentType === 'application/octet-stream' || contentType === 'binary/octet-stream') {
      const reader = upstream.body.getReader();
      const first = await reader.read();
      if (first.done || !first.value) {
        reader.releaseLock();
        return jsonResponse(req, 502, {
          ok: false,
          status: upstream.status,
          error: 'Link is HTML / 404 / Expired',
        });
      }
      if (looksLikeHtmlOrErrorPayload(first.value)) {
        try {
          await reader.cancel();
        } catch {
          // ignore
        }
        reader.releaseLock();
        return jsonResponse(req, 502, {
          ok: false,
          status: upstream.status,
          isHtml: true,
          error: 'Link is HTML / 404 / Expired',
        });
      }
      streamBody = prependFirstChunkStream(first.value, reader);
    }

    let responseStatus = upstream.status === 206 ? 206 : 200;
    if (
      responseStatus === 200 &&
      rangeHeader &&
      /^bytes=0-\s*$/i.test(rangeHeader.trim()) &&
      parsedLength &&
      parsedLength > 0
    ) {
      responseStatus = 206;
      responseHeaders.set('Content-Range', `bytes 0-${parsedLength - 1}/${parsedLength}`);
      responseHeaders.set('Content-Length', String(parsedLength));
    }

    return new Response(streamBody, {
      status: responseStatus,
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
