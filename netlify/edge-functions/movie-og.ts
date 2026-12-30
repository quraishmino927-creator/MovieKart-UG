// Netlify Edge Function: serves dynamic OpenGraph / Twitter Card HTML for social crawlers
// on /movie/* while passing normal visitors straight through to the MovieKart SPA.

const FIREBASE_PROJECT_ID = 'moviekart-ug';
const FIRESTORE_BASE_URL = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents`;
const DEFAULT_SITE_ORIGIN = 'https://moviekartug.netlify.app';
const DEFAULT_LOGO_PATH = '/assets/aistudio/mino2_5d86aea4.jpg';
const HOMEPAGE_TITLE = 'MovieKart - Watch Translated Movies';
const HOMEPAGE_DESCRIPTION =
  'Stream trending blockbusters, African cinema, and VJ translated movies on MovieKart with fast playback and curated collections.';

const SOCIAL_BOT_UA_REGEX =
  /whatsapp|facebookexternalhit|facebookcatalog|facebot|telegrambot|twitterbot|slackbot|discordbot|linkedinbot|pinterest|skypeuripreview|vkshare|embedly|quora link preview|applebot|bingbot|googlebot|duckduckbot/i;

interface FirestoreValue {
  stringValue?: string;
  integerValue?: string;
  doubleValue?: number;
  arrayValue?: { values?: FirestoreValue[] };
  mapValue?: { fields?: Record<string, FirestoreValue> };
}

interface FirestoreDoc {
  name?: string;
  fields?: Record<string, FirestoreValue>;
}

function escapeHtml(input: string): string {
  return String(input || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function slugify(value: string): string {
  return String(value || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

function getHttpsOrigin(requestUrl: URL): string {
  const host = requestUrl.host;
  if (/^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(host)) {
    return `${requestUrl.protocol}//${host}`;
  }
  return `https://${host || new URL(DEFAULT_SITE_ORIGIN).host}`;
}

function extractDriveFileId(rawUrl: string): string | null {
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
}

function toAbsoluteHttpsPoster(rawPoster: string, origin: string): string {
  const fallback = `${origin}${DEFAULT_LOGO_PATH}`;
  const trimmed = (rawPoster || '').trim();
  if (!trimmed) return fallback;
  const driveId = extractDriveFileId(trimmed);
  if (driveId) {
    return `https://drive.google.com/thumbnail?id=${encodeURIComponent(driveId)}&sz=w1000`;
  }
  if (trimmed.startsWith('https://')) return trimmed;
  if (trimmed.startsWith('http://')) return trimmed.replace(/^http:\/\//i, 'https://');
  if (trimmed.startsWith('//')) return `https:${trimmed}`;
  if (trimmed.startsWith('/')) return `${origin}${trimmed}`;
  return `${origin}/${trimmed.replace(/^\/+/, '')}`;
}

function readStringField(fields: Record<string, FirestoreValue>, key: string): string {
  const val = fields[key];
  if (!val) return '';
  if (typeof val.stringValue === 'string') return val.stringValue.trim();
  if (typeof val.integerValue === 'string') return val.integerValue.trim();
  if (typeof val.doubleValue === 'number') return String(val.doubleValue);
  return '';
}

function readVjName(fields: Record<string, FirestoreValue>): string {
  const direct = readStringField(fields, 'vjName');
  if (direct) return direct;
  const tracks = fields.vjTracks?.arrayValue?.values || [];
  for (const item of tracks) {
    const name = item?.mapValue?.fields?.name?.stringValue?.trim();
    if (name) return name;
  }
  return '';
}

function extractMovieSegment(pathname: string): string | null {
  const match = pathname.match(/^\/movie\/([^/?#]+)\/?$/i);
  if (!match || !match[1]) return null;
  try {
    return decodeURIComponent(match[1]).trim() || null;
  } catch {
    return match[1].trim() || null;
  }
}

async function fetchMovieDocById(docId: string): Promise<FirestoreDoc | null> {
  if (!docId || docId.includes('/')) return null;
  const res = await fetch(`${FIRESTORE_BASE_URL}/movies/${encodeURIComponent(docId)}`, {
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) return null;
  const data = (await res.json()) as FirestoreDoc;
  return data && data.fields ? data : null;
}

async function findMovieDoc(segment: string): Promise<FirestoreDoc | null> {
  // 1. Direct ID lookup (/movie/MOVIE_ID)
  const exactDoc = await fetchMovieDocById(segment);
  if (exactDoc) return exactDoc;

  // 2. Trailing ID lookup for /movie/movie-name-ID
  const lastDash = segment.lastIndexOf('-');
  if (lastDash > 0 && lastDash < segment.length - 1) {
    const trailingId = segment.slice(lastDash + 1);
    const trailingDoc = await fetchMovieDocById(trailingId);
    if (trailingDoc) return trailingDoc;
  }

  // 3. Fallback scan for custom slugs, hyphenated IDs, or title slugs
  const segmentLower = segment.toLowerCase();
  let pageToken = '';
  for (let page = 0; page < 5; page++) {
    const listUrl = new URL(`${FIRESTORE_BASE_URL}/movies`);
    listUrl.searchParams.set('pageSize', '200');
    if (pageToken) listUrl.searchParams.set('pageToken', pageToken);

    const res = await fetch(listUrl.toString(), {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) break;
    const payload = (await res.json()) as {
      documents?: FirestoreDoc[];
      nextPageToken?: string;
    };
    const docs = payload.documents || [];
    for (const doc of docs) {
      const docId = (doc.name || '').split('/').pop() || '';
      const fields = doc.fields || {};
      const customSlug = readStringField(fields, 'slug').toLowerCase();
      const titleSlug = slugify(readStringField(fields, 'title'));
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
}

function buildOgHtml(params: {
  type: 'video.movie' | 'website';
  title: string;
  description: string;
  image: string;
  url: string;
}): string {
  const safeTitle = escapeHtml(params.title);
  const safeDesc = escapeHtml(params.description);
  const safeImage = escapeHtml(params.image);
  const safeUrl = escapeHtml(params.url);
  const safeType = escapeHtml(params.type);

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${safeTitle}</title>
    <meta name="description" content="${safeDesc}" />
    <meta property="og:type" content="${safeType}" />
    <meta property="og:site_name" content="MovieKart" />
    <meta property="og:title" content="${safeTitle}" />
    <meta property="og:description" content="${safeDesc}" />
    <meta property="og:image" content="${safeImage}" />
    <meta property="og:image:secure_url" content="${safeImage}" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta property="og:url" content="${safeUrl}" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${safeTitle}" />
    <meta name="twitter:description" content="${safeDesc}" />
    <meta name="twitter:image" content="${safeImage}" />
    <link rel="canonical" href="${safeUrl}" />
  </head>
  <body style="background:#070709;color:#fff;font-family:sans-serif;padding:24px;">
    <h1>${safeTitle}</h1>
    <p>${safeDesc}</p>
    <p><a href="${safeUrl}" style="color:#E50914;">Open on MovieKart</a></p>
  </body>
</html>`;
}

export default async function handler(
  request: Request,
  context: { next: () => Promise<Response> }
): Promise<Response> {
  const userAgent = request.headers.get('user-agent') || '';
  const isSocialBot = SOCIAL_BOT_UA_REGEX.test(userAgent);

  // Normal visitors always receive the standard MovieKart SPA with no redirect.
  if (!isSocialBot) {
    return context.next();
  }

  const requestUrl = new URL(request.url);
  const origin = getHttpsOrigin(requestUrl);
  const segment = extractMovieSegment(requestUrl.pathname);

  if (!segment) {
    return context.next();
  }

  try {
    const doc = await findMovieDoc(segment);
    if (!doc || !doc.fields) {
      const html = buildOgHtml({
        type: 'website',
        title: HOMEPAGE_TITLE,
        description: HOMEPAGE_DESCRIPTION,
        image: `${origin}${DEFAULT_LOGO_PATH}`,
        url: `${origin}${requestUrl.pathname}`,
      });
      return new Response(html, {
        status: 200,
        headers: {
          'content-type': 'text/html; charset=utf-8',
          'cache-control': 'public, max-age=300, s-maxage=300',
        },
      });
    }

    const fields = doc.fields;
    const movieTitle = readStringField(fields, 'title') || 'Movie';
    const year = readStringField(fields, 'year');
    const vjName = readVjName(fields);
    const yearPart = year ? ` (${year})` : '';
    const vjPart = vjName ? ` Translated by ${vjName}` : '';
    const ogTitle = `Watch ${movieTitle}${yearPart}${vjPart} on MovieKart`;

    const rawDesc = (readStringField(fields, 'description') || readStringField(fields, 'synopsis'))
      .replace(/\s+/g, ' ')
      .trim();
    const ogDescription = rawDesc
      ? rawDesc.length > 150
        ? `${rawDesc.slice(0, 147).trimEnd()}...`
        : rawDesc
      : `Watch ${movieTitle} on MovieKart.`;

    const rawPoster =
      readStringField(fields, 'poster') ||
      readStringField(fields, 'posterUrl') ||
      readStringField(fields, 'backdropUrl');
    const ogImage = toAbsoluteHttpsPoster(rawPoster, origin);
    const ogUrl = `${origin}${requestUrl.pathname}`;

    const html = buildOgHtml({
      type: 'video.movie',
      title: ogTitle,
      description: ogDescription,
      image: ogImage,
      url: ogUrl,
    });

    return new Response(html, {
      status: 200,
      headers: {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'public, max-age=300, s-maxage=600',
      },
    });
  } catch {
    const html = buildOgHtml({
      type: 'website',
      title: HOMEPAGE_TITLE,
      description: HOMEPAGE_DESCRIPTION,
      image: `${origin}${DEFAULT_LOGO_PATH}`,
      url: `${origin}${requestUrl.pathname}`,
    });
    return new Response(html, {
      status: 200,
      headers: {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'no-cache',
      },
    });
  }
}

export const config = {
  path: '/movie/*',
};
