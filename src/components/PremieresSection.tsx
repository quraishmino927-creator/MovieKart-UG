import React, { useEffect, useMemo, useState } from 'react';
import { useMovieContext } from '../context/MovieContext';
import { Premiere, PremiereStatus } from '../types';
import {
  resolvePremiereStatus,
  formatStartsInCountdown,
  formatPremiereDateTime,
} from '../lib/premieres';
import { toGoogleDriveThumbnailUrl } from '../lib/offlineDownloads';
import {
  Bell,
  BellRing,
  Clapperboard,
  Clock,
  Eye,
  Film,
  Loader2,
  Play,
  Radio,
} from 'lucide-react';

type PremiereFilter = 'all' | 'live' | 'upcoming' | 'past';

interface PremiereCardProps {
  premiere: Premiere;
  status: PremiereStatus;
  nowMs: number;
  reminded: boolean;
  onPlay: (premiere: Premiere) => void;
  onToggleReminder: (premiereId: string) => void;
}

const PremiereCard: React.FC<PremiereCardProps> = ({
  premiere,
  status,
  nowMs,
  reminded,
  onPlay,
  onToggleReminder,
}) => {
  const [imgError, setImgError] = useState(false);
  const viewsCount = Math.max(0, Math.floor(premiere.viewsCount || 0));
  const countdownText =
    status === 'upcoming' ? formatStartsInCountdown(premiere.startTime, nowMs) : '';

  return (
    <article className="flex flex-col rounded-2xl bg-[#121217] border border-white/10 overflow-hidden shadow-lg hover:border-white/20 transition-all duration-200">
      {/* Poster / Backdrop */}
      <div
        onClick={() => {
          if (status === 'live' || status === 'past') onPlay(premiere);
        }}
        className={`group relative aspect-video w-full overflow-hidden bg-[#181822] ${
          status === 'live' || status === 'past' ? 'cursor-pointer' : ''
        }`}
      >
        {premiere.posterUrl && !imgError ? (
          <img
            src={toGoogleDriveThumbnailUrl(premiere.posterUrl)}
            alt={premiere.title}
            onError={() => setImgError(true)}
            referrerPolicy="no-referrer"
            loading="lazy"
            className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center p-4 bg-gradient-to-br from-[#201014] via-[#121218] to-black text-center">
            <Clapperboard className="w-9 h-9 text-[#E50914] mb-2" />
            <p className="text-xs font-bold text-gray-200 line-clamp-1">{premiere.title}</p>
          </div>
        )}

        {/* Scrim for high-contrast media overlay */}
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/85 via-black/25 to-transparent" />

        {/* Hover Play Indicator for LIVE and PAST */}
        {(status === 'live' || status === 'past') && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity duration-200">
            <div className="w-12 h-12 rounded-full bg-[#E50914] text-white flex items-center justify-center shadow-xl shadow-red-600/40">
              <Play className="w-5 h-5 fill-white translate-x-0.5" />
            </div>
          </div>
        )}

        {/* Status Indicator (top-left) */}
        <div className="absolute top-3 left-3 flex items-center gap-2">
          {status === 'live' && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#E50914] text-white text-[11px] font-extrabold tracking-wide shadow-md">
              <Radio className="w-3.5 h-3.5" />
              <span>LIVE NOW</span>
            </span>
          )}
          {status === 'upcoming' && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-black/80 text-amber-300 border border-amber-400/40 text-[11px] font-extrabold tracking-wide">
              <Clock className="w-3.5 h-3.5" />
              <span>UPCOMING</span>
            </span>
          )}
          {status === 'past' && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-black/80 text-gray-200 border border-white/15 text-[11px] font-extrabold tracking-wide">
              <Film className="w-3.5 h-3.5" />
              <span>REPLAY</span>
            </span>
          )}
        </div>

        {/* Bottom-left countdown overlay for UPCOMING premieres */}
        {status === 'upcoming' && (
          <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-black/85 border border-white/15 text-xs font-extrabold text-[#25D366] font-mono tabular-nums tracking-wide">
              {countdownText}
            </span>
          </div>
        )}
      </div>

      {/* Content */}
      <div className="p-4 flex flex-col justify-between flex-1 gap-4">
        <div className="space-y-2">
          <h3 className="text-base sm:text-lg font-extrabold text-white font-['Outfit'] leading-snug line-clamp-2">
            {premiere.title}
          </h3>

          {/* Clean unboxed metadata with typographic separators */}
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-gray-400 tabular-nums">
            <span className="text-[#25D366] font-bold">100% FREE</span>
            {premiere.genre && (
              <>
                <span aria-hidden="true">·</span>
                <span>{premiere.genre}</span>
              </>
            )}
            {premiere.vjName && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-red-400 font-semibold">{premiere.vjName}</span>
              </>
            )}
            {premiere.duration && (
              <>
                <span aria-hidden="true">·</span>
                <span>{premiere.duration}</span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1 text-gray-300">
              <Eye className="w-3.5 h-3.5 text-[#E50914]" />
              <span>
                {viewsCount.toLocaleString()} {viewsCount === 1 ? 'view' : 'views'}
              </span>
            </span>
          </div>

          {premiere.description && (
            <p className="text-xs sm:text-sm text-gray-400 line-clamp-2 leading-relaxed">
              {premiere.description}
            </p>
          )}

          {status === 'upcoming' && (
            <div className="pt-1 space-y-1">
              <p className="text-xs font-extrabold text-[#25D366] font-mono tabular-nums">
                {countdownText}
              </p>
              <p className="text-[11px] text-gray-400">
                Scheduled: {formatPremiereDateTime(premiere.startTime)}
              </p>
            </div>
          )}
        </div>

        {/* Strict Action Button per Status — NO Pay / Unlock / Premium / Subscribe */}
        <div className="pt-2 border-t border-white/5">
          {status === 'live' && (
            <button
              type="button"
              onClick={() => onPlay(premiere)}
              className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#E50914] hover:bg-red-700 text-white font-extrabold text-xs sm:text-sm flex items-center justify-center gap-2 shadow-lg shadow-red-600/30 transition-all active:scale-[0.98] cursor-pointer whitespace-nowrap"
            >
              <Play className="w-4 h-4 fill-white shrink-0" />
              <span>Join now - FREE</span>
            </button>
          )}

          {status === 'upcoming' && (
            <div className="space-y-1.5">
              <button
                type="button"
                aria-pressed={reminded}
                onClick={() => onToggleReminder(premiere.id)}
                className={`w-full min-h-[44px] px-4 py-2.5 rounded-xl font-extrabold text-xs sm:text-sm flex items-center justify-center gap-2 border transition-all active:scale-[0.98] cursor-pointer whitespace-nowrap ${
                  reminded
                    ? 'bg-[#25D366] hover:bg-[#1ebe5d] text-black border-[#25D366] shadow-md shadow-[#25D366]/25'
                    : 'bg-[#1a1a25] hover:bg-[#232333] text-white border-white/15'
                }`}
              >
                {reminded ? (
                  <BellRing className="w-4 h-4 shrink-0" />
                ) : (
                  <Bell className="w-4 h-4 text-[#25D366] shrink-0" />
                )}
                <span>Remind Me - FREE</span>
              </button>
              {reminded && (
                <p className="text-[11px] text-center font-semibold text-[#25D366]">
                  Reminder is ON — we will notify you when this premiere begins.
                </p>
              )}
            </div>
          )}

          {status === 'past' && (
            <button
              type="button"
              onClick={() => onPlay(premiere)}
              className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-black font-extrabold text-xs sm:text-sm flex items-center justify-center gap-2 shadow-lg shadow-[#25D366]/20 transition-all active:scale-[0.98] cursor-pointer whitespace-nowrap"
            >
              <Play className="w-4 h-4 fill-black shrink-0" />
              <span>Watch the movie - FREE</span>
            </button>
          )}
        </div>
      </div>
    </article>
  );
};

export const PremieresSection: React.FC = () => {
  const {
    premieres,
    premieresLoading,
    playPremiere,
    togglePremiereReminder,
    isPremiereReminded,
  } = useMovieContext();

  const [filter, setFilter] = useState<PremiereFilter>('all');
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [heroImgError, setHeroImgError] = useState(false);

  // Live 1-second timer for UPCOMING "STARTS IN HH:MM:SS" countdowns and auto LIVE transition
  useEffect(() => {
    const timer = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const enriched = useMemo(() => {
    const orderRank: Record<PremiereStatus, number> = {
      live: 0,
      upcoming: 1,
      past: 2,
    };

    return premieres
      .map((premiere) => ({
        premiere,
        status: resolvePremiereStatus(premiere, nowMs),
      }))
      .sort((a, b) => {
        const rankDiff = orderRank[a.status] - orderRank[b.status];
        if (rankDiff !== 0) return rankDiff;
        if (a.status === 'upcoming') {
          return a.premiere.startTime - b.premiere.startTime;
        }
        return (b.premiere.startTime || 0) - (a.premiere.startTime || 0);
      });
  }, [premieres, nowMs]);

  const counts = useMemo(() => {
    let live = 0;
    let upcoming = 0;
    let past = 0;
    for (const item of enriched) {
      if (item.status === 'live') live += 1;
      else if (item.status === 'upcoming') upcoming += 1;
      else past += 1;
    }
    return { all: enriched.length, live, upcoming, past };
  }, [enriched]);

  const filtered = useMemo(() => {
    if (filter === 'all') return enriched;
    return enriched.filter((entry) => entry.status === filter);
  }, [enriched, filter]);

  const featuredEntry = filtered[0] || null;
  const remainingEntries = featuredEntry ? filtered.slice(1) : [];

  useEffect(() => {
    setHeroImgError(false);
  }, [featuredEntry?.premiere.id]);

  return (
    <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
      {/* Page Header — 100% Free Banner Info (No payment, no subscription, no coins, no login) */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-white/10 pb-5">
        <div className="space-y-1.5">
          <h1 className="text-2xl sm:text-3xl font-extrabold text-white font-['Outfit'] tracking-tight">
            MovieKart Premieres
          </h1>
          <p className="text-xs sm:text-sm text-gray-400">
            All Premieres are <span className="text-[#25D366] font-bold">100% FREE</span> for everyone · No payment · No subscription · No login required
          </p>
        </div>

        {/* Interactive Status Filter Tabs */}
        <div
          role="tablist"
          aria-label="Filter Premieres"
          className="flex items-center gap-1.5 bg-[#121217] p-1 rounded-xl border border-white/10 overflow-x-auto no-scrollbar"
        >
          {(
            [
              { id: 'all', label: `All (${counts.all})` },
              { id: 'live', label: `Live (${counts.live})` },
              { id: 'upcoming', label: `Upcoming (${counts.upcoming})` },
              { id: 'past', label: `Past (${counts.past})` },
            ] as { id: PremiereFilter; label: string }[]
          ).map((tab) => {
            const active = filter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setFilter(tab.id)}
                className={`min-h-[40px] px-3.5 py-2 rounded-lg text-xs sm:text-sm font-bold whitespace-nowrap shrink-0 transition-colors cursor-pointer tabular-nums ${
                  active
                    ? 'bg-[#E50914] text-white shadow-sm'
                    : 'text-gray-300 hover:text-white hover:bg-white/5'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Loading State */}
      {premieresLoading ? (
        <div className="py-20 flex flex-col items-center justify-center text-center gap-3">
          <Loader2 className="w-8 h-8 text-[#E50914] animate-spin" />
          <p className="text-sm font-semibold text-gray-300">Loading Free Premieres...</p>
        </div>
      ) : filtered.length === 0 ? (
        /* Empty State */
        <div className="py-16 px-6 text-center rounded-3xl bg-[#111117] border border-white/10 space-y-3">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-[#E50914]/15 border border-[#E50914]/30 flex items-center justify-center text-[#E50914]">
            <Clapperboard className="w-7 h-7" />
          </div>
          <h2 className="text-lg sm:text-xl font-extrabold text-white font-['Outfit']">
            {premieres.length === 0
              ? 'No Premieres Scheduled Yet'
              : `No ${filter} premieres right now`}
          </h2>
          <p className="text-xs sm:text-sm text-gray-400 max-w-md mx-auto leading-relaxed">
            {premieres.length === 0
              ? 'New MovieKart UG Premieres added by Admin will appear here immediately — always 100% FREE to watch with no login or payment required.'
              : 'Check another filter tab to browse Live, Upcoming, or Past free premieres.'}
          </p>
        </div>
      ) : (
        <div className="space-y-8">
          {/* Featured Premiere Spotlight */}
          {featuredEntry && (
            <div className="relative rounded-3xl overflow-hidden bg-[#121217] border border-white/10 shadow-2xl">
              <div className="grid grid-cols-1 lg:grid-cols-12 items-stretch">
                {/* Media Column */}
                <div
                  onClick={() => {
                    if (featuredEntry.status === 'live' || featuredEntry.status === 'past') {
                      playPremiere(featuredEntry.premiere);
                    }
                  }}
                  className={`group relative lg:col-span-7 aspect-video lg:aspect-auto lg:min-h-[340px] bg-[#181822] overflow-hidden ${
                    featuredEntry.status === 'live' || featuredEntry.status === 'past'
                      ? 'cursor-pointer'
                      : ''
                  }`}
                >
                  {(featuredEntry.premiere.backdropUrl || featuredEntry.premiere.posterUrl) &&
                  !heroImgError ? (
                    <img
                      src={toGoogleDriveThumbnailUrl(featuredEntry.premiere.backdropUrl || featuredEntry.premiere.posterUrl)}
                      alt={featuredEntry.premiere.title}
                      onError={() => setHeroImgError(true)}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                    />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-[#241016] via-[#111117] to-black p-8">
                      <Clapperboard className="w-14 h-14 text-[#E50914] mb-3" />
                      <span className="text-sm font-bold text-gray-300">MovieKart UG Premiere</span>
                    </div>
                  )}
                  <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent lg:bg-gradient-to-r lg:from-transparent lg:via-black/20 lg:to-[#121217]" />

                  <div className="absolute top-4 left-4">
                    {featuredEntry.status === 'live' && (
                      <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-[#E50914] text-white text-xs font-extrabold tracking-wide shadow-lg">
                        <Radio className="w-3.5 h-3.5" />
                        <span>LIVE PREMIERE</span>
                      </span>
                    )}
                    {featuredEntry.status === 'upcoming' && (
                      <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-black/85 text-amber-300 border border-amber-400/40 text-xs font-extrabold tracking-wide">
                        <Clock className="w-3.5 h-3.5" />
                        <span>UPCOMING PREMIERE</span>
                      </span>
                    )}
                    {featuredEntry.status === 'past' && (
                      <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-black/85 text-gray-200 border border-white/15 text-xs font-extrabold tracking-wide">
                        <Film className="w-3.5 h-3.5" />
                        <span>PAST PREMIERE</span>
                      </span>
                    )}
                  </div>
                </div>

                {/* Details & Action Column */}
                <div className="lg:col-span-5 p-5 sm:p-7 flex flex-col justify-between gap-5">
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-gray-400 tabular-nums">
                      <span className="text-[#25D366] font-extrabold">100% FREE</span>
                      {featuredEntry.premiere.genre && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{featuredEntry.premiere.genre}</span>
                        </>
                      )}
                      {featuredEntry.premiere.vjName && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-red-400 font-semibold">
                            {featuredEntry.premiere.vjName}
                          </span>
                        </>
                      )}
                      {featuredEntry.premiere.duration && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{featuredEntry.premiere.duration}</span>
                        </>
                      )}
                    </div>

                    <h2 className="text-2xl sm:text-3xl font-extrabold text-white font-['Outfit'] leading-tight">
                      {featuredEntry.premiere.title}
                    </h2>

                    {featuredEntry.premiere.description && (
                      <p className="text-xs sm:text-sm text-gray-300 leading-relaxed line-clamp-3">
                        {featuredEntry.premiere.description}
                      </p>
                    )}

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-400 tabular-nums pt-1">
                      <span className="inline-flex items-center gap-1.5 text-gray-300">
                        <Eye className="w-3.5 h-3.5 text-[#E50914]" />
                        <span>
                          {Math.max(0, featuredEntry.premiere.viewsCount || 0).toLocaleString()}{' '}
                          {(featuredEntry.premiere.viewsCount || 0) === 1 ? 'view' : 'views'}
                        </span>
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{formatPremiereDateTime(featuredEntry.premiere.startTime)}</span>
                    </div>

                    {featuredEntry.status === 'upcoming' && (
                      <div className="pt-2">
                        <p className="text-base sm:text-lg font-extrabold text-[#25D366] font-mono tabular-nums tracking-wide">
                          {formatStartsInCountdown(featuredEntry.premiere.startTime, nowMs)}
                        </p>
                      </div>
                    )}
                  </div>

                  {/* Single Allowed Primary CTA Button */}
                  <div className="pt-3 border-t border-white/10">
                    {featuredEntry.status === 'live' && (
                      <button
                        type="button"
                        onClick={() => playPremiere(featuredEntry.premiere)}
                        className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-[#E50914] hover:bg-red-700 text-white font-extrabold text-sm flex items-center justify-center gap-2 shadow-xl shadow-red-600/30 transition-all active:scale-[0.98] cursor-pointer whitespace-nowrap"
                      >
                        <Play className="w-5 h-5 fill-white shrink-0" />
                        <span>Join now - FREE</span>
                      </button>
                    )}

                    {featuredEntry.status === 'upcoming' && (
                      <div className="space-y-2">
                        <button
                          type="button"
                          aria-pressed={isPremiereReminded(featuredEntry.premiere.id)}
                          onClick={() => void togglePremiereReminder(featuredEntry.premiere.id)}
                          className={`w-full min-h-[48px] px-5 py-3 rounded-xl font-extrabold text-sm flex items-center justify-center gap-2 border transition-all active:scale-[0.98] cursor-pointer whitespace-nowrap ${
                            isPremiereReminded(featuredEntry.premiere.id)
                              ? 'bg-[#25D366] hover:bg-[#1ebe5d] text-black border-[#25D366] shadow-lg shadow-[#25D366]/25'
                              : 'bg-[#1a1a25] hover:bg-[#242434] text-white border-white/15'
                          }`}
                        >
                          {isPremiereReminded(featuredEntry.premiere.id) ? (
                            <BellRing className="w-5 h-5 shrink-0" />
                          ) : (
                            <Bell className="w-5 h-5 text-[#25D366] shrink-0" />
                          )}
                          <span>Remind Me - FREE</span>
                        </button>
                        {isPremiereReminded(featuredEntry.premiere.id) && (
                          <p className="text-xs text-center font-semibold text-[#25D366]">
                            Reminder is ON — you will be alerted when this premiere starts.
                          </p>
                        )}
                      </div>
                    )}

                    {featuredEntry.status === 'past' && (
                      <button
                        type="button"
                        onClick={() => playPremiere(featuredEntry.premiere)}
                        className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-black font-extrabold text-sm flex items-center justify-center gap-2 shadow-xl shadow-[#25D366]/25 transition-all active:scale-[0.98] cursor-pointer whitespace-nowrap"
                      >
                        <Play className="w-5 h-5 fill-black shrink-0" />
                        <span>Watch the movie - FREE</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Remaining Premieres Grid */}
          {remainingEntries.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
              {remainingEntries.map(({ premiere, status }) => (
                <PremiereCard
                  key={premiere.id}
                  premiere={premiere}
                  status={status}
                  nowMs={nowMs}
                  reminded={isPremiereReminded(premiere.id)}
                  onPlay={playPremiere}
                  onToggleReminder={(id) => void togglePremiereReminder(id)}
                />
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
};
