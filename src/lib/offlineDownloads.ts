/**
 * In-Website Offline Download Engine (Netlify Google Drive Proxy + IndexedDB + Web Storage API).
 *
 * - Google Drive movies are ALWAYS fetched via /.netlify/functions/drive-download?fileId=XXX
 *   (never directly from drive.google.com, bypassing CORS + >100MB virus-scan pages).
 * - Rejects Drive quota errors and HTML responses cleanly — never stores fake video bytes.
 * - Saves the real video Blob directly inside IndexedDB (key = movieId) for 100% in-website
 *   offline playback via URL.createObjectURL(blob) in <video> — no Chrome download, no Files app, no Drive app.
 * - Tracks actual phone storage via navigator.storage.estimate() + exact IndexedDB byte totals,
 *   and flags low phone storage (< 1 GB free).
 */

const DB_NAME = 'moviekart_offline_media_v1';
const DB_VERSION = 1;
const BLOBS_STORE = 'video_blobs';
const META_STORE = 'video_meta';

export const LOW_STORAGE_THRESHOLD_BYTES = 1024 * 1024 * 1024; // 1 GB

interface ExtendedStorageEstimate extends StorageEstimate {
  usageDetails?: {
    indexedDB?: number;
    caches?: number;
    fileSystem?: number;
    serviceWorkerRegistrations?: number;
  };
}

export interface OfflineVideoMeta {
  id: string;
  sizeBytes: number;
  mimeType: string;
  fileName: string;
  savedAt: number;
  durationSeconds?: number;
}

export interface OfflineVideoRecord extends OfflineVideoMeta {
  blob: Blob;
}

export interface RealDeviceStorageInfo {
  /** Exact bytes used by MovieKart downloaded movies stored in IndexedDB */
  moviesBytes: number;
  /** Exact MB used by downloaded movies */
  moviesUsedMb: number;
  /** Number of real offline video files currently stored on this phone */
  moviesCount: number;
  /** Exact bytes used by Web Storage API (localStorage) */
  webStorageBytes: number;
  /** Cache Storage bytes reported by StorageManager usageDetails (if exposed) */
  cacheStorageBytes: number;
  /** Total bytes reported by navigator.storage.estimate().usage */
  appUsageBytes: number;
  /** Real storage quota reported by the phone's browser/OS in bytes */
  deviceQuotaBytes: number;
  /** Remaining free space available to the app on the phone */
  availableBytes: number;
  /** Percentage of phone quota currently used (0-100) */
  percentUsed: number;
  /** True when the phone reports less than 1 GB of free space */
  isLowStorage: boolean;
  /** Whether the browser granted persistent storage protection */
  isPersisted: boolean;
  /** Whether navigator.storage.estimate() is supported on this device */
  estimateSupported: boolean;
  /** Timestamp of the last real storage measurement */
  measuredAt: number;
}

export interface DownloadProgressInfo {
  downloadedBytes: number;
  totalBytes: number | null;
  progress: number;
  speedMbps: number;
}

export interface RealDownloadResult {
  blob: Blob;
  sizeBytes: number;
  mimeType: string;
  fileName: string;
  durationSeconds?: number;
}

export function formatBytes(bytes?: number | null): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unitIdx = 0;
  while (value >= 1024 && unitIdx < units.length - 1) {
    value /= 1024;
    unitIdx++;
  }
  if (unitIdx === 0) return `${Math.round(value)} B`;
  if (unitIdx === 1) return `${Math.round(value)} KB`;
  return `${value >= 100 ? value.toFixed(0) : value >= 10 ? value.toFixed(1) : value.toFixed(2)} ${units[unitIdx]}`;
}

export function formatMegabytes(bytes?: number | null): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  const mb = bytes / (1024 * 1024);
  if (mb < 1) return `${Math.max(0.1, mb).toFixed(1)} MB`;
  if (mb < 100) return `${mb.toFixed(1)} MB`;
  return `${Math.round(mb)} MB`;
}

/** Exact GB display (e.g., 248 MB -> "0.24 GB", never rounded up to "2 GB") */
export function formatGigabytes(bytes?: number | null): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return '0.00 GB';
  const gb = bytes / (1024 * 1024 * 1024);
  return `${gb.toFixed(2)} GB`;
}

export function buildSafeVideoFileName(title: string, mimeType = 'video/mp4'): string {
  const cleanBase =
    (title || 'MovieKart_Video')
      .replace(/[^a-zA-Z0-9\s_-]/g, '')
      .trim()
      .replace(/\s+/g, '_')
      .slice(0, 64) || 'MovieKart_Video';

  let ext = 'mp4';
  const lowerMime = mimeType.toLowerCase();
  if (lowerMime.includes('webm')) ext = 'webm';
  else if (lowerMime.includes('quicktime') || lowerMime.includes('mov')) ext = 'mov';
  else if (lowerMime.includes('x-matroska') || lowerMime.includes('mkv')) ext = 'mkv';

  return `MovieKart_${cleanBase}.${ext}`;
}

/**
 * Extracts a Google Drive File ID from any Google Drive URL format:
 * - https://drive.google.com/file/d/FILE_ID/view
 * - https://drive.google.com/file/d/FILE_ID/preview
 * - https://drive.google.com/uc?export=download&id=FILE_ID
 * - https://drive.google.com/open?id=FILE_ID
 * - https://drive.usercontent.google.com/download?id=FILE_ID...
 */
export function extractGoogleDriveFileId(rawUrl: string): string | null {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return null;
  const lower = trimmed.toLowerCase();
  if (
    !lower.includes('drive.google.com') &&
    !lower.includes('drive.usercontent.google.com') &&
    !lower.includes('docs.google.com/file')
  ) {
    return null;
  }

  const pathMatch = trimmed.match(/\/(?:file|folders)\/(?:u\/\d+\/)?d\/([A-Za-z0-9_-]{10,120})/i);
  if (pathMatch?.[1] && !lower.includes('/folders/')) return pathMatch[1];

  const shortPathMatch = trimmed.match(/\/d\/([A-Za-z0-9_-]{10,120})/i);
  if (shortPathMatch?.[1]) return shortPathMatch[1];

  const queryMatch = trimmed.match(/[?&]id=([A-Za-z0-9_-]{10,120})/i);
  if (queryMatch?.[1]) return queryMatch[1];

  return null;
}

/**
 * Converts any Google Drive sharing/view/preview/open/uc/thumbnail URL into a direct displayable image URL:
 * https://drive.google.com/thumbnail?id=FILE_ID&sz=w1000
 * Non-Drive URLs are returned unchanged.
 */
export function toGoogleDriveThumbnailUrl(rawUrl?: string | null): string {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return '';

  const lower = trimmed.toLowerCase();
  if (lower.includes('lh3.googleusercontent.com/d/')) {
    const lhMatch = trimmed.match(/lh3\.googleusercontent\.com\/d\/([A-Za-z0-9_-]{10,120})/i);
    if (lhMatch?.[1]) {
      return `https://drive.google.com/thumbnail?id=${encodeURIComponent(lhMatch[1])}&sz=w1000`;
    }
  }

  const fileId = extractGoogleDriveFileId(trimmed);
  if (fileId) {
    return `https://drive.google.com/thumbnail?id=${encodeURIComponent(fileId)}&sz=w1000`;
  }

  return trimmed;
}

export function buildNetlifyDriveDownloadUrl(fileId: string, filename?: string): string {
  let url = `/api/download?fileId=${encodeURIComponent(fileId)}`;
  if (filename) url += `&filename=${encodeURIComponent(filename)}`;
  return url;
}

/**
 * Builds our first-party streaming proxy URL for a Google Drive File ID.
 * User -> Our Plyr HTML5 Player -> /api/stream (Worker/Server adds GOOGLE_DRIVE_API_KEY) -> Drive bytes.
 */
export function buildDriveStreamProxyUrl(fileId: string, quality?: string): string {
  const cleanId = (fileId || '').trim();
  if (!cleanId) return '';
  let url = `/api/stream?fileId=${encodeURIComponent(cleanId)}`;
  if (quality && quality.trim()) {
    url += `&quality=${encodeURIComponent(quality.trim())}`;
  }
  return url;
}

/**
 * Normalizes HTTPS video links (Firebase, CDN MP4, Google Drive) for DIRECT <video src> playback
 * with zero Worker proxy. Converts Drive /view, /preview, /open links into direct HTTPS download URLs.
 */
export function toDirectPlayableVideoUrl(rawUrl: string): string {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return '';
  const driveFileId = extractGoogleDriveFileId(trimmed);
  if (driveFileId) {
    return buildDriveStreamProxyUrl(driveFileId);
  }
  return trimmed;
}

/**
 * Extracts FILE_ID from any Google Drive link format and builds the iframe preview embed URL:
 * https://drive.google.com/file/d/FILE_ID/preview
 * Plays both MKV and MP4 files natively using Google Drive's own web player.
 */
export function toGoogleDrivePreviewEmbedUrl(rawUrl: string): string {
  const fileId = extractGoogleDriveFileId(rawUrl);
  if (!fileId) return '';
  return `https://drive.google.com/file/d/${encodeURIComponent(fileId)}/preview`;
}

/**
 * Resolves embeddable URLs for Google Drive, Streamtape, MixDrop, and similar hosts.
 */
export function toIframePlayerUrl(rawUrl: string): string {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return '';

  const drivePreview = toGoogleDrivePreviewEmbedUrl(trimmed);
  if (drivePreview) return drivePreview;

  const lower = trimmed.toLowerCase();
  if (lower.includes('streamtape') && trimmed.includes('/v/')) {
    return trimmed.replace('/v/', '/e/');
  }
  if (lower.includes('mixdrop') && trimmed.includes('/f/')) {
    return trimmed.replace('/f/', '/e/');
  }

  return trimmed;
}

export function isSafeExternalHttpUrl(rawUrl: string): boolean {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function isHttpMixedContentUrl(rawUrl: string): boolean {
  return /^http:\/\//i.test((rawUrl || '').trim());
}

export function buildVideoProxyUrl(
  rawUrl: string,
  options: { probe?: boolean; faststart?: boolean } = {}
): string {
  let url = `/proxy?url=${encodeURIComponent(rawUrl.trim())}`;
  if (options.probe) url += '&probe=1';
  if (options.faststart) url += '&faststart=1';
  return url;
}

export function buildHttpsVideoProxyUrl(
  rawUrl: string,
  options: { probe?: boolean; faststart?: boolean } = {}
): string {
  return buildVideoProxyUrl(rawUrl, options);
}

export function buildDriveDirectUcUrl(fileId: string): string {
  return `https://drive.google.com/uc?export=download&id=${encodeURIComponent(fileId.trim())}`;
}

export function buildDriveTranscodeProxyUrl(
  fileId: string,
  quality: '480p' | '720p' | '1080p' = '720p'
): string {
  return `/proxy?driveTranscode=1&fileId=${encodeURIComponent(fileId.trim())}&quality=${encodeURIComponent(quality)}`;
}

export type VideoHostKind =
  | 'drive'
  | 'r2'
  | 'streamtape'
  | 'filemoon'
  | 'mixdrop'
  | 'doodstream'
  | 'voe'
  | 'youtube'
  | 'other';

export interface VideoHostInfo {
  kind: VideoHostKind;
  label: 'Drive' | 'R2' | 'Streamtape' | 'Filemoon' | 'MixDrop' | 'Doodstream' | 'VOE' | 'YouTube' | 'Other';
  isEmbedHost: boolean;
  isDirectStream: boolean;
}

export function detectVideoHost(rawUrl: string): VideoHostInfo {
  const trimmed = (rawUrl || '').trim();
  const lower = trimmed.toLowerCase();
  if (!trimmed) {
    return { kind: 'other', label: 'Other', isEmbedHost: false, isDirectStream: false };
  }

  let host = '';
  let pathname = lower;
  try {
    const parsed = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
    host = parsed.hostname.toLowerCase();
    pathname = parsed.pathname.toLowerCase();
  } catch {
    host = lower;
  }

  if (
    host.includes('youtube.com') ||
    host.includes('youtu.be') ||
    host.includes('youtube-nocookie.com')
  ) {
    return { kind: 'youtube', label: 'YouTube', isEmbedHost: false, isDirectStream: false };
  }

  if (
    host.includes('drive.google.com') ||
    host.includes('drive.usercontent.google.com')
  ) {
    return { kind: 'drive', label: 'Drive', isEmbedHost: false, isDirectStream: false };
  }

  if (
    host.includes('streamtape') ||
    host.includes('strtape') ||
    host.includes('tapewithadblock') ||
    lower.includes('streamtape.com')
  ) {
    return { kind: 'streamtape', label: 'Streamtape', isEmbedHost: true, isDirectStream: false };
  }

  if (
    host.includes('filemoon') ||
    host.includes('moonplayer') ||
    lower.includes('filemoon')
  ) {
    return { kind: 'filemoon', label: 'Filemoon', isEmbedHost: true, isDirectStream: false };
  }

  if (
    host.includes('mixdrop') ||
    host.includes('mixdroop') ||
    host.includes('mdy48tn97') ||
    lower.includes('mixdrop')
  ) {
    return { kind: 'mixdrop', label: 'MixDrop', isEmbedHost: true, isDirectStream: false };
  }

  if (
    host.includes('doodstream') ||
    host.includes('dood.') ||
    host.includes('ds2play') ||
    host.includes('d0o0d') ||
    host.includes('do7go') ||
    lower.includes('doodstream')
  ) {
    return { kind: 'doodstream', label: 'Doodstream', isEmbedHost: true, isDirectStream: false };
  }

  if (
    host === 'voe.sx' ||
    host.endsWith('.voe.sx') ||
    /^voe\./i.test(host) ||
    lower.includes('voe.sx') ||
    lower.includes('/voe/')
  ) {
    return { kind: 'voe', label: 'VOE', isEmbedHost: true, isDirectStream: false };
  }

  if (
    host.endsWith('.r2.dev') ||
    host.includes('.r2.cloudflarestorage.com') ||
    lower.includes('r2.dev')
  ) {
    return { kind: 'r2', label: 'R2', isEmbedHost: false, isDirectStream: true };
  }

  const looksDirectMedia =
    pathname.includes('.mp4') ||
    pathname.includes('.m3u8') ||
    lower.includes('.mp4') ||
    lower.includes('.m3u8');

  return {
    kind: 'other',
    label: 'Other',
    isEmbedHost: false,
    isDirectStream: looksDirectMedia,
  };
}

export function measureWebLocalStorageBytes(): number {
  if (typeof window === 'undefined' || !window.localStorage) return 0;
  try {
    let totalBytes = 0;
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i);
      if (!key) continue;
      const val = window.localStorage.getItem(key) || '';
      totalBytes += (key.length + val.length) * 2;
    }
    return totalBytes;
  } catch {
    return 0;
  }
}

function openOfflineDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !('indexedDB' in window)) {
      reject(new Error('Offline storage (IndexedDB) is not available on this device.'));
      return;
    }

    const request = window.indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(BLOBS_STORE)) {
        db.createObjectStore(BLOBS_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(META_STORE)) {
        db.createObjectStore(META_STORE, { keyPath: 'id' });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Failed to open offline storage.'));
  });
}

/**
 * Saves the real video Blob in IndexedDB keyed by movieId.
 */
export async function saveOfflineVideoBlob(record: OfflineVideoRecord): Promise<void> {
  const db = await openOfflineDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([BLOBS_STORE, META_STORE], 'readwrite');
    tx.objectStore(BLOBS_STORE).put({ id: record.id, blob: record.blob });
      const meta: OfflineVideoMeta = {
      id: record.id,
      sizeBytes: record.sizeBytes,
      mimeType: record.mimeType,
      fileName: record.fileName,
      savedAt: record.savedAt,
      durationSeconds: record.durationSeconds,
    };
    tx.objectStore(META_STORE).put(meta);

    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error || new Error('Failed to save movie in phone IndexedDB storage.'));
    };
    tx.onabort = () => {
      db.close();
      reject(tx.error || new Error('Phone storage is full — delete a movie and try again.'));
    };
  });
}

/**
 * Loads the real video Blob from IndexedDB for in-website offline playback via URL.createObjectURL(blob).
 */
export async function getOfflineVideoRecord(id: string): Promise<OfflineVideoRecord | null> {
  try {
    const db = await openOfflineDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction([BLOBS_STORE, META_STORE], 'readonly');
      const blobReq = tx.objectStore(BLOBS_STORE).get(id);
      const metaReq = tx.objectStore(META_STORE).get(id);

      let blobResult: { id: string; blob: Blob } | undefined;
      let metaResult: OfflineVideoMeta | undefined;

      blobReq.onsuccess = () => {
        blobResult = blobReq.result;
      };
      metaReq.onsuccess = () => {
        metaResult = metaReq.result;
      };

      tx.oncomplete = () => {
        db.close();
        if (!blobResult?.blob || blobResult.blob.size === 0) {
          resolve(null);
          return;
        }
        const mimeType = metaResult?.mimeType || blobResult.blob.type || 'video/mp4';
        const playableBlob =
          blobResult.blob.type && blobResult.blob.type.startsWith('video/')
            ? blobResult.blob
            : new Blob([blobResult.blob], { type: mimeType });
        resolve({
          id,
          blob: playableBlob,
          sizeBytes: metaResult?.sizeBytes || playableBlob.size,
          mimeType,
          fileName: metaResult?.fileName || buildSafeVideoFileName(id, mimeType),
          savedAt: metaResult?.savedAt || Date.now(),
          durationSeconds: metaResult?.durationSeconds,
        });
      };

      tx.onerror = () => {
        db.close();
        reject(tx.error);
      };
    });
  } catch {
    return null;
  }
}

export async function getAllOfflineVideoMeta(): Promise<Record<string, OfflineVideoMeta>> {
  try {
    const db = await openOfflineDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction([META_STORE, BLOBS_STORE], 'readonly');
      const metaReq = tx.objectStore(META_STORE).getAll();
      const keysReq = tx.objectStore(BLOBS_STORE).getAllKeys();

      let metaList: OfflineVideoMeta[] = [];
      let blobKeys = new Set<string>();

      metaReq.onsuccess = () => {
        metaList = (metaReq.result || []) as OfflineVideoMeta[];
      };
      keysReq.onsuccess = () => {
        blobKeys = new Set((keysReq.result || []).map((k) => String(k)));
      };

      tx.oncomplete = () => {
        db.close();
        const map: Record<string, OfflineVideoMeta> = {};
        for (const item of metaList) {
          if (item?.id && blobKeys.has(item.id)) {
            map[item.id] = item;
          }
        }
        resolve(map);
      };

      tx.onerror = () => {
        db.close();
        reject(tx.error);
      };
    });
  } catch {
    return {};
  }
}

export async function deleteOfflineVideoBlob(id: string): Promise<void> {
  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([BLOBS_STORE, META_STORE], 'readwrite');
      tx.objectStore(BLOBS_STORE).delete(id);
      tx.objectStore(META_STORE).delete(id);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error);
      };
    });
  } catch {
    // ignore
  }
}

export async function clearAllOfflineVideoBlobs(): Promise<void> {
  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([BLOBS_STORE, META_STORE], 'readwrite');
      tx.objectStore(BLOBS_STORE).clear();
      tx.objectStore(META_STORE).clear();
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error);
      };
    });
  } catch {
    // ignore
  }
}

export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.storage?.persist) {
      return await navigator.storage.persist();
    }
  } catch {
    // ignore
  }
  return false;
}

export async function getRealDeviceStorageInfo(): Promise<RealDeviceStorageInfo> {
  const metaMap = await getAllOfflineVideoMeta();
  const entries = Object.values(metaMap);
  const moviesBytes = entries.reduce((sum, item) => sum + Math.max(0, item.sizeBytes || 0), 0);
  const moviesUsedMb = +(moviesBytes / (1024 * 1024)).toFixed(1);
  const moviesCount = entries.length;
  const webStorageBytes = measureWebLocalStorageBytes();

  let appUsageBytes = moviesBytes + webStorageBytes;
  let cacheStorageBytes = 0;
  let deviceQuotaBytes = 0;
  let estimateSupported = false;
  let isPersisted = false;

  if (typeof navigator !== 'undefined' && navigator.storage) {
    try {
      if (typeof navigator.storage.persisted === 'function') {
        isPersisted = await navigator.storage.persisted();
      }
    } catch {
      // ignore
    }

    try {
      if (typeof navigator.storage.estimate === 'function') {
        const estimate = (await navigator.storage.estimate()) as ExtendedStorageEstimate;
        estimateSupported = true;
        if (typeof estimate.usage === 'number' && Number.isFinite(estimate.usage)) {
          appUsageBytes = Math.max(estimate.usage, moviesBytes + webStorageBytes);
        }
        if (typeof estimate.quota === 'number' && Number.isFinite(estimate.quota) && estimate.quota > 0) {
          deviceQuotaBytes = estimate.quota;
        }
        if (estimate.usageDetails) {
          cacheStorageBytes = Math.max(0, estimate.usageDetails.caches || 0);
        }
      }
    } catch {
      // ignore
    }
  }

  const availableBytes = deviceQuotaBytes > 0 ? Math.max(0, deviceQuotaBytes - appUsageBytes) : 0;
  const percentUsed =
    deviceQuotaBytes > 0
      ? Math.min(100, Number(((appUsageBytes / deviceQuotaBytes) * 100).toFixed(2)))
      : 0;
  const isLowStorage = deviceQuotaBytes > 0 && availableBytes < LOW_STORAGE_THRESHOLD_BYTES;

  return {
    moviesBytes,
    moviesUsedMb,
    moviesCount,
    webStorageBytes,
    cacheStorageBytes,
    appUsageBytes,
    deviceQuotaBytes,
    availableBytes,
    percentUsed,
    isLowStorage,
    isPersisted,
    estimateSupported,
    measuredAt: Date.now(),
  };
}

async function parseErrorResponse(res: Response): Promise<string> {
  try {
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (ct.includes('application/json')) {
      const data = await res.json();
      if (data && typeof data.error === 'string' && data.error.trim()) {
        return data.error.trim();
      }
    }
  } catch {
    // ignore
  }
  return `Download failed (HTTP ${res.status})`;
}

function formatPrivateDriveError(title: string, rawError: string, status?: number): string {
  const safeTitle = (title || 'this').trim();
  const lower = (rawError || '').toLowerCase();
  if (
    status === 403 ||
    status === 404 ||
    lower.includes('private') ||
    lower.includes('permission denied') ||
    lower.includes('file not found') ||
    lower.includes('not found') ||
    lower.includes('you need access') ||
    lower.includes('insufficient')
  ) {
    return `This Drive file is Private - Change ${safeTitle} file in Drive to Anyone with link > Viewer, then Retry`;
  }
  return rawError || 'Download failed - Tap to retry';
}

const ACCEPTED_VIDEO_MIME_PREFIXES = ['video/'];
const ACCEPTED_BINARY_MIME_TYPES = new Set([
  'video/mp4',
  'video/webm',
  'video/x-matroska',
  'video/quicktime',
  'video/x-msvideo',
  'application/octet-stream',
  'binary/octet-stream',
  'application/x-matroska',
]);

function isHtmlOrJsonHeader(contentType: string): boolean {
  const ct = (contentType || '').split(';')[0].trim().toLowerCase();
  return ct.includes('text/html') || ct.includes('application/json') || ct.includes('text/plain');
}

function isAcceptedVideoContentType(contentType: string): boolean {
  const ct = (contentType || '').split(';')[0].trim().toLowerCase();
  if (!ct) return true;
  if (isHtmlOrJsonHeader(ct)) return false;
  if (ACCEPTED_VIDEO_MIME_PREFIXES.some((p) => ct.startsWith(p))) return true;
  return ACCEPTED_BINARY_MIME_TYPES.has(ct);
}

function detectMimeFromMagicBytes(head: Uint8Array, headerContentType: string): {
  kind: 'html' | 'json' | 'mp4' | 'mkv' | 'webm' | 'mov' | 'avi' | 'binary';
  mimeType: string;
} {
  const ct = (headerContentType || '').split(';')[0].trim().toLowerCase();
  const textSample = new TextDecoder('utf-8', { fatal: false })
    .decode(head.subarray(0, 64))
    .replace(/^\uFEFF/, '')
    .trimStart()
    .toLowerCase();

  if (
    textSample.startsWith('<!doctype') ||
    textSample.startsWith('<html') ||
    textSample.startsWith('<head') ||
    textSample.startsWith('<body') ||
    textSample.startsWith('<script') ||
    textSample.startsWith('<!--')
  ) {
    return { kind: 'html', mimeType: 'text/html' };
  }
  if (
    textSample.startsWith('{"error"') ||
    textSample.startsWith('{\n  "error"') ||
    textSample.startsWith('{"status"') ||
    textSample.startsWith('{"ok":false')
  ) {
    return { kind: 'json', mimeType: 'application/json' };
  }

  // ISO BMFF (MP4 / QuickTime MOV)
  if (
    head.length >= 8 &&
    head[4] === 0x66 &&
    head[5] === 0x74 &&
    head[6] === 0x79 &&
    head[7] === 0x70
  ) {
    if (head.length >= 12) {
      const brand = new TextDecoder('ascii', { fatal: false }).decode(head.subarray(8, 12)).toLowerCase();
      if (brand === 'qt  ') return { kind: 'mov', mimeType: 'video/quicktime' };
    }
    return { kind: 'mp4', mimeType: 'video/mp4' };
  }

  // Legacy QuickTime MOV atoms
  if (head.length >= 8) {
    const atom = new TextDecoder('ascii', { fatal: false }).decode(head.subarray(4, 8)).toLowerCase();
    if (atom === 'moov' || atom === 'wide' || atom === 'mdat' || atom === 'free') {
      return { kind: 'mov', mimeType: 'video/quicktime' };
    }
  }

  // Matroska / WebM (EBML)
  if (
    head.length >= 4 &&
    head[0] === 0x1a &&
    head[1] === 0x45 &&
    head[2] === 0xdf &&
    head[3] === 0xa3
  ) {
    const ebmlText = new TextDecoder('ascii', { fatal: false }).decode(head.subarray(0, 64)).toLowerCase();
    if (ebmlText.includes('webm')) return { kind: 'webm', mimeType: 'video/webm' };
    return { kind: 'mkv', mimeType: 'video/x-matroska' };
  }

  // AVI ('RIFF' ... 'AVI ')
  if (
    head.length >= 12 &&
    head[0] === 0x52 && head[1] === 0x49 && head[2] === 0x46 && head[3] === 0x46 &&
    head[8] === 0x41 && head[9] === 0x56 && head[10] === 0x49 && head[11] === 0x20
  ) {
    return { kind: 'avi', mimeType: 'video/x-msvideo' };
  }

  // Accept any other binary payload as its reported video mimeType or video/mp4 fallback
  return {
    kind: 'binary',
    mimeType: ct.startsWith('video/') ? ct : 'application/octet-stream',
  };
}

async function fetchVideoStreamForOffline(
  rawVideoUrl: string,
  fileName: string,
  title: string,
  signal: AbortSignal
): Promise<Response> {
  let trimmed = (rawVideoUrl || '').trim();
  if (!trimmed) {
    throw new Error('This movie does not have a video URL.');
  }
  if (!/^https?:\/\//i.test(trimmed)) {
    trimmed = `https://${trimmed}`;
  }

  const lower = trimmed.toLowerCase();
  if (
    lower.includes('youtube.com/') ||
    lower.includes('youtu.be/') ||
    lower.includes('youtube-nocookie.com/')
  ) {
    throw new Error('YouTube videos cannot be saved offline. Use a Google Drive or MP4 link.');
  }

  // 1. Google Drive URL -> ALWAYS fetch via backend proxy (/api/download, fallback /api/drive-download)
  const driveFileId = extractGoogleDriveFileId(trimmed);
  if (driveFileId) {
    const candidateUrls = [
      buildNetlifyDriveDownloadUrl(driveFileId, fileName),
      `/api/drive-download?fileId=${encodeURIComponent(driveFileId)}&confirm=t`,
    ];

    let lastError = 'Download failed - Tap to retry';
    for (let i = 0; i < candidateUrls.length; i++) {
      const targetUrl = candidateUrls[i];
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const res = await fetch(targetUrl, {
            method: 'GET',
            signal,
            cache: 'no-store',
          });

          if (!res.ok) {
            const rawErr = await parseErrorResponse(res);
            console.error(`[MovieKart Download] Backend ${targetUrl} failed (HTTP ${res.status}, attempt ${attempt + 1}):`, rawErr);
            const formatted = formatPrivateDriveError(title, rawErr, res.status);
            // Do not retry private/404 errors on the same endpoint
            if (res.status === 403 || res.status === 404) {
              throw new Error(formatted);
            }
            lastError = formatted;
            if (attempt === 0 && (res.status === 429 || res.status >= 500)) {
              await new Promise((r) => setTimeout(r, 450));
              continue;
            }
            break;
          }

          const ct = (res.headers.get('content-type') || '').toLowerCase();
          if (ct.includes('application/json')) {
            const data = await res.json().catch(() => null);
            const msg = data?.error || 'Download failed';
            console.error(`[MovieKart Download] Backend ${targetUrl} returned JSON error:`, msg);
            lastError = formatPrivateDriveError(title, msg);
            if (attempt === 0 && !lastError.toLowerCase().includes('private')) {
              await new Promise((r) => setTimeout(r, 450));
              continue;
            }
            throw new Error(lastError);
          }

          // If host accidentally returned SPA index.html (text/html), try the fallback endpoint
          if (ct.includes('text/html') || !isAcceptedVideoContentType(ct)) {
            console.warn(`[MovieKart Download] ${targetUrl} returned ${ct || 'unknown'}; trying fallback proxy...`);
            lastError = 'Download failed: Google Drive returned a webpage instead of a video file.';
            await res.body?.cancel().catch(() => {});
            break;
          }

          return res;
        } catch (err) {
          if (signal.aborted) throw err;
          const msg = err instanceof Error ? err.message : 'Download failed';
          if (msg.toLowerCase().includes('private')) {
            throw err;
          }
          lastError = msg;
          if (attempt === 0) {
            await new Promise((r) => setTimeout(r, 450));
            continue;
          }
        }
      }
    }

    throw new Error(lastError);
  }

  // 2. Non-Drive HTTP/HTTPS direct MP4 / Telegram / Firebase URL -> proxy HTTP links over HTTPS automatically
  if (isHttpMixedContentUrl(trimmed)) {
    const proxyRes = await fetch(buildHttpsVideoProxyUrl(trimmed), {
      method: 'GET',
      signal,
      cache: 'no-store',
    });
    if (!proxyRes.ok) {
      throw new Error(await parseErrorResponse(proxyRes));
    }
    const ct = (proxyRes.headers.get('content-type') || '').toLowerCase();
    if (ct.includes('text/html') || ct.includes('application/json')) {
      throw new Error('Video link did not return a playable video file.');
    }
    return proxyRes;
  }

  const tryDirect = async () => {
    const res = await fetch(trimmed, { method: 'GET', signal, cache: 'no-store' });
    if (!res.ok) {
      throw new Error(await parseErrorResponse(res));
    }
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (ct.includes('text/html') || ct.includes('application/json')) {
      throw new Error('Video link did not return a playable video file.');
    }
    return res;
  };

  try {
    return await tryDirect();
  } catch (directErr) {
    if (signal.aborted) throw directErr;
    const proxyUrl = `/api/download/proxy?url=${encodeURIComponent(trimmed)}&filename=${encodeURIComponent(fileName)}`;
    const res = await fetch(proxyUrl, { method: 'GET', signal, cache: 'no-store' });
    if (!res.ok) {
      throw new Error(await parseErrorResponse(res));
    }
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (ct.includes('text/html') || ct.includes('application/json')) {
      throw new Error('Video link did not return a playable video file.');
    }
    return res;
  }
}

/**
 * Verifies an offline downloaded video before saving to IndexedDB:
 * 1. Accepts MP4, WebM, MKV, MOV, AVI, and binary application/octet-stream videos.
 * 2. Rejects ONLY empty files, HTML (<html> / <!DOCTYPE), or JSON ({"error":) pages.
 * 3. Reads real video duration & dimensions via detached <video> when natively decodable.
 */
export async function verifyPlayableMp4Blob(
  blob: Blob,
  hintDurationSeconds?: number
): Promise<{ durationSeconds: number; width: number; height: number; mimeType: string }> {
  if (!blob || blob.size < 1024) {
    throw new Error('Download failed - file is empty or too small.');
  }

  const headBuf = new Uint8Array(await blob.slice(0, 64).arrayBuffer());
  const detected = detectMimeFromMagicBytes(headBuf, blob.type);
  if (detected.kind === 'html' || detected.kind === 'json') {
    throw new Error('Download failed - received a webpage/error instead of a video file.');
  }

  const effectiveMime = detected.mimeType.startsWith('video/')
    ? detected.mimeType
    : blob.type.startsWith('video/')
      ? blob.type
      : 'video/mp4';

  const canStrictDecodeCheck =
    detected.kind === 'mp4' || detected.kind === 'webm' || detected.kind === 'mov';

  if (typeof document === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return {
      durationSeconds: hintDurationSeconds && hintDurationSeconds > 0 ? hintDurationSeconds : 0,
      width: 0,
      height: 0,
      mimeType: effectiveMime,
    };
  }

  const testBlob = blob.type === effectiveMime ? blob : new Blob([blob], { type: effectiveMime });
  const testUrl = URL.createObjectURL(testBlob);
  try {
    return await new Promise<{ durationSeconds: number; width: number; height: number; mimeType: string }>(
      (resolve, reject) => {
        const video = document.createElement('video');
        video.preload = 'metadata';
        video.muted = true;
        video.playsInline = true;
        let settled = false;

        const cleanup = () => {
          clearTimeout(timer);
          video.removeAttribute('src');
          video.load();
        };

        const timer = setTimeout(() => {
          if (settled) return;
          settled = true;
          cleanup();
          if (!canStrictDecodeCheck) {
            resolve({
              durationSeconds: hintDurationSeconds && hintDurationSeconds > 0 ? hintDurationSeconds : 0,
              width: 0,
              height: 0,
              mimeType: effectiveMime,
            });
            return;
          }
          reject(new Error('Download failed - video verification timed out.'));
        }, 12000);

        video.onloadedmetadata = () => {
          if (settled) return;
          settled = true;
          const nativeDur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
          const durationSeconds = nativeDur || (hintDurationSeconds && hintDurationSeconds > 0 ? hintDurationSeconds : 0);
          const width = video.videoWidth || 0;
          const height = video.videoHeight || 0;
          cleanup();

          if (canStrictDecodeCheck && durationSeconds <= 0) {
            reject(new Error('Download failed - video duration is 0:00.'));
            return;
          }
          if (canStrictDecodeCheck && (width <= 0 || height <= 0)) {
            reject(new Error('Download failed - file has no playable video track.'));
            return;
          }
          resolve({ durationSeconds, width, height, mimeType: effectiveMime });
        };

        video.onerror = () => {
          if (settled) return;
          settled = true;
          cleanup();
          // For MKV / AVI / raw binary streams on devices without native web <video> MKV codec,
          // keep the verified binary file instead of falsely showing "not valid video/mp4".
          if (!canStrictDecodeCheck) {
            console.warn(`[MovieKart Download] Non-MP4 container (${detected.kind}/${effectiveMime}) saved without browser preview decode.`);
            resolve({
              durationSeconds: hintDurationSeconds && hintDurationSeconds > 0 ? hintDurationSeconds : 0,
              width: 0,
              height: 0,
              mimeType: effectiveMime,
            });
            return;
          }
          reject(new Error('Download failed - device could not play this video file.'));
        };

        video.src = testUrl;
      }
    );
  } finally {
    URL.revokeObjectURL(testUrl);
  }
}

/**
 * Downloads real video bytes (MP4, WebM, MKV, MOV, AVI, or binary octet-stream) using ReadableStream,
 * rejects HTML/JSON error pages, verifies video metadata when decodable, and reports real progress.
 */
export async function downloadVideoWithProgress(params: {
  videoUrl: string;
  title: string;
  signal: AbortSignal;
  onProgress: (info: DownloadProgressInfo) => void;
}): Promise<RealDownloadResult> {
  const { videoUrl, title, signal, onProgress } = params;
  const initialFileName = buildSafeVideoFileName(title, 'video/mp4');
  const response = await fetchVideoStreamForOffline(videoUrl, initialFileName, title, signal);

  const rawContentType = (response.headers.get('content-type') || 'application/octet-stream')
    .split(';')[0]
    .trim()
    .toLowerCase();

  if (isHtmlOrJsonHeader(rawContentType)) {
    throw new Error('Download failed - received a webpage/error instead of a video file.');
  }

  let mimeType = rawContentType.startsWith('video/') ? rawContentType : 'video/mp4';

  const contentLengthHeader = response.headers.get('content-length');
  const estimatedHeader = response.headers.get('x-estimated-bytes');
  const sourceLengthHeader = response.headers.get('x-source-content-length');
  const durationHeader = response.headers.get('x-video-duration-seconds');
  const serverDuration = durationHeader && Number.isFinite(Number(durationHeader)) && Number(durationHeader) > 0
    ? Number(durationHeader)
    : undefined;

  const parsedTotal = Number(contentLengthHeader || estimatedHeader || sourceLengthHeader || NaN);
  const totalBytes = Number.isFinite(parsedTotal) && parsedTotal > 0 ? parsedTotal : null;

  if (!response.body) {
    const blob = await response.blob();
    const verified = await verifyPlayableMp4Blob(blob, serverDuration);
    const finalMime = verified.mimeType || mimeType;
    const finalFileName = buildSafeVideoFileName(title, finalMime);
    const typedBlob = blob.type === finalMime ? blob : new Blob([blob], { type: finalMime });
    onProgress({
      downloadedBytes: typedBlob.size,
      totalBytes: typedBlob.size,
      progress: 100,
      speedMbps: 0,
    });
    return {
      blob: typedBlob,
      sizeBytes: typedBlob.size,
      mimeType: finalMime,
      fileName: finalFileName,
      durationSeconds: verified.durationSeconds,
    };
  }

  const reader = response.body.getReader();
  const chunks: BlobPart[] = [];
  let downloadedBytes = 0;
  let lastReportTime = performance.now();
  let lastReportedBytes = 0;
  let checkedMagic = false;

  // Report initial totalBytes as soon as headers arrive
  onProgress({
    downloadedBytes: 0,
    totalBytes,
    progress: 0,
    speedMbps: 0,
  });

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        // Fail fast on the very first chunk ONLY if upstream sent HTML or JSON error page
        if (!checkedMagic && value.byteLength >= 8) {
          checkedMagic = true;
          const detected = detectMimeFromMagicBytes(value, rawContentType);
          if (detected.kind === 'html' || detected.kind === 'json') {
            await reader.cancel().catch(() => {});
            throw new Error('Download failed - received webpage/error instead of video.');
          }
          if (detected.mimeType.startsWith('video/')) {
            mimeType = detected.mimeType;
          }
        }

        chunks.push(value);
        downloadedBytes += value.byteLength;

        const now = performance.now();
        const elapsedMs = now - lastReportTime;
        if (elapsedMs >= 160 || lastReportedBytes === 0) {
          const bytesSince = downloadedBytes - lastReportedBytes;
          const safeElapsed = Math.max(0.05, elapsedMs / 1000);
          const speedMbps = +Math.max(0.1, bytesSince / safeElapsed / (1024 * 1024)).toFixed(1);
          const progress = totalBytes
            ? Math.min(99, Math.max(1, Math.round((downloadedBytes / totalBytes) * 100)))
            : Math.min(95, Math.max(1, Math.round(100 - 100 / (1 + downloadedBytes / (40 * 1024 * 1024)))));

          onProgress({
            downloadedBytes,
            totalBytes,
            progress,
            speedMbps,
          });

          lastReportTime = now;
          lastReportedBytes = downloadedBytes;
        }
      }
    }
  } finally {
    reader.releaseLock();
  }

  const rawBlob = new Blob(chunks, { type: mimeType });
  if (rawBlob.size === 0) {
    throw new Error('Download failed - downloaded file was empty.');
  }

  const verified = await verifyPlayableMp4Blob(rawBlob, serverDuration);
  const finalMime = verified.mimeType || mimeType;
  const finalFileName = buildSafeVideoFileName(title, finalMime);
  const finalBlob = rawBlob.type === finalMime ? rawBlob : new Blob([rawBlob], { type: finalMime });

  onProgress({
    downloadedBytes: finalBlob.size,
    totalBytes: finalBlob.size,
    progress: 100,
    speedMbps: 0,
  });

  return {
    blob: finalBlob,
    sizeBytes: finalBlob.size,
    mimeType: finalMime,
    fileName: finalFileName,
    durationSeconds: verified.durationSeconds,
  };
}
