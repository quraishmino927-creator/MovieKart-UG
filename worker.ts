/**
 * Cloudflare Worker Entry (moviekart-ug.quraishmino927.workers.dev)
 *
 * - /api/stream?fileId=FILE_ID (and /stream?fileId=FILE_ID, /api/drive-stream?fileId=FILE_ID):
 *   Streams Google Drive video files inline with Range/206 support for our Plyr HTML5 player.
 *   Automatically attaches env.GOOGLE_DRIVE_API_KEY server-side (with confirm-token fallback).
 * - /proxy?url=ENCODED_VIDEO_URL (and /api/video-proxy, /.netlify/functions/video-proxy):
 *   Proxies external video URLs (Telegram, Firebase Storage, HTTP/HTTPS) with 302 redirects,
 *   206 Partial Content Range passthrough, CORS headers, and 502 JSON on HTML/403/404.
 * - /api/download, /api/drive-download, /.netlify/functions/drive-download:
 *   Used for offline Drive saves.
 * - /api/health: health check.
 * - All other routes (/, /admin, etc.) serve the MovieKart SPA via Cloudflare Static Assets.
 */
import videoProxyHandler from './netlify/functions/video-proxy.mts';
import driveDownloadHandler from './netlify/functions/drive-download.mts';

interface AssetsBinding {
  fetch(request: Request): Promise<Response>;
}

export interface Env {
  ASSETS?: AssetsBinding;
  GOOGLE_DRIVE_API_KEY?: string;
}

function withStreamMode(request: Request): Request {
  const url = new URL(request.url);
  if (url.searchParams.get('mode') === 'stream') {
    return request;
  }
  url.searchParams.set('mode', 'stream');
  return new Request(url.toString(), {
    method: request.method,
    headers: request.headers,
    signal: request.signal,
  });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const pathname = url.pathname;

    if (pathname === '/api/health') {
      return new Response(
        JSON.stringify({
          ok: true,
          service: 'MovieKart UG Worker',
          host: url.host,
          hasDriveApiKey: Boolean(env?.GOOGLE_DRIVE_API_KEY && env.GOOGLE_DRIVE_API_KEY.trim()),
        }),
        {
          status: 200,
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store',
          },
        }
      );
    }

    if (
      pathname === '/api/stream' ||
      pathname === '/api/drive-stream' ||
      (pathname === '/stream' && url.searchParams.has('fileId'))
    ) {
      return driveDownloadHandler(withStreamMode(request), env?.GOOGLE_DRIVE_API_KEY);
    }

    if (
      pathname === '/proxy' ||
      pathname === '/api/video-proxy' ||
      pathname === '/.netlify/functions/video-proxy'
    ) {
      return videoProxyHandler(request);
    }

    if (
      pathname === '/api/download' ||
      pathname === '/api/drive-download' ||
      pathname === '/.netlify/functions/drive-download' ||
      (pathname === '/download' && url.searchParams.has('fileId'))
    ) {
      return driveDownloadHandler(request, env?.GOOGLE_DRIVE_API_KEY);
    }

    if (env?.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response('Not Found', { status: 404 });
  },
};
