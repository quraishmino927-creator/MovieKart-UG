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

const UPSTREAM_TIMEOUT_MS = 12000;
const DESKTOP_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
const HOST_UNAVAILABLE_MSG = 'Host deleted this video or still processing. Open Original Link';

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
const MAX_HTML_FOLLOW_HOPS = 3;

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
  const setCookies =
    typeof getSetCookie === 'function'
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

function decodeHtmlEntities(val: string): string {
  return val
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\\\//g, '/');
}

function extractDriveFileIdFromUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.toLowerCase();
    if (!host.includes('drive.google.com') && !host.includes('drive.usercontent.google.com')) {
      return null;
    }
    const pathMatch = parsed.pathname.match(/\/file\/(?:u\/\d+\/)?d\/([A-Za-z0-9_-]{10,120})/i);
    if (pathMatch?.[1]) return pathMatch[1];
    const idParam = parsed.searchParams.get('id');
    if (idParam && /^[A-Za-z0-9_-]{10,120}$/.test(idParam)) return idParam;
  } catch {
    // ignore
  }
  return null;
}

function extractDriveVideoUrlFromHtml(
  html: string,
  currentUrl: string,
  cookieHeader: string
): string | null {
  const fileId = extractDriveFileIdFromUrl(currentUrl);
  if (!fileId) return null;

  const formMatch = html.match(
    /<form[^>]+id=["']download-form["'][^>]*action=["']([^"']+)["'][^>]*>([\s\S]*?)<\/form>/i
  );
  if (formMatch?.[1]) {
    try {
      const actionUrl = new URL(decodeHtmlEntities(formMatch[1]), 'https://drive.google.com');
      const formInner = formMatch[2] || '';
      const inputRegex = /<input[^>]+type=["']hidden["'][^>]*>/gi;
      let match: RegExpExecArray | null;
      while ((match = inputRegex.exec(formInner)) !== null) {
        const tag = match[0];
        const name = tag.match(/name=["']([^"']+)["']/i)?.[1];
        const value = tag.match(/value=["']([^"']*)["']/i)?.[1];
        if (name) {
          actionUrl.searchParams.set(decodeHtmlEntities(name), decodeHtmlEntities(value ?? ''));
        }
      }
      if (!actionUrl.searchParams.has('id')) actionUrl.searchParams.set('id', fileId);
      if (!actionUrl.searchParams.has('export')) actionUrl.searchParams.set('export', 'download');
      if (!actionUrl.searchParams.has('confirm')) actionUrl.searchParams.set('confirm', 't');
      return validateProxyTargetUrl(actionUrl.toString()).toString();
    } catch {
      // fall through
    }
  }

  const confirmFromHtml =
    html.match(/name=["']confirm["']\s+value=["']([^"']+)["']/i)?.[1] ||
    html.match(/[?&]confirm=([0-9A-Za-z_-]+)/i)?.[1];
  const uuidFromHtml =
    html.match(/name=["']uuid["']\s+value=["']([^"']+)["']/i)?.[1] ||
    html.match(/[?&]uuid=([0-9A-Za-z_-]+)/i)?.[1];
  const warningCookieToken = cookieHeader.match(/download_warning_[^=]+=\s*([^;\s]+)/i)?.[1];
  const token = confirmFromHtml || warningCookieToken;

  if (
    token ||
    html.toLowerCase().includes('virus scan') ||
    html.toLowerCase().includes('download anyway') ||
    new URL(currentUrl).hostname.toLowerCase() === 'drive.google.com'
  ) {
    const confirmUrl = new URL('https://drive.usercontent.google.com/download');
    confirmUrl.searchParams.set('id', fileId);
    confirmUrl.searchParams.set('export', 'download');
    confirmUrl.searchParams.set('confirm', token || 't');
    if (uuidFromHtml) confirmUrl.searchParams.set('uuid', uuidFromHtml);
    return confirmUrl.toString();
  }

  return null;
}

function evaluateSafeStringConcatExpr(expr: string): string | null {
  const parts = expr.split('+').map((p) => p.trim()).filter(Boolean);
  if (parts.length === 0) return null;
  let out = '';
  for (const part of parts) {
    const litMatch = part.match(/^\(*['"]([^'"]*)['"]\)*((?:\.substring\(\d+(?:,\s*\d+)?\))*)$/);
    if (!litMatch) return null;
    let val = litMatch[1];
    const subs = litMatch[2] || '';
    const subRegex = /\.substring\((\d+)(?:,\s*(\d+))?\)/g;
    let sm: RegExpExecArray | null;
    while ((sm = subRegex.exec(subs)) !== null) {
      const start = Number(sm[1]);
      const end = sm[2] !== undefined ? Number(sm[2]) : undefined;
      val = val.substring(start, end);
    }
    out += val;
  }
  return out || null;
}

function extractStreamtapeVideoUrl(html: string, currentUrl: string): string | null {
  const innerRegex = /getElementById\(\s*['"](?:no)?(?:robot|ideoo)link['"]\s*\)\.innerHTML\s*=\s*([^;\n<]+)/gi;
  let match: RegExpExecArray | null;
  while ((match = innerRegex.exec(html)) !== null) {
    const rhs = (match[1] || '').trim();
    const evaluated = evaluateSafeStringConcatExpr(rhs);
    if (evaluated && evaluated.includes('get_video')) {
      const withProto = evaluated.startsWith('//') ? `https:${evaluated}` : evaluated;
      try {
        const resolved = new URL(decodeHtmlEntities(withProto), currentUrl);
        if (!resolved.searchParams.has('stream')) {
          resolved.searchParams.set('stream', '1');
        }
        return validateProxyTargetUrl(resolved.toString()).toString();
      } catch {
        // continue
      }
    }
  }

  const directGetVideo = html.match(/((?:https?:)?\/\/[^"'\s<>]*\/get_video\?id=[^"'\s<>]+)/i);
  if (directGetVideo?.[1]) {
    try {
      const resolved = new URL(
        directGetVideo[1].startsWith('//') ? `https:${directGetVideo[1]}` : decodeHtmlEntities(directGetVideo[1]),
        currentUrl
      );
      if (!resolved.searchParams.has('stream')) {
        resolved.searchParams.set('stream', '1');
      }
      return validateProxyTargetUrl(resolved.toString()).toString();
    } catch {
      // ignore
    }
  }

  return null;
}

async function resolveVideoUrlFromHtmlPage(
  html: string,
  currentUrl: string,
  cookieHeader: string,
  signal: AbortSignal
): Promise<string | null> {
  const host = (() => {
    try {
      return new URL(currentUrl).hostname.toLowerCase();
    } catch {
      return '';
    }
  })();

  // 1. Google Drive HTML confirmation
  if (host.includes('drive.google.com') || host.includes('drive.usercontent.google.com')) {
    const driveNext = extractDriveVideoUrlFromHtml(html, currentUrl, cookieHeader);
    if (driveNext && driveNext !== currentUrl) {
      return driveNext;
    }
  }

  // 2. Streamtape HTML extraction (safe literal/substring parser, no eval)
  if (host.includes('streamtape') || host.includes('strtape') || html.includes('get_video?id=')) {
    const tapeUrl = extractStreamtapeVideoUrl(html, currentUrl);
    if (tapeUrl && tapeUrl !== currentUrl) {
      return tapeUrl;
    }
  }

  // 3. Doodstream /pass_md5/ resolver
  const passMd5Match = html.match(/\/pass_md5\/([A-Za-z0-9_-]+\/[A-Za-z0-9_-]+)/);
  if (passMd5Match?.[0]) {
    try {
      const md5Url = new URL(passMd5Match[0], currentUrl);
      validateProxyTargetUrl(md5Url.toString());
      const md5Headers: Record<string, string> = {
        'User-Agent': DESKTOP_UA,
        Referer: currentUrl,
      };
      if (cookieHeader) md5Headers.Cookie = cookieHeader;
      const md5Res = await fetch(md5Url.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal,
        headers: md5Headers,
      });
      if (md5Res.ok) {
        const basePrefix = (await md5Res.text()).trim();
        if (/^https?:\/\//i.test(basePrefix)) {
          const token = passMd5Match[1].split('/')[1] || '';
          const candidate = `${basePrefix}moviekart?token=${encodeURIComponent(token)}&expiry=${Date.now()}`;
          return validateProxyTargetUrl(candidate).toString();
        }
      } else {
        await md5Res.body?.cancel().catch(() => {});
      }
    } catch {
      // fall through to generic extractors
    }
  }

  // 4. Meta refresh redirect
  const metaRefresh = html.match(
    /<meta[^>]+http-equiv=["']refresh["'][^>]+content=["'][^"']*url=([^"'\s>]+)["']/i
  );
  if (metaRefresh?.[1]) {
    try {
      const resolved = new URL(decodeHtmlEntities(metaRefresh[1]), currentUrl).toString();
      if (resolved !== currentUrl) {
        return validateProxyTargetUrl(resolved).toString();
      }
    } catch {
      // ignore
    }
  }

  // 5. <video src>, <source src>, or OpenGraph video URL
  const mediaTagMatch =
    html.match(/<meta[^>]+property=["']og:video:secure_url["'][^>]+content=["']([^"']+)["']/i) ||
    html.match(/<meta[^>]+property=["']og:video["'][^>]+content=["']([^"']+)["']/i) ||
    html.match(/<video[^>]+src=["']([^"']+)["']/i) ||
    html.match(/<source[^>]+src=["']([^"']+)["']/i);
  if (mediaTagMatch?.[1]) {
    const raw = decodeHtmlEntities(mediaTagMatch[1].trim());
    if (raw && !raw.startsWith('blob:') && !raw.startsWith('data:')) {
      try {
        const resolved = new URL(raw, currentUrl).toString();
        if (resolved !== currentUrl) {
          return validateProxyTargetUrl(resolved).toString();
        }
      } catch {
        // ignore
      }
    }
  }

  // 6. Direct .mp4 / .m3u8 media URL inside scripts/JSON player config (Filemoon / MixDrop / VOE / generic)
  const embeddedRegex =
    /["'](https?:\\?\/\\?\/[^"'\s<>]+\.(?:mp4|m3u8)(?:\?[^"'\s<>]*)?)["']/gi;
  let embMatch: RegExpExecArray | null;
  while ((embMatch = embeddedRegex.exec(html)) !== null) {
    const rawCandidate = decodeHtmlEntities(embMatch[1]);
    const lowerCandidate = rawCandidate.toLowerCase();
    if (
      lowerCandidate.includes('favicon') ||
      lowerCandidate.includes('preview') ||
      lowerCandidate.includes('thumb')
    ) {
      continue;
    }
    try {
      const resolved = new URL(rawCandidate, currentUrl).toString();
      if (resolved !== currentUrl) {
        return validateProxyTargetUrl(resolved).toString();
      }
    } catch {
      // keep searching
    }
  }

  return null;
}

async function resolveVideoUpstream(params: {
  initialUrl: string;
  initialMethod: 'GET' | 'HEAD';
  rangeHeader: string | null;
  ifRange: string | null;
  isFastStartCheck: boolean;
  isProbe: boolean;
  signal: AbortSignal;
}): Promise<{
  upstream: Response;
  finalUrl: string;
  cookieHeader: string;
}> {
  let currentUrl = params.initialUrl;
  let currentMethod = params.initialMethod;
  let cookieHeader = '';
  let redirectsUsed = 0;
  let htmlHopsUsed = 0;
  let referer: string | null = null;
  const visited = new Set<string>([currentUrl]);

  for (let step = 0; step < MAX_PROXY_REDIRECTS + MAX_HTML_FOLLOW_HOPS + 2; step++) {
    const validated = validateProxyTargetUrl(currentUrl);
    const reqHeaders: Record<string, string> = {
      'User-Agent': DESKTOP_UA,
      Accept: 'video/*,application/octet-stream;q=0.9,text/html;q=0.8,*/*;q=0.5',
      'Accept-Encoding': 'identity',
    };
    if (cookieHeader) reqHeaders.Cookie = cookieHeader;
    if (referer) reqHeaders.Referer = referer;

    if (params.rangeHeader) {
      reqHeaders.Range = params.rangeHeader;
    } else if (params.isFastStartCheck) {
      reqHeaders.Range = 'bytes=0-65535';
    } else if (params.isProbe) {
      reqHeaders.Range = 'bytes=0-1023';
    }

    if (params.ifRange && reqHeaders.Range) {
      reqHeaders['If-Range'] = params.ifRange;
    }

    let upstream = await fetch(validated.toString(), {
      method: currentMethod,
      redirect: 'manual',
      signal: params.signal,
      headers: reqHeaders,
    });
    cookieHeader = collectCookieHeader(upstream, cookieHeader);

    // Some origin servers reject HEAD (403/405); retry as 1-byte Range GET
    if (currentMethod === 'HEAD' && (upstream.status === 403 || upstream.status === 405)) {
      await upstream.body?.cancel().catch(() => {});
      currentMethod = 'GET';
      upstream = await fetch(validated.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: params.signal,
        headers: { ...reqHeaders, Range: reqHeaders.Range || 'bytes=0-0' },
      });
      cookieHeader = collectCookieHeader(upstream, cookieHeader);
    }

    if (
      (params.isProbe || params.isFastStartCheck) &&
      (upstream.status === 416 || upstream.status === 501) &&
      reqHeaders.Range
    ) {
      await upstream.body?.cancel().catch(() => {});
      const noRangeHeaders = { ...reqHeaders };
      delete noRangeHeaders.Range;
      delete noRangeHeaders['If-Range'];
      upstream = await fetch(validated.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: params.signal,
        headers: noRangeHeaders,
      });
      cookieHeader = collectCookieHeader(upstream, cookieHeader);
    }

    // Handle 301 / 302 / 303 / 307 / 308 redirects (up to 5 times)
    if (upstream.status >= 300 && upstream.status < 400) {
      const location = upstream.headers.get('location');
      await upstream.body?.cancel().catch(() => {});
      if (!location) {
        throw new Error('Upstream redirect missing Location header');
      }
      redirectsUsed++;
      if (redirectsUsed > MAX_PROXY_REDIRECTS) {
        throw new Error('Too many redirects while resolving video stream');
      }
      const nextUrl = validateProxyTargetUrl(new URL(location, validated).toString()).toString();
      referer = validated.toString();
      currentUrl = nextUrl;
      if (upstream.status === 303 && currentMethod === 'HEAD') {
        currentMethod = 'GET';
      }
      continue;
    }

    // Check if upstream returned HTML — DO NOT immediately block HTML, follow to video file!
    const rawCt = upstream.headers.get('content-type') || '';
    const ct = rawCt.split(';')[0].trim().toLowerCase();
    if (!params.isFastStartCheck && upstream.ok && (ct.includes('html') || ct === 'text/plain')) {
      if (currentMethod === 'HEAD' || (upstream.status === 206 && reqHeaders.Range)) {
        await upstream.body?.cancel().catch(() => {});
        const fullHtmlHeaders = { ...reqHeaders };
        delete fullHtmlHeaders.Range;
        delete fullHtmlHeaders['If-Range'];
        upstream = await fetch(validated.toString(), {
          method: 'GET',
          redirect: 'manual',
          signal: params.signal,
          headers: fullHtmlHeaders,
        });
        cookieHeader = collectCookieHeader(upstream, cookieHeader);
        currentMethod = 'GET';
      }

      const htmlBytes = await readHeadBytes(upstream.body, 262144);
      const htmlText = new TextDecoder().decode(htmlBytes);

      if (htmlHopsUsed < MAX_HTML_FOLLOW_HOPS) {
        const nextVideoUrl = await resolveVideoUrlFromHtmlPage(
          htmlText,
          validated.toString(),
          cookieHeader,
          params.signal
        );
        if (nextVideoUrl && !visited.has(nextVideoUrl)) {
          visited.add(nextVideoUrl);
          htmlHopsUsed++;
          referer = validated.toString();
          currentUrl = nextVideoUrl;
          continue;
        }
      }

      // Still HTML with no resolvable video file — synthesize an empty HTML response marker
      return {
        upstream: new Response(null, {
          status: upstream.status,
          headers: { 'Content-Type': ct || 'text/html' },
        }),
        finalUrl: validated.toString(),
        cookieHeader,
      };
    }

    return { upstream, finalUrl: validated.toString(), cookieHeader };
  }

  throw new Error('Too many redirects while resolving video stream');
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

const DRIVE_FILE_ID_REGEX = /^[A-Za-z0-9_-]{10,120}$/;

function decodeDriveEscapedUrl(raw: string): string {
  return raw
    .replace(/\\u0026/gi, '&')
    .replace(/\\u003d/gi, '=')
    .replace(/\\u002f/gi, '/')
    .replace(/\\\//g, '/')
    .replace(/&amp;/g, '&')
    .trim();
}

function parseFmtStreamMapString(rawMap: string): Map<string, string> {
  const streams = new Map<string, string>();
  if (!rawMap) return streams;
  const entries = rawMap.split(',');
  for (const entry of entries) {
    const pipeIdx = entry.indexOf('|');
    if (pipeIdx <= 0) continue;
    const itag = entry.slice(0, pipeIdx).trim();
    const rawUrl = decodeDriveEscapedUrl(entry.slice(pipeIdx + 1));
    if (itag && /^https?:\/\//i.test(rawUrl)) {
      streams.set(itag, rawUrl);
    }
  }
  return streams;
}

function parseUrlEncodedFmtStreamMap(rawMap: string): Map<string, string> {
  const streams = new Map<string, string>();
  if (!rawMap) return streams;
  const entries = rawMap.split(',');
  for (const entry of entries) {
    const params = new URLSearchParams(entry);
    const itag = (params.get('itag') || '').trim();
    const rawUrl = decodeDriveEscapedUrl(params.get('url') || '');
    if (itag && /^https?:\/\//i.test(rawUrl)) {
      streams.set(itag, rawUrl);
    }
  }
  return streams;
}

function pickBestTranscodedStreamUrl(
  streams: Map<string, string>,
  quality: string
): string | null {
  const q = quality.toLowerCase();
  const preferredItags =
    q === '1080p'
      ? ['37', '22', '59', '18']
      : q === '480p'
        ? ['59', '18', '22', '37']
        : ['22', '59', '18', '37']; // 720p default

  for (const itag of preferredItags) {
    const candidate = streams.get(itag);
    if (candidate) return candidate;
  }
  for (const [, candidate] of streams) {
    if (candidate) return candidate;
  }
  return null;
}

async function resolveDriveTranscodedMp4Upstream(params: {
  fileId: string;
  quality: string;
  method: 'GET' | 'HEAD';
  rangeHeader: string | null;
  ifRange: string | null;
  signal: AbortSignal;
}): Promise<{
  upstream: Response;
  finalUrl: string;
  cookieHeader: string;
} | { error: string; status: number }> {
  let cookieHeader = '';
  let streams = new Map<string, string>();
  let reasonHint = '';

  const infoEndpoints = [
    `https://drive.google.com/u/0/get_video_info?docid=${encodeURIComponent(params.fileId)}`,
    `https://drive.google.com/get_video_info?docid=${encodeURIComponent(params.fileId)}`,
  ];

  for (const endpoint of infoEndpoints) {
    try {
      const infoRes = await fetch(endpoint, {
        method: 'GET',
        redirect: 'follow',
        signal: params.signal,
        headers: {
          'User-Agent': DESKTOP_UA,
          'Accept-Language': 'en-US,en;q=0.9',
          ...(cookieHeader ? { Cookie: cookieHeader } : {}),
        },
      });
      cookieHeader = collectCookieHeader(infoRes, cookieHeader);
      const text = await infoRes.text();
      const parsed = new URLSearchParams(text);
      const fmtMap = parsed.get('fmt_stream_map') || '';
      const urlFmtMap = parsed.get('url_encoded_fmt_stream_map') || '';

      if (fmtMap) {
        streams = parseFmtStreamMapString(fmtMap);
      }
      if (streams.size === 0 && urlFmtMap) {
        streams = parseUrlEncodedFmtStreamMap(urlFmtMap);
      }
      if (streams.size > 0) break;

      const reason = parsed.get('reason') || '';
      if (reason) reasonHint = reason;
    } catch {
      // Try next endpoint
    }
  }

  // Fallback: inspect Drive preview HTML payload server-side for fmt_stream_map
  if (streams.size === 0) {
    try {
      const pageRes = await fetch(
        `https://drive.google.com/file/d/${encodeURIComponent(params.fileId)}/preview`,
        {
          method: 'GET',
          redirect: 'follow',
          signal: params.signal,
          headers: {
            'User-Agent': DESKTOP_UA,
            'Accept-Language': 'en-US,en;q=0.9',
            ...(cookieHeader ? { Cookie: cookieHeader } : {}),
          },
        }
      );
      cookieHeader = collectCookieHeader(pageRes, cookieHeader);
      const html = await pageRes.text();
      const fmtJsonMatch =
        html.match(/\["fmt_stream_map"\s*,\s*"([^"]+)"\]/) ||
        html.match(/"fmt_stream_map"\s*:\s*"([^"]+)"/);
      if (fmtJsonMatch?.[1]) {
        streams = parseFmtStreamMapString(decodeDriveEscapedUrl(fmtJsonMatch[1]));
      }
      if (streams.size === 0) {
        const urlFmtMatch =
          html.match(/\["url_encoded_fmt_stream_map"\s*,\s*"([^"]+)"\]/) ||
          html.match(/"url_encoded_fmt_stream_map"\s*:\s*"([^"]+)"/);
        if (urlFmtMatch?.[1]) {
          streams = parseUrlEncodedFmtStreamMap(decodeDriveEscapedUrl(urlFmtMatch[1]));
        }
      }
    } catch {
      // ignore
    }
  }

  const chosenUrl = pickBestTranscodedStreamUrl(streams, params.quality);
  if (!chosenUrl) {
    return {
      status: 502,
      error:
        reasonHint ||
        'Phone MP4 conversion stream unavailable for this Drive video yet. Use Download or Open Original Link.',
    };
  }

  let currentUrl = chosenUrl;
  let currentMethod = params.method;
  for (let hop = 0; hop <= MAX_PROXY_REDIRECTS; hop++) {
    const validated = validateProxyTargetUrl(currentUrl);
    const streamHeaders: Record<string, string> = {
      'User-Agent': DESKTOP_UA,
      Accept: 'video/mp4,video/*;q=0.9,*/*;q=0.5',
      'Accept-Encoding': 'identity',
      Referer: 'https://drive.google.com/',
    };
    if (cookieHeader) streamHeaders.Cookie = cookieHeader;
    if (params.rangeHeader) streamHeaders.Range = params.rangeHeader;
    if (params.ifRange && params.rangeHeader) streamHeaders['If-Range'] = params.ifRange;

    let upstream = await fetch(validated.toString(), {
      method: currentMethod,
      redirect: 'manual',
      signal: params.signal,
      headers: streamHeaders,
    });
    cookieHeader = collectCookieHeader(upstream, cookieHeader);

    if (currentMethod === 'HEAD' && (upstream.status === 403 || upstream.status === 405)) {
      await upstream.body?.cancel().catch(() => {});
      currentMethod = 'GET';
      upstream = await fetch(validated.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: params.signal,
        headers: { ...streamHeaders, Range: streamHeaders.Range || 'bytes=0-0' },
      });
      cookieHeader = collectCookieHeader(upstream, cookieHeader);
    }

    if (upstream.status >= 300 && upstream.status < 400) {
      const location = upstream.headers.get('location');
      await upstream.body?.cancel().catch(() => {});
      if (!location) break;
      currentUrl = new URL(location, validated).toString();
      continue;
    }

    return { upstream, finalUrl: validated.toString(), cookieHeader };
  }

  return {
    status: 502,
    error: 'Too many redirects while loading phone MP4 stream.',
  };
}

export default async function handler(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 200, headers: buildCorsHeaders(req) });
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return jsonResponse(req, 405, { ok: false, error: 'Method not allowed' });
  }

  const reqUrl = new URL(req.url);
  const isDriveTranscode = reqUrl.searchParams.get('driveTranscode') === '1';
  const transcodeFileId = (reqUrl.searchParams.get('fileId') || '').trim();
  const transcodeQuality = (reqUrl.searchParams.get('quality') || '720p').trim();
  const targetParam = (reqUrl.searchParams.get('url') || '').trim();
  const isProbe = reqUrl.searchParams.get('probe') === '1';
  const isFastStartCheck = reqUrl.searchParams.get('faststart') === '1';

  if (isDriveTranscode) {
    if (!DRIVE_FILE_ID_REGEX.test(transcodeFileId)) {
      return jsonResponse(req, 400, { ok: false, error: 'Invalid Google Drive fileId' });
    }
  } else if (!targetParam) {
    return jsonResponse(req, 400, { ok: false, error: 'Missing url parameter' });
  }

  let validatedInitial: URL | null = null;
  if (!isDriveTranscode) {
    try {
      validatedInitial = validateProxyTargetUrl(targetParam);
    } catch (err) {
      return jsonResponse(req, 400, {
        ok: false,
        error: err instanceof Error ? err.message : 'Blocked video URL',
      });
    }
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
    let resolved: {
      upstream: Response;
      finalUrl: string;
      cookieHeader: string;
    };

    if (isDriveTranscode) {
      const transcodeResult = await resolveDriveTranscodedMp4Upstream({
        fileId: transcodeFileId,
        quality: transcodeQuality,
        method: req.method === 'HEAD' ? 'HEAD' : 'GET',
        rangeHeader,
        ifRange,
        signal: abortController.signal,
      });
      if ('error' in transcodeResult) {
        clearTimeout(timeoutTimer);
        return jsonResponse(req, transcodeResult.status, {
          ok: false,
          isTranscodeUnavailable: true,
          error: transcodeResult.error,
        });
      }
      resolved = transcodeResult;
    } else {
      resolved = await resolveVideoUpstream({
        initialUrl: validatedInitial!.toString(),
        initialMethod: req.method === 'HEAD' && !isFastStartCheck ? 'HEAD' : 'GET',
        rangeHeader,
        ifRange,
        isFastStartCheck,
        isProbe,
        signal: abortController.signal,
      });
    }

    clearTimeout(timeoutTimer);

    const upstream = resolved.upstream;
    const rawCt = upstream.headers.get('content-type') || '';
    const contentType = rawCt.split(';')[0].trim().toLowerCase();
    const finalUrlStr =
      resolved.finalUrl ||
      validatedInitial?.toString() ||
      `https://drive.google.com/uc?export=download&id=${encodeURIComponent(transcodeFileId)}`;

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
        error: HOST_UNAVAILABLE_MSG,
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
        error: HOST_UNAVAILABLE_MSG,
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
            error: HOST_UNAVAILABLE_MSG,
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
            error: HOST_UNAVAILABLE_MSG,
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
          error: HOST_UNAVAILABLE_MSG,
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
          error: HOST_UNAVAILABLE_MSG,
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
    const errHost = validatedInitial?.host || 'drive.google.com';
    const message = isTimeout
      ? `Connection to ${errHost} timed out after ${Math.round(UPSTREAM_TIMEOUT_MS / 1000)}s.`
      : err instanceof Error
        ? `Stream server unreachable (${errHost}): ${err.message}`
        : `Stream server unreachable (${errHost}).`;
    return jsonResponse(req, isTimeout ? 504 : 502, {
      ok: false,
      error: message,
    });
  } finally {
    req.signal?.removeEventListener('abort', handleReqAbort);
  }
}
