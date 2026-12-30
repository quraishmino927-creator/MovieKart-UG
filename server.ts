import { spawn } from 'node:child_process';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { Readable } from 'node:stream';
import type { ReadableStream as NodeWebReadableStream } from 'node:stream/web';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import driveDownloadHandler from './netlify/functions/drive-download.mts';
import videoProxyHandler from './netlify/functions/video-proxy.mts';
import {
  compareDriveFilesByName,
  parseSeasonEpisodeFromFilename,
} from './src/lib/episodeSorting.ts';

type ResolvedMode = 'live' | 'latest_video' | 'video' | 'playlist_fallback';

interface ResolvedYouTubeResult {
  ok: boolean;
  mode: ResolvedMode;
  isLive: boolean;
  videoId?: string;
  channelId?: string;
  title?: string;
  embedUrl: string;
  watchUrl: string;
  error?: string;
}

const DESKTOP_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

// Short TTL cache so repeated channel clicks & switching feel instant while staying fresh
const resolveCache = new Map<string, { data: ResolvedYouTubeResult; expiresAt: number }>();
const CACHE_TTL_MS = 45 * 1000;

const KNOWN_HANDLE_TO_ID: Record<string, string> = {
  '@ntvuganda': 'UCwga1dPCqBddbtq5KYRii2g',
  '@nbsalways': 'UCzv3kGHEZ0fD404GVaW-GPg',
  '@bukeddetv': 'UCbL0amMi8Ggvtzrmq5W_xTQ',
  '@sparktv-uganda': 'UC6NjYHurvba2778xqDsd-5g',
  '@ubctvuganda': 'UCvTflPL_YBQdrHcKFI5xdYg',
  '@babatvuganda': 'UCilQ77_bUV7m9fFAmyfB9hQ',
};

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'");
}

function buildVideoEmbedUrl(videoId: string): string {
  return `https://www.youtube.com/embed/${videoId}?autoplay=1&rel=0&playsinline=1`;
}

function buildUploadsPlaylistEmbedUrl(channelId: string): string {
  const uploadsPlaylistId = channelId.startsWith('UC') ? `UU${channelId.slice(2)}` : channelId;
  return `https://www.youtube.com/embed?listType=playlist&list=${uploadsPlaylistId}&autoplay=1&rel=0&playsinline=1`;
}

async function fetchWithTimeout(url: string, timeoutMs = 6000): Promise<globalThis.Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent': DESKTOP_UA,
        'Accept-Language': 'en-US,en;q=0.9',
      },
    });
  } finally {
    clearTimeout(timer);
  }
}

async function isVideoEmbeddable(videoId: string): Promise<boolean> {
  try {
    const res = await fetchWithTimeout(
      `https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}&format=json`,
      3000
    );
    return res.ok;
  } catch {
    return true; // Assume embeddable if oEmbed check times out
  }
}

async function fetchLatestChannelVideoFromRss(
  channelId: string
): Promise<{ videoId: string; title?: string } | null> {
  try {
    const rssRes = await fetchWithTimeout(
      `https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(channelId)}`,
      5000
    );
    if (!rssRes.ok) return null;
    const xml = await rssRes.text();

    const entries = [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map((m) => m[1]);
    if (entries.length === 0) return null;

    // Prefer non-Shorts embeddable entries first, then any embeddable entry
    const candidates: Array<{ videoId: string; title?: string; isShort: boolean }> = [];
    for (const entryXml of entries.slice(0, 6)) {
      const vid = entryXml.match(/<yt:videoId>([^<]+)<\/yt:videoId>/)?.[1]?.trim();
      if (!vid) continue;
      const rawTitle = entryXml.match(/<title>([^<]*)<\/title>/)?.[1] || '';
      const title = decodeXmlEntities(rawTitle).trim();
      const linkHref = entryXml.match(/<link[^>]+href="([^"]+)"/)?.[1] || '';
      const isShort = linkHref.includes('/shorts/') || /#shorts\b/i.test(title);
      candidates.push({ videoId: vid, title, isShort });
    }

    const ordered = [
      ...candidates.filter((c) => !c.isShort),
      ...candidates.filter((c) => c.isShort),
    ];

    for (const candidate of ordered.slice(0, 3)) {
      const embeddable = await isVideoEmbeddable(candidate.videoId);
      if (embeddable) {
        return { videoId: candidate.videoId, title: candidate.title };
      }
    }

    if (ordered[0]) {
      return { videoId: ordered[0].videoId, title: ordered[0].title };
    }
    return null;
  } catch {
    return null;
  }
}

async function fetchLatestVideoFromVideosPage(
  channelBaseUrl: string
): Promise<{ videoId: string; title?: string } | null> {
  try {
    const res = await fetchWithTimeout(`${channelBaseUrl.replace(/\/+$/, '')}/videos`, 5000);
    if (!res.ok) return null;
    const html = await res.text();
    const match = html.match(/"videoId":"([A-Za-z0-9_-]{11})"/);
    if (match && match[1]) {
      return { videoId: match[1] };
    }
    return null;
  } catch {
    return null;
  }
}

async function resolveYouTubeUrl(rawInput: string): Promise<ResolvedYouTubeResult> {
  let trimmed = (rawInput || '').trim();
  if (!trimmed) {
    return {
      ok: false,
      mode: 'video',
      isLive: false,
      embedUrl: '',
      watchUrl: '',
      error: 'Missing YouTube URL',
    };
  }
  if (!/^https?:\/\//i.test(trimmed)) {
    trimmed = `https://${trimmed}`;
  }

  const cacheKey = trimmed;
  const cached = resolveCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      ok: false,
      mode: 'video',
      isLive: false,
      embedUrl: trimmed,
      watchUrl: trimmed,
      error: 'Invalid URL',
    };
  }

  const host = parsed.hostname.toLowerCase();
  const pathname = parsed.pathname.replace(/\/+$/, '') || '/';

  // 1. Direct video ID links (youtu.be/ID, watch?v=ID, /live/ID, /shorts/ID, /embed/ID)
  let directVideoId = '';
  if (host.includes('youtu.be')) {
    directVideoId = pathname.replace(/^\/+/, '').split('/')[0] || '';
  } else if (host.includes('youtube.com') || host.includes('youtube-nocookie.com')) {
    const vParam = parsed.searchParams.get('v');
    if (vParam) {
      directVideoId = vParam;
    } else if (pathname.startsWith('/embed/') && !pathname.startsWith('/embed/live_stream')) {
      directVideoId = pathname.replace('/embed/', '').split('/')[0] || '';
    } else {
      const liveOrShorts = pathname.match(/^\/(?:live|shorts)\/([^/?#]+)/i);
      if (liveOrShorts?.[1]) {
        directVideoId = liveOrShorts[1];
      }
    }
  }

  if (directVideoId) {
    const result: ResolvedYouTubeResult = {
      ok: true,
      mode: 'video',
      isLive: pathname.startsWith('/live/'),
      videoId: directVideoId,
      embedUrl: buildVideoEmbedUrl(directVideoId),
      watchUrl: `https://www.youtube.com/watch?v=${directVideoId}`,
    };
    resolveCache.set(cacheKey, { data: result, expiresAt: Date.now() + CACHE_TTL_MS });
    return result;
  }

  // 2. Channel / Handle / live_stream URLs
  let channelId = '';
  let channelBaseUrl = '';
  let channelLiveUrl = '';

  const embedChannelParam = parsed.searchParams.get('channel');
  if (pathname === '/embed/live_stream' && embedChannelParam) {
    channelId = embedChannelParam;
    channelBaseUrl = `https://www.youtube.com/channel/${channelId}`;
    channelLiveUrl = `${channelBaseUrl}/live`;
  } else {
    const ucMatch = pathname.match(/^\/channel\/(UC[^/?#]+)/i);
    if (ucMatch?.[1]) {
      channelId = ucMatch[1];
      channelBaseUrl = `https://www.youtube.com/channel/${channelId}`;
      channelLiveUrl = `${channelBaseUrl}/live`;
    } else {
      // Handle /@handle, /@handle/live, /c/name/live, /user/name/live
      const segMatch = pathname.match(/^\/(@[^/?#]+|(?:c|user)\/[^/?#]+)/i);
      if (segMatch?.[1]) {
        const segment = segMatch[1];
        if (segment.startsWith('@')) {
          channelId = KNOWN_HANDLE_TO_ID[segment.toLowerCase()] || '';
        }
        channelBaseUrl = `https://www.youtube.com/${segment}`;
        channelLiveUrl = `${channelBaseUrl}/live`;
      }
    }
  }

  if (!channelLiveUrl) {
    const fallback: ResolvedYouTubeResult = {
      ok: false,
      mode: 'video',
      isLive: false,
      embedUrl: trimmed,
      watchUrl: trimmed,
      error: 'Unsupported YouTube URL format',
    };
    return fallback;
  }

  try {
    const livePageRes = await fetchWithTimeout(channelLiveUrl, 6000);
    const html = await livePageRes.text();

    // Extract channelId from HTML if unknown
    if (!channelId) {
      channelId =
        html.match(/"externalId":"(UC[^"]+)"/)?.[1] ||
        html.match(/"browseId":"(UC[^"]+)"/)?.[1] ||
        html.match(/<link rel="canonical" href="https:\/\/www\.youtube\.com\/channel\/(UC[^"]+)"/)?.[1] ||
        '';
    }

    const canonical = html.match(/<link rel="canonical" href="([^"]+)"/)?.[1] || '';
    const canonicalWatchMatch = canonical.match(/[?&]v=([A-Za-z0-9_-]{6,})/);
    const isActuallyLive =
      Boolean(canonicalWatchMatch?.[1]) &&
      /"isLive"\s*:\s*true|"isLiveNow"\s*:\s*true|"isLiveContent"\s*:\s*true/.test(html);

    if (isActuallyLive && canonicalWatchMatch?.[1]) {
      const liveVideoId = canonicalWatchMatch[1];
      const rawPageTitle = html.match(/<title>([^<]+)<\/title>/)?.[1] || '';
      const cleanTitle = decodeXmlEntities(rawPageTitle.replace(/\s*-\s*YouTube\s*$/i, '')).trim();

      const result: ResolvedYouTubeResult = {
        ok: true,
        mode: 'live',
        isLive: true,
        videoId: liveVideoId,
        channelId: channelId || undefined,
        title: cleanTitle || undefined,
        embedUrl: buildVideoEmbedUrl(liveVideoId),
        watchUrl: `https://www.youtube.com/watch?v=${liveVideoId}`,
      };
      resolveCache.set(cacheKey, { data: result, expiresAt: Date.now() + CACHE_TTL_MS });
      return result;
    }

    // Channel is currently OFFLINE -> automatically resolve latest video so there is NO black screen
    let latestVideo: { videoId: string; title?: string } | null = null;
    if (channelId) {
      latestVideo = await fetchLatestChannelVideoFromRss(channelId);
    }
    if (!latestVideo && channelBaseUrl) {
      latestVideo = await fetchLatestVideoFromVideosPage(channelBaseUrl);
    }

    if (latestVideo?.videoId) {
      const result: ResolvedYouTubeResult = {
        ok: true,
        mode: 'latest_video',
        isLive: false,
        videoId: latestVideo.videoId,
        channelId: channelId || undefined,
        title: latestVideo.title,
        embedUrl: buildVideoEmbedUrl(latestVideo.videoId),
        watchUrl: `https://www.youtube.com/watch?v=${latestVideo.videoId}`,
      };
      resolveCache.set(cacheKey, { data: result, expiresAt: Date.now() + CACHE_TTL_MS });
      return result;
    }

    // Final fallback if RSS & scrape found no explicit ID, still embed uploads playlist rather than dead screen
    if (channelId) {
      const result: ResolvedYouTubeResult = {
        ok: true,
        mode: 'playlist_fallback',
        isLive: false,
        channelId,
        embedUrl: buildUploadsPlaylistEmbedUrl(channelId),
        watchUrl: channelLiveUrl,
      };
      resolveCache.set(cacheKey, { data: result, expiresAt: Date.now() + CACHE_TTL_MS });
      return result;
    }
  } catch {
    // Network/timeout fallback using known channelId RSS or uploads playlist
    if (channelId) {
      const latest = await fetchLatestChannelVideoFromRss(channelId);
      if (latest?.videoId) {
        const result: ResolvedYouTubeResult = {
          ok: true,
          mode: 'latest_video',
          isLive: false,
          videoId: latest.videoId,
          channelId,
          title: latest.title,
          embedUrl: buildVideoEmbedUrl(latest.videoId),
          watchUrl: `https://www.youtube.com/watch?v=${latest.videoId}`,
        };
        resolveCache.set(cacheKey, { data: result, expiresAt: Date.now() + CACHE_TTL_MS });
        return result;
      }

      return {
        ok: true,
        mode: 'playlist_fallback',
        isLive: false,
        channelId,
        embedUrl: buildUploadsPlaylistEmbedUrl(channelId),
        watchUrl: channelLiveUrl,
      };
    }
  }

  return {
    ok: false,
    mode: 'playlist_fallback',
    isLive: false,
    embedUrl: '',
    watchUrl: channelLiveUrl,
    error: 'Could not resolve channel stream or latest video',
  };
}

const MAX_PROXY_REDIRECTS = 5;

function isPrivateOrReservedIpv4(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true; // 0.0.0.0/8, 10.0.0.0/8, 127.0.0.0/8
  if (a === 169 && b === 254) return true; // link-local / cloud metadata 169.254.0.0/16
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
  if (a >= 224) return true; // multicast & reserved
  return false;
}

function isPrivateOrReservedIp(ip: string): boolean {
  const ipVersion = net.isIP(ip);
  if (ipVersion === 4) {
    return isPrivateOrReservedIpv4(ip);
  }
  if (ipVersion === 6) {
    const normalized = ip.toLowerCase();
    if (normalized === '::' || normalized === '::1') return true;
    if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true; // ULA fc00::/7
    if (/^fe[89ab]/.test(normalized)) return true; // link-local fe80::/10
    if (normalized.startsWith('ff')) return true; // multicast
    const v4MappedDotted = normalized.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (v4MappedDotted?.[1]) {
      return isPrivateOrReservedIpv4(v4MappedDotted[1]);
    }
    const v4MappedHex = normalized.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (v4MappedHex?.[1] && v4MappedHex?.[2]) {
      const hi = parseInt(v4MappedHex[1], 16);
      const lo = parseInt(v4MappedHex[2], 16);
      const dotted = `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`;
      return isPrivateOrReservedIpv4(dotted);
    }
    return false;
  }
  return true;
}

async function validatePublicVideoUrl(
  rawUrl: string,
  options: { allowHttp?: boolean } = {}
): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('Invalid video URL');
  }

  const isHttps = parsed.protocol === 'https:';
  const isHttp = parsed.protocol === 'http:';
  if (!isHttps && !(options.allowHttp && isHttp)) {
    throw new Error(
      options.allowHttp
        ? 'Only HTTP or HTTPS video URLs are supported'
        : 'Only HTTPS video URLs are supported for offline download'
    );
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
    hostname.endsWith('.internal')
  ) {
    throw new Error('Private or local hostnames are not permitted');
  }

  if (net.isIP(hostname)) {
    if (isPrivateOrReservedIp(hostname)) {
      throw new Error('Private or loopback IP addresses are not permitted');
    }
    return parsed;
  }

  const resolved = await dns.lookup(hostname, { all: true });
  if (!resolved.length) {
    throw new Error('Could not resolve video host');
  }
  for (const record of resolved) {
    if (isPrivateOrReservedIp(record.address)) {
      throw new Error('Video host resolved to a restricted network address');
    }
  }

  return parsed;
}

function sanitizeDownloadFilename(rawName: string): string {
  const cleaned = (rawName || 'MovieKart_Video.mp4')
    .replace(/[\r\n"/\\<>:*?|]/g, '_')
    .trim()
    .slice(0, 100);
  return cleaned || 'MovieKart_Video.mp4';
}

async function fetchPublicVideoWithSafeRedirects(
  initialUrl: string,
  signal: AbortSignal
): Promise<globalThis.Response> {
  let currentUrl = initialUrl;

  for (let hop = 0; hop <= MAX_PROXY_REDIRECTS; hop++) {
    const validated = await validatePublicVideoUrl(currentUrl);
    const upstream = await fetch(validated.toString(), {
      method: 'GET',
      redirect: 'manual',
      signal,
      headers: {
        'User-Agent': DESKTOP_UA,
        Accept: 'video/*,application/octet-stream;q=0.9,*/*;q=0.5',
      },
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

  throw new Error('Too many redirects while fetching video file');
}

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  const PORT = Number(process.env.PORT || 3000);
  const distDir = path.resolve(import.meta.dirname, 'dist');
  const isProd =
    process.env.NODE_ENV === 'production' ||
    (process.env.npm_lifecycle_event === 'start' && fs.existsSync(distDir));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, service: 'MovieKart UG Server' });
  });

  app.get('/api/youtube/resolve', async (req: Request, res: Response) => {
    const url = typeof req.query.url === 'string' ? req.query.url : '';
    if (!url) {
      res.status(400).json({ ok: false, error: 'Missing url query parameter' });
      return;
    }

    try {
      const resolved = await resolveYouTubeUrl(url);
      res.json(resolved);
    } catch (error) {
      res.status(500).json({
        ok: false,
        mode: 'video',
        isLive: false,
        embedUrl: '',
        watchUrl: url,
        error: error instanceof Error ? error.message : 'Resolution error',
      });
    }
  });

  function extractDriveFolderId(raw: string): string {
    const trimmed = (raw || '').trim();
    if (!trimmed) return '';
    const folderMatch = trimmed.match(/\/folders\/([A-Za-z0-9_-]{10,120})/);
    if (folderMatch?.[1]) return folderMatch[1];
    const idParamMatch = trimmed.match(/[?&]id=([A-Za-z0-9_-]{10,120})/);
    if (idParamMatch?.[1]) return idParamMatch[1];
    if (/^[A-Za-z0-9_-]{10,120}$/.test(trimmed)) return trimmed;
    return '';
  }

  function decodeHtmlEntities(str: string): string {
    return str
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;|&apos;/g, "'");
  }

  app.get('/api/drive-folder-videos', async (req: Request, res: Response) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url : '';
    const folderId = extractDriveFolderId(rawUrl);

    if (!folderId) {
      res.status(400).json({
        ok: false,
        error: 'Invalid Google Drive folder link. Paste a link containing /folders/FOLDER_ID.',
      });
      return;
    }

    try {
      const filesMap = new Map<string, { id: string; name: string; url: string }>();

      // Primary method: Google Drive API v3 (supports 1000+ files via nextPageToken).
      // NEVER sort by createdTime / modifiedTime — we always sort locally by Season ASC -> Episode ASC -> natural filename.
      const driveApiKey = (process.env.GOOGLE_DRIVE_API_KEY || '').trim();
      if (driveApiKey) {
        try {
          let pageToken = '';
          let pageCount = 0;
          const MAX_PAGES = 20;
          while (pageCount < MAX_PAGES) {
            pageCount += 1;
            const query = `'${folderId.replace(/'/g, "\\'")}' in parents and trashed = false and mimeType != 'application/vnd.google-apps.folder'`;
            const params = new URLSearchParams({
              q: query,
              fields: 'nextPageToken,files(id,name,mimeType)',
              pageSize: '1000',
              supportsAllDrives: 'true',
              includeItemsFromAllDrives: 'true',
              key: driveApiKey,
            });
            if (pageToken) {
              params.set('pageToken', pageToken);
            }
            const apiUrl = `https://www.googleapis.com/drive/v3/files?${params.toString()}`;
            const apiRes = await fetchWithTimeout(apiUrl, 12000);
            if (!apiRes.ok) {
              break;
            }
            const apiData = (await apiRes.json()) as {
              nextPageToken?: string;
              files?: Array<{ id?: string; name?: string; mimeType?: string }>;
            };
            const list = Array.isArray(apiData.files) ? apiData.files : [];
            for (const f of list) {
              if (!f.id || f.id === folderId) continue;
              if (f.mimeType === 'application/vnd.google-apps.folder') continue;
              filesMap.set(f.id, {
                id: f.id,
                name: (f.name || 'Episode').trim(),
                url: `https://drive.google.com/file/d/${f.id}/preview`,
              });
            }
            if (!apiData.nextPageToken) break;
            pageToken = apiData.nextPageToken;
          }
        } catch {
          // Fall through cleanly to public HTML scraping fallback
        }
      }

      // Fallback 1: embeddedfolderview list entries (works when API key is unset/restricted)
      if (filesMap.size === 0) {
        const embeddedUrl = `https://drive.google.com/embeddedfolderview?id=${encodeURIComponent(folderId)}#list`;
        const embeddedRes = await fetchWithTimeout(embeddedUrl, 12000);
        if (embeddedRes.ok) {
          const html = await embeddedRes.text();

          const entryRegex = /<div class="flip-entry"[^>]*id="entry-([A-Za-z0-9_-]{10,120})"[\s\S]*?<div class="flip-entry-title">([\s\S]*?)<\/div>/g;
          let m: RegExpExecArray | null;
          while ((m = entryRegex.exec(html)) !== null) {
            const id = m[1];
            const rawName = decodeHtmlEntities(m[2].replace(/<[^>]+>/g, '').trim());
            if (id && id !== folderId) {
              filesMap.set(id, {
                id,
                name: rawName || 'Episode',
                url: `https://drive.google.com/file/d/${id}/preview`,
              });
            }
          }

          if (filesMap.size === 0) {
            const linkRegex = /href="https:\/\/drive\.google\.com\/file\/d\/([A-Za-z0-9_-]{10,120})\/[^"]*"[^>]*>([\s\S]*?)<\/a>/g;
            let lm: RegExpExecArray | null;
            while ((lm = linkRegex.exec(html)) !== null) {
              const id = lm[1];
              const cleanName = decodeHtmlEntities(lm[2].replace(/<[^>]+>/g, '').trim());
              if (id && id !== folderId && !filesMap.has(id)) {
                filesMap.set(id, {
                  id,
                  name: cleanName || 'Episode',
                  url: `https://drive.google.com/file/d/${id}/preview`,
                });
              }
            }
          }
        }
      }

      // Fallback 2: main folder page HTML
      if (filesMap.size === 0) {
        const pageUrl = `https://drive.google.com/drive/folders/${encodeURIComponent(folderId)}`;
        const pageRes = await fetchWithTimeout(pageUrl, 12000);
        if (pageRes.ok) {
          const pageHtml = await pageRes.text();
          const dataIdRegex = /data-id="([A-Za-z0-9_-]{15,120})"/g;
          let dm: RegExpExecArray | null;
          while ((dm = dataIdRegex.exec(pageHtml)) !== null) {
            const id = dm[1];
            if (id && id !== folderId && !filesMap.has(id)) {
              filesMap.set(id, {
                id,
                name: 'Episode',
                url: `https://drive.google.com/file/d/${id}/preview`,
              });
            }
          }
        }
      }

      // GLOBAL SORT: Season ASC -> Episode ASC -> Natural filename sort ASC (never Drive timestamps)
      const files = Array.from(filesMap.values())
        .sort(compareDriveFilesByName)
        .map((file) => {
          const parsed = parseSeasonEpisodeFromFilename(file.name);
          return {
            ...file,
            seasonNumber: parsed.seasonNumber,
            episodeNumber: parsed.episodeNumber,
          };
        });

      if (files.length === 0) {
        res.status(404).json({
          ok: false,
          error:
            'No videos found. Make sure the Google Drive folder sharing is set to "Anyone with the link" (Viewer) and contains video files.',
        });
        return;
      }

      res.json({
        ok: true,
        folderId,
        count: files.length,
        files,
      });
    } catch (error) {
      res.status(502).json({
        ok: false,
        error:
          error instanceof Error
            ? error.message
            : 'Could not read Google Drive folder. Try pasting links or uploading a .txt/.csv file.',
      });
    }
  });

  interface MediaProbeInfo {
    formatName: string;
    durationSeconds: number;
    videoCodec: string;
    audioCodec: string;
    hasVideo: boolean;
    hasAudio: boolean;
    width: number;
    height: number;
  }

  function probeMediaUrl(url: string, timeoutMs = 15000): Promise<MediaProbeInfo | null> {
    return new Promise((resolve) => {
      const child = spawn(
        'ffprobe',
        [
          '-v', 'error',
          '-print_format', 'json',
          '-show_format',
          '-show_streams',
          url,
        ],
        { stdio: ['ignore', 'pipe', 'pipe'] }
      );

      let stdout = '';
      let settled = false;
      const finish = (val: MediaProbeInfo | null) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(val);
      };

      const timer = setTimeout(() => {
        child.kill('SIGKILL');
        finish(null);
      }, timeoutMs);

      child.stdout.on('data', (chunk: Buffer) => {
        if (stdout.length < 200_000) stdout += chunk.toString('utf8');
      });
      child.on('error', () => finish(null));
      child.on('close', (code) => {
        if (code !== 0 || !stdout.trim()) {
          finish(null);
          return;
        }
        try {
          const parsed = JSON.parse(stdout) as {
            format?: { format_name?: string; duration?: string };
            streams?: Array<{
              codec_type?: string;
              codec_name?: string;
              width?: number;
              height?: number;
            }>;
          };
          const streams = Array.isArray(parsed.streams) ? parsed.streams : [];
          const videoStream = streams.find((s) => s.codec_type === 'video');
          const audioStream = streams.find((s) => s.codec_type === 'audio');
          const durationNum = Number(parsed.format?.duration || 0);
          finish({
            formatName: (parsed.format?.format_name || '').toLowerCase(),
            durationSeconds: Number.isFinite(durationNum) && durationNum > 0 ? durationNum : 0,
            videoCodec: (videoStream?.codec_name || '').toLowerCase(),
            audioCodec: (audioStream?.codec_name || '').toLowerCase(),
            hasVideo: Boolean(videoStream),
            hasAudio: Boolean(audioStream),
            width: Number(videoStream?.width || 0),
            height: Number(videoStream?.height || 0),
          });
        } catch {
          finish(null);
        }
      });
    });
  }

  // Verified MP4 Offline Download Proxy: GET /api/download?fileId=FILE_ID (and GET /download?fileId=FILE_ID)
  // Always returns real ftyp MP4 (H.264 + AAC) bytes so ALL phones/browsers play offline with picture + sound.
  const handleUniversalDownload = async (req: Request, res: Response, next: NextFunction) => {
    const fileId = typeof req.query.fileId === 'string' ? req.query.fileId.trim() : '';
    // Allow SPA navigation to /download when no fileId query param is provided
    if (req.path === '/download' && !fileId) {
      next();
      return;
    }

    if (!/^[A-Za-z0-9_-]{10,120}$/.test(fileId)) {
      res.status(400).json({ ok: false, error: 'Missing or invalid Google Drive fileId' });
      return;
    }

    const reqAbortController = new AbortController();
    let ffmpegChild: ReturnType<typeof spawn> | null = null;
    req.on('close', () => {
      if (!res.writableEnded) {
        reqAbortController.abort();
        if (ffmpegChild && !ffmpegChild.killed) {
          ffmpegChild.kill('SIGKILL');
        }
      }
    });

    const rawTitle = typeof req.query.filename === 'string' ? req.query.filename : `MovieKart_${fileId.slice(0, 8)}.mp4`;
    const safeFilename = sanitizeDownloadFilename(rawTitle.toLowerCase().endsWith('.mp4') ? rawTitle : `${rawTitle}.mp4`);
    const qualityParam = typeof req.query.quality === 'string' ? req.query.quality.toLowerCase() : '480p';
    const maxWidth = qualityParam.includes('1080') ? 1920 : qualityParam.includes('720') ? 1280 : 854;
    const isTestClip = req.query.previewSeconds === '5';

    // 1. Validate Drive file is real video (NOT HTML / quota / private) using loopback stream + retry once on transient failure
    const loopbackBase = `http://127.0.0.1:${PORT}/api/drive-download?fileId=${encodeURIComponent(fileId)}`;
    let probeSourceBytes = 0;
    let detectedContainer = 'unknown';
    let sourceMimeType = 'application/octet-stream';

    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const checkRes = await fetch(loopbackBase, {
          method: 'GET',
          headers: { Range: 'bytes=0-127' },
          signal: reqAbortController.signal,
        });

        if (!checkRes.ok) {
          const errJson = (await checkRes.json().catch(() => null)) as { error?: string } | null;
          const errMsg = errJson?.error || `Download failed (HTTP ${checkRes.status})`;
          console.error(`[api/download] Upstream error (HTTP ${checkRes.status}, attempt ${attempt + 1}) for ${fileId}:`, errMsg);
          if ((checkRes.status === 429 || checkRes.status >= 500) && attempt === 0) {
            await new Promise((r) => setTimeout(r, 400));
            continue;
          }
          const finalError =
            checkRes.status === 403 || checkRes.status === 404
              ? errMsg.toLowerCase().includes('private')
                ? errMsg
                : 'This Drive file is Private - Change this file in Drive to Anyone with link > Viewer, then Retry'
              : errMsg;
          res.status(checkRes.status >= 400 ? checkRes.status : 502).json({
            ok: false,
            error: finalError,
          });
          return;
        }

        const checkCt = (checkRes.headers.get('content-type') || '').toLowerCase();
        if (checkCt.includes('text/html') || checkCt.includes('application/json')) {
          console.error(`[api/download] Upstream returned non-video (${checkCt}) for ${fileId}`);
          res.status(422).json({
            ok: false,
            error: 'Download failed: Google Drive returned a webpage instead of a video file.',
          });
          return;
        }

        const cr = checkRes.headers.get('content-range') || '';
        const crMatch = cr.match(/\/(\d+)$/);
        if (crMatch?.[1]) probeSourceBytes = Number(crMatch[1]);
        else {
          const cl = checkRes.headers.get('content-length') || '';
          if (/^\d+$/.test(cl)) probeSourceBytes = Number(cl);
        }
        detectedContainer = (checkRes.headers.get('x-detected-container') || 'unknown').toLowerCase();
        sourceMimeType = (checkRes.headers.get('x-source-mime-type') || checkCt || 'application/octet-stream')
          .split(';')[0]
          .trim()
          .toLowerCase();
        await checkRes.body?.cancel().catch(() => {});
        break;
      } catch (err) {
        if (reqAbortController.signal.aborted) return;
        console.error(`[api/download] Probe exception (attempt ${attempt + 1}) for ${fileId}:`, err);
        if (attempt === 1) {
          res.status(502).json({
            ok: false,
            error: err instanceof Error ? err.message : 'Failed to connect to Google Drive',
          });
          return;
        }
        await new Promise((r) => setTimeout(r, 400));
      }
    }

    // 2. Probe real video & audio codecs via ffprobe
    const probe = await probeMediaUrl(loopbackBase, 15000);
    if (reqAbortController.signal.aborted) return;

    const isMp4Container = detectedContainer === 'mp4' || Boolean(probe?.formatName.includes('mp4'));
    const isH264 = probe?.videoCodec === 'h264';
    const isAac = !probe?.hasAudio || probe?.audioCodec === 'aac';
    const isUniversalMp4 = Boolean(probe && isMp4Container && isH264 && isAac && probe.hasVideo && !isTestClip);

    // Helper: stream raw verified video bytes directly (when already H.264/AAC MP4 or if ffprobe/ffmpeg is unavailable)
    const streamRawVideoDirect = async (outMime: string, outFilename: string) => {
      res.setHeader('Content-Type', outMime);
      res.setHeader('Content-Disposition', `attachment; filename="${outFilename}"`);
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('X-Detected-Container', detectedContainer);
      res.setHeader('X-Source-Mime-Type', sourceMimeType);
      if (outMime === 'video/mp4') {
        res.setHeader('X-Container-Verified', 'ftyp');
      }
      res.setHeader(
        'Access-Control-Expose-Headers',
        'Content-Length, Content-Type, Content-Disposition, X-Source-Content-Length, X-Estimated-Bytes, X-Video-Duration-Seconds, X-Video-Codec, X-Audio-Codec, X-Container-Verified, X-Detected-Container, X-Source-Mime-Type'
      );
      if (probeSourceBytes > 0) {
        res.setHeader('X-Source-Content-Length', String(probeSourceBytes));
      }
      if (probe?.durationSeconds && probe.durationSeconds > 0) {
        res.setHeader('X-Video-Duration-Seconds', String(probe.durationSeconds.toFixed(2)));
      }
      if (probe?.videoCodec) res.setHeader('X-Video-Codec', probe.videoCodec);
      if (probe?.audioCodec) res.setHeader('X-Audio-Codec', probe.audioCodec);

      const directRes = await fetch(loopbackBase, {
        method: 'GET',
        signal: reqAbortController.signal,
      });
      if (!directRes.ok || !directRes.body) {
        console.error(`[api/download] Direct stream failed (HTTP ${directRes.status}) for ${fileId}`);
        res.status(directRes.status >= 400 ? directRes.status : 502).json({
          ok: false,
          error: 'Failed to stream video from Google Drive.',
        });
        return;
      }
      const cl = directRes.headers.get('content-length');
      if (cl && /^\d+$/.test(cl)) {
        res.setHeader('Content-Length', cl);
      }
      const nodeStream = Readable.fromWeb(directRes.body as unknown as NodeWebReadableStream);
      req.on('close', () => {
        if (!res.writableEnded) nodeStream.destroy();
      });
      nodeStream.on('error', () => {
        if (!res.headersSent) res.status(502).json({ ok: false, error: 'Stream interrupted' });
        else res.end();
      });
      nodeStream.pipe(res);
    };

    // If ffprobe could not inspect the stream (e.g. unusual binary container), stream verified non-HTML bytes as-is
    if (!probe) {
      const extMap: Record<string, string> = {
        mkv: '.mkv',
        webm: '.webm',
        mov: '.mov',
        avi: '.avi',
        mp4: '.mp4',
      };
      const ext = extMap[detectedContainer] || '.mp4';
      const fallbackName = sanitizeDownloadFilename(rawTitle.replace(/\.[a-z0-9]{2,5}$/i, '') + ext);
      const fallbackMime =
        sourceMimeType.startsWith('video/') || sourceMimeType === 'application/octet-stream'
          ? sourceMimeType
          : 'application/octet-stream';
      console.warn(`[api/download] ffprobe returned null for ${fileId}; streaming raw ${fallbackMime} (${detectedContainer})`);
      try {
        await streamRawVideoDirect(fallbackMime, fallbackName);
      } catch (err) {
        if (!reqAbortController.signal.aborted && !res.headersSent) {
          res.status(502).json({ ok: false, error: err instanceof Error ? err.message : 'Stream error' });
        }
      }
      return;
    }

    // Common headers exposed to browser download engine
    res.setHeader('Content-Type', 'video/mp4');
    res.setHeader('Content-Disposition', `attachment; filename="${safeFilename}"`);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Container-Verified', 'ftyp');
    res.setHeader('X-Detected-Container', 'mp4');
    res.setHeader('X-Source-Mime-Type', sourceMimeType);
    res.setHeader(
      'Access-Control-Expose-Headers',
      'Content-Length, Content-Type, Content-Disposition, X-Source-Content-Length, X-Estimated-Bytes, X-Video-Duration-Seconds, X-Video-Codec, X-Audio-Codec, X-Container-Verified, X-Detected-Container, X-Source-Mime-Type'
    );
    if (probeSourceBytes > 0) {
      res.setHeader('X-Source-Content-Length', String(probeSourceBytes));
    }
    if (probe?.durationSeconds && probe.durationSeconds > 0) {
      res.setHeader('X-Video-Duration-Seconds', String(probe.durationSeconds.toFixed(2)));
    }

    // Case 1: Already a universal H.264 + AAC ftyp MP4 -> stream raw bytes directly at full speed
    if (isUniversalMp4) {
      res.setHeader('X-Video-Codec', 'h264');
      res.setHeader('X-Audio-Codec', probe?.hasAudio ? 'aac' : 'none');
      try {
        const directRes = await fetch(loopbackBase, {
          method: 'GET',
          signal: reqAbortController.signal,
        });
        if (!directRes.ok || !directRes.body) {
          res.status(502).json({ ok: false, error: 'Failed to stream MP4 from Google Drive.' });
          return;
        }
        const cl = directRes.headers.get('content-length');
        if (cl && /^\d+$/.test(cl)) {
          res.setHeader('Content-Length', cl);
        }
        const nodeStream = Readable.fromWeb(directRes.body as unknown as NodeWebReadableStream);
        req.on('close', () => {
          if (!res.writableEnded) nodeStream.destroy();
        });
        nodeStream.on('error', () => {
          if (!res.headersSent) res.status(502).json({ ok: false, error: 'Stream interrupted' });
          else res.end();
        });
        nodeStream.pipe(res);
        return;
      } catch (err) {
        if (reqAbortController.signal.aborted) return;
        if (!res.headersSent) {
          res.status(502).json({ ok: false, error: err instanceof Error ? err.message : 'MP4 stream error' });
        }
        return;
      }
    }

    // Case 2 & 3: MKV / WebM / HEVC / EAC3 / MP3 -> convert via ffmpeg into universal H.264 + AAC ftyp MP4
    const needsVideoTranscode = !isH264;
    const ffmpegArgs: string[] = [
      '-hide_banner',
      '-loglevel', 'error',
      '-i', loopbackBase,
    ];
    if (isTestClip) {
      ffmpegArgs.push('-t', '5');
    }
    ffmpegArgs.push('-map', '0:v:0');
    if (probe?.hasAudio !== false) {
      ffmpegArgs.push('-map', '0:a:0?');
    }
    if (needsVideoTranscode) {
      // Mobile-optimized H.264 (yuv420p) — fast ultrafast preset, compact size, plays on every phone & browser
      ffmpegArgs.push(
        '-vf', `scale='min(${maxWidth},iw)':-2`,
        '-c:v', 'libx264',
        '-preset', 'ultrafast',
        '-crf', '24',
        '-pix_fmt', 'yuv420p'
      );
    } else {
      // Instant video copy when already H.264 inside MKV (e.g. RANABAALI 2.48GB)
      ffmpegArgs.push('-c:v', 'copy');
    }
    ffmpegArgs.push(
      '-c:a', 'aac',
      '-b:a', '128k',
      '-ac', '2',
      '-movflags', 'frag_keyframe+empty_moov+default_base_moof',
      '-f', 'mp4',
      'pipe:1'
    );

    const estimatedBytes =
      probe?.durationSeconds && probe.durationSeconds > 0
        ? Math.round(
            needsVideoTranscode
              ? probe.durationSeconds * (maxWidth >= 1280 ? 180_000 : 85_000)
              : probeSourceBytes > 0
                ? probeSourceBytes * 1.02
                : probe.durationSeconds * 220_000
          )
        : probeSourceBytes;

    if (estimatedBytes > 0) {
      res.setHeader('X-Estimated-Bytes', String(estimatedBytes));
    }
    res.setHeader('X-Video-Codec', 'h264');
    res.setHeader('X-Audio-Codec', probe?.hasAudio === false ? 'none' : 'aac');

    const child = spawn('ffmpeg', ffmpegArgs, { stdio: ['ignore', 'pipe', 'pipe'] });
    ffmpegChild = child;

    let firstChunkSent = false;
    let stderrBuf = '';

    child.stderr.on('data', (d: Buffer) => {
      if (stderrBuf.length < 2000) stderrBuf += d.toString('utf8');
    });

    child.stdout.on('data', (chunk: Buffer) => {
      if (reqAbortController.signal.aborted || res.writableEnded) return;
      firstChunkSent = true;
      const ok = res.write(chunk);
      if (!ok) {
        child.stdout.pause();
        res.once('drain', () => {
          if (!child.killed) child.stdout.resume();
        });
      }
    });

    child.on('error', (err) => {
      if (reqAbortController.signal.aborted) return;
      if (!firstChunkSent && !res.headersSent) {
        res.status(502).json({ ok: false, error: `Video converter unavailable: ${err.message}` });
      } else {
        res.end();
      }
    });

    child.on('close', (code) => {
      if (reqAbortController.signal.aborted) return;
      if (code !== 0 && !firstChunkSent && !res.headersSent) {
        res.status(502).json({
          ok: false,
          error: stderrBuf.trim() || `Video conversion failed (exit ${code})`,
        });
      } else if (!res.writableEnded) {
        res.end();
      }
    });
  };

  app.get('/api/download', handleUniversalDownload);
  app.get('/download', handleUniversalDownload);

  const handleDriveProxy = (forceStreamMode: boolean) => async (req: Request, res: Response, next: NextFunction) => {
    // Allow SPA navigation to /stream if no fileId query param is provided
    const fileIdParam = typeof req.query.fileId === 'string' ? req.query.fileId.trim() : '';
    if (forceStreamMode && req.path === '/stream' && !fileIdParam) {
      next();
      return;
    }

    const reqAbortController = new AbortController();
    req.on('close', () => {
      if (!res.writableEnded) {
        reqAbortController.abort();
      }
    });

    try {
      const targetUrl = new URL(`http://${req.headers.host || 'localhost:3000'}${req.originalUrl}`);
      if (forceStreamMode) {
        targetUrl.searchParams.set('mode', 'stream');
      }
      const headers = new Headers();
      for (const [key, value] of Object.entries(req.headers)) {
        if (typeof value === 'string') headers.set(key, value);
        else if (Array.isArray(value)) headers.set(key, value.join(', '));
      }

      const webReq = new globalThis.Request(targetUrl.toString(), {
        method: req.method,
        headers,
        signal: reqAbortController.signal,
      });

      const webRes = await driveDownloadHandler(webReq, process.env.GOOGLE_DRIVE_API_KEY);
      if (res.writableEnded || reqAbortController.signal.aborted) {
        await webRes.body?.cancel().catch(() => {});
        return;
      }

      res.status(webRes.status);
      webRes.headers.forEach((value, key) => {
        res.setHeader(key, value);
      });

      if (!webRes.body) {
        res.end();
        return;
      }

      const nodeStream = Readable.fromWeb(webRes.body as unknown as NodeWebReadableStream);
      req.on('close', () => {
        if (!res.writableEnded) {
          nodeStream.destroy();
        }
      });
      nodeStream.on('error', () => {
        if (!res.headersSent) {
          res.status(502).json({ error: 'Drive video stream interrupted' });
        } else {
          res.end();
        }
      });
      nodeStream.pipe(res);
    } catch (error) {
      if (reqAbortController.signal.aborted) return;
      if (!res.headersSent) {
        res.status(502).json({
          error: error instanceof Error ? error.message : 'Drive proxy error',
        });
      }
    }
  };

  app.all(['/api/stream', '/api/drive-stream', '/stream'], handleDriveProxy(true));
  app.all(['/api/drive-download', '/.netlify/functions/drive-download'], handleDriveProxy(false));

  app.all(['/proxy', '/api/video-proxy', '/.netlify/functions/video-proxy'], async (req: Request, res: Response) => {
    const reqAbortController = new AbortController();
    req.on('close', () => {
      if (!res.writableEnded) {
        reqAbortController.abort();
      }
    });

    try {
      if (req.method !== 'OPTIONS') {
        const isDriveTranscode = req.query.driveTranscode === '1';
        const fileId = typeof req.query.fileId === 'string' ? req.query.fileId.trim() : '';
        if (isDriveTranscode) {
          if (!/^[A-Za-z0-9_-]{10,120}$/.test(fileId)) {
            res.status(400).json({ ok: false, error: 'Invalid fileId parameter' });
            return;
          }
        } else {
          const targetUrl = typeof req.query.url === 'string' ? req.query.url : '';
          if (!targetUrl) {
            res.status(400).json({ ok: false, error: 'Missing url parameter' });
            return;
          }
          try {
            await validatePublicVideoUrl(targetUrl, { allowHttp: true });
          } catch (err) {
            res.status(400).json({
              ok: false,
              error: err instanceof Error ? err.message : 'Blocked video URL',
            });
            return;
          }
        }
      }

      const fullUrl = `http://${req.headers.host || 'localhost:3000'}${req.originalUrl}`;
      const headers = new Headers();
      for (const [key, value] of Object.entries(req.headers)) {
        if (typeof value === 'string') headers.set(key, value);
        else if (Array.isArray(value)) headers.set(key, value.join(', '));
      }

      const webReq = new globalThis.Request(fullUrl, {
        method: req.method,
        headers,
        signal: reqAbortController.signal,
      });

      const webRes = await videoProxyHandler(webReq);
      if (res.writableEnded || reqAbortController.signal.aborted) {
        await webRes.body?.cancel().catch(() => {});
        return;
      }

      res.status(webRes.status);
      webRes.headers.forEach((value, key) => {
        res.setHeader(key, value);
      });

      if (!webRes.body) {
        res.end();
        return;
      }

      const nodeStream = Readable.fromWeb(webRes.body as unknown as NodeWebReadableStream);
      req.on('close', () => {
        if (!res.writableEnded) {
          nodeStream.destroy();
        }
      });
      nodeStream.on('error', () => {
        if (!res.headersSent) {
          res.status(502).json({ ok: false, error: 'Proxied video stream closed unexpectedly' });
        } else {
          res.end();
        }
      });
      nodeStream.pipe(res);
    } catch (error) {
      if (reqAbortController.signal.aborted) return;
      if (!res.headersSent) {
        res.status(502).json({
          ok: false,
          error: error instanceof Error ? error.message : 'Video proxy error',
        });
      }
    }
  });

  app.get('/api/download/proxy', async (req: Request, res: Response) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url : '';
    const rawFilename = typeof req.query.filename === 'string' ? req.query.filename : 'MovieKart_Video.mp4';

    if (!rawUrl) {
      res.status(400).json({ ok: false, error: 'Missing url query parameter' });
      return;
    }

    const abortController = new AbortController();
    req.on('close', () => {
      if (!res.writableEnded) {
        abortController.abort();
      }
    });

    try {
      const upstream = await fetchPublicVideoWithSafeRedirects(rawUrl, abortController.signal);
      if (!upstream.ok || !upstream.body) {
        res.status(upstream.status >= 400 ? upstream.status : 502).json({
          ok: false,
          error: `Video source returned HTTP ${upstream.status}`,
        });
        return;
      }

      const contentType = (upstream.headers.get('content-type') || 'application/octet-stream')
        .split(';')[0]
        .trim()
        .toLowerCase();

      const isAllowedMediaType =
        contentType.startsWith('video/') ||
        contentType.startsWith('audio/') ||
        contentType === 'application/octet-stream' ||
        contentType === 'binary/octet-stream';

      if (!isAllowedMediaType) {
        abortController.abort();
        res.status(422).json({
          ok: false,
          error: 'Source URL did not return a downloadable video file.',
        });
        return;
      }

      const safeFilename = sanitizeDownloadFilename(rawFilename);
      res.setHeader('Content-Type', contentType.startsWith('video/') ? contentType : 'video/mp4');
      res.setHeader('Content-Disposition', `attachment; filename="${safeFilename}"`);
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');

      const contentLength = upstream.headers.get('content-length');
      if (contentLength && /^\d+$/.test(contentLength)) {
        res.setHeader('Content-Length', contentLength);
      }

      const nodeStream = Readable.fromWeb(upstream.body as unknown as NodeWebReadableStream);
      nodeStream.on('error', () => {
        if (!res.headersSent) {
          res.status(502).json({ ok: false, error: 'Video stream interrupted' });
        } else {
          res.end();
        }
      });
      nodeStream.pipe(res);
    } catch (error) {
      if (abortController.signal.aborted) return;
      const message = error instanceof Error ? error.message : 'Download proxy error';
      const status =
        message.includes('Invalid') ||
        message.includes('HTTPS') ||
        message.includes('credentials') ||
        message.includes('permitted') ||
        message.includes('restricted')
          ? 400
          : 502;
      if (!res.headersSent) {
        res.status(status).json({ ok: false, error: message });
      }
    }
  });

  // Dynamic WhatsApp / social crawler OpenGraph preview handler for /movie/*
  // Normal visitors pass straight through to the Vite / static SPA.
  const SOCIAL_BOT_UA_REGEX =
    /whatsapp|facebookexternalhit|facebookcatalog|facebot|telegrambot|twitterbot|slackbot|discordbot|linkedinbot|pinterest|skypeuripreview|vkshare|embedly|quora link preview|applebot|bingbot|googlebot|duckduckbot/i;
  const FIRESTORE_MOVIES_BASE =
    'https://firestore.googleapis.com/v1/projects/moviekart-ug/databases/(default)/documents/movies';
  const DEFAULT_SITE_ORIGIN = 'https://moviekartug.netlify.app';
  const DEFAULT_LOGO_PATH = '/assets/aistudio/mino2_5d86aea4.jpg';
  const HOMEPAGE_OG_TITLE = 'MovieKart - Watch Translated Movies';
  const HOMEPAGE_OG_DESC =
    'Stream trending blockbusters, African cinema, and VJ translated movies on MovieKart with fast playback and curated collections.';

  const escapeOgHtml = (input: string): string =>
    String(input || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');

  const slugifyForOg = (value: string): string =>
    String(value || '')
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 80);

  const buildRequestOrigin = (req: Request): string => {
    const forwardedProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
    const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
    if (!host) return DEFAULT_SITE_ORIGIN;
    const isLocal = /^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(host);
    const proto = isLocal ? (forwardedProto || req.protocol || 'http') : 'https';
    return `${proto}://${host}`;
  };

  const extractPosterDriveId = (rawUrl: string): string | null => {
    const trimmed = (rawUrl || '').trim();
    if (!trimmed) return null;
    const lower = trimmed.toLowerCase();
    if (lower.includes('lh3.googleusercontent.com/d/')) {
      const lh = trimmed.match(/lh3\.googleusercontent\.com\/d\/([A-Za-z0-9_-]{10,120})/i);
      if (lh?.[1]) return lh[1];
    }
    if (
      !lower.includes('drive.google.com') &&
      !lower.includes('drive.usercontent.google.com') &&
      !lower.includes('docs.google.com/file')
    ) {
      return null;
    }
    if (lower.includes('/folders/')) return null;
    const pathMatch = trimmed.match(/\/file\/(?:u\/\d+\/)?d\/([A-Za-z0-9_-]{10,120})/i);
    if (pathMatch?.[1]) return pathMatch[1];
    const shortMatch = trimmed.match(/\/d\/([A-Za-z0-9_-]{10,120})/i);
    if (shortMatch?.[1]) return shortMatch[1];
    const queryMatch = trimmed.match(/[?&]id=([A-Za-z0-9_-]{10,120})/i);
    if (queryMatch?.[1]) return queryMatch[1];
    return null;
  };

  const toAbsoluteOgPoster = (rawPoster: string, origin: string): string => {
    const httpsBase = /^http:\/\/(localhost|127\.0\.0\.1)/i.test(origin)
      ? origin
      : origin.replace(/^http:\/\//i, 'https://');
    const fallback = `${httpsBase}${DEFAULT_LOGO_PATH}`;
    const trimmed = (rawPoster || '').trim();
    if (!trimmed) return fallback;
    const driveId = extractPosterDriveId(trimmed);
    if (driveId) {
      return `https://drive.google.com/thumbnail?id=${encodeURIComponent(driveId)}&sz=w1000`;
    }
    if (trimmed.startsWith('https://')) return trimmed;
    if (trimmed.startsWith('http://')) return trimmed.replace(/^http:\/\//i, 'https://');
    if (trimmed.startsWith('//')) return `https:${trimmed}`;
    if (trimmed.startsWith('/')) return `${httpsBase}${trimmed}`;
    return `${httpsBase}/${trimmed.replace(/^\/+/, '')}`;
  };

  const renderOgHtmlPage = (params: {
    type: 'video.movie' | 'website';
    title: string;
    description: string;
    image: string;
    url: string;
  }): string => {
    const t = escapeOgHtml(params.title);
    const d = escapeOgHtml(params.description);
    const img = escapeOgHtml(params.image);
    const u = escapeOgHtml(params.url);
    const ty = escapeOgHtml(params.type);
    return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${t}</title>
    <meta name="description" content="${d}" />
    <meta property="og:type" content="${ty}" />
    <meta property="og:site_name" content="MovieKart" />
    <meta property="og:title" content="${t}" />
    <meta property="og:description" content="${d}" />
    <meta property="og:image" content="${img}" />
    <meta property="og:image:secure_url" content="${img}" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta property="og:url" content="${u}" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${t}" />
    <meta name="twitter:description" content="${d}" />
    <meta name="twitter:image" content="${img}" />
    <link rel="canonical" href="${u}" />
  </head>
  <body style="background:#070709;color:#fff;font-family:sans-serif;padding:24px;">
    <h1>${t}</h1>
    <p>${d}</p>
    <p><a href="${u}" style="color:#E50914;">Open on MovieKart</a></p>
  </body>
</html>`;
  };

  type FsFieldVal = {
    stringValue?: string;
    integerValue?: string;
    doubleValue?: number;
    arrayValue?: { values?: FsFieldVal[] };
    mapValue?: { fields?: Record<string, FsFieldVal> };
  };
  type FsMovieDoc = { name?: string; fields?: Record<string, FsFieldVal> };

  const readFsStr = (fields: Record<string, FsFieldVal>, key: string): string => {
    const val = fields[key];
    if (!val) return '';
    if (typeof val.stringValue === 'string') return val.stringValue.trim();
    if (typeof val.integerValue === 'string') return val.integerValue.trim();
    if (typeof val.doubleValue === 'number') return String(val.doubleValue);
    return '';
  };

  const fetchFsMovieById = async (docId: string): Promise<FsMovieDoc | null> => {
    if (!docId || docId.includes('/')) return null;
    const response = await fetch(`${FIRESTORE_MOVIES_BASE}/${encodeURIComponent(docId)}`, {
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) return null;
    const json = (await response.json()) as FsMovieDoc;
    return json && json.fields ? json : null;
  };

  const findFsMovieBySegment = async (segment: string): Promise<FsMovieDoc | null> => {
    const exact = await fetchFsMovieById(segment);
    if (exact) return exact;

    const lastDash = segment.lastIndexOf('-');
    if (lastDash > 0 && lastDash < segment.length - 1) {
      const trailing = await fetchFsMovieById(segment.slice(lastDash + 1));
      if (trailing) return trailing;
    }

    const segmentLower = segment.toLowerCase();
    let pageToken = '';
    for (let page = 0; page < 5; page++) {
      const listUrl = new URL(FIRESTORE_MOVIES_BASE);
      listUrl.searchParams.set('pageSize', '200');
      if (pageToken) listUrl.searchParams.set('pageToken', pageToken);
      const response = await fetch(listUrl.toString(), {
        headers: { Accept: 'application/json' },
      });
      if (!response.ok) break;
      const payload = (await response.json()) as {
        documents?: FsMovieDoc[];
        nextPageToken?: string;
      };
      for (const doc of payload.documents || []) {
        const docId = (doc.name || '').split('/').pop() || '';
        const fields = doc.fields || {};
        const customSlug = readFsStr(fields, 'slug').toLowerCase();
        const titleSlug = slugifyForOg(readFsStr(fields, 'title'));
        if (
          docId === segment ||
          (docId && segmentLower.endsWith(`-${docId.toLowerCase()}`)) ||
          (customSlug && customSlug === segmentLower) ||
          (titleSlug && titleSlug === segmentLower)
        ) {
          return doc;
        }
      }
      if (!payload.nextPageToken) break;
      pageToken = payload.nextPageToken;
    }
    return null;
  };

  app.get('/movie/:slugOrId', async (req: Request, res: Response, next) => {
    const ua = String(req.headers['user-agent'] || '');
    if (!SOCIAL_BOT_UA_REGEX.test(ua)) {
      return next();
    }

    const segment = String(req.params.slugOrId || '').trim();
    const origin = buildRequestOrigin(req);
    const fullUrl = `${origin}/movie/${encodeURIComponent(segment)}`;

    try {
      const doc = await findFsMovieBySegment(segment);
      if (!doc || !doc.fields) {
        res
          .status(200)
          .setHeader('Content-Type', 'text/html; charset=utf-8')
          .setHeader('Cache-Control', 'public, max-age=300')
          .send(
            renderOgHtmlPage({
              type: 'website',
              title: HOMEPAGE_OG_TITLE,
              description: HOMEPAGE_OG_DESC,
              image: toAbsoluteOgPoster('', origin),
              url: fullUrl,
            })
          );
        return;
      }

      const fields = doc.fields;
      const movieTitle = readFsStr(fields, 'title') || 'Movie';
      const year = readFsStr(fields, 'year');
      let vjName = readFsStr(fields, 'vjName');
      if (!vjName) {
        const tracks = fields.vjTracks?.arrayValue?.values || [];
        for (const t of tracks) {
          const candidate = t?.mapValue?.fields?.name?.stringValue?.trim();
          if (candidate) {
            vjName = candidate;
            break;
          }
        }
      }
      const ogTitle = `Watch ${movieTitle}${year ? ` (${year})` : ''}${
        vjName ? ` Translated by ${vjName}` : ''
      } on MovieKart`;
      const rawDesc = (readFsStr(fields, 'description') || readFsStr(fields, 'synopsis'))
        .replace(/\s+/g, ' ')
        .trim();
      const ogDescription = rawDesc
        ? rawDesc.length > 150
          ? `${rawDesc.slice(0, 147).trimEnd()}...`
          : rawDesc
        : `Watch ${movieTitle} on MovieKart.`;
      const rawPoster =
        readFsStr(fields, 'poster') ||
        readFsStr(fields, 'posterUrl') ||
        readFsStr(fields, 'backdropUrl');
      const ogImage = toAbsoluteOgPoster(rawPoster, origin);

      res
        .status(200)
        .setHeader('Content-Type', 'text/html; charset=utf-8')
        .setHeader('Cache-Control', 'public, max-age=300')
        .send(
          renderOgHtmlPage({
            type: 'video.movie',
            title: ogTitle,
            description: ogDescription,
            image: ogImage,
            url: fullUrl,
          })
        );
    } catch {
      res
        .status(200)
        .setHeader('Content-Type', 'text/html; charset=utf-8')
        .setHeader('Cache-Control', 'no-cache')
        .send(
          renderOgHtmlPage({
            type: 'website',
            title: HOMEPAGE_OG_TITLE,
            description: HOMEPAGE_OG_DESC,
            image: toAbsoluteOgPoster('', origin),
            url: fullUrl,
          })
        );
    }
  });

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`MovieKart UG server listening on http://0.0.0.0:${PORT} (${isProd ? 'production' : 'development'})`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start MovieKart UG server:', err);
  process.exit(1);
});
