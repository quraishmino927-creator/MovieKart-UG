import React, { useState, useMemo } from 'react';
import { useMovieContext } from '../context/MovieContext';
import { MUSIC_CATEGORIES, MusicCategoryFilter, MusicVideo } from '../types';
import { Search, Play, Eye, Clock, Music, X, Loader2, Heart } from 'lucide-react';
import { toGoogleDriveThumbnailUrl } from '../lib/offlineDownloads';

const MusicVideoCard: React.FC<{ video: MusicVideo; onPlay: (video: MusicVideo) => void }> = ({
  video,
  onPlay
}) => {
  const [imgError, setImgError] = useState(false);
  const viewsCount = Math.max(0, Math.floor(video.viewsCount || 0));
  const likesCount = Math.max(0, Math.floor(video.likesCount || 0));

  return (
    <div
      onClick={() => onPlay(video)}
      className="group relative flex flex-col rounded-2xl bg-[#121217] border border-white/5 hover:border-white/20 transition-all duration-300 overflow-hidden shadow-lg hover:shadow-2xl hover:shadow-black/60 hover:-translate-y-1 cursor-pointer"
    >
      {/* Thumbnail Container (matches Movie poster card styling) */}
      <div className="relative aspect-[16/10] sm:aspect-[4/3] w-full overflow-hidden bg-[#181822]">
        {video.thumbnailUrl && !imgError ? (
          <img
            src={toGoogleDriveThumbnailUrl(video.thumbnailUrl)}
            alt={`${video.title} - ${video.artist}`}
            onError={() => setImgError(true)}
            referrerPolicy="no-referrer"
            loading="lazy"
            className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center p-4 bg-gradient-to-br from-[#1d1014] to-black text-center">
            <Music className="w-9 h-9 text-[#E50914] mb-1.5" />
            <p className="text-xs font-bold text-gray-300 line-clamp-1">{video.title}</p>
          </div>
        )}

        {/* Top Left: Category Badge */}
        <div className="absolute top-2 left-2 right-2 flex items-center justify-between gap-1 pointer-events-none">
          <span className="bg-black/80 backdrop-blur-md text-red-400 font-bold text-[10px] px-2 py-0.5 rounded-md border border-white/10 uppercase tracking-wider truncate max-w-[70%]">
            {video.category}
          </span>
        </div>

        {/* Bottom Right: Duration Badge */}
        <div className="absolute bottom-2 right-2 bg-black/85 backdrop-blur-md text-white text-[10px] font-bold px-2 py-0.5 rounded-md border border-white/10 flex items-center gap-1 tabular-nums pointer-events-none">
          <Clock className="w-2.5 h-2.5 text-[#E50914]" />
          <span>{video.duration || '3:30'}</span>
        </div>

        {/* Center Play Overlay on Hover / Tap */}
        <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/30 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300 flex items-center justify-center">
          <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-full bg-[#E50914] text-white flex items-center justify-center shadow-lg shadow-red-600/50 transform scale-90 group-hover:scale-100 transition-transform">
            <Play className="w-5 h-5 sm:w-6 sm:h-6 fill-white translate-x-0.5" />
          </div>
        </div>
      </div>

      {/* Card Body Info */}
      <div className="p-2.5 sm:p-3.5 flex flex-col justify-between flex-1 space-y-1">
        <div>
          <h3 className="font-bold text-xs sm:text-sm text-white group-hover:text-red-400 transition-colors line-clamp-1 font-['Outfit']">
            {video.title}
          </h3>
          <p className="text-[11px] sm:text-xs font-semibold text-red-400 truncate mt-0.5">
            {video.artist}
          </p>
        </div>

        <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-white/5 text-[10px] sm:text-[11px] text-gray-400 tabular-nums">
          <span className="inline-flex items-center gap-1 text-gray-300 truncate">
            <Eye className="w-3 h-3 text-[#E50914] shrink-0" />
            <span>
              {viewsCount.toLocaleString()} {viewsCount === 1 ? 'view' : 'views'}
            </span>
          </span>
          {likesCount > 0 && (
            <span className="inline-flex items-center gap-1 text-gray-300 shrink-0">
              <Heart className="w-3 h-3 text-[#E50914] fill-[#E50914]" />
              <span>{likesCount.toLocaleString()}</span>
            </span>
          )}
        </div>
      </div>
    </div>
  );
};

export const MusicVideosSection: React.FC = () => {
  const { musicVideos, musicVideosLoading, playMusicVideo } = useMovieContext();
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<MusicCategoryFilter>('All');

  const filteredVideos = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return musicVideos.filter((mv) => {
      const matchesCategory = selectedCategory === 'All' || mv.category === selectedCategory;
      if (!matchesCategory) return false;
      if (!q) return true;
      return (
        mv.title.toLowerCase().includes(q) ||
        mv.artist.toLowerCase().includes(q) ||
        mv.category.toLowerCase().includes(q)
      );
    });
  }, [musicVideos, searchTerm, selectedCategory]);

  return (
    <section className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-5 sm:py-8 space-y-5">
      {/* Header Title & Search Bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#E50914]/15 border border-[#E50914]/40 flex items-center justify-center text-[#E50914] shrink-0">
              <Music className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-extrabold text-white font-['Outfit'] tracking-tight flex items-center gap-2">
                <span>Music Videos</span>
                <span className="text-xs font-bold text-red-400 bg-red-950/50 border border-red-800/40 px-2 py-0.5 rounded-full tabular-nums">
                  {filteredVideos.length}
                </span>
              </h1>
              <p className="text-xs text-gray-400">
                Ugandan hits, Gospel, Afrobeat, Zouk, Hip Hop, Oldies &amp; Comedy Music
              </p>
            </div>
          </div>
        </div>

        {/* Search Bar: "Search artist, song..." */}
        <div className="relative w-full md:w-80 lg:w-96">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search artist, song..."
            className="w-full bg-[#14141c] text-xs sm:text-sm text-white placeholder-gray-400 pl-10 pr-9 py-2.5 rounded-xl border border-white/10 focus:outline-none focus:border-[#E50914] focus:ring-1 focus:ring-[#E50914] transition-colors"
          />
          {searchTerm && (
            <button
              type="button"
              onClick={() => setSearchTerm('')}
              aria-label="Clear search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-full text-gray-400 hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Categories Row: All | Ugandan | Gospel | Afrobeat | Zouk | Hip Hop | Oldies | Comedy Music */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
        {MUSIC_CATEGORIES.map((category) => {
          const isActive = selectedCategory === category;
          return (
            <button
              key={category}
              type="button"
              onClick={() => setSelectedCategory(category)}
              className={`px-3.5 py-2 rounded-xl text-xs sm:text-sm font-bold whitespace-nowrap shrink-0 border transition-all cursor-pointer ${
                isActive
                  ? 'bg-[#E50914] text-white border-[#E50914] shadow-md shadow-red-600/30'
                  : 'bg-[#121217] text-gray-300 border-white/10 hover:border-white/25 hover:text-white'
              }`}
            >
              {category}
            </button>
          );
        })}
      </div>

      {/* Music Videos Grid (2 columns on mobile, responsive up to 5 columns on desktop) */}
      {musicVideosLoading ? (
        <div className="py-20 flex flex-col items-center justify-center text-center gap-3">
          <Loader2 className="w-8 h-8 text-[#E50914] animate-spin" />
          <p className="text-sm font-semibold text-gray-300">Loading Music Videos...</p>
        </div>
      ) : filteredVideos.length === 0 ? (
        <div className="py-16 px-4 text-center rounded-3xl bg-[#101016] border border-white/10 space-y-3">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-[#E50914]/15 border border-[#E50914]/30 flex items-center justify-center text-[#E50914]">
            <Music className="w-7 h-7" />
          </div>
          <h3 className="text-lg font-bold text-white font-['Outfit']">
            {musicVideos.length === 0 ? 'No Music Videos Yet' : 'No Matching Music Videos'}
          </h3>
          <p className="text-xs sm:text-sm text-gray-400 max-w-md mx-auto">
            {musicVideos.length === 0
              ? 'New music videos added by Admin will appear here immediately.'
              : 'Try another artist, song title, or choose All categories.'}
          </p>
          {(selectedCategory !== 'All' || searchTerm) && (
            <button
              type="button"
              onClick={() => {
                setSelectedCategory('All');
                setSearchTerm('');
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#E50914] hover:bg-red-700 text-white text-xs font-bold cursor-pointer"
            >
              Show All Music Videos
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3 sm:gap-4 lg:gap-5">
          {filteredVideos.map((video) => (
            <MusicVideoCard key={video.id} video={video} onPlay={playMusicVideo} />
          ))}
        </div>
      )}
    </section>
  );
};
