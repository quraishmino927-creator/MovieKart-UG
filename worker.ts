/**
 * Cloudflare Worker Entry (moviekart-ug.quraishmino927.workers.dev)
 *
 * - /api/video-proxy and /.netlify/functions/video-proxy:
 *   Streams HTTP mixed-content video URLs via true 206 Partial Content Range passthrough
 *   without buffering or downloading the whole file.
 * - /api/drive-download and /.netlify/functions/drive-download:
 *   Used only for offline Drive saves (HTTPS Drive/Firebase links play DIRECT in <video>).
 * - /api/health: health check.
 * - All other routes fall through to Cloudflare Static Assets (SPA dist/).
 */
import videoProxyHandler from './netlify/functions/video-proxy.mts';
import driveDownloadHandler from './netlify/functions/drive-download.mts';

interface AssetsBinding {
  fetch(request: Request): Promise<Response>;
}

export interface Env {
  ASSETS?: AssetsBinding;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const pathname = url.pathname;

    if (pathname === '/api/health') {
      return new Response(
        JSON.stringify({ ok: true, service: 'MovieKart UG Worker', host: url.host }),
        {
          status: 200,
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store',
          },
        }
      );
    }

    if (pathname === '/api/video-proxy' || pathname === '/.netlify/functions/video-proxy') {
      return videoProxyHandler(request);
    }

    if (pathname === '/api/drive-download' || pathname === '/.netlify/functions/drive-download') {
      return driveDownloadHandler(request);
    }

    if (env?.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response('Not Found', { status: 404 });
  },
};
