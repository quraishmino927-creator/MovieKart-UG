import React, { useRef, useState, useEffect, useCallback } from 'react';
import { useMovieContext } from '../context/MovieContext';
import {
  Play,
  Pause,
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
  Minimize2,
  Volume2,
  VolumeX,
  Trash2
} from 'lucide-react';
import { Episode, Movie, MusicVideo, TVShow, VJTrack } from '../types';
import { sortSeasonsAndEpisodes } from '../lib/episodeSorting';
import { isYouTubeUrl, toYouTubeEmbedUrl, resolveYouTubeStream } from '../lib/liveChannels';
import {
  buildNetlifyDriveDownloadUrl,
  buildSafeVideoFileName,
  detectVideoHost,
  extractGoogleDriveFileId,
  getOfflineVideoRecord,
  toDirectPlayableVideoUrl,
  toIframePlayerUrl
} from '../lib/offlineDownloads';
import { VoucherUnlockPanel } from './SubscriptionLockedModal';

type ActiveQuality = '240p' | '360p' | '480p' | '720p' | '1080p';

const QUALITIES: ActiveQuality[] = ['240p', '360p', '480p', '720p', '1080p'];

function formatTime(timeInSec: number): string {
  if (!Number.isFinite(timeInSec) || timeInSec < 0) return '0:00';
  const hrs = Math.floor(timeInSec / 3600);
  const mins = Math.floor((timeInSec % 3600) / 60);
  const secs = Math.floor(timeInSec % 60);
  if (hrs > 0) {
    return `${hrs}:${mins < 10 ? '0' : ''}${mins}:${secs < 10 ? '0' : ''}${secs}`;
  }
  return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
}

function parseDurationStringToSeconds(raw?: string): number {
  if (!raw) return 5400; // 1h 30m default if duration not specified
  const text = raw.trim().toLowerCase();
  const hMatch = text.match(/(\d+)\s*h/);
  const mMatch = text.match(/(\d+)\s*m/);
  const sMatch = text.match(/(\d+)\s*s/);
  if (hMatch || mMatch || sMatch) {
    const h = hMatch ? Number(hMatch[1]) : 0;
    const m = mMatch ? Number(mMatch[1]) : 0;
    const s = sMatch ? Number(sMatch[1]) : 0;
    const total = h * 3600 + m * 60 + s;
    return total > 0 ? total : 5400;
  }
  const parts = text.split(':').map((p) => Number(p));
  if (parts.every((n) => Number.isFinite(n))) {
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    if (parts.length === 2) return parts[0] * 60 + parts[1];
  }
  return 5400;
}

export const VideoPlayerModal: React.FC = () => {
  const {
    currentlyPlayingItem,
    selectedVJTrack,
    closePlayer,
    startDownload,
    deleteDownload,
    getDownloadStatus,
    downloadsEnabled,
    movies,
    tvShows,
    musicVideos,
    watchlist,
    toggleWatchlist,
    playMovie,
    playEpisode,
    playMusicVideo,
    toggleLikeMusicVideo,
    isMusicVideoLiked,
    updateWatchProgress,
    hasActiveSubscription,
    showToast
  } = useMovieContext();

  const playerStageRef = useRef<HTMLDivElement | null>(null);
  const offlineVideoRef = useRef<HTMLVideoElement | null>(null);

  const [activeQuality, setActiveQuality] = useState<ActiveQuality>('720p');
  const [usingBackupLink, setUsingBackupLink] = useState<boolean>(false);
  const [reloadNonce, setReloadNonce] = useState<number>(0);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [activeVJTrack, setActiveVJTrack] = useState<VJTrack | null>(selectedVJTrack);

  // App Player Foreground UI state on top of embedded Drive link
  const [isPlayingUi, setIsPlayingUi] = useState<boolean>(false);
  const [elapsedSec, setElapsedSec] = useState<number>(0);
  const [volume, setVolume] = useState<number>(1);
  const [isMuted, setIsMuted] = useState<boolean>(false);

  // Offline IndexedDB playback ONLY when opened with offlineOnly
  const [localOfflineUrl, setLocalOfflineUrl] = useState<string>('');
  const [checkingOfflineBlob, setCheckingOfflineBlob] = useState<boolean>(false);
  const [offlineError, setOfflineError] = useState<string>('');
  const [offlineDurationSec, setOfflineDurationSec] = useState<number>(0);
  const [resolvedYoutubeUrl, setResolvedYoutubeUrl] = useState<string>('');
  const [showDownloadOffPopup, setShowDownloadOffPopup] = useState<boolean>(false);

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
      if (q === '240p' || q === '360p' || q === '480p') return Boolean(url480p);
      if (q === '720p') return Boolean(url720p);
      return Boolean(url1080p);
    },
    [url480p, url720p, url1080p]
  );

  // Pick URL for chosen quality; ALL Drive links resolve to https://drive.google.com/file/d/FILE_ID/preview
  const resolveQualityUrl = useCallback(
    (q: ActiveQuality): string => {
      const ordered =
        q === '240p' || q === '360p' || q === '480p'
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

  const isMusicVideo = Boolean(item?.isMusicVideo);
  const currentMusicVideo: MusicVideo | undefined = isMusicVideo
    ? musicVideos.find((mv) => mv.id === (item?.musicVideoId || item?.id))
    : undefined;

  const fallbackDurationSec =
    item?.offlineOnly && item?.durationSeconds && item.durationSeconds > 0
      ? item.durationSeconds
      : parseDurationStringToSeconds(
          currentMusicVideo?.duration || item?.duration || parentMovie?.duration
        );
  const totalDurationSec =
    item?.offlineOnly && offlineDurationSec > 0 ? offlineDurationSec : fallbackDurationSec;

  useEffect(() => {
    setActiveVJTrack(selectedVJTrack);
  }, [selectedVJTrack]);

  // Reset player state when opening a new item — 720p selected red by default
  useEffect(() => {
    if (!item) return;
    setActiveQuality('720p');
    setUsingBackupLink(false);
    setReloadNonce(0);
    setElapsedSec(item.startTime && item.startTime > 0 ? item.startTime : 0);
    setIsPlayingUi(false);
    setOfflineError('');
    setOfflineDurationSec(item.offlineOnly && item.durationSeconds ? item.durationSeconds : 0);
  }, [item?.id]);

  // Advance foreground progress timer ONLY for online iframe player (offline <video> reports real time)
  useEffect(() => {
    if (!item || !isPlayingUi || item.offlineOnly) return;
    const timer = setInterval(() => {
      setElapsedSec((prev) => Math.min(totalDurationSec, prev + 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [item?.id, item?.offlineOnly, isPlayingUi, totalDurationSec]);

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
      setOfflineError('');
      return;
    }

    let cancelled = false;
    let objectUrl = '';
    setCheckingOfflineBlob(true);
    setOfflineError('');

    getOfflineVideoRecord(item.id)
      .then((record) => {
        if (cancelled) return;
        if (record?.blob && record.blob.size >= 1024) {
          if (record.durationSeconds && record.durationSeconds > 0) {
            setOfflineDurationSec(record.durationSeconds);
          }
          objectUrl = URL.createObjectURL(record.blob);
          setLocalOfflineUrl(objectUrl);
        } else {
          setLocalOfflineUrl('');
          setOfflineError('Offline file is missing or incomplete.');
        }
      })
      .catch(() => {
        if (!cancelled) {
          setLocalOfflineUrl('');
          setOfflineError('Could not load saved offline video.');
        }
      })
      .finally(() => {
        if (!cancelled) setCheckingOfflineBlob(false);
      });

    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [item?.id, item?.isTrailer, item?.offlineOnly]);

  const isPlayingLocalOffline = Boolean(item?.offlineOnly && localOfflineUrl && !offlineError);
  const missingOfflineBlob = Boolean(
    item?.offlineOnly && !checkingOfflineBlob && (!localOfflineUrl || Boolean(offlineError))
  );

  // Sync volume & mute to real offline <video> element
  useEffect(() => {
    const vid = offlineVideoRef.current;
    if (!vid || !isPlayingLocalOffline) return;
    vid.volume = Math.max(0, Math.min(1, volume));
    vid.muted = isMuted || volume === 0;
  }, [volume, isMuted, isPlayingLocalOffline, localOfflineUrl]);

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

  // Source: Same embedded Google link (https://drive.google.com/file/d/FILE_ID/preview) for ALL videos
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
    const rawCandidate = (dlMkvUrl || trimmedActiveUrl).trim();
    if (!rawCandidate) return '';
    const driveId = extractGoogleDriveFileId(rawCandidate);
    if (driveId) {
      const safeName = buildSafeVideoFileName(item?.title || 'movie', 'video/mp4');
      return buildNetlifyDriveDownloadUrl(driveId, safeName);
    }
    const candidate = toDirectPlayableVideoUrl(rawCandidate);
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
      const seasons = sortSeasonsAndEpisodes(currentShow.seasons || []);
      const currentSeasonNum = item.seasonNumber || 1;
      const currentSeason = seasons.find((s) => s.seasonNumber === currentSeasonNum);
      if (currentSeason) {
        const sortedEps = currentSeason.episodes || [];
        const currentIdx = sortedEps.findIndex(
          (ep) =>
            (item.id && ep.id === item.id) ||
            (ep.manualEpisodeNumber ?? ep.episodeNumber) === item.episodeNumber
        );
        if (currentIdx >= 0 && currentIdx + 1 < sortedEps.length) {
          return {
            show: currentShow,
            seasonNumber: currentSeason.seasonNumber,
            episode: sortedEps[currentIdx + 1]
          };
        }
        if (currentIdx < 0) {
          const nextInSame = sortedEps.find(
            (ep) => (ep.manualEpisodeNumber ?? ep.episodeNumber) > item.episodeNumber!
          );
          if (nextInSame) {
            return {
              show: currentShow,
              seasonNumber: currentSeason.seasonNumber,
              episode: nextInSame
            };
          }
        }
      }
      const nextSeason = seasons.find(
        (s) => s.seasonNumber > currentSeasonNum && (s.episodes || []).length > 0
      );
      if (nextSeason && nextSeason.episodes[0]) {
        return {
          show: currentShow,
          seasonNumber: nextSeason.seasonNumber,
          episode: nextSeason.episodes[0]
        };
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
    if (item && !item.isTrailer && !item.isMusicVideo && !item.offlineOnly && elapsedSec >= 5) {
      updateWatchProgress({
        id: parentMovie?.id || item.id,
        itemId: parentMovie?.id || item.id,
        type: item.episodeNumber ? 'episode' : 'movie',
        title: parentMovie?.title || item.title,
        showTitle: item.showTitle,
        seasonNumber: item.seasonNumber,
        episodeNumber: item.episodeNumber,
        thumbnailUrl: parentMovie?.backdropUrl || parentMovie?.posterUrl || item.posterUrl,
        backdropUrl: parentMovie?.backdropUrl || item.backdropUrl,
        videoUrl: item.videoUrl,
        genre: parentMovie?.genre || 'Action',
        durationString: formatTime(totalDurationSec),
        currentTime: elapsedSec,
        duration: totalDurationSec,
        vjTrackName: activeVJTrack?.name,
        vjTrackId: activeVJTrack?.id
      });
    }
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
    const stageEl = playerStageRef.current as
      | (HTMLDivElement & { webkitRequestFullscreen?: () => Promise<void> | void })
      | null;
    if (!stageEl) return;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
        return;
      }
      if (typeof stageEl.requestFullscreen === 'function') {
        await stageEl.requestFullscreen();
      } else if (typeof stageEl.webkitRequestFullscreen === 'function') {
        await stageEl.webkitRequestFullscreen();
      }
      try {
        const orientation = screen.orientation as ScreenOrientation & {
          lock?: (o: 'landscape' | 'portrait') => Promise<void>;
        };
        await orientation?.lock?.('landscape');
      } catch {
        // orientation lock optional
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

  const handleReload = () => {
    if (item?.offlineOnly && offlineVideoRef.current) {
      setOfflineError('');
      offlineVideoRef.current.load();
      void offlineVideoRef.current.play().catch(() => {});
      showToast('Reloading offline video...');
      return;
    }
    setReloadNonce((n) => n + 1);
    setIsPlayingUi(false);
    showToast('Reloading player...');
  };

  const handleDeleteAndRedownload = () => {
    if (!item) return;
    if (!downloadsEnabled) {
      deleteDownload(item.id);
      closePlayer();
      showToast('Download is off for now, we are fixing it. Please watch online.');
      return;
    }
    const targetItem = {
      id: item.id,
      title: item.title,
      genre: parentMovie?.genre || currentShow?.genre || 'Movie',
      posterUrl: item.posterUrl,
      videoUrl: activeRawUrl || item.videoUrl,
      fileSizeMb: item.fileSizeMb,
      isEpisode: Boolean(item.episodeNumber),
      episodeTitle: item.subTitle
    };
    const quality = item.quality || '480p';
    deleteDownload(item.id);
    closePlayer();
    startDownload(targetItem, quality, { force: true });
  };

  const handleShareItem = async () => {
    if (!item) return;
    const titleLabel = isMusicVideo
      ? `${currentMusicVideo?.title || item.title} - ${currentMusicVideo?.artist || item.artist || ''}`
      : item.title;
    const shareUrl =
      typeof window !== 'undefined'
        ? window.location.origin
        : 'https://moviekart-ug.quraishmino927.workers.dev';
    const shareText = `Watch "${titleLabel}" on MovieKart UG`;

    try {
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        await navigator.share({
          title: `${titleLabel} | MovieKart UG`,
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
        showToast('Link copied!');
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

  const watchTargetId = parentMovie?.id || currentShow?.id || item.movieId || item.id;
  const isLiked = isMusicVideo
    ? isMusicVideoLiked(item.musicVideoId || item.id)
    : watchlist.includes(watchTargetId);

  const handleToggleLike = () => {
    if (isMusicVideo) {
      void toggleLikeMusicVideo(item.musicVideoId || item.id);
    } else if (watchTargetId) {
      toggleWatchlist(watchTargetId);
      showToast(isLiked ? 'Removed from Liked' : 'Added to Liked');
    }
  };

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

  const progressPercent =
    totalDurationSec > 0 ? Math.min(100, (elapsedSec / totalDurationSec) * 100) : 0;

  return (
    <div className="fixed inset-0 w-screen h-[100dvh] z-[100] bg-[#070709] flex flex-col overflow-y-auto">
      {/* Player Stage Container (Background Embedded Google Preview + Foreground MovieKart App Player UI) */}
      <div
        ref={playerStageRef}
        className={`relative w-full bg-black flex items-center justify-center shrink-0 select-none ${
          isFullscreen ? 'h-screen w-screen' : 'max-w-5xl mx-auto aspect-video min-h-[230px] sm:min-h-[420px] max-h-[72vh]'
        } overflow-hidden`}
      >
        {requiresSubscription ? (
          <div className="w-full h-full flex items-center justify-center p-4 overflow-y-auto bg-[#070709]">
            <div className="w-full max-w-md rounded-3xl bg-[#111116] border border-white/10 shadow-2xl p-5 sm:p-6">
              <VoucherUnlockPanel
                compact
                title="Enter Voucher Code to Watch"
                onClose={handleExitPlayer}
              />
            </div>
          </div>
        ) : checkingOfflineBlob ? (
          <div className="w-full h-full flex items-center justify-center text-white p-6">
            <p className="text-sm font-bold">Loading offline video...</p>
          </div>
        ) : missingOfflineBlob ? (
          <div className="w-full max-w-md mx-auto text-center p-6 space-y-3">
            <div className="w-12 h-12 mx-auto rounded-2xl bg-[#E50914]/20 border border-[#E50914]/40 flex items-center justify-center text-[#E50914]">
              <WifiOff className="w-6 h-6" />
            </div>
            <h3 className="text-base font-bold text-white">Offline Video Cannot Play</h3>
            <p className="text-xs text-gray-300">
              {offlineError || 'This saved file is missing or corrupt. Delete it and download a fresh playable MP4.'}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={handleDeleteAndRedownload}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#E50914] hover:bg-red-700 text-white font-bold text-xs cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{downloadsEnabled ? 'Delete & Re-Download' : 'Delete Bad File'}</span>
              </button>
              <button
                type="button"
                onClick={handleExitPlayer}
                className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white font-bold text-xs cursor-pointer"
              >
                Back
              </button>
            </div>
          </div>
        ) : !iframeSrc ? (
          <div className="w-full max-w-md mx-auto text-center p-6 space-y-3">
            <AlertCircle className="w-10 h-10 text-[#E50914] mx-auto" />
            <h3 className="text-sm sm:text-base font-extrabold text-white">No Streaming Link</h3>
            <p className="text-xs text-gray-300">
              Add a Google Drive link in Admin Panel for this title.
            </p>
          </div>
        ) : (
          <>
            {item.offlineOnly ? (
              /* OFFLINE SOURCE: Real local HTML5 <video> element playing verified MP4 from IndexedDB */
              <video
                ref={offlineVideoRef}
                key={`offline:${item.id}:${reloadNonce}`}
                src={localOfflineUrl}
                playsInline
                preload="auto"
                autoPlay
                className="w-full h-full bg-black object-contain"
                onClick={() => {
                  const vid = offlineVideoRef.current;
                  if (!vid) return;
                  if (vid.paused) {
                    void vid.play().catch(() => {});
                  } else {
                    vid.pause();
                  }
                }}
                onLoadedMetadata={(e) => {
                  const vid = e.currentTarget;
                  if (vid.videoWidth <= 0 || vid.videoHeight <= 0) {
                    setOfflineError('Saved video has no picture track (corrupt file).');
                    setIsPlayingUi(false);
                    return;
                  }
                  if (Number.isFinite(vid.duration) && vid.duration > 0) {
                    setOfflineDurationSec(vid.duration);
                  }
                  vid.volume = Math.max(0, Math.min(1, volume));
                  vid.muted = isMuted || volume === 0;
                  setOfflineError('');
                }}
                onTimeUpdate={(e) => {
                  const vid = e.currentTarget;
                  setElapsedSec(vid.currentTime || 0);
                  if (Number.isFinite(vid.duration) && vid.duration > 0) {
                    setOfflineDurationSec(vid.duration);
                  }
                }}
                onPlay={() => setIsPlayingUi(true)}
                onPause={() => setIsPlayingUi(false)}
                onEnded={() => setIsPlayingUi(false)}
                onVolumeChange={(e) => {
                  const vid = e.currentTarget;
                  setVolume(vid.volume);
                  setIsMuted(vid.muted || vid.volume === 0);
                }}
                onError={() => {
                  setIsPlayingUi(false);
                  setOfflineError('Offline video failed to decode. Delete and re-download.');
                }}
              />
            ) : (
              /* BACKGROUND SOURCE: Embedded Google Drive Preview (/preview) cropped to hide Drive top bar, Drive logo & Drive bottom bar */
              <iframe
                key={streamKey}
                src={iframeSrc}
                title={item.title}
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen"
                allowFullScreen
                onLoad={() => setIsPlayingUi(true)}
                style={
                  isYouTube
                    ? { height: '100%' }
                    : { height: 'calc(100% + 106px)', marginTop: '-56px' }
                }
                className="w-full border-0 bg-black"
              />
            )}

            {/* FOREGROUND TOP BAR: [← Back small] [Title small] [480p small pill] [720p small pill RED] [1080p small pill] */}
            <div className="absolute inset-x-0 top-0 z-20 bg-gradient-to-b from-black/95 via-black/75 to-transparent px-2 sm:px-3 py-2 flex items-center justify-between gap-1.5">
              <button
                type="button"
                onClick={handleExitPlayer}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-black/70 hover:bg-[#E50914] text-white text-[11px] font-bold border border-white/15 transition-colors cursor-pointer shrink-0"
              >
                <ArrowLeft className="w-3 h-3" />
                <span>Back</span>
              </button>

              <h2 className="min-w-0 flex-1 text-[11px] sm:text-xs font-extrabold text-white truncate font-['Outfit'] px-1">
                {item.title}
              </h2>

              {!isYouTube && !item.offlineOnly && (
                <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
                  {QUALITIES.map((q) => {
                    const active = activeQuality === q;
                    return (
                      <button
                        key={q}
                        type="button"
                        title={q === '240p' ? '240p - Data Saver (~150MB)' : q === '1080p' ? '1080p (~1.5GB)' : q}
                        onClick={() => handleQualityChange(q)}
                        className={`px-1.5 sm:px-2 py-0.5 rounded-full text-[9px] sm:text-[10px] font-extrabold transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#E50914] text-white shadow-sm shadow-red-600/40'
                            : q === '240p'
                              ? 'bg-emerald-950/80 text-emerald-300 border border-emerald-500/40 hover:bg-emerald-900/80'
                              : 'bg-black/70 text-gray-200 border border-white/15 hover:bg-white/20'
                        }`}
                      >
                        {q}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* FOREGROUND LEFT OVERLAY: [❤️ Liked small] [Share small] */}
            <div className="absolute left-2 top-1/2 -translate-y-1/2 z-20 flex flex-col gap-1.5">
              <button
                type="button"
                onClick={handleToggleLike}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-full text-[10px] font-extrabold border backdrop-blur-sm transition-colors cursor-pointer ${
                  isLiked
                    ? 'bg-[#E50914]/90 text-white border-[#E50914]'
                    : 'bg-black/70 hover:bg-black/90 text-white border-white/15'
                }`}
              >
                <Heart className={`w-3 h-3 ${isLiked ? 'fill-white text-white' : 'text-[#E50914]'}`} />
                <span>{isLiked ? 'Liked' : 'Like'}</span>
              </button>

              <button
                type="button"
                onClick={() => void handleShareItem()}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-black/70 hover:bg-black/90 text-white text-[10px] font-bold border border-white/15 backdrop-blur-sm transition-colors cursor-pointer"
              >
                <Share2 className="w-3 h-3 text-red-400" />
                <span>Share</span>
              </button>
            </div>

            {/* FOREGROUND BOTTOM BAR: Thin progress bar, Small time, Small volume, Small fullscreen */}
            <div className="absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-black via-black/90 to-transparent px-2.5 sm:px-3.5 pb-1.5 pt-4 space-y-1">
              {/* Thin Progress Bar */}
              <div className="relative w-full h-1 rounded-full bg-white/25 overflow-hidden">
                <div
                  className="absolute inset-y-0 left-0 bg-[#E50914] rounded-full transition-all duration-300"
                  style={{ width: `${progressPercent}%` }}
                />
                <input
                  type="range"
                  min={0}
                  max={totalDurationSec}
                  step={item.offlineOnly ? 0.1 : 1}
                  value={Math.min(elapsedSec, totalDurationSec)}
                  onChange={(e) => {
                    const nextTime = Number(e.target.value);
                    setElapsedSec(nextTime);
                    if (item.offlineOnly && offlineVideoRef.current) {
                      offlineVideoRef.current.currentTime = nextTime;
                    }
                  }}
                  aria-label="Progress"
                  className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                />
              </div>

              {/* Small Time + Small Volume + Small Fullscreen */}
              <div className="flex items-center justify-between gap-2 text-white">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (item.offlineOnly && offlineVideoRef.current) {
                        const vid = offlineVideoRef.current;
                        if (vid.paused) {
                          void vid.play().catch(() => {});
                        } else {
                          vid.pause();
                        }
                        return;
                      }
                      setIsPlayingUi((p) => !p);
                    }}
                    aria-label={isPlayingUi ? 'Pause' : 'Play'}
                    className="p-1 rounded hover:bg-white/15 cursor-pointer"
                  >
                    {isPlayingUi ? (
                      <Pause className="w-3.5 h-3.5 fill-white" />
                    ) : (
                      <Play className="w-3.5 h-3.5 fill-white" />
                    )}
                  </button>
                  <span className="text-[10px] font-semibold tabular-nums text-gray-200">
                    {formatTime(elapsedSec)} / {formatTime(totalDurationSec)}
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        const nextMuted = !isMuted;
                        setIsMuted(nextMuted);
                        if (item.offlineOnly && offlineVideoRef.current) {
                          offlineVideoRef.current.muted = nextMuted;
                        }
                      }}
                      aria-label={isMuted ? 'Unmute' : 'Mute'}
                      className="p-1 rounded hover:bg-white/15 cursor-pointer"
                    >
                      {isMuted || volume === 0 ? (
                        <VolumeX className="w-3.5 h-3.5 text-red-400" />
                      ) : (
                        <Volume2 className="w-3.5 h-3.5" />
                      )}
                    </button>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.1}
                      value={isMuted ? 0 : volume}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        setVolume(val);
                        setIsMuted(val === 0);
                        if (item.offlineOnly && offlineVideoRef.current) {
                          offlineVideoRef.current.volume = val;
                          offlineVideoRef.current.muted = val === 0;
                        }
                      }}
                      aria-label="Volume"
                      className="w-12 accent-[#E50914] h-1 cursor-pointer"
                    />
                  </div>

                  <button
                    type="button"
                    onClick={() => void handleToggleFullscreen()}
                    aria-label={isFullscreen ? 'Exit Full Screen' : 'Full Screen'}
                    title={isFullscreen ? 'Exit Full Screen' : 'Full Screen'}
                    className="p-1 rounded hover:bg-white/15 cursor-pointer"
                  >
                    {isFullscreen ? (
                      <Minimize2 className="w-3.5 h-3.5" />
                    ) : (
                      <Maximize2 className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              </div>
            </div>
          </>
        )}
      </div>

      {/* BELOW PLAYER BUTTONS: [Open Original Link] [Download] [Save Offline] [Reload] */}
      {!requiresSubscription && (
        <div className="w-full bg-[#0c0c12] border-y border-white/10 px-3 sm:px-5 py-2.5">
          <div className="max-w-5xl mx-auto space-y-2">
            {!isYouTube && !item.offlineOnly && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] sm:text-[11px] text-gray-400">
                <span className="font-semibold text-emerald-300">
                  240p - Data Saver · 150MB | 1080p - 1.5GB
                </span>
                <span className="text-gray-400">
                  Selected: <strong className="text-white">{activeQuality}</strong>
                </span>
              </div>
            )}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {safeOriginalExternalUrl ? (
                <a
                  href={safeOriginalExternalUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold border border-white/15 transition-colors cursor-pointer"
                >
                  <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">Open Original Link</span>
                </a>
              ) : (
                <span className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl bg-white/5 text-gray-500 text-xs font-bold border border-white/10">
                  <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">Open Original Link</span>
                </span>
              )}

              {downloadsEnabled ? (
                <>
                  {safeDownloadUrl ? (
                    <a
                      href={safeDownloadUrl}
                      download
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl bg-[#E50914] hover:bg-red-700 text-white text-xs font-extrabold shadow-md shadow-red-600/25 transition-colors cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5 shrink-0" />
                      <span>Download</span>
                    </a>
                  ) : (
                    <span className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl bg-[#E50914]/40 text-white/60 text-xs font-extrabold">
                      <Download className="w-3.5 h-3.5 shrink-0" />
                      <span>Download</span>
                    </span>
                  )}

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
                      className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold border border-white/15 transition-colors cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5 shrink-0" />
                      <span>Save Offline</span>
                    </button>
                  ) : (
                    <div className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl bg-emerald-600/20 text-emerald-300 text-xs font-bold border border-emerald-500/30">
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      <span>{isDownloaded ? 'Saved Offline' : 'Offline Ready'}</span>
                    </div>
                  )}
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowDownloadOffPopup(true)}
                  className="col-span-2 inline-flex items-center justify-center px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-gray-300 text-[11px] sm:text-xs font-semibold border border-white/10 transition-colors cursor-pointer text-center"
                >
                  Download coming soon - Watch Online in 240p Data Saver
                </button>
              )}

              <button
                type="button"
                onClick={handleReload}
                className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-gray-100 text-xs font-bold border border-white/15 transition-colors cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5 shrink-0" />
                <span>Reload</span>
              </button>
            </div>

            {(hasBackupLink || (item.vjTracks && item.vjTracks.length > 1)) && (
              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                {hasBackupLink && (
                  <button
                    type="button"
                    onClick={() => setUsingBackupLink((prev) => !prev)}
                    className="px-3 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs font-bold cursor-pointer"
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
                    className="bg-[#14141d] text-xs font-semibold text-red-400 border border-white/15 rounded-lg px-2.5 py-1 focus:outline-none"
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

      {/* BELOW: Poster + Title + Year • 720p • VJ + Description + Next Up / Related */}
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
                    isLiked
                      ? 'bg-[#E50914] text-white border-[#E50914]'
                      : 'bg-[#14141d] hover:bg-white/10 text-white border-white/15'
                  }`}
                >
                  <Heart
                    className={`w-4 h-4 ${isLiked ? 'fill-white text-white' : 'text-[#E50914]'}`}
                  />
                  <span>
                    {isLiked ? 'Liked' : 'Like'} ({currentMusicLikesCount.toLocaleString()})
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => void handleShareItem()}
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

      {showDownloadOffPopup && (
        <div
          className="fixed inset-0 z-[130] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setShowDownloadOffPopup(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl bg-[#14141d] border border-white/15 p-5 text-center space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-extrabold text-white font-['Outfit']">
              Download Coming Soon
            </h3>
            <p className="text-sm text-gray-300 leading-relaxed">
              Download is off for now, we are fixing it. Please watch online.
            </p>
            <button
              type="button"
              onClick={() => setShowDownloadOffPopup(false)}
              className="w-full py-2.5 rounded-xl bg-[#E50914] hover:bg-red-700 text-white font-bold text-sm cursor-pointer"
            >
              OK
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
