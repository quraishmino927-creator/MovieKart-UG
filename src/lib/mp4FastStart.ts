import { extractGoogleDriveFileId } from './offlineDownloads';
import { isYouTubeUrl } from './liveChannels';

export interface Mp4FastStartResult {
  status: 'faststart' | 'slow_moov_end' | 'not_mp4' | 'unknown' | 'checking';
  isMp4: boolean;
  isFastStart: boolean;
  moovPosition: 'start' | 'end' | 'unknown';
  warning?: string;
  totalBytes?: number | null;
}

const KNOWN_TOP_ATOMS = new Set([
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

export function inspectMp4BoxHeaderBytes(bytes: Uint8Array): {
  isMp4: boolean;
  isFastStart: boolean;
  moovPosition: 'start' | 'end' | 'unknown';
} {
  let offset = 0;
  let sawFtyp = false;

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

    if (offset === 0 && !KNOWN_TOP_ATOMS.has(type)) {
      return { isMp4: false, isFastStart: true, moovPosition: 'unknown' };
    }

    if (type === 'ftyp') sawFtyp = true;
    if (type === 'moov') return { isMp4: true, isFastStart: true, moovPosition: 'start' };
    if (type === 'mdat') return { isMp4: true, isFastStart: false, moovPosition: 'end' };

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
      break;
    }

    if (!Number.isFinite(boxSize) || boxSize < 8) break;
    offset += boxSize;
  }

  return {
    isMp4: sawFtyp,
    isFastStart: true,
    moovPosition: 'unknown',
  };
}

/**
 * Inspects a local File selected in Admin Panel by walking top-level MP4 boxes via tiny 16-byte slices.
 */
export async function checkLocalVideoFileFastStart(file: File): Promise<Mp4FastStartResult> {
  try {
    let offset = 0;
    let sawFtyp = false;
    let hops = 0;

    while (offset + 8 <= file.size && hops < 32) {
      hops++;
      const headerBuf = new Uint8Array(await file.slice(offset, offset + 16).arrayBuffer());
      if (headerBuf.byteLength < 8) break;

      const size32 =
        ((headerBuf[0] << 24) |
          (headerBuf[1] << 16) |
          (headerBuf[2] << 8) |
          headerBuf[3]) >>>
        0;
      const type = String.fromCharCode(headerBuf[4], headerBuf[5], headerBuf[6], headerBuf[7]);

      if (offset === 0 && !KNOWN_TOP_ATOMS.has(type)) {
        return {
          status: 'not_mp4',
          isMp4: false,
          isFastStart: true,
          moovPosition: 'unknown',
          totalBytes: file.size,
        };
      }

      if (type === 'ftyp') sawFtyp = true;

      if (type === 'moov') {
        return {
          status: 'faststart',
          isMp4: true,
          isFastStart: true,
          moovPosition: 'start',
          totalBytes: file.size,
        };
      }

      if (type === 'mdat') {
        return {
          status: 'slow_moov_end',
          isMp4: true,
          isFastStart: false,
          moovPosition: 'end',
          warning: 'This MP4 will load slow - re-export with FastStart / Web Optimized',
          totalBytes: file.size,
        };
      }

      let boxSize = size32;
      if (size32 === 1) {
        if (headerBuf.byteLength < 16) break;
        const hi =
          ((headerBuf[8] << 24) |
            (headerBuf[9] << 16) |
            (headerBuf[10] << 8) |
            headerBuf[11]) >>>
          0;
        const lo =
          ((headerBuf[12] << 24) |
            (headerBuf[13] << 16) |
            (headerBuf[14] << 8) |
            headerBuf[15]) >>>
          0;
        boxSize = hi * 4294967296 + lo;
      } else if (size32 === 0) {
        break;
      }

      if (!Number.isFinite(boxSize) || boxSize < 8) break;
      offset += boxSize;
    }

    return {
      status: sawFtyp ? 'unknown' : 'not_mp4',
      isMp4: sawFtyp,
      isFastStart: true,
      moovPosition: 'unknown',
      totalBytes: file.size,
    };
  } catch {
    return {
      status: 'unknown',
      isMp4: false,
      isFastStart: true,
      moovPosition: 'unknown',
      totalBytes: file.size,
    };
  }
}

/**
 * Checks remote MP4 URL for FastStart (moov before mdat) using a tiny 64KB Range request.
 * For HTTPS links, tries direct CORS Range first before falling back to /api/video-proxy?faststart=1.
 */
export async function checkRemoteMp4FastStart(rawUrl: string): Promise<Mp4FastStartResult> {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed || !/^https?:\/\//i.test(trimmed)) {
    return { status: 'unknown', isMp4: false, isFastStart: true, moovPosition: 'unknown' };
  }
  if (isYouTubeUrl(trimmed) || extractGoogleDriveFileId(trimmed)) {
    return { status: 'not_mp4', isMp4: false, isFastStart: true, moovPosition: 'unknown' };
  }

  // Try direct 64KB Range check on HTTPS links first (no Worker needed if CORS allows)
  if (/^https:\/\//i.test(trimmed)) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    try {
      const directRes = await fetch(trimmed, {
        method: 'GET',
        mode: 'cors',
        headers: { Range: 'bytes=0-65535' },
        cache: 'no-store',
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (directRes.ok || directRes.status === 206) {
        const buf = new Uint8Array(await directRes.arrayBuffer());
        const parsed = inspectMp4BoxHeaderBytes(buf.subarray(0, 65536));
        const cr = directRes.headers.get('content-range') || '';
        const crMatch = cr.match(/\/(\d+)\s*$/);
        const totalBytes = crMatch?.[1] ? Number(crMatch[1]) : null;
        if (parsed.isMp4 && parsed.moovPosition === 'end') {
          return {
            status: 'slow_moov_end',
            isMp4: true,
            isFastStart: false,
            moovPosition: 'end',
            warning: 'This MP4 will load slow - re-export with FastStart / Web Optimized',
            totalBytes,
          };
        }
        if (parsed.isMp4 && parsed.moovPosition === 'start') {
          return {
            status: 'faststart',
            isMp4: true,
            isFastStart: true,
            moovPosition: 'start',
            totalBytes,
          };
        }
      }
    } catch {
      clearTimeout(timer);
    }
  }

  try {
    const res = await fetch(
      `/api/video-proxy?url=${encodeURIComponent(trimmed)}&faststart=1`,
      { cache: 'no-store' }
    );
    const data = await res.json().catch(() => null);
    if (!res.ok || !data || data.ok === false) {
      return { status: 'unknown', isMp4: false, isFastStart: true, moovPosition: 'unknown' };
    }

    if (data.isMp4 && data.moovPosition === 'end') {
      return {
        status: 'slow_moov_end',
        isMp4: true,
        isFastStart: false,
        moovPosition: 'end',
        warning:
          data.warning || 'This MP4 will load slow - re-export with FastStart / Web Optimized',
        totalBytes: typeof data.totalBytes === 'number' ? data.totalBytes : null,
      };
    }

    if (data.isMp4 && data.moovPosition === 'start') {
      return {
        status: 'faststart',
        isMp4: true,
        isFastStart: true,
        moovPosition: 'start',
        totalBytes: typeof data.totalBytes === 'number' ? data.totalBytes : null,
      };
    }

    return {
      status: data.isMp4 ? 'unknown' : 'not_mp4',
      isMp4: Boolean(data.isMp4),
      isFastStart: true,
      moovPosition: 'unknown',
      totalBytes: typeof data.totalBytes === 'number' ? data.totalBytes : null,
    };
  } catch {
    return { status: 'unknown', isMp4: false, isFastStart: true, moovPosition: 'unknown' };
  }
}

export interface StreamProbeDiagnostics {
  ok: boolean;
  httpStatus: number | null;
  statusLabel: string;
  reason: string;
  contentLength: number | null;
  isCorsBlocked?: boolean;
  isTimeout?: boolean;
}

/**
 * Tiny 0-1 byte diagnostic probe used ONLY on error/5s-stall or Admin status bar
 * to surface the real HTTP status (200 / 206 / Worker 522 / 404 / CORS blocked / Timeout)
 * without downloading the file.
 */
export async function probeStreamDiagnostics(params: {
  rawUrl: string;
  viaWorker: boolean;
}): Promise<StreamProbeDiagnostics> {
  const trimmed = (params.rawUrl || '').trim();
  if (!trimmed) {
    return {
      ok: false,
      httpStatus: null,
      statusLabel: 'Error',
      reason: 'Missing video stream URL',
      contentLength: null,
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4000);

  if (params.viaWorker) {
    try {
      const res = await fetch(
        `/api/video-proxy?url=${encodeURIComponent(trimmed)}&probe=1`,
        { cache: 'no-store', signal: controller.signal }
      );
      clearTimeout(timer);
      const data = await res.json().catch(() => null);
      if (res.ok && data?.ok) {
        const upstreamStatus = typeof data.status === 'number' ? data.status : res.status;
        const parsedLen = data.contentLength ? Number(data.contentLength) : null;
        return {
          ok: true,
          httpStatus: upstreamStatus,
          statusLabel: String(upstreamStatus),
          reason: `Worker ${upstreamStatus} OK`,
          contentLength: parsedLen && Number.isFinite(parsedLen) ? parsedLen : null,
        };
      }
      const errStatus = typeof data?.status === 'number' ? data.status : res.status;
      return {
        ok: false,
        httpStatus: errStatus,
        statusLabel: `Worker ${errStatus} Error`,
        reason:
          typeof data?.error === 'string' && data.error.trim()
            ? `Worker ${errStatus}: ${data.error}`
            : `Worker HTTP ${errStatus}`,
        contentLength: null,
      };
    } catch (err) {
      clearTimeout(timer);
      const isTimeout = err instanceof Error && err.name === 'AbortError';
      return {
        ok: false,
        httpStatus: isTimeout ? 504 : null,
        statusLabel: isTimeout ? 'Worker Timeout' : 'Worker Error',
        reason: isTimeout
          ? 'Worker Timeout (no response in 4s)'
          : 'Worker unreachable or blocked',
        contentLength: null,
        isTimeout,
      };
    }
  }

  // Direct HTTPS probe (1-byte Range)
  try {
    const res = await fetch(trimmed, {
      method: 'GET',
      mode: 'cors',
      headers: { Range: 'bytes=0-0' },
      cache: 'no-store',
      signal: controller.signal,
    });
    clearTimeout(timer);

    const cr = res.headers.get('content-range') || '';
    const crMatch = cr.match(/\/(\d+)\s*$/);
    const cl = res.headers.get('content-length');
    const totalLen = crMatch?.[1]
      ? Number(crMatch[1])
      : cl && res.status === 200
        ? Number(cl)
        : null;

    if (res.ok || res.status === 206) {
      return {
        ok: true,
        httpStatus: res.status,
        statusLabel: String(res.status),
        reason: `HTTP ${res.status} OK`,
        contentLength: totalLen && Number.isFinite(totalLen) ? totalLen : null,
      };
    }

    return {
      ok: false,
      httpStatus: res.status,
      statusLabel: `${res.status} Error`,
      reason: `HTTP ${res.status} from video source`,
      contentLength: null,
    };
  } catch (err) {
    clearTimeout(timer);
    if (err instanceof Error && err.name === 'AbortError') {
      return {
        ok: false,
        httpStatus: 504,
        statusLabel: 'Timeout',
        reason: 'Timeout (source did not respond in 4s)',
        contentLength: null,
        isTimeout: true,
      };
    }

    // Distinguish CORS blocked vs dead/unreachable
    const ncController = new AbortController();
    const ncTimer = setTimeout(() => ncController.abort(), 2500);
    try {
      await fetch(trimmed, {
        method: 'HEAD',
        mode: 'no-cors',
        cache: 'no-store',
        signal: ncController.signal,
      });
      clearTimeout(ncTimer);
      return {
        ok: false,
        httpStatus: null,
        statusLabel: 'CORS blocked',
        reason: 'CORS blocked by video host (or non-CORS server)',
        contentLength: null,
        isCorsBlocked: true,
      };
    } catch {
      clearTimeout(ncTimer);
      return {
        ok: false,
        httpStatus: null,
        statusLabel: 'Error',
        reason: 'Source unreachable or connection refused',
        contentLength: null,
      };
    }
  }
}

export const CLOUDFLARE_WORKERS_DOMAIN = 'moviekart-ug.quraishmino927.workers.dev';

export const FIREBASE_CORS_JSON_SNIPPET = `[
  {
    "origin": [
      "https://moviekart-ug.quraishmino927.workers.dev",
      "https://moviekartug.netlify.app",
      "http://localhost:3000"
    ],
    "method": ["GET", "HEAD", "OPTIONS"],
    "responseHeader": [
      "Content-Type",
      "Content-Length",
      "Content-Range",
      "Accept-Ranges",
      "Range",
      "If-Range",
      "ETag",
      "Last-Modified",
      "x-goog-resumable"
    ],
    "maxAgeSeconds": 3600
  }
]`;

export const FIREBASE_CORS_GCLOUD_COMMAND =
  'gcloud storage buckets update gs://moviekart-ug.firebasestorage.app --cors-file=cors.json';

export interface FirebaseCorsCheckResult {
  isFirebaseUrl: boolean;
  status: 'idle' | 'checking' | 'allowed' | 'blocked' | 'http_error' | 'unreachable';
  origin: string;
  httpStatus?: number;
  message?: string;
}

export function isFirebaseStorageUrl(rawUrl: string): boolean {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'firebasestorage.googleapis.com' ||
      host === 'storage.googleapis.com' ||
      host.endsWith('.firebasestorage.app')
    );
  } catch {
    return false;
  }
}

/**
 * Tests whether a Firebase Storage video URL permits CORS requests from the current domain
 * using a tiny 1-byte Range probe (never downloads the video).
 */
export async function checkFirebaseStorageCors(rawUrl: string): Promise<FirebaseCorsCheckResult> {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const host = typeof window !== 'undefined' ? window.location.hostname : CLOUDFLARE_WORKERS_DOMAIN;
  const trimmed = (rawUrl || '').trim();

  if (!isFirebaseStorageUrl(trimmed)) {
    return { isFirebaseUrl: false, status: 'idle', origin };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);

  try {
    const res = await fetch(trimmed, {
      method: 'GET',
      mode: 'cors',
      headers: { Range: 'bytes=0-0' },
      cache: 'no-store',
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (res.ok || res.status === 206) {
      return {
        isFirebaseUrl: true,
        status: 'allowed',
        origin,
        httpStatus: res.status,
        message: `Firebase Storage CORS allowed on ${host}`,
      };
    }

    return {
      isFirebaseUrl: true,
      status: 'http_error',
      origin,
      httpStatus: res.status,
      message: `Firebase link returned HTTP ${res.status}. Check Storage Rules or token.`,
    };
  } catch {
    clearTimeout(timer);
    // Confirm whether the URL is actually reachable via no-cors HEAD (distinguishes CORS block from offline)
    const noCorsController = new AbortController();
    const noCorsTimer = setTimeout(() => noCorsController.abort(), 4000);
    try {
      await fetch(trimmed, {
        method: 'HEAD',
        mode: 'no-cors',
        cache: 'no-store',
        signal: noCorsController.signal,
      });
      clearTimeout(noCorsTimer);
      return {
        isFirebaseUrl: true,
        status: 'blocked',
        origin,
        message: `Firebase link is blocked by CORS on ${host}. Add ${CLOUDFLARE_WORKERS_DOMAIN} to Firebase Storage CORS.`,
      };
    } catch {
      clearTimeout(noCorsTimer);
      return {
        isFirebaseUrl: true,
        status: 'unreachable',
        origin,
        message: `Could not probe Firebase link from ${host} (CORS blocked or network offline).`,
      };
    }
  }
}

