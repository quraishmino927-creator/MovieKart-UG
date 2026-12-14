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
 * Checks remote MP4 URL for FastStart (moov before mdat) using a tiny 64KB Range request
 * via /.netlify/functions/video-proxy?url=...&faststart=1.
 */
export async function checkRemoteMp4FastStart(rawUrl: string): Promise<Mp4FastStartResult> {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed || !/^https?:\/\//i.test(trimmed)) {
    return { status: 'unknown', isMp4: false, isFastStart: true, moovPosition: 'unknown' };
  }
  if (isYouTubeUrl(trimmed) || extractGoogleDriveFileId(trimmed)) {
    return { status: 'not_mp4', isMp4: false, isFastStart: true, moovPosition: 'unknown' };
  }

  try {
    const res = await fetch(
      `/.netlify/functions/video-proxy?url=${encodeURIComponent(trimmed)}&faststart=1`,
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
