import React, { useState, useEffect } from 'react';
import { useMovieContext } from '../context/MovieContext';
import { CommentsSection } from './CommentsSection';
import {
  X,
  Play,
  Plus,
  Check,
  Star,
  Download,
  CheckCircle2,
  Loader2,
  Layers,
  ChevronDown,
  Eye,
  LogIn,
  Search
} from 'lucide-react';
import { Episode } from '../types';
import { sortSeasonsAndEpisodes } from '../lib/episodeSorting';
import { toGoogleDriveThumbnailUrl } from '../lib/offlineDownloads';
import { WHATSAPP_DISPLAY_NUMBER, WHATSAPP_URL } from '../lib/whatsapp';

function formatViewCount(views?: number): string {
  const n = Math.max(0, Math.floor(views || 0));
  return `${n.toLocaleString()} ${n === 1 ? 'view' : 'views'}`;
}

export const TVShowDetailsModal: React.FC = () => {
  const {
    selectedShowForDetails,
    closeShowDetails,
    playEpisode,
    playTrailer,
    toggleWatchlist,
    isInWatchlist,
    startDownload,
    getDownloadStatus,
    downloadsEnabled,
    rateTVShow,
    currentUser,
    setActiveTab,
    continueWatchingList,
    watchHistory
  } = useMovieContext();

  const [selectedSeasonNumber, setSelectedSeasonNumber] = useState<number>(1);
  const [selectedVJId, setSelectedVJId] = useState<string | undefined>(undefined);
  const [hoverRating, setHoverRating] = useState<number>(0);
  const [episodeSearch, setEpisodeSearch] = useState<string>('');

  // Always default to Season 1 (or lowest available season) when opening a TV show
  useEffect(() => {
    if (!selectedShowForDetails) return;
    const showSeasons = [...(selectedShowForDetails.seasons || [])].sort(
      (a, b) => (Number(a.seasonNumber) || 0) - (Number(b.seasonNumber) || 0)
    );
    const hasSeason1 = showSeasons.some((s) => Number(s.seasonNumber) === 1);
    const defaultNum = hasSeason1
      ? 1
      : showSeasons.length > 0
        ? Number(showSeasons[0].seasonNumber) || 1
        : 1;
    setSelectedSeasonNumber(defaultNum);
    setSelectedVJId(undefined);
    setEpisodeSearch('');
  }, [selectedShowForDetails?.id]);

  if (!selectedShowForDetails) return null;

  const show = selectedShowForDetails;
  const inWatchlist = isInWatchlist(show.id);
  const seasons = sortSeasonsAndEpisodes(show.seasons || []);
  const hasTrailer = Boolean(show.trailerUrl && show.trailerUrl.trim());
  const viewsCount = Math.max(0, Math.floor(show.viewsCount || 0));
  const ratingsCount = show.ratingsCount || 0;
  const hasRatings = ratingsCount > 0 && (show.rating5 || 0) > 0;
  const currentRating5 = hasRatings ? (show.rating5 as number) : 0;
  const userRatedScore = show.userRating;

  const currentSeason =
    seasons.find((s) => Number(s.seasonNumber) === Number(selectedSeasonNumber)) ||
    seasons[0] || {
      seasonNumber: 1,
      title: 'Season 1',
      episodes: []
    };

  const tracks = show.vjTracks || [];
  const activeTrack = selectedVJId
    ? tracks.find((t) => t.id === selectedVJId)
    : tracks.find((t) => t.isDefault) || tracks[0];

  // Find last watched episode from Continue Watching or Watch History
  const allEpisodeIds = new Set(
    seasons.flatMap((s) => s.episodes.map((ep) => ep.id))
  );
  const normalizedTitle = show.title.trim().toLowerCase();

  const lastContinueItem = continueWatchingList.find(
    (item) =>
      item.type === 'episode' &&
      (allEpisodeIds.has(item.itemId) ||
        (item.showTitle && item.showTitle.trim().toLowerCase() === normalizedTitle))
  );
  const lastHistoryItem = !lastContinueItem
    ? watchHistory.find(
        (item) =>
          item.type === 'episode' &&
          (allEpisodeIds.has(item.itemId) ||
            (item.showTitle && item.showTitle.trim().toLowerCase() === normalizedTitle))
      )
    : undefined;

  const findEpisodeByRef = (
    itemId?: string,
    seasonNum?: number,
    epNum?: number
  ): { seasonNumber: number; episode: Episode } | null => {
    for (const s of seasons) {
      for (const ep of s.episodes) {
        if (itemId && ep.id === itemId) {
          return { seasonNumber: s.seasonNumber, episode: ep };
        }
        if (
          seasonNum !== undefined &&
          epNum !== undefined &&
          s.seasonNumber === seasonNum &&
          ep.episodeNumber === epNum
        ) {
          return { seasonNumber: s.seasonNumber, episode: ep };
        }
      }
    }
    return null;
  };

  const lastWatchedRef = lastContinueItem
    ? findEpisodeByRef(
        lastContinueItem.itemId,
        lastContinueItem.seasonNumber,
        lastContinueItem.episodeNumber
      )
    : lastHistoryItem
      ? findEpisodeByRef(
          lastHistoryItem.itemId,
          lastHistoryItem.seasonNumber,
          lastHistoryItem.episodeNumber
        )
      : null;

  const nextEpisodeRef: { seasonNumber: number; episode: Episode } | null = (() => {
    if (!lastWatchedRef) return null;
    const flatEps: { seasonNumber: number; episode: Episode }[] = [];
    seasons.forEach((s) => {
      s.episodes.forEach((ep) => {
        flatEps.push({ seasonNumber: s.seasonNumber, episode: ep });
      });
    });
    const idx = flatEps.findIndex((x) => x.episode.id === lastWatchedRef.episode.id);
    if (idx >= 0 && idx + 1 < flatEps.length) {
      return flatEps[idx + 1];
    }
    return null;
  })();

  const handlePlayEp = (episode: Episode, seasonNumOverride?: number) => {
    closeShowDetails();
    playEpisode(show, seasonNumOverride ?? currentSeason.seasonNumber, episode, activeTrack?.id);
  };

  const handleDownloadEpisode = (episode: Episode) => {
    startDownload({
      id: episode.id,
      title: `${show.title} - S${currentSeason.seasonNumber}:E${episode.episodeNumber}`,
      genre: show.genre,
      posterUrl: episode.thumbnailUrl || show.posterUrl,
      videoUrl: episode.videoUrl,
      fileSizeMb: episode.fileSizeMb || 240,
      isEpisode: true,
      episodeTitle: episode.title
    });
  };

  const handleRequireLogin = () => {
    closeShowDetails();
    setActiveTab('profile');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-0 sm:p-4 bg-black/85 backdrop-blur-md overflow-y-auto">
      <div className="relative w-full max-w-4xl my-auto bg-[#0f0f16] border border-white/10 rounded-none sm:rounded-3xl shadow-2xl overflow-hidden transition-all text-white">
        {/* Close Button */}
        <button
          type="button"
          onClick={closeShowDetails}
          aria-label="Close modal"
          className="absolute top-4 right-4 z-30 p-2 rounded-full bg-black/70 hover:bg-black/90 text-white border border-white/20 transition-all hover:scale-105 cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>

        {/* Hero Backdrop Header */}
        <div className="relative h-64 sm:h-80 w-full overflow-hidden bg-black">
          <img
            src={toGoogleDriveThumbnailUrl(show.backdropUrl || show.posterUrl)}
            alt={show.title}
            className="w-full h-full object-cover filter brightness-[0.6]"
            referrerPolicy="no-referrer"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#0f0f16] via-[#0f0f16]/60 to-transparent" />

          {/* Header metadata */}
          <div className="absolute bottom-4 left-4 sm:left-6 right-4">
            <div className="flex flex-wrap items-center gap-2 text-xs mb-1.5">
              <span className="bg-[#E50914] font-bold px-2 py-0.5 rounded text-[11px] uppercase tracking-wide">
                TV Series · {show.englishGenre || show.genre}
              </span>
              {show.language === 'English Original' ? (
                <span className="bg-white/15 border border-white/25 text-white font-bold px-2 py-0.5 rounded text-[11px]">
                  Original English
                </span>
              ) : (
                <span className="bg-red-950/60 border border-red-500/40 text-red-300 font-bold px-2 py-0.5 rounded text-[11px]">
                  {show.vjName || activeTrack?.name || 'VJ Junior'} ({activeTrack?.language || 'Luganda'})
                </span>
              )}
              <span className="text-amber-400 font-bold flex items-center gap-1 tabular-nums">
                <Star className={`w-3.5 h-3.5 ${hasRatings ? 'fill-amber-400 text-amber-400' : 'text-amber-400/70'}`} />
                {hasRatings ? `${currentRating5.toFixed(1)} / 5 (${ratingsCount})` : 'No ratings yet'}
              </span>
              <span className="text-gray-500">·</span>
              <span className="text-gray-300 tabular-nums">{show.year}</span>
              <span className="text-gray-500">·</span>
              <span className="text-gray-300 tabular-nums">
                {seasons.length} {seasons.length === 1 ? 'Season' : 'Seasons'}
              </span>
              <span className="text-gray-500">·</span>
              <span className="border border-white/20 px-1.5 py-0.5 rounded text-[10px] text-gray-300">
                {show.quality}
              </span>
            </div>

            <h2 className="text-2xl sm:text-4xl font-extrabold font-['Outfit'] tracking-tight leading-tight">
              {show.title}
            </h2>

            {/* Real View Count under TV Show Title */}
            <div className="mt-1.5 flex flex-wrap items-center gap-3 text-xs sm:text-sm text-gray-300 font-semibold tabular-nums">
              <span className="inline-flex items-center gap-1.5">
                <Eye className="w-4 h-4 text-red-400" />
                <span>{formatViewCount(viewsCount)}</span>
              </span>
              {userRatedScore && (
                <>
                  <span className="text-gray-500">·</span>
                  <span className="text-amber-300 text-xs">Your rating: {userRatedScore}★</span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Modal Body */}
        <div className="p-4 sm:p-6 space-y-6">
          {/* Action Row: Play + ▶ Trailer (hidden if no trailer link) + Watchlist */}
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-white/5">
            <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
              {lastWatchedRef ? (
                <button
                  type="button"
                  onClick={() => handlePlayEp(lastWatchedRef.episode, lastWatchedRef.seasonNumber)}
                  className="flex items-center gap-2 px-5 sm:px-6 py-2.5 bg-[#E50914] hover:bg-red-700 active:scale-95 text-white font-bold text-sm rounded-xl shadow-lg shadow-red-600/30 transition-all cursor-pointer whitespace-nowrap"
                >
                  <Play className="w-4 h-4 fill-white" />
                  <span>
                    Continue Watching S{lastWatchedRef.seasonNumber} E{lastWatchedRef.episode.episodeNumber}
                  </span>
                </button>
              ) : currentSeason.episodes.length > 0 ? (
                <button
                  type="button"
                  onClick={() => handlePlayEp(currentSeason.episodes[0])}
                  className="flex items-center gap-2 px-5 sm:px-6 py-2.5 bg-[#E50914] hover:bg-red-700 active:scale-95 text-white font-bold text-sm rounded-xl shadow-lg shadow-red-600/30 transition-all cursor-pointer whitespace-nowrap"
                >
                  <Play className="w-4 h-4 fill-white" />
                  <span>Watch S{currentSeason.seasonNumber} E1</span>
                </button>
              ) : null}

              {nextEpisodeRef && (
                <button
                  type="button"
                  onClick={() => handlePlayEp(nextEpisodeRef.episode, nextEpisodeRef.seasonNumber)}
                  className="flex items-center gap-2 px-4 sm:px-5 py-2.5 bg-white/10 hover:bg-white/20 active:scale-95 text-white font-bold text-sm rounded-xl border border-white/15 transition-all cursor-pointer whitespace-nowrap"
                >
                  <Play className="w-3.5 h-3.5 fill-white" />
                  <span>
                    Next Episode · S{nextEpisodeRef.seasonNumber} E{nextEpisodeRef.episode.episodeNumber}
                  </span>
                </button>
              )}

              {/* ▶ Trailer Button (Shown ONLY if TV show has a trailer link) */}
              {hasTrailer && (
                <button
                  type="button"
                  onClick={() => {
                    closeShowDetails();
                    playTrailer(show);
                  }}
                  className="flex items-center gap-2 px-4 sm:px-5 py-2.5 rounded-xl font-bold text-sm bg-gradient-to-r from-red-950/75 via-[#181822] to-[#14141c] hover:from-red-900 hover:to-[#1f1f2b] text-white border border-red-500/50 hover:border-red-400 active:scale-95 transition-all cursor-pointer whitespace-nowrap"
                >
                  <Play className="w-4 h-4 fill-red-400 text-red-400" />
                  <span>Trailer</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => toggleWatchlist(show.id)}
                className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-medium border transition-colors cursor-pointer whitespace-nowrap ${
                  inWatchlist
                    ? 'bg-[#E50914] text-white border-red-500'
                    : 'bg-white/5 hover:bg-white/10 text-gray-200 border-white/10'
                }`}
              >
                {inWatchlist ? <Check className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
                <span>{inWatchlist ? 'In Watchlist' : 'Watchlist'}</span>
              </button>
            </div>

            {/* VJ Audio selection */}
            {tracks.length > 0 && (
              <div className="flex items-center gap-2">
                <span className="text-xs text-gray-400">Audio:</span>
                <select
                  value={activeTrack?.id || ''}
                  onChange={(e) => setSelectedVJId(e.target.value)}
                  className="bg-[#181824] text-xs font-bold text-red-400 border border-white/10 rounded-xl px-2.5 py-1.5 focus:outline-none cursor-pointer"
                >
                  {tracks.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({t.language})
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {/* Real 5-Star Rating Bar for TV Show */}
          <div className="bg-[#14141d] border border-white/10 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3.5">
              <div className="flex flex-col items-center justify-center bg-black/50 border border-white/10 rounded-xl px-3 py-2 min-w-[96px] text-center">
                {hasRatings ? (
                  <>
                    <div className="flex items-center gap-1 text-xl font-extrabold text-amber-400 font-['Outfit'] tabular-nums">
                      <Star className="w-4 h-4 fill-amber-400 text-amber-400" />
                      <span>{currentRating5.toFixed(1)}</span>
                    </div>
                    <span className="text-[10px] text-gray-400 tabular-nums">
                      {ratingsCount} {ratingsCount === 1 ? 'rating' : 'ratings'}
                    </span>
                  </>
                ) : (
                  <span className="text-[11px] font-bold text-gray-300">No ratings yet</span>
                )}
              </div>

              <div>
                <h4 className="text-sm font-bold text-white font-['Outfit']">Rate this Series</h4>
                <p className="text-xs text-gray-400">
                  {!currentUser
                    ? 'Log in to tap stars (1–5) and rate'
                    : userRatedScore
                      ? `Your rating: ${userRatedScore}★ · Tap to update`
                      : 'Tap stars (1–5) to rate this TV show'}
                </p>
              </div>
            </div>

            {currentUser ? (
              <div className="flex items-center gap-1">
                {[1, 2, 3, 4, 5].map((starValue) => {
                  const isHighlighted = (hoverRating || userRatedScore || 0) >= starValue;
                  return (
                    <button
                      key={starValue}
                      type="button"
                      onMouseEnter={() => setHoverRating(starValue)}
                      onMouseLeave={() => setHoverRating(0)}
                      onClick={() => rateTVShow(show.id, starValue)}
                      className="p-1 rounded-lg hover:scale-125 active:scale-95 transition-all cursor-pointer"
                      aria-label={`Rate ${starValue} star${starValue > 1 ? 's' : ''}`}
                    >
                      <Star
                        className={`w-6 h-6 transition-colors ${
                          isHighlighted ? 'fill-amber-400 text-amber-400' : 'text-gray-600 hover:text-gray-400'
                        }`}
                      />
                    </button>
                  );
                })}
              </div>
            ) : (
              <button
                type="button"
                onClick={handleRequireLogin}
                className="self-start sm:self-auto inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/10 text-xs font-bold text-white cursor-pointer"
              >
                <LogIn className="w-3.5 h-3.5 text-[#E50914]" />
                <span>Login to Rate</span>
              </button>
            )}
          </div>

          {/* Synopsis & Creator */}
          <div>
            <p className="text-sm sm:text-base text-gray-200 leading-relaxed">
              {show.synopsis}
            </p>
            <p className="text-xs text-gray-400 mt-2">
              <strong className="text-gray-300">Creator / Director:</strong> {show.creator}
              {show.cast.length > 0 && (
                <>
                  {' '}· <strong className="text-gray-300">Cast:</strong> {show.cast.join(', ')}
                </>
              )}
            </p>
          </div>

          {/* SEASONS & EPISODES */}
          <div className="pt-2">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <div className="flex items-center gap-2">
                <Layers className="w-4 h-4 text-red-500" />
                <h3 className="text-base sm:text-lg font-bold text-white font-['Outfit']">
                  Season {currentSeason.seasonNumber} - {currentSeason.episodes.length}{' '}
                  {currentSeason.episodes.length === 1 ? 'Episode' : 'Episodes'}
                </h3>
              </div>

              <div className="relative">
                <select
                  value={currentSeason.seasonNumber}
                  onChange={(e) => {
                    setSelectedSeasonNumber(Number(e.target.value));
                  }}
                  aria-label="Select Season"
                  className="bg-[#181824] text-sm font-bold text-white border border-red-500/40 rounded-xl px-4 py-2 pr-8 appearance-none focus:outline-none focus:ring-1 focus:ring-red-500 cursor-pointer shadow-md"
                >
                  {seasons.map((s) => (
                    <option key={s.seasonNumber} value={s.seasonNumber}>
                      Season {s.seasonNumber} - {s.episodes.length}{' '}
                      {s.episodes.length === 1 ? 'Episode' : 'Episodes'}
                    </option>
                  ))}
                </select>
                <ChevronDown className="w-4 h-4 text-gray-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>
            </div>

            {seasons.length > 1 && (
              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-3">
                {seasons.map((s) => {
                  const isActiveSeason = s.seasonNumber === currentSeason.seasonNumber;
                  return (
                    <button
                      key={s.seasonNumber}
                      type="button"
                      onClick={() => {
                        setSelectedSeasonNumber(s.seasonNumber);
                      }}
                      className={`px-3.5 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 transition-all cursor-pointer border ${
                        isActiveSeason
                          ? 'bg-[#E50914] text-white border-[#E50914] shadow-md shadow-red-600/30'
                          : 'bg-white/5 text-gray-300 border-white/10 hover:bg-white/10 hover:text-white'
                      }`}
                    >
                      Season {s.seasonNumber} ({s.episodes.length})
                    </button>
                  );
                })}
              </div>
            )}

            {/* Search inside episodes (instant filtering across ALL episodes) */}
            {currentSeason.episodes.length > 0 && (
              <div className="relative mb-3">
                <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={episodeSearch}
                  onChange={(e) => {
                    setEpisodeSearch(e.target.value);
                  }}
                  placeholder="Search Episode..."
                  className="w-full bg-[#181824] text-white pl-9 pr-9 py-2.5 rounded-xl border border-white/10 focus:outline-none focus:border-[#E50914] text-xs sm:text-sm"
                />
                {episodeSearch && (
                  <button
                    type="button"
                    onClick={() => setEpisodeSearch('')}
                    aria-label="Clear search"
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-white cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
            )}

            {(() => {
              const q = episodeSearch.trim().toLowerCase();
              const filteredEpisodes = q
                ? currentSeason.episodes.filter(
                    (ep) =>
                      `ep ${ep.episodeNumber}`.includes(q) ||
                      `episode ${ep.episodeNumber}`.includes(q) ||
                      String(ep.episodeNumber).includes(q) ||
                      (ep.title || '').toLowerCase().includes(q)
                  )
                : currentSeason.episodes;

              if (filteredEpisodes.length === 0) {
                return (
                  <p className="text-xs sm:text-sm text-gray-400 text-center py-6 bg-[#14141c] rounded-2xl border border-white/5">
                    {currentSeason.episodes.length === 0
                      ? `No episodes added to Season ${currentSeason.seasonNumber} yet.`
                      : `No episodes match "${episodeSearch}".`}
                  </p>
                );
              }

              return (
                <div className="space-y-3 max-h-[620px] overflow-y-auto pr-1">
                  {filteredEpisodes.map((ep, epIdx) => {
                    const epDownload = getDownloadStatus(ep.id);
                    const isDownloaded = Boolean(epDownload?.status === 'completed' && epDownload?.hasLocalBlob);
                    const isDownloading = epDownload?.status === 'downloading';
                    const isLastWatched = lastWatchedRef?.episode.id === ep.id;

                    return (
                  <div
                    key={`${currentSeason.seasonNumber}-${ep.id}-${ep.episodeNumber}-${epIdx}`}
                    onClick={() => handlePlayEp(ep)}
                    className={`group flex flex-col sm:flex-row items-start sm:items-center gap-3.5 p-3 rounded-2xl bg-[#14141c] hover:bg-[#1a1a24] border transition-all cursor-pointer shadow-sm hover:shadow-md ${
                      isLastWatched
                        ? 'border-red-500/60 bg-red-950/15'
                        : 'border-white/5 hover:border-red-500/40'
                    }`}
                  >
                    <div className="hidden sm:flex w-8 items-center justify-center font-extrabold text-base text-gray-400 group-hover:text-red-500 font-mono">
                      {ep.episodeNumber}
                    </div>

                    <div className="relative aspect-video w-full sm:w-44 shrink-0 rounded-xl overflow-hidden bg-black/40">
                      <img
                        src={toGoogleDriveThumbnailUrl(ep.thumbnailUrl)}
                        alt={ep.title}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                        loading="lazy"
                      />
                      <div className="absolute inset-0 bg-black/30 group-hover:bg-black/50 transition-colors flex items-center justify-center">
                        <div className="w-9 h-9 rounded-full bg-[#E50914] group-hover:bg-red-500 text-white flex items-center justify-center shadow-lg transform scale-90 group-hover:scale-100 transition-transform">
                          <Play className="w-4 h-4 fill-white translate-x-0.5" />
                        </div>
                      </div>
                      <span className="absolute bottom-1.5 right-1.5 bg-black/80 text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded text-gray-200">
                        {ep.duration}
                      </span>
                    </div>

                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <h4 className="font-bold text-sm text-white group-hover:text-red-400 transition-colors truncate font-['Outfit']">
                          {ep.title && ep.title.trim().toLowerCase() !== `episode ${ep.episodeNumber}`
                            ? `Episode ${ep.episodeNumber} · ${ep.title}`
                            : `Episode ${ep.episodeNumber}`}
                        </h4>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {isLastWatched && (
                            <span className="text-[10px] font-bold bg-[#E50914] text-white px-2 py-0.5 rounded-full">
                              Last Watched
                            </span>
                          )}
                          <span className="text-xs text-gray-400 font-mono">{ep.duration}</span>
                        </div>
                      </div>
                      {ep.synopsis && (
                        <p className="text-xs text-gray-400 line-clamp-2 mt-1 leading-relaxed">
                          {ep.synopsis}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-2 self-end sm:self-center shrink-0">
                      {downloadsEnabled ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDownloadEpisode(ep);
                          }}
                          disabled={isDownloaded || isDownloading}
                          title={
                            isDownloaded
                              ? 'Downloaded'
                              : isDownloading
                              ? `Downloading ${epDownload?.progress}%`
                              : 'Download Episode'
                          }
                          className={`p-2 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                            isDownloaded
                              ? 'bg-emerald-600/20 text-emerald-400 border-emerald-500/30'
                              : isDownloading
                              ? 'bg-amber-600/20 text-amber-300 border-amber-500/30'
                              : 'bg-white/5 hover:bg-white/10 text-gray-300 border-white/10'
                          }`}
                        >
                          {isDownloaded ? (
                            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                          ) : isDownloading ? (
                            <Loader2 className="w-4 h-4 animate-spin text-amber-400" />
                          ) : (
                            <Download className="w-4 h-4" />
                          )}
                        </button>
                      ) : (
                        <span
                          onClick={(e) => e.stopPropagation()}
                          className="px-2.5 py-1.5 rounded-xl bg-white/5 border border-white/10 text-[10px] sm:text-[11px] text-gray-400 font-medium leading-tight max-w-[165px] text-center"
                        >
                          Download coming soon - Watch Online in 240p Data Saver
                        </span>
                      )}

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handlePlayEp(ep);
                        }}
                        className="px-3.5 py-2 bg-[#E50914] hover:bg-red-700 text-white text-xs font-bold rounded-xl flex items-center gap-1.5 shadow-sm shadow-red-600/30 cursor-pointer"
                      >
                        <Play className="w-3.5 h-3.5 fill-white" />
                        <span>Play</span>
                      </button>
                    </div>
                  </div>
                );
              })}
                </div>
              );
            })()}
          </div>

          {/* REAL FIREBASE COMMENTS SECTION */}
          <CommentsSection
            mediaId={show.id}
            mediaType="tvshow"
            ownerMeta={{ createdBy: show.createdBy, createdByEmail: show.createdByEmail }}
            onRequireLogin={handleRequireLogin}
          />

          {/* Series Help / Request via WhatsApp */}
          <div className="pt-4 border-t border-white/5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <p className="text-xs text-gray-400">
              Need help with <span className="text-gray-200 font-semibold">{show.title}</span>? Contact WhatsApp Support:{' '}
              <span className="text-[#25D366] font-bold">{WHATSAPP_DISPLAY_NUMBER}</span>
            </p>
            <a
              href={WHATSAPP_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-black text-xs font-extrabold transition-all shadow-md active:scale-95 shrink-0"
            >
              <span>WhatsApp {WHATSAPP_DISPLAY_NUMBER}</span>
            </a>
          </div>
        </div>
      </div>
    </div>
  );
};
