import React from 'react';
import {
  ENGLISH_GENRE_ROWS,
  EnglishGenre,
  EnglishShortGenreFilter,
  Movie,
} from '../types';
import { MovieCard } from './MovieCard';

export function isEnglishOriginalMovie(movie: Movie): boolean {
  return movie.language === 'English Original';
}

export function resolveMovieEnglishGenre(movie: Movie): EnglishGenre {
  if (movie.englishGenre) {
    const valid = ENGLISH_GENRE_ROWS.some((row) => row.value === movie.englishGenre);
    if (valid) return movie.englishGenre;
  }
  switch (movie.genre) {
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

export function movieMatchesEnglishShortGenre(
  movie: Movie,
  filter: EnglishShortGenreFilter
): boolean {
  if (filter === 'All') return true;
  if (isEnglishOriginalMovie(movie)) {
    const eg = resolveMovieEnglishGenre(movie);
    if (filter === 'Action') return eg === 'Action';
    if (filter === 'Comedy') return eg === 'Comedy';
    if (filter === 'Drama') return eg === 'Drama/Romance';
    if (filter === 'Horror') return eg === 'Horror/Thriller';
    if (filter === 'Family') return eg === 'Family/Animation';
    if (filter === 'Sci-Fi') return eg === 'Sci-Fi/Adventure';
  }
  if (filter === 'Action') return movie.genre === 'Action';
  if (filter === 'Comedy') return movie.genre === 'Comedy';
  if (filter === 'Drama') return movie.genre === 'Drama';
  if (filter === 'Horror') return movie.genre === 'Thriller';
  if (filter === 'Family') return movie.genre === 'Animation';
  if (filter === 'Sci-Fi') return movie.genre === 'Sci-Fi';
  return true;
}

interface EnglishMoviesSectionProps {
  movies: Movie[];
}

export const EnglishMoviesSection: React.FC<EnglishMoviesSectionProps> = ({ movies }) => {
  const englishMovies = movies.filter(isEnglishOriginalMovie);

  if (englishMovies.length === 0) {
    return null;
  }

  return (
    <section
      aria-label="English Movies - Original Hollywood"
      className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6"
    >
      {/* Section Header */}
      <div className="flex items-end justify-between border-b border-white/5 pb-3">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="text-xl sm:text-2xl font-extrabold text-white font-['Outfit'] tracking-tight">
              🎬 ENGLISH MOVIES - Original Hollywood
            </h2>
            <span className="text-xs font-bold text-red-500 bg-red-950/40 border border-red-800/30 px-2 py-0.5 rounded-full">
              {englishMovies.length}
            </span>
          </div>
          <p className="text-xs sm:text-sm text-gray-400 mt-1">
            Browse Original Hollywood movies by genre
          </p>
        </div>
      </div>

      {/* Browse by Genre Horizontal Rows (only English Original movies) */}
      <div className="space-y-6">
        {ENGLISH_GENRE_ROWS.map((row) => {
          const rowMovies = englishMovies.filter(
            (m) => resolveMovieEnglishGenre(m) === row.value
          );
          if (rowMovies.length === 0) return null;

          return (
            <div key={row.value} className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <h3 className="text-base sm:text-lg font-extrabold text-white font-['Outfit'] tracking-tight">
                    {row.label}
                  </h3>
                  <span className="text-[11px] font-bold text-red-400 bg-red-950/40 border border-red-800/30 px-2 py-0.5 rounded-full">
                    {rowMovies.length}
                  </span>
                </div>
              </div>

              <div className="flex items-stretch gap-3 sm:gap-4 overflow-x-auto no-scrollbar pb-2">
                {rowMovies.map((movie) => (
                  <div
                    key={movie.id}
                    className="w-[165px] sm:w-[190px] md:w-[205px] shrink-0 flex flex-col"
                  >
                    <MovieCard movie={movie} />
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
