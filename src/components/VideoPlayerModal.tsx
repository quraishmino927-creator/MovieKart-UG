import React, { useRef, useState, useEffect, useCallback } from 'react';
import { useMovieContext } from '../context/MovieContext';
import {
  Play,
  ArrowLeft,
  Download,
  CheckCircle2,
  Film,
  WifiOff,
  AlertCircle,
  RefreshCw,
  Heart,
  Share2,
  Music,
  Eye,
  Clock,
  ExternalLink,
  SkipForward,
  Maximize2,
  Minimize2
} from 'lucide-react';
import { Episode, Movie, MusicVideo, TVShow, VJTrack } from '../types';
import { isYouTubeUrl, toYouTubeEmbedUrl, resolveYouTubeStream } from '../lib/liveChannels';
import {
  detectVideoHost,
  getOfflineVideoRecord,
  toDirectPlayableVideoUrl,
  toIframePlayerUrl
} from '../lib/offlineDownloads';
import { VoucherUnlockPanel } from './SubscriptionLockedModal';

type ActiveQuality = '480p' | '720p' | '1080p';

const QUALITIES: ActiveQuality[] = ['480p', '720p', '1080p'];

export const VideoPlayerModal: React.FC = () => {
  const {
    currentlyPlayingItem,
    selectedVJTrack,
    closePlayer,
    startDownload,
    getDownloadStatus,
    movies,
    tvShows,
    musicVideos,
    playMovie,
    playEpisode,
    playMusicVideo,
    toggleLikeMusicVideo,
    isMusicVideoLiked,
    hasActiveSubscription,
    showToast
  } = useMovieContext();

  const playerStageRef = useRef<HTMLDivElement | null>(null);

  const [activeQuality, setActiveQuality] = useState<ActiveQuality>('720p');
  const [usingBackupLink, setUsingBackupLink] = useState<boolean>(false);
  const [reloadNonce, setReloadNonce] = useState<number>(0);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [activeVJTrack, setActiveVJTrack] = useState<VJTrack | null>(selectedVJTrack);

  // Offline IndexedDB playback ONLY when opened with offlineOnly
  const [localOfflineUrl, setLocalOfflineUrl] = useState<string>('');
  const [checkingOfflineBlob, setCheckingOfflineBlob] = useState<boolean>(false);
  const [resolvedYoutubeUrl, setResolvedYoutubeUrl] = useState<string>('');

  const item = currentlyPlayingItem;

  const parentMovie = item
    ? item.movieId
      ? movies.find((m) => m.id === item.movieId)
      : movies.find((m) => m.id === item.id || `${m.id}_trailer` === item.id)
    : undefined;

  const currentShow: TVShow | undefined = item?.showId
    ? tvShows.find((s) => s.id === item.showId)
    : item?.showTitle
      ? tvShows.find((s) => s.title === item.showTitle)
      : undefined;

  const primaryVideoUrl = (item?.videoUrl || '').trim();
  const url480p = (item?.qualities?.['480p'] || item?.link480p || '').trim();
  const url720p = (item?.qualities?.['720p'] || item?.link720p || '').trim();
  const url1080p = (item?.qualities?.['1080p'] || item?.link1080p || '').trim();
  const dlMkvUrl = (
    item?.downloadMkvUrl ||
    item?.downloadLink720p ||
    item?.downloadLink480p ||
    item?.downloadLink1080p ||
    ''
  ).trim();
  const backupVideoUrl = (item?.backupVideoUrl || '').trim();
  const hasBackupLink = Boolean(backupVideoUrl && backupVideoUrl !== primaryVideoUrl);

  const hasSeparateQualityUrl = useCallback(
    (q: ActiveQuality): boolean => {
      if (q === '480p') return Boolean(url480p);
      if (q === '720p') return Boolean(url720p);
      return Boolean(url1080p);
    },
    [url480p, url720p, url1080p]
  );

  // Pick URL for chosen quality; Google Drive Preview Embed plays BOTH MP4 and MKV on phone Chrome
  const resolveQualityUrl = useCallback(
    (q: ActiveQuality): string => {
      const ordered =
        q === '480p'
          ? [url480p, primaryVideoUrl, url720p, url1080p]
          : q === '720p'
            ? [url720p, primaryVideoUrl, url480p, url1080p]
            : [url1080p, primaryVideoUrl, url720p, url480p];
      return ordered.find(Boolean) || dlMkvUrl || '';
    },
    [url480p, url720p, url1080p, primaryVideoUrl, dlMkvUrl]
  );

  const activeRawUrl =
    usingBackupLink && hasBackupLink ? backupVideoUrl : resolveQualityUrl(activeQuality);

  useEffect(() => {
    setActiveVJTrack(selectedVJTrack);
  }, [selectedVJTrack]);

  // Reset player state when opening a new item — 720p selected red by default
  useEffect(() => {
    if (!item) return;
    setActiveQuality('720p');
    setUsingBackupLink(false);
    setReloadNonce(0);
  }, [item?.id]);

  // Lock body scroll while player is open
  useEffect(() => {
    if (!item) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [item?.id]);

  // Track browser fullscreen state
  useEffect(() => {
    const handleFsChange = () => {
      const fsActive = Boolean(document.fullscreenElement);
      setIsFullscreen(fsActive);
      if (!fsActive) {
        try {
          const orientation = screen.orientation as ScreenOrientation & { unlock?: () => void };
          orientation?.unlock?.();
        } catch {
          // ignore
        }
      }
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    return () => document.removeEventListener('fullscreenchange', handleFsChange);
  }, []);

  // Load local offline Blob ONLY when item.offlineOnly is explicitly requested
  useEffect(() => {
    if (!item || item.isTrailer || !item.offlineOnly) {
      setLocalOfflineUrl('');
      setCheckingOfflineBlob(false);
      return;
    }

    let cancelled = false;
    let objectUrl = '';
    setCheckingOfflineBlob(true);

    getOfflineVideoRecord(item.id)
      .then((record) => {
        if (cancelled) return;
        if (record?.blob) {
          objectUrl = URL.createObjectURL(record.blob);
          setLocalOfflineUrl(objectUrl);
        } else {
          setLocalOfflineUrl('');
        }
      })
      .catch(() => {
        if (!cancelled) setLocalOfflineUrl('');
      })
      .finally(() => {
        if (!cancelled) setCheckingOfflineBlob(false);
      });

    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [item?.id, item?.isTrailer, item?.offlineOnly]);

  const isPlayingLocalOffline = Boolean(item?.offlineOnly && localOfflineUrl);
  const missingOfflineBlob = Boolean(item?.offlineOnly && !checkingOfflineBlob && !localOfflineUrl);

  const trimmedActiveUrl = (activeRawUrl || '').trim();
  const hostInfo = detectVideoHost(trimmedActiveUrl);
  const isYouTube =
    !item?.offlineOnly && (hostInfo.kind === 'youtube' || isYouTubeUrl(trimmedActiveUrl));

  useEffect(() => {
    if (!isYouTube || !trimmedActiveUrl) {
      setResolvedYoutubeUrl('');
      return;
    }
    let cancelled = false;
    setResolvedYoutubeUrl(toYouTubeEmbedUrl(trimmedActiveUrl));
    resolveYouTubeStream(trimmedActiveUrl)
      .then((res) => {
        if (!cancelled && res.embedUrl) {
          setResolvedYoutubeUrl(res.embedUrl);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isYouTube, trimmedActiveUrl]);

  const youtubeSrc = isYouTube ? resolvedYoutubeUrl || toYouTubeEmbedUrl(trimmedActiveUrl) : '';

  // Old Phone Player: Google Drive Preview Embed (/preview) in iframe for ALL movies (both MP4 and MKV)
  const iframeSrc = (() => {
    if (item?.offlineOnly) return localOfflineUrl;
    if (!trimmedActiveUrl) return '';
    if (isYouTube) return youtubeSrc;
    return toIframePlayerUrl(trimmedActiveUrl);
  })();

  const streamKey = `${item?.id || 'none'}:${activeQuality}:${iframeSrc}:${reloadNonce}`;

  const safeOriginalExternalUrl = (() => {
    if (!trimmedActiveUrl) return '';
    try {
      const parsed = new URL(trimmedActiveUrl);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return parsed.toString();
      }
    } catch {
      // ignore invalid URL
    }
    return '';
  })();

  const safeDownloadUrl = (() => {
    const candidate = toDirectPlayableVideoUrl((dlMkvUrl || trimmedActiveUrl).trim());
    if (!candidate) return '';
    try {
      const parsed = new URL(candidate);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return parsed.toString();
      }
    } catch {
      // ignore invalid URL
    }
    return '';
  })();

  const isMusicVideo = Boolean(item?.isMusicVideo);
  const currentMusicVideo: MusicVideo | undefined = isMusicVideo
    ? musicVideos.find((mv) => mv.id === (item?.musicVideoId || item?.id))
    : undefined;

  const nextUpMusicVideos: MusicVideo[] = React.useMemo(() => {
    if (!isMusicVideo || !item) return [];
    const currentId = item.musicVideoId || item.id;
    const currentArtist = (currentMusicVideo?.artist || item.artist || '').toLowerCase();
    const currentCategory = currentMusicVideo?.category || item.musicCategory;

    return musicVideos
      .filter((mv) => mv.id !== currentId)
      .sort((a, b) => {
        const score = (mv: MusicVideo) => {
          let pts = 0;
          if (currentArtist && mv.artist.toLowerCase() === currentArtist) pts += 4;
          if (currentCategory && mv.category === currentCategory) pts += 2;
          return pts;
        };
        const diff = score(b) - score(a);
        if (diff !== 0) return diff;
        return (b.createdAt || 0) - (a.createdAt || 0);
      })
      .slice(0, 5);
  }, [
    isMusicVideo,
    item?.id,
    item?.musicVideoId,
    item?.artist,
    item?.musicCategory,
    currentMusicVideo,
    musicVideos
  ]);

  const nextEpisodeInfo: { show: TVShow; seasonNumber: number; episode: Episode } | null =
    React.useMemo(() => {
      if (!item || !currentShow || !item.episodeNumber) return null;
      const seasons = [...(currentShow.seasons || [])].sort(
        (a, b) => a.seasonNumber - b.seasonNumber
      );
      const currentSeasonNum = item.seasonNumber || 1;
      const currentSeason = seasons.find((s) => s.seasonNumber === currentSeasonNum);
      if (currentSeason) {
        const sortedEps = [...(currentSeason.episodes || [])].sort(
          (a, b) => a.episodeNumber - b.episodeNumber
        );
        const nextInSame = sortedEps.find((ep) => ep.episodeNumber > item.episodeNumber!);
        if (nextInSame) {
          return {
            show: currentShow,
            seasonNumber: currentSeason.seasonNumber,
            episode: nextInSame
          };
        }
      }
      const nextSeason = seasons.find(
        (s) => s.seasonNumber > currentSeasonNum && (s.episodes || []).length > 0
      );
      if (nextSeason) {
        const sortedNextEps = [...nextSeason.episodes].sort(
          (a, b) => a.episodeNumber - b.episodeNumber
        );
        if (sortedNextEps[0]) {
          return {
            show: currentShow,
            seasonNumber: nextSeason.seasonNumber,
            episode: sortedNextEps[0]
          };
        }
      }
      return null;
    }, [item?.id, item?.episodeNumber, item?.seasonNumber, currentShow]);

  const relatedMovies: Movie[] = React.useMemo(() => {
    if (!item || isMusicVideo) return [];
    const currentMovieId = parentMovie?.id || item.movieId || item.id;
    const targetGenre = parentMovie?.genre || currentShow?.genre;

    return movies
      .filter(
        (m) =>
          m.id !== currentMovieId &&
          Boolean(m.videoUrl || m.qualities?.['720p'] || m.qualities?.['480p'])
      )
      .sort((a, b) => {
        const score = (m: Movie) => {
          let pts = 0;
          if (targetGenre && m.genre === targetGenre) pts += 5;
          if (m.isTrending) pts += 2;
          if (m.isUgandanExclusive) pts += 1;
          return pts;
        };
        const diff = score(b) - score(a);
        if (diff !== 0) return diff;
        return (b.createdAt || 0) - (a.createdAt || 0);
      })
      .slice(0, 6);
  }, [item?.id, item?.movieId, isMusicVideo, parentMovie, currentShow, movies]);

  const handleExitPlayer = () => {
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    }
    closePlayer();
  };

  useEffect(() => {
    if (!item) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.fullscreenElement) {
        handleExitPlayer();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [item?.id]);

  const handleToggleFullscreen = async () => {
    const el = playerStageRef.current as
      | (HTMLDivElement & { webkitRequestFullscreen?: () => Promise<void> | void })
      | null;
    if (!el) return;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        if (typeof el.requestFullscreen === 'function') {
          await el.requestFullscreen();
        } else if (typeof el.webkitRequestFullscreen === 'function') {
          await el.webkitRequestFullscreen();
        }
        try {
          const orientation = screen.orientation as ScreenOrientation & {
            lock?: (o: 'landscape' | 'portrait') => Promise<void>;
          };
          await orientation?.lock?.('landscape');
        } catch {
          // orientation lock optional
        }
      }
    } catch {
      // Ignore fullscreen denial
    }
  };

  const handleQualityChange = (q: ActiveQuality) => {
    setUsingBackupLink(false);
    setActiveQuality(q);
    showToast(hasSeparateQualityUrl(q) ? `Switched to ${q}` : `Quality: ${q}`);
  };

  const handleReloadEmbed = () => {
    setReloadNonce((n) => n + 1);
    showToast('Reloading player...');
  };

  const handleShareMusicVideo = async () => {
    if (!item) return;
    const songTitle = currentMusicVideo?.title || item.title;
    const artistName = currentMusicVideo?.artist || item.artist || '';
    const shareUrl =
      typeof window !== 'undefined'
        ? window.location.origin
        : 'https://moviekart-ug.quraishmino927.workers.dev';
    const shareText = `Watch "${songTitle}" by ${artistName} on MovieKart UG`;

    try {
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        await navigator.share({
          title: `${songTitle} - ${artistName} | MovieKart UG`,
          text: shareText,
          url: shareUrl
        });
        return;
      }
    } catch {
      // fall through to clipboard
    }

    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(`${shareText} — ${shareUrl}`);
        showToast('Song link copied!');
        return;
      }
    } catch {
      // ignore
    }
    showToast(shareText);
  };

  if (!item) return null;

  const downloadInfo = getDownloadStatus(item.id);
  const isDownloaded = Boolean(downloadInfo?.status === 'completed' && downloadInfo?.hasLocalBlob);
  const isMusicLiked = isMusicVideo ? isMusicVideoLiked(item.musicVideoId || item.id) : false;
  const currentMusicLikesCount = Math.max(0, currentMusicVideo?.likesCount || 0);
  const currentMusicViewsCount = Math.max(0, currentMusicVideo?.viewsCount || 0);
  const requiresSubscription =
    !hasActiveSubscription && !item.isTrailer && !item.isPremiere && !item.offlineOnly;

  const displayVJName =
    activeVJTrack?.name || parentMovie?.vjName || currentShow?.vjTracks?.[0]?.name || '';
  const displayDescription =
    item.description ||
    parentMovie?.description ||
    parentMovie?.synopsis ||
    currentShow?.description ||
    currentShow?.synopsis ||
    '';

  return (
    <div className="fixed inset-0 w-screen h-[100dvh] z-[100] bg-[#070709] flex flex-col overflow-y-auto">
      {/* 1. Top bar on player: [← Back] [Movie Title short] [480p] [720p] [1080p] [Fullscreen icon] */}
      <div className="w-full bg-black border-b border-white/10 px-2 sm:px-4 py-2 flex items-center justify-between gap-1.5 shrink-0 sticky top-0 z-30">
        <button
          type="button"
          onClick={handleExitPlayer}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-[#E50914] text-white text-xs font-bold transition-colors cursor-pointer shrink-0"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back</span>
        </button>

        <h2 className="min-w-0 flex-1 text-xs sm:text-sm font-extrabold text-white truncate font-['Outfit'] px-1">
          {item.title}
        </h2>

        <div className="flex items-center gap-1 shrink-0">
          {!isYouTube && !item.offlineOnly && (
            <div className="flex items-center gap-1">
              {QUALITIES.map((q) => {
                const active = activeQuality === q;
                const configured = hasSeparateQualityUrl(q);
                return (
                  <button
                    key={q}
                    type="button"
                    onClick={() => handleQualityChange(q)}
                    title={
                      configured
                        ? `Stream ${q}`
                        : `Use default stream (${q} not set separately)`
                    }
                    className={`px-2 py-1 rounded-md text-[11px] font-extrabold transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#E50914] text-white shadow-sm shadow-red-600/40'
                        : configured
                          ? 'bg-white/10 text-gray-200 hover:bg-white/20'
                          : 'bg-white/5 text-gray-400 hover:bg-white/15'
                    }`}
                  >
                    {q}
                  </button>
                );
              })}
            </div>
          )}

          {!requiresSubscription && iframeSrc && (
            <button
              type="button"
              onClick={() => void handleToggleFullscreen()}
              aria-label={isFullscreen ? 'Exit Full Screen' : 'Full Screen'}
              title={isFullscreen ? 'Exit Full Screen' : 'Full Screen'}
              className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer shrink-0"
            >
              {isFullscreen ? (
                <Minimize2 className="w-4 h-4" />
              ) : (
                <Maximize2 className="w-4 h-4" />
              )}
            </button>
          )}
        </div>
      </div>

      {/* 2. Video area: Google Drive Preview Embed (/preview) in iframe for MKV + MP4 — Phone Chrome optimized */}
      <div
        ref={playerStageRef}
        className="relative w-full bg-black flex items-center justify-center shrink-0"
      >
        {requiresSubscription ? (
          <div className="w-full max-w-md rounded-3xl bg-[#111116] border border-white/10 shadow-2xl p-5 sm:p-6 my-5 mx-3">
            <VoucherUnlockPanel
              compact
              title="Enter Voucher Code to Watch"
              onClose={handleExitPlayer}
            />
          </div>
        ) : checkingOfflineBlob ? (
          <div className="w-full max-w-5xl aspect-video flex items-center justify-center text-center text-white p-6">
            <p className="text-sm font-bold">Loading offline video...</p>
          </div>
        ) : missingOfflineBlob ? (
          <div className="w-full max-w-md mx-auto text-center p-8 space-y-3">
            <div className="w-12 h-12 mx-auto rounded-2xl bg-[#E50914]/20 border border-[#E50914]/40 flex items-center justify-center text-[#E50914]">
              <WifiOff className="w-6 h-6" />
            </div>
            <h3 className="text-base font-bold text-white">Offline Video Not Found</h3>
            <p className="text-xs text-gray-400">
              Download this video again to play offline inside MovieKart.
            </p>
            <button
              type="button"
              onClick={handleExitPlayer}
              className="px-5 py-2 rounded-xl bg-[#E50914] hover:bg-red-700 text-white font-bold text-xs cursor-pointer"
            >
              Back
            </button>
          </div>
        ) : !iframeSrc ? (
          <div className="w-full max-w-md mx-auto text-center p-8 space-y-3">
            <AlertCircle className="w-10 h-10 text-[#E50914] mx-auto" />
            <h3 className="text-sm sm:text-base font-extrabold text-white">No Streaming Link</h3>
            <p className="text-xs text-gray-300">
              Add a Google Drive or video link in Admin Panel for this title.
            </p>
            {safeDownloadUrl && (
              <a
                href={safeDownloadUrl}
                download
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#E50914] hover:bg-red-700 text-white text-xs font-extrabold cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>Download</span>
              </a>
            )}
          </div>
        ) : (
          <div
            className={`w-full ${
              isFullscreen
                ? 'h-full w-full'
                : 'max-w-5xl mx-auto aspect-video min-h-[225px] sm:min-h-[420px] max-h-[72vh]'
            } bg-black overflow-hidden relative`}
          >
            <iframe
              key={streamKey}
              src={iframeSrc}
              title={item.title}
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen"
              allowFullScreen
              className="w-full h-full border-0 bg-black"
            />
          </div>
        )}
      </div>

      {/* 3. Buttons under player - 2 rows:
           Row 1: [↗ Open Original Link] [⬇ Download - red]
           Row 2: [⬇ Save Offline] [↻ Reload] */}
      {!requiresSubscription && (
        <div className="w-full bg-[#0c0c12] border-y border-white/10 px-3 sm:px-5 py-3">
          <div className="max-w-5xl mx-auto space-y-2">
            {/* Row 1 */}
            <div className="grid grid-cols-2 gap-2">
              {safeOriginalExternalUrl ? (
                <a
                  href={safeOriginalExternalUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold border border-white/15 transition-colors cursor-pointer"
                >
                  <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">Open Original Link</span>
                </a>
              ) : (
                <span className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-white/5 text-gray-500 text-xs font-bold border border-white/10">
                  <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">Open Original Link</span>
                </span>
              )}

              {safeDownloadUrl ? (
                <a
                  href={safeDownloadUrl}
                  download
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-[#E50914] hover:bg-red-700 text-white text-xs font-extrabold shadow-md shadow-red-600/25 transition-colors cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 shrink-0" />
                  <span>Download</span>
                </a>
              ) : (
                <span className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-[#E50914]/40 text-white/60 text-xs font-extrabold">
                  <Download className="w-3.5 h-3.5 shrink-0" />
                  <span>Download</span>
                </span>
              )}
            </div>

            {/* Row 2 */}
            <div className="grid grid-cols-2 gap-2">
              {!isDownloaded && !isYouTube && !item.isTrailer && !item.isPremiere ? (
                <button
                  type="button"
                  onClick={() =>
                    startDownload({
                      id: item.id,
                      title: item.title,
                      genre: 'Stream',
                      posterUrl: item.posterUrl,
                      videoUrl: activeRawUrl || item.videoUrl,
                      fileSizeMb: item.fileSizeMb
                    })
                  }
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold border border-white/15 transition-colors cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 shrink-0" />
                  <span>Save Offline</span>
                </button>
              ) : (
                <div className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-emerald-600/20 text-emerald-300 text-xs font-bold border border-emerald-500/30">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>{isDownloaded ? 'Saved Offline' : 'Offline Ready'}</span>
                </div>
              )}

              <button
                type="button"
                onClick={handleReloadEmbed}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-gray-100 text-xs font-bold border border-white/15 transition-colors cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5 shrink-0" />
                <span>Reload</span>
              </button>
            </div>

            {/* Optional Backup / VJ Switcher when available */}
            {(hasBackupLink || (item.vjTracks && item.vjTracks.length > 1)) && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                {hasBackupLink && (
                  <button
                    type="button"
                    onClick={() => setUsingBackupLink((prev) => !prev)}
                    className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs font-bold cursor-pointer"
                  >
                    {usingBackupLink ? 'Use Main Link' : 'Try Backup'}
                  </button>
                )}

                {item.vjTracks && item.vjTracks.length > 1 && (
                  <select
                    value={activeVJTrack?.id || ''}
                    onChange={(e) => {
                      const tr = item.vjTracks?.find((t) => t.id === e.target.value) || null;
                      setActiveVJTrack(tr);
                    }}
                    className="bg-[#14141d] text-xs font-semibold text-red-400 border border-white/15 rounded-lg px-2.5 py-1.5 focus:outline-none"
                  >
                    {item.vjTracks.map((tr) => (
                      <option key={tr.id} value={tr.id}>
                        {tr.name} ({tr.language})
                      </option>
                    ))}
                  </select>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 4. Below buttons: Poster left, Title + (Year • 720p • VJ Name) + Description 3-4 lines right */}
      <div className="w-full bg-[#070709] px-3 sm:px-5 py-4 space-y-5 max-w-5xl mx-auto pb-10">
        {isMusicVideo ? (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <h1 className="text-lg sm:text-xl font-black text-white font-['Outfit'] leading-tight">
                    {currentMusicVideo?.title || item.title}
                  </h1>
                  <span className="shrink-0 px-2 py-0.5 rounded bg-[#E50914] text-white text-[10px] font-black uppercase tracking-wider">
                    MovieKart Music
                  </span>
                </div>
                <p className="text-sm font-bold text-red-400">
                  {currentMusicVideo?.artist || item.artist || item.subTitle}
                </p>
                <div className="flex flex-wrap items-center gap-2 text-xs text-gray-400 tabular-nums">
                  <span className="inline-flex items-center gap-1">
                    <Eye className="w-3.5 h-3.5 text-[#E50914]" />
                    <span>{currentMusicViewsCount.toLocaleString()} views</span>
                  </span>
                  <span>•</span>
                  <span>{currentMusicVideo?.category || item.musicCategory || 'Music'}</span>
                  {(currentMusicVideo?.duration || item.duration) && (
                    <>
                      <span>•</span>
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        {currentMusicVideo?.duration || item.duration}
                      </span>
                    </>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void toggleLikeMusicVideo(item.musicVideoId || item.id)}
                  className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-extrabold border cursor-pointer ${
                    isMusicLiked
                      ? 'bg-[#E50914] text-white border-[#E50914]'
                      : 'bg-[#14141d] hover:bg-white/10 text-white border-white/15'
                  }`}
                >
                  <Heart
                    className={`w-4 h-4 ${isMusicLiked ? 'fill-white text-white' : 'text-[#E50914]'}`}
                  />
                  <span>
                    {isMusicLiked ? 'Liked' : 'Like'} ({currentMusicLikesCount.toLocaleString()})
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => void handleShareMusicVideo()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#14141d] hover:bg-white/10 text-white border border-white/15 text-xs font-bold cursor-pointer"
                >
                  <Share2 className="w-4 h-4 text-red-400" />
                  <span>Share</span>
                </button>
              </div>
            </div>

            {nextUpMusicVideos.length > 0 && (
              <div className="pt-3 border-t border-white/10 space-y-2.5">
                <h2 className="text-sm font-extrabold text-white font-['Outfit'] flex items-center gap-2">
                  <Music className="w-4 h-4 text-[#E50914]" />
                  <span>Next Up</span>
                </h2>
                <div className="space-y-2">
                  {nextUpMusicVideos.map((song) => (
                    <button
                      key={song.id}
                      type="button"
                      onClick={() => playMusicVideo(song)}
                      className="w-full flex items-center gap-3 p-2 rounded-xl bg-[#121219] hover:bg-[#1a1a25] border border-white/5 hover:border-white/20 text-left cursor-pointer"
                    >
                      <img
                        src={song.thumbnailUrl}
                        alt={song.title}
                        referrerPolicy="no-referrer"
                        className="w-24 aspect-video rounded-lg object-cover bg-[#181822] shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-xs sm:text-sm font-bold text-white truncate">
                          {song.title}
                        </p>
                        <p className="text-[11px] font-semibold text-red-400 truncate">
                          {song.artist}
                        </p>
                      </div>
                      <Play className="w-4 h-4 text-[#E50914] shrink-0" />
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : (
          <>
            {/* Movie / Episode Info */}
            <div className="flex items-start gap-3.5 sm:gap-5">
              {item.posterUrl && (
                <img
                  src={item.posterUrl}
                  alt={item.title}
                  referrerPolicy="no-referrer"
                  className="w-24 sm:w-28 aspect-[2/3] rounded-xl object-cover bg-[#14141d] border border-white/10 shadow-lg shrink-0"
                />
              )}
              <div className="min-w-0 flex-1 space-y-1.5">
                <h1 className="text-base sm:text-2xl font-black text-white font-['Outfit'] leading-tight">
                  {item.title}
                </h1>
                {item.subTitle && (
                  <p className="text-xs sm:text-sm font-semibold text-red-400">{item.subTitle}</p>
                )}
                <div className="flex flex-wrap items-center gap-1.5 text-xs text-gray-300 font-medium">
                  {item.year && <span>{item.year}</span>}
                  {item.year && <span className="text-gray-500">•</span>}
                  <span className="text-white font-bold">{activeQuality}</span>
                  {displayVJName && (
                    <>
                      <span className="text-gray-500">•</span>
                      <span className="text-red-400 font-bold">{displayVJName}</span>
                    </>
                  )}
                  {isPlayingLocalOffline && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-600/20 text-emerald-300 text-[11px] font-bold">
                      <CheckCircle2 className="w-3 h-3" />
                      Offline
                    </span>
                  )}
                </div>
                {displayDescription && (
                  <p className="text-xs sm:text-sm text-gray-400 leading-relaxed line-clamp-4 pt-0.5">
                    {displayDescription}
                  </p>
                )}
              </div>
            </div>

            {/* Next Episode Card (TV Shows) */}
            {nextEpisodeInfo && (
              <div className="pt-3 border-t border-white/10 space-y-2.5">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-extrabold text-white font-['Outfit'] flex items-center gap-2">
                    <SkipForward className="w-4 h-4 text-[#E50914]" />
                    <span>Next Episode</span>
                  </h2>
                  <span className="text-[11px] font-semibold text-gray-400">
                    Season {nextEpisodeInfo.seasonNumber} • Episode{' '}
                    {nextEpisodeInfo.episode.episodeNumber}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    playEpisode(
                      nextEpisodeInfo.show,
                      nextEpisodeInfo.seasonNumber,
                      nextEpisodeInfo.episode,
                      activeVJTrack?.id
                    )
                  }
                  className="w-full flex items-center gap-3 p-2.5 rounded-2xl bg-[#121219] hover:bg-[#1a1a25] border border-white/10 hover:border-[#E50914]/50 text-left cursor-pointer"
                >
                  <img
                    src={nextEpisodeInfo.episode.thumbnailUrl || nextEpisodeInfo.show.posterUrl}
                    alt={nextEpisodeInfo.episode.title}
                    referrerPolicy="no-referrer"
                    className="w-28 sm:w-36 aspect-video rounded-xl object-cover bg-black shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs sm:text-sm font-bold text-white truncate">
                      {nextEpisodeInfo.episode.title}
                    </p>
                    <p className="text-[11px] text-gray-400 line-clamp-2 mt-0.5">
                      {nextEpisodeInfo.episode.synopsis || nextEpisodeInfo.show.title}
                    </p>
                  </div>
                  <div className="w-9 h-9 rounded-full bg-[#E50914] text-white flex items-center justify-center shrink-0">
                    <Play className="w-4 h-4 fill-white translate-x-0.5" />
                  </div>
                </button>
              </div>
            )}

            {/* Related Movies */}
            {relatedMovies.length > 0 && (
              <div className="pt-3 border-t border-white/10 space-y-3">
                <h2 className="text-sm sm:text-base font-extrabold text-white font-['Outfit'] flex items-center gap-2">
                  <Film className="w-4 h-4 text-[#E50914]" />
                  <span>Related Movies</span>
                </h2>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-3">
                  {relatedMovies.map((rel) => (
                    <button
                      key={rel.id}
                      type="button"
                      onClick={() => playMovie(rel)}
                      className="group rounded-xl overflow-hidden bg-[#121219] border border-white/10 hover:border-[#E50914]/60 text-left cursor-pointer"
                    >
                      <div className="relative aspect-[2/3] bg-black overflow-hidden">
                        <img
                          src={rel.posterUrl}
                          alt={rel.title}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                        />
                      </div>
                      <div className="p-2">
                        <p className="text-xs font-bold text-white truncate">{rel.title}</p>
                        <p className="text-[10px] text-gray-400 truncate mt-0.5">
                          {rel.genre} • {rel.year}
                        </p>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};
