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
  Settings,
  Loader2,
  RotateCcw,
  RotateCw
} from 'lucide-react';
import { Episode, Movie, MusicVideo, TVShow, VJTrack } from '../types';
import { isYouTubeUrl, toYouTubeEmbedUrl, resolveYouTubeStream } from '../lib/liveChannels';
import {
  buildDriveDirectUcUrl,
  buildDriveTranscodeProxyUrl,
  buildVideoProxyUrl,
  detectVideoHost,
  extractGoogleDriveFileId,
  getOfflineVideoRecord,
  toDirectPlayableVideoUrl
} from '../lib/offlineDownloads';
import { isMkvUrl } from '../lib/mp4FastStart';
import { VoucherUnlockPanel } from './SubscriptionLockedModal';

type ActiveQuality = '480p' | '720p' | '1080p';
type DriveStreamStage = 'uc_direct' | 'transcoded';
type NonDriveStage = 'direct' | 'proxy';

const QUALITIES: ActiveQuality[] = ['480p', '720p', '1080p'];
const PLAYBACK_SPEEDS = [0.75, 1, 1.25, 1.5, 2];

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
    updateWatchProgress,
    hasActiveSubscription,
    showToast
  } = useMovieContext();

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const playerStageRef = useRef<HTMLDivElement | null>(null);
  const lastSavedTimeRef = useRef<number>(0);
  const pendingResumeTimeRef = useRef<number | null>(null);
  const hideControlsTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeStreamKeyRef = useRef<string>('');

  const [activeQuality, setActiveQuality] = useState<ActiveQuality>('720p');
  const [usingBackupLink, setUsingBackupLink] = useState<boolean>(false);
  const [driveStage, setDriveStage] = useState<DriveStreamStage>('uc_direct');
  const [nonDriveStage, setNonDriveStage] = useState<NonDriveStage>('direct');
  const [isConvertingForPhone, setIsConvertingForPhone] = useState<boolean>(false);
  const [reloadNonce, setReloadNonce] = useState<number>(0);
  const [playbackError, setPlaybackError] = useState<string>('');
  const [hasEnded, setHasEnded] = useState<boolean>(false);
  const [autoPlayCountdown, setAutoPlayCountdown] = useState<number | null>(null);
  const [activeVJTrack, setActiveVJTrack] = useState<VJTrack | null>(selectedVJTrack);

  // Custom MovieKart player controls state
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [isBuffering, setIsBuffering] = useState<boolean>(true);
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [duration, setDuration] = useState<number>(0);
  const [bufferedEnd, setBufferedEnd] = useState<number>(0);
  const [volume, setVolume] = useState<number>(1);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [controlsVisible, setControlsVisible] = useState<boolean>(true);
  const [showSettingsMenu, setShowSettingsMenu] = useState<boolean>(false);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);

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

  const resolveQualityUrl = useCallback(
    (q: ActiveQuality): string => {
      const ordered =
        q === '480p'
          ? [url480p, primaryVideoUrl, url720p, url1080p]
          : q === '720p'
            ? [url720p, primaryVideoUrl, url480p, url1080p]
            : [url1080p, primaryVideoUrl, url720p, url480p];
      const mp4First = ordered.find((u) => Boolean(u) && !isMkvUrl(u));
      if (mp4First) return mp4First;
      return ordered.find(Boolean) || dlMkvUrl || '';
    },
    [url480p, url720p, url1080p, primaryVideoUrl, dlMkvUrl]
  );

  const activeRawUrl =
    usingBackupLink && hasBackupLink ? backupVideoUrl : resolveQualityUrl(activeQuality);

  const trimmedActiveUrl = (activeRawUrl || '').trim();
  const driveFileId = extractGoogleDriveFileId(trimmedActiveUrl);
  const hostInfo = detectVideoHost(trimmedActiveUrl);
  const isDriveLink = Boolean(driveFileId) || hostInfo.kind === 'drive';
  const isYouTube =
    !item?.offlineOnly && (hostInfo.kind === 'youtube' || isYouTubeUrl(trimmedActiveUrl));

  useEffect(() => {
    setActiveVJTrack(selectedVJTrack);
  }, [selectedVJTrack]);

  // Reset player state when opening a new item — red 720p selected by default
  useEffect(() => {
    if (!item) return;
    setActiveQuality('720p');
    setUsingBackupLink(false);
    setDriveStage('uc_direct');
    setNonDriveStage('direct');
    setIsConvertingForPhone(false);
    setReloadNonce(0);
    setPlaybackError('');
    setHasEnded(false);
    setAutoPlayCountdown(null);
    setIsPlaying(false);
    setIsBuffering(true);
    setCurrentTime(0);
    setDuration(0);
    setBufferedEnd(0);
    setControlsVisible(true);
    setShowSettingsMenu(false);
    lastSavedTimeRef.current = 0;
    pendingResumeTimeRef.current = item.startTime && item.startTime > 0 ? item.startTime : null;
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

  // Compute MovieKart <video src> with automatic MKV -> Drive Transcoded MP4 stream fallback (ZERO Drive UI)
  const effectiveVideoSrc = (() => {
    if (item?.offlineOnly) return localOfflineUrl;
    if (!trimmedActiveUrl || isYouTube) return '';

    if (isDriveLink && driveFileId) {
      if (driveStage === 'transcoded') {
        const transcodedUrl = buildDriveTranscodeProxyUrl(driveFileId, activeQuality);
        return reloadNonce > 0 ? `${transcodedUrl}&mk_r=${reloadNonce}` : transcodedUrl;
      }
      // Step 1: Drive direct download link https://drive.google.com/uc?export=download&id=FILE_ID (via CORS/virus-scan proxy)
      const directUc = buildDriveDirectUcUrl(driveFileId);
      const proxiedUc = buildVideoProxyUrl(directUc);
      return reloadNonce > 0 ? `${proxiedUc}&mk_r=${reloadNonce}` : proxiedUc;
    }

    // Non-Drive MP4 / M3U8 / R2 links: Play directly in <video> tag when HTTPS direct stream, otherwise via /proxy
    const preferProxyImmediately =
      nonDriveStage === 'proxy' || hostInfo.isEmbedHost || !hostInfo.isDirectStream;

    if (preferProxyImmediately) {
      const proxied = buildVideoProxyUrl(trimmedActiveUrl);
      return reloadNonce > 0 ? `${proxied}&mk_r=${reloadNonce}` : proxied;
    }

    if (reloadNonce > 0) {
      const sep = trimmedActiveUrl.includes('?') ? '&' : '?';
      return `${trimmedActiveUrl}${sep}mk_r=${reloadNonce}`;
    }
    return trimmedActiveUrl;
  })();

  const streamKey = `${item?.id || 'none'}:${activeQuality}:${driveStage}:${nonDriveStage}:${effectiveVideoSrc}:${reloadNonce}`;
  activeStreamKeyRef.current = streamKey;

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

  useEffect(() => {
    if (!hasEnded || !isMusicVideo || nextUpMusicVideos.length === 0) {
      setAutoPlayCountdown(null);
      return;
    }
    setAutoPlayCountdown(5);
  }, [hasEnded, isMusicVideo, item?.id, nextUpMusicVideos.length]);

  useEffect(() => {
    if (autoPlayCountdown === null) return;
    if (autoPlayCountdown <= 0) {
      const nextSong = nextUpMusicVideos[0];
      setAutoPlayCountdown(null);
      if (nextSong) {
        setHasEnded(false);
        playMusicVideo(nextSong);
      }
      return;
    }
    const timer = setTimeout(() => {
      setAutoPlayCountdown((prev) => (prev !== null ? prev - 1 : null));
    }, 1000);
    return () => clearTimeout(timer);
  }, [autoPlayCountdown, nextUpMusicVideos, playMusicVideo]);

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

  const saveProgress = (time: number, totalDuration?: number) => {
    if (!item || item.isTrailer || item.isMusicVideo || item.offlineOnly || time < 5) return;
    const dur = totalDuration || videoRef.current?.duration || 1;
    if (!Number.isFinite(dur) || dur <= 0) return;

    if (item.episodeNumber) {
      updateWatchProgress({
        id: item.id,
        itemId: item.id,
        type: 'episode',
        title: item.subTitle?.split(': ')[1] || item.title,
        showTitle: item.showTitle || item.title,
        seasonNumber: item.seasonNumber,
        episodeNumber: item.episodeNumber,
        thumbnailUrl: item.posterUrl,
        backdropUrl: item.backdropUrl,
        videoUrl: item.videoUrl,
        genre: 'Ugandan Hits',
        durationString: formatTime(dur),
        currentTime: time,
        duration: dur,
        vjTrackName: activeVJTrack?.name,
        vjTrackId: activeVJTrack?.id
      });
    } else {
      const matchedMovie =
        parentMovie || movies.find((m) => m.id === item.id || m.id === item.movieId);
      updateWatchProgress({
        id: matchedMovie?.id || item.id,
        itemId: matchedMovie?.id || item.id,
        type: 'movie',
        title: matchedMovie?.title || item.title,
        thumbnailUrl: matchedMovie?.backdropUrl || matchedMovie?.posterUrl || item.posterUrl,
        backdropUrl: matchedMovie?.backdropUrl || item.backdropUrl,
        videoUrl: item.videoUrl,
        genre: matchedMovie?.genre || 'Action',
        durationString: matchedMovie?.duration || formatTime(dur),
        currentTime: time,
        duration: dur,
        vjTrackName: activeVJTrack?.name,
        vjTrackId: activeVJTrack?.id
      });
    }
  };

  const scheduleHideControls = useCallback(() => {
    if (hideControlsTimerRef.current) {
      clearTimeout(hideControlsTimerRef.current);
      hideControlsTimerRef.current = null;
    }
    setControlsVisible(true);
    if (videoRef.current && !videoRef.current.paused) {
      hideControlsTimerRef.current = setTimeout(() => {
        setControlsVisible(false);
        setShowSettingsMenu(false);
      }, 3500);
    }
  }, []);

  useEffect(() => {
    return () => {
      if (hideControlsTimerRef.current) {
        clearTimeout(hideControlsTimerRef.current);
      }
    };
  }, []);

  const handleExitPlayer = () => {
    if (videoRef.current && !isYouTube) {
      saveProgress(videoRef.current.currentTime, videoRef.current.duration);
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
  }, [item?.id, isYouTube]);

  const handleTogglePlayPause = () => {
    const vid = videoRef.current;
    if (!vid) return;
    if (vid.paused) {
      vid.play().catch(() => {});
    } else {
      vid.pause();
    }
    scheduleHideControls();
  };

  const handleSeekBy = (deltaSec: number) => {
    const vid = videoRef.current;
    if (!vid || !Number.isFinite(vid.duration) || vid.duration <= 0) return;
    const next = Math.min(Math.max(0, vid.currentTime + deltaSec), vid.duration);
    vid.currentTime = next;
    setCurrentTime(next);
    scheduleHideControls();
  };

  const handleSeekSlider = (e: React.ChangeEvent<HTMLInputElement>) => {
    const vid = videoRef.current;
    const target = Number(e.target.value);
    if (!vid || !Number.isFinite(target)) return;
    vid.currentTime = target;
    setCurrentTime(target);
    scheduleHideControls();
  };

  const handleToggleMute = () => {
    const vid = videoRef.current;
    if (!vid) return;
    const nextMuted = !isMuted;
    vid.muted = nextMuted;
    setIsMuted(nextMuted);
    if (!nextMuted && volume === 0) {
      vid.volume = 0.8;
      setVolume(0.8);
    }
    scheduleHideControls();
  };

  const handleVolumeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const vid = videoRef.current;
    const val = Number(e.target.value);
    if (!vid || !Number.isFinite(val)) return;
    vid.volume = val;
    vid.muted = val === 0;
    setVolume(val);
    setIsMuted(val === 0);
    scheduleHideControls();
  };

  const handleChangeSpeed = (rate: number) => {
    const vid = videoRef.current;
    if (vid) vid.playbackRate = rate;
    setPlaybackRate(rate);
    setShowSettingsMenu(false);
    showToast(`Speed: ${rate}x`);
  };

  const handleToggleFullscreen = async () => {
    const stageEl = playerStageRef.current as
      | (HTMLDivElement & { webkitRequestFullscreen?: () => Promise<void> | void })
      | null;
    const vidEl = videoRef.current as
      | (HTMLVideoElement & { webkitEnterFullscreen?: () => void })
      | null;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
        return;
      }
      if (stageEl && typeof stageEl.requestFullscreen === 'function') {
        await stageEl.requestFullscreen();
      } else if (stageEl && typeof stageEl.webkitRequestFullscreen === 'function') {
        await stageEl.webkitRequestFullscreen();
      } else if (vidEl && typeof vidEl.webkitEnterFullscreen === 'function') {
        vidEl.webkitEnterFullscreen();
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
      if (vidEl && typeof vidEl.webkitEnterFullscreen === 'function') {
        try {
          vidEl.webkitEnterFullscreen();
        } catch {
          // ignore
        }
      }
    }
  };

  const handleQualityChange = (q: ActiveQuality) => {
    if (videoRef.current && Number.isFinite(videoRef.current.currentTime) && videoRef.current.currentTime > 0) {
      pendingResumeTimeRef.current = videoRef.current.currentTime;
    }
    setUsingBackupLink(false);
    setPlaybackError('');
    setIsConvertingForPhone(false);
    setHasEnded(false);
    setIsBuffering(true);
    setActiveQuality(q);
    setShowSettingsMenu(false);
    showToast(hasSeparateQualityUrl(q) ? `Switched to ${q}` : `Quality: ${q}`);
  };

  const handleReload = () => {
    if (videoRef.current && Number.isFinite(videoRef.current.currentTime) && videoRef.current.currentTime > 0) {
      pendingResumeTimeRef.current = videoRef.current.currentTime;
    }
    setPlaybackError('');
    setIsConvertingForPhone(false);
    setHasEnded(false);
    setIsBuffering(true);
    setDriveStage('uc_direct');
    setNonDriveStage('direct');
    setReloadNonce((n) => n + 1);
    showToast('Reloading player...');
  };

  const handleSwitchToTranscodedMp4 = () => {
    if (!isDriveLink || !driveFileId) return;
    if (videoRef.current && Number.isFinite(videoRef.current.currentTime) && videoRef.current.currentTime > 0) {
      pendingResumeTimeRef.current = videoRef.current.currentTime;
    }
    setPlaybackError('');
    setIsBuffering(true);
    setIsConvertingForPhone(true);
    setDriveStage('transcoded');
    setShowSettingsMenu(false);
    setReloadNonce((n) => n + 1);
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

  const progressPercent = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const bufferedPercent = duration > 0 ? Math.min(100, (bufferedEnd / duration) * 100) : 0;

  return (
    <div className="fixed inset-0 w-screen h-[100dvh] z-[100] bg-[#070709] flex flex-col overflow-y-auto">
      {/* 1. Top bar on player: [← Back] [Movie Title] [480p] [720p] [1080p] [Fullscreen] — red 720p selected */}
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
                    title={configured ? `Stream ${q}` : `Quality ${q}`}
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

          {!requiresSubscription && (effectiveVideoSrc || youtubeSrc) && (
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

      {/* 2. MovieKart's OWN Video Player Stage (NO Google Drive iframe UI) */}
      <div
        ref={playerStageRef}
        onMouseMove={scheduleHideControls}
        className={`relative w-full bg-black flex items-center justify-center shrink-0 select-none ${
          isFullscreen ? 'h-screen w-screen' : ''
        }`}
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
          <div className="w-full max-w-5xl aspect-video flex flex-col items-center justify-center gap-2 text-center text-white p-6">
            <Loader2 className="w-8 h-8 text-[#E50914] animate-spin" />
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
        ) : !effectiveVideoSrc && !isYouTube ? (
          <div className="w-full max-w-md mx-auto text-center p-8 space-y-3">
            <AlertCircle className="w-10 h-10 text-[#E50914] mx-auto" />
            <h3 className="text-sm sm:text-base font-extrabold text-white">No Streaming Link</h3>
            <p className="text-xs text-gray-300">
              Add a video link in Admin Panel for this title.
            </p>
          </div>
        ) : isYouTube ? (
          <div
            className={`w-full ${
              isFullscreen
                ? 'h-full w-full'
                : 'max-w-5xl mx-auto aspect-video min-h-[225px] sm:min-h-[420px] max-h-[72vh]'
            } bg-black overflow-hidden relative`}
          >
            <iframe
              src={youtubeSrc}
              title={item.title}
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen"
              allowFullScreen
              className="w-full h-full border-0 bg-black"
            />
          </div>
        ) : (
          <div
            className={`relative w-full overflow-hidden bg-black ${
              isFullscreen
                ? 'h-full w-full'
                : 'max-w-5xl mx-auto aspect-video min-h-[225px] sm:min-h-[420px] max-h-[72vh]'
            }`}
          >
            {/* MovieKart Native <video> with Custom App Controls (controls={false}) */}
            <video
              key={streamKey}
              ref={videoRef}
              src={effectiveVideoSrc}
              poster={item.backdropUrl || item.posterUrl}
              playsInline
              autoPlay
              preload="metadata"
              controls={false}
              onClick={() => {
                if (showSettingsMenu) {
                  setShowSettingsMenu(false);
                  return;
                }
                setControlsVisible((v) => !v);
              }}
              onLoadStart={() => {
                setIsBuffering(true);
              }}
              onWaiting={() => {
                setIsBuffering(true);
              }}
              onLoadedMetadata={() => {
                const vid = videoRef.current;
                if (!vid) return;
                vid.volume = volume;
                vid.muted = isMuted;
                vid.playbackRate = playbackRate;
                if (Number.isFinite(vid.duration) && vid.duration > 0) {
                  setDuration(vid.duration);
                }
                const resumeTarget = pendingResumeTimeRef.current;
                if (
                  resumeTarget &&
                  resumeTarget > 0 &&
                  (!Number.isFinite(vid.duration) || resumeTarget < vid.duration)
                ) {
                  vid.currentTime = resumeTarget;
                  setCurrentTime(resumeTarget);
                  lastSavedTimeRef.current = resumeTarget;
                  pendingResumeTimeRef.current = null;
                }
              }}
              onCanPlay={() => {
                setIsBuffering(false);
                setIsConvertingForPhone(false);
                setPlaybackError('');
              }}
              onPlaying={() => {
                setIsPlaying(true);
                setIsBuffering(false);
                setIsConvertingForPhone(false);
                setPlaybackError('');
                setHasEnded(false);
                scheduleHideControls();
              }}
              onPause={() => {
                setIsPlaying(false);
                setControlsVisible(true);
              }}
              onProgress={() => {
                const vid = videoRef.current;
                if (!vid || vid.buffered.length === 0) return;
                try {
                  const end = vid.buffered.end(vid.buffered.length - 1);
                  if (Number.isFinite(end)) setBufferedEnd(end);
                } catch {
                  // ignore
                }
              }}
              onTimeUpdate={() => {
                const vid = videoRef.current;
                if (!vid) return;
                setCurrentTime(vid.currentTime || 0);
                if (Number.isFinite(vid.duration) && vid.duration > 0) {
                  setDuration(vid.duration);
                }
                if (Math.abs(vid.currentTime - lastSavedTimeRef.current) >= 4) {
                  lastSavedTimeRef.current = vid.currentTime;
                  saveProgress(vid.currentTime, vid.duration);
                }
              }}
              onEnded={() => {
                setIsPlaying(false);
                setHasEnded(true);
                setControlsVisible(true);
              }}
              onError={() => {
                const errKey = streamKey;
                setIsPlaying(false);
                setIsBuffering(false);

                // Automatic MKV -> Phone Transcoded MP4 Stream fallback (NO Drive iframe!)
                if (!item?.offlineOnly && isDriveLink && driveFileId) {
                  if (driveStage === 'uc_direct') {
                    if (
                      videoRef.current &&
                      Number.isFinite(videoRef.current.currentTime) &&
                      videoRef.current.currentTime > 0
                    ) {
                      pendingResumeTimeRef.current = videoRef.current.currentTime;
                    }
                    setIsConvertingForPhone(true);
                    setIsBuffering(true);
                    setPlaybackError('');
                    setDriveStage('transcoded');
                    return;
                  }

                  // Transcoded stream also failed — probe proxy JSON for exact reason
                  fetch(buildDriveTranscodeProxyUrl(driveFileId, activeQuality), {
                    method: 'HEAD',
                    cache: 'no-store'
                  })
                    .then((res) => (res.ok ? null : res.json().catch(() => null)))
                    .then((data) => {
                      if (activeStreamKeyRef.current !== errKey) return;
                      setIsConvertingForPhone(false);
                      setPlaybackError(
                        typeof data?.error === 'string' && data.error.trim()
                          ? data.error.trim()
                          : 'Could not stream on this phone. Tap Download or Open Original Link.'
                      );
                    })
                    .catch(() => {
                      if (activeStreamKeyRef.current !== errKey) return;
                      setIsConvertingForPhone(false);
                      setPlaybackError(
                        'Could not stream on this phone. Tap Download or Open Original Link.'
                      );
                    });
                  return;
                }

                // Non-Drive URL: try /proxy once if direct failed
                if (!item?.offlineOnly && nonDriveStage === 'direct' && hostInfo.isDirectStream) {
                  setIsBuffering(true);
                  setPlaybackError('');
                  setNonDriveStage('proxy');
                  return;
                }

                setIsConvertingForPhone(false);
                if (isMkvUrl(trimmedActiveUrl)) {
                  setPlaybackError(
                    'This MKV format cannot decode on phone browser. Tap Download to play.'
                  );
                } else {
                  setPlaybackError('Cannot play this video link. Tap Reload or Download.');
                }
              }}
              className="w-full h-full object-contain bg-black"
            />

            {/* "Converting for phone..." / Buffering Spinner Overlay */}
            {(isConvertingForPhone || (isBuffering && !playbackError)) && (
              <div className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center bg-black/55 px-4 text-center">
                <Loader2 className="w-10 h-10 text-[#E50914] animate-spin mb-2" />
                {isConvertingForPhone && (
                  <>
                    <p className="text-sm sm:text-base font-extrabold text-white">
                      Converting for phone...
                    </p>
                    <p className="text-[11px] sm:text-xs text-gray-300 mt-0.5">
                      Loading MP4 stream in MovieKart player
                    </p>
                  </>
                )}
              </div>
            )}

            {/* Center Play/Pause + -10s / +10s Touch Controls on Phone */}
            {!playbackError && !isConvertingForPhone && (controlsVisible || !isPlaying) && (
              <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center gap-6 sm:gap-10">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleSeekBy(-10);
                  }}
                  aria-label="Rewind 10 seconds"
                  className="pointer-events-auto w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-black/60 hover:bg-black/80 border border-white/20 text-white flex items-center justify-center backdrop-blur-sm cursor-pointer active:scale-90 transition-transform"
                >
                  <RotateCcw className="w-4 h-4 sm:w-5 sm:h-5" />
                </button>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleTogglePlayPause();
                  }}
                  aria-label={isPlaying ? 'Pause' : 'Play'}
                  className="pointer-events-auto w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-[#E50914]/95 hover:bg-[#E50914] text-white flex items-center justify-center shadow-2xl shadow-red-600/50 cursor-pointer active:scale-95 transition-transform"
                >
                  {isPlaying ? (
                    <Pause className="w-6 h-6 sm:w-7 sm:h-7 fill-white" />
                  ) : (
                    <Play className="w-6 h-6 sm:w-7 sm:h-7 fill-white translate-x-0.5" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleSeekBy(10);
                  }}
                  aria-label="Forward 10 seconds"
                  className="pointer-events-auto w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-black/60 hover:bg-black/80 border border-white/20 text-white flex items-center justify-center backdrop-blur-sm cursor-pointer active:scale-90 transition-transform"
                >
                  <RotateCw className="w-4 h-4 sm:w-5 sm:h-5" />
                </button>
              </div>
            )}

            {/* MovieKart Custom Bottom Control Bar: Progress Bar, Time, Play/Pause, Volume, Settings Gear, Fullscreen */}
            {!playbackError && (controlsVisible || !isPlaying) && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-black/95 via-black/75 to-transparent px-3 sm:px-4 pb-2.5 pt-8 space-y-1.5"
              >
                {/* Seekable Progress Bar */}
                <div className="relative w-full h-5 flex items-center group">
                  <div className="w-full h-1.5 rounded-full bg-white/25 overflow-hidden relative">
                    <div
                      className="absolute inset-y-0 left-0 bg-white/35 rounded-full"
                      style={{ width: `${bufferedPercent}%` }}
                    />
                    <div
                      className="absolute inset-y-0 left-0 bg-[#E50914] rounded-full"
                      style={{ width: `${progressPercent}%` }}
                    />
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={duration > 0 ? duration : 100}
                    step={0.5}
                    value={Math.min(currentTime, duration > 0 ? duration : 100)}
                    onChange={handleSeekSlider}
                    aria-label="Seek video progress"
                    className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                  />
                </div>

                {/* Controls Row: Play/Pause, Volume, Time, Settings Gear, Fullscreen */}
                <div className="flex items-center justify-between gap-2 text-white">
                  <div className="flex items-center gap-2 sm:gap-3 min-w-0">
                    <button
                      type="button"
                      onClick={handleTogglePlayPause}
                      aria-label={isPlaying ? 'Pause' : 'Play'}
                      className="p-1.5 rounded-lg hover:bg-white/15 cursor-pointer shrink-0"
                    >
                      {isPlaying ? (
                        <Pause className="w-4 h-4 fill-white" />
                      ) : (
                        <Play className="w-4 h-4 fill-white" />
                      )}
                    </button>

                    {/* Volume Icon + Compact Slider */}
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={handleToggleMute}
                        aria-label={isMuted ? 'Unmute' : 'Mute'}
                        className="p-1.5 rounded-lg hover:bg-white/15 cursor-pointer"
                      >
                        {isMuted || volume === 0 ? (
                          <VolumeX className="w-4 h-4 text-red-400" />
                        ) : (
                          <Volume2 className="w-4 h-4" />
                        )}
                      </button>
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.05}
                        value={isMuted ? 0 : volume}
                        onChange={handleVolumeChange}
                        aria-label="Volume"
                        className="w-14 sm:w-20 accent-[#E50914] h-1 cursor-pointer"
                      />
                    </div>

                    {/* Time: current / total */}
                    <span className="text-[11px] sm:text-xs font-semibold tabular-nums text-gray-200 truncate">
                      {formatTime(currentTime)} / {formatTime(duration)}
                    </span>
                  </div>

                  {/* Right Group: Settings Gear + Fullscreen */}
                  <div className="relative flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setShowSettingsMenu((prev) => !prev)}
                      aria-label="Player Settings"
                      title="Settings"
                      className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                        showSettingsMenu ? 'bg-[#E50914] text-white' : 'hover:bg-white/15'
                      }`}
                    >
                      <Settings className="w-4 h-4" />
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleToggleFullscreen()}
                      aria-label={isFullscreen ? 'Exit Full Screen' : 'Full Screen'}
                      title={isFullscreen ? 'Exit Full Screen' : 'Full Screen'}
                      className="p-1.5 rounded-lg hover:bg-white/15 cursor-pointer"
                    >
                      {isFullscreen ? (
                        <Minimize2 className="w-4 h-4" />
                      ) : (
                        <Maximize2 className="w-4 h-4" />
                      )}
                    </button>

                    {/* Settings Gear Popover */}
                    {showSettingsMenu && (
                      <div className="absolute right-0 bottom-10 w-56 rounded-2xl bg-[#12121a]/95 border border-white/15 shadow-2xl p-3 space-y-3 backdrop-blur-md z-30">
                        <div>
                          <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400 mb-1.5">
                            Quality
                          </p>
                          <div className="grid grid-cols-3 gap-1">
                            {QUALITIES.map((q) => (
                              <button
                                key={q}
                                type="button"
                                onClick={() => handleQualityChange(q)}
                                className={`py-1 rounded-lg text-[11px] font-extrabold cursor-pointer ${
                                  activeQuality === q
                                    ? 'bg-[#E50914] text-white'
                                    : 'bg-white/10 text-gray-300 hover:bg-white/20'
                                }`}
                              >
                                {q}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div>
                          <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400 mb-1.5">
                            Playback Speed
                          </p>
                          <div className="flex flex-wrap gap-1">
                            {PLAYBACK_SPEEDS.map((sp) => (
                              <button
                                key={sp}
                                type="button"
                                onClick={() => handleChangeSpeed(sp)}
                                className={`px-2 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                                  playbackRate === sp
                                    ? 'bg-[#E50914] text-white'
                                    : 'bg-white/10 text-gray-300 hover:bg-white/20'
                                }`}
                              >
                                {sp}x
                              </button>
                            ))}
                          </div>
                        </div>

                        {isDriveLink && driveFileId && driveStage !== 'transcoded' && (
                          <button
                            type="button"
                            onClick={handleSwitchToTranscodedMp4}
                            className="w-full py-1.5 px-2.5 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] font-bold text-white border border-white/10 cursor-pointer"
                          >
                            Switch to Phone MP4 Stream
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* Playback Error Overlay (MovieKart App Error — NEVER Drive iframe) */}
            {playbackError && (
              <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-black/92 p-5 text-center space-y-3">
                <AlertCircle className="w-10 h-10 text-[#E50914]" />
                <p className="text-sm sm:text-base font-extrabold text-white max-w-md">
                  {playbackError}
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={handleReload}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#E50914] hover:bg-red-700 text-white text-xs font-extrabold cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Retry</span>
                  </button>
                  {safeOriginalExternalUrl && (
                    <a
                      href={safeOriginalExternalUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold border border-white/15 cursor-pointer"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>Open Original Link</span>
                    </a>
                  )}
                  {safeDownloadUrl && (
                    <a
                      href={safeDownloadUrl}
                      download
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-black text-xs font-extrabold cursor-pointer"
                    >
                      <Download className="w-4 h-4" />
                      <span>Download</span>
                    </a>
                  )}
                </div>
              </div>
            )}

            {/* Music Video Auto-Next Banner */}
            {hasEnded && isMusicVideo && nextUpMusicVideos.length > 0 && (
              <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-black/85 p-5 text-center space-y-3">
                <p className="text-xs font-bold uppercase tracking-wider text-red-400">
                  Up Next {autoPlayCountdown !== null ? `in ${autoPlayCountdown}s` : ''}
                </p>
                <p className="text-base font-extrabold text-white">{nextUpMusicVideos[0].title}</p>
                <button
                  type="button"
                  onClick={() => {
                    setAutoPlayCountdown(null);
                    setHasEnded(false);
                    playMusicVideo(nextUpMusicVideos[0]);
                  }}
                  className="px-5 py-2 rounded-xl bg-[#E50914] hover:bg-red-700 text-white text-xs font-extrabold cursor-pointer"
                >
                  Play Now
                </button>
              </div>
            )}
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
                onClick={handleReload}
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
                    onClick={() => {
                      setUsingBackupLink((prev) => !prev);
                      setPlaybackError('');
                      setDriveStage('uc_direct');
                      setNonDriveStage('direct');
                    }}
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

      {/* 4. Below buttons: Left poster, Right Title + (Year • 720p • VJ Name) + Description 3-4 lines */}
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
                      onClick={() => {
                        setAutoPlayCountdown(null);
                        setHasEnded(false);
                        playMusicVideo(song);
                      }}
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
                  onClick={() => {
                    setHasEnded(false);
                    playEpisode(
                      nextEpisodeInfo.show,
                      nextEpisodeInfo.seasonNumber,
                      nextEpisodeInfo.episode,
                      activeVJTrack?.id
                    );
                  }}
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
                      onClick={() => {
                        setHasEnded(false);
                        playMovie(rel);
                      }}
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
