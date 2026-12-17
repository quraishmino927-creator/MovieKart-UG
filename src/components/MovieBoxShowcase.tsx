import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useMovieContext } from '../context/MovieContext';
import { HomeSectionName, Movie, ShowOnTarget, TVShow } from '../types';
import {
  Bell,
  BellRing,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Film,
  Flame,
  Tv,
} from 'lucide-react';

interface MovieBoxShowcaseProps {
  mode: 'movies' | 'tvshows';
}

interface UnifiedCatalogEntry {
  kind: 'movie' | 'tvshow';
  id: string;
  title: string;
  posterUrl: string;
  backdropUrl: string;
  year: number;
  genre: string;
  viewsCount: number;
  isTrending: boolean;
  isFeatured: boolean;
  isUgandanExclusive: boolean;
  showOn: ShowOnTarget;
  section?: HomeSectionName;
  showInBanner: boolean;
  upcomingDate?: string;
  createdAt: number;
  movie?: Movie;
  tvShow?: TVShow;
}

const SECTION_CONFIG: {
  key: HomeSectionName;
  title: string;
  hasFireIcon?: boolean;
  isUpcoming?: boolean;
  emptyText: string;
}[] = [
  {
    key: 'Trending',
    title: 'TRENDING',
    hasFireIcon: true,
    emptyText: 'No trending titles yet.',
  },
  {
    key: 'Upcoming',
    title: 'UPCOMING',
    isUpcoming: true,
    emptyText: 'No upcoming releases scheduled yet.',
  },
  {
    key: 'Weekly TOP',
    title: 'Weekly TOP',
    emptyText: 'No Weekly TOP titles yet.',
  },
  {
    key: 'Coming Soon',
    title: 'Coming Soon',
    emptyText: 'No coming soon titles yet.',
  },
  {
    key: 'Hollywood Movies',
    title: 'Hollywood Movies',
    emptyText: 'No Hollywood Movies added yet.',
  },
  {
    key: 'Hollywood Series',
    title: 'Hollywood Series',
    emptyText: 'No Hollywood Series added yet.',
  },
];

function formatCompactViews(count: number): string {
  const safe = Math.max(0, Math.floor(count || 0));
  if (safe >= 1_000_000) {
    return `${(safe / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  }
  if (safe >= 1_000) {
    return `${(safe / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  }
  return safe.toLocaleString();
}

function formatDisplayDate(rawDate: string | undefined, fallbackYear: number): string {
  const clean = (rawDate || '').trim();
  if (!clean) return `${fallbackYear}`;
  if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) {
    const parsed = new Date(`${clean}T00:00:00`);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    }
  }
  return clean;
}

const BannerImageWithFallback: React.FC<{
  src: string;
  title: string;
  kind: 'movie' | 'tvshow';
}> = ({ src, title, kind }) => {
  const [errored, setErrored] = useState(false);

  if (!src || errored) {
    return (
      <div className="w-full h-full bg-gradient-to-br from-[#1f1014] via-[#12121a] to-[#070709] flex flex-col items-center justify-center p-6 text-center">
        {kind === 'tvshow' ? (
          <Tv className="w-12 h-12 text-[#E50914] mb-3" />
        ) : (
          <Film className="w-12 h-12 text-[#E50914] mb-3" />
        )}
        <span className="text-xl font-bold text-white/90 font-['Outfit'] max-w-md">{title}</span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={title}
      onError={() => setErrored(true)}
      referrerPolicy="no-referrer"
      className="w-full h-full object-cover object-center brightness-[0.88] select-none pointer-events-none"
      draggable={false}
    />
  );
};

const PosterCardImage: React.FC<{
  src: string;
  title: string;
  kind: 'movie' | 'tvshow';
}> = ({ src, title, kind }) => {
  const [errored, setErrored] = useState(false);

  if (!src || errored) {
    return (
      <div className="w-full h-full bg-gradient-to-br from-[#1a1a24] to-[#0b0b10] flex flex-col items-center justify-center p-2 text-center">
        {kind === 'tvshow' ? (
          <Tv className="w-7 h-7 text-[#E50914] mb-1.5" />
        ) : (
          <Film className="w-7 h-7 text-[#E50914] mb-1.5" />
        )}
        <span className="text-[11px] font-bold text-gray-300 line-clamp-2">{title}</span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={title}
      onError={() => setErrored(true)}
      referrerPolicy="no-referrer"
      loading="lazy"
      draggable={false}
      className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
    />
  );
};

interface HorizontalRowProps {
  title: string;
  hasFireIcon?: boolean;
  isUpcoming?: boolean;
  emptyText: string;
  items: UnifiedCatalogEntry[];
  onOpenItem: (entry: UnifiedCatalogEntry) => void;
  isMediaReminded: (id: string) => boolean;
  onToggleRemind: (id: string, title: string) => void;
}

const HorizontalMovieBoxRow: React.FC<HorizontalRowProps> = ({
  title,
  hasFireIcon,
  isUpcoming,
  emptyText,
  items,
  onOpenItem,
  isMediaReminded,
  onToggleRemind,
}) => {
  const scrollerRef = useRef<HTMLDivElement | null>(null);

  const slideRow = (direction: 'left' | 'right') => {
    const el = scrollerRef.current;
    if (!el) return;
    const distance = Math.max(220, el.clientWidth * 0.85);
    el.scrollBy({
      left: direction === 'right' ? distance : -distance,
      behavior: 'smooth',
    });
  };

  return (
    <section className="w-full">
      <div className="max-w-5xl mx-auto px-3 sm:px-6">
        {/* Section Heading Row */}
        <div className="flex items-center justify-between gap-3 mb-3">
          <div className="flex items-center gap-2 min-w-0">
            {hasFireIcon && (
              <Flame
                className="w-5 h-5 text-[#FF5A1F] fill-[#FF5A1F] shrink-0"
                aria-hidden="true"
              />
            )}
            <h2 className="text-base sm:text-xl font-extrabold text-white font-['Outfit'] tracking-tight truncate">
              {title}
            </h2>
          </div>

          {items.length > 3 && (
            <div className="hidden sm:flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => slideRow('left')}
                aria-label={`Scroll ${title} left`}
                className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => slideRow('right')}
                aria-label={`Scroll ${title} right`}
                className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>

        {/* Horizontal 3-at-a-time Swipable Track */}
        {items.length === 0 ? (
          <div className="rounded-xl bg-[#121218] border border-white/5 px-4 py-6 text-center">
            <p className="text-xs sm:text-sm text-gray-400">{emptyText}</p>
          </div>
        ) : (
          <div
            ref={scrollerRef}
            className="flex gap-2.5 sm:gap-4 overflow-x-auto snap-x snap-mandatory scroll-smooth no-scrollbar touch-pan-x pb-1"
          >
            {items.map((item, idx) => {
              const reminded = isMediaReminded(item.id);
              const displayDate = formatDisplayDate(item.upcomingDate, item.year);
              return (
                <div
                  key={`${title}_${item.kind}_${item.id}`}
                  onClick={() => onOpenItem(item)}
                  className="group flex-none w-[calc((100%-20px)/3)] sm:w-[calc((100%-32px)/3)] snap-start cursor-pointer flex flex-col"
                >
                  {/* Poster Box with MovieBox Rank Number */}
                  <div className="relative aspect-[2/3] w-full rounded-xl overflow-hidden bg-[#14141c] shadow-lg">
                    <PosterCardImage
                      src={item.posterUrl}
                      title={item.title}
                      kind={item.kind}
                    />

                    {/* Bottom Scrim for Rank Number */}
                    <div className="absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-black/90 via-black/30 to-transparent pointer-events-none" />

                    {/* Big Rank Number (1, 2, 3...) */}
                    <span
                      className="absolute bottom-1 left-1.5 sm:bottom-1.5 sm:left-2.5 font-['Outfit'] font-black text-3xl sm:text-5xl leading-none tracking-tighter text-white tabular-nums pointer-events-none select-none"
                      style={{
                        textShadow: '0 4px 12px rgba(0, 0, 0, 0.95), 0 1px 2px rgba(0, 0, 0, 0.9)',
                      }}
                    >
                      {idx + 1}
                    </span>
                  </div>

                  {/* Card Info Below Poster */}
                  <div className="pt-2 flex flex-col gap-1 min-w-0">
                    <h3 className="text-xs sm:text-sm font-bold text-white group-hover:text-[#E50914] transition-colors line-clamp-1 font-['Outfit']">
                      {item.title}
                    </h3>

                    <div className="flex items-center gap-1.5 text-[11px] sm:text-xs text-gray-400 tabular-nums">
                      <Flame
                        className="w-3.5 h-3.5 text-[#FF5A1F] fill-[#FF5A1F] shrink-0"
                        aria-hidden="true"
                      />
                      <span>{formatCompactViews(item.viewsCount)}</span>
                      {isUpcoming && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1 text-gray-300 truncate">
                            <Calendar className="w-3 h-3 text-gray-400 shrink-0" />
                            <span className="truncate">{displayDate}</span>
                          </span>
                        </>
                      )}
                    </div>

                    {isUpcoming && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onToggleRemind(item.id, item.title);
                        }}
                        className={`mt-1 w-full min-h-[34px] px-2 py-1.5 rounded-lg text-[11px] sm:text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                          reminded
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                            : 'bg-white/10 hover:bg-[#E50914] text-white border border-white/10 hover:border-[#E50914]'
                        }`}
                      >
                        {reminded ? (
                          <BellRing className="w-3.5 h-3.5 shrink-0" />
                        ) : (
                          <Bell className="w-3.5 h-3.5 shrink-0" />
                        )}
                        <span className="truncate">{reminded ? 'Reminded' : 'Remind me'}</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
};

export const MovieBoxShowcase: React.FC<MovieBoxShowcaseProps> = ({ mode }) => {
  const {
    movies,
    tvShows,
    openMovieDetails,
    openShowDetails,
    isMediaReminded,
    toggleMediaReminder,
  } = useMovieContext();

  const [currentBannerIndex, setCurrentBannerIndex] = useState(0);
  const touchStartXRef = useRef<number | null>(null);
  const touchDeltaXRef = useRef<number>(0);
  const didSwipeRef = useRef<boolean>(false);

  const allEntries: UnifiedCatalogEntry[] = useMemo(() => {
    const movieEntries: UnifiedCatalogEntry[] = movies.map((m) => ({
      kind: 'movie',
      id: m.id,
      title: m.title,
      posterUrl: m.posterUrl || m.poster || '',
      backdropUrl: m.backdropUrl || m.posterUrl || m.poster || '',
      year: m.year,
      genre: m.genre,
      viewsCount: Math.max(0, Math.floor(m.viewsCount || 0)),
      isTrending: Boolean(m.isTrending),
      isFeatured: Boolean(m.isFeatured),
      isUgandanExclusive: Boolean(m.isUgandanExclusive),
      showOn: m.showOn || 'Movies',
      section: m.section,
      showInBanner: Boolean(m.showInBanner),
      upcomingDate: m.upcomingDate,
      createdAt: m.createdAt || 0,
      movie: m,
    }));

    const tvEntries: UnifiedCatalogEntry[] = tvShows.map((s) => ({
      kind: 'tvshow',
      id: s.id,
      title: s.title,
      posterUrl: s.posterUrl || s.poster || '',
      backdropUrl: s.backdropUrl || s.posterUrl || s.poster || '',
      year: s.year,
      genre: s.genre,
      viewsCount: Math.max(0, Math.floor(s.viewsCount || 0)),
      isTrending: Boolean(s.isTrending),
      isFeatured: Boolean(s.isFeatured),
      isUgandanExclusive: Boolean(s.isUgandanExclusive),
      showOn: s.showOn || 'TV Shows',
      section: s.section,
      showInBanner: Boolean(s.showInBanner),
      upcomingDate: s.upcomingDate,
      createdAt: s.createdAt || 0,
      tvShow: s,
    }));

    return [...movieEntries, ...tvEntries];
  }, [movies, tvShows]);

  const pageEntries = useMemo(() => {
    return allEntries.filter((entry) =>
      mode === 'movies'
        ? entry.showOn === 'Movies' || entry.showOn === 'Both'
        : entry.showOn === 'TV Shows' || entry.showOn === 'Both'
    );
  }, [allEntries, mode]);

  // BIG BANNER ITEMS: Show explicitly flagged "Show in Big Banner" (max 5), or fallback to top 3 for page
  const bannerItems = useMemo(() => {
    const flagged = pageEntries.filter((item) => item.showInBanner);
    if (flagged.length > 0) {
      return flagged.slice(0, 5);
    }
    const sorted = [...pageEntries].sort((a, b) => {
      const scoreA = (a.isFeatured ? 2 : 0) + (a.isTrending ? 1 : 0);
      const scoreB = (b.isFeatured ? 2 : 0) + (b.isTrending ? 1 : 0);
      if (scoreB !== scoreA) return scoreB - scoreA;
      return b.createdAt - a.createdAt;
    });
    return sorted.slice(0, 3);
  }, [pageEntries]);

  useEffect(() => {
    setCurrentBannerIndex(0);
  }, [mode, bannerItems.length]);

  // Auto-slide Big Banner every 4 seconds
  useEffect(() => {
    if (bannerItems.length <= 1) return;
    const timer = setInterval(() => {
      setCurrentBannerIndex((prev) => (prev + 1) % bannerItems.length);
    }, 4000);
    return () => clearInterval(timer);
  }, [bannerItems.length]);

  const sectionRows = useMemo(() => {
    const byViewsDesc = (a: UnifiedCatalogEntry, b: UnifiedCatalogEntry) => {
      if (b.viewsCount !== a.viewsCount) return b.viewsCount - a.viewsCount;
      return b.createdAt - a.createdAt;
    };

    const byNewestDesc = (a: UnifiedCatalogEntry, b: UnifiedCatalogEntry) => b.createdAt - a.createdAt;

    return SECTION_CONFIG.map((sec) => {
      const explicitForPage = pageEntries.filter((entry) => {
        if (entry.section === sec.key) return true;
        if (sec.key === 'Trending' && !entry.section && entry.isTrending) return true;
        return false;
      });

      let resolvedItems: UnifiedCatalogEntry[] = explicitForPage;

      if (resolvedItems.length === 0) {
        if (sec.key === 'Trending') {
          resolvedItems = [...pageEntries].sort(byViewsDesc);
        } else if (sec.key === 'Weekly TOP') {
          resolvedItems = [...pageEntries].sort(byViewsDesc);
        } else if (sec.key === 'Hollywood Movies') {
          const hollywoodMovies = allEntries.filter(
            (e) =>
              e.kind === 'movie' &&
              !e.isUgandanExclusive &&
              e.genre !== 'Ugandan Hits'
          );
          resolvedItems = (hollywoodMovies.length > 0 ? hollywoodMovies : allEntries.filter((e) => e.kind === 'movie')).sort(byNewestDesc);
        } else if (sec.key === 'Hollywood Series') {
          const hollywoodSeries = allEntries.filter(
            (e) =>
              e.kind === 'tvshow' &&
              !e.isUgandanExclusive &&
              e.genre !== 'Ugandan Hits'
          );
          resolvedItems = (hollywoodSeries.length > 0 ? hollywoodSeries : allEntries.filter((e) => e.kind === 'tvshow')).sort(byNewestDesc);
        }
      } else {
        resolvedItems = [...resolvedItems].sort(
          sec.key === 'Weekly TOP' || sec.key === 'Trending' ? byViewsDesc : byNewestDesc
        );
      }

      return {
        ...sec,
        items: resolvedItems,
      };
    });
  }, [allEntries, pageEntries]);

  const handleOpenEntry = (entry: UnifiedCatalogEntry) => {
    if (entry.kind === 'movie' && entry.movie) {
      openMovieDetails(entry.movie);
    } else if (entry.kind === 'tvshow' && entry.tvShow) {
      openShowDetails(entry.tvShow);
    }
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    touchStartXRef.current = e.touches[0]?.clientX ?? null;
    touchDeltaXRef.current = 0;
    didSwipeRef.current = false;
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (touchStartXRef.current === null) return;
    const currentX = e.touches[0]?.clientX ?? touchStartXRef.current;
    const delta = currentX - touchStartXRef.current;
    touchDeltaXRef.current = delta;
    if (Math.abs(delta) > 12) {
      didSwipeRef.current = true;
    }
  };

  const handleTouchEnd = () => {
    if (touchStartXRef.current !== null && bannerItems.length > 1) {
      const delta = touchDeltaXRef.current;
      if (delta < -40) {
        setCurrentBannerIndex((prev) => (prev + 1) % bannerItems.length);
      } else if (delta > 40) {
        setCurrentBannerIndex((prev) => (prev - 1 + bannerItems.length) % bannerItems.length);
      }
    }
    touchStartXRef.current = null;
    touchDeltaXRef.current = 0;
  };

  const handleBannerClick = (entry: UnifiedCatalogEntry) => {
    if (didSwipeRef.current) {
      didSwipeRef.current = false;
      return;
    }
    handleOpenEntry(entry);
  };

  return (
    <div className="w-full pb-8">
      {/* 1. FULL-WIDTH TALL BIG BANNER ON TOP */}
      {bannerItems.length > 0 && (
        <div className="w-full bg-[#070709]">
          <div
            className="group relative w-full h-[430px] sm:h-[520px] lg:h-[600px] overflow-hidden bg-black select-none touch-pan-y"
            onTouchStart={handleTouchStart}
            onTouchMove={handleTouchMove}
            onTouchEnd={handleTouchEnd}
          >
            {/* Smooth Sliding Banner Track */}
            <div
              className="flex h-full transition-transform duration-500 ease-out will-change-transform"
              style={{ transform: `translateX(-${currentBannerIndex * 100}%)` }}
            >
              {bannerItems.map((entry) => (
                <div
                  key={`banner_${entry.kind}_${entry.id}`}
                  role="button"
                  tabIndex={0}
                  onClick={() => handleBannerClick(entry)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handleOpenEntry(entry);
                    }
                  }}
                  aria-label={`Open ${entry.title}`}
                  className="relative flex-none w-full h-full cursor-pointer overflow-hidden"
                >
                  <BannerImageWithFallback
                    src={entry.posterUrl || entry.backdropUrl}
                    title={entry.title}
                    kind={entry.kind}
                  />

                  {/* Deep Cinema Gradient Scrim */}
                  <div className="absolute inset-0 bg-gradient-to-t from-[#070709] via-[#070709]/45 to-black/15" />

                  {/* Big White Bold Title at Bottom */}
                  <div className="absolute inset-x-0 bottom-0 max-w-5xl mx-auto px-4 sm:px-6 pb-6 sm:pb-10">
                    <p className="text-xs sm:text-sm font-semibold text-gray-200 mb-1.5 flex items-center gap-2">
                      <span>{entry.year}</span>
                      <span aria-hidden="true">·</span>
                      <span>{entry.genre}</span>
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1 tabular-nums">
                        <Flame className="w-3.5 h-3.5 text-[#FF5A1F] fill-[#FF5A1F]" />
                        {formatCompactViews(entry.viewsCount)}
                      </span>
                    </p>
                    <h1 className="text-3xl sm:text-5xl lg:text-6xl font-black text-white font-['Outfit'] tracking-tight leading-none text-balance drop-shadow-[0_4px_18px_rgba(0,0,0,0.95)]">
                      {entry.title}
                    </h1>
                  </div>
                </div>
              ))}
            </div>

            {/* Subtle Desktop Left/Right Controls */}
            {bannerItems.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setCurrentBannerIndex((prev) => (prev - 1 + bannerItems.length) % bannerItems.length);
                  }}
                  aria-label="Previous banner"
                  className="hidden sm:flex absolute left-4 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-black/55 hover:bg-[#E50914] text-white items-center justify-center opacity-0 group-hover:opacity-100 transition-all cursor-pointer z-20"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setCurrentBannerIndex((prev) => (prev + 1) % bannerItems.length);
                  }}
                  aria-label="Next banner"
                  className="hidden sm:flex absolute right-4 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-black/55 hover:bg-[#E50914] text-white items-center justify-center opacity-0 group-hover:opacity-100 transition-all cursor-pointer z-20"
                >
                  <ChevronRight className="w-5 h-5" />
                </button>
              </>
            )}
          </div>

          {/* Dots Under Banner */}
          {bannerItems.length > 1 && (
            <div className="flex items-center justify-center gap-2 py-3 bg-[#070709]">
              {bannerItems.map((b, idx) => (
                <button
                  key={`dot_${b.id}`}
                  type="button"
                  onClick={() => setCurrentBannerIndex(idx)}
                  aria-label={`Show banner ${idx + 1}: ${b.title}`}
                  className={`h-2 rounded-full transition-all duration-300 cursor-pointer ${
                    idx === currentBannerIndex
                      ? 'w-7 bg-[#E50914]'
                      : 'w-2 bg-white/30 hover:bg-white/60'
                  }`}
                />
              ))}
            </div>
          )}
        </div>
      )}

      {/* 2. 6 HORIZONTAL SLIDING MOVIEBOX ROWS */}
      <div className="space-y-7 sm:space-y-9 pt-4">
        {sectionRows.map((section) => (
          <HorizontalMovieBoxRow
            key={`${mode}_${section.key}`}
            title={section.title}
            hasFireIcon={section.hasFireIcon}
            isUpcoming={section.isUpcoming}
            emptyText={section.emptyText}
            items={section.items}
            onOpenItem={handleOpenEntry}
            isMediaReminded={isMediaReminded}
            onToggleRemind={toggleMediaReminder}
          />
        ))}
      </div>
    </div>
  );
};
