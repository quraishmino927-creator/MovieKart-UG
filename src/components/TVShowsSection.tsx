import React, { useEffect, useRef, useState } from 'react';
import { useMovieContext } from '../context/MovieContext';
import { TVShowCard } from './TVShowCard';
import { ContinueWatchingRow } from './ContinueWatchingRow';
import { toGoogleDriveThumbnailUrl } from '../lib/offlineDownloads';
import {
  ENGLISH_TV_GENRE_ROWS,
  NAMED_VJS,
  TVShow,
  VJ_FILTER_OPTIONS,
  VJ_TV_GENRE_ROWS,
  VJFilter,
} from '../types';
import {
  isEnglishOriginalTVShow,
  resolveTVShowEnglishGenre,
} from './EnglishTVShowsSection';
import {
  Tv,
  Volume2,
  Play,
  Plus,
  Check,
  Star,
  Eye,
  Mic,
  ChevronLeft,
  ChevronRight,
  Loader2,
} from 'lucide-react';

const normalizeLabel = (val: string) => val.trim().toLowerCase().replace(/\s+/g, ' ');

function tvShowMatchesSelectedVJ(show: TVShow, selectedVJ: VJFilter): boolean {
  if (selectedVJ === 'All VJs') return true;
  // Strict separation: English Original TV Shows never match a VJ filter
  if (isEnglishOriginalTVShow(show)) return false;

  const trackNames = (show.vjTracks || []).map((t) => normalizeLabel(t.name)).filter(Boolean);
  const explicitVj = show.vjName ? normalizeLabel(show.vjName) : '';
  const searchableText = normalizeLabel(`${show.title || ''} ${show.description || ''}`);

  const matchesNamedVJ = (vjLabel: string): boolean => {
    const target = normalizeLabel(vjLabel);
    if (trackNames.some((n) => n === target || n.includes(target))) return true;
    if (explicitVj && (explicitVj === target || explicitVj.includes(target))) return true;
    if (searchableText.includes(target)) return true;
    return false;
  };

  if (selectedVJ === 'Other VJs') {
    return !NAMED_VJS.some((known) => matchesNamedVJ(known));
  }

  return matchesNamedVJ(selectedVJ);
}

export const TVShowsSection: React.FC = () => {
  const {
    tvShows,
    tvShowsLoading,
    openShowDetails,
    playEpisode,
    toggleWatchlist,
    isInWatchlist,
  } = useMovieContext();

  const [selectedTVVJ, setSelectedTVVJ] = useState<VJFilter>('All VJs');
  const [heroIndex, setHeroIndex] = useState(0);
  const touchStartXRef = useRef<number | null>(null);
  const touchEndXRef = useRef<number | null>(null);
  const didSwipeRef = useRef(false);

  // Trending/Featured shows for TRENDING NOW banner (max 5)
  const flaggedShows = tvShows.filter((s) => s.isFeatured || s.isTrending);
  const heroShows: TVShow[] = (flaggedShows.length > 0 ? flaggedShows : tvShows).slice(0, 5);

  useEffect(() => {
    if (heroIndex >= heroShows.length && heroShows.length > 0) {
      setHeroIndex(0);
    }
  }, [heroIndex, heroShows.length]);

  useEffect(() => {
    if (heroShows.length <= 1) return;
    const timer = setInterval(() => {
      setHeroIndex((prev) => (prev + 1) % heroShows.length);
    }, 4000);
    return () => clearInterval(timer);
  }, [heroShows.length, heroIndex]);

  if (tvShowsLoading) {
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

  if (tvShows.length === 0) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-24 text-center">
        <div className="p-8 sm:p-12 rounded-3xl bg-[#0e0e14] border border-white/10 shadow-2xl space-y-4">
          <div className="w-16 h-16 mx-auto rounded-2xl bg-red-600/15 border border-red-500/30 flex items-center justify-center text-red-500">
            <Tv className="w-8 h-8" />
          </div>
          <h2 className="text-2xl sm:text-3xl font-extrabold text-white font-['Outfit'] tracking-tight">
            No TV Shows yet
          </h2>
          <p className="text-xs sm:text-sm text-gray-400 max-w-md mx-auto leading-relaxed">
            New series and episodes uploaded by the Admin will appear here live.
          </p>
        </div>
      </div>
    );
  }

  // Strict separation: English TV Shows NEVER appear in VJ TV Shows and vice versa
  const englishTVShows = tvShows.filter(isEnglishOriginalTVShow);
  const vjTVShows = tvShows.filter((s) => !isEnglishOriginalTVShow(s));

  const isVJFiltered = selectedTVVJ !== 'All VJs';
  const filteredShows = isVJFiltered
    ? tvShows.filter((s) => tvShowMatchesSelectedVJ(s, selectedTVVJ))
    : tvShows;

  const currentHero = heroShows[heroIndex] || heroShows[0];
  const heroInWatchlist = currentHero ? isInWatchlist(currentHero.id) : false;
  const heroDefaultVJ = currentHero?.vjTracks?.find((t) => t.isDefault) || currentHero?.vjTracks?.[0];
  const heroIsEnglish = currentHero ? isEnglishOriginalTVShow(currentHero) : false;
  const heroAudioLabel = heroIsEnglish
    ? 'Original English (English)'
    : `${currentHero?.vjName || heroDefaultVJ?.name || 'VJ Junior'} (${heroDefaultVJ?.language || 'Luganda'})`;
  const heroHasRatings = currentHero
    ? (currentHero.ratingsCount || 0) > 0 && (currentHero.rating5 || 0) > 0
    : false;
  const heroViewsCount = currentHero ? Math.max(0, Math.floor(currentHero.viewsCount || 0)) : 0;
  const heroFirstEp = currentHero?.seasons?.[0]?.episodes?.[0];
  const heroFirstSeason = currentHero?.seasons?.[0];

  const handleHeroNext = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    setHeroIndex((prev) => (prev + 1) % heroShows.length);
  };

  const handleHeroPrev = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    setHeroIndex((prev) => (prev - 1 + heroShows.length) % heroShows.length);
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    touchStartXRef.current = e.touches[0]?.clientX ?? null;
    touchEndXRef.current = null;
    didSwipeRef.current = false;
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    touchEndXRef.current = e.touches[0]?.clientX ?? null;
    if (touchStartXRef.current !== null && touchEndXRef.current !== null) {
      if (Math.abs(touchStartXRef.current - touchEndXRef.current) > 16) {
        didSwipeRef.current = true;
      }
    }
  };

  const handleTouchEnd = () => {
    if (touchStartXRef.current !== null && touchEndXRef.current !== null && heroShows.length > 1) {
      const diff = touchStartXRef.current - touchEndXRef.current;
      if (Math.abs(diff) >= 40) {
        didSwipeRef.current = true;
        if (diff > 0) {
          setHeroIndex((prev) => (prev + 1) % heroShows.length);
        } else {
          setHeroIndex((prev) => (prev - 1 + heroShows.length) % heroShows.length);
        }
      }
    }
    touchStartXRef.current = null;
    touchEndXRef.current = null;
  };

  const handleHeroWatchNow = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!currentHero) return;
    if (heroFirstSeason && heroFirstEp) {
      playEpisode(currentHero, heroFirstSeason.seasonNumber, heroFirstEp, heroDefaultVJ?.id);
    } else {
      openShowDetails(currentHero);
    }
  };

  return (
    <div className="space-y-6">
      {/* a) TRENDING NOW BANNER FOR TV SHOWS (matches Movies HeroCarousel exactly) */}
      {currentHero && (
        <div className="w-full bg-[#070709]">
          <div
            onClick={() => {
              if (didSwipeRef.current) {
                didSwipeRef.current = false;
                return;
              }
              openShowDetails(currentHero);
            }}
            onTouchStart={handleTouchStart}
            onTouchMove={handleTouchMove}
            onTouchEnd={handleTouchEnd}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                openShowDetails(currentHero);
              } else if (e.key === 'ArrowRight' && heroShows.length > 1) {
                handleHeroNext();
              } else if (e.key === 'ArrowLeft' && heroShows.length > 1) {
                handleHeroPrev();
              }
            }}
            className="relative w-full h-[460px] sm:h-[520px] lg:h-[600px] overflow-hidden bg-black select-none cursor-pointer touch-pan-y"
          >
            {/* Background Image */}
            <div className="absolute inset-0 transition-opacity duration-700 ease-in-out">
              <img
                key={currentHero.id}
                src={toGoogleDriveThumbnailUrl(currentHero.backdropUrl || currentHero.posterUrl)}
                alt={currentHero.title}
                className="w-full h-full object-cover object-top filter brightness-[0.7] transform scale-105 transition-transform duration-1000 ease-out"
                referrerPolicy="no-referrer"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#070709] via-[#070709]/60 to-transparent" />
              <div className="absolute inset-0 bg-gradient-to-r from-[#070709] via-[#070709]/80 to-transparent max-w-3xl" />
              <div className="absolute inset-x-0 bottom-0 h-32 bg-gradient-to-t from-[#070709] to-transparent" />
            </div>

            {/* Content */}
            <div className="relative h-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col justify-end pb-10 sm:pb-14 lg:pb-16 z-10">
              <div className="max-w-2xl space-y-3 sm:space-y-4">
                <div className="flex flex-wrap items-center gap-2 text-xs text-gray-300 font-medium">
                  <span className="bg-red-600 text-white font-bold px-2 py-0.5 rounded text-[11px] uppercase tracking-wider">
                    Trending Now
                  </span>
                  <span className="text-amber-400 flex items-center gap-1 font-bold tabular-nums">
                    <Star
                      className={`w-3.5 h-3.5 ${
                        heroHasRatings ? 'fill-amber-400 text-amber-400' : 'text-amber-400/70'
                      }`}
                    />
                    {heroHasRatings ? `${currentHero.rating5!.toFixed(1)} / 5` : 'No ratings yet'}
                  </span>
                  <span>·</span>
                  <span className="flex items-center gap-1 text-gray-200 tabular-nums">
                    <Eye className="w-3.5 h-3.5 text-red-400" />
                    {heroViewsCount.toLocaleString()} {heroViewsCount === 1 ? 'view' : 'views'}
                  </span>
                  <span>·</span>
                  <span>{currentHero.year}</span>
                  {heroFirstEp?.duration && (
                    <>
                      <span>·</span>
                      <span>{heroFirstEp.duration}</span>
                    </>
                  )}
                  <span>·</span>
                  <span className="border border-white/20 px-1 rounded text-[10px] text-gray-400">
                    {currentHero.quality}
                  </span>
                  <span>·</span>
                  <span className="flex items-center gap-1 text-red-400 bg-red-950/40 border border-red-800/40 px-1.5 py-0.5 rounded text-[11px]">
                    <Volume2 className="w-3 h-3 text-red-400" />
                    {heroAudioLabel}
                  </span>
                </div>

                <h1 className="text-3xl sm:text-5xl lg:text-6xl font-extrabold text-white font-['Outfit'] tracking-tight leading-none text-balance drop-shadow-md">
                  {currentHero.title}
                </h1>

                <p className="text-sm sm:text-base text-gray-300 line-clamp-2 sm:line-clamp-3 leading-relaxed max-w-xl">
                  {currentHero.synopsis}
                </p>

                <div className="flex flex-wrap items-center gap-3 pt-2">
                  <button
                    type="button"
                    onClick={handleHeroWatchNow}
                    className="flex items-center justify-center gap-2 px-6 sm:px-8 py-3 bg-red-600 hover:bg-red-700 active:scale-95 text-white font-bold text-sm sm:text-base rounded-xl transition-all shadow-lg shadow-red-600/30 whitespace-nowrap cursor-pointer"
                  >
                    <Play className="w-5 h-5 fill-white text-white" />
                    <span>Watch Now</span>
                  </button>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleWatchlist(currentHero.id);
                    }}
                    className={`flex items-center justify-center gap-2 px-5 py-3 rounded-xl font-bold text-sm border transition-all active:scale-95 cursor-pointer whitespace-nowrap ${
                      heroInWatchlist
                        ? 'bg-red-600/20 text-red-300 border-red-500/60'
                        : 'bg-white/10 hover:bg-white/20 text-white border-white/15 backdrop-blur-sm'
                    }`}
                  >
                    {heroInWatchlist ? <Check className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
                    <span>{heroInWatchlist ? 'In Watchlist' : 'Watchlist'}</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Arrows & Dots when multiple TV shows exist */}
            {heroShows.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={handleHeroPrev}
                  aria-label="Previous TV Show"
                  className="hidden sm:flex absolute left-4 top-1/2 -translate-y-1/2 z-20 p-2 rounded-full bg-black/50 hover:bg-black/80 text-white border border-white/15 cursor-pointer"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
                <button
                  type="button"
                  onClick={handleHeroNext}
                  aria-label="Next TV Show"
                  className="hidden sm:flex absolute right-4 top-1/2 -translate-y-1/2 z-20 p-2 rounded-full bg-black/50 hover:bg-black/80 text-white border border-white/15 cursor-pointer"
                >
                  <ChevronRight className="w-5 h-5" />
                </button>
                <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-20 flex items-center gap-1.5">
                  {heroShows.map((s, idx) => (
                    <button
                      key={s.id}
                      type="button"
                      aria-label={`Slide ${idx + 1}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        setHeroIndex(idx);
                      }}
                      className={`h-1.5 rounded-full transition-all cursor-pointer ${
                        idx === heroIndex ? 'w-6 bg-red-600' : 'w-2 bg-white/40 hover:bg-white/70'
                      }`}
                    />
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* b) Continue Watching (same as Movies) */}
      <ContinueWatchingRow />

      {/* c) 📺 ENGLISH TV SHOWS - Original Hollywood (STRICTLY English Original only) */}
      {englishTVShows.length > 0 && (
        <section
          aria-label="English TV Shows - Original Hollywood"
          className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6"
        >
          <div className="flex items-end justify-between border-b border-white/5 pb-3">
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-xl sm:text-2xl font-extrabold text-white font-['Outfit'] tracking-tight">
                  📺 ENGLISH TV SHOWS - Original Hollywood
                </h2>
                <span className="text-xs font-bold text-red-500 bg-red-950/40 border border-red-800/30 px-2 py-0.5 rounded-full">
                  {englishTVShows.length}
                </span>
              </div>
              <p className="text-xs sm:text-sm text-gray-400 mt-1">
                Browse Original English TV Shows by genre
              </p>
            </div>
          </div>

          <div className="space-y-6">
            {ENGLISH_TV_GENRE_ROWS.map((row) => {
              const rowShows = englishTVShows.filter(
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
      )}

      {/* d) 🎙️ VJ TV SHOWS - Translated by VJ (STRICTLY VJ Luganda only) */}
      {vjTVShows.length > 0 && (
        <section
          aria-label="VJ TV Shows - Translated by VJ"
          className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6"
        >
          <div className="flex items-end justify-between border-b border-white/5 pb-3">
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-xl sm:text-2xl font-extrabold text-white font-['Outfit'] tracking-tight">
                  🎙️ VJ TV SHOWS - Translated by VJ
                </h2>
                <span className="text-xs font-bold text-red-500 bg-red-950/40 border border-red-800/30 px-2 py-0.5 rounded-full">
                  {vjTVShows.length}
                </span>
              </div>
              <p className="text-xs sm:text-sm text-gray-400 mt-1">
                Browse VJ Translated TV Shows by genre
              </p>
            </div>
          </div>

          <div className="space-y-6">
            {VJ_TV_GENRE_ROWS.map((row) => {
              const rowShows = vjTVShows.filter(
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
      )}

      {/* e) BROWSE BY VJ FOR TV SHOWS (matches Movies CategoryBar Browse by VJ) */}
      <div className="w-full border-b border-white/5 bg-[#0b0b10] py-3 sticky top-16 z-30">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-gray-300 flex items-center gap-1.5">
              <Mic className="w-3.5 h-3.5 text-[#E50914]" />
              <span>Browse by VJ</span>
            </h3>
            {isVJFiltered && (
              <button
                type="button"
                onClick={() => setSelectedTVVJ('All VJs')}
                className="text-[11px] font-semibold text-red-400 hover:text-red-300 cursor-pointer"
              >
                Reset to All VJs
              </button>
            )}
          </div>

          <div
            role="tablist"
            aria-label="Browse TV Shows by VJ"
            className="flex items-center gap-1.5 sm:gap-2 overflow-x-auto no-scrollbar py-0.5"
          >
            {VJ_FILTER_OPTIONS.map((vj) => {
              const isSelected = selectedTVVJ === vj;
              return (
                <button
                  key={vj}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => setSelectedTVVJ(vj)}
                  className={`px-3 sm:px-3.5 py-1.5 min-h-[36px] rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                    isSelected
                      ? 'bg-[#E50914] text-white shadow-md shadow-red-600/30'
                      : 'bg-white/5 text-gray-300 hover:text-white hover:bg-white/10 border border-white/5'
                  }`}
                >
                  {vj}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* f) Latest TV Shows on MovieKart (or filtered by selected VJ) — 2-column grid on mobile */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
        <div className="flex items-end justify-between mb-5">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-xl sm:text-2xl font-extrabold text-white font-['Outfit'] tracking-tight">
                {isVJFiltered ? `${selectedTVVJ} TV Shows` : 'Latest TV Shows on MovieKart'}
              </h2>
              <span className="text-xs font-bold text-red-500 bg-red-950/40 border border-red-800/30 px-2 py-0.5 rounded-full">
                {filteredShows.length}
              </span>
            </div>
            <p className="text-xs sm:text-sm text-gray-400 mt-1">
              {isVJFiltered
                ? `Showing ${filteredShows.length} ${filteredShows.length === 1 ? 'TV show' : 'TV shows'} translated by ${selectedTVVJ}`
                : 'Live catalog updated directly by Admin'}
            </p>
          </div>
        </div>

        {filteredShows.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-14 px-4 text-center rounded-3xl bg-[#121217] border border-white/5 space-y-3">
            <p className="text-sm text-gray-300 font-semibold">
              No TV Shows found for {selectedTVVJ} yet.
            </p>
            <button
              type="button"
              onClick={() => setSelectedTVVJ('All VJs')}
              className="px-5 py-2.5 bg-[#E50914] hover:bg-red-700 text-white text-xs font-bold rounded-xl cursor-pointer transition-colors"
            >
              Show All TV Shows
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3 sm:gap-4 lg:gap-5">
            {filteredShows.map((show) => (
              <TVShowCard key={show.id} show={show} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
