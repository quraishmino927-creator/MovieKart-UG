import { toGoogleDriveThumbnailUrl } from './offlineDownloads';

export const DEFAULT_SITE_ORIGIN = 'https://moviekartug.netlify.app';
export const DEFAULT_OG_IMAGE_PATH = '/assets/aistudio/mino2_5d86aea4.jpg';
export const HOMEPAGE_OG_TITLE = 'MovieKart - Watch Translated Movies';
export const HOMEPAGE_OG_DESCRIPTION =
  'Stream trending blockbusters, African cinema, and VJ translated movies on MovieKart with fast playback and curated collections.';

export interface ShareableMovie {
  id: string;
  slug?: string;
  title?: string;
  year?: number | string;
  vjName?: string;
  vjTracks?: Array<{ name?: string }>;
  description?: string;
  synopsis?: string;
  poster?: string;
  posterUrl?: string;
  backdropUrl?: string;
}

/**
 * Converts a movie title into a clean URL-safe slug (e.g. "The Hunger Games" -> "the-hunger-games").
 */
export function slugifyMovieTitle(title: string): string {
  return (title || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

/**
 * Returns the relative share path for a movie:
 * - /movie/movie-name-id when a slug or title is available
 * - /movie/MOVIE_ID otherwise
 */
export function getMovieSharePath(movie: Pick<ShareableMovie, 'id' | 'slug' | 'title'>): string {
  const cleanId = String(movie.id || '').trim();
  const explicitSlug = String(movie.slug || '').trim();
  if (explicitSlug) {
    const normalizedSlug = slugifyMovieTitle(explicitSlug);
    if (normalizedSlug) {
      return normalizedSlug.endsWith(cleanId.toLowerCase())
        ? `/movie/${encodeURIComponent(explicitSlug)}`
        : `/movie/${encodeURIComponent(`${normalizedSlug}-${cleanId}`)}`;
    }
  }
  const titleSlug = slugifyMovieTitle(String(movie.title || ''));
  if (titleSlug && cleanId) {
    return `/movie/${encodeURIComponent(`${titleSlug}-${cleanId}`)}`;
  }
  return `/movie/${encodeURIComponent(cleanId)}`;
}

/**
 * Builds the full absolute share URL for a movie.
 */
export function getMovieShareUrl(
  movie: Pick<ShareableMovie, 'id' | 'slug' | 'title'>,
  originOverride?: string
): string {
  const rawOrigin =
    originOverride ||
    (typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : DEFAULT_SITE_ORIGIN);
  const cleanOrigin = rawOrigin.replace(/\/+$/, '');
  return `${cleanOrigin}${getMovieSharePath(movie)}`;
}

/**
 * Extracts the movie route segment from a pathname like /movie/12345 or /movie/the-hunger-games-12345.
 */
export function extractMovieSlugOrIdFromPath(pathname: string): string | null {
  const match = (pathname || '').match(/^\/movie\/([^/?#]+)\/?$/i);
  if (!match || !match[1]) return null;
  try {
    return decodeURIComponent(match[1]).trim() || null;
  } catch {
    return match[1].trim() || null;
  }
}

/**
 * Finds a movie in the loaded catalog matching a /movie/:slugOrId route segment.
 * Supports raw ID (/movie/ID), slug-id (/movie/movie-name-ID), and custom slug fields.
 */
export function findMovieBySlugOrId<T extends ShareableMovie>(
  movies: T[],
  slugOrId: string
): T | null {
  const target = (slugOrId || '').trim();
  if (!target || !movies.length) return null;
  const targetLower = target.toLowerCase();

  // 1. Exact ID or custom slug match
  const exact = movies.find(
    (m) => m.id === target || (m.slug && m.slug.toLowerCase() === targetLower)
  );
  if (exact) return exact;

  // 2. Match /movie/movie-name-MOVIE_ID by trailing "-<id>"
  const suffixMatch = movies.find(
    (m) => m.id && targetLower.endsWith(`-${m.id.toLowerCase()}`)
  );
  if (suffixMatch) return suffixMatch;

  // 3. Fallback: match by generated title slug
  const titleMatch = movies.find(
    (m) => m.title && slugifyMovieTitle(m.title) === targetLower
  );
  return titleMatch || null;
}

/**
 * Extracts the display VJ name from a movie record.
 */
export function getMovieVjName(movie: Pick<ShareableMovie, 'vjName' | 'vjTracks'>): string {
  const direct = (movie.vjName || '').trim();
  if (direct) return direct;
  const fromTracks = (movie.vjTracks || [])
    .map((t) => (t?.name || '').trim())
    .find(Boolean);
  return fromTracks || '';
}

/**
 * Formats the exact OpenGraph / WhatsApp preview title:
 * Watch [Movie Title] ([Year]) Translated by [VJ Name] on MovieKart
 */
export function formatMovieShareTitle(movie: ShareableMovie): string {
  const title = (movie.title || 'Movie').trim();
  const year = movie.year !== undefined && movie.year !== null ? String(movie.year).trim() : '';
  const vjName = getMovieVjName(movie);
  const yearPart = year ? ` (${year})` : '';
  const vjPart = vjName ? ` Translated by ${vjName}` : '';
  return `Watch ${title}${yearPart}${vjPart} on MovieKart`;
}

/**
 * Formats the movie description truncated cleanly to the first 150 characters.
 */
export function formatMovieShareDescription(movie: ShareableMovie): string {
  const raw = String(movie.description || movie.synopsis || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!raw) {
    const title = (movie.title || 'this movie').trim();
    return `Watch ${title} on MovieKart.`;
  }
  return raw.length > 150 ? `${raw.slice(0, 147).trimEnd()}...` : raw;
}

/**
 * Ensures poster / OG image URL is always an absolute https:// URL (falling back to MovieKart logo).
 * Google Drive sharing links are converted to https://drive.google.com/thumbnail?id=FILE_ID&sz=w1000.
 */
export function resolveAbsoluteOgImageUrl(rawPoster: string | undefined, origin?: string): string {
  const baseOrigin = normalizeHttpsOrigin(origin || DEFAULT_SITE_ORIGIN);
  const fallback = `${baseOrigin}${DEFAULT_OG_IMAGE_PATH}`;
  const trimmed = toGoogleDriveThumbnailUrl(rawPoster);
  if (!trimmed) return fallback;
  if (trimmed.startsWith('https://')) return trimmed;
  if (trimmed.startsWith('http://')) {
    return trimmed.replace(/^http:\/\//i, 'https://');
  }
  if (trimmed.startsWith('//')) {
    return `https:${trimmed}`;
  }
  if (trimmed.startsWith('/')) {
    return `${baseOrigin}${trimmed}`;
  }
  return `${baseOrigin}/${trimmed.replace(/^\/+/, '')}`;
}

export function normalizeHttpsOrigin(origin: string): string {
  const clean = (origin || DEFAULT_SITE_ORIGIN).trim().replace(/\/+$/, '');
  if (!clean) return DEFAULT_SITE_ORIGIN;
  if (/^https:\/\//i.test(clean)) return clean;
  if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(clean)) {
    return clean;
  }
  if (/^http:\/\//i.test(clean)) {
    return clean.replace(/^http:\/\//i, 'https://');
  }
  return `https://${clean}`;
}
