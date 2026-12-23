import React, { useEffect, useRef, useState } from 'react';
import Plyr from 'plyr';
import 'plyr/dist/plyr.css';
import { Loader2, AlertCircle, RefreshCw, ExternalLink } from 'lucide-react';

interface CustomVideoPlayerProps {
  src: string;
  poster?: string;
  title?: string;
  startTime?: number;
  autoPlay?: boolean;
  isOffline?: boolean;
  reloadNonce?: number;
  hasBackupLink?: boolean;
  usingBackupLink?: boolean;
  onToggleBackup?: () => void;
  originalUrl?: string;
  onTimeUpdate?: (currentTime: number, duration: number) => void;
  onPlayStateChange?: (isPlaying: boolean) => void;
  onControlsVisibilityChange?: (visible: boolean) => void;
  onEnded?: () => void;
  onReload?: () => void;
  onFatalError?: (message: string) => void;
  onFullscreenChange?: (isFullscreen: boolean) => void;
}

/**
 * 100% MovieKart-owned HTML5 video player powered by Plyr.
 * Controls ONLY: Play/Pause, Rewind 10s, Forward 10s, Seek Bar, Current Time/Duration,
 * Volume/Mute, and Fullscreen.
 * ZERO Google Drive iframe, ZERO Google gear/CC/1x, ZERO second seek bar.
 */
export const CustomVideoPlayer: React.FC<CustomVideoPlayerProps> = ({
  src,
  poster,
  title,
  startTime = 0,
  autoPlay = false,
  isOffline = false,
  reloadNonce = 0,
  hasBackupLink = false,
  usingBackupLink = false,
  onToggleBackup,
  originalUrl,
  onTimeUpdate,
  onPlayStateChange,
  onControlsVisibilityChange,
  onEnded,
  onReload,
  onFatalError,
  onFullscreenChange,
}) => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const plyrRef = useRef<Plyr | null>(null);

  const pendingSeekRef = useRef<number | null>(startTime > 0 ? startTime : null);
  const prevSrcRef = useRef<string>('');
  const wasPlayingRef = useRef<boolean>(autoPlay);
  const callbacksRef = useRef({
    onTimeUpdate,
    onPlayStateChange,
    onControlsVisibilityChange,
    onEnded,
    onFatalError,
    onFullscreenChange,
  });

  const [isBuffering, setIsBuffering] = useState<boolean>(true);
  const [errorMessage, setErrorMessage] = useState<string>('');

  callbacksRef.current = {
    onTimeUpdate,
    onPlayStateChange,
    onControlsVisibilityChange,
    onEnded,
    onFatalError,
    onFullscreenChange,
  };

  // Initialize Plyr once per component mount
  useEffect(() => {
    const videoEl = videoRef.current;
    if (!videoEl) return;

    const player = new Plyr(videoEl, {
      controls: [
        'play-large',
        'rewind',
        'play',
        'fast-forward',
        'progress',
        'current-time',
        'duration',
        'mute',
        'volume',
        'fullscreen',
      ],
      settings: [],
      seekTime: 10,
      clickToPlay: true,
      keyboard: { focused: true, global: false },
      tooltips: { controls: false, seek: true },
      fullscreen: { enabled: true, fallback: true, iosNative: true },
      storage: { enabled: false },
      ratio: '16:9',
      hideControls: true,
      resetOnEnd: false,
      invertTime: false,
    });

    plyrRef.current = player;

    const handleReady = () => {
      setIsBuffering(false);
    };
    const handlePlay = () => {
      wasPlayingRef.current = true;
      setErrorMessage('');
      callbacksRef.current.onPlayStateChange?.(true);
    };
    const handlePause = () => {
      wasPlayingRef.current = false;
      callbacksRef.current.onPlayStateChange?.(false);
    };
    const handleWaiting = () => {
      setIsBuffering(true);
    };
    const handleCanPlay = () => {
      setIsBuffering(false);
    };
    const handlePlaying = () => {
      setIsBuffering(false);
      setErrorMessage('');
      callbacksRef.current.onPlayStateChange?.(true);
    };
    const handleTimeUpdate = () => {
      const ct = Number.isFinite(videoEl.currentTime) ? videoEl.currentTime : 0;
      const dur = Number.isFinite(videoEl.duration) ? videoEl.duration : 0;
      callbacksRef.current.onTimeUpdate?.(ct, dur);
    };
    const handleLoadedMetadata = () => {
      setIsBuffering(false);
      setErrorMessage('');
      const targetSeek = pendingSeekRef.current;
      if (targetSeek !== null && targetSeek > 0 && Number.isFinite(videoEl.duration)) {
        const clamped = Math.min(targetSeek, Math.max(0, videoEl.duration - 1));
        if (clamped > 0) {
          try {
            videoEl.currentTime = clamped;
          } catch {
            // ignore seek denial before buffered
          }
        }
      }
      pendingSeekRef.current = null;
      if (isOffline && (videoEl.videoWidth <= 0 || videoEl.videoHeight <= 0)) {
        const msg = 'Saved offline video has no playable picture track. Delete and try again.';
        setErrorMessage(msg);
        callbacksRef.current.onFatalError?.(msg);
        return;
      }
      if (wasPlayingRef.current) {
        void videoEl.play().catch(() => {
          // Autoplay may be blocked by browser policy until user taps Play
        });
      }
      handleTimeUpdate();
    };
    const handleEnded = () => {
      wasPlayingRef.current = false;
      callbacksRef.current.onPlayStateChange?.(false);
      callbacksRef.current.onEnded?.();
    };
    const handleControlsShown = () => {
      callbacksRef.current.onControlsVisibilityChange?.(true);
    };
    const handleControlsHidden = () => {
      callbacksRef.current.onControlsVisibilityChange?.(false);
    };
    const handleEnterFs = () => {
      callbacksRef.current.onFullscreenChange?.(true);
    };
    const handleExitFs = () => {
      callbacksRef.current.onFullscreenChange?.(false);
    };

    const handleNativeError = async () => {
      setIsBuffering(false);
      callbacksRef.current.onPlayStateChange?.(false);

      if (isOffline) {
        const msg = 'Offline video failed to decode. Delete this file and download again.';
        setErrorMessage(msg);
        callbacksRef.current.onFatalError?.(msg);
        return;
      }

      const activeSrc = videoEl.currentSrc || videoEl.getAttribute('src') || '';
      if (activeSrc.startsWith('/api/stream') || activeSrc.startsWith('/stream')) {
        try {
          const probe = await fetch(activeSrc, {
            method: 'GET',
            headers: { Range: 'bytes=0-127' },
          });
          if (!probe.ok) {
            const data = (await probe.json().catch(() => null)) as { error?: string } | null;
            const serverMsg =
              data?.error ||
              (probe.status === 403 || probe.status === 404
                ? 'This Google Drive file is Private or missing. Set sharing to "Anyone with the link > Viewer".'
                : probe.status === 429
                  ? 'Google Drive quota reached temporarily. Please retry in a moment.'
                  : `Stream server returned HTTP ${probe.status}.`);
            setErrorMessage(serverMsg);
            callbacksRef.current.onFatalError?.(serverMsg);
            return;
          }
          const ct = (probe.headers.get('content-type') || '').toLowerCase();
          await probe.body?.cancel().catch(() => {});
          if (ct.includes('x-matroska') || ct.includes('mkv') || ct.includes('x-msvideo')) {
            const codecMsg =
              'This video is encoded in MKV/AVI which some browsers cannot decode natively. Convert to MP4 (H.264/AAC) or open the original link.';
            setErrorMessage(codecMsg);
            callbacksRef.current.onFatalError?.(codecMsg);
            return;
          }
        } catch {
          // Fall through to generic message
        }
      }

      const fallbackMsg =
        'Video could not stream in this browser. Check that the Drive file is public ("Anyone with link > Viewer") and in MP4 format, then tap Retry.';
      setErrorMessage(fallbackMsg);
      callbacksRef.current.onFatalError?.(fallbackMsg);
    };

    player.on('ready', handleReady);
    player.on('play', handlePlay);
    player.on('pause', handlePause);
    player.on('ended', handleEnded);
    player.on('controlsshown', handleControlsShown);
    player.on('controlshidden', handleControlsHidden);
    player.on('enterfullscreen', handleEnterFs);
    player.on('exitfullscreen', handleExitFs);

    videoEl.addEventListener('waiting', handleWaiting);
    videoEl.addEventListener('seeking', handleWaiting);
    videoEl.addEventListener('canplay', handleCanPlay);
    videoEl.addEventListener('playing', handlePlaying);
    videoEl.addEventListener('timeupdate', handleTimeUpdate);
    videoEl.addEventListener('loadedmetadata', handleLoadedMetadata);
    videoEl.addEventListener('error', handleNativeError);

    return () => {
      videoEl.removeEventListener('waiting', handleWaiting);
      videoEl.removeEventListener('seeking', handleWaiting);
      videoEl.removeEventListener('canplay', handleCanPlay);
      videoEl.removeEventListener('playing', handlePlaying);
      videoEl.removeEventListener('timeupdate', handleTimeUpdate);
      videoEl.removeEventListener('loadedmetadata', handleLoadedMetadata);
      videoEl.removeEventListener('error', handleNativeError);
      try {
        player.destroy();
      } catch {
        // ignore double-destroy in React StrictMode
      }
      plyrRef.current = null;
    };
  }, [isOffline]);

  // Apply source changes smoothly while preserving playback position (e.g. quality switch)
  useEffect(() => {
    const videoEl = videoRef.current;
    if (!videoEl || !src) return;

    const srcKey = `${src}::${reloadNonce}`;
    if (prevSrcRef.current === srcKey) return;

    const hadPreviousSrc = Boolean(prevSrcRef.current);
    const currentPos =
      hadPreviousSrc && Number.isFinite(videoEl.currentTime) && videoEl.currentTime > 1
        ? videoEl.currentTime
        : startTime > 0
          ? startTime
          : 0;

    if (hadPreviousSrc) {
      pendingSeekRef.current = currentPos;
      wasPlayingRef.current = !videoEl.paused || autoPlay;
    } else {
      pendingSeekRef.current = startTime > 0 ? startTime : null;
      wasPlayingRef.current = autoPlay;
    }

    prevSrcRef.current = srcKey;
    setErrorMessage('');
    setIsBuffering(true);

    videoEl.src = src;
    if (poster) {
      videoEl.poster = poster;
    }
    videoEl.load();
  }, [src, reloadNonce, poster, startTime, autoPlay]);

  return (
    <div
      ref={hostRef}
      className="moviekart-plyr-host relative w-full h-full bg-black overflow-hidden"
    >
      <video
        ref={videoRef}
        playsInline
        preload="metadata"
        poster={poster}
        controlsList="nodownload noplaybackrate"
        disablePictureInPicture
        aria-label={title || 'MovieKart Video Player'}
        className="w-full h-full bg-black object-contain"
      />

      {/* Buffering indicator */}
      {isBuffering && !errorMessage && (
        <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-black/25">
          <div className="w-12 h-12 rounded-full bg-black/75 border border-white/15 flex items-center justify-center">
            <Loader2 className="w-6 h-6 text-[#E50914] animate-spin" />
          </div>
        </div>
      )}

      {/* Real stream error overlay */}
      {errorMessage && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/92 p-5 text-center">
          <div className="max-w-md space-y-3">
            <div className="w-12 h-12 mx-auto rounded-2xl bg-[#E50914]/20 border border-[#E50914]/40 flex items-center justify-center text-[#E50914]">
              <AlertCircle className="w-6 h-6" />
            </div>
            <h3 className="text-sm sm:text-base font-extrabold text-white font-['Outfit']">
              Stream Error
            </h3>
            <p className="text-xs text-gray-300 leading-relaxed">{errorMessage}</p>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              {onReload && (
                <button
                  type="button"
                  onClick={() => {
                    setErrorMessage('');
                    setIsBuffering(true);
                    onReload();
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#E50914] hover:bg-red-700 text-white text-xs font-bold cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Retry</span>
                </button>
              )}
              {hasBackupLink && onToggleBackup && (
                <button
                  type="button"
                  onClick={() => {
                    setErrorMessage('');
                    setIsBuffering(true);
                    onToggleBackup();
                  }}
                  className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold border border-white/15 cursor-pointer"
                >
                  {usingBackupLink ? 'Try Main Link' : 'Try Backup'}
                </button>
              )}
              {originalUrl && (
                <a
                  href={originalUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-gray-100 text-xs font-bold border border-white/15 cursor-pointer"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Open Original Link</span>
                </a>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
