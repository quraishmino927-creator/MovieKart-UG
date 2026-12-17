import React from 'react';
import { useMovieContext } from '../context/MovieContext';
import { MovieBoxShowcase } from './MovieBoxShowcase';
import { Tv, Loader2 } from 'lucide-react';

export const TVShowsSection: React.FC = () => {
  const { tvShows, tvShowsLoading, movies, moviesLoading } = useMovieContext();

  const hasTVPageItems =
    tvShows.some((s) => !s.showOn || s.showOn === 'TV Shows' || s.showOn === 'Both') ||
    movies.some((m) => m.showOn === 'TV Shows' || m.showOn === 'Both');

  if (tvShowsLoading && moviesLoading) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-28 flex flex-col items-center justify-center text-center">
        <div className="w-16 h-16 rounded-2xl bg-red-600/15 border border-red-500/30 flex items-center justify-center mb-4">
          <Loader2 className="w-8 h-8 text-red-500 animate-spin" />
        </div>
        <h2 className="text-lg sm:text-xl font-extrabold text-white font-['Outfit']">
          Loading TV Shows...
        </h2>
        <p className="text-xs sm:text-sm text-gray-400 mt-1">
          Connecting live to Firestore catalog
        </p>
      </div>
    );
  }

  if (!hasTVPageItems && tvShows.length === 0) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-24 text-center">
        <div className="p-8 sm:p-12 rounded-3xl bg-[#0e0e14] border border-white/10 shadow-2xl space-y-4">
          <div className="w-16 h-16 mx-auto rounded-2xl bg-red-600/15 border border-red-500/30 flex items-center justify-center text-red-500">
            <Tv className="w-8 h-8" />
          </div>
          <h2 className="text-2xl sm:text-3xl font-extrabold text-white font-['Outfit'] tracking-tight">
            No TV shows yet, Admin will add soon
          </h2>
          <p className="text-xs sm:text-sm text-gray-400 max-w-md mx-auto leading-relaxed">
            New series and episodes uploaded by the Admin will appear here live.
          </p>
        </div>
      </div>
    );
  }

  return <MovieBoxShowcase mode="tvshows" />;
};
