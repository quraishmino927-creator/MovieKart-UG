import React, { useRef, useState, useEffect, useCallback } from 'react';
import { useMovieContext } from '../context/MovieContext';
import {
  Play,
  Pause,
  RotateCcw,
  RotateCw,
  ArrowLeft,
  Download,
  CheckCircle2,
  MessageSquareQuote,
  Film,
  Loader2,
  WifiOff,
  Volume2,
  VolumeX,
  Settings,
  Maximize,
  Minimize,
  Smartphone,
  AlertCircle,
  RefreshCw,
  Check,
  Heart,
  Share2,
  SkipForward,
  Music,
  Eye,
  Clock
} from 'lucide-react';
import { VJTrack, MusicVideo, TVShow, Episode, Movie } from '../types';
import { isYouTubeUrl, toYouTubeEmbedUrl, resolveYouTubeStream } from '../lib/liveChannels';
import {
  getOfflineVideoRecord,
  toDirectPlayableVideoUrl,
  isHttpMixedContentUrl,
  buildHttpsVideoProxyUrl
} from '../lib/offlineDownloads';
import { probeStreamDiagnostics } from '../lib/mp4FastStart';

type QualityMode = 'auto' | '480p' | '720p' | '1080p';
type ActiveQuality = '480p' | '720p' | '1080p';

const INITIAL_BUFFER_SECONDS = 0.5;
const MAX_BUFFER_SECONDS = 3;
const NO_DATA_TIMEOUT_MS = 5000;
const SLOW_NETWORK_720P_SWITCH_MS = 8000;
const AUTO_INITIAL_480P_MS = 10000;
const SERVER_BUSY_AUTO_RETRY_MS = 3500;

const QUALITY_OPTIONS: { value: QualityMode; label: string; hint: string }[] = [
  { value: 'auto', label: 'Auto (480p → HD)', hint: 'Starts on 480p for 10s, upgrades when stable' },
  { value: '480p', label: '480p Data Saver', hint: 'Fastest on slow mobile networks' },
  { value: '720p', label: '720p HD (Default)', hint: 'Balanced HD stream' },
  { value: '1080p', label: '1080p Full HD', hint: 'Best detail on fast WiFi' },
];

const PLAYBACK_SPEEDS = [0.75, 1, 1.25, 1.5];

const getStableAutoTargetQuality = (): ActiveQuality => {
  if (typeof navigator !== 'undefined') {
    const nav = navigator as Navigator & {
      connection?: { type?: string; effectiveType?: string; downlink?: number; saveData?: boolean };
    };
    const conn = nav.connection;
    if (conn?.saveData) return '480p';
    if (conn?.type === 'wifi' || conn?.type === 'ethernet') {
      if (!conn.downlink || conn.downlink >= 5) return '1080p';
      return '720p';
    }
    if (conn?.downlink && conn.downlink >= 6) return '1080p';
    if (conn?.effectiveType === 'slow-2g' || conn?.effectiveType === '2g') return '480p';
  }
  return '720p';
};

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
    isAdminAuthenticated,
    showToast
  } = useMovieContext();

  const playerRootRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const lastSavedTimeRef = useRef<number>(0);
  const hideControlsTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autoUpgradeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stallDropTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const noDataWatchdogRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const serverRetryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeStreamKeyRef = useRef<string>('');
  const hasStreamStartedRef = useRef<boolean>(false);
  const stallCountRef = useRef<number>(0);
  const lastProgressTimeRef = useRef<number>(0);
  const speedSampleRef = useRef<{ bufferedEnd: number; timeMs: number }>({
    bufferedEnd: 0,
    timeMs: 0,
  });
  const probedContentLengthRef = useRef<number | null>(null);
  const lastTapRef = useRef<{ time: number; side: 'left' | 'right' | 'center' }>({
    time: 0,
    side: 'center',
  });
  const pendingResumeTimeRef = useRef<number | null>(null);

  const [viewport, setViewport] = useState(() => ({
    width: typeof window !== 'undefined' ? window.innerWidth : 1280,
    height: typeof window !== 'undefined' ? window.innerHeight : 720,
  }));
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [forcedLandscape, setForcedLandscape] = useState<boolean>(false);

  // Playback state — default to 720p (NOT 1080p); "Auto" starts on 480p for 10s then upgrades when stable
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [hasStartedPlaying, setHasStartedPlaying] = useState<boolean>(false);
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [duration, setDuration] = useState<number>(0);
  const [bufferedEnd, setBufferedEnd] = useState<number>(0);
  const [bufferedAhead, setBufferedAhead] = useState<number>(0);
  const [volume, setVolume] = useState<number>(1);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [showVolumeSlider, setShowVolumeSlider] = useState<boolean>(false);
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [qualityMode, setQualityMode] = useState<QualityMode>('720p');
  const [activeQuality, setActiveQuality] = useState<ActiveQuality>('720p');
  const [autoStartedAt, setAutoStartedAt] = useState<number>(0);
  const [usingBackupLink, setUsingBackupLink] = useState<boolean>(false);
  const [forceDirectHttps, setForceDirectHttps] = useState<boolean>(false);
  const [autoRetryCount, setAutoRetryCount] = useState<number>(0);
  const [reloadNonce, setReloadNonce] = useState<number>(0);

  // Controls & overlays
  const [controlsVisible, setControlsVisible] = useState<boolean>(true);
  const [showSettingsMenu, setShowSettingsMenu] = useState<boolean>(false);
  const [isBuffering, setIsBuffering] = useState<boolean>(true);
  const [showSlowNetworkPrompt, setShowSlowNetworkPrompt] = useState<boolean>(false);
  const [slowSwitchNotice, setSlowSwitchNotice] = useState<string>('');
  const [playbackError, setPlaybackError] = useState<string>('');
  const [debugStatus, setDebugStatus] = useState<string>('Connecting');
  const [debugSpeedKbps, setDebugSpeedKbps] = useState<number>(0);
  const [seekFeedback, setSeekFeedback] = useState<'back' | 'forward' | null>(null);

  // VJ commentary, music auto-next & end state
  const [showVJCommentary, setShowVJCommentary] = useState<boolean>(true);
  const [currentVJQuote, setCurrentVJQuote] = useState<string>('');
  const [hasEnded, setHasEnded] = useState<boolean>(false);
  const [autoPlayCountdown, setAutoPlayCountdown] = useState<number | null>(null);
  const [activeVJTrack, setActiveVJTrack] = useState<VJTrack | null>(selectedVJTrack);

  // Offline blob lookup (IndexedDB only — zero network download)
  const [localOfflineUrl, setLocalOfflineUrl] = useState<string>('');
  const [checkingOfflineBlob, setCheckingOfflineBlob] = useState<boolean>(false);
  const [resolvedYoutubeUrl, setResolvedYoutubeUrl] = useState<string>('');

  const item = currentlyPlayingItem;
  const primaryVideoUrl = (item?.videoUrl || '').trim();
  const url480p = (item?.link480p || '').trim();
  const url720p = (item?.link720p || '').trim();
  const url1080p = (item?.link1080p || '').trim();
  const backupVideoUrl = (item?.backupVideoUrl || '').trim();
  const hasBackupLink = Boolean(backupVideoUrl && backupVideoUrl !== primaryVideoUrl);

  const resolveQualityUrl = useCallback(
    (q: ActiveQuality): string => {
      if (q === '480p') return url480p || primaryVideoUrl || url720p || url1080p;
      if (q === '720p') return url720p || primaryVideoUrl || url480p || url1080p;
      return url1080p || primaryVideoUrl || url720p || url480p;
    },
    [url480p, url720p, url1080p, primaryVideoUrl]
  );

  const hasSeparateQualityUrl = (q: ActiveQuality): boolean => {
    if (q === '480p') return Boolean(url480p);
    if (q === '720p') return Boolean(url720p);
    return Boolean(url1080p);
  };

  const videoUrl = usingBackupLink && hasBackupLink ? backupVideoUrl : resolveQualityUrl(activeQuality);

  useEffect(() => {
    setActiveVJTrack(selectedVJTrack);
  }, [selectedVJTrack]);

  // Reset per-item playback state when opening a new movie/episode (default quality = 720p)
  useEffect(() => {
    if (!item) return;
    hasStreamStartedRef.current = false;
    stallCountRef.current = 0;
    lastProgressTimeRef.current = 0;
    speedSampleRef.current = { bufferedEnd: 0, timeMs: Date.now() };
    probedContentLengthRef.current = null;
    setHasEnded(false);
    setHasStartedPlaying(false);
    setAutoPlayCountdown(null);
    setPlaybackError('');
    setDebugStatus('Connecting');
    setDebugSpeedKbps(0);
    setSlowSwitchNotice('');
    setIsBuffering(true);
    setShowSlowNetworkPrompt(false);
    setQualityMode('720p');
    setActiveQuality('720p');
    setAutoStartedAt(0);
    setUsingBackupLink(false);
    setForceDirectHttps(false);
    setAutoRetryCount(0);
    setReloadNonce(0);
    setCurrentTime(0);
    setDuration(0);
    setBufferedEnd(0);
    setBufferedAhead(0);
    setShowSettingsMenu(false);
    setControlsVisible(true);
    setForcedLandscape(false);
    lastSavedTimeRef.current = 0;
    pendingResumeTimeRef.current = item.startTime && item.startTime > 0 ? item.startTime : null;
  }, [item?.id]);

  // Track viewport size & orientation changes + lock body scroll while player is open
  useEffect(() => {
    if (!item) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleResize = () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      setViewport({ width: w, height: h });
      // If user physically rotated phone into landscape, clear CSS forcedLandscape so native landscape takes over
      if (w > h) {
        setForcedLandscape(false);
      }
    };

    const handleFullscreenChange = () => {
      const doc = document as Document & { webkitFullscreenElement?: Element | null };
      const fsActive = Boolean(document.fullscreenElement || doc.webkitFullscreenElement);
      setIsFullscreen(fsActive);
      handleResize();
    };

    window.addEventListener('resize', handleResize);
    window.addEventListener('orientationchange', handleResize);
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    document.addEventListener('webkitfullscreenchange', handleFullscreenChange);
    handleResize();

    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('orientationchange', handleResize);
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      document.removeEventListener('webkitfullscreenchange', handleFullscreenChange);
    };
  }, [item?.id]);

  const isPortraitPhone = viewport.height > viewport.width && viewport.width < 768;
  const isMobileViewport = Math.min(viewport.width, viewport.height) < 768;
  const isLandscapeView = !isPortraitPhone || forcedLandscape;

  // Attempt native fullscreen + landscape lock
  const enterFullscreenLandscape = useCallback(async (allowCssFallback = false) => {
    const targetEl = (playerRootRef.current || document.documentElement) as HTMLElement & {
      webkitRequestFullscreen?: () => Promise<void> | void;
    };
    const orientationApi = window.screen?.orientation as
      | (ScreenOrientation & { lock?: (orientation: string) => Promise<void> })
      | undefined;

    let lockedNativeOrientation = false;

    try {
      if (!document.fullscreenElement) {
        if (typeof targetEl.requestFullscreen === 'function') {
          await targetEl.requestFullscreen();
        } else if (typeof targetEl.webkitRequestFullscreen === 'function') {
          await Promise.resolve(targetEl.webkitRequestFullscreen());
        }
      }
    } catch {
      // Some mobile browsers require an explicit gesture or disallow element fullscreen
    }

    try {
      if (orientationApi && typeof orientationApi.lock === 'function') {
        await orientationApi.lock('landscape');
        lockedNativeOrientation = true;
      }
    } catch {
      lockedNativeOrientation = false;
    }

    // If user explicitly tapped Rotate / Fullscreen in portrait and browser didn't rotate natively,
    // use CSS forced landscape so the movie still fills 100% of the screen horizontally.
    if (allowCssFallback && !lockedNativeOrientation && window.innerHeight > window.innerWidth) {
      setForcedLandscape(true);
    }
  }, []);

  const exitFullscreenLandscape = useCallback(async () => {
    setForcedLandscape(false);
    try {
      const orientationApi = window.screen?.orientation as
        | (ScreenOrientation & { unlock?: () => void })
        | undefined;
      if (orientationApi && typeof orientationApi.unlock === 'function') {
        orientationApi.unlock();
      }
    } catch {
      // Ignore
    }
    try {
      const doc = document as Document & { webkitExitFullscreen?: () => Promise<void> | void };
      if (document.fullscreenElement && typeof document.exitFullscreen === 'function') {
        await document.exitFullscreen();
      } else if (typeof doc.webkitExitFullscreen === 'function') {
        await Promise.resolve(doc.webkitExitFullscreen());
      }
    } catch {
      // Ignore
    }
  }, []);

  // Auto-request fullscreen + landscape when Watch Now opens on phones
  useEffect(() => {
    if (!item) return;
    if (isMobileViewport) {
      void enterFullscreenLandscape(false);
    }
  }, [item?.id]);

  // ALWAYS check IndexedDB FIRST before streaming from network
  useEffect(() => {
    if (!item || item.isTrailer) {
      setLocalOfflineUrl('');
      setCheckingOfflineBlob(false);
      return;
    }

    let cancelled = false;
    let createdObjectUrl = '';
    setCheckingOfflineBlob(true);
    setLocalOfflineUrl('');

    getOfflineVideoRecord(item.id)
      .then((record) => {
        if (cancelled) return;
        if (record?.blob) {
          createdObjectUrl = URL.createObjectURL(record.blob);
          setLocalOfflineUrl(createdObjectUrl);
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
      if (createdObjectUrl) {
        URL.revokeObjectURL(createdObjectUrl);
      }
    };
  }, [item?.id, item?.isTrailer]);

  const isDeviceOffline = typeof navigator !== 'undefined' && !navigator.onLine;
  const isStrictOfflinePlayback = Boolean(item?.offlineOnly || isDeviceOffline);
  const isPlayingLocalOffline = Boolean(localOfflineUrl);
  const missingOfflineBlob = !checkingOfflineBlob && isStrictOfflinePlayback && !isPlayingLocalOffline;

  // Keep YouTube embed ONLY for YouTube trailer links
  const isYouTube =
    !checkingOfflineBlob &&
    !isPlayingLocalOffline &&
    !isStrictOfflinePlayback &&
    isYouTubeUrl(videoUrl);

  useEffect(() => {
    if (!isYouTube || !videoUrl) {
      setResolvedYoutubeUrl('');
      return;
    }
    let cancelled = false;
    setResolvedYoutubeUrl(toYouTubeEmbedUrl(videoUrl));
    setIsBuffering(false);
    resolveYouTubeStream(videoUrl)
      .then((res) => {
        if (!cancelled && res.embedUrl) {
          setResolvedYoutubeUrl(res.embedUrl);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isYouTube, videoUrl]);

  const youtubeSrc = isYouTube ? resolvedYoutubeUrl || toYouTubeEmbedUrl(videoUrl) : '';

  const isMixedContentHttp =
    !checkingOfflineBlob &&
    !isPlayingLocalOffline &&
    !isStrictOfflinePlayback &&
    !isYouTube &&
    isHttpMixedContentUrl(videoUrl);

  // Play ALL HTTPS links (Firebase, Google Drive, CDN MP4) DIRECTLY in <video> (NO Worker proxy).
  // Only http:// links are routed via Worker Range/206 streaming passthrough unless forceDirectHttps bypassed Worker.
  const isHttpLink =
    !checkingOfflineBlob &&
    !isPlayingLocalOffline &&
    !isStrictOfflinePlayback &&
    !isYouTube &&
    isHttpMixedContentUrl(videoUrl) &&
    /^http:\/\//i.test(videoUrl);

  const shouldRouteViaHttpsProxy = isHttpLink && !forceDirectHttps;

  const effectiveVideoSrc = (() => {
    if (localOfflineUrl) return localOfflineUrl;
    if (isStrictOfflinePlayback) return '';
    if (!videoUrl) return '';
    if (shouldRouteViaHttpsProxy) {
      const proxied = buildHttpsVideoProxyUrl(videoUrl);
      return reloadNonce > 0 ? `${proxied}&mk_r=${reloadNonce}` : proxied;
    }
    const baseDirect = forceDirectHttps ? videoUrl.replace(/^http:\/\//i, 'https://') : videoUrl;
    const directHttpsUrl = toDirectPlayableVideoUrl(baseDirect);
    if (reloadNonce > 0) {
      const sep = directHttpsUrl.includes('?') ? '&' : '?';
      return `${directHttpsUrl}${sep}mk_r=${reloadNonce}`;
    }
    return directHttpsUrl;
  })();

  const streamInstanceKey = `${item?.id || 'none'}:${usingBackupLink ? 'backup' : 'main'}:${forceDirectHttps ? 'direct' : 'auto'}:${effectiveVideoSrc}:${reloadNonce}`;
  activeStreamKeyRef.current = streamInstanceKey;

  // Switch cleanly to Backup Link (Legacy link) IN THE SAME PLAYER
  const switchToBackupLink = useCallback(
    (toastMessage = 'Trying backup...') => {
      if (!hasBackupLink) return;
      const vid = videoRef.current;
      if (vid && Number.isFinite(vid.currentTime) && vid.currentTime > 0) {
        pendingResumeTimeRef.current = vid.currentTime;
      }
      hasStreamStartedRef.current = false;
      speedSampleRef.current = { bufferedEnd: 0, timeMs: Date.now() };
      probedContentLengthRef.current = null;
      setHasStartedPlaying(false);
      setUsingBackupLink(true);
      setForceDirectHttps(false);
      setPlaybackError('');
      setDebugStatus('Connecting');
      setDebugSpeedKbps(0);
      setIsBuffering(true);
      setShowSlowNetworkPrompt(false);
      if (toastMessage) {
        showToast(toastMessage);
      }
    },
    [hasBackupLink, showToast]
  );

  // Auto-hide controls after 3 seconds of inactivity while playing (YouTube / Netflix behavior)
  const scheduleHideControls = useCallback(() => {
    if (hideControlsTimerRef.current) {
      clearTimeout(hideControlsTimerRef.current);
      hideControlsTimerRef.current = null;
    }
    if (!isPlaying || isBuffering || showSettingsMenu || playbackError || hasEnded) return;
    hideControlsTimerRef.current = setTimeout(() => {
      setControlsVisible(false);
      setShowVolumeSlider(false);
    }, 3000);
  }, [isPlaying, isBuffering, showSettingsMenu, playbackError, hasEnded]);

  useEffect(() => {
    if (controlsVisible) {
      scheduleHideControls();
    }
    return () => {
      if (hideControlsTimerRef.current) {
        clearTimeout(hideControlsTimerRef.current);
      }
    };
  }, [controlsVisible, isPlaying, isBuffering, showSettingsMenu, playbackError, hasEnded, scheduleHideControls]);

  const revealControlsTemporarily = useCallback(() => {
    setControlsVisible(true);
    scheduleHideControls();
  }, [scheduleHideControls]);

  // Trigger a tiny 0-1 byte diagnostic probe when Admin debug line is visible (for status 200/206 + byte speed)
  useEffect(() => {
    if (
      !isAdminAuthenticated ||
      !item ||
      !videoUrl ||
      isYouTube ||
      isPlayingLocalOffline ||
      checkingOfflineBlob ||
      missingOfflineBlob
    ) {
      return;
    }
    let cancelled = false;
    setDebugStatus('Connecting');
    const targetForProbe = forceDirectHttps ? videoUrl.replace(/^http:\/\//i, 'https://') : videoUrl;
    probeStreamDiagnostics({
      rawUrl: targetForProbe,
      viaWorker: shouldRouteViaHttpsProxy,
    }).then((diag) => {
      if (cancelled) return;
      if (diag.contentLength) {
        probedContentLengthRef.current = diag.contentLength;
      }
      if (diag.ok) {
        setDebugStatus(diag.statusLabel);
      } else if (!diag.isCorsBlocked || !hasStreamStartedRef.current) {
        // Note: direct <video> can play non-CORS servers fine; only show Error/CORS if <video> hasn't started
        setDebugStatus((prev) =>
          prev === '200/206' || prev === '200' || prev === '206' ? prev : diag.statusLabel
        );
      }
    });
    return () => {
      cancelled = true;
    };
  }, [
    isAdminAuthenticated,
    item?.id,
    videoUrl,
    shouldRouteViaHttpsProxy,
    forceDirectHttps,
    reloadNonce,
    isYouTube,
    isPlayingLocalOffline,
    checkingOfflineBlob,
    missingOfflineBlob,
  ]);

  // 5-second no-data watchdog: if video receives no data in 5s at 0:00, probe real HTTP status
  // (Worker 522 / 404 / CORS blocked / Timeout) and auto-retry DIRECT https link bypassing Worker.
  useEffect(() => {
    if (noDataWatchdogRef.current) {
      clearTimeout(noDataWatchdogRef.current);
      noDataWatchdogRef.current = null;
    }

    if (
      !item ||
      !effectiveVideoSrc ||
      isYouTube ||
      isPlayingLocalOffline ||
      checkingOfflineBlob ||
      missingOfflineBlob ||
      playbackError ||
      hasEnded ||
      hasStartedPlaying
    ) {
      return;
    }

    let cancelled = false;
    noDataWatchdogRef.current = setTimeout(async () => {
      if (cancelled || hasStreamStartedRef.current) return;
      const vid = videoRef.current;
      if (vid && (vid.readyState >= 2 || vid.currentTime > 0)) {
        return;
      }

      const targetForProbe = forceDirectHttps ? videoUrl.replace(/^http:\/\//i, 'https://') : videoUrl;
      const diag = await probeStreamDiagnostics({
        rawUrl: targetForProbe,
        viaWorker: shouldRouteViaHttpsProxy,
      });
      if (cancelled || hasStreamStartedRef.current) return;

      if (diag.contentLength) {
        probedContentLengthRef.current = diag.contentLength;
      }

      // If source actually responded 200/206 (e.g. non-FastStart MP4 seeking moov at end via Range),
      // keep Range streaming alive without failing; 8s slow-network fallback will step down 720p -> 480p if needed.
      if (diag.ok && vid && vid.networkState === HTMLMediaElement.NETWORK_LOADING) {
        setDebugStatus(diag.statusLabel);
        return;
      }

      const realReason = diag.ok
        ? 'Timeout: stream stalled at 0:00 without playable video frames (check MP4 FastStart or CORS)'
        : diag.reason;

      setDebugStatus(diag.ok ? 'Timeout' : diag.statusLabel);

      // 1) If currently routed through Worker, auto-retry with DIRECT https:// link bypassing Worker
      if (shouldRouteViaHttpsProxy && !forceDirectHttps) {
        setForceDirectHttps(true);
        setIsBuffering(true);
        showToast(`${diag.statusLabel} — retrying direct HTTPS (bypassing Worker)...`);
        return;
      }

      // 2) If Backup Link exists and hasn't been tried yet, auto-switch inside same player
      if (hasBackupLink && !usingBackupLink) {
        switchToBackupLink(`Trying backup (${diag.statusLabel})...`);
        return;
      }

      // 3) Show real error inside player
      setIsBuffering(false);
      setIsPlaying(false);
      setControlsVisible(true);
      setPlaybackError(realReason);
    }, NO_DATA_TIMEOUT_MS);

    return () => {
      cancelled = true;
      if (noDataWatchdogRef.current) {
        clearTimeout(noDataWatchdogRef.current);
        noDataWatchdogRef.current = null;
      }
    };
  }, [
    item?.id,
    effectiveVideoSrc,
    videoUrl,
    shouldRouteViaHttpsProxy,
    forceDirectHttps,
    usingBackupLink,
    hasBackupLink,
    reloadNonce,
    isYouTube,
    isPlayingLocalOffline,
    checkingOfflineBlob,
    missingOfflineBlob,
    playbackError,
    hasEnded,
    hasStartedPlaying,
    switchToBackupLink,
    showToast,
  ]);

  // Gentle automatic in-player retry when error screen is visible (first time)
  useEffect(() => {
    if (serverRetryTimerRef.current) {
      clearTimeout(serverRetryTimerRef.current);
      serverRetryTimerRef.current = null;
    }
    if (!playbackError || autoRetryCount >= 1) return;

    serverRetryTimerRef.current = setTimeout(() => {
      const vid = videoRef.current;
      if (vid && vid.currentTime > 0) {
        pendingResumeTimeRef.current = vid.currentTime;
      }
      hasStreamStartedRef.current = false;
      setHasStartedPlaying(false);
      setAutoRetryCount((c) => c + 1);
      setPlaybackError('');
      setDebugStatus('Connecting');
      setUsingBackupLink(false);
      setIsBuffering(true);
      setShowSlowNetworkPrompt(false);
      setReloadNonce((n) => n + 1);
    }, SERVER_BUSY_AUTO_RETRY_MS);

    return () => {
      if (serverRetryTimerRef.current) {
        clearTimeout(serverRetryTimerRef.current);
        serverRetryTimerRef.current = null;
      }
    };
  }, [playbackError, autoRetryCount]);

  // "Auto" Quality Mode: start on 480p for first 10 seconds, then upgrade to 720p/1080p once network is stable
  useEffect(() => {
    if (autoUpgradeTimerRef.current) {
      clearTimeout(autoUpgradeTimerRef.current);
      autoUpgradeTimerRef.current = null;
    }

    if (
      qualityMode !== 'auto' ||
      !item ||
      isYouTube ||
      isPlayingLocalOffline ||
      playbackError ||
      hasEnded ||
      activeQuality !== '480p'
    ) {
      return;
    }

    const elapsed = autoStartedAt > 0 ? Date.now() - autoStartedAt : 0;
    const delay = Math.max(1500, AUTO_INITIAL_480P_MS - elapsed);

    autoUpgradeTimerRef.current = setTimeout(() => {
      if (qualityMode !== 'auto') return;
      if (stallCountRef.current === 0 && !isBuffering && hasStreamStartedRef.current) {
        const target = getStableAutoTargetQuality();
        if (target !== '480p') {
          const targetUrl = resolveQualityUrl(target);
          if (targetUrl !== videoUrl && videoRef.current) {
            const curTime = videoRef.current.currentTime;
            if (Number.isFinite(curTime) && curTime > 0) {
              pendingResumeTimeRef.current = curTime;
            }
            hasStreamStartedRef.current = false;
            setHasStartedPlaying(false);
            setIsBuffering(true);
          }
          setActiveQuality(target);
          showToast(`Network stable — Auto upgraded to ${target}`);
        }
      } else {
        setAutoStartedAt(Date.now() - (AUTO_INITIAL_480P_MS - 4000));
        stallCountRef.current = 0;
      }
    }, delay);

    return () => {
      if (autoUpgradeTimerRef.current) {
        clearTimeout(autoUpgradeTimerRef.current);
        autoUpgradeTimerRef.current = null;
      }
    };
  }, [
    qualityMode,
    activeQuality,
    autoStartedAt,
    item?.id,
    isYouTube,
    isPlayingLocalOffline,
    playbackError,
    hasEnded,
    isBuffering,
    resolveQualityUrl,
    videoUrl,
    showToast
  ]);

  // If 720p (or 1080p) buffers > 8 seconds (either at start or mid-stream), auto-switch to 480p INSIDE same player
  useEffect(() => {
    if (stallDropTimerRef.current) {
      clearTimeout(stallDropTimerRef.current);
      stallDropTimerRef.current = null;
    }

    if (
      !item ||
      isYouTube ||
      isPlayingLocalOffline ||
      checkingOfflineBlob ||
      missingOfflineBlob ||
      playbackError ||
      hasEnded ||
      !isBuffering ||
      activeQuality === '480p'
    ) {
      setShowSlowNetworkPrompt(false);
      return;
    }

    const promptTimer = setTimeout(() => {
      if (isBuffering) {
        setShowSlowNetworkPrompt(true);
      }
    }, 3500);

    stallDropTimerRef.current = setTimeout(() => {
      const nextUrl = resolveQualityUrl('480p');
      if (nextUrl !== videoUrl && videoRef.current) {
        const curTime = videoRef.current.currentTime;
        if (Number.isFinite(curTime) && curTime > 0) {
          pendingResumeTimeRef.current = curTime;
        }
        hasStreamStartedRef.current = false;
        setHasStartedPlaying(false);
      }
      setQualityMode('480p');
      setActiveQuality('480p');
      setForceDirectHttps(false);
      setShowSlowNetworkPrompt(false);
      setSlowSwitchNotice('Slow network, switched to 480p');
      showToast('Slow network, switched to 480p');
      setTimeout(() => {
        setSlowSwitchNotice((prev) => (prev === 'Slow network, switched to 480p' ? '' : prev));
      }, 4500);
    }, SLOW_NETWORK_720P_SWITCH_MS);

    return () => {
      clearTimeout(promptTimer);
      if (stallDropTimerRef.current) {
        clearTimeout(stallDropTimerRef.current);
        stallDropTimerRef.current = null;
      }
    };
  }, [
    item?.id,
    isYouTube,
    isPlayingLocalOffline,
    checkingOfflineBlob,
    missingOfflineBlob,
    playbackError,
    hasEnded,
    isBuffering,
    activeQuality,
    resolveQualityUrl,
    videoUrl,
    showToast
  ]);

  // Apply playbackRate & volume to <video>
  useEffect(() => {
    if (!videoRef.current) return;
    videoRef.current.playbackRate = playbackRate;
  }, [playbackRate, effectiveVideoSrc]);

  useEffect(() => {
    if (!videoRef.current) return;
    videoRef.current.volume = isMuted ? 0 : volume;
    videoRef.current.muted = isMuted;
  }, [volume, isMuted, effectiveVideoSrc]);

  // Format time (seconds -> m:ss or h:mm:ss)
  const formatTime = (timeInSec: number) => {
    if (!Number.isFinite(timeInSec) || timeInSec < 0) return '0:00';
    const hrs = Math.floor(timeInSec / 3600);
    const mins = Math.floor((timeInSec % 3600) / 60);
    const secs = Math.floor(timeInSec % 60);
    if (hrs > 0) {
      return `${hrs}:${mins < 10 ? '0' : ''}${mins}:${secs < 10 ? '0' : ''}${secs}`;
    }
    return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
  };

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
  }, [isMusicVideo, item?.id, item?.musicVideoId, item?.artist, item?.musicCategory, currentMusicVideo, musicVideos]);

  // YouTube-style auto-play next countdown when a Music Video finishes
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
          url: shareUrl,
        });
        return;
      }
    } catch {
      // Fall back to clipboard copy if user dismissed native share or unsupported
    }

    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(`${shareText} — ${shareUrl}`);
        showToast('Song link copied! Share with your friends.');
        return;
      }
    } catch {
      // Fallback toast
    }
    showToast(`Share: ${shareText}`);
  };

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

  const nextEpisodeInfo: { show: TVShow; seasonNumber: number; episode: Episode } | null = React.useMemo(() => {
    if (!item || !currentShow || !item.episodeNumber) return null;
    const seasons = [...(currentShow.seasons || [])].sort((a, b) => a.seasonNumber - b.seasonNumber);
    const currentSeasonNum = item.seasonNumber || 1;
    const currentSeason = seasons.find((s) => s.seasonNumber === currentSeasonNum);
    if (currentSeason) {
      const sortedEps = [...(currentSeason.episodes || [])].sort(
        (a, b) => a.episodeNumber - b.episodeNumber
      );
      const nextInSame = sortedEps.find((ep) => ep.episodeNumber > item.episodeNumber!);
      if (nextInSame) {
        return { show: currentShow, seasonNumber: currentSeason.seasonNumber, episode: nextInSame };
      }
    }
    const nextSeason = seasons.find(
      (s) => s.seasonNumber > currentSeasonNum && (s.episodes || []).length > 0
    );
    if (nextSeason) {
      const sortedNextEps = [...nextSeason.episodes].sort((a, b) => a.episodeNumber - b.episodeNumber);
      if (sortedNextEps[0]) {
        return { show: currentShow, seasonNumber: nextSeason.seasonNumber, episode: sortedNextEps[0] };
      }
    }
    return null;
  }, [item?.id, item?.episodeNumber, item?.seasonNumber, currentShow]);

  const relatedMovies: Movie[] = React.useMemo(() => {
    if (!item || isMusicVideo) return [];
    const currentMovieId = parentMovie?.id || item.movieId || item.id;
    const targetGenre = parentMovie?.genre || currentShow?.genre;

    return movies
      .filter((m) => m.id !== currentMovieId && Boolean(m.videoUrl))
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
    if (!item || item.isTrailer || item.isMusicVideo || time < 5) return;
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
      const matchedMovie = parentMovie || movies.find((m) => m.id === item.id || m.id === item.movieId);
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

  const handleExitPlayer = () => {
    if (videoRef.current && !isYouTube) {
      saveProgress(videoRef.current.currentTime, videoRef.current.duration);
    }
    void exitFullscreenLandscape();
    closePlayer();
  };

  // Playback control helpers
  const togglePlayPause = () => {
    const vid = videoRef.current;
    if (!vid) return;
    setHasEnded(false);
    if (vid.paused || vid.ended) {
      vid.play().catch(() => {});
    } else {
      vid.pause();
    }
    revealControlsTemporarily();
  };

  const skipBySeconds = (delta: number) => {
    const vid = videoRef.current;
    if (!vid) return;
    const total = Number.isFinite(vid.duration) && vid.duration > 0 ? vid.duration : duration;
    const nextTime = Math.max(0, Math.min(total || vid.currentTime + delta, vid.currentTime + delta));
    vid.currentTime = nextTime;
    setCurrentTime(nextTime);
    setSeekFeedback(delta < 0 ? 'back' : 'forward');
    setTimeout(() => setSeekFeedback(null), 550);
    revealControlsTemporarily();
  };

  const handleSeekChange = (nextSeconds: number) => {
    const vid = videoRef.current;
    if (!vid) return;
    vid.currentTime = nextSeconds;
    setCurrentTime(nextSeconds);
    revealControlsTemporarily();
  };

  const handleToggleMute = () => {
    if (isMuted) {
      setIsMuted(false);
      if (volume === 0) setVolume(0.8);
    } else {
      setIsMuted(true);
    }
    revealControlsTemporarily();
  };

  const handleQualitySelect = (mode: QualityMode) => {
    const nextActive: ActiveQuality = mode === 'auto' ? '480p' : mode;
    const nextUrl = resolveQualityUrl(nextActive);
    const willSwitchStream = Boolean(nextUrl && nextUrl !== videoUrl);

    if (willSwitchStream && videoRef.current) {
      const curTime = videoRef.current.currentTime;
      if (Number.isFinite(curTime) && curTime > 0) {
        pendingResumeTimeRef.current = curTime;
      }
      hasStreamStartedRef.current = false;
      setHasStartedPlaying(false);
      setIsBuffering(true);
    }

    setUsingBackupLink(false);
    setForceDirectHttps(false);
    setPlaybackError('');
    setDebugStatus('Connecting');
    setQualityMode(mode);
    setShowSettingsMenu(false);
    setShowSlowNetworkPrompt(false);
    setActiveQuality(nextActive);

    if (mode === 'auto') {
      stallCountRef.current = 0;
      setAutoStartedAt(Date.now());
      showToast('Auto Quality ON — Starting 480p link, upgrading when stable');
    } else {
      showToast(
        hasSeparateQualityUrl(mode)
          ? `Streaming ${mode} link`
          : `Quality set to ${mode} (using default stream)`
      );
    }
    revealControlsTemporarily();
  };

  const handleRetryPlayback = () => {
    const vid = videoRef.current;
    if (vid && vid.currentTime > 0) {
      pendingResumeTimeRef.current = vid.currentTime;
    }
    hasStreamStartedRef.current = false;
    speedSampleRef.current = { bufferedEnd: 0, timeMs: Date.now() };
    setHasStartedPlaying(false);
    setPlaybackError('');
    setDebugStatus('Connecting');
    setDebugSpeedKbps(0);
    setUsingBackupLink(false);
    setForceDirectHttps(false);
    setIsBuffering(true);
    setShowSlowNetworkPrompt(false);
    setReloadNonce((n) => n + 1);
  };

  const handleRetryDirectBypass = () => {
    const vid = videoRef.current;
    if (vid && vid.currentTime > 0) {
      pendingResumeTimeRef.current = vid.currentTime;
    }
    hasStreamStartedRef.current = false;
    setHasStartedPlaying(false);
    setPlaybackError('');
    setDebugStatus('Connecting');
    setForceDirectHttps(true);
    setIsBuffering(true);
    setShowSlowNetworkPrompt(false);
    setReloadNonce((n) => n + 1);
    showToast('Bypassing Worker — retrying direct HTTPS link...');
  };

  const handleTryBackupAction = () => {
    const vid = videoRef.current;
    if (vid && vid.currentTime > 0) {
      pendingResumeTimeRef.current = vid.currentTime;
    }
    if (hasBackupLink && !usingBackupLink) {
      switchToBackupLink('Trying backup...');
    } else if (hasBackupLink) {
      hasStreamStartedRef.current = false;
      setHasStartedPlaying(false);
      setPlaybackError('');
      setDebugStatus('Connecting');
      setIsBuffering(true);
      setReloadNonce((n) => n + 1);
      showToast('Trying backup...');
    } else {
      handleRetryPlayback();
    }
  };

  const handleRotateToggle = () => {
    if (forcedLandscape) {
      void exitFullscreenLandscape();
    } else if (isPortraitPhone) {
      void enterFullscreenLandscape(true);
    } else if (isFullscreen) {
      void exitFullscreenLandscape();
    } else {
      void enterFullscreenLandscape(true);
    }
    revealControlsTemporarily();
  };

  const handleFullscreenToggle = () => {
    if (isFullscreen || forcedLandscape) {
      void exitFullscreenLandscape();
    } else {
      void enterFullscreenLandscape(isPortraitPhone);
    }
    revealControlsTemporarily();
  };

  // Single tap toggles controls; double-tap left/right skips -10s/+10s
  const handleVideoSurfaceTap = (e: React.MouseEvent<HTMLDivElement>) => {
    if (showSettingsMenu) {
      setShowSettingsMenu(false);
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = rect.width > 0 ? (e.clientX - rect.left) / rect.width : 0.5;
    const side: 'left' | 'right' | 'center' = relX < 0.33 ? 'left' : relX > 0.67 ? 'right' : 'center';
    const now = Date.now();

    if (now - lastTapRef.current.time < 280 && lastTapRef.current.side === side && side !== 'center') {
      lastTapRef.current = { time: 0, side: 'center' };
      skipBySeconds(side === 'left' ? -10 : 10);
      return;
    }

    lastTapRef.current = { time: now, side };
    setControlsVisible((prev) => !prev);
  };

  // Keyboard shortcuts (Space, ArrowLeft/Right, Escape, M, F)
  useEffect(() => {
    if (!currentlyPlayingItem) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (forcedLandscape || document.fullscreenElement) {
          void exitFullscreenLandscape();
        } else {
          handleExitPlayer();
        }
      } else if (e.key === ' ' && !isYouTube) {
        e.preventDefault();
        togglePlayPause();
      } else if (e.key === 'ArrowLeft' && !isYouTube) {
        e.preventDefault();
        skipBySeconds(-10);
      } else if (e.key === 'ArrowRight' && !isYouTube) {
        e.preventDefault();
        skipBySeconds(10);
      } else if (e.key.toLowerCase() === 'm' && !isYouTube) {
        handleToggleMute();
      } else if (e.key.toLowerCase() === 'f') {
        handleFullscreenToggle();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [currentlyPlayingItem?.id, isYouTube, forcedLandscape, isMuted, volume, duration]);

  // Periodic Ugandan VJ live commentary overlay
  useEffect(() => {
    if (!currentlyPlayingItem || !activeVJTrack || !activeVJTrack.commentaryQuotes?.length || !showVJCommentary) {
      setCurrentVJQuote('');
      return;
    }

    const quotes = activeVJTrack.commentaryQuotes;
    let quoteIndex = 0;

    setCurrentVJQuote(quotes[0]);
    const hideInitial = setTimeout(() => setCurrentVJQuote(''), 5000);

    const interval = setInterval(() => {
      quoteIndex = (quoteIndex + 1) % quotes.length;
      setCurrentVJQuote(quotes[quoteIndex]);
      setTimeout(() => setCurrentVJQuote(''), 4500);
    }, 14000);

    return () => {
      clearTimeout(hideInitial);
      clearInterval(interval);
    };
  }, [currentlyPlayingItem?.id, activeVJTrack, showVJCommentary]);

  if (!item) return null;

  const downloadInfo = getDownloadStatus(item.id);
  const isDownloaded = Boolean(downloadInfo?.status === 'completed' && downloadInfo?.hasLocalBlob);

  const syncBufferedState = (vid: HTMLVideoElement) => {
    if (!vid.buffered || vid.buffered.length === 0) {
      setBufferedEnd(0);
      setBufferedAhead(0);
      return;
    }
    try {
      const cur = vid.currentTime || 0;
      let activeEnd = vid.buffered.end(vid.buffered.length - 1);
      for (let i = 0; i < vid.buffered.length; i++) {
        const start = vid.buffered.start(i);
        const end = vid.buffered.end(i);
        if (cur >= start - 0.5 && cur <= end + 0.5) {
          activeEnd = end;
        }
      }
      const ahead = Math.max(0, activeEnd - cur);
      setBufferedEnd(activeEnd);
      setBufferedAhead(ahead);

      const dur = Number.isFinite(vid.duration) && vid.duration > 0 ? vid.duration : duration;

      // Measure real streaming speed (KB/s) from buffered growth
      const nowMs = Date.now();
      const prevSample = speedSampleRef.current;
      if (activeEnd > prevSample.bufferedEnd + 0.05 && nowMs > prevSample.timeMs + 150) {
        const deltaSec = activeEnd - prevSample.bufferedEnd;
        const elapsedSec = Math.max(0.15, (nowMs - prevSample.timeMs) / 1000);
        let bytesPerSec = 0;
        if (probedContentLengthRef.current && dur > 0) {
          bytesPerSec = ((deltaSec / dur) * probedContentLengthRef.current) / elapsedSec;
        } else {
          const estBitrateKbps =
            activeQuality === '480p' ? 950 : activeQuality === '1080p' ? 4500 : 2200;
          bytesPerSec = (estBitrateKbps * 125 * deltaSec) / elapsedSec;
        }
        const instantKbps = Math.max(1, Math.round(bytesPerSec / 1024));
        setDebugSpeedKbps((prev) => (prev > 0 ? Math.round(prev * 0.4 + instantKbps * 0.6) : instantKbps));
        speedSampleRef.current = { bufferedEnd: activeEnd, timeMs: nowMs };
      }

      // Start playing immediately once 0.5s of video arrives (never wait for 30s)
      const readyToStart =
        ahead >= INITIAL_BUFFER_SECONDS ||
        vid.readyState >= 2 ||
        (dur > 0 && activeEnd >= Math.max(0.25, dur - 0.25));
      if (readyToStart && !playbackError && !hasEnded) {
        if (!hasStartedPlaying) {
          hasStreamStartedRef.current = true;
          setIsBuffering(false);
          setDebugStatus((prev) => (prev === 'Connecting' || prev === 'CORS blocked' ? '200/206' : prev));
          if (vid.paused) {
            vid.play().catch(() => {});
          }
        } else if (isBuffering && (ahead >= INITIAL_BUFFER_SECONDS || vid.readyState >= 3)) {
          setIsBuffering(false);
          setDebugStatus((prev) => (prev === 'Connecting' || prev === 'CORS blocked' ? '200/206' : prev));
        }
      }
    } catch {
      // ignore buffered range error
    }
  };

  const handleTimeUpdate = () => {
    const vid = videoRef.current;
    if (!vid) return;
    const cur = vid.currentTime;
    setCurrentTime(cur);
    if (cur > lastProgressTimeRef.current + 0.05) {
      lastProgressTimeRef.current = cur;
      if (isBuffering) {
        setIsBuffering(false);
      }
      if (!hasStartedPlaying) {
        setHasStartedPlaying(true);
      }
    }
    if (Number.isFinite(vid.duration) && vid.duration > 0) {
      setDuration(vid.duration);
    }
    syncBufferedState(vid);
    if (Math.abs(cur - lastSavedTimeRef.current) >= 4) {
      lastSavedTimeRef.current = cur;
      saveProgress(cur, vid.duration);
    }
  };

  const handleLoadedMetadata = () => {
    const vid = videoRef.current;
    if (!vid) return;
    const dur = vid.duration;
    if (Number.isFinite(dur) && dur > 0) {
      setDuration(dur);
    }
    const resumeTarget = pendingResumeTimeRef.current;
    if (resumeTarget && resumeTarget > 0 && (!Number.isFinite(dur) || resumeTarget < dur)) {
      vid.currentTime = resumeTarget;
      setCurrentTime(resumeTarget);
      lastSavedTimeRef.current = resumeTarget;
      pendingResumeTimeRef.current = null;
    }
    vid.playbackRate = playbackRate;
    vid.volume = isMuted ? 0 : volume;
    vid.muted = isMuted;
    syncBufferedState(vid);
  };

  const playedPercent = duration > 0 ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0;
  const bufferedPercent = duration > 0 ? Math.min(100, Math.max(0, (bufferedEnd / duration) * 100)) : 0;
  const qualityBadgeLabel = qualityMode === 'auto' ? `Auto (${activeQuality})` : activeQuality;
  const debugSourceLabel = isPlayingLocalOffline
    ? 'Offline'
    : shouldRouteViaHttpsProxy
      ? 'Worker'
      : forceDirectHttps
        ? 'Direct (HTTPS Bypass)'
        : 'Direct';

  const isLandscapeSmallPhone = isMobileViewport && viewport.width > viewport.height && viewport.height < 520;
  const showBelowPlayerPanel = !isFullscreen && !forcedLandscape && !isLandscapeSmallPhone;
  const showPortraitBanner = isPortraitPhone && !forcedLandscape;
  const isMusicLiked = isMusicVideo ? isMusicVideoLiked(item.musicVideoId || item.id) : false;
  const currentMusicLikesCount = Math.max(0, currentMusicVideo?.likesCount || 0);
  const currentMusicViewsCount = Math.max(0, currentMusicVideo?.viewsCount || 0);

  // Root container:
  // - If CSS forcedLandscape is active on a portrait phone, rotate 90deg to fill 100dvh x 100vw edge-to-edge.
  // - In normal desktop / portrait view, allow scrolling below the video so Poster, Title, Next Episode & Related Movies stay visible inside the site.
  // - In fullscreen / mobile landscape cinema, fill 100vw x 100dvh with zero distraction.
  const rootClassName =
    forcedLandscape && isPortraitPhone
      ? 'fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 rotate-90 w-[100dvh] h-[100vw] z-[100] bg-black flex flex-col overflow-hidden select-none'
      : showBelowPlayerPanel
        ? 'fixed inset-0 w-screen h-[100dvh] z-[100] bg-[#070709] flex flex-col overflow-y-auto select-none'
        : 'fixed inset-0 w-screen h-[100dvh] z-[100] bg-black flex flex-col overflow-hidden select-none';

  // Video stage:
  // - In mobile landscape / fullscreen: 100% width x 100% height (fills entire 100vw x 100vh viewport).
  // - In desktop windowed view: large 16:9 cinema stage on top with Poster, Title, Next Episode & Related Movies below.
  // - In portrait phone view: 100% width 16:9 pinned cleanly at the TOP, with Poster, Title, Rotate & Related below.
  const stageClassName = showBelowPlayerPanel
    ? isPortraitPhone
      ? 'relative w-full aspect-video bg-black flex items-center justify-center overflow-hidden shrink-0'
      : 'relative w-full h-[64vh] min-h-[340px] max-h-[680px] bg-black flex items-center justify-center overflow-hidden shrink-0'
    : 'relative w-full h-full flex-1 bg-black flex items-center justify-center overflow-hidden';

  const renderSettingsPopover = () => (
    <div
      onClick={(e) => e.stopPropagation()}
      className="absolute bottom-16 right-3 sm:right-5 z-50 w-64 max-h-[75%] overflow-y-auto rounded-2xl bg-[#111118]/95 border border-white/15 shadow-2xl backdrop-blur-xl p-3 text-left"
    >
      <div className="flex items-center justify-between pb-2 mb-2 border-b border-white/10">
        <span className="text-xs font-extrabold text-white tracking-wide uppercase">
          MovieKart Settings
        </span>
        <span className="text-[10px] font-bold text-[#E50914]">{qualityBadgeLabel}</span>
      </div>

      <p className="text-[10px] uppercase tracking-wider text-gray-400 font-bold mb-1.5 px-1">
        Video Quality
      </p>
      <div className="space-y-1 mb-3">
        {QUALITY_OPTIONS.map((opt) => {
          const active = qualityMode === opt.value;
          return (
            <button
              key={opt.value}
              type="button"
              onClick={() => handleQualitySelect(opt.value)}
              className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs transition-colors cursor-pointer ${
                active
                  ? 'bg-[#E50914]/20 text-white border border-[#E50914]/50 font-bold'
                  : 'text-gray-300 hover:bg-white/10 border border-transparent'
              }`}
            >
              <div className="min-w-0">
                <div className="truncate">{opt.label}</div>
                <div className="text-[10px] text-gray-400 truncate">{opt.hint}</div>
              </div>
              {active && <Check className="w-3.5 h-3.5 text-[#E50914] shrink-0 ml-2" />}
            </button>
          );
        })}
      </div>

      <p className="text-[10px] uppercase tracking-wider text-gray-400 font-bold mb-1.5 px-1">
        Playback Speed
      </p>
      <div className="grid grid-cols-4 gap-1 mb-2">
        {PLAYBACK_SPEEDS.map((spd) => (
          <button
            key={spd}
            type="button"
            onClick={() => {
              setPlaybackRate(spd);
              revealControlsTemporarily();
            }}
            className={`py-1 rounded-lg text-[11px] font-bold cursor-pointer transition-colors ${
              playbackRate === spd
                ? 'bg-[#E50914] text-white'
                : 'bg-white/10 text-gray-300 hover:bg-white/20'
            }`}
          >
            {spd}x
          </button>
        ))}
      </div>

      {activeVJTrack && (
        <button
          type="button"
          onClick={() => {
            setShowVJCommentary((prev) => !prev);
            revealControlsTemporarily();
          }}
          className="w-full mt-1 flex items-center justify-between px-2.5 py-2 rounded-lg bg-white/5 hover:bg-white/10 text-xs text-gray-200 cursor-pointer"
        >
          <span className="flex items-center gap-1.5 font-semibold">
            <MessageSquareQuote className="w-3.5 h-3.5 text-[#E50914]" />
            VJ Commentary
          </span>
          <span className={`text-[10px] font-bold ${showVJCommentary ? 'text-emerald-400' : 'text-gray-500'}`}>
            {showVJCommentary ? 'ON' : 'OFF'}
          </span>
        </button>
      )}
    </div>
  );

  return (
    <div ref={playerRootRef} className={rootClassName}>
      {/* Main Video Stage */}
      <div className={stageClassName} onClick={!isYouTube ? handleVideoSurfaceTap : undefined}>
        {checkingOfflineBlob ? (
          <div className="flex flex-col items-center justify-center gap-3 text-white p-6">
            <Loader2 className="w-10 h-10 text-[#E50914] animate-spin" />
            <p className="text-sm font-bold">Loading...</p>
            <p className="text-xs text-gray-400">Opening movie from MovieKart storage</p>
          </div>
        ) : missingOfflineBlob ? (
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-w-sm mx-auto text-center p-5 space-y-3"
          >
            <div className="w-12 h-12 mx-auto rounded-2xl bg-[#E50914]/20 border border-[#E50914]/40 flex items-center justify-center text-[#E50914]">
              <WifiOff className="w-6 h-6" />
            </div>
            <h3 className="text-base font-bold text-white">Offline Video Not Found</h3>
            <p className="text-xs text-gray-400">
              Reconnect to the internet and download this movie to watch offline inside MovieKart.
            </p>
            <button
              type="button"
              onClick={handleExitPlayer}
              className="px-5 py-2 rounded-xl bg-[#E50914] hover:bg-red-700 text-white font-bold text-xs cursor-pointer"
            >
              Back to Downloads
            </button>
          </div>
        ) : isYouTube ? (
          <>
            <iframe
              src={youtubeSrc}
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen"
              allowFullScreen
              title={item.title}
              className="w-full h-full border-0 bg-black"
            />
            {/* Minimal Back Button for YouTube Trailers */}
            <div className="absolute top-3 left-3 z-30 flex items-center gap-2">
              <button
                type="button"
                onClick={handleExitPlayer}
                aria-label="Back"
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-black/75 hover:bg-[#E50914] text-white text-xs font-bold backdrop-blur-md border border-white/15 cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Back</span>
              </button>
              <span className="px-2.5 py-1 rounded-full bg-black/70 text-[11px] font-black text-white border border-white/10">
                Movie<span className="text-[#E50914]">Kart</span>
              </span>
            </div>
          </>
        ) : (
          <>
            {/* Native HTML5 <video> — preload="auto" Range streaming, direct HTTPS, 0.5s start (max 3s buffer) */}
            <video
              key={streamInstanceKey}
              ref={videoRef}
              src={effectiveVideoSrc}
              poster={item.backdropUrl || item.posterUrl}
              autoPlay
              playsInline
              preload="auto"
              controls={false}
              controlsList="nodownload"
              onLoadStart={() => {
                hasStreamStartedRef.current = false;
                setHasStartedPlaying(false);
                setIsBuffering(true);
                setPlaybackError('');
              }}
              onLoadedData={() => {
                hasStreamStartedRef.current = true;
                const vid = videoRef.current;
                if (vid) {
                  syncBufferedState(vid);
                }
              }}
              onProgress={() => {
                const vid = videoRef.current;
                if (vid) {
                  syncBufferedState(vid);
                  if (vid.readyState >= 2) {
                    hasStreamStartedRef.current = true;
                  }
                }
              }}
              onWaiting={() => {
                // Show "Buffering..." only when playback actually stops waiting for frames
                stallCountRef.current += 1;
                setIsBuffering(true);
                setControlsVisible(true);
              }}
              onStalled={() => {
                const vid = videoRef.current;
                // Do NOT flash "Buffering..." while video is actively playing; only if playback actually stopped
                if (vid && vid.readyState < 2 && (vid.paused || bufferedAhead < 0.25)) {
                  stallCountRef.current += 1;
                  setIsBuffering(true);
                  setControlsVisible(true);
                }
              }}
              onCanPlay={() => {
                hasStreamStartedRef.current = true;
                setIsBuffering(false);
                setShowSlowNetworkPrompt(false);
                setDebugStatus((prev) =>
                  prev === 'Connecting' || prev === 'CORS blocked' || prev === 'Timeout' ? '200/206' : prev
                );
                const vid = videoRef.current;
                if (vid) {
                  syncBufferedState(vid);
                  if (vid.paused) {
                    vid.play().catch(() => {});
                  }
                }
              }}
              onPlaying={() => {
                hasStreamStartedRef.current = true;
                setHasStartedPlaying(true);
                setIsPlaying(true);
                setIsBuffering(false);
                setShowSlowNetworkPrompt(false);
                setPlaybackError('');
                setDebugStatus((prev) =>
                  prev === 'Connecting' || prev === 'CORS blocked' || prev === 'Timeout' ? '200/206' : prev
                );
              }}
              onPause={() => {
                setIsPlaying(false);
                setControlsVisible(true);
              }}
              onTimeUpdate={handleTimeUpdate}
              onLoadedMetadata={() => {
                hasStreamStartedRef.current = true;
                handleLoadedMetadata();
              }}
              onEnded={() => {
                setIsPlaying(false);
                setHasEnded(true);
                setControlsVisible(true);
              }}
              onError={() => {
                const errStreamKey = streamInstanceKey;
                const mediaErrCode = videoRef.current?.error?.code;
                const targetUrl = forceDirectHttps ? videoUrl.replace(/^http:\/\//i, 'https://') : videoUrl;
                const wasViaWorker = shouldRouteViaHttpsProxy;

                probeStreamDiagnostics({
                  rawUrl: targetUrl,
                  viaWorker: wasViaWorker,
                }).then((diag) => {
                  if (activeStreamKeyRef.current !== errStreamKey) return;
                  if (diag.contentLength) {
                    probedContentLengthRef.current = diag.contentLength;
                  }

                  const codeDisplay = diag.httpStatus ?? 'Error';
                  const statusLabel = !diag.ok
                    ? diag.statusLabel
                    : mediaErrCode === 4
                      ? `Format/CORS (${codeDisplay})`
                      : `Error ${codeDisplay}`;
                  const realReason = !diag.ok
                    ? diag.reason
                    : mediaErrCode === 4
                      ? `Format unsupported or CORS blocked (HTTP ${codeDisplay})`
                      : mediaErrCode === 2
                        ? `Network connection dropped (HTTP ${codeDisplay})`
                        : `Playback failed (Code ${mediaErrCode || 'unknown'}, HTTP ${codeDisplay})`;

                  setDebugStatus(statusLabel);

                  // 1) Auto-retry DIRECT https:// link bypassing Worker if Worker failed
                  if (wasViaWorker && !forceDirectHttps) {
                    setForceDirectHttps(true);
                    setIsBuffering(true);
                    showToast(`${statusLabel} — retrying direct HTTPS (bypassing Worker)...`);
                    return;
                  }

                  // 2) Auto-switch to Backup Link inside same player if available
                  if (!usingBackupLink && hasBackupLink) {
                    switchToBackupLink(`Trying backup (${statusLabel})...`);
                    return;
                  }

                  // 3) Show REAL HTTP error inside player
                  setIsBuffering(false);
                  setIsPlaying(false);
                  setControlsVisible(true);
                  setPlaybackError(realReason);
                });
              }}
              className="w-full h-full object-contain bg-black"
            />

            {/* Auto quality fallback banner inside player */}
            {slowSwitchNotice && !playbackError && (
              <div className="absolute top-14 left-1/2 -translate-x-1/2 z-30 pointer-events-none px-3.5 py-1.5 rounded-full bg-amber-400 text-black text-xs font-extrabold shadow-xl whitespace-nowrap">
                {slowSwitchNotice}
              </div>
            )}

            {/* Double-tap -10s / +10s Visual Feedback */}
            {seekFeedback && (
              <div
                className={`absolute top-1/2 -translate-y-1/2 z-20 pointer-events-none px-4 py-2 rounded-full bg-black/70 border border-white/20 text-white text-sm font-extrabold flex items-center gap-1.5 backdrop-blur-md ${
                  seekFeedback === 'back' ? 'left-8' : 'right-8'
                }`}
              >
                {seekFeedback === 'back' ? (
                  <>
                    <RotateCcw className="w-4 h-4 text-[#E50914]" />
                    <span>-10s</span>
                  </>
                ) : (
                  <>
                    <span>+10s</span>
                    <RotateCw className="w-4 h-4 text-[#E50914]" />
                  </>
                )}
              </div>
            )}

            {/* Buffering Overlay — ONLY "Buffering..." (never download %/MB), keeps video timeline visible */}
            {isBuffering && !playbackError && !hasEnded && (
              <div className="absolute inset-0 z-20 flex flex-col items-center justify-center pointer-events-none px-4 text-center">
                <div className="flex flex-col items-center gap-2 px-5 py-3.5 rounded-2xl bg-black/65 border border-white/15 backdrop-blur-md">
                  <Loader2 className="w-7 h-7 text-[#E50914] animate-spin" />
                  <span className="text-sm font-extrabold text-white tracking-wide drop-shadow">
                    {usingBackupLink ? 'Trying backup...' : 'Buffering...'}
                  </span>
                  <span className="text-[11px] font-semibold text-gray-300">
                    {qualityBadgeLabel}
                  </span>
                  {showSlowNetworkPrompt && activeQuality !== '480p' && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleQualitySelect('480p');
                      }}
                      className="pointer-events-auto mt-1 px-3.5 py-2 rounded-full bg-[#E50914] hover:bg-red-700 text-white text-xs font-extrabold shadow-xl shadow-red-900/50 active:scale-95 transition-transform cursor-pointer"
                    >
                      Slow network - Switch to 480p
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* In-Player Real Error / Retry UI — ZERO external links */}
            {playbackError && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-black/90 backdrop-blur-md p-5 text-center"
              >
                <AlertCircle className="w-10 h-10 text-[#E50914] mb-2.5" />
                <h3 className="text-sm sm:text-base font-extrabold text-white mb-1">
                  Stream Error
                </h3>
                <p className="text-xs sm:text-sm font-semibold text-red-300 max-w-md mb-1.5">
                  {playbackError}
                </p>
                <p className="text-[11px] text-gray-400 max-w-xs mb-4">
                  Source: {debugSourceLabel} ({activeQuality}) · Tap Retry or switch quality inside MovieKart.
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2.5">
                  <button
                    type="button"
                    onClick={handleRetryPlayback}
                    className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#E50914] hover:bg-red-700 text-white text-xs font-extrabold shadow-lg shadow-red-950/50 cursor-pointer"
                  >
                    <RefreshCw className="w-4 h-4" />
                    <span>Retry</span>
                  </button>

                  {isHttpLink && !forceDirectHttps && (
                    <button
                      type="button"
                      onClick={handleRetryDirectBypass}
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-amber-200 text-xs font-bold cursor-pointer"
                    >
                      <span>Direct HTTPS</span>
                    </button>
                  )}

                  {hasBackupLink && !usingBackupLink && (
                    <button
                      type="button"
                      onClick={handleTryBackupAction}
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-bold cursor-pointer"
                    >
                      <span>Try Backup</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={handleExitPlayer}
                    className="px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-gray-200 text-xs font-semibold cursor-pointer"
                  >
                    Back
                  </button>
                </div>
              </div>
            )}

            {/* Ugandan VJ Live Commentary Overlay */}
            {activeVJTrack && showVJCommentary && currentVJQuote && !playbackError && (
              <div
                className={`absolute right-3 z-20 max-w-[260px] sm:max-w-sm pointer-events-none transition-all duration-300 ${
                  controlsVisible ? 'top-14' : 'top-3'
                }`}
              >
                <div className="bg-black/80 border border-[#E50914]/50 text-white rounded-xl px-3 py-2 shadow-xl backdrop-blur-md">
                  <div className="flex items-center gap-1.5 mb-0.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#E50914] animate-pulse" />
                    <span className="font-extrabold text-[10px] text-red-400">
                      {activeVJTrack.name} ({activeVJTrack.language})
                    </span>
                  </div>
                  <p className="text-xs font-semibold text-white leading-snug">
                    &ldquo;{currentVJQuote}&rdquo;
                  </p>
                </div>
              </div>
            )}

            {/* Auto-Hiding YouTube / Netflix Style Controls Overlay (hides after 3s) */}
            <div
              className={`absolute inset-0 z-30 flex flex-col justify-between transition-opacity duration-300 ${
                controlsVisible && !playbackError
                  ? 'opacity-100'
                  : 'opacity-0 pointer-events-none'
              }`}
            >
              {/* Top Gradient Bar: Back Button Top-Left + Movie Title + MovieKart Branding + Rotate/Settings */}
              <div
                onClick={(e) => e.stopPropagation()}
                className="w-full px-3 sm:px-5 pt-3 pb-6 bg-gradient-to-b from-black/85 via-black/45 to-transparent flex items-center justify-between gap-2"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <button
                    type="button"
                    onClick={handleExitPlayer}
                    aria-label="Back"
                    className="w-9 h-9 rounded-full bg-black/50 hover:bg-[#E50914] text-white flex items-center justify-center border border-white/15 backdrop-blur-sm transition-colors cursor-pointer shrink-0"
                  >
                    <ArrowLeft className="w-5 h-5" />
                  </button>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h2 className="text-xs sm:text-base font-extrabold text-white font-['Outfit'] truncate drop-shadow">
                        {item.title}
                      </h2>
                      <span className="shrink-0 px-1.5 py-0.5 rounded bg-[#E50914] text-white text-[9px] font-black tracking-wider uppercase">
                        MovieKart
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 text-[10px] sm:text-xs text-gray-300 truncate">
                      {isPlayingLocalOffline && (
                        <span className="inline-flex items-center gap-1 text-emerald-400 font-bold">
                          <CheckCircle2 className="w-3 h-3" />
                          Offline
                        </span>
                      )}
                      {item.subTitle && <span className="truncate">{item.subTitle}</span>}
                      {activeVJTrack && (
                        <span className="text-red-400 font-semibold truncate">
                          {activeVJTrack.name}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {item.isTrailer && parentMovie && (
                    <button
                      type="button"
                      onClick={() => {
                        setHasEnded(false);
                        playMovie(parentMovie);
                      }}
                      className="px-2.5 py-1.5 rounded-lg bg-[#E50914] hover:bg-red-700 text-white font-bold text-[11px] flex items-center gap-1 cursor-pointer"
                    >
                      <Play className="w-3 h-3 fill-white" />
                      <span>Full Movie</span>
                    </button>
                  )}

                  {isMobileViewport && (
                    <button
                      type="button"
                      onClick={handleRotateToggle}
                      aria-label={forcedLandscape ? 'Exit Landscape' : 'Rotate to Landscape'}
                      title={forcedLandscape ? 'Exit Landscape' : 'Rotate to Landscape'}
                      className="h-9 px-2.5 rounded-full bg-black/55 hover:bg-white/20 text-white border border-white/15 flex items-center gap-1 text-[11px] font-bold backdrop-blur-sm cursor-pointer"
                    >
                      <Smartphone className="w-3.5 h-3.5 text-[#E50914]" />
                      <span className="hidden xs:inline">
                        {forcedLandscape ? 'Portrait' : 'Rotate'}
                      </span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setShowSettingsMenu((prev) => !prev);
                      revealControlsTemporarily();
                    }}
                    aria-label="Settings and Quality"
                    title="Settings (Quality)"
                    className="w-9 h-9 rounded-full bg-black/55 hover:bg-white/20 text-white border border-white/15 flex items-center justify-center backdrop-blur-sm cursor-pointer"
                  >
                    <Settings className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Center Big Play / Pause + -10s / +10s Controls */}
              {!isBuffering && (
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="flex items-center justify-center gap-6 sm:gap-10 pointer-events-auto"
                >
                  <button
                    type="button"
                    onClick={() => skipBySeconds(-10)}
                    aria-label="Rewind 10 seconds"
                    className="w-12 h-12 sm:w-14 sm:h-14 rounded-full bg-black/55 hover:bg-black/75 border border-white/20 text-white flex flex-col items-center justify-center backdrop-blur-md active:scale-90 transition-transform cursor-pointer"
                  >
                    <RotateCcw className="w-4 h-4 sm:w-5 sm:h-5" />
                    <span className="text-[9px] font-extrabold leading-none mt-0.5">-10s</span>
                  </button>

                  <button
                    type="button"
                    onClick={togglePlayPause}
                    aria-label={isPlaying ? 'Pause' : 'Play'}
                    className="w-16 h-16 sm:w-20 sm:h-20 rounded-full bg-[#E50914]/90 hover:bg-[#E50914] border-2 border-white/30 text-white flex items-center justify-center shadow-2xl shadow-black/70 active:scale-90 transition-transform cursor-pointer"
                  >
                    {isPlaying ? (
                      <Pause className="w-7 h-7 sm:w-9 sm:h-9 fill-white" />
                    ) : (
                      <Play className="w-7 h-7 sm:w-9 sm:h-9 fill-white ml-1" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => skipBySeconds(10)}
                    aria-label="Forward 10 seconds"
                    className="w-12 h-12 sm:w-14 sm:h-14 rounded-full bg-black/55 hover:bg-black/75 border border-white/20 text-white flex flex-col items-center justify-center backdrop-blur-md active:scale-90 transition-transform cursor-pointer"
                  >
                    <RotateCw className="w-4 h-4 sm:w-5 sm:h-5" />
                    <span className="text-[9px] font-extrabold leading-none mt-0.5">+10s</span>
                  </button>
                </div>
              )}

              {/* Bottom Gradient Bar: Full-Width Seek Bar + Time + Volume + Quality + Fullscreen */}
              <div
                onClick={(e) => e.stopPropagation()}
                className="w-full px-3 sm:px-5 pt-6 pb-3 bg-gradient-to-t from-black/90 via-black/55 to-transparent space-y-2"
              >
                {/* Full-Width Seek Bar */}
                <div className="w-full flex flex-col gap-1">
                  <div className="relative w-full h-5 flex items-center">
                    <progress
                      value={bufferedPercent}
                      max={100}
                      aria-hidden="true"
                      className="absolute inset-x-0 w-full h-1.5 rounded-full overflow-hidden pointer-events-none appearance-none [&::-webkit-progress-bar]:bg-white/25 [&::-webkit-progress-value]:bg-white/45 [&::-moz-progress-bar]:bg-white/45"
                    />
                    <progress
                      value={playedPercent}
                      max={100}
                      aria-hidden="true"
                      className="absolute inset-x-0 w-full h-1.5 rounded-full overflow-hidden pointer-events-none appearance-none [&::-webkit-progress-bar]:bg-transparent [&::-webkit-progress-value]:bg-[#E50914] [&::-moz-progress-bar]:bg-[#E50914]"
                    />
                    <input
                      type="range"
                      aria-label="Seek video timeline"
                      min={0}
                      max={duration > 0 ? duration : 100}
                      step={0.25}
                      value={duration > 0 ? currentTime : 0}
                      onChange={(e) => handleSeekChange(Number(e.target.value))}
                      className="relative z-10 w-full h-5 appearance-none bg-transparent cursor-pointer accent-[#E50914]"
                    />
                  </div>

                  <div className="flex items-center justify-between text-[11px] font-semibold text-gray-200 tabular-nums">
                    <span>{formatTime(currentTime)}</span>
                    <span>{formatTime(duration)}</span>
                  </div>
                </div>

                {/* Bottom Action Row */}
                <div className="flex items-center justify-between gap-2">
                  {/* Left: Play/Pause mini + Volume + -10/+10 compact */}
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={togglePlayPause}
                      aria-label={isPlaying ? 'Pause' : 'Play'}
                      className="p-1.5 rounded-lg text-white hover:bg-white/15 cursor-pointer"
                    >
                      {isPlaying ? (
                        <Pause className="w-4 h-4 fill-white" />
                      ) : (
                        <Play className="w-4 h-4 fill-white" />
                      )}
                    </button>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          if (isMobileViewport) {
                            handleToggleMute();
                          } else {
                            setShowVolumeSlider((prev) => !prev);
                          }
                        }}
                        aria-label={isMuted ? 'Unmute' : 'Mute'}
                        className="p-1.5 rounded-lg text-white hover:bg-white/15 cursor-pointer"
                      >
                        {isMuted || volume === 0 ? (
                          <VolumeX className="w-4 h-4 text-red-400" />
                        ) : (
                          <Volume2 className="w-4 h-4" />
                        )}
                      </button>

                      {(showVolumeSlider || !isMobileViewport) && (
                        <input
                          type="range"
                          aria-label="Volume"
                          min={0}
                          max={1}
                          step={0.05}
                          value={isMuted ? 0 : volume}
                          onChange={(e) => {
                            const val = Number(e.target.value);
                            setVolume(val);
                            setIsMuted(val === 0);
                            revealControlsTemporarily();
                          }}
                          className="w-16 sm:w-20 h-1 accent-[#E50914] cursor-pointer"
                        />
                      )}
                    </div>
                  </div>

                  {/* Right: Direct Auto / 480p / 720p / 1080p Quality Selector + Settings + Download + Fullscreen */}
                  <div className="flex items-center gap-1.5 sm:gap-2">
                    <div
                      role="group"
                      aria-label="Video Quality"
                      className="flex items-center bg-white/10 rounded-lg p-0.5 border border-white/15"
                    >
                      {(['auto', '480p', '720p', '1080p'] as QualityMode[]).map((q) => {
                        const active = qualityMode === q;
                        const label = q === 'auto' ? (active ? `Auto·${activeQuality}` : 'Auto') : q;
                        const hasDedicatedLink =
                          q === 'auto'
                            ? Boolean(url480p || url720p || url1080p)
                            : hasSeparateQualityUrl(q);
                        return (
                          <button
                            key={q}
                            type="button"
                            onClick={() => handleQualitySelect(q)}
                            title={
                              hasDedicatedLink
                                ? `Stream ${q.toUpperCase()} dedicated link`
                                : `Stream default link (${q})`
                            }
                            className={`px-1.5 sm:px-2 py-0.5 rounded-md text-[10px] sm:text-[11px] font-extrabold transition-colors cursor-pointer inline-flex items-center gap-1 ${
                              active
                                ? 'bg-[#E50914] text-white shadow'
                                : 'text-gray-200 hover:bg-white/10'
                            }`}
                          >
                            <span>{label}</span>
                            {hasDedicatedLink && q !== 'auto' && (
                              <span
                                className={`w-1 h-1 rounded-full ${
                                  active ? 'bg-white' : 'bg-emerald-400'
                                }`}
                              />
                            )}
                          </button>
                        );
                      })}
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setShowSettingsMenu((prev) => !prev);
                        revealControlsTemporarily();
                      }}
                      aria-label="Player Settings"
                      className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white cursor-pointer"
                    >
                      <Settings className="w-4 h-4" />
                    </button>

                    {!isDownloaded && !item.isTrailer && (
                      <button
                        type="button"
                        onClick={() =>
                          startDownload({
                            id: item.id,
                            title: item.title,
                            genre: 'Stream',
                            posterUrl: item.posterUrl,
                            videoUrl: item.videoUrl,
                            fileSizeMb: item.fileSizeMb
                          })
                        }
                        aria-label="Download movie"
                        title="Download for offline viewing"
                        className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white cursor-pointer"
                      >
                        <Download className="w-4 h-4" />
                      </button>
                    )}

                    {isMusicVideo && nextUpMusicVideos.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setHasEnded(false);
                          playMusicVideo(nextUpMusicVideos[0]);
                        }}
                        aria-label="Play Next Song"
                        title={`Next: ${nextUpMusicVideos[0].title}`}
                        className="p-1.5 rounded-lg bg-white/15 hover:bg-[#E50914] text-white transition-colors cursor-pointer"
                      >
                        <SkipForward className="w-4 h-4" />
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={handleFullscreenToggle}
                      aria-label={isFullscreen || forcedLandscape ? 'Exit Fullscreen' : 'Fullscreen'}
                      title={isFullscreen || forcedLandscape ? 'Exit Fullscreen' : 'Fullscreen Landscape'}
                      className="p-1.5 rounded-lg bg-white/15 hover:bg-[#E50914] text-white transition-colors cursor-pointer"
                    >
                      {isFullscreen || forcedLandscape ? (
                        <Minimize className="w-4 h-4" />
                      ) : (
                        <Maximize className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* Music Video Auto-Play Next Countdown Overlay (YouTube style) */}
            {hasEnded && isMusicVideo && nextUpMusicVideos.length > 0 && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="absolute inset-0 z-40 flex flex-col items-center justify-center bg-black/90 backdrop-blur-md p-5 text-center"
              >
                <span className="text-[11px] uppercase font-extrabold tracking-widest text-[#E50914] mb-1">
                  {autoPlayCountdown !== null ? `Up Next in ${autoPlayCountdown}s` : 'Up Next'}
                </span>
                <div className="flex items-center gap-3 bg-[#14141d] border border-white/15 rounded-2xl p-3 max-w-sm w-full text-left my-2">
                  <img
                    src={nextUpMusicVideos[0].thumbnailUrl}
                    alt={nextUpMusicVideos[0].title}
                    referrerPolicy="no-referrer"
                    className="w-20 h-14 rounded-xl object-cover bg-black shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-extrabold text-white truncate">
                      {nextUpMusicVideos[0].title}
                    </p>
                    <p className="text-xs text-red-400 font-semibold truncate">
                      {nextUpMusicVideos[0].artist}
                    </p>
                    <p className="text-[10px] text-gray-400 mt-0.5">
                      {nextUpMusicVideos[0].category} · {nextUpMusicVideos[0].duration}
                    </p>
                  </div>
                </div>
                <div className="flex items-center justify-center gap-2.5 mt-3">
                  <button
                    type="button"
                    onClick={() => {
                      setAutoPlayCountdown(null);
                      setHasEnded(false);
                      playMusicVideo(nextUpMusicVideos[0]);
                    }}
                    className="flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#E50914] hover:bg-red-700 text-white font-bold text-xs cursor-pointer"
                  >
                    <Play className="w-4 h-4 fill-white" />
                    <span>Play Now</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setAutoPlayCountdown(null)}
                    className="px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-gray-200 font-semibold text-xs cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {/* Teaser Trailer End Screen */}
            {hasEnded && item.isTrailer && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="absolute inset-0 z-40 flex flex-col items-center justify-center bg-black/90 backdrop-blur-md p-6 text-center"
              >
                <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-[#E50914] to-red-900 border border-red-500/50 text-white flex items-center justify-center mb-3">
                  <Film className="w-7 h-7" />
                </div>
                <h3 className="text-xl sm:text-2xl font-black font-['Outfit'] text-white mb-2">
                  Ready for the Full Movie?
                </h3>
                <div className="flex flex-wrap items-center justify-center gap-2.5 mt-2">
                  {parentMovie && (
                    <button
                      type="button"
                      onClick={() => {
                        setHasEnded(false);
                        playMovie(parentMovie);
                      }}
                      className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#E50914] hover:bg-red-700 text-white font-bold text-xs sm:text-sm cursor-pointer"
                    >
                      <Play className="w-4 h-4 fill-white" />
                      <span>Watch Full Movie</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setHasEnded(false);
                      if (videoRef.current) {
                        videoRef.current.currentTime = 0;
                        videoRef.current.play().catch(() => {});
                      }
                    }}
                    className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white font-semibold text-xs sm:text-sm cursor-pointer"
                  >
                    <RotateCcw className="w-4 h-4" />
                    <span>Replay</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleExitPlayer}
                    className="px-4 py-2.5 rounded-xl bg-white/5 hover:bg-white/15 text-gray-300 text-xs sm:text-sm cursor-pointer"
                  >
                    Close
                  </button>
                </div>
              </div>
            )}

            {/* In-Player End Screen for Movies & TV Episodes (Next Episode / Related Movies) */}
            {hasEnded && !isMusicVideo && !item.isTrailer && (nextEpisodeInfo || relatedMovies.length > 0) && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="absolute inset-0 z-40 flex flex-col items-center justify-center bg-black/90 backdrop-blur-md p-4 sm:p-6 text-center overflow-y-auto"
              >
                {nextEpisodeInfo ? (
                  <div className="max-w-md w-full space-y-3">
                    <span className="text-[11px] uppercase font-extrabold tracking-widest text-[#E50914]">
                      Up Next Episode
                    </span>
                    <div className="flex items-center gap-3 bg-[#14141d] border border-white/15 rounded-2xl p-3 text-left">
                      <img
                        src={nextEpisodeInfo.episode.thumbnailUrl || nextEpisodeInfo.show.posterUrl}
                        alt={nextEpisodeInfo.episode.title}
                        referrerPolicy="no-referrer"
                        className="w-24 h-16 rounded-xl object-cover bg-black shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-[11px] font-bold text-red-400">
                          S{nextEpisodeInfo.seasonNumber} · Ep {nextEpisodeInfo.episode.episodeNumber}
                        </p>
                        <p className="text-sm font-extrabold text-white truncate">
                          {nextEpisodeInfo.episode.title}
                        </p>
                        <p className="text-[11px] text-gray-400 mt-0.5">
                          {nextEpisodeInfo.episode.duration}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center justify-center gap-2.5">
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
                        className="flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#E50914] hover:bg-red-700 text-white font-bold text-xs cursor-pointer"
                      >
                        <Play className="w-4 h-4 fill-white" />
                        <span>Play Next Episode</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setHasEnded(false);
                          if (videoRef.current) {
                            videoRef.current.currentTime = 0;
                            videoRef.current.play().catch(() => {});
                          }
                        }}
                        className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white font-semibold text-xs cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Replay</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="max-w-lg w-full space-y-3">
                    <span className="text-[11px] uppercase font-extrabold tracking-widest text-[#E50914]">
                      Up Next on MovieKart
                    </span>
                    <div className="grid grid-cols-3 gap-2.5 text-left">
                      {relatedMovies.slice(0, 3).map((rel) => (
                        <button
                          key={rel.id}
                          type="button"
                          onClick={() => {
                            setHasEnded(false);
                            playMovie(rel);
                          }}
                          className="group rounded-xl overflow-hidden bg-[#14141d] border border-white/10 hover:border-[#E50914]/60 text-left transition-all cursor-pointer"
                        >
                          <div className="aspect-[2/3] bg-black overflow-hidden">
                            <img
                              src={rel.posterUrl}
                              alt={rel.title}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                            />
                          </div>
                          <div className="p-2">
                            <p className="text-[11px] font-bold text-white truncate">{rel.title}</p>
                            <p className="text-[10px] text-gray-400 truncate">{rel.genre}</p>
                          </div>
                        </button>
                      ))}
                    </div>
                    <div className="flex items-center justify-center gap-2.5 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setHasEnded(false);
                          if (videoRef.current) {
                            videoRef.current.currentTime = 0;
                            videoRef.current.play().catch(() => {});
                          }
                        }}
                        className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white font-semibold text-xs cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Replay</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleExitPlayer}
                        className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/15 text-gray-300 text-xs font-semibold cursor-pointer"
                      >
                        Back
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>

      {/* ADMIN-ONLY DEBUG LINE UNDER PLAYER */}
      {isAdminAuthenticated && !isYouTube && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="w-full bg-[#0b0b10] border-t border-white/10 px-3 sm:px-5 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-gray-300 shrink-0"
        >
          <span className="truncate">
            Source: <strong className="text-white">{debugSourceLabel}</strong> | Status:{' '}
            <strong
              className={
                debugStatus.startsWith('200') || debugStatus.startsWith('206')
                  ? 'text-emerald-400'
                  : debugStatus === 'Connecting'
                    ? 'text-amber-300'
                    : 'text-red-400'
              }
            >
              {debugStatus}
            </strong>{' '}
            | Speed: <strong className="text-sky-300">{debugSpeedKbps} KB/s</strong>
          </span>
          <span className="text-[10px] text-gray-500 uppercase tracking-wider">
            Admin · {activeQuality} · Buf {bufferedAhead.toFixed(1)}s/{MAX_BUFFER_SECONDS}s
          </span>
        </div>
      )}

      {/* BELOW-VIDEO PANEL: Shows Poster, Title, Next Episode & Related Movies (Desktop + Portrait Phone) & Music Next Up */}
      {showBelowPlayerPanel && (
        <div
          className={`w-full bg-[#070709] border-t border-white/10 px-4 py-4 space-y-5 ${
            isPortraitPhone ? 'flex-1 overflow-y-auto' : 'max-w-6xl mx-auto pb-10'
          }`}
        >
          {/* 1-Tap Rotate Phone for Best View Banner (Portrait Phone only) */}
          {showPortraitBanner && (
            <div className="rounded-2xl bg-[#14141d] border border-[#E50914]/40 p-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-[#E50914]/15 border border-[#E50914]/40 flex items-center justify-center text-[#E50914] shrink-0">
                  <Smartphone className="w-5 h-5 rotate-90" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-extrabold text-white truncate">
                    Rotate phone for best view
                  </p>
                  <p className="text-[11px] text-gray-400 truncate">
                    Tap Rotate for fullscreen landscape cinema
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleRotateToggle}
                className="shrink-0 px-3.5 py-2 rounded-xl bg-[#E50914] hover:bg-red-700 text-white text-xs font-extrabold flex items-center gap-1.5 shadow-lg shadow-red-950/50 active:scale-95 transition-transform cursor-pointer"
              >
                <RotateCw className="w-3.5 h-3.5" />
                <span>Rotate</span>
              </button>
            </div>
          )}

          {/* MUSIC VIDEO DETAILS, LIKE, SHARE & NEXT UP (5 RELATED SONGS) */}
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
                      <span>
                        {currentMusicViewsCount.toLocaleString()}{' '}
                        {currentMusicViewsCount === 1 ? 'view' : 'views'}
                      </span>
                    </span>
                    <span>·</span>
                    <span>{currentMusicVideo?.category || item.musicCategory || 'Music'}</span>
                    {(currentMusicVideo?.duration || item.duration) && (
                      <>
                        <span>·</span>
                        <span className="inline-flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          {currentMusicVideo?.duration || item.duration}
                        </span>
                      </>
                    )}
                  </div>
                </div>

                {/* Like, Share & Back Buttons */}
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => void toggleLikeMusicVideo(item.musicVideoId || item.id)}
                    className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-extrabold border transition-all active:scale-95 cursor-pointer ${
                      isMusicLiked
                        ? 'bg-[#E50914] text-white border-[#E50914] shadow-md shadow-red-600/30'
                        : 'bg-[#14141d] hover:bg-white/10 text-white border-white/15'
                    }`}
                  >
                    <Heart className={`w-4 h-4 ${isMusicLiked ? 'fill-white text-white' : 'text-[#E50914]'}`} />
                    <span>{isMusicLiked ? 'Liked' : 'Like'}</span>
                    <span className="tabular-nums opacity-90">({currentMusicLikesCount.toLocaleString()})</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleShareMusicVideo()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#14141d] hover:bg-white/10 text-white border border-white/15 text-xs font-bold transition-all active:scale-95 cursor-pointer"
                  >
                    <Share2 className="w-4 h-4 text-red-400" />
                    <span>Share</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleExitPlayer}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/15 text-gray-300 text-xs font-semibold cursor-pointer"
                  >
                    <ArrowLeft className="w-4 h-4" />
                    <span>Back</span>
                  </button>
                </div>
              </div>

              {/* Next Up List (5 Related Songs — Auto-Plays Next) */}
              <div className="pt-3 border-t border-white/10 space-y-2.5">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-extrabold text-white font-['Outfit'] flex items-center gap-2">
                    <Music className="w-4 h-4 text-[#E50914]" />
                    <span>Next Up</span>
                  </h2>
                  <span className="text-[11px] font-semibold text-gray-400">
                    Auto-play ON
                  </span>
                </div>

                {nextUpMusicVideos.length === 0 ? (
                  <p className="text-xs text-gray-400 py-3">
                    Add more music videos in Admin to queue related songs automatically.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {nextUpMusicVideos.map((song, idx) => (
                      <button
                        key={song.id}
                        type="button"
                        onClick={() => {
                          setAutoPlayCountdown(null);
                          setHasEnded(false);
                          playMusicVideo(song);
                        }}
                        className="w-full flex items-center gap-3 p-2 rounded-xl bg-[#121219] hover:bg-[#1a1a25] border border-white/5 hover:border-white/20 transition-all text-left cursor-pointer group"
                      >
                        <div className="relative w-24 sm:w-28 aspect-video rounded-lg overflow-hidden bg-[#181822] shrink-0">
                          {song.thumbnailUrl ? (
                            <img
                              src={song.thumbnailUrl}
                              alt={song.title}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center bg-[#1c1015]">
                              <Music className="w-5 h-5 text-[#E50914]" />
                            </div>
                          )}
                          <span className="absolute bottom-1 right-1 bg-black/85 text-white text-[9px] font-bold px-1.5 py-0.5 rounded tabular-nums">
                            {song.duration || '3:30'}
                          </span>
                          {idx === 0 && (
                            <span className="absolute top-1 left-1 bg-[#E50914] text-white text-[8px] font-black uppercase px-1.5 py-0.5 rounded">
                              Up Next
                            </span>
                          )}
                        </div>

                        <div className="min-w-0 flex-1">
                          <p className="text-xs sm:text-sm font-bold text-white group-hover:text-red-400 transition-colors line-clamp-1 font-['Outfit']">
                            {song.title}
                          </p>
                          <p className="text-[11px] font-semibold text-red-400 truncate mt-0.5">
                            {song.artist}
                          </p>
                          <div className="flex items-center gap-2 text-[10px] text-gray-400 mt-1 tabular-nums">
                            <span>{song.category}</span>
                            <span>·</span>
                            <span>
                              {Math.max(0, song.viewsCount || 0).toLocaleString()}{' '}
                              {(song.viewsCount || 0) === 1 ? 'view' : 'views'}
                            </span>
                          </div>
                        </div>

                        <div className="w-8 h-8 rounded-full bg-white/5 group-hover:bg-[#E50914] text-white flex items-center justify-center shrink-0 transition-colors">
                          <Play className="w-3.5 h-3.5 fill-white translate-x-0.5" />
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <>
              {/* Movie / Episode Poster, Title & Meta — always visible below player */}
              <div className="flex items-start gap-3.5 sm:gap-5">
                {item.posterUrl && (
                  <img
                    src={item.posterUrl}
                    alt={item.title}
                    referrerPolicy="no-referrer"
                    className="w-20 sm:w-28 aspect-[2/3] rounded-xl object-cover bg-[#14141d] border border-white/10 shadow-lg shrink-0"
                  />
                )}
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <h1 className="text-lg sm:text-2xl font-black text-white font-['Outfit'] leading-tight">
                      {item.title}
                    </h1>
                    <span
                      className={`shrink-0 px-2 py-0.5 rounded text-[10px] font-black uppercase tracking-wider ${
                        item.isPremiere
                          ? 'bg-[#25D366] text-black'
                          : 'bg-[#E50914] text-white'
                      }`}
                    >
                      {item.isPremiere ? 'FREE Premiere' : 'MovieKart'}
                    </span>
                  </div>
                  {item.subTitle && (
                    <p className="text-xs sm:text-sm font-semibold text-red-400">{item.subTitle}</p>
                  )}
                  <div className="flex flex-wrap items-center gap-2 text-xs text-gray-400">
                    {item.year && <span>{item.year}</span>}
                    <span>·</span>
                    <span className="text-white font-semibold">{qualityBadgeLabel}</span>
                    {activeVJTrack && (
                      <>
                        <span>·</span>
                        <span className="text-red-400 font-semibold">{activeVJTrack.name}</span>
                      </>
                    )}
                    {isPlayingLocalOffline && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-600/20 text-emerald-300 text-[11px] font-bold">
                        <CheckCircle2 className="w-3 h-3" />
                        Offline Playback
                      </span>
                    )}
                  </div>
                  {(item.description || parentMovie?.synopsis || currentShow?.synopsis) && (
                    <p className="text-xs sm:text-sm text-gray-400 leading-relaxed line-clamp-3 pt-1">
                      {item.description || parentMovie?.synopsis || currentShow?.synopsis}
                    </p>
                  )}
                </div>
              </div>

              {/* Quick Controls Bar (Portrait Phone) + Direct Auto / 480p / 720p / 1080p Selector + Backup */}
              {!isYouTube && (
                <>
                  {isPortraitPhone && (
                    <div className="grid grid-cols-5 gap-2">
                      <button
                        type="button"
                        onClick={() => skipBySeconds(-10)}
                        className="py-2.5 rounded-xl bg-[#14141d] border border-white/10 text-white flex flex-col items-center justify-center gap-1 text-[10px] font-bold active:scale-95 cursor-pointer"
                      >
                        <RotateCcw className="w-4 h-4" />
                        <span>-10s</span>
                      </button>
                      <button
                        type="button"
                        onClick={togglePlayPause}
                        className="py-2.5 rounded-xl bg-[#E50914] text-white flex flex-col items-center justify-center gap-1 text-[10px] font-bold active:scale-95 cursor-pointer"
                      >
                        {isPlaying ? (
                          <>
                            <Pause className="w-4 h-4 fill-white" />
                            <span>Pause</span>
                          </>
                        ) : (
                          <>
                            <Play className="w-4 h-4 fill-white" />
                            <span>Play</span>
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => skipBySeconds(10)}
                        className="py-2.5 rounded-xl bg-[#14141d] border border-white/10 text-white flex flex-col items-center justify-center gap-1 text-[10px] font-bold active:scale-95 cursor-pointer"
                      >
                        <RotateCw className="w-4 h-4" />
                        <span>+10s</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setControlsVisible(true);
                          setShowSettingsMenu((prev) => !prev);
                        }}
                        className="py-2.5 rounded-xl bg-[#14141d] border border-white/10 text-white flex flex-col items-center justify-center gap-1 text-[10px] font-bold active:scale-95 cursor-pointer"
                      >
                        <Settings className="w-4 h-4" />
                        <span>{activeQuality}</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleFullscreenToggle}
                        className="py-2.5 rounded-xl bg-[#14141d] border border-white/10 text-white flex flex-col items-center justify-center gap-1 text-[10px] font-bold active:scale-95 cursor-pointer"
                      >
                        <Maximize className="w-4 h-4" />
                        <span>Full</span>
                      </button>
                    </div>
                  )}

                  {/* Direct Auto / 480p / 720p / 1080p Selector + Try Backup (In-Player Only) */}
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[#111119] border border-white/10 p-2.5">
                    <div className="flex items-center gap-1 flex-wrap">
                      <span className="text-[10px] font-bold text-gray-400 uppercase mr-1">
                        Quality:
                      </span>
                      {(['auto', '480p', '720p', '1080p'] as QualityMode[]).map((q) => {
                        const active = qualityMode === q;
                        const label = q === 'auto' ? (active ? `Auto (${activeQuality})` : 'Auto') : q;
                        return (
                          <button
                            key={q}
                            type="button"
                            onClick={() => handleQualitySelect(q)}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold transition-colors cursor-pointer ${
                              active
                                ? 'bg-[#E50914] text-white'
                                : 'bg-white/10 text-gray-300 hover:bg-white/15'
                            }`}
                          >
                            {label}
                          </button>
                        );
                      })}
                    </div>

                    <div className="flex items-center gap-1.5">
                      {hasBackupLink && (
                        <button
                          type="button"
                          onClick={handleTryBackupAction}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                            usingBackupLink
                              ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                              : 'bg-white/10 text-white hover:bg-white/20'
                          }`}
                        >
                          {usingBackupLink ? 'Backup Active' : 'Try Backup'}
                        </button>
                      )}
                    </div>
                  </div>
                </>
              )}

              {/* Audio Track, Download & Back Actions */}
              <div className="flex flex-wrap items-center gap-2">
                {item.vjTracks && item.vjTracks.length > 1 && (
                  <select
                    value={activeVJTrack?.id || ''}
                    onChange={(e) => {
                      const tr = item.vjTracks?.find((t) => t.id === e.target.value) || null;
                      setActiveVJTrack(tr);
                      showToast(`Switched audio to ${tr?.name || 'Default'}`);
                    }}
                    className="bg-[#14141d] text-xs font-semibold text-red-400 border border-white/15 rounded-xl px-3 py-2 focus:outline-none"
                  >
                    {item.vjTracks.map((tr) => (
                      <option key={tr.id} value={tr.id}>
                        {tr.name} ({tr.language})
                      </option>
                    ))}
                  </select>
                )}

                {!isDownloaded && !isYouTube && !item.isTrailer && !item.isPremiere && (
                  <button
                    type="button"
                    onClick={() =>
                      startDownload({
                        id: item.id,
                        title: item.title,
                        genre: 'Stream',
                        posterUrl: item.posterUrl,
                        videoUrl: item.videoUrl,
                        fileSizeMb: item.fileSizeMb
                      })
                    }
                    className="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-4 h-4" />
                    <span>Download Offline</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleExitPlayer}
                  className="px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/15 text-gray-300 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>{item.isPremiere ? 'Back to Premieres' : 'Back to Movies'}</span>
                </button>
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
                      Season {nextEpisodeInfo.seasonNumber} · Episode {nextEpisodeInfo.episode.episodeNumber}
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
                    className="w-full flex items-center gap-3 p-2.5 rounded-2xl bg-[#121219] hover:bg-[#1a1a25] border border-white/10 hover:border-[#E50914]/50 transition-all text-left cursor-pointer group"
                  >
                    <div className="relative w-28 sm:w-36 aspect-video rounded-xl overflow-hidden bg-black shrink-0">
                      <img
                        src={nextEpisodeInfo.episode.thumbnailUrl || nextEpisodeInfo.show.posterUrl}
                        alt={nextEpisodeInfo.episode.title}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                      />
                      <span className="absolute bottom-1 right-1 bg-black/85 text-white text-[9px] font-bold px-1.5 py-0.5 rounded tabular-nums">
                        {nextEpisodeInfo.episode.duration}
                      </span>
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs sm:text-sm font-bold text-white group-hover:text-red-400 transition-colors line-clamp-1 font-['Outfit']">
                        {nextEpisodeInfo.episode.title}
                      </p>
                      <p className="text-[11px] text-gray-400 line-clamp-2 mt-0.5">
                        {nextEpisodeInfo.episode.synopsis || nextEpisodeInfo.show.title}
                      </p>
                    </div>
                    <div className="w-9 h-9 rounded-full bg-[#E50914] text-white flex items-center justify-center shrink-0 shadow-lg">
                      <Play className="w-4 h-4 fill-white translate-x-0.5" />
                    </div>
                  </button>
                </div>
              )}

              {/* Related Movies Grid — stay inside MovieKart */}
              {relatedMovies.length > 0 && (
                <div className="pt-3 border-t border-white/10 space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm sm:text-base font-extrabold text-white font-['Outfit'] flex items-center gap-2">
                      <Film className="w-4 h-4 text-[#E50914]" />
                      <span>Related Movies</span>
                    </h2>
                    <span className="text-[11px] text-gray-400">Tap to play here</span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-3">
                    {relatedMovies.map((rel) => (
                      <button
                        key={rel.id}
                        type="button"
                        onClick={() => {
                          setHasEnded(false);
                          playMovie(rel);
                        }}
                        className="group rounded-xl overflow-hidden bg-[#121219] border border-white/10 hover:border-[#E50914]/60 text-left transition-all cursor-pointer"
                      >
                        <div className="relative aspect-[2/3] bg-black overflow-hidden">
                          <img
                            src={rel.posterUrl}
                            alt={rel.title}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                          />
                          <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent opacity-80" />
                          <span className="absolute bottom-1.5 right-1.5 w-7 h-7 rounded-full bg-[#E50914] text-white flex items-center justify-center opacity-90 group-hover:scale-110 transition-transform shadow">
                            <Play className="w-3.5 h-3.5 fill-white translate-x-0.5" />
                          </span>
                        </div>
                        <div className="p-2">
                          <p className="text-xs font-bold text-white group-hover:text-red-400 truncate font-['Outfit']">
                            {rel.title}
                          </p>
                          <p className="text-[10px] text-gray-400 truncate mt-0.5">
                            {rel.genre} · {rel.year}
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
      )}

      {/* Settings (Quality & Speed) Popover mounted at player root so it never clips in portrait or landscape */}
      {showSettingsMenu && renderSettingsPopover()}
    </div>
  );
};
