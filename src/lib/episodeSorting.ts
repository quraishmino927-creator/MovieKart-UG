import type { Episode, Season } from '../types';

export interface ParsedSeasonEpisode {
  seasonNumber: number | null;
  episodeNumber: number | null;
}

export interface SortableEpisodeLike {
  episodeNumber?: number;
  manualEpisodeNumber?: number;
  sourceFilename?: string;
  title?: string;
  seasonNumber?: number;
}

const VIDEO_EXT_REGEX = /\.(?:mp4|mkv|avi|mov|webm|m4v|flv|wmv|ts|mpg|mpeg|3gp)$/i;
const TECH_NOISE_REGEX =
  /\b(?:2160p|1440p|1080p|720p|540p|480p|360p|240p|4k|uhd|fhd|hd|sd|x264|x265|h\.?264|h\.?265|hevc|av1|xvid|divx|aac|ac3|eac3|dts|mp3|10bit|8bit|web-?dl|webrip|bluray|bdrip|dvdrip|hdtv|hdr|remux|repack|proper|extended|uncut)\b/gi;

/**
 * Pure natural sort comparator (e.g. "Episode 2" comes before "Episode 10").
 * Never uses Drive timestamps or creation dates.
 */
export function naturalCompareFilename(a: string, b: string): number {
  return (a || '').localeCompare(b || '', undefined, {
    numeric: true,
    sensitivity: 'base',
  });
}

function isLikelyYear(num: number): boolean {
  return num >= 1900 && num <= 2099;
}

function cleanFilenameForParsing(rawName: string): string {
  return (rawName || '')
    .trim()
    .replace(VIDEO_EXT_REGEX, '')
    .replace(TECH_NOISE_REGEX, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function toPositiveInt(raw: string | undefined): number | null {
  if (!raw) return null;
  const n = parseInt(raw, 10);
  if (!Number.isFinite(n) || n <= 0) return null;
  return n;
}

/**
 * Extracts Season and Episode numbers from a filename or title.
 * Supports:
 * - S01E01, S1E1, S01.E02, S1 E3, S01_E02, S01-E02, S01EP05
 * - Season 1 Episode 2, Season 01 - Ep 02, Season 2 E03, Season 1 Part 2
 * - 1x02, 02x11
 * - Ep 01, EP01, ep.1, Episode 1, Episode_02
 * - Part 1, Pt 2, Pt. 03
 * - Standalone E01 / [E08] / - E05 -
 * - Leading number prefix: "01 - Title", "1. Title", "02_Title"
 */
export function parseSeasonEpisodeFromFilename(rawName: string): ParsedSeasonEpisode {
  const cleaned = cleanFilenameForParsing(rawName);
  if (!cleaned) {
    return { seasonNumber: null, episodeNumber: null };
  }

  // 1. S01E01 / S1E1 / S01.E02 / S01_EP03 / S1 E4
  const sxeMatch = cleaned.match(/\bS(\d{1,2})[\s._-]*E(?:P)?[\s._-]*(\d{1,4})\b/i);
  if (sxeMatch) {
    return {
      seasonNumber: toPositiveInt(sxeMatch[1]),
      episodeNumber: toPositiveInt(sxeMatch[2]),
    };
  }

  let seasonNumber: number | null = null;
  let working = cleaned;

  // 2. Season 1 Episode 2 / Season 1 - Ep 02 / Season 02 E03 / Season 1 Part 2
  const seasonEpMatch = working.match(
    /\bSeason[\s._-]*(\d{1,2})(?:[\s._\-–—:|]+(?:Episode|Ep|Part|Pt|E)[\s._-]*(\d{1,4}))?\b/i
  );
  if (seasonEpMatch) {
    seasonNumber = toPositiveInt(seasonEpMatch[1]);
    const epFromSeason = toPositiveInt(seasonEpMatch[2]);
    if (epFromSeason !== null) {
      return { seasonNumber, episodeNumber: epFromSeason };
    }
    // Remove matched "Season N" so fallback patterns don't reuse season digits as episode #
    working = working.replace(seasonEpMatch[0], ' ').replace(/\s+/g, ' ').trim();
  } else {
    // Also detect standalone S01 / [S2] when no E## follows directly
    const seasonOnlyMatch = working.match(/(?:^|[\s._\-–—(\[])S(\d{1,2})(?=$|[\s._\-–—)\]])/i);
    if (seasonOnlyMatch) {
      seasonNumber = toPositiveInt(seasonOnlyMatch[1]);
      working = working.replace(seasonOnlyMatch[0], ' ').replace(/\s+/g, ' ').trim();
    }
  }

  // 3. 1x02 / 01x12
  const xMatch = working.match(/\b(\d{1,2})x(\d{1,4})\b/i);
  if (xMatch) {
    const sNum = toPositiveInt(xMatch[1]);
    const eNum = toPositiveInt(xMatch[2]);
    if (sNum !== null && sNum <= 50 && eNum !== null) {
      return {
        seasonNumber: seasonNumber ?? sNum,
        episodeNumber: eNum,
      };
    }
  }

  // 4. Ep 01 / EP01 / ep.1 / Episode 1 / Episode_02
  const epWordMatch = working.match(/\b(?:Episode|Ep)[\s._-]*(\d{1,4})\b/i);
  if (epWordMatch) {
    const eNum = toPositiveInt(epWordMatch[1]);
    if (eNum !== null) {
      return { seasonNumber, episodeNumber: eNum };
    }
  }

  // 5. Part 1 / Pt 2 / Pt. 03
  const partMatch = working.match(/\b(?:Part|Pt)[\s._-]*(\d{1,4})\b/i);
  if (partMatch) {
    const eNum = toPositiveInt(partMatch[1]);
    if (eNum !== null) {
      return { seasonNumber, episodeNumber: eNum };
    }
  }

  // 6. Standalone E01 / e1 / [E08] / - E05 -
  const eOnlyMatch = working.match(/(?:^|[\s._\-–—(\[])E(\d{1,4})(?=$|[\s._\-–—)\]])/i);
  if (eOnlyMatch) {
    const eNum = toPositiveInt(eOnlyMatch[1]);
    if (eNum !== null) {
      return { seasonNumber, episodeNumber: eNum };
    }
  }

  // 7. Leading number prefix: "01 - Title", "1. Title", "02_Title", "12 Title"
  const leadingMatch = working.match(/^[\s(\[]*(\d{1,4})(?=[\s._\-–—:.)\]]|$)/);
  if (leadingMatch) {
    const afterMatch = working.slice(leadingMatch[0].length);
    const num = toPositiveInt(leadingMatch[1]);
    const looksLikeUnit = /^(?:p|k|bit|fps|mb|gb|x)\b/i.test(afterMatch.trim());
    if (num !== null && !isLikelyYear(num) && !looksLikeUnit) {
      return { seasonNumber, episodeNumber: num };
    }
  }

  // 8. Trailing separator number: "Show Name - 03" or "Show Name 03"
  const trailingMatch = working.match(/(?:[\s._\-–—]+)(\d{1,3})$/);
  if (trailingMatch) {
    const num = toPositiveInt(trailingMatch[1]);
    if (num !== null && !isLikelyYear(num)) {
      return { seasonNumber, episodeNumber: num };
    }
  }

  return { seasonNumber, episodeNumber: null };
}

/**
 * Returns the authoritative manual override number if Admin set one.
 */
export function getManualEpisodeNumber(ep: SortableEpisodeLike): number | null {
  if (
    typeof ep.manualEpisodeNumber === 'number' &&
    Number.isFinite(ep.manualEpisodeNumber) &&
    ep.manualEpisodeNumber > 0
  ) {
    return Math.floor(ep.manualEpisodeNumber);
  }
  return null;
}

/**
 * Returns the effective Episode number used for sorting:
 * 1. Manual override set by Admin (ALWAYS wins over filename & Drive order)
 * 2. Parsed episode number from sourceFilename or title
 * 3. Stored episodeNumber fallback
 */
export function getEffectiveEpisodeNumber(ep: SortableEpisodeLike): number {
  const manual = getManualEpisodeNumber(ep);
  if (manual !== null) {
    return manual;
  }

  const label = (ep.sourceFilename || ep.title || '').trim();
  if (label) {
    const parsed = parseSeasonEpisodeFromFilename(label);
    if (parsed.episodeNumber !== null) {
      return parsed.episodeNumber;
    }
  }

  const stored = Number(ep.episodeNumber);
  if (Number.isFinite(stored) && stored > 0) {
    return Math.floor(stored);
  }
  return Number.MAX_SAFE_INTEGER;
}

/**
 * Returns the effective Season number for sorting.
 */
export function getEffectiveSeasonNumber(
  ep: SortableEpisodeLike,
  fallbackSeason = 1
): number {
  if (typeof ep.seasonNumber === 'number' && Number.isFinite(ep.seasonNumber) && ep.seasonNumber > 0) {
    return Math.floor(ep.seasonNumber);
  }
  // If Admin manually overrode the episode number inside a known season, keep it in that season
  if (getManualEpisodeNumber(ep) !== null) {
    return Math.max(1, Math.floor(fallbackSeason) || 1);
  }
  const label = (ep.sourceFilename || ep.title || '').trim();
  if (label) {
    const parsed = parseSeasonEpisodeFromFilename(label);
    if (parsed.seasonNumber !== null) {
      return parsed.seasonNumber;
    }
  }
  return Math.max(1, Math.floor(fallbackSeason) || 1);
}

/**
 * Global episode comparator:
 * Season ASC -> Episode ASC (manual override > parsed filename > stored episodeNumber) -> natural sort of filename/title ASC.
 * NEVER uses Drive createdTime / modifiedTime / createdAt.
 */
export function compareEpisodes(
  a: SortableEpisodeLike,
  b: SortableEpisodeLike,
  fallbackSeasonA = 1,
  fallbackSeasonB = 1
): number {
  const seasonA = getEffectiveSeasonNumber(a, fallbackSeasonA);
  const seasonB = getEffectiveSeasonNumber(b, fallbackSeasonB);
  if (seasonA !== seasonB) {
    return seasonA - seasonB;
  }

  const epA = getEffectiveEpisodeNumber(a);
  const epB = getEffectiveEpisodeNumber(b);
  if (epA !== epB) {
    return epA - epB;
  }

  const nameA = (a.sourceFilename || a.title || '').trim();
  const nameB = (b.sourceFilename || b.title || '').trim();
  return naturalCompareFilename(nameA, nameB);
}

/**
 * Compares raw Google Drive video files strictly by:
 * Season ASC -> Episode ASC -> natural filename sort ASC.
 * NEVER uses createdTime or modifiedTime.
 */
export function compareDriveFilesByName<T extends { name: string }>(a: T, b: T): number {
  const parsedA = parseSeasonEpisodeFromFilename(a.name);
  const parsedB = parseSeasonEpisodeFromFilename(b.name);

  // If either has a season number, sort season ASC (default season 1 when only one specifies a season)
  if (parsedA.seasonNumber !== null || parsedB.seasonNumber !== null) {
    const sA = parsedA.seasonNumber ?? 1;
    const sB = parsedB.seasonNumber ?? 1;
    if (sA !== sB) return sA - sB;
  }

  if (parsedA.episodeNumber !== null || parsedB.episodeNumber !== null) {
    const eA = parsedA.episodeNumber ?? Number.MAX_SAFE_INTEGER;
    const eB = parsedB.episodeNumber ?? Number.MAX_SAFE_INTEGER;
    if (eA !== eB) return eA - eB;
  }

  return naturalCompareFilename(a.name, b.name);
}

export function sortEpisodesList(episodes: Episode[], seasonNumber = 1): Episode[] {
  return [...(episodes || [])].sort((a, b) =>
    compareEpisodes(a, b, seasonNumber, seasonNumber)
  );
}

export function sortSeasonsAndEpisodes(seasons: Season[]): Season[] {
  return [...(seasons || [])]
    .map((s) => {
      const normalizedSeasonNum = Math.max(1, Number(s.seasonNumber) || 1);
      return {
        ...s,
        seasonNumber: normalizedSeasonNum,
        episodes: sortEpisodesList(s.episodes || [], normalizedSeasonNum),
      };
    })
    .sort((a, b) => a.seasonNumber - b.seasonNumber);
}
