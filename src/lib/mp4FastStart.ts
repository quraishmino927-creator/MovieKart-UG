import { extractGoogleDriveFileId } from './offlineDownloads';
import { isYouTubeUrl } from './liveChannels';

export type DetectedVideoCodec = 'h264' | 'hevc' | 'av1' | 'vp9' | 'unknown';

export interface Mp4FastStartResult {
  status: 'faststart' | 'slow_moov_end' | 'not_mp4' | 'mkv' | 'unknown' | 'checking';
  isMp4: boolean;
  isMkv?: boolean;
  isFastStart: boolean;
  moovPosition: 'start' | 'end' | 'unknown';
  warning?: string;
  mkvWarning?: string;
  codec?: DetectedVideoCodec;
  codecLabel?: string;
  totalBytes?: number | null;
}

export const MKV_UPLOAD_WARNING =
  'MKV may not play on phones. Convert to MP4 on cloudconvert.com for streaming.';

export const CODEC_CHECK_GUIDE =
  'Codec: H.264 + AAC = Will play, HEVC/H.265 = May not play on phones';

export function isMkvUrl(rawUrl: string): boolean {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    const fullPath = `${parsed.pathname}${parsed.search}`.toLowerCase();
    return (
      /\.mkv($|[?#&])/i.test(parsed.pathname) ||
      /%2f[^&]*\.mkv/i.test(fullPath) ||
      /[?&](?:file|filename|name)=[^&]*\.mkv/i.test(fullPath) ||
      /\.mkv(?:$|\b)/i.test(decodeURIComponent(parsed.pathname))
    );
  } catch {
    return /\.mkv($|[?#])/i.test(trimmed.toLowerCase());
  }
}

export function isMkvFile(file: File): boolean {
  const name = (file.name || '').toLowerCase();
  const type = (file.type || '').toLowerCase();
  return name.endsWith('.mkv') || type.includes('matroska') || type.includes('mkv');
}

function bytesContainAsciiToken(bytes: Uint8Array, token: string): boolean {
  if (!bytes || bytes.length < token.length) return false;
  const target = Array.from(token).map((ch) => ch.charCodeAt(0));
  outer: for (let i = 0; i <= bytes.length - target.length; i++) {
    for (let j = 0; j < target.length; j++) {
      if (bytes[i + j] !== target[j]) continue outer;
    }
    return true;
  }
  return false;
}

export function isEbmlMkvHeader(bytes: Uint8Array): boolean {
  if (!bytes || bytes.length < 4) return false;
  return (
    bytes[0] === 0x1a &&
    bytes[1] === 0x45 &&
    bytes[2] === 0xdf &&
    bytes[3] === 0xa3
  );
}

export function formatCodecResult(codec: DetectedVideoCodec): {
  codec: DetectedVideoCodec;
  codecLabel: string;
} {
  switch (codec) {
    case 'h264':
      return { codec: 'h264', codecLabel: 'Codec: H.264 = Will play' };
    case 'hevc':
      return { codec: 'hevc', codecLabel: 'Codec: HEVC/H.265 = May not play on phones' };
    case 'av1':
      return { codec: 'av1', codecLabel: 'Codec: AV1 (newer phones only — H.264 recommended)' };
    case 'vp9':
      return { codec: 'vp9', codecLabel: 'Codec: VP9 (H.264 MP4 recommended for all phones)' };
    default:
      return { codec: 'unknown', codecLabel: CODEC_CHECK_GUIDE };
  }
}

export function detectCodecFromHeaderBytes(bytes: Uint8Array): {
  codec: DetectedVideoCodec;
  codecLabel: string;
} {
  if (!bytes || bytes.length < 12) {
    return formatCodecResult('unknown');
  }

  // HEVC / H.265 tokens (MP4 sample entries + Matroska CodecID)
  if (
    bytesContainAsciiToken(bytes, 'V_MPEGH/ISO/HEVC') ||
    bytesContainAsciiToken(bytes, 'hvc1') ||
    bytesContainAsciiToken(bytes, 'hev1')
  ) {
    return formatCodecResult('hevc');
  }

  // H.264 / AVC tokens (MP4 sample entries + Matroska CodecID)
  if (
    bytesContainAsciiToken(bytes, 'V_MPEG4/ISO/AVC') ||
    bytesContainAsciiToken(bytes, 'avc1') ||
    bytesContainAsciiToken(bytes, 'avc3') ||
    bytesContainAsciiToken(bytes, 'avcC')
  ) {
    return formatCodecResult('h264');
  }

  if (
    bytesContainAsciiToken(bytes, 'V_AV1') ||
    bytesContainAsciiToken(bytes, 'av01')
  ) {
    return formatCodecResult('av1');
  }

  if (
    bytesContainAsciiToken(bytes, 'V_VP9') ||
    bytesContainAsciiToken(bytes, 'vp09')
  ) {
    return formatCodecResult('vp9');
  }

  return formatCodecResult('unknown');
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
  isMkv: boolean;
  isFastStart: boolean;
  moovPosition: 'start' | 'end' | 'unknown';
  codec: DetectedVideoCodec;
  codecLabel: string;
} {
  if (isEbmlMkvHeader(bytes)) {
    const codecInfo = detectCodecFromHeaderBytes(bytes);
    return {
      isMp4: false,
      isMkv: true,
      isFastStart: true,
      moovPosition: 'unknown',
      ...codecInfo,
    };
  }

  let offset = 0;
  let sawFtyp = false;
  const codecInfo = detectCodecFromHeaderBytes(bytes);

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
      return {
        isMp4: false,
        isMkv: false,
        isFastStart: true,
        moovPosition: 'unknown',
        ...codecInfo,
      };
    }

    if (type === 'ftyp') sawFtyp = true;
    if (type === 'moov') {
      return {
        isMp4: true,
        isMkv: false,
        isFastStart: true,
        moovPosition: 'start',
        ...codecInfo,
      };
    }
    if (type === 'mdat') {
      return {
        isMp4: true,
        isMkv: false,
        isFastStart: false,
        moovPosition: 'end',
        ...codecInfo,
      };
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
      break;
    }

    if (!Number.isFinite(boxSize) || boxSize < 8) break;
    offset += boxSize;
  }

  return {
    isMp4: sawFtyp,
    isMkv: false,
    isFastStart: true,
    moovPosition: 'unknown',
    ...codecInfo,
  };
}

/**
 * Inspects a local File selected in Admin Panel via tiny slices (never loads full file into memory):
 * - Checks MP4 FastStart (moov before mdat)
 * - Checks MKV EBML container and shows MKV mobile compatibility warning
 * - Checks H.264 vs HEVC/H.265 codec inside header slices
 */
export async function checkLocalVideoFileFastStart(file: File): Promise<Mp4FastStartResult> {
  try {
    const firstSliceSize = Math.min(file.size, 65536);
    const firstBytes = new Uint8Array(await file.slice(0, firstSliceSize).arrayBuffer());
    const looksMkv = isMkvFile(file) || isEbmlMkvHeader(firstBytes);

    if (looksMkv) {
      const codecInfo = detectCodecFromHeaderBytes(firstBytes);
      return {
        status: 'mkv',
        isMp4: false,
        isMkv: true,
        isFastStart: true,
        moovPosition: 'unknown',
        mkvWarning: MKV_UPLOAD_WARNING,
        ...codecInfo,
        totalBytes: file.size,
      };
    }

    let offset = 0;
    let sawFtyp = false;
    let hops = 0;
    let codecInfo = detectCodecFromHeaderBytes(firstBytes);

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
          isMkv: false,
          isFastStart: true,
          moovPosition: 'unknown',
          ...codecInfo,
          totalBytes: file.size,
        };
      }

      if (type === 'ftyp') sawFtyp = true;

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
        boxSize = file.size - offset;
      }

      if (type === 'moov') {
        if (codecInfo.codec === 'unknown') {
          const moovEnd = Math.min(file.size, offset + Math.min(boxSize || 65536, 131072));
          const moovBytes = new Uint8Array(await file.slice(offset, moovEnd).arrayBuffer());
          codecInfo = detectCodecFromHeaderBytes(moovBytes);
        }
        return {
          status: 'faststart',
          isMp4: true,
          isMkv: false,
          isFastStart: true,
          moovPosition: 'start',
          ...codecInfo,
          totalBytes: file.size,
        };
      }

      if (type === 'mdat') {
        // Also inspect tail of file (last 128KB) if moov is at the end to read the codec!
        if (codecInfo.codec === 'unknown' && file.size > 1024) {
          const tailStart = Math.max(0, file.size - 131072);
          const tailBytes = new Uint8Array(await file.slice(tailStart, file.size).arrayBuffer());
          codecInfo = detectCodecFromHeaderBytes(tailBytes);
        }
        return {
          status: 'slow_moov_end',
          isMp4: true,
          isMkv: false,
          isFastStart: false,
          moovPosition: 'end',
          warning: 'This MP4 will load slow - re-export with FastStart / Web Optimized',
          ...codecInfo,
          totalBytes: file.size,
        };
      }

      if (!Number.isFinite(boxSize) || boxSize < 8) break;
      offset += boxSize;
    }

    return {
      status: sawFtyp ? 'unknown' : 'not_mp4',
      isMp4: sawFtyp,
      isMkv: false,
      isFastStart: true,
      moovPosition: 'unknown',
      ...codecInfo,
      totalBytes: file.size,
    };
  } catch {
    return {
      status: 'unknown',
      isMp4: false,
      isMkv: isMkvFile(file),
      isFastStart: true,
      moovPosition: 'unknown',
      mkvWarning: isMkvFile(file) ? MKV_UPLOAD_WARNING : undefined,
      codec: 'unknown',
      codecLabel: CODEC_CHECK_GUIDE,
      totalBytes: file.size,
    };
  }
}

/**
 * Checks remote MP4 URL for FastStart (moov before mdat) & codec using a tiny 64KB Range request.
 * Never fetches MKV URLs via fetch/blob — immediately reports MKV warning for .mkv links.
 */
export async function checkRemoteMp4FastStart(rawUrl: string): Promise<Mp4FastStartResult> {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed || !/^https?:\/\//i.test(trimmed)) {
    return { status: 'unknown', isMp4: false, isFastStart: true, moovPosition: 'unknown' };
  }
  if (isMkvUrl(trimmed)) {
    return {
      status: 'mkv',
      isMp4: false,
      isMkv: true,
      isFastStart: true,
      moovPosition: 'unknown',
      mkvWarning: MKV_UPLOAD_WARNING,
      codec: 'unknown',
      codecLabel: CODEC_CHECK_GUIDE,
    };
  }
  if (isYouTubeUrl(trimmed) || extractGoogleDriveFileId(trimmed)) {
    return { status: 'not_mp4', isMp4: false, isFastStart: true, moovPosition: 'unknown' };
  }

  // Try direct 64KB Range check on HTTPS MP4 links first (no Worker needed if CORS allows)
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
        if (parsed.isMkv) {
          return {
            status: 'mkv',
            isMp4: false,
            isMkv: true,
            isFastStart: true,
            moovPosition: 'unknown',
            mkvWarning: MKV_UPLOAD_WARNING,
            codec: parsed.codec,
            codecLabel: parsed.codecLabel,
            totalBytes,
          };
        }
        if (parsed.isMp4 && parsed.moovPosition === 'end') {
          return {
            status: 'slow_moov_end',
            isMp4: true,
            isMkv: false,
            isFastStart: false,
            moovPosition: 'end',
            warning: 'This MP4 will load slow - re-export with FastStart / Web Optimized',
            codec: parsed.codec,
            codecLabel: parsed.codecLabel,
            totalBytes,
          };
        }
        if (parsed.isMp4 && parsed.moovPosition === 'start') {
          return {
            status: 'faststart',
            isMp4: true,
            isMkv: false,
            isFastStart: true,
            moovPosition: 'start',
            codec: parsed.codec,
            codecLabel: parsed.codecLabel,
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
      `/proxy?url=${encodeURIComponent(trimmed)}&faststart=1`,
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
        isMkv: false,
        isFastStart: false,
        moovPosition: 'end',
        warning:
          data.warning || 'This MP4 will load slow - re-export with FastStart / Web Optimized',
        codec: 'unknown',
        codecLabel: CODEC_CHECK_GUIDE,
        totalBytes: typeof data.totalBytes === 'number' ? data.totalBytes : null,
      };
    }

    if (data.isMp4 && data.moovPosition === 'start') {
      return {
        status: 'faststart',
        isMp4: true,
        isMkv: false,
        isFastStart: true,
        moovPosition: 'start',
        codec: 'unknown',
        codecLabel: CODEC_CHECK_GUIDE,
        totalBytes: typeof data.totalBytes === 'number' ? data.totalBytes : null,
      };
    }

    return {
      status: data.isMp4 ? 'unknown' : 'not_mp4',
      isMp4: Boolean(data.isMp4),
      isMkv: false,
      isFastStart: true,
      moovPosition: 'unknown',
      totalBytes: typeof data.totalBytes === 'number' ? data.totalBytes : null,
    };
  } catch {
    return { status: 'unknown', isMp4: false, isFastStart: true, moovPosition: 'unknown' };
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

