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
  SkipForward
} from 'lucide-react';
import { Episode, Movie, MusicVideo, TVShow, VJTrack } from '../types';
import { isYouTubeUrl, toYouTubeEmbedUrl, resolveYouTubeStream } from '../lib/liveChannels';
import {
  buildVideoProxyUrl,
  detectVideoHost,
  getOfflineVideoRecord,
  toDirectPlayableVideoUrl
} from '../lib/offlineDownloads';
import { isMkvUrl } from '../lib/mp4FastStart';
import { VoucherUnlockPanel } from './SubscriptionLockedModal';

type ActiveQuality = '480p' | '720p' | '1080p';

const QUALITIES: ActiveQuality[] = ['480p', '720p', '1080p'];

const HOST_UNAVAILABLE_ERROR =
  'Host deleted this video or still processing. Open Original Link';

function getDriveErrorLabel(code?: number): string {
  switch (code) {
    case 4:
      return 'SRC_NOT_SUPPORTED';
    case 2:
      return 'MEDIA_ERR_NETWORK';
    case 3:
      return 'MEDIA_ERR_DECODE';
    case 1:
      return 'MEDIA_ERR_ABORTED';
    default:
      return 'SRC_NOT_SUPPORTED';
  }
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
  const lastSavedTimeRef = useRef<number>(0);
  const pendingResumeTimeRef = useRef<number | null>(null);
  const activeStreamKeyRef = useRef<string>('');

  const [activeQuality, setActiveQuality] = useState<ActiveQuality>('720p');
  const [usingBackupLink, setUsingBackupLink] = useState<boolean>(false);
  const [reloadNonce, setReloadNonce] = useState<number>(0);
  const [playbackError, setPlaybackError] = useState<string>('');
  const [isMkvError, setIsMkvError] = useState<boolean>(false);
  const [hasEnded, setHasEnded] = useState<boolean>(false);
  const [autoPlayCountdown, setAutoPlayCountdown] = useState<number | null>(null);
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

  // Pick MP4 URL for chosen quality first; fall back cleanly if only another quality or MKV exists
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

  const activeRawUrl = usingBackupLink && hasBackupLink ? backupVideoUrl : resolveQualityUrl(activeQuality);

  useEffect(() => {
    setActiveVJTrack(selectedVJTrack);
  }, [selectedVJTrack]);

  // Reset player state when opening a new item
  useEffect(() => {
    if (!item) return;
    const defaultQuality: ActiveQuality = url720p || primaryVideoUrl ? '720p' : url480p ? '480p' : url1080p ? '1080p' : '720p';
    setActiveQuality(defaultQuality);
    setUsingBackupLink(false);
    setReloadNonce(0);
    setPlaybackError('');
    setIsMkvError(false);
    setHasEnded(false);
    setAutoPlayCountdown(null);
    lastSavedTimeRef.current = 0;
    pendingResumeTimeRef.current = item.startTime && item.startTime > 0 ? item.startTime : null;
  }, [item?.id, url480p, url720p, url1080p, primaryVideoUrl]);

  // Lock body scroll while player is open
  useEffect(() => {
    if (!item) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [item?.id]);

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

  const hostInfo = detectVideoHost(activeRawUrl);
  const isDriveLink = hostInfo.kind === 'drive';
  const isYouTube = !item?.offlineOnly && (hostInfo.kind === 'youtube' || isYouTubeUrl(activeRawUrl));

  useEffect(() => {
    if (!isYouTube || !activeRawUrl) {
      setResolvedYoutubeUrl('');
      return;
    }
    let cancelled = false;
    setResolvedYoutubeUrl(toYouTubeEmbedUrl(activeRawUrl));
    resolveYouTubeStream(activeRawUrl)
      .then((res) => {
        if (!cancelled && res.embedUrl) {
          setResolvedYoutubeUrl(res.embedUrl);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isYouTube, activeRawUrl]);

  const youtubeSrc = isYouTube ? resolvedYoutubeUrl || toYouTubeEmbedUrl(activeRawUrl) : '';

  // PLAYER ROUTING RULES:
  // 1. drive.google.com -> extract Drive ID & stream via /proxy?url=ENCODED_LINK
  // 2. .mp4 / .m3u8 / r2.dev -> Play DIRECT in <video src="link"> (no conversion)
  // 3. streamtape / filemoon / mixdrop / doodstream / voe -> Play via /proxy?url=ENCODED_LINK
  // 4. Anything else -> Try via /proxy?url=ENCODED_LINK as fallback
  const trimmedActiveUrl = (activeRawUrl || '').trim();
  const proxyTargetUrl = isDriveLink
    ? toDirectPlayableVideoUrl(trimmedActiveUrl)
    : trimmedActiveUrl;

  const isDirectStream = Boolean(
    trimmedActiveUrl &&
      !isYouTube &&
      !item?.offlineOnly &&
      !isDriveLink &&
      !hostInfo.isEmbedHost &&
      hostInfo.isDirectStream
  );
  const usesWorkerProxy = Boolean(
    trimmedActiveUrl && !isYouTube && !item?.offlineOnly && !isDirectStream
  );

  const effectiveVideoSrc = (() => {
    if (item?.offlineOnly) return localOfflineUrl;
    if (!trimmedActiveUrl || isYouTube) return '';
    if (usesWorkerProxy) {
      const proxied = buildVideoProxyUrl(proxyTargetUrl);
      return reloadNonce > 0 ? `${proxied}&mk_r=${reloadNonce}` : proxied;
    }
    if (reloadNonce > 0) {
      const sep = trimmedActiveUrl.includes('?') ? '&' : '?';
      return `${trimmedActiveUrl}${sep}mk_r=${reloadNonce}`;
    }
    return trimmedActiveUrl;
  })();

  const streamKey = `${item?.id || 'none'}:${activeQuality}:${effectiveVideoSrc}:${reloadNonce}`;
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

  const safeMkvDownloadUrl = (() => {
    const candidate = toDirectPlayableVideoUrl(
      (dlMkvUrl || (isMkvUrl(activeRawUrl) ? activeRawUrl : '')).trim()
    );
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
      .filter((m) => m.id !== currentMovieId && Boolean(m.videoUrl || m.qualities?.['720p'] || m.qualities?.['480p']))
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
    closePlayer();
  };

  useEffect(() => {
    if (!item) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        handleExitPlayer();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [item?.id, isYouTube]);

  const handleQualityChange = (q: ActiveQuality) => {
    if (videoRef.current && Number.isFinite(videoRef.current.currentTime) && videoRef.current.currentTime > 0) {
      pendingResumeTimeRef.current = videoRef.current.currentTime;
    }
    setUsingBackupLink(false);
    setPlaybackError('');
    setIsMkvError(false);
    setHasEnded(false);
    setActiveQuality(q);
    showToast(
      hasSeparateQualityUrl(q)
        ? `Switched to ${q}`
        : `Quality set to ${q} (using default MP4 stream)`
    );
  };

  const handleRetry = () => {
    if (videoRef.current && Number.isFinite(videoRef.current.currentTime) && videoRef.current.currentTime > 0) {
      pendingResumeTimeRef.current = videoRef.current.currentTime;
    }
    setPlaybackError('');
    setIsMkvError(false);
    setHasEnded(false);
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

  return (
    <div className="fixed inset-0 w-screen h-[100dvh] z-[100] bg-[#070709] flex flex-col overflow-y-auto">
      {/* Top Bar */}
      <div className="w-full bg-black/95 border-b border-white/10 px-3 sm:px-5 py-2.5 flex items-center justify-between gap-2 shrink-0 sticky top-0 z-30">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={handleExitPlayer}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/10 hover:bg-[#E50914] text-white text-xs font-bold transition-colors cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back</span>
          </button>
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-extrabold text-white truncate font-['Outfit']">
              {item.title}
            </h2>
            {item.subTitle && (
              <p className="text-[11px] text-red-400 font-semibold truncate">{item.subTitle}</p>
            )}
          </div>
        </div>

        {/* Simple Quality Switcher: changes video.src directly */}
        {!isYouTube && !item.offlineOnly && (
          <div className="flex items-center gap-1 shrink-0">
            {QUALITIES.map((q) => {
              const active = activeQuality === q;
              const configured = hasSeparateQualityUrl(q);
              return (
                <button
                  key={q}
                  type="button"
                  onClick={() => handleQualityChange(q)}
                  title={configured ? `Stream ${q}` : `Use default stream (${q} not set separately)`}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#E50914] text-white shadow'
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
      </div>

      {/* Main Video Stage */}
      <div className="relative w-full min-h-[300px] bg-black flex items-center justify-center shrink-0 py-4 px-4 sm:min-h-[420px]">
        {requiresSubscription ? (
          <div className="w-full max-w-md rounded-3xl bg-[#111116] border border-white/10 shadow-2xl p-5 sm:p-6 my-2">
            <VoucherUnlockPanel
              compact
              title="Enter Voucher Code to Watch"
              onClose={handleExitPlayer}
            />
          </div>
        ) : checkingOfflineBlob ? (
          <div className="text-center text-white p-6 space-y-2">
            <p className="text-sm font-bold">Loading offline video...</p>
          </div>
        ) : missingOfflineBlob ? (
          <div className="max-w-sm mx-auto text-center p-5 space-y-3">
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
          <div className="max-w-md mx-auto text-center p-5 space-y-3">
            <AlertCircle className="w-10 h-10 text-[#E50914] mx-auto" />
            <h3 className="text-sm sm:text-base font-extrabold text-white">No Streaming Link</h3>
            <p className="text-xs text-gray-300">
              Add a direct MP4 link in Admin Panel for this title.
            </p>
            {safeMkvDownloadUrl && (
              <a
                href={safeMkvDownloadUrl}
                download
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-black text-xs font-extrabold cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>Download MKV</span>
              </a>
            )}
          </div>
        ) : isYouTube ? (
          <iframe
            src={youtubeSrc}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen"
            allowFullScreen
            title={item.title}
            className="w-full h-full border-0 bg-black"
          />
        ) : (
          <>
            {/* NATIVE VIDEO ELEMENT: Drive/Embed hosts/fallback via /proxy?url=...; .mp4/.m3u8/r2.dev direct */}
            <video
              key={item.id}
              ref={videoRef}
              src={effectiveVideoSrc}
              poster={item.backdropUrl || item.posterUrl}
              controls
              playsInline
              autoPlay
              preload="metadata"
              onLoadedMetadata={() => {
                const vid = videoRef.current;
                if (!vid) return;
                const resumeTarget = pendingResumeTimeRef.current;
                if (
                  resumeTarget &&
                  resumeTarget > 0 &&
                  (!Number.isFinite(vid.duration) || resumeTarget < vid.duration)
                ) {
                  vid.currentTime = resumeTarget;
                  lastSavedTimeRef.current = resumeTarget;
                  pendingResumeTimeRef.current = null;
                }
              }}
              onTimeUpdate={() => {
                const vid = videoRef.current;
                if (!vid) return;
                if (Math.abs(vid.currentTime - lastSavedTimeRef.current) >= 4) {
                  lastSavedTimeRef.current = vid.currentTime;
                  saveProgress(vid.currentTime, vid.duration);
                }
              }}
              onPlaying={() => {
                setPlaybackError('');
                setIsMkvError(false);
                setHasEnded(false);
              }}
              onEnded={() => {
                setHasEnded(true);
              }}
              onError={() => {
                const errKey = streamKey;
                const code = videoRef.current?.error?.code;
                const driveLabel = getDriveErrorLabel(code);
                const rawIsMkv = isMkvUrl(activeRawUrl);

                if (!item?.offlineOnly && proxyTargetUrl) {
                  fetch(buildVideoProxyUrl(proxyTargetUrl, { probe: true }), {
                    cache: 'no-store'
                  })
                    .then((res) => res.json().catch(() => null))
                    .then((data) => {
                      if (activeStreamKeyRef.current !== errKey) return;
                      if (data && data.ok === false) {
                        setIsMkvError(false);
                        if (!isDriveLink) {
                          if (
                            data.isHtml ||
                            data.isExpiredOrMissing ||
                            data.status === 404 ||
                            data.status === 403 ||
                            data.status === 410 ||
                            data.status === 401
                          ) {
                            setPlaybackError(HOST_UNAVAILABLE_ERROR);
                            return;
                          }
                          const msg =
                            typeof data.error === 'string' && data.error.trim()
                              ? data.error.trim()
                              : HOST_UNAVAILABLE_ERROR;
                          setPlaybackError(
                            /SRC_NOT_SUPPORTED/i.test(msg) ? HOST_UNAVAILABLE_ERROR : msg
                          );
                          return;
                        }
                        setPlaybackError(
                          typeof data.error === 'string' && data.error.trim()
                            ? data.error.trim()
                            : `Cannot play - ${driveLabel}`
                        );
                        return;
                      }
                      if (rawIsMkv) {
                        setIsMkvError(true);
                        setPlaybackError('MKV codec not supported. Download and play in VLC');
                        return;
                      }
                      setIsMkvError(false);
                      setPlaybackError(
                        isDriveLink ? `Cannot play - ${driveLabel}` : HOST_UNAVAILABLE_ERROR
                      );
                    })
                    .catch(() => {
                      if (activeStreamKeyRef.current !== errKey) return;
                      if (rawIsMkv) {
                        setIsMkvError(true);
                        setPlaybackError('MKV codec not supported. Download and play in VLC');
                        return;
                      }
                      setIsMkvError(false);
                      setPlaybackError(
                        isDriveLink ? `Cannot play - ${driveLabel}` : HOST_UNAVAILABLE_ERROR
                      );
                    });
                  return;
                }

                if (rawIsMkv) {
                  setIsMkvError(true);
                  setPlaybackError('MKV codec not supported. Download and play in VLC');
                  return;
                }

                setIsMkvError(false);
                setPlaybackError(
                  isDriveLink ? `Cannot play - ${driveLabel}` : HOST_UNAVAILABLE_ERROR
                );
              }}
              className="w-full h-full object-contain bg-black"
            />

            {/* Error Overlay inside Video Box */}
            {playbackError && (
              <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-black/90 p-5 text-center space-y-3">
                <AlertCircle className="w-10 h-10 text-[#E50914]" />
                <p className="text-sm sm:text-base font-extrabold text-white max-w-md">
                  {playbackError}
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={handleRetry}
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
                  {(isMkvError ? safeMkvDownloadUrl || safeOriginalExternalUrl : safeMkvDownloadUrl) && (
                    <a
                      href={(isMkvError ? safeMkvDownloadUrl || safeOriginalExternalUrl : safeMkvDownloadUrl) || '#'}
                      download
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-black text-xs font-extrabold cursor-pointer"
                    >
                      <Download className="w-4 h-4" />
                      <span>Download MKV</span>
                    </a>
                  )}
                </div>
              </div>
            )}

            {/* Simple Music Auto-Next Banner after ending */}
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
          </>
        )}
      </div>

      {/* Below-Video Details & Navigation (Stay inside MovieKart) */}
      <div className="w-full bg-[#070709] border-t border-white/10 px-4 py-4 space-y-5 max-w-6xl mx-auto pb-10">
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
                  <Heart className={`w-4 h-4 ${isMusicLiked ? 'fill-white text-white' : 'text-[#E50914]'}`} />
                  <span>{isMusicLiked ? 'Liked' : 'Like'} ({currentMusicLikesCount.toLocaleString()})</span>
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
                        <p className="text-xs sm:text-sm font-bold text-white truncate">{song.title}</p>
                        <p className="text-[11px] font-semibold text-red-400 truncate">{song.artist}</p>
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
                  className="w-20 sm:w-28 aspect-[2/3] rounded-xl object-cover bg-[#14141d] border border-white/10 shadow-lg shrink-0"
                />
              )}
              <div className="min-w-0 flex-1 space-y-1.5">
                <h1 className="text-lg sm:text-2xl font-black text-white font-['Outfit'] leading-tight">
                  {item.title}
                </h1>
                {item.subTitle && (
                  <p className="text-xs sm:text-sm font-semibold text-red-400">{item.subTitle}</p>
                )}
                <div className="flex flex-wrap items-center gap-2 text-xs text-gray-400">
                  {item.year && <span>{item.year}</span>}
                  <span>·</span>
                  <span className="text-white font-semibold">{activeQuality}</span>
                  {activeVJTrack && (
                    <>
                      <span>·</span>
                      <span className="text-red-400 font-semibold">{activeVJTrack.name}</span>
                    </>
                  )}
                  {isPlayingLocalOffline && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-600/20 text-emerald-300 text-[11px] font-bold">
                      <CheckCircle2 className="w-3 h-3" />
                      Offline
                    </span>
                  )}
                </div>
                {(item.description || parentMovie?.description || parentMovie?.synopsis || currentShow?.description || currentShow?.synopsis) && (
                  <p className="text-xs sm:text-sm text-gray-400 leading-relaxed pt-1">
                    {item.description ||
                      parentMovie?.description ||
                      parentMovie?.synopsis ||
                      currentShow?.description ||
                      currentShow?.synopsis}
                  </p>
                )}
              </div>
            </div>

            {/* Action Row: Quality + MKV Download + Offline Download + Backup */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[#111119] border border-white/10 p-3">
              <div className="flex flex-wrap items-center gap-1.5">
                {!isYouTube && !item.offlineOnly && (
                  <>
                    <span className="text-[11px] font-bold text-gray-400 mr-1">Quality:</span>
                    {QUALITIES.map((q) => (
                      <button
                        key={q}
                        type="button"
                        onClick={() => handleQualityChange(q)}
                        className={`px-3 py-1 rounded-lg text-xs font-extrabold cursor-pointer ${
                          activeQuality === q
                            ? 'bg-[#E50914] text-white'
                            : 'bg-white/10 text-gray-300 hover:bg-white/20'
                        }`}
                      >
                        {q}
                      </button>
                    ))}
                  </>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {safeMkvDownloadUrl && (
                  <a
                    href={safeMkvDownloadUrl}
                    download
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-black text-xs font-extrabold cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download MKV</span>
                  </a>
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
                        videoUrl: activeRawUrl || item.videoUrl,
                        fileSizeMb: item.fileSizeMb
                      })
                    }
                    className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Save Offline</span>
                  </button>
                )}

                {hasBackupLink && (
                  <button
                    type="button"
                    onClick={() => {
                      setUsingBackupLink((prev) => !prev);
                      setPlaybackError('');
                      setIsMkvError(false);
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
    </div>
  );
};
