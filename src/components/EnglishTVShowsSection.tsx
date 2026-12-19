import React from 'react';
import {
  EnglishGenre,
  EnglishShortGenreFilter,
  TV_SHOW_GENRE_ROWS,
  TVShow,
} from '../types';
import { TVShowCard } from './TVShowCard';

export function isEnglishOriginalTVShow(show: TVShow): boolean {
  return show.language === 'English Original';
}

export function resolveTVShowEnglishGenre(show: TVShow): EnglishGenre {
  if (show.englishGenre) {
    const valid = TV_SHOW_GENRE_ROWS.some((row) => row.value === show.englishGenre);
    if (valid) return show.englishGenre;
  }
  switch (show.genre) {
    case 'Comedy':
      return 'Comedy';
    case 'Drama':
      return 'Drama/Romance';
    case 'Thriller':
      return 'Horror/Thriller';
    case 'Animation':
      return 'Family/Animation';
    case 'Sci-Fi':
      return 'Sci-Fi/Adventure';
    default:
      return 'Action';
  }
}

export function tvShowMatchesEnglishShortGenre(
  show: TVShow,
  filter: EnglishShortGenreFilter
): boolean {
  if (filter === 'All') return true;
  if (isEnglishOriginalTVShow(show)) {
    const eg = resolveTVShowEnglishGenre(show);
    if (filter === 'Action') return eg === 'Action';
    if (filter === 'Comedy') return eg === 'Comedy';
    if (filter === 'Drama') return eg === 'Drama/Romance';
    if (filter === 'Horror') return eg === 'Horror/Thriller';
    if (filter === 'Family') return eg === 'Family/Animation';
    if (filter === 'Sci-Fi') return eg === 'Sci-Fi/Adventure';
  }
  if (filter === 'Action') return show.genre === 'Action';
  if (filter === 'Comedy') return show.genre === 'Comedy';
  if (filter === 'Drama') return show.genre === 'Drama';
  if (filter === 'Horror') return show.genre === 'Thriller';
  if (filter === 'Family') return show.genre === 'Animation';
  if (filter === 'Sci-Fi') return show.genre === 'Sci-Fi';
  return true;
}

interface EnglishTVShowsSectionProps {
  tvShows: TVShow[];
}

export const EnglishTVShowsSection: React.FC<EnglishTVShowsSectionProps> = ({ tvShows }) => {
  const englishShows = tvShows.filter(isEnglishOriginalTVShow);

  if (englishShows.length === 0) {
    return null;
  }

  return (
    <section
      aria-label="English TV Shows - Series in English"
      className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6"
    >
      {/* Section Header */}
      <div className="flex items-end justify-between border-b border-white/5 pb-3">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="text-xl sm:text-2xl font-extrabold text-white font-['Outfit'] tracking-tight">
              📺 ENGLISH TV SHOWS - Series in English
            </h2>
            <span className="text-xs font-bold text-red-500 bg-red-950/40 border border-red-800/30 px-2 py-0.5 rounded-full">
              {englishShows.length}
            </span>
          </div>
          <p className="text-xs sm:text-sm text-gray-400 mt-1">
            Original English Audio - No VJ
          </p>
        </div>
      </div>

      {/* Browse by Genre Horizontal Rows (only English Original TV Shows) */}
      <div className="space-y-6">
        {TV_SHOW_GENRE_ROWS.map((row) => {
          const rowShows = englishShows.filter(
            (s) => resolveTVShowEnglishGenre(s) === row.value
          );
          if (rowShows.length === 0) return null;

          return (
            <div key={row.value} className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <h3 className="text-base sm:text-lg font-extrabold text-white font-['Outfit'] tracking-tight">
                    {row.label}
                  </h3>
                  <span className="text-[11px] font-bold text-red-400 bg-red-950/40 border border-red-800/30 px-2 py-0.5 rounded-full">
                    {rowShows.length}
                  </span>
                </div>
              </div>

              <div className="flex items-stretch gap-3 sm:gap-4 overflow-x-auto no-scrollbar pb-2">
                {rowShows.map((show) => (
                  <div
                    key={show.id}
                    className="w-[165px] sm:w-[190px] md:w-[205px] shrink-0 flex flex-col"
                  >
                    <TVShowCard show={show} />
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
};
