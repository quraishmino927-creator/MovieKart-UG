import React, { useState, useEffect } from 'react';
import { useMovieContext } from '../context/MovieContext';
import { uploadFileToStorage } from '../lib/firebase';
import { detectVideoHost, toGoogleDriveThumbnailUrl } from '../lib/offlineDownloads';
import {
  checkLocalVideoFileFastStart,
  checkRemoteMp4FastStart,
  Mp4FastStartResult,
  isFirebaseStorageUrl,
  checkFirebaseStorageCors,
  FirebaseCorsCheckResult,
  FIREBASE_CORS_JSON_SNIPPET,
  FIREBASE_CORS_GCLOUD_COMMAND,
  CLOUDFLARE_WORKERS_DOMAIN,
  isMkvFile,
  isMkvUrl,
  MKV_UPLOAD_WARNING,
  CODEC_CHECK_GUIDE,
} from '../lib/mp4FastStart';
import {
  ShieldCheck,
  Film,
  Tv,
  Users,
  BarChart3,
  Plus,
  Trash2,
  Edit3,
  Play,
  Lock,
  Star,
  X,
  Volume2,
  HardDrive,
  Eye,
  Smartphone,
  Layers,
  ArrowLeft,
  Mail,
  UploadCloud,
  CheckCircle2,
  Loader2,
  EyeOff,
  AlertCircle,
  Radio,
  Search,
  UserPlus,
  UsersRound,
  CreditCard,
  FolderKanban,
  Clock,
  Crown,
  KeyRound,
  LogOut,
  Music,
  Clapperboard,
  Ticket,
  Copy,
  Check,
  Zap,
  Settings,
} from 'lucide-react';
import {
  Movie,
  MovieLanguage,
  EnglishGenre,
  ENGLISH_GENRE_ROWS,
  TVShow,
  Episode,
  Genre,
  LiveTVChannel,
  NAMED_VJS,
  TrialStatus,
  MusicVideo,
  MusicCategory,
  MUSIC_VIDEO_CATEGORIES,
  Premiere,
  PremiereStatusMode,
  VoucherPlanId,
  VOUCHER_PLANS
} from '../types';
import { BulkAddEpisodesPanel, ParsedBulkEpisode } from './BulkAddEpisodesPanel';
import { sortSeasonsAndEpisodes } from '../lib/episodeSorting';

function formatRealError(err: unknown): string {
  if (err && typeof err === 'object') {
    const obj = err as { code?: unknown; message?: unknown };
    const code = typeof obj.code === 'string' && obj.code.trim() ? obj.code.trim() : '';
    const message = typeof obj.message === 'string' && obj.message.trim() ? obj.message.trim() : '';
    if (code && message) return `${code}: ${message}`;
    if (code) return code;
    if (message) return message;
  }
  if (err instanceof Error && err.message) return err.message;
  return String(err || 'Unknown Firestore error');
}
import { toYouTubeEmbedUrl } from '../lib/liveChannels';
import { getUserTrialInfo, formatOrdinalDate } from '../lib/trial';
import {
  resolvePremiereStatus,
  formatPremiereDateTime,
  toDateTimeLocalValue
} from '../lib/premieres';
import { AdminInsightsView } from './AdminInsightsView';

interface AdminDashboardProps {
  portalMode?: 'admin' | 'poster';
}

const HOST_BADGE_STYLES: Record<string, string> = {
  drive: 'bg-sky-500/20 text-sky-300 border-sky-400/40',
  r2: 'bg-orange-500/20 text-orange-300 border-orange-400/40',
  streamtape: 'bg-purple-500/20 text-purple-300 border-purple-400/40',
  filemoon: 'bg-cyan-500/20 text-cyan-300 border-cyan-400/40',
  mixdrop: 'bg-pink-500/20 text-pink-300 border-pink-400/40',
  doodstream: 'bg-yellow-500/20 text-yellow-300 border-yellow-400/40',
  voe: 'bg-indigo-500/20 text-indigo-300 border-indigo-400/40',
  youtube: 'bg-red-500/20 text-red-300 border-red-400/40',
  other: 'bg-white/10 text-gray-200 border-white/20',
};

const VideoHostBadge: React.FC<{ url: string }> = ({ url }) => {
  const trimmed = (url || '').trim();
  if (!trimmed) return null;
  const info = detectVideoHost(trimmed);
  const styleClass = HOST_BADGE_STYLES[info.kind] || HOST_BADGE_STYLES.other;
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[10px] font-extrabold uppercase tracking-wide shrink-0 ${styleClass}`}
      title={`Detected Host: ${info.label}`}
    >
      Host: {info.label}
    </span>
  );
};

const FastStartStatusBadge: React.FC<{
  result: Mp4FastStartResult | null;
  streamUrls?: string[];
  mkvUrls?: string[];
}> = ({ result, streamUrls = [], mkvUrls = [] }) => {
  const hasMkvInStreaming = streamUrls.some((u) => isMkvUrl(u));
  const hasMkvInAny = Boolean(result?.isMkv) || hasMkvInStreaming || mkvUrls.some((u) => isMkvUrl(u));
  const hasMp4Stream = streamUrls.some((u) => {
    const t = (u || '').trim();
    return Boolean(t && !isMkvUrl(t));
  });
  const showMkvWarning = Boolean(result?.isMkv || hasMkvInStreaming || (hasMkvInAny && !hasMp4Stream));

  if (!result && !showMkvWarning && !hasMp4Stream) return null;

  const codec = result?.codec;
  const codecColorClass =
    codec === 'hevc' || codec === 'av1'
      ? 'bg-red-500/15 border-red-500/40 text-red-200'
      : codec === 'h264'
        ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
        : 'bg-white/5 border-white/10 text-gray-300';

  return (
    <div className="mt-1.5 space-y-1.5">
      {result?.status === 'checking' && (
        <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/5 border border-white/10 text-[11px] text-gray-300">
          <Loader2 className="w-3.5 h-3.5 animate-spin text-gray-400 shrink-0" />
          <span>Checking MP4 FastStart &amp; video codec...</span>
        </div>
      )}

      {showMkvWarning && (
        <div className="p-2.5 rounded-xl bg-amber-500/15 border border-amber-500/45 text-amber-200 space-y-1">
          <div className="flex items-start gap-2 text-[11px] font-bold">
            <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <span>{result?.mkvWarning || MKV_UPLOAD_WARNING}</span>
          </div>
          {hasMkvInAny && hasMp4Stream && (
            <p className="text-[10px] text-emerald-300 font-semibold pl-6">
              MP4 Streaming link detected — player will stream the MP4 version and keep MKV for download.
            </p>
          )}
        </div>
      )}

      {result?.status === 'slow_moov_end' && (
        <div className="p-2.5 rounded-xl bg-amber-500/15 border border-amber-500/40 text-amber-200 space-y-1">
          <div className="flex items-start gap-2 text-[11px] font-bold">
            <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <span>{result.warning || 'This MP4 will load slow - re-export with FastStart / Web Optimized'}</span>
          </div>
          <p className="text-[10px] text-amber-200/80 pl-6">
            Tip: Enable &quot;Web Optimized / FastStart&quot; in HandBrake or run{' '}
            <code className="px-1 py-0.5 rounded bg-black/40 text-amber-100">
              ffmpeg -i input.mp4 -movflags +faststart -c copy output.mp4
            </code>
          </p>
        </div>
      )}

      {result?.status === 'faststart' && (
        <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-[11px] text-emerald-300 font-semibold mr-1.5">
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          <span>FastStart / Web Optimized OK (moov at start)</span>
        </div>
      )}

      {(result || hasMp4Stream || hasMkvInAny) && result?.status !== 'checking' && (
        <div className={`flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border text-[11px] ${codecColorClass}`}>
          <span className="font-bold flex items-center gap-1.5">
            {codec === 'h264' ? (
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            ) : codec === 'hevc' || codec === 'av1' ? (
              <AlertCircle className="w-3.5 h-3.5 text-red-400 shrink-0" />
            ) : (
              <Film className="w-3.5 h-3.5 text-gray-400 shrink-0" />
            )}
            <span>
              {result?.codec && result.codec !== 'unknown'
                ? result.codecLabel
                : CODEC_CHECK_GUIDE}
            </span>
          </span>
          {result?.codec && result.codec !== 'unknown' && (
            <span className="text-[10px] opacity-80">{CODEC_CHECK_GUIDE}</span>
          )}
        </div>
      )}
    </div>
  );
};

const FirebaseCorsStatusBadge: React.FC<{ urls: string[] }> = ({ urls }) => {
  const targetUrl = urls.map((u) => (u || '').trim()).find((u) => isFirebaseStorageUrl(u)) || '';
  const [corsState, setCorsState] = useState<FirebaseCorsCheckResult | null>(null);
  const [recheckNonce, setRecheckNonce] = useState(0);
  const [copiedCmd, setCopiedCmd] = useState<'json' | 'cmd' | null>(null);

  useEffect(() => {
    if (!targetUrl) {
      setCorsState(null);
      return;
    }
    let cancelled = false;
    setCorsState({
      isFirebaseUrl: true,
      status: 'checking',
      origin: typeof window !== 'undefined' ? window.location.origin : '',
    });
    const timer = setTimeout(async () => {
      const res = await checkFirebaseStorageCors(targetUrl);
      if (!cancelled) setCorsState(res);
    }, 400);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [targetUrl, recheckNonce]);

  if (!targetUrl || !corsState || !corsState.isFirebaseUrl) return null;

  if (corsState.status === 'checking') {
    return (
      <div className="mt-1.5 flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/5 border border-white/10 text-[11px] text-gray-300">
        <Loader2 className="w-3.5 h-3.5 animate-spin text-gray-400 shrink-0" />
        <span>Checking Firebase Storage CORS for this domain...</span>
      </div>
    );
  }

  if (corsState.status === 'allowed') {
    return (
      <div className="mt-1.5 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-[11px] text-emerald-300 font-semibold">
        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
        <span>{corsState.message || 'Firebase Storage CORS OK'}</span>
      </div>
    );
  }

  if (corsState.status === 'blocked' || corsState.status === 'http_error' || corsState.status === 'unreachable') {
    const isBlocked = corsState.status === 'blocked';
    const copyText = (text: string, which: 'json' | 'cmd') => {
      navigator.clipboard?.writeText(text).then(() => {
        setCopiedCmd(which);
        setTimeout(() => setCopiedCmd(null), 2000);
      }).catch(() => {});
    };

    return (
      <div
        className={`mt-1.5 p-2.5 rounded-xl border space-y-1.5 ${
          isBlocked
            ? 'bg-red-500/15 border-red-500/45 text-red-200'
            : 'bg-amber-500/15 border-amber-500/40 text-amber-200'
        }`}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-start gap-2 text-[11px] font-bold">
            <AlertCircle
              className={`w-4 h-4 shrink-0 mt-0.5 ${isBlocked ? 'text-red-400' : 'text-amber-400'}`}
            />
            <span>{corsState.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setRecheckNonce((n) => n + 1)}
            className="shrink-0 px-2 py-0.5 rounded bg-black/40 hover:bg-black/60 text-[10px] font-bold text-white cursor-pointer"
          >
            Re-test
          </button>
        </div>
        {isBlocked && (
          <div className="pl-6 space-y-1.5 text-[10px] text-red-100/85">
            <p>
              Allow <code className="px-1 py-0.5 rounded bg-black/40 text-white">{CLOUDFLARE_WORKERS_DOMAIN}</code> in
              Firebase Storage CORS (<code className="px-1 py-0.5 rounded bg-black/40">cors.json</code>):
            </p>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => copyText(FIREBASE_CORS_JSON_SNIPPET, 'json')}
                className="px-2 py-1 rounded-lg bg-black/50 hover:bg-black/70 border border-white/15 text-[10px] font-bold text-white cursor-pointer"
              >
                {copiedCmd === 'json' ? 'Copied cors.json!' : 'Copy cors.json'}
              </button>
              <button
                type="button"
                onClick={() => copyText(FIREBASE_CORS_GCLOUD_COMMAND, 'cmd')}
                className="px-2 py-1 rounded-lg bg-black/50 hover:bg-black/70 border border-white/15 text-[10px] font-bold text-white cursor-pointer"
              >
                {copiedCmd === 'cmd' ? 'Copied gcloud command!' : 'Copy gcloud CORS command'}
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }

  return null;
};

type QualityFieldKey =
  | 'link480p'
  | 'link720p'
  | 'link1080p'
  | 'downloadLink480p'
  | 'downloadLink720p'
  | 'downloadLink1080p';

interface QualityLinksFieldsProps {
  link480p: string;
  link720p: string;
  link1080p: string;
  downloadLink480p: string;
  downloadLink720p: string;
  downloadLink1080p: string;
  onChange: (field: QualityFieldKey, value: string) => void;
  onLocalInspect?: (res: Mp4FastStartResult) => void;
  onToast?: (msg: string) => void;
}

const QUALITY_TIERS: {
  label: string;
  colorClass: string;
  streamField: 'link480p' | 'link720p' | 'link1080p';
  downloadField: 'downloadLink480p' | 'downloadLink720p' | 'downloadLink1080p';
}[] = [
  { label: '480p', colorClass: 'text-emerald-300', streamField: 'link480p', downloadField: 'downloadLink480p' },
  { label: '720p (Default)', colorClass: 'text-amber-300', streamField: 'link720p', downloadField: 'downloadLink720p' },
  { label: '1080p', colorClass: 'text-sky-300', streamField: 'link1080p', downloadField: 'downloadLink1080p' },
];

const QualityLinksFields: React.FC<QualityLinksFieldsProps> = ({
  link480p,
  link720p,
  link1080p,
  downloadLink480p,
  downloadLink720p,
  downloadLink1080p,
  onChange,
  onLocalInspect,
  onToast,
}) => {
  const [uploadingField, setUploadingField] = useState<QualityFieldKey | null>(null);
  const [uploadPct, setUploadPct] = useState<number>(0);

  const values: Record<QualityFieldKey, string> = {
    link480p,
    link720p,
    link1080p,
    downloadLink480p,
    downloadLink720p,
    downloadLink1080p,
  };

  const handleQualityFileUpload = async (
    field: QualityFieldKey,
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const isMkvSelected = isMkvFile(file);
    void checkLocalVideoFileFastStart(file).then((res) => {
      onLocalInspect?.(res);
      if (res.isMkv || isMkvSelected) {
        onToast?.(MKV_UPLOAD_WARNING);
      } else if (res.status === 'slow_moov_end') {
        onToast?.('Warning: This MP4 will load slow - re-export with FastStart / Web Optimized');
      } else if (res.codec === 'hevc') {
        onToast?.('Codec: HEVC/H.265 = May not play on phones (H.264 recommended)');
      }
    });

    setUploadingField(field);
    setUploadPct(0);
    try {
      const downloadUrl = await uploadFileToStorage(file, 'videos', (pct) => {
        setUploadPct(Math.round(pct));
      });
      onChange(field, downloadUrl);
      onToast?.('File uploaded to Firebase Storage!');
    } catch (err) {
      console.error('Quality file upload failed:', err);
      onToast?.('Upload failed. Paste a direct URL or check Firebase Storage rules.');
    } finally {
      setUploadingField(null);
      setUploadPct(0);
    }
  };

  return (
    <div className="p-3.5 rounded-2xl bg-[#181822] border border-white/10 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-gray-200 font-bold">
          Quality Files: Streaming (MP4) + Download (MKV)
        </span>
        <span className="text-[10px] text-emerald-300 font-semibold">
          Player ALWAYS streams MP4 version
        </span>
      </div>

      <div className="space-y-2.5">
        {QUALITY_TIERS.map((tier) => (
          <div
            key={tier.label}
            className="p-2.5 rounded-xl bg-black/35 border border-white/10 space-y-2"
          >
            <div className={`text-[11px] font-extrabold ${tier.colorClass}`}>
              {tier.label}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {/* Streaming File (MP4) */}
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-1">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <label className="text-[10px] font-bold text-emerald-300">
                      Streaming URL (Any Host)
                    </label>
                    <VideoHostBadge url={values[tier.streamField]} />
                  </div>
                  <label className="text-[10px] font-bold px-2 py-0.5 rounded bg-[#E50914]/25 hover:bg-[#E50914]/40 text-white cursor-pointer border border-[#E50914]/40">
                    {uploadingField === tier.streamField ? `${uploadPct}%` : 'Upload MP4'}
                    <input
                      type="file"
                      accept=".mp4,.mkv,video/*,video/x-matroska"
                      onChange={(e) => void handleQualityFileUpload(tier.streamField, e)}
                      disabled={uploadingField !== null}
                      className="hidden"
                    />
                  </label>
                </div>
                <input
                  type="url"
                  value={values[tier.streamField]}
                  onChange={(e) => onChange(tier.streamField, e.target.value)}
                  placeholder={`https://... ${tier.label.split(' ')[0]} MP4 stream`}
                  className="w-full bg-black/60 text-white p-2 rounded-lg border border-white/10 focus:outline-none focus:border-[#E50914] font-mono text-[11px]"
                />
              </div>

              {/* Download File (MKV) */}
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-1">
                  <label className="text-[10px] font-bold text-amber-300">
                    Download File (MKV)
                  </label>
                  <label className="text-[10px] font-bold px-2 py-0.5 rounded bg-amber-500/20 hover:bg-amber-500/35 text-amber-200 cursor-pointer border border-amber-400/40">
                    {uploadingField === tier.downloadField ? `${uploadPct}%` : 'Upload MKV'}
                    <input
                      type="file"
                      accept=".mkv,.mp4,video/*,video/x-matroska"
                      onChange={(e) => void handleQualityFileUpload(tier.downloadField, e)}
                      disabled={uploadingField !== null}
                      className="hidden"
                    />
                  </label>
                </div>
                <input
                  type="url"
                  value={values[tier.downloadField]}
                  onChange={(e) => onChange(tier.downloadField, e.target.value)}
                  placeholder={`https://... ${tier.label.split(' ')[0]} MKV download`}
                  className="w-full bg-black/60 text-white p-2 rounded-lg border border-white/10 focus:outline-none focus:border-amber-400 font-mono text-[11px]"
                />
              </div>
            </div>
          </div>
        ))}
      </div>

      <p className="text-[10px] text-gray-400">
        {CODEC_CHECK_GUIDE}. Switching Auto / 480p / 720p / 1080p in the player always streams the MP4 file when provided, and offers Download MKV if an MKV cannot play on mobile.
      </p>
    </div>
  );
};

export const AdminDashboard: React.FC<AdminDashboardProps> = ({ portalMode = 'admin' }) => {
  const {
    movies,
    tvShows,
    musicVideos,
    premieres,
    users,
    addMovie,
    updateMovie,
    deleteMovie,
    addMusicVideo,
    updateMusicVideo,
    deleteMusicVideo,
    addPremiere,
    updatePremiere,
    deletePremiere,
    addEpisodeToShow,
    bulkAddEpisodesToShow,
    updateTVShow,
    deleteTVShow,
    liveChannels,
    openLiveChannel,
    addLiveChannel,
    updateLiveChannel,
    deleteLiveChannel,
    openShowDetails,
    addUser,
    updateUser,
    deleteUser,
    setUserBillingStatus,
    playMovie,
    playMusicVideo,
    playPremiere,
    adminUser,
    adminAuthLoading,
    isAdminAuthenticated,
    adminRole,
    staffEmail,
    teamMembers,
    vouchers,
    generateVouchers,
    inviteTeamMember,
    removeTeamMember,
    isOwnedByCurrentStaff,
    loginAdminWithEmail,
    logoutAdmin,
    loginPosterWithEmail,
    logoutPoster,
    downloadsEnabled,
    setDownloadsEnabled,
    setActiveTab,
    showToast
  } = useMovieContext();

  const isPosterPortal = portalMode === 'poster';
  const isPoster = isPosterPortal || adminRole === 'Poster';
  const [activeAdminTab, setActiveAdminTab] = useState<
    'movies' | 'tvshows' | 'livetv' | 'music' | 'premieres' | 'users' | 'subscriptions' | 'vouchers' | 'analytics' | 'team' | 'settings'
  >('movies');
  const [posterContentSection, setPosterContentSection] = useState<
    'movies' | 'tvshows' | 'livetv' | 'music'
  >('movies');

  // Voucher Codes tab state (Admin-only)
  const [voucherPlanId, setVoucherPlanId] = useState<VoucherPlanId>('3d');
  const [voucherCount, setVoucherCount] = useState<number>(10);
  const [generatingVouchers, setGeneratingVouchers] = useState<boolean>(false);
  const [voucherFilter, setVoucherFilter] = useState<'all' | 'unused' | 'used'>('all');
  const [copiedVoucherCode, setCopiedVoucherCode] = useState<string | null>(null);

  // Users search state
  const [userSearchQuery, setUserSearchQuery] = useState('');

  // Team Member Invite modal state (Admin-only)
  const [isInviteModalOpen, setIsInviteModalOpen] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [invitePassword, setInvitePassword] = useState('');
  const [showInvitePassword, setShowInvitePassword] = useState(false);
  const [inviteSubmitting, setInviteSubmitting] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);

  // Payment Settings (Admin-only, strictly hidden from Poster)
  const [pawaPayMerchantId, setPawaPayMerchantId] = useState(() => {
    try {
      return localStorage.getItem('moviekart_pawapay_merchant') || 'MK-UG-PAWAPAY-01';
    } catch {
      return 'MK-UG-PAWAPAY-01';
    }
  });
  const [airtelMerchantCode, setAirtelMerchantCode] = useState(() => {
    try {
      return localStorage.getItem('moviekart_airtel_merchant') || 'AIRTEL-UG-741094';
    } catch {
      return 'AIRTEL-UG-741094';
    }
  });

  // Firebase Email/Password Admin & Poster Login state
  const [adminEmail, setAdminEmail] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [showAdminPassword, setShowAdminPassword] = useState(false);
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Modals state
  const [isAddMovieModalOpen, setIsAddMovieModalOpen] = useState(false);
  const [addContentType, setAddContentType] = useState<'movie' | 'tv' | 'music'>('movie');
  const [editingMovie, setEditingMovie] = useState<Movie | null>(null);
  const [editingTVShow, setEditingTVShow] = useState<TVShow | null>(null);
  const [editingEpisodeKey, setEditingEpisodeKey] = useState<string>('__new__');
  const [tvModalMode, setTvModalMode] = useState<'single' | 'bulk'>('single');
  const [editingMusicVideo, setEditingMusicVideo] = useState<MusicVideo | null>(null);
  const [isAddTVShowModalOpen, setIsAddTVShowModalOpen] = useState(false);
  const [isLiveTVModalOpen, setIsLiveTVModalOpen] = useState(false);
  const [editingLiveChannel, setEditingLiveChannel] = useState<LiveTVChannel | null>(null);
  const [isAddUserModalOpen, setIsAddUserModalOpen] = useState(false);

  // Required-field validation & real error banners
  const [movieFieldErrors, setMovieFieldErrors] = useState<Record<string, boolean>>({});
  const [tvFieldErrors, setTvFieldErrors] = useState<Record<string, boolean>>({});
  const [movieSaveError, setMovieSaveError] = useState<string>('');
  const [tvSaveError, setTvSaveError] = useState<string>('');
  const [showMovieExtras, setShowMovieExtras] = useState<boolean>(false);

  // Firebase Storage Upload states
  const [posterUploading, setPosterUploading] = useState(false);
  const [posterUploadProgress, setPosterUploadProgress] = useState(0);
  const [videoUploading, setVideoUploading] = useState(false);
  const [videoUploadProgress, setVideoUploadProgress] = useState(0);
  const [videoUploadStatusText, setVideoUploadStatusText] = useState('');
  const [savingMovie, setSavingMovie] = useState(false);

  // Music Video Upload & Form states
  const [musicThumbUploading, setMusicThumbUploading] = useState(false);
  const [musicThumbProgress, setMusicThumbProgress] = useState(0);
  const [musicVideoUploading, setMusicVideoUploading] = useState(false);
  const [musicVideoProgress, setMusicVideoProgress] = useState(0);
  const [savingMusicVideo, setSavingMusicVideo] = useState(false);

  // TV Show Storage Upload states
  const [tvPosterUploading, setTvPosterUploading] = useState(false);
  const [tvPosterProgress, setTvPosterProgress] = useState(0);
  const [tvVideoUploading, setTvVideoUploading] = useState(false);
  const [tvVideoProgress, setTvVideoProgress] = useState(0);
  const [savingTVShow, setSavingTVShow] = useState(false);

  // MP4 FastStart (moov atom position) check states
  const [movieFastStart, setMovieFastStart] = useState<{ url: string; result: Mp4FastStartResult } | null>(null);
  const [tvFastStart, setTvFastStart] = useState<{ url: string; result: Mp4FastStartResult } | null>(null);
  const [musicFastStart, setMusicFastStart] = useState<{ url: string; result: Mp4FastStartResult } | null>(null);
  const [premiereFastStart, setPremiereFastStart] = useState<{ url: string; result: Mp4FastStartResult } | null>(null);

  const emptyMusicForm = {
    title: '',
    artist: '',
    thumbnailUrl: '',
    videoUrl: '',
    link480p: '',
    link720p: '',
    link1080p: '',
    downloadLink480p: '',
    downloadLink720p: '',
    downloadLink1080p: '',
    backupVideoUrl: '',
    category: 'Ugandan' as MusicCategory,
    duration: '3:30'
  };

  const [musicForm, setMusicForm] = useState(emptyMusicForm);

  const emptyMovieForm = {
    title: '',
    genre: 'Action' as Genre,
    year: new Date().getFullYear(),
    duration: '1h 45m',
    rating: 0,
    ageRating: '16+' as '13+' | '16+' | '18+' | 'PG',
    quality: '720p HD' as '4K UHD' | '1080p FHD' | '720p HD',
    posterUrl: '',
    backdropUrl: '',
    description: '',
    director: '',
    cast: '',
    videoUrl: '',
    link480p: '',
    link720p: '',
    link1080p: '',
    downloadMkvUrl: '',
    downloadLink480p: '',
    downloadLink720p: '',
    downloadLink1080p: '',
    backupVideoUrl: '',
    trailerUrl: '',
    fileSizeMb: 450,
    isTrending: false,
    isFeatured: true,
    isUgandanExclusive: false,
    showInBanner: false,
    language: 'VJ Luganda' as MovieLanguage,
    englishGenre: 'Action' as EnglishGenre,
    vjName: 'VJ Junior',
    vjLanguage: 'Luganda'
  };

  const [movieForm, setMovieForm] = useState(emptyMovieForm);

  const emptyTvShowForm = {
    title: '',
    poster: '',
    year: new Date().getFullYear(),
    seasonNumber: 1,
    episodeNumber: 1,
    episodeTitle: '',
    videoUrl: '',
    link480p: '',
    link720p: '',
    link1080p: '',
    downloadMkvUrl: '',
    downloadLink480p: '',
    downloadLink720p: '',
    downloadLink1080p: '',
    backupVideoUrl: '',
    trailerUrl: '',
    duration: '42m',
    synopsis: '',
    language: 'VJ Luganda' as MovieLanguage,
    englishGenre: 'Action' as EnglishGenre,
    vjName: 'VJ Junior',
  };

  const [tvShowForm, setTvShowForm] = useState(emptyTvShowForm);
  const [queuedEpisodes, setQueuedEpisodes] = useState<
    Array<{
      seasonNumber: number;
      episodeNumber: number;
      episodeTitle: string;
      duration: string;
      videoUrl: string;
      link480p: string;
      link720p: string;
      link1080p: string;
      downloadMkvUrl: string;
    }>
  >([]);

  const [userForm, setUserForm] = useState({
    name: '',
    email: '',
    phone: '+256 7',
    avatar: '/pwa-192x192.png',
    subscription: 'MovieKart VIP' as 'MovieKart VIP' | 'Standard HD' | 'Free Pass',
    status: 'active' as 'active' | 'suspended',
    momoProvider: 'MTN Mobile Money' as 'MTN Mobile Money' | 'Airtel Money',
    storageUsedMb: 0,
    downloadsCount: 0
  });

  const emptyLiveForm = {
    name: '',
    logoUrl: '',
    youtubeLiveUrl: '',
    description: '',
    watchingNow: 500,
    isLive: true
  };
  const [liveForm, setLiveForm] = useState(emptyLiveForm);
  const [liveLogoUploading, setLiveLogoUploading] = useState(false);
  const [savingLiveChannel, setSavingLiveChannel] = useState(false);

  // Premiere Modal & Form states (Admin-only, always 100% FREE by default)
  const [isPremiereModalOpen, setIsPremiereModalOpen] = useState(false);
  const [editingPremiere, setEditingPremiere] = useState<Premiere | null>(null);
  const [premierePosterUploading, setPremierePosterUploading] = useState(false);
  const [premierePosterProgress, setPremierePosterProgress] = useState(0);
  const [premiereVideoUploading, setPremiereVideoUploading] = useState(false);
  const [premiereVideoProgress, setPremiereVideoProgress] = useState(0);
  const [savingPremiere, setSavingPremiere] = useState(false);

  const createEmptyPremiereForm = () => ({
    title: '',
    description: '',
    posterUrl: '',
    videoUrl: '',
    link480p: '',
    link720p: '',
    link1080p: '',
    downloadLink480p: '',
    downloadLink720p: '',
    downloadLink1080p: '',
    backupVideoUrl: '',
    vjName: 'VJ Junior',
    genre: 'Ugandan Hits',
    duration: '2h 00m',
    durationMinutes: 120,
    startTimeLocal: toDateTimeLocalValue(Date.now() + 2 * 60 * 60 * 1000),
    statusOverride: 'auto' as PremiereStatusMode,
  });

  const [premiereForm, setPremiereForm] = useState(createEmptyPremiereForm);

  // Debounced remote MP4 FastStart checks when pasting URLs in Admin Panel
  useEffect(() => {
    if (!isAddMovieModalOpen || addContentType !== 'movie' || videoUploading) return;
    const url =
      movieForm.videoUrl.trim() ||
      movieForm.link720p.trim() ||
      movieForm.link480p.trim() ||
      movieForm.link1080p.trim();
    if (!url || !/^https?:\/\//i.test(url)) {
      setMovieFastStart(null);
      return;
    }
    let cancelled = false;
    setMovieFastStart((prev) =>
      prev && prev.url === '__local__' && prev.result.isMp4
        ? prev
        : { url, result: { status: 'checking', isMp4: true, isFastStart: true, moovPosition: 'unknown' } }
    );
    const timer = setTimeout(async () => {
      const res = await checkRemoteMp4FastStart(url);
      if (cancelled) return;
      setMovieFastStart((prev) => {
        if (prev && prev.url === '__local__' && prev.result.isMp4 && res.status === 'unknown') {
          return prev;
        }
        return { url, result: res };
      });
    }, 500);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    movieForm.videoUrl,
    movieForm.link720p,
    movieForm.link480p,
    movieForm.link1080p,
    isAddMovieModalOpen,
    addContentType,
    videoUploading,
  ]);

  useEffect(() => {
    const isTvModalActive = isAddTVShowModalOpen || (isAddMovieModalOpen && addContentType === 'tv');
    if (!isTvModalActive || tvVideoUploading) return;
    const url =
      tvShowForm.videoUrl.trim() ||
      tvShowForm.link720p.trim() ||
      tvShowForm.link480p.trim() ||
      tvShowForm.link1080p.trim();
    if (!url || !/^https?:\/\//i.test(url)) {
      setTvFastStart(null);
      return;
    }
    let cancelled = false;
    setTvFastStart((prev) =>
      prev && prev.url === '__local__' && prev.result.isMp4
        ? prev
        : { url, result: { status: 'checking', isMp4: true, isFastStart: true, moovPosition: 'unknown' } }
    );
    const timer = setTimeout(async () => {
      const res = await checkRemoteMp4FastStart(url);
      if (cancelled) return;
      setTvFastStart((prev) => {
        if (prev && prev.url === '__local__' && prev.result.isMp4 && res.status === 'unknown') {
          return prev;
        }
        return { url, result: res };
      });
    }, 500);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    tvShowForm.videoUrl,
    tvShowForm.link720p,
    tvShowForm.link480p,
    tvShowForm.link1080p,
    isAddTVShowModalOpen,
    isAddMovieModalOpen,
    addContentType,
    tvVideoUploading,
  ]);

  useEffect(() => {
    if (!isAddMovieModalOpen || addContentType !== 'music' || musicVideoUploading) return;
    const url =
      musicForm.videoUrl.trim() ||
      musicForm.link720p.trim() ||
      musicForm.link480p.trim() ||
      musicForm.link1080p.trim();
    if (!url || !/^https?:\/\//i.test(url)) {
      setMusicFastStart(null);
      return;
    }
    let cancelled = false;
    setMusicFastStart((prev) =>
      prev && prev.url === '__local__' && prev.result.isMp4
        ? prev
        : { url, result: { status: 'checking', isMp4: true, isFastStart: true, moovPosition: 'unknown' } }
    );
    const timer = setTimeout(async () => {
      const res = await checkRemoteMp4FastStart(url);
      if (cancelled) return;
      setMusicFastStart((prev) => {
        if (prev && prev.url === '__local__' && prev.result.isMp4 && res.status === 'unknown') {
          return prev;
        }
        return { url, result: res };
      });
    }, 500);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    musicForm.videoUrl,
    musicForm.link720p,
    musicForm.link480p,
    musicForm.link1080p,
    isAddMovieModalOpen,
    addContentType,
    musicVideoUploading,
  ]);

  useEffect(() => {
    if (!isPremiereModalOpen || premiereVideoUploading) return;
    const url =
      premiereForm.videoUrl.trim() ||
      premiereForm.link720p.trim() ||
      premiereForm.link480p.trim() ||
      premiereForm.link1080p.trim();
    if (!url || !/^https?:\/\//i.test(url)) {
      setPremiereFastStart(null);
      return;
    }
    let cancelled = false;
    setPremiereFastStart((prev) =>
      prev && prev.url === '__local__' && prev.result.isMp4
        ? prev
        : { url, result: { status: 'checking', isMp4: true, isFastStart: true, moovPosition: 'unknown' } }
    );
    const timer = setTimeout(async () => {
      const res = await checkRemoteMp4FastStart(url);
      if (cancelled) return;
      setPremiereFastStart((prev) => {
        if (prev && prev.url === '__local__' && prev.result.isMp4 && res.status === 'unknown') {
          return prev;
        }
        return { url, result: res };
      });
    }, 500);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    premiereForm.videoUrl,
    premiereForm.link720p,
    premiereForm.link480p,
    premiereForm.link1080p,
    isPremiereModalOpen,
    premiereVideoUploading,
  ]);

  const handleAdminLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthSubmitting(true);
    const res = isPosterPortal
      ? await loginPosterWithEmail(adminEmail, adminPassword)
      : await loginAdminWithEmail(adminEmail, adminPassword);
    setAuthSubmitting(false);
    if (!res.success && res.error) {
      setAuthError(res.error);
    } else {
      setAdminPassword('');
    }
  };

  // Show loading while checking Firebase Auth state
  if (adminAuthLoading) {
    return (
      <div className={isPosterPortal ? 'min-h-screen flex items-center justify-center px-4' : 'max-w-md mx-auto px-4 py-24 text-center'}>
        <div className="p-8 rounded-3xl bg-[#121218] border border-white/10 shadow-2xl space-y-4 text-center w-full max-w-md">
          <Loader2 className="w-8 h-8 mx-auto text-[#E50914] animate-spin" />
          <p className="text-xs text-gray-400">
            {isPosterPortal ? 'Verifying Poster session...' : 'Verifying Firebase Admin session...'}
          </p>
        </div>
      </div>
    );
  }

  // Dedicated /poster Login Page (ONLY invited Posters — NO Sign Up / NO Create Account / NO viewer movies)
  if (isPosterPortal && (!isAdminAuthenticated || adminRole !== 'Poster')) {
    return (
      <div className="min-h-screen bg-[#070709] flex items-center justify-center px-4 py-12">
        <div className="w-full max-w-md space-y-6">
          {/* MovieKart UG Brand Header */}
          <div className="text-center space-y-2">
            <div className="inline-flex items-center justify-center gap-2.5">
              <span className="w-10 h-10 rounded-xl bg-[#E50914] flex items-center justify-center shadow-lg shadow-red-600/30">
                <Film className="w-5 h-5 text-white" />
              </span>
              <span className="text-2xl font-black tracking-tight text-white font-['Outfit']">
                Movie<span className="text-[#E50914]">Kart</span>{' '}
                <span className="text-xs font-extrabold text-gray-400 align-top">UG</span>
              </span>
            </div>
          </div>

          <div className="p-7 sm:p-8 rounded-3xl bg-[#111116] border border-white/10 shadow-2xl space-y-6">
            <div className="text-center space-y-2">
              <div className="w-14 h-14 mx-auto rounded-2xl bg-[#E50914]/15 border border-[#E50914]/30 text-[#E50914] flex items-center justify-center">
                <Lock className="w-7 h-7" />
              </div>
              <h1 className="text-2xl font-extrabold text-white font-['Outfit']">
                Poster Login
              </h1>
              <p className="text-xs text-gray-400">
                Sign in with your invited Poster email &amp; password.
              </p>
            </div>

            <form onSubmit={handleAdminLoginSubmit} className="space-y-4 text-xs">
              <div>
                <label className="block text-gray-300 font-semibold mb-1.5">Email</label>
                <div className="relative">
                  <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                  <input
                    type="email"
                    required
                    value={adminEmail}
                    onChange={(e) => setAdminEmail(e.target.value)}
                    placeholder="poster@moviekart.ug"
                    autoFocus
                    className="w-full bg-black/70 border border-white/15 rounded-xl pl-10 pr-3.5 py-2.5 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-[#E50914]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-gray-300 font-semibold mb-1.5">Password</label>
                <div className="relative">
                  <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                  <input
                    type={showAdminPassword ? 'text' : 'password'}
                    required
                    value={adminPassword}
                    onChange={(e) => setAdminPassword(e.target.value)}
                    placeholder="Enter your password"
                    className="w-full bg-black/70 border border-white/15 rounded-xl pl-10 pr-10 py-2.5 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-[#E50914]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowAdminPassword(!showAdminPassword)}
                    aria-label={showAdminPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-3.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-white cursor-pointer"
                  >
                    {showAdminPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {authError && (
                <div className="flex items-start gap-2 p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-400 text-xs text-left">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{authError}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={authSubmitting}
                className="w-full py-3 bg-[#E50914] hover:bg-red-700 disabled:opacity-60 text-white font-bold text-sm rounded-xl transition-all shadow-lg shadow-red-600/30 flex items-center justify-center gap-2 cursor-pointer"
              >
                {authSubmitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Logging in...</span>
                  </>
                ) : (
                  <span>Login as Poster</span>
                )}
              </button>
            </form>
          </div>
        </div>
      </div>
    );
  }

  // Firebase Email/Password Admin Login Gate (/admin)
  if (!isAdminAuthenticated) {
    return (
      <div className="max-w-md mx-auto px-4 py-14">
        <div className="p-7 sm:p-8 rounded-3xl bg-[#111116] border border-white/10 shadow-2xl space-y-6">
          <div className="text-center space-y-2">
            <div className="w-16 h-16 mx-auto rounded-2xl bg-[#E50914]/15 border border-[#E50914]/30 text-[#E50914] flex items-center justify-center">
              <Lock className="w-8 h-8" />
            </div>
            <h1 className="text-2xl font-extrabold text-white font-['Outfit']">
              Admin &amp; Team Portal
            </h1>
            <p className="text-xs text-gray-400">
              Sign in with your Admin or invited Poster email &amp; password to manage MovieKart UG.
            </p>
          </div>

          <form onSubmit={handleAdminLoginSubmit} className="space-y-4 text-xs">
            <div>
              <label className="block text-gray-300 font-semibold mb-1.5">Email Address</label>
              <div className="relative">
                <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                <input
                  type="email"
                  required
                  value={adminEmail}
                  onChange={(e) => setAdminEmail(e.target.value)}
                  placeholder="admin@moviekart.ug"
                  autoFocus
                  className="w-full bg-black/70 border border-white/15 rounded-xl pl-10 pr-3.5 py-2.5 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-[#E50914]"
                />
              </div>
            </div>

            <div>
              <label className="block text-gray-300 font-semibold mb-1.5">Password</label>
              <div className="relative">
                <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                <input
                  type={showAdminPassword ? 'text' : 'password'}
                  required
                  value={adminPassword}
                  onChange={(e) => setAdminPassword(e.target.value)}
                  placeholder="Enter admin password"
                  className="w-full bg-black/70 border border-white/15 rounded-xl pl-10 pr-10 py-2.5 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-[#E50914]"
                />
                <button
                  type="button"
                  onClick={() => setShowAdminPassword(!showAdminPassword)}
                  className="absolute right-3.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-white cursor-pointer"
                >
                  {showAdminPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {authError && (
              <div className="flex items-start gap-2 p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-400 text-xs text-left">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{authError}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={authSubmitting}
              className="w-full py-3 bg-[#E50914] hover:bg-red-700 disabled:opacity-60 text-white font-bold text-sm rounded-xl transition-all shadow-lg shadow-red-600/30 flex items-center justify-center gap-2 cursor-pointer"
            >
              {authSubmitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Signing in...</span>
                </>
              ) : (
                <span>Sign In to Admin Dashboard</span>
              )}
            </button>

            <div className="text-center pt-1">
              <button
                type="button"
                onClick={() => setActiveTab('home')}
                className="inline-flex items-center justify-center gap-1.5 text-xs text-gray-400 hover:text-white transition-colors cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Return to Home</span>
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  // Firebase Storage Handlers for Movie Modal
  const handlePosterFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setPosterUploading(true);
    setPosterUploadProgress(0);
    try {
      const downloadUrl = await uploadFileToStorage(file, 'posters', (percent) => {
        setPosterUploadProgress(percent);
      });
      setMovieForm((prev) => ({
        ...prev,
        posterUrl: downloadUrl,
        backdropUrl: prev.backdropUrl || downloadUrl
      }));
      showToast('Poster uploaded to Firebase Storage!');
    } catch (err) {
      console.error('Poster upload failed:', err);
      showToast('Poster upload failed. Check Firebase Storage rules.');
    } finally {
      setPosterUploading(false);
    }
  };

  const handleVideoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const pickedMkv = isMkvFile(file);
    void checkLocalVideoFileFastStart(file).then((fastStartRes) => {
      setMovieFastStart({ url: '__local__', result: fastStartRes });
      if (fastStartRes.isMkv || pickedMkv) {
        showToast(MKV_UPLOAD_WARNING);
      } else if (fastStartRes.status === 'slow_moov_end') {
        showToast('Warning: This MP4 will load slow - re-export with FastStart / Web Optimized');
      } else if (fastStartRes.codec === 'hevc') {
        showToast('Codec: HEVC/H.265 = May not play on phones (H.264 recommended)');
      }
    });
    setVideoUploading(true);
    setVideoUploadProgress(0);
    setVideoUploadStatusText('Starting upload...');
    try {
      const fileSizeMb = Math.max(1, Math.round(file.size / (1024 * 1024)));
      const downloadUrl = await uploadFileToStorage(file, 'videos', (percent, transferredMb, totalMb) => {
        setVideoUploadProgress(percent);
        setVideoUploadStatusText(`${transferredMb} MB / ${totalMb} MB (${percent}%)`);
      });
      setMovieForm((prev) => ({
        ...prev,
        videoUrl: downloadUrl,
        fileSizeMb
      }));
      showToast('Video uploaded to Firebase Storage!');
    } catch (err) {
      console.error('Video upload failed:', err);
      showToast('Video upload failed. Check Firebase Storage rules.');
    } finally {
      setVideoUploading(false);
    }
  };

  // Firebase Storage Handlers for TV Show Modal
  const handleTVPosterUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setTvPosterUploading(true);
    setTvPosterProgress(0);
    try {
      const url = await uploadFileToStorage(file, 'posters', (p) => setTvPosterProgress(p));
      setTvShowForm((prev) => ({ ...prev, poster: url }));
      showToast('TV poster uploaded to Firebase Storage!');
    } catch (err) {
      console.error('TV poster upload failed:', err);
      showToast('TV poster upload failed.');
    } finally {
      setTvPosterUploading(false);
    }
  };

  const handleTVVideoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const pickedMkv = isMkvFile(file);
    void checkLocalVideoFileFastStart(file).then((fastStartRes) => {
      setTvFastStart({ url: '__local__', result: fastStartRes });
      if (fastStartRes.isMkv || pickedMkv) {
        showToast(MKV_UPLOAD_WARNING);
      } else if (fastStartRes.status === 'slow_moov_end') {
        showToast('Warning: This MP4 will load slow - re-export with FastStart / Web Optimized');
      } else if (fastStartRes.codec === 'hevc') {
        showToast('Codec: HEVC/H.265 = May not play on phones (H.264 recommended)');
      }
    });
    setTvVideoUploading(true);
    setTvVideoProgress(0);
    try {
      const url = await uploadFileToStorage(file, 'videos', (p) => setTvVideoProgress(p));
      setTvShowForm((prev) => ({ ...prev, videoUrl: url }));
      showToast('Episode video uploaded to Firebase Storage!');
    } catch (err) {
      console.error('Episode video upload failed:', err);
      showToast('Episode video upload failed.');
    } finally {
      setTvVideoUploading(false);
    }
  };

  const openAddContentModal = (initialType: 'movie' | 'tv' | 'music' = 'movie') => {
    setEditingMovie(null);
    setEditingTVShow(null);
    setEditingEpisodeKey('__new__');
    setEditingMusicVideo(null);
    setMovieForm(emptyMovieForm);
    setTvShowForm(emptyTvShowForm);
    setQueuedEpisodes([]);
    setMusicForm(emptyMusicForm);
    setMovieFieldErrors({});
    setTvFieldErrors({});
    setMovieSaveError('');
    setTvSaveError('');
    setShowMovieExtras(false);
    setTvModalMode('single');
    setAddContentType(initialType);
    setIsAddMovieModalOpen(true);
  };

  const countBannerMoviesExcluding = (excludeId?: string) => {
    return movies.filter(
      (m) => m.id !== excludeId && Boolean(m.showInBanner)
    ).length;
  };

  const handleOpenAddTVShow = (prefillShow?: TVShow, initialMode: 'single' | 'bulk' = 'single') => {
    setEditingTVShow(prefillShow && initialMode === 'bulk' ? prefillShow : null);
    setEditingEpisodeKey('__new__');
    setTvModalMode(initialMode);
    setTvFieldErrors({});
    setTvSaveError('');
    if (prefillShow) {
      const lastSeason = prefillShow.seasons?.[prefillShow.seasons.length - 1];
      setTvShowForm({
        ...emptyTvShowForm,
        title: prefillShow.title,
        poster: prefillShow.poster || prefillShow.posterUrl || '',
        year: prefillShow.year || new Date().getFullYear(),
        seasonNumber: prefillShow.seasons.length || 1,
        episodeNumber: (lastSeason?.episodes.length || 0) + 1,
        trailerUrl: prefillShow.trailerUrl || '',
        synopsis: prefillShow.description || prefillShow.synopsis || '',
        language: prefillShow.language || 'VJ Luganda',
        englishGenre: prefillShow.englishGenre || 'Action',
        vjName: prefillShow.vjName || prefillShow.vjTracks?.[0]?.name || 'VJ Junior',
      });
    } else {
      setTvShowForm(emptyTvShowForm);
    }
    setQueuedEpisodes([]);
    setIsAddTVShowModalOpen(true);
  };

  const handleOpenEditTVShow = (show: TVShow, seasonNum?: number, ep?: Episode) => {
    const firstSeason = show.seasons?.[0];
    const targetSeasonNum = seasonNum ?? firstSeason?.seasonNumber ?? 1;
    const targetSeason = show.seasons.find((s) => s.seasonNumber === targetSeasonNum) || firstSeason;
    const targetEp = ep || targetSeason?.episodes?.[0];
    setEditingTVShow(show);
    setEditingEpisodeKey(targetEp ? `${targetSeasonNum}:${targetEp.episodeNumber}` : '__new__');
    setTvModalMode('single');
    setTvFieldErrors({});
    setTvSaveError('');

    const fallbackUrl = targetEp?.videoUrl || '';
    const ep480 = targetEp?.qualities?.['480p'] || targetEp?.link480p || '';
    const ep720 = targetEp?.qualities?.['720p'] || targetEp?.link720p || '';
    const ep1080 = targetEp?.qualities?.['1080p'] || targetEp?.link1080p || '';
    const epMkv = targetEp?.downloadMkvUrl || targetEp?.downloadLink720p || targetEp?.downloadLink480p || targetEp?.downloadLink1080p || '';
    const hasAnyExplicit = Boolean(ep480 || ep720 || ep1080 || epMkv);

    setTvShowForm({
      title: show.title,
      poster: show.poster || show.posterUrl || '',
      year: show.year || new Date().getFullYear(),
      seasonNumber: targetSeasonNum,
      episodeNumber: targetEp?.episodeNumber ?? ((targetSeason?.episodes.length || 0) + 1),
      episodeTitle: targetEp?.title || '',
      videoUrl: targetEp?.videoUrl || '',
      link480p: hasAnyExplicit ? ep480 : fallbackUrl,
      link720p: hasAnyExplicit ? ep720 : fallbackUrl,
      link1080p: hasAnyExplicit ? ep1080 : fallbackUrl,
      downloadMkvUrl: hasAnyExplicit ? epMkv : fallbackUrl,
      downloadLink480p: targetEp?.downloadLink480p || '',
      downloadLink720p: targetEp?.downloadLink720p || (hasAnyExplicit ? epMkv : fallbackUrl),
      downloadLink1080p: targetEp?.downloadLink1080p || '',
      backupVideoUrl: targetEp?.backupVideoUrl || '',
      trailerUrl: show.trailerUrl || '',
      duration: targetEp?.duration || '42m',
      synopsis: targetEp?.synopsis || show.description || show.synopsis || '',
      language: show.language || 'VJ Luganda',
      englishGenre: show.englishGenre || 'Action',
      vjName:
        show.language === 'English Original'
          ? 'VJ Junior'
          : show.vjName || show.vjTracks?.[0]?.name || 'VJ Junior',
    });
    setQueuedEpisodes([]);
    setIsAddTVShowModalOpen(true);
  };

  const handleOpenEditMovie = (movie: Movie) => {
    setEditingMusicVideo(null);
    setEditingTVShow(null);
    setEditingMovie(movie);
    setMovieFieldErrors({});
    setMovieSaveError('');
    setShowMovieExtras(false);
    setAddContentType('movie');

    const q480 = movie.qualities?.['480p'] || movie.link480p || '';
    const q720 = movie.qualities?.['720p'] || movie.link720p || (!movie.link480p && !movie.link1080p ? movie.videoUrl || '' : '');
    const q1080 = movie.qualities?.['1080p'] || movie.link1080p || '';
    const mkvDl =
      movie.downloadMkvUrl ||
      movie.downloadLink720p ||
      movie.downloadLink480p ||
      movie.downloadLink1080p ||
      '';

    setMovieForm({
      title: movie.title,
      genre: movie.genre,
      year: movie.year,
      duration: movie.duration,
      rating: movie.rating || 0,
      ageRating: movie.ageRating,
      quality: movie.quality,
      posterUrl: movie.poster || movie.posterUrl,
      backdropUrl: movie.backdropUrl,
      description: movie.description || movie.synopsis || '',
      director: movie.director,
      cast: movie.cast.join(', '),
      videoUrl: movie.videoUrl,
      link480p: q480,
      link720p: q720,
      link1080p: q1080,
      downloadMkvUrl: mkvDl,
      downloadLink480p: movie.downloadLink480p || '',
      downloadLink720p: movie.downloadLink720p || mkvDl,
      downloadLink1080p: movie.downloadLink1080p || '',
      backupVideoUrl: movie.backupVideoUrl || '',
      trailerUrl: movie.trailerUrl || '',
      fileSizeMb: movie.fileSizeMb,
      isTrending: !!movie.isTrending,
      isFeatured: !!movie.isFeatured,
      isUgandanExclusive: !!movie.isUgandanExclusive,
      showInBanner: Boolean(movie.showInBanner),
      language:
        movie.language === 'English Original' ? 'English Original' : 'VJ Luganda',
      englishGenre: movie.englishGenre || 'Action',
      vjName: movie.vjTracks?.[0]?.name || 'VJ Junior',
      vjLanguage: movie.vjTracks?.[0]?.language || 'Luganda'
    });
    setIsAddMovieModalOpen(true);
  };

  const handleOpenEditMusicVideo = (video: MusicVideo) => {
    setEditingMovie(null);
    setEditingMusicVideo(video);
    setAddContentType('music');
    setMusicForm({
      title: video.title,
      artist: video.artist,
      thumbnailUrl: video.thumbnailUrl,
      videoUrl: video.videoUrl,
      link480p: video.link480p || '',
      link720p: video.link720p || '',
      link1080p: video.link1080p || '',
      downloadLink480p: video.downloadLink480p || '',
      downloadLink720p: video.downloadLink720p || '',
      downloadLink1080p: video.downloadLink1080p || '',
      backupVideoUrl: video.backupVideoUrl || '',
      category: video.category,
      duration: video.duration || '3:30'
    });
    setIsAddMovieModalOpen(true);
  };

  const handleOpenAddPremiere = () => {
    setEditingPremiere(null);
    setPremiereForm(createEmptyPremiereForm());
    setIsPremiereModalOpen(true);
  };

  const handleOpenEditPremiere = (premiere: Premiere) => {
    setEditingPremiere(premiere);
    setPremiereForm({
      title: premiere.title,
      description: premiere.description || '',
      posterUrl: premiere.posterUrl || '',
      videoUrl: premiere.videoUrl || '',
      link480p: premiere.link480p || '',
      link720p: premiere.link720p || '',
      link1080p: premiere.link1080p || '',
      downloadLink480p: premiere.downloadLink480p || '',
      downloadLink720p: premiere.downloadLink720p || '',
      downloadLink1080p: premiere.downloadLink1080p || '',
      backupVideoUrl: premiere.backupVideoUrl || '',
      vjName: premiere.vjName || '',
      genre: premiere.genre || 'Ugandan Hits',
      duration: premiere.duration || '2h 00m',
      durationMinutes: premiere.durationMinutes || 120,
      startTimeLocal: toDateTimeLocalValue(premiere.startTime),
      statusOverride: premiere.statusOverride || 'auto',
    });
    setIsPremiereModalOpen(true);
  };

  const handlePremierePosterUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setPremierePosterUploading(true);
    setPremierePosterProgress(0);
    try {
      const url = await uploadFileToStorage(file, 'posters', (p) => setPremierePosterProgress(Math.round(p)));
      setPremiereForm((prev) => ({ ...prev, posterUrl: url }));
      showToast('Premiere poster uploaded!');
    } catch {
      showToast('Premiere poster upload failed. Paste a poster URL instead.');
    } finally {
      setPremierePosterUploading(false);
    }
  };

  const handlePremiereVideoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const pickedMkv = isMkvFile(file);
    void checkLocalVideoFileFastStart(file).then((fastStartRes) => {
      setPremiereFastStart({ url: '__local__', result: fastStartRes });
      if (fastStartRes.isMkv || pickedMkv) {
        showToast(MKV_UPLOAD_WARNING);
      } else if (fastStartRes.status === 'slow_moov_end') {
        showToast('Warning: This MP4 will load slow - re-export with FastStart / Web Optimized');
      } else if (fastStartRes.codec === 'hevc') {
        showToast('Codec: HEVC/H.265 = May not play on phones (H.264 recommended)');
      }
    });
    setPremiereVideoUploading(true);
    setPremiereVideoProgress(0);
    try {
      const url = await uploadFileToStorage(file, 'videos', (p) => setPremiereVideoProgress(Math.round(p)));
      setPremiereForm((prev) => ({ ...prev, videoUrl: url }));
      showToast('Premiere video uploaded!');
    } catch {
      showToast('Premiere video upload failed. Paste a video URL instead.');
    } finally {
      setPremiereVideoUploading(false);
    }
  };

  const handleSavePremiere = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!premiereForm.title.trim()) {
      showToast('Please enter a Premiere title.');
      return;
    }
    const resolvedPremiereVideoUrl =
      premiereForm.videoUrl.trim() ||
      premiereForm.link720p.trim() ||
      premiereForm.link480p.trim() ||
      premiereForm.link1080p.trim() ||
      premiereForm.downloadLink720p.trim() ||
      premiereForm.downloadLink480p.trim() ||
      premiereForm.downloadLink1080p.trim();
    if (
      (premiereForm.statusOverride === 'live' || premiereForm.statusOverride === 'past') &&
      !resolvedPremiereVideoUrl
    ) {
      showToast('Please add a Video URL for a Live or Past premiere.');
      return;
    }

    const parsedStart = Date.parse(premiereForm.startTimeLocal);
    const startTime = Number.isNaN(parsedStart) ? Date.now() : parsedStart;
    const durationMinutes = Math.max(15, Number(premiereForm.durationMinutes) || 120);

    setSavingPremiere(true);
    try {
      if (editingPremiere) {
        await updatePremiere({
          ...editingPremiere,
          title: premiereForm.title.trim(),
          description: premiereForm.description.trim(),
          posterUrl: premiereForm.posterUrl.trim(),
          backdropUrl: premiereForm.posterUrl.trim(),
          videoUrl: resolvedPremiereVideoUrl,
          link480p: premiereForm.link480p.trim(),
          link720p: premiereForm.link720p.trim(),
          link1080p: premiereForm.link1080p.trim(),
          downloadLink480p: premiereForm.downloadLink480p.trim(),
          downloadLink720p: premiereForm.downloadLink720p.trim(),
          downloadLink1080p: premiereForm.downloadLink1080p.trim(),
          backupVideoUrl: premiereForm.backupVideoUrl.trim(),
          vjName: premiereForm.vjName.trim(),
          genre: premiereForm.genre.trim(),
          duration: premiereForm.duration.trim(),
          durationMinutes,
          startTime,
          statusOverride: premiereForm.statusOverride,
          isFree: true,
        });
      } else {
        await addPremiere({
          title: premiereForm.title.trim(),
          description: premiereForm.description.trim(),
          posterUrl: premiereForm.posterUrl.trim(),
          backdropUrl: premiereForm.posterUrl.trim(),
          videoUrl: resolvedPremiereVideoUrl,
          link480p: premiereForm.link480p.trim(),
          link720p: premiereForm.link720p.trim(),
          link1080p: premiereForm.link1080p.trim(),
          downloadLink480p: premiereForm.downloadLink480p.trim(),
          downloadLink720p: premiereForm.downloadLink720p.trim(),
          downloadLink1080p: premiereForm.downloadLink1080p.trim(),
          backupVideoUrl: premiereForm.backupVideoUrl.trim(),
          vjName: premiereForm.vjName.trim(),
          genre: premiereForm.genre.trim(),
          duration: premiereForm.duration.trim(),
          durationMinutes,
          startTime,
          statusOverride: premiereForm.statusOverride,
        });
      }
      setIsPremiereModalOpen(false);
      setEditingPremiere(null);
      setActiveAdminTab('premieres');
    } catch {
      // Error toast already shown in context
    } finally {
      setSavingPremiere(false);
    }
  };

  const handleMusicThumbFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setMusicThumbUploading(true);
    setMusicThumbProgress(0);
    try {
      const downloadUrl = await uploadFileToStorage(file, 'posters', (pct) => {
        setMusicThumbProgress(Math.round(pct));
      });
      setMusicForm((prev) => ({ ...prev, thumbnailUrl: downloadUrl }));
      showToast('Music thumbnail uploaded!');
    } catch {
      showToast('Thumbnail upload failed. Paste a direct image URL instead.');
    } finally {
      setMusicThumbUploading(false);
    }
  };

  const handleMusicVideoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const pickedMkv = isMkvFile(file);
    void checkLocalVideoFileFastStart(file).then((fastStartRes) => {
      setMusicFastStart({ url: '__local__', result: fastStartRes });
      if (fastStartRes.isMkv || pickedMkv) {
        showToast(MKV_UPLOAD_WARNING);
      } else if (fastStartRes.status === 'slow_moov_end') {
        showToast('Warning: This MP4 will load slow - re-export with FastStart / Web Optimized');
      } else if (fastStartRes.codec === 'hevc') {
        showToast('Codec: HEVC/H.265 = May not play on phones (H.264 recommended)');
      }
    });
    setMusicVideoUploading(true);
    setMusicVideoProgress(0);
    try {
      const downloadUrl = await uploadFileToStorage(file, 'videos', (pct) => {
        setMusicVideoProgress(Math.round(pct));
      });
      setMusicForm((prev) => ({ ...prev, videoUrl: downloadUrl }));
      showToast('Music video uploaded!');
    } catch {
      showToast('Video upload failed. Paste a direct Video URL or Drive link instead.');
    } finally {
      setMusicVideoUploading(false);
    }
  };

  const handleSaveMusicVideo = async (e: React.FormEvent) => {
    e.preventDefault();
    const resolvedMusicVideoUrl =
      musicForm.videoUrl.trim() ||
      musicForm.link720p.trim() ||
      musicForm.link480p.trim() ||
      musicForm.link1080p.trim() ||
      musicForm.downloadLink720p.trim() ||
      musicForm.downloadLink480p.trim() ||
      musicForm.downloadLink1080p.trim();
    if (!musicForm.title.trim() || !musicForm.artist.trim() || !resolvedMusicVideoUrl) {
      showToast('Please enter Song Title, Artist Name, and Video URL.');
      return;
    }

    setSavingMusicVideo(true);
    try {
      if (editingMusicVideo) {
        await updateMusicVideo({
          ...editingMusicVideo,
          title: musicForm.title.trim(),
          artist: musicForm.artist.trim(),
          thumbnailUrl: musicForm.thumbnailUrl.trim(),
          videoUrl: resolvedMusicVideoUrl,
          link480p: musicForm.link480p.trim(),
          link720p: musicForm.link720p.trim(),
          link1080p: musicForm.link1080p.trim(),
          downloadLink480p: musicForm.downloadLink480p.trim(),
          downloadLink720p: musicForm.downloadLink720p.trim(),
          downloadLink1080p: musicForm.downloadLink1080p.trim(),
          backupVideoUrl: musicForm.backupVideoUrl.trim(),
          category: musicForm.category,
          duration: musicForm.duration.trim() || '3:30'
        });
      } else {
        await addMusicVideo({
          title: musicForm.title.trim(),
          artist: musicForm.artist.trim(),
          thumbnailUrl: musicForm.thumbnailUrl.trim(),
          videoUrl: resolvedMusicVideoUrl,
          link480p: musicForm.link480p.trim(),
          link720p: musicForm.link720p.trim(),
          link1080p: musicForm.link1080p.trim(),
          downloadLink480p: musicForm.downloadLink480p.trim(),
          downloadLink720p: musicForm.downloadLink720p.trim(),
          downloadLink1080p: musicForm.downloadLink1080p.trim(),
          backupVideoUrl: musicForm.backupVideoUrl.trim(),
          category: musicForm.category,
          duration: musicForm.duration.trim() || '3:30'
        });
      }

      setIsAddMovieModalOpen(false);
      setEditingMusicVideo(null);
      setMusicForm(emptyMusicForm);
      if (!isPoster) {
        setActiveAdminTab('music');
      }
    } catch {
      // Toast handled in context
    } finally {
      setSavingMusicVideo(false);
    }
  };

  const handleSaveMovie = async (e: React.FormEvent) => {
    e.preventDefault();
    setMovieSaveError('');

    const l480 = movieForm.link480p.trim();
    const l720 = movieForm.link720p.trim();
    const l1080 = movieForm.link1080p.trim();
    const dlMkv = movieForm.downloadMkvUrl.trim();
    const primaryStream = l720 || l480 || l1080 || movieForm.videoUrl.trim();

    const errors: Record<string, boolean> = {};
    if (!movieForm.title.trim()) errors.title = true;
    if (!movieForm.posterUrl.trim()) errors.posterUrl = true;
    if (!Number.isFinite(Number(movieForm.year)) || Number(movieForm.year) < 1900) errors.year = true;
    if (!movieForm.description.trim()) errors.description = true;
    if (!primaryStream && !dlMkv) errors.streams = true;

    setMovieFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      const msg = 'Please fill all required fields highlighted in red before saving.';
      setMovieSaveError(msg);
      showToast(msg);
      return;
    }

    setSavingMovie(true);
    const isEnglishOriginal = movieForm.language === 'English Original';
    const vjTrack = {
      id: `vj_${Date.now()}`,
      name: isEnglishOriginal ? 'Original English' : movieForm.vjName,
      language: isEnglishOriginal ? 'English' : movieForm.vjLanguage,
      isDefault: true,
      commentaryQuotes: [
        isEnglishOriginal ? 'Original Hollywood Audio' : 'MovieKart UG Exclusive Stream',
      ],
    };

    try {
      const payload = {
        title: movieForm.title.trim(),
        genre: movieForm.genre,
        year: Number(movieForm.year),
        duration: movieForm.duration.trim() || '1h 45m',
        rating: Number(movieForm.rating || 0),
        ageRating: movieForm.ageRating,
        quality: movieForm.quality,
        poster: movieForm.posterUrl.trim(),
        posterUrl: movieForm.posterUrl.trim(),
        backdropUrl: (movieForm.backdropUrl || movieForm.posterUrl).trim(),
        description: movieForm.description.trim(),
        synopsis: movieForm.description.trim(),
        director: movieForm.director.trim(),
        cast: movieForm.cast
          .split(',')
          .map((c) => c.trim())
          .filter(Boolean),
        videoUrl: primaryStream || dlMkv,
        qualities: {
          '480p': l480,
          '720p': l720,
          '1080p': l1080,
        },
        link480p: l480,
        link720p: l720,
        link1080p: l1080,
        downloadMkvUrl: dlMkv,
        downloadLink480p: movieForm.downloadLink480p.trim(),
        downloadLink720p: dlMkv || movieForm.downloadLink720p.trim(),
        downloadLink1080p: movieForm.downloadLink1080p.trim(),
        backupVideoUrl: movieForm.backupVideoUrl.trim(),
        trailerUrl: movieForm.trailerUrl.trim(),
        fileSizeMb: Number(movieForm.fileSizeMb || 450),
        isTrending: movieForm.isTrending,
        isFeatured: movieForm.isFeatured,
        isUgandanExclusive: movieForm.isUgandanExclusive,
        showInBanner: movieForm.showInBanner,
        language: movieForm.language,
        englishGenre: isEnglishOriginal ? movieForm.englishGenre : undefined,
        vjTracks: [vjTrack]
      };

      if (editingMovie) {
        await updateMovie({
          ...editingMovie,
          ...payload,
        });
      } else {
        await addMovie(payload);
      }

      setIsAddMovieModalOpen(false);
      setEditingMovie(null);
      setMovieFieldErrors({});
      setMovieSaveError('');
      setMovieForm(emptyMovieForm);
    } catch (err) {
      const realError = formatRealError(err);
      setMovieSaveError(realError);
      showToast(realError);
    } finally {
      setSavingMovie(false);
    }
  };

  const activeBulkTargetShow =
    editingTVShow ||
    tvShows.find(
      (s) => s.title.trim().toLowerCase() === tvShowForm.title.trim().toLowerCase()
    ) ||
    null;

  const handleBulkSaveEpisodes = async (params: {
    seasonNumber: number;
    episodes: ParsedBulkEpisode[];
  }): Promise<number> => {
    setTvSaveError('');
    const title = (activeBulkTargetShow?.title || tvShowForm.title || '').trim();
    const poster = (
      tvShowForm.poster ||
      activeBulkTargetShow?.poster ||
      activeBulkTargetShow?.posterUrl ||
      ''
    ).trim();

    if (!title) {
      setTvFieldErrors((prev) => ({ ...prev, title: true }));
      const msg = 'TV Show Title is required before creating episodes.';
      setTvSaveError(msg);
      throw new Error(msg);
    }
    if (!activeBulkTargetShow && !poster) {
      setTvFieldErrors((prev) => ({ ...prev, poster: true }));
      const msg = 'Poster URL is required when creating a new TV Show.';
      setTvSaveError(msg);
      throw new Error(msg);
    }

    const res = await bulkAddEpisodesToShow({
      showId: activeBulkTargetShow?.id,
      showTitle: title,
      posterUrl: poster,
      year: Number(tvShowForm.year) || new Date().getFullYear(),
      description: tvShowForm.synopsis || activeBulkTargetShow?.description || '',
      trailerUrl: tvShowForm.trailerUrl || activeBulkTargetShow?.trailerUrl || '',
      language: tvShowForm.language,
      englishGenre: tvShowForm.englishGenre,
      vjName: tvShowForm.language === 'VJ Luganda' ? tvShowForm.vjName : undefined,
      seasonNumber: params.seasonNumber,
      episodes: params.episodes,
    });
    return res.count;
  };

  const handleBulkEditSingleEpisode = (seasonNum: number, ep: Episode) => {
    if (!activeBulkTargetShow) return;
    setIsAddMovieModalOpen(false);
    handleOpenEditTVShow(activeBulkTargetShow, seasonNum, ep);
  };

  const handleBulkUpdateEpisodeNumber = async (
    seasonNum: number,
    ep: Episode,
    newEpNum: number
  ) => {
    if (!activeBulkTargetShow) return;
    const cleanNum = Math.max(1, Math.floor(newEpNum));
    const nextSeasons = sortSeasonsAndEpisodes(
      activeBulkTargetShow.seasons.map((s) =>
        s.seasonNumber === seasonNum
          ? {
              ...s,
              episodes: s.episodes.map((item) => {
                const isMatch = ep.id
                  ? item.id === ep.id
                  : item.episodeNumber === ep.episodeNumber;
                if (!isMatch) return item;
                return {
                  ...item,
                  episodeNumber: cleanNum,
                  manualEpisodeNumber: cleanNum,
                };
              }),
            }
          : s
      )
    );
    await updateTVShow({ ...activeBulkTargetShow, seasons: nextSeasons });
  };

  const handleBulkDeleteSingleEpisode = async (seasonNum: number, ep: Episode) => {
    if (!activeBulkTargetShow) return;
    if (!window.confirm(`Delete Season ${seasonNum} Episode ${ep.episodeNumber} ("${ep.title}")?`)) {
      return;
    }
    const nextSeasons = activeBulkTargetShow.seasons
      .map((s) =>
        s.seasonNumber === seasonNum
          ? {
              ...s,
              episodes: s.episodes.filter(
                (item) => (ep.id ? item.id !== ep.id : item.episodeNumber !== ep.episodeNumber)
              ),
            }
          : s
      )
      .filter((s) => s.episodes.length > 0);
    await updateTVShow({ ...activeBulkTargetShow, seasons: sortSeasonsAndEpisodes(nextSeasons) });
  };

  const renderTVModeToggle = () => (
    <div className="grid grid-cols-2 gap-2 mb-4 p-1 rounded-xl bg-[#181822] border border-white/10">
      <button
        type="button"
        onClick={() => {
          setTvModalMode('single');
          setTvSaveError('');
        }}
        className={`py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
          tvModalMode === 'single'
            ? 'bg-[#E50914] text-white shadow-md shadow-red-600/20'
            : 'text-gray-300 hover:text-white hover:bg-white/5'
        }`}
      >
        <Plus className="w-3.5 h-3.5" />
        <span>Single Episode</span>
      </button>
      <button
        type="button"
        onClick={() => {
          setTvModalMode('bulk');
          setTvSaveError('');
        }}
        className={`py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
          tvModalMode === 'bulk'
            ? 'bg-amber-500 text-black shadow-md shadow-amber-500/20'
            : 'text-amber-300 hover:text-amber-200 hover:bg-amber-500/10'
        }`}
      >
        <Zap className="w-3.5 h-3.5" />
        <span>⚡ Bulk Add - All Episodes At Once</span>
      </button>
    </div>
  );

  const renderBulkTVSection = () => (
    <div className="space-y-3.5 text-xs">
      {tvSaveError && (
        <div className="p-3 rounded-xl bg-red-950/60 border border-red-500 text-red-200 text-xs font-semibold flex items-start gap-2">
          <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
          <span>{tvSaveError}</span>
        </div>
      )}

      {/* When adding to an existing show, hide single/metadata fields and show a slim confirmation bar */}
      {activeBulkTargetShow ? (
        <div className="px-3.5 py-2.5 rounded-xl bg-[#181822] border border-white/10 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Tv className="w-4 h-4 text-[#E50914] shrink-0" />
            <span className="font-bold text-white truncate">{activeBulkTargetShow.title}</span>
          </div>
          <span className="text-[11px] font-semibold text-emerald-400 tabular-nums shrink-0">
            {activeBulkTargetShow.totalEpisodesCount ??
              activeBulkTargetShow.seasons.reduce((acc, s) => acc + s.episodes.length, 0)}{' '}
            existing episodes
          </span>
        </div>
      ) : (
      <div className="p-3 rounded-xl bg-[#181822] border border-white/10 space-y-2.5">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <div className="sm:col-span-2">
            <label className="block text-gray-300 font-semibold mb-1">
              TV Show Title <span className="text-red-500">*</span>
            </label>
            <input
              type="text"
              value={tvShowForm.title}
              onChange={(e) => {
                setTvFieldErrors((prev) => ({ ...prev, title: false }));
                setTvShowForm({ ...tvShowForm, title: e.target.value });
              }}
              placeholder="e.g. Kampala Nights (or match existing show title)"
              className={`w-full bg-black/50 text-white p-2 rounded-lg border focus:outline-none ${
                tvFieldErrors.title
                  ? 'border-red-500 ring-1 ring-red-500 bg-red-950/20'
                  : 'border-white/10 focus:border-[#E50914]'
              }`}
            />
          </div>
          <div>
            <label className="block text-gray-300 font-semibold mb-1">Year</label>
            <input
              type="number"
              value={tvShowForm.year}
              onChange={(e) =>
                setTvShowForm({ ...tvShowForm, year: Number(e.target.value) })
              }
              className="w-full bg-black/50 text-white p-2 rounded-lg border border-white/10 focus:outline-none focus:border-[#E50914]"
            />
          </div>
        </div>

        <div>
          <label className="block text-gray-300 font-semibold mb-1">
            Poster URL <span className="text-red-500">*</span>
          </label>
          <input
            type="url"
            value={tvShowForm.poster}
            onChange={(e) => {
              setTvFieldErrors((prev) => ({ ...prev, poster: false }));
              setTvShowForm({ ...tvShowForm, poster: e.target.value });
            }}
            placeholder="https://... (required for new TV Show)"
            className={`w-full bg-black/50 text-white p-2 rounded-lg border focus:outline-none ${
              tvFieldErrors.poster
                ? 'border-red-500 ring-1 ring-red-500 bg-red-950/20'
                : 'border-white/10 focus:border-[#E50914]'
            }`}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div>
            <label className="block text-gray-300 font-semibold mb-1">
              Language <span className="text-red-500">*</span>
            </label>
            <div className="grid grid-cols-2 gap-1.5">
              {(['English Original', 'VJ Luganda'] as MovieLanguage[]).map((lang) => (
                <button
                  key={lang}
                  type="button"
                  onClick={() => setTvShowForm({ ...tvShowForm, language: lang })}
                  className={`py-1.5 px-2 rounded-lg text-[11px] font-bold border transition-all cursor-pointer ${
                    tvShowForm.language === lang
                      ? 'bg-[#E50914] text-white border-[#E50914]'
                      : 'bg-black/40 text-gray-300 border-white/10 hover:text-white'
                  }`}
                >
                  {lang}
                </button>
              ))}
            </div>
          </div>
          <div>
            <label className="block text-gray-300 font-semibold mb-1">Genre</label>
            <select
              value={tvShowForm.englishGenre}
              onChange={(e) =>
                setTvShowForm({
                  ...tvShowForm,
                  englishGenre: e.target.value as EnglishGenre,
                })
              }
              className="w-full bg-black/50 text-white p-1.5 rounded-lg border border-white/10 focus:outline-none focus:border-[#E50914] text-[11px] font-semibold"
            >
              {ENGLISH_GENRE_ROWS.map((row) => (
                <option key={row.value} value={row.value}>
                  {row.value}
                </option>
              ))}
            </select>
          </div>
          {tvShowForm.language === 'VJ Luganda' && (
            <div className="sm:col-span-2">
              <label className="block text-gray-300 font-semibold mb-1">
                VJ Name <span className="text-red-500">*</span>
              </label>
              <select
                value={tvShowForm.vjName}
                onChange={(e) => setTvShowForm({ ...tvShowForm, vjName: e.target.value })}
                className="w-full bg-black/50 text-white p-1.5 rounded-lg border border-white/10 focus:outline-none focus:border-[#E50914] text-[11px] font-semibold"
              >
                {NAMED_VJS.map((vj) => (
                  <option key={vj} value={vj}>
                    {vj}
                  </option>
                ))}
                <option value="Other VJs">Other VJs</option>
              </select>
            </div>
          )}
        </div>
      </div>
      )}

      <BulkAddEpisodesPanel
        existingShow={activeBulkTargetShow}
        showTitle={tvShowForm.title}
        posterUrl={tvShowForm.poster}
        onSaveBulk={handleBulkSaveEpisodes}
        onEditSingleEpisode={handleBulkEditSingleEpisode}
        onDeleteSingleEpisode={handleBulkDeleteSingleEpisode}
        onUpdateEpisodeNumber={handleBulkUpdateEpisodeNumber}
      />

      <div className="flex justify-end pt-2 border-t border-white/10">
        <button
          type="button"
          onClick={() => {
            setIsAddTVShowModalOpen(false);
            setIsAddMovieModalOpen(false);
            setEditingTVShow(null);
            setEditingEpisodeKey('__new__');
            setTvModalMode('single');
          }}
          className="px-5 py-2 bg-white/5 hover:bg-white/10 text-gray-200 rounded-xl font-semibold cursor-pointer"
        >
          Done / Close
        </button>
      </div>
    </div>
  );

  const handleSaveTVShow = async (e: React.FormEvent) => {
    e.preventDefault();
    setTvSaveError('');

    const l480 = tvShowForm.link480p.trim();
    const l720 = tvShowForm.link720p.trim();
    const l1080 = tvShowForm.link1080p.trim();
    const dlMkv = tvShowForm.downloadMkvUrl.trim();
    const primaryStream = l720 || l480 || l1080 || tvShowForm.videoUrl.trim();

    const hasQueued = queuedEpisodes.length > 0;
    const hasCurrentEp = Boolean(tvShowForm.episodeTitle.trim() && (primaryStream || dlMkv));
    const errors: Record<string, boolean> = {};
    if (!tvShowForm.title.trim()) errors.title = true;
    if (!tvShowForm.poster.trim()) errors.poster = true;
    if (!hasQueued || hasCurrentEp) {
      if (!Number.isFinite(Number(tvShowForm.seasonNumber)) || Number(tvShowForm.seasonNumber) < 1) {
        errors.seasonNumber = true;
      }
      if (!Number.isFinite(Number(tvShowForm.episodeNumber)) || Number(tvShowForm.episodeNumber) < 1) {
        errors.episodeNumber = true;
      }
      if (!tvShowForm.episodeTitle.trim()) errors.episodeTitle = true;
      if (!primaryStream && !dlMkv) errors.streams = true;
    }

    setTvFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      const msg = 'Please fill all required TV Show & Episode fields highlighted in red.';
      setTvSaveError(msg);
      showToast(msg);
      return;
    }

    setSavingTVShow(true);
    try {
      if (editingTVShow && editingEpisodeKey !== '__new__') {
        const [origSeasonStr, origEpStr] = editingEpisodeKey.split(':');
        const origSeasonNum = Number(origSeasonStr);
        const origEpNum = Number(origEpStr);
        const newSeasonNum = Number(tvShowForm.seasonNumber);
        const newEpNum = Number(tvShowForm.episodeNumber);

        const originalEp = editingTVShow.seasons
          .find((s) => s.seasonNumber === origSeasonNum)
          ?.episodes.find((ep) => ep.episodeNumber === origEpNum);
        const cleanNewEpNum = Math.max(1, Math.floor(newEpNum));

        const updatedEpisode: Episode = {
          id: originalEp?.id || `ep_${Date.now()}`,
          episodeNumber: cleanNewEpNum,
          manualEpisodeNumber: cleanNewEpNum,
          ...(originalEp?.sourceFilename ? { sourceFilename: originalEp.sourceFilename } : {}),
          title: tvShowForm.episodeTitle.trim(),
          duration: tvShowForm.duration.trim() || '42m',
          synopsis: tvShowForm.synopsis.trim(),
          videoUrl: primaryStream || dlMkv,
          qualities: {
            '480p': l480,
            '720p': l720,
            '1080p': l1080,
          },
          link480p: l480,
          link720p: l720,
          link1080p: l1080,
          downloadMkvUrl: dlMkv,
          downloadLink480p: tvShowForm.downloadLink480p.trim(),
          downloadLink720p: dlMkv || tvShowForm.downloadLink720p.trim(),
          downloadLink1080p: tvShowForm.downloadLink1080p.trim(),
          backupVideoUrl: tvShowForm.backupVideoUrl.trim(),
          thumbnailUrl: tvShowForm.poster.trim(),
          fileSizeMb: originalEp?.fileSizeMb || 350
        };

        const cleanedSeasons = editingTVShow.seasons
          .map((sea) => {
            if (sea.seasonNumber !== origSeasonNum) return sea;
            return {
              ...sea,
              episodes: sea.episodes.filter((ep) =>
                originalEp?.id ? ep.id !== originalEp.id : ep.episodeNumber !== origEpNum
              )
            };
          })
          .filter((sea) => sea.episodes.length > 0 || sea.seasonNumber === newSeasonNum);

        const targetSeasonIdx = cleanedSeasons.findIndex((s) => s.seasonNumber === newSeasonNum);
        if (targetSeasonIdx >= 0) {
          const existingEps = cleanedSeasons[targetSeasonIdx].episodes.filter((ep) =>
            originalEp?.id ? ep.id !== originalEp.id : ep.episodeNumber !== cleanNewEpNum
          );
          cleanedSeasons[targetSeasonIdx] = {
            ...cleanedSeasons[targetSeasonIdx],
            episodes: [...existingEps, updatedEpisode]
          };
        } else {
          cleanedSeasons.push({
            seasonNumber: newSeasonNum,
            title: `Season ${newSeasonNum}`,
            episodes: [updatedEpisode]
          });
        }
        const sortedCleanedSeasons = sortSeasonsAndEpisodes(cleanedSeasons);

        await updateTVShow({
          ...editingTVShow,
          title: tvShowForm.title.trim(),
          poster: tvShowForm.poster.trim(),
          posterUrl: tvShowForm.poster.trim(),
          backdropUrl: tvShowForm.poster.trim(),
          year: Number(tvShowForm.year) || editingTVShow.year,
          description: tvShowForm.synopsis.trim() || editingTVShow.description || editingTVShow.synopsis,
          synopsis: tvShowForm.synopsis.trim() || editingTVShow.synopsis || '',
          trailerUrl: tvShowForm.trailerUrl.trim(),
          language: tvShowForm.language,
          englishGenre: tvShowForm.englishGenre,
          vjName:
            tvShowForm.language === 'English Original'
              ? 'Original English'
              : tvShowForm.vjName || 'VJ Junior',
          seasons: sortedCleanedSeasons
        });
      } else {
        const episodesToSave = [
          ...queuedEpisodes,
          ...(tvShowForm.episodeTitle.trim() && (primaryStream || dlMkv)
            ? [
                {
                  seasonNumber: Number(tvShowForm.seasonNumber),
                  episodeNumber: Number(tvShowForm.episodeNumber),
                  episodeTitle: tvShowForm.episodeTitle.trim(),
                  duration: tvShowForm.duration.trim() || '42m',
                  videoUrl: primaryStream || dlMkv,
                  link480p: l480,
                  link720p: l720,
                  link1080p: l1080,
                  downloadMkvUrl: dlMkv,
                },
              ]
            : []),
        ];

        for (const epEntry of episodesToSave) {
          await addEpisodeToShow({
            showTitle: tvShowForm.title.trim(),
            posterUrl: tvShowForm.poster.trim(),
            year: Number(tvShowForm.year) || new Date().getFullYear(),
            seasonNumber: epEntry.seasonNumber,
            episodeNumber: epEntry.episodeNumber,
            manualEpisodeNumber: Math.max(1, Math.floor(Number(epEntry.episodeNumber) || 1)),
            episodeTitle: epEntry.episodeTitle,
            videoUrl: epEntry.videoUrl,
            link480p: epEntry.link480p,
            link720p: epEntry.link720p,
            link1080p: epEntry.link1080p,
            downloadMkvUrl: epEntry.downloadMkvUrl,
            downloadLink480p: tvShowForm.downloadLink480p.trim(),
            downloadLink720p: epEntry.downloadMkvUrl || tvShowForm.downloadLink720p.trim(),
            downloadLink1080p: tvShowForm.downloadLink1080p.trim(),
            backupVideoUrl: tvShowForm.backupVideoUrl.trim(),
            trailerUrl: tvShowForm.trailerUrl.trim(),
            duration: epEntry.duration || '42m',
            synopsis: tvShowForm.synopsis.trim(),
            language: tvShowForm.language,
            englishGenre: tvShowForm.englishGenre,
            vjName:
              tvShowForm.language === 'English Original'
                ? 'Original English'
                : tvShowForm.vjName || 'VJ Junior',
          });
        }
      }

      setIsAddTVShowModalOpen(false);
      setIsAddMovieModalOpen(false);
      setEditingTVShow(null);
      setEditingEpisodeKey('__new__');
      setTvFieldErrors({});
      setTvSaveError('');
      setTvShowForm(emptyTvShowForm);
      setQueuedEpisodes([]);
    } catch (err) {
      const realError = formatRealError(err);
      setTvSaveError(realError);
      showToast(realError);
    } finally {
      setSavingTVShow(false);
    }
  };

  const handleSaveUser = (e: React.FormEvent) => {
    e.preventDefault();
    addUser({
      name: userForm.name,
      email: userForm.email,
      phone: userForm.phone,
      avatar: userForm.avatar,
      subscription: userForm.subscription,
      status: userForm.status,
      joinedDate: 'Today',
      momoProvider: userForm.momoProvider,
      storageUsedMb: 0,
      downloadsCount: 0
    });
    setIsAddUserModalOpen(false);
    setUserForm({
      name: '',
      email: '',
      phone: '+256 7',
      avatar: '/pwa-192x192.png',
      subscription: 'MovieKart VIP',
      status: 'active',
      momoProvider: 'MTN Mobile Money',
      storageUsedMb: 0,
      downloadsCount: 0
    });
  };

  const handleOpenAddLiveChannel = () => {
    setEditingLiveChannel(null);
    setLiveForm(emptyLiveForm);
    setIsLiveTVModalOpen(true);
  };

  const handleOpenEditLiveChannel = (channel: LiveTVChannel) => {
    setEditingLiveChannel(channel);
    setLiveForm({
      name: channel.name,
      logoUrl: channel.logoUrl,
      youtubeLiveUrl: channel.youtubeLiveUrl,
      description: channel.description || '',
      watchingNow: channel.watchingNow || 0,
      isLive: channel.isLive !== false
    });
    setIsLiveTVModalOpen(true);
  };

  const handleLiveLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setLiveLogoUploading(true);
    try {
      const url = await uploadFileToStorage(file, 'posters');
      setLiveForm((prev) => ({ ...prev, logoUrl: url }));
      showToast('Channel logo uploaded to Firebase Storage!');
    } catch (err) {
      console.error('Channel logo upload failed:', err);
      showToast('Logo upload failed. You can paste an image URL instead.');
    } finally {
      setLiveLogoUploading(false);
    }
  };

  const handleSaveLiveChannel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!liveForm.name.trim() || !liveForm.youtubeLiveUrl.trim()) {
      showToast('Please enter both Channel Name and YouTube Live URL.');
      return;
    }

    setSavingLiveChannel(true);
    try {
      if (editingLiveChannel) {
        await updateLiveChannel({
          ...editingLiveChannel,
          name: liveForm.name,
          logoUrl: liveForm.logoUrl,
          youtubeLiveUrl: liveForm.youtubeLiveUrl,
          description: liveForm.description,
          watchingNow: Number(liveForm.watchingNow) || 0,
          isLive: liveForm.isLive
        });
      } else {
        await addLiveChannel({
          name: liveForm.name,
          logoUrl: liveForm.logoUrl,
          youtubeLiveUrl: liveForm.youtubeLiveUrl,
          description: liveForm.description,
          watchingNow: Number(liveForm.watchingNow) || 120,
          isLive: liveForm.isLive
        });
      }
      setIsLiveTVModalOpen(false);
      setEditingLiveChannel(null);
      setLiveForm(emptyLiveForm);
    } finally {
      setSavingLiveChannel(false);
    }
  };

  const handleInviteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setInviteError(null);
    setInviteSubmitting(true);
    try {
      const res = await inviteTeamMember(inviteEmail, invitePassword, 'Poster');
      if (!res.success && res.error) {
        setInviteError(res.error);
      } else {
        setInviteEmail('');
        setInvitePassword('');
        setIsInviteModalOpen(false);
      }
    } finally {
      setInviteSubmitting(false);
    }
  };

  const handleSavePaymentSettings = (e: React.FormEvent) => {
    e.preventDefault();
    try {
      localStorage.setItem('moviekart_pawapay_merchant', pawaPayMerchantId.trim());
      localStorage.setItem('moviekart_airtel_merchant', airtelMerchantCode.trim());
    } catch {}
    showToast('PawaPay & Airtel Money settings saved');
  };

  const totalViews = movies.reduce((acc, m) => acc + (m.viewsCount || 0), 0);

  // Trial / Subscription breakdown for Admin Users & Subscriptions pages
  const userTrialSummaries = users.map((u) => ({
    user: u,
    trial: getUserTrialInfo(u),
  }));
  const paidUsersCount = userTrialSummaries.filter((x) => x.trial.status === 'Paid').length;
  const freeTrialUsersCount = userTrialSummaries.filter((x) => x.trial.status === 'Free Trial').length;
  const expiredUsersCount = userTrialSummaries.filter((x) => x.trial.status === 'Expired').length;
  const activeUsersCount = users.filter((u) => u.status === 'active').length;

  const filteredUsers = userTrialSummaries.filter(({ user }) => {
    const q = userSearchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      (user.name || '').toLowerCase().includes(q) ||
      (user.email || '').toLowerCase().includes(q) ||
      (user.phone || '').toLowerCase().includes(q)
    );
  });

  // Poster-only scoped content (strictly owned by current Poster)
  const myPostedMovies = movies.filter((m) => isOwnedByCurrentStaff(m));
  const myPostedShows = tvShows.filter((s) => isOwnedByCurrentStaff(s));
  const myPostedChannels = liveChannels.filter((c) => isOwnedByCurrentStaff(c));
  const myPostedMusicVideos = musicVideos.filter((mv) => isOwnedByCurrentStaff(mv));
  const totalMyPosts =
    myPostedMovies.length +
    myPostedShows.length +
    myPostedChannels.length +
    myPostedMusicVideos.length;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
      {/* Top Header — Poster sees ONLY Add Movie + My Posts; Admin sees full operations */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-white/5 pb-6">
        <div>
          <div className="flex items-center gap-2">
            <span className="p-1.5 rounded-lg bg-red-600/20 text-[#E50914]">
              <ShieldCheck className="w-5 h-5" />
            </span>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-white font-['Outfit']">
              {isPoster ? 'Poster Dashboard' : 'Admin Operations Dashboard'}
            </h1>
            <span
              className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider border ${
                isPoster
                  ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                  : 'bg-red-600/20 text-red-300 border-red-500/40'
              }`}
            >
              {isPoster ? 'Poster' : 'Admin'}
            </span>
          </div>
          <p className="text-xs sm:text-sm text-gray-400 mt-1">
            Signed in as <span className="text-white font-semibold">{staffEmail || adminUser?.email}</span>
            {isPoster ? ' · Content Poster Access' : ' · Live Firestore & Firebase Storage'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={() => openAddContentModal('movie')}
            className="flex items-center gap-1.5 px-3.5 py-2 bg-[#E50914] hover:bg-red-700 text-white font-bold text-xs sm:text-sm rounded-xl shadow-md shadow-red-600/30 transition-all cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>{isPoster ? 'Add Movie' : 'Add Content'}</span>
          </button>

          {isPoster ? (
            <button
              type="button"
              onClick={() => {
                setPosterContentSection('movies');
                document.getElementById('poster-my-posts')?.scrollIntoView({ behavior: 'smooth' });
              }}
              className="flex items-center gap-1.5 px-3.5 py-2 bg-white/10 hover:bg-white/15 text-white border border-white/15 font-bold text-xs sm:text-sm rounded-xl transition-all cursor-pointer"
            >
              <FolderKanban className="w-4 h-4 text-[#E50914]" />
              <span className="tabular-nums">My Posts ({totalMyPosts})</span>
            </button>
          ) : (
            <>
              <button
                onClick={() => handleOpenAddTVShow()}
                className="flex items-center gap-1.5 px-3.5 py-2 bg-red-950/60 hover:bg-red-900/60 text-red-400 border border-red-500/50 font-bold text-xs sm:text-sm rounded-xl transition-all cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Add TV Show</span>
              </button>

              <button
                onClick={handleOpenAddLiveChannel}
                className="flex items-center gap-1.5 px-3.5 py-2 bg-red-950/60 hover:bg-red-900/60 text-red-300 border border-red-500/50 font-bold text-xs sm:text-sm rounded-xl transition-all cursor-pointer"
              >
                <Radio className="w-4 h-4" />
                <span>Add Live TV</span>
              </button>

              <button
                onClick={handleOpenAddPremiere}
                className="flex items-center gap-1.5 px-3.5 py-2 bg-[#25D366]/15 hover:bg-[#25D366]/25 text-[#25D366] border border-[#25D366]/40 font-bold text-xs sm:text-sm rounded-xl transition-all cursor-pointer"
              >
                <Clapperboard className="w-4 h-4" />
                <span>Add Premiere</span>
              </button>

              <button
                onClick={() => setActiveAdminTab('team')}
                className={`flex items-center gap-1.5 px-3.5 py-2 font-bold text-xs sm:text-sm rounded-xl border transition-all cursor-pointer ${
                  activeAdminTab === 'team'
                    ? 'bg-white text-black border-white'
                    : 'bg-white/5 hover:bg-white/10 text-white border-white/15'
                }`}
              >
                <UsersRound className="w-4 h-4" />
                <span>Team Members</span>
              </button>
            </>
          )}

          <button
            onClick={isPosterPortal ? logoutPoster : logoutAdmin}
            className="flex items-center gap-1.5 px-3.5 py-2 bg-white/5 hover:bg-red-600/20 text-gray-200 hover:text-white border border-white/10 hover:border-red-500/40 text-xs font-semibold rounded-xl transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>{isPosterPortal ? 'Logout' : 'Sign Out'}</span>
          </button>

          {!isPosterPortal && (
            <button
              onClick={() => setActiveTab('home')}
              className="flex items-center gap-1.5 px-3.5 py-2 bg-white/5 hover:bg-white/10 text-gray-300 border border-white/10 text-xs font-semibold rounded-xl transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to Home</span>
            </button>
          )}
        </div>
      </div>

      {/* POSTER VIEW: ONLY "Add Movie" (header) and "My Posts" */}
      {isPoster ? (
        <div id="poster-my-posts" className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/5 pb-3">
            <div className="flex items-center gap-2">
              <span className="flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold bg-[#E50914] text-white shadow-md">
                <FolderKanban className="w-4 h-4" />
                <span className="tabular-nums">My Posts ({totalMyPosts})</span>
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setPosterContentSection('movies')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer tabular-nums ${
                  posterContentSection === 'movies'
                    ? 'bg-white/15 text-white'
                    : 'text-gray-400 hover:text-white'
                }`}
              >
                Movies ({myPostedMovies.length})
              </button>
              <button
                type="button"
                onClick={() => setPosterContentSection('tvshows')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer tabular-nums ${
                  posterContentSection === 'tvshows'
                    ? 'bg-white/15 text-white'
                    : 'text-gray-400 hover:text-white'
                }`}
              >
                TV Shows ({myPostedShows.length})
              </button>
              <button
                type="button"
                onClick={() => setPosterContentSection('livetv')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer tabular-nums ${
                  posterContentSection === 'livetv'
                    ? 'bg-white/15 text-white'
                    : 'text-gray-400 hover:text-white'
                }`}
              >
                Live TV ({myPostedChannels.length})
              </button>
              <button
                type="button"
                onClick={() => setPosterContentSection('music')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer tabular-nums ${
                  posterContentSection === 'music'
                    ? 'bg-white/15 text-white'
                    : 'text-gray-400 hover:text-white'
                }`}
              >
                Music Videos ({myPostedMusicVideos.length})
              </button>
            </div>
          </div>

          {posterContentSection === 'movies' && (
            <div className="space-y-4">
              {myPostedMovies.length === 0 ? (
                <div className="p-12 rounded-3xl bg-[#121217] border border-white/5 text-center space-y-4">
                  <div className="w-14 h-14 mx-auto rounded-2xl bg-[#E50914]/15 text-[#E50914] flex items-center justify-center">
                    <Film className="w-7 h-7" />
                  </div>
                  <div>
                    <h3 className="text-lg font-bold text-white">You haven&apos;t posted any movies yet</h3>
                    <p className="text-xs text-gray-400 mt-1 max-w-md mx-auto">
                      Click &ldquo;Add Movie&rdquo; to upload your first movie. You can edit or delete only your own posts.
                    </p>
                  </div>
                  <button
                    onClick={() => {
                      setEditingMovie(null);
                      setMovieForm(emptyMovieForm);
                      setIsAddMovieModalOpen(true);
                    }}
                    className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#E50914] hover:bg-red-700 text-white font-bold text-xs rounded-xl cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Add Movie</span>
                  </button>
                </div>
              ) : (
                <div className="overflow-x-auto rounded-2xl bg-[#121217] border border-white/5">
                  <table className="w-full text-left text-xs sm:text-sm text-gray-300">
                    <thead className="bg-[#181822] text-[11px] uppercase font-bold text-gray-400 border-b border-white/5">
                      <tr>
                        <th className="py-3 px-4">Movie</th>
                        <th className="py-3 px-4">Genre</th>
                        <th className="py-3 px-4">Audio / VJ</th>
                        <th className="py-3 px-4 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5">
                      {myPostedMovies.map((m) => (
                        <tr key={m.id} className="hover:bg-white/5 transition-colors">
                          <td className="py-3 px-4 flex items-center gap-3">
                            <img
                              src={toGoogleDriveThumbnailUrl(m.posterUrl)}
                              alt={m.title}
                              referrerPolicy="no-referrer"
                              className="w-10 h-14 rounded-lg object-cover shrink-0 bg-black"
                            />
                            <div>
                              <p className="font-bold text-white line-clamp-1">{m.title}</p>
                              <p className="text-[11px] text-gray-400">
                                {m.year} · {m.duration} · {m.quality}
                              </p>
                            </div>
                          </td>
                          <td className="py-3 px-4 font-semibold text-gray-200">{m.genre}</td>
                          <td className="py-3 px-4 text-xs text-red-400">
                            {m.vjTracks?.[0]?.name || 'Original'}
                          </td>
                          <td className="py-3 px-4 text-right">
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                onClick={() => playMovie(m)}
                                className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-gray-300 hover:text-white cursor-pointer"
                                title="Preview Video"
                              >
                                <Play className="w-3.5 h-3.5" />
                              </button>
                              <button
                                onClick={() => handleOpenEditMovie(m)}
                                className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-gray-300 hover:text-white cursor-pointer"
                                title="Edit My Movie"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                onClick={() => {
                                  if (window.confirm(`Delete your movie "${m.title}"?`)) {
                                    deleteMovie(m.id);
                                  }
                                }}
                                className="p-1.5 rounded-lg bg-white/5 hover:bg-red-600/20 text-gray-400 hover:text-red-400 cursor-pointer"
                                title="Delete My Movie"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {posterContentSection === 'tvshows' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-white">My Posted TV Shows</h3>
                <button
                  onClick={() => handleOpenAddTVShow()}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-[#E50914] hover:bg-red-700 text-white text-xs font-bold rounded-lg cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add TV Show / Episode</span>
                </button>
              </div>
              {myPostedShows.length === 0 ? (
                <div className="p-10 rounded-3xl bg-[#121217] border border-white/5 text-center space-y-2">
                  <Tv className="w-8 h-8 mx-auto text-gray-500" />
                  <p className="text-sm font-bold text-white">No TV shows posted by you yet</p>
                  <p className="text-xs text-gray-400">Add a TV show episode to see it listed here.</p>
                </div>
              ) : (
                <div className="overflow-x-auto rounded-2xl bg-[#121217] border border-white/5">
                  <table className="w-full text-left text-xs sm:text-sm text-gray-300">
                    <thead className="bg-[#181822] text-[11px] uppercase font-bold text-gray-400 border-b border-white/5">
                      <tr>
                        <th className="py-3 px-4">TV Show</th>
                        <th className="py-3 px-4">Seasons</th>
                        <th className="py-3 px-4">Episodes</th>
                        <th className="py-3 px-4 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5">
                      {myPostedShows.map((s) => {
                        const totalEps = s.seasons.reduce((acc, sea) => acc + sea.episodes.length, 0);
                        return (
                          <tr key={s.id} className="hover:bg-white/5 transition-colors">
                            <td className="py-3 px-4 flex items-center gap-3">
                              <img
                                src={toGoogleDriveThumbnailUrl(s.poster || s.posterUrl)}
                                alt={s.title}
                                referrerPolicy="no-referrer"
                                className="w-10 h-14 rounded-lg object-cover shrink-0 bg-black"
                              />
                              <div>
                                <p className="font-bold text-white line-clamp-1">{s.title}</p>
                                <p className="text-[11px] text-gray-400">{s.year} · {s.quality}</p>
                              </div>
                            </td>
                            <td className="py-3 px-4 tabular-nums">{s.seasons.length}</td>
                            <td className="py-3 px-4 tabular-nums">{totalEps}</td>
                            <td className="py-3 px-4 text-right">
                              <div className="flex items-center justify-end gap-1.5">
                                <button
                                  onClick={() => handleOpenEditTVShow(s)}
                                  className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-gray-300 hover:text-white cursor-pointer"
                                  title="Edit TV Show & Episodes"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  onClick={() => handleOpenAddTVShow(s, 'single')}
                                  className="p-1.5 rounded-lg bg-red-950/40 text-red-400 border border-red-500/30 hover:bg-red-900/60 cursor-pointer"
                                  title="Add Episode"
                                >
                                  <Plus className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  onClick={() => handleOpenAddTVShow(s, 'bulk')}
                                  className="p-1.5 rounded-lg bg-amber-500/15 text-amber-300 border border-amber-500/30 hover:bg-amber-500/25 cursor-pointer"
                                  title="Bulk Add Episodes"
                                >
                                  <Zap className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  onClick={() => {
                                    if (window.confirm(`Delete your TV show "${s.title}"?`)) {
                                      deleteTVShow(s.id);
                                    }
                                  }}
                                  className="p-1.5 rounded-lg bg-white/5 hover:bg-red-600/20 text-gray-400 hover:text-red-400 cursor-pointer"
                                  title="Delete My Show"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {posterContentSection === 'livetv' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-white">My Posted Live TV Channels</h3>
                <button
                  onClick={handleOpenAddLiveChannel}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-[#E50914] hover:bg-red-700 text-white text-xs font-bold rounded-lg cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Live TV Channel</span>
                </button>
              </div>
              {myPostedChannels.length === 0 ? (
                <div className="p-10 rounded-3xl bg-[#121217] border border-white/5 text-center space-y-2">
                  <Radio className="w-8 h-8 mx-auto text-[#E50914]" />
                  <p className="text-sm font-bold text-white">No Live TV channels posted by you yet</p>
                  <p className="text-xs text-gray-400">Add a Live TV channel to manage it here.</p>
                </div>
              ) : (
                <div className="overflow-x-auto rounded-2xl bg-[#121217] border border-white/5">
                  <table className="w-full text-left text-xs sm:text-sm text-gray-300">
                    <thead className="bg-[#181822] text-[11px] uppercase font-bold text-gray-400 border-b border-white/5">
                      <tr>
                        <th className="py-3 px-4">Channel</th>
                        <th className="py-3 px-4">YouTube Live URL</th>
                        <th className="py-3 px-4 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5">
                      {myPostedChannels.map((ch) => (
                        <tr key={ch.id} className="hover:bg-white/5 transition-colors">
                          <td className="py-3 px-4 flex items-center gap-3">
                            <img
                              src={toGoogleDriveThumbnailUrl(ch.logoUrl) || '/pwa-192x192.png'}
                              alt={ch.name}
                              referrerPolicy="no-referrer"
                              className="w-12 h-8 rounded-lg object-cover shrink-0 bg-black"
                            />
                            <span className="font-bold text-white">{ch.name}</span>
                          </td>
                          <td className="py-3 px-4 font-mono text-xs text-gray-400 truncate max-w-[240px]">
                            {ch.youtubeLiveUrl}
                          </td>
                          <td className="py-3 px-4 text-right">
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                onClick={() => handleOpenEditLiveChannel(ch)}
                                className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-gray-300 hover:text-white cursor-pointer"
                                title="Edit Channel"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                onClick={() => {
                                  if (window.confirm(`Remove your channel "${ch.name}"?`)) {
                                    deleteLiveChannel(ch.id);
                                  }
                                }}
                                className="p-1.5 rounded-lg bg-white/5 hover:bg-red-600/20 text-gray-400 hover:text-red-400 cursor-pointer"
                                title="Delete Channel"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {posterContentSection === 'music' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-white">My Posted Music Videos</h3>
                <button
                  onClick={() => openAddContentModal('music')}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-[#E50914] hover:bg-red-700 text-white text-xs font-bold rounded-lg cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Music Video</span>
                </button>
              </div>
              {myPostedMusicVideos.length === 0 ? (
                <div className="p-10 rounded-3xl bg-[#121217] border border-white/5 text-center space-y-2">
                  <Music className="w-8 h-8 mx-auto text-[#E50914]" />
                  <p className="text-sm font-bold text-white">No music videos posted by you yet</p>
                  <p className="text-xs text-gray-400">Add a music video to manage it here.</p>
                </div>
              ) : (
                <div className="overflow-x-auto rounded-2xl bg-[#121217] border border-white/5">
                  <table className="w-full text-left text-xs sm:text-sm text-gray-300">
                    <thead className="bg-[#181822] text-[11px] uppercase font-bold text-gray-400 border-b border-white/5">
                      <tr>
                        <th className="py-3 px-4">Song</th>
                        <th className="py-3 px-4">Category</th>
                        <th className="py-3 px-4">Duration</th>
                        <th className="py-3 px-4 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5">
                      {myPostedMusicVideos.map((mv) => (
                        <tr key={mv.id} className="hover:bg-white/5 transition-colors">
                          <td className="py-3 px-4 flex items-center gap-3">
                            <img
                              src={toGoogleDriveThumbnailUrl(mv.thumbnailUrl) || '/pwa-192x192.png'}
                              alt={mv.title}
                              referrerPolicy="no-referrer"
                              className="w-12 h-8 rounded-lg object-cover shrink-0 bg-black"
                            />
                            <div className="min-w-0">
                              <p className="font-bold text-white truncate">{mv.title}</p>
                              <p className="text-[11px] text-red-400 truncate">{mv.artist}</p>
                            </div>
                          </td>
                          <td className="py-3 px-4 font-semibold">{mv.category}</td>
                          <td className="py-3 px-4 font-mono text-xs">{mv.duration}</td>
                          <td className="py-3 px-4 text-right">
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                onClick={() => playMusicVideo(mv)}
                                className="p-1.5 rounded-lg bg-white/5 hover:bg-[#E50914] text-gray-300 hover:text-white cursor-pointer"
                                title="Play Music Video"
                              >
                                <Play className="w-3.5 h-3.5" />
                              </button>
                              <button
                                onClick={() => handleOpenEditMusicVideo(mv)}
                                className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-gray-300 hover:text-white cursor-pointer"
                                title="Edit Music Video"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                onClick={() => {
                                  if (window.confirm(`Delete "${mv.title}"?`)) {
                                    void deleteMusicVideo(mv.id);
                                  }
                                }}
                                className="p-1.5 rounded-lg bg-white/5 hover:bg-red-600/20 text-gray-400 hover:text-red-400 cursor-pointer"
                                title="Delete Music Video"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        <>
          {/* ADMIN KPI Stats Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="p-4 rounded-2xl bg-[#121217] border border-white/5">
              <div className="flex items-center justify-between text-xs text-gray-400 mb-1">
                <span>Firestore Movies</span>
                <Film className="w-4 h-4 text-[#E50914]" />
              </div>
              <p className="text-2xl font-extrabold text-white font-mono tabular-nums">{movies.length}</p>
              <p className="text-[11px] text-gray-400 mt-1">Live in &ldquo;movies&rdquo; collection</p>
            </div>

            <div className="p-4 rounded-2xl bg-[#121217] border border-white/5">
              <div className="flex items-center justify-between text-xs text-gray-400 mb-1">
                <span>Signed Up Users</span>
                <Users className="w-4 h-4 text-emerald-400" />
              </div>
              <p className="text-2xl font-extrabold text-white font-mono tabular-nums">{users.length}</p>
              <p className="text-[11px] text-gray-400 mt-1 tabular-nums">
                {freeTrialUsersCount} Trial · {paidUsersCount} Paid · {expiredUsersCount} Expired
              </p>
            </div>

            <div className="p-4 rounded-2xl bg-[#121217] border border-white/5">
              <div className="flex items-center justify-between text-xs text-gray-400 mb-1">
                <span>Total Views</span>
                <Eye className="w-4 h-4 text-amber-400" />
              </div>
              <p className="text-2xl font-extrabold text-white font-mono tabular-nums">{totalViews.toLocaleString()}</p>
              <p className="text-[11px] text-gray-400 mt-1">Live stream tracking</p>
            </div>

            <div className="p-4 rounded-2xl bg-[#121217] border border-white/5">
              <div className="flex items-center justify-between text-xs text-gray-400 mb-1">
                <span>Team Members</span>
                <UsersRound className="w-4 h-4 text-red-400" />
              </div>
              <p className="text-2xl font-extrabold text-white font-mono tabular-nums">{teamMembers.length + 1}</p>
              <p className="text-[11px] text-emerald-400 mt-1">1 Admin · {teamMembers.length} Posters</p>
            </div>
          </div>

          {/* ADMIN Navigation Tabs: Movies, TV Shows, Live TV, Users, Subscriptions, Insights, Team Members */}
          <div className="flex items-center gap-2 border-b border-white/5 pb-3 overflow-x-auto no-scrollbar">
            <button
              onClick={() => setActiveAdminTab('movies')}
              className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-colors cursor-pointer shrink-0 ${
                activeAdminTab === 'movies'
                  ? 'bg-[#E50914] text-white shadow-md'
                  : 'text-gray-400 hover:text-white'
              }`}
            >
              <Film className="w-4 h-4" />
              <span className="tabular-nums">Movies ({movies.length})</span>
            </button>

            <button
              onClick={() => setActiveAdminTab('tvshows')}
              className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-colors cursor-pointer shrink-0 ${
                activeAdminTab === 'tvshows'
                  ? 'bg-[#E50914] text-white shadow-md'
                  : 'text-gray-400 hover:text-white'
              }`}
            >
              <Tv className="w-4 h-4" />
              <span className="tabular-nums">TV Shows ({tvShows.length})</span>
            </button>

            <button
              onClick={() => setActiveAdminTab('livetv')}
              className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-colors cursor-pointer shrink-0 ${
                activeAdminTab === 'livetv'
                  ? 'bg-[#E50914] text-white shadow-md'
                  : 'text-gray-400 hover:text-white'
              }`}
            >
              <Radio className="w-4 h-4" />
              <span className="tabular-nums">Live TV ({liveChannels.length})</span>
            </button>

            <button
              onClick={() => setActiveAdminTab('music')}
              className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-colors cursor-pointer shrink-0 ${
                activeAdminTab === 'music'
                  ? 'bg-[#E50914] text-white shadow-md'
                  : 'text-gray-400 hover:text-white'
              }`}
            >
              <Music className="w-4 h-4" />
              <span className="tabular-nums">Music Videos ({musicVideos.length})</span>
            </button>

            <button
              onClick={() => setActiveAdminTab('premieres')}
              className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-colors cursor-pointer shrink-0 ${
                activeAdminTab === 'premieres'
                  ? 'bg-[#E50914] text-white shadow-md'
                  : 'text-gray-400 hover:text-white'
              }`}
            >
              <Clapperboard className="w-4 h-4" />
              <span className="tabular-nums">Premieres ({premieres.length})</span>
            </button>

            <button
              onClick={() => setActiveAdminTab('users')}
              className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-colors cursor-pointer shrink-0 ${
                activeAdminTab === 'users'
                  ? 'bg-[#E50914] text-white shadow-md'
                  : 'text-gray-400 hover:text-white'
              }`}
            >
              <Users className="w-4 h-4" />
              <span className="tabular-nums">Users ({users.length})</span>
            </button>

            <button
              onClick={() => setActiveAdminTab('subscriptions')}
              className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-colors cursor-pointer shrink-0 ${
                activeAdminTab === 'subscriptions'
                  ? 'bg-[#E50914] text-white shadow-md'
                  : 'text-gray-400 hover:text-white'
              }`}
            >
              <CreditCard className="w-4 h-4" />
              <span className="tabular-nums">Subscriptions ({paidUsersCount})</span>
            </button>

            <button
              onClick={() => setActiveAdminTab('vouchers')}
              className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-colors cursor-pointer shrink-0 ${
                activeAdminTab === 'vouchers'
                  ? 'bg-[#E50914] text-white shadow-md'
                  : 'text-gray-400 hover:text-white'
              }`}
            >
              <Ticket className="w-4 h-4" />
              <span className="tabular-nums">
                Voucher Codes ({vouchers.filter((v) => v.status === 'unused').length})
              </span>
            </button>

            <button
              onClick={() => setActiveAdminTab('analytics')}
              className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-colors cursor-pointer shrink-0 ${
                activeAdminTab === 'analytics'
                  ? 'bg-[#E50914] text-white shadow-md'
                  : 'text-gray-400 hover:text-white'
              }`}
            >
              <BarChart3 className="w-4 h-4" />
              <span>Insights</span>
            </button>

            <button
              onClick={() => setActiveAdminTab('team')}
              className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-colors cursor-pointer shrink-0 ${
                activeAdminTab === 'team'
                  ? 'bg-[#E50914] text-white shadow-md'
                  : 'text-gray-400 hover:text-white'
              }`}
            >
              <UsersRound className="w-4 h-4" />
              <span className="tabular-nums">Team Members ({teamMembers.length + 1})</span>
            </button>

            <button
              onClick={() => setActiveAdminTab('settings')}
              className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-colors cursor-pointer shrink-0 ${
                activeAdminTab === 'settings'
                  ? 'bg-[#E50914] text-white shadow-md'
                  : 'text-gray-400 hover:text-white'
              }`}
            >
              <Settings className="w-4 h-4" />
              <span>Settings</span>
            </button>
          </div>

      {/* TAB 1: MOVIES MANAGEMENT */}
      {activeAdminTab === 'movies' && (
        <div className="space-y-4">
          {movies.length === 0 ? (
            <div className="p-12 rounded-3xl bg-[#121217] border border-white/5 text-center space-y-4">
              <div className="w-16 h-16 mx-auto rounded-2xl bg-[#E50914]/15 text-[#E50914] flex items-center justify-center">
                <Film className="w-8 h-8" />
              </div>
              <div>
                <h3 className="text-lg font-bold text-white">No movies in Firestore yet</h3>
                <p className="text-xs text-gray-400 mt-1 max-w-md mx-auto">
                  Upload a poster and movie video file to Firebase Storage, and it will appear live on the homepage immediately.
                </p>
              </div>
              <button
                onClick={() => {
                  setEditingMovie(null);
                  setMovieForm(emptyMovieForm);
                  setIsAddMovieModalOpen(true);
                }}
                className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#E50914] hover:bg-red-700 text-white font-bold text-xs rounded-xl cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Add First Movie</span>
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-2xl bg-[#121217] border border-white/5">
              <table className="w-full text-left text-xs sm:text-sm text-gray-300">
                <thead className="bg-[#181822] text-[11px] uppercase font-bold text-gray-400 border-b border-white/5">
                  <tr>
                    <th className="py-3 px-4">Movie</th>
                    <th className="py-3 px-4">Genre</th>
                    <th className="py-3 px-4">Rating</th>
                    <th className="py-3 px-4">Audio / VJ</th>
                    <th className="py-3 px-4">Flags</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {movies.map((m) => (
                    <tr key={m.id} className="hover:bg-white/5 transition-colors">
                      <td className="py-3 px-4 flex items-center gap-3">
                        <img
                          src={toGoogleDriveThumbnailUrl(m.posterUrl)}
                          alt={m.title}
                          referrerPolicy="no-referrer"
                          className="w-10 h-14 rounded-lg object-cover shrink-0 bg-black"
                        />
                        <div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <p className="font-bold text-white line-clamp-1">{m.title}</p>
                            <VideoHostBadge url={m.qualities?.['720p'] || m.link720p || m.videoUrl || m.qualities?.['480p'] || ''} />
                          </div>
                          <p className="text-[11px] text-gray-400">
                            {m.year} · {m.duration} · {m.quality}
                          </p>
                        </div>
                      </td>

                      <td className="py-3 px-4">
                        <span className="font-semibold text-gray-200">{m.genre}</span>
                      </td>

                      <td className="py-3 px-4">
                        {(m.ratingsCount || 0) > 0 && (m.rating5 || 0) > 0 ? (
                          <span className="text-amber-400 font-bold flex items-center gap-1">
                            <Star className="w-3.5 h-3.5 fill-amber-400" />
                            <span>{(m.rating5 || 0).toFixed(1)}/5</span>
                            <span className="text-[10px] text-gray-500 font-normal">({m.ratingsCount})</span>
                          </span>
                        ) : (
                          <span className="text-[11px] text-gray-500">No ratings yet</span>
                        )}
                        <p className="text-[10px] text-gray-500 mt-0.5 tabular-nums">
                          {Math.max(0, Math.floor(m.viewsCount || 0)).toLocaleString()}{' '}
                          {Math.max(0, Math.floor(m.viewsCount || 0)) === 1 ? 'view' : 'views'}
                        </p>
                      </td>

                      <td className="py-3 px-4">
                        <span className="text-[11px] text-red-400 flex items-center gap-1 font-medium">
                          <Volume2 className="w-3 h-3 text-red-500" />
                          {m.vjTracks?.[0]?.name || 'Original'}
                        </span>
                      </td>

                      <td className="py-3 px-4">
                        <div className="flex flex-wrap gap-1">
                          {m.isTrending && (
                            <span className="text-[10px] bg-red-950/60 text-red-400 border border-red-500/40 px-1.5 py-0.5 rounded font-bold">
                              Trending
                            </span>
                          )}
                          {m.isFeatured && (
                            <span className="text-[10px] bg-amber-950/60 text-amber-300 border border-amber-500/40 px-1.5 py-0.5 rounded font-bold">
                              Featured
                            </span>
                          )}
                          {m.isUgandanExclusive && (
                            <span className="text-[10px] bg-emerald-950/60 text-emerald-300 border border-emerald-500/40 px-1.5 py-0.5 rounded font-bold">
                              UG Hit
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="py-3 px-4 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            onClick={() => playMovie(m)}
                            className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-gray-300 hover:text-white cursor-pointer"
                            title="Preview Video"
                          >
                            <Play className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => handleOpenEditMovie(m)}
                            className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-gray-300 hover:text-white cursor-pointer"
                            title="Edit Movie"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => {
                              if (window.confirm(`Delete "${m.title}" from Firestore?`)) {
                                deleteMovie(m.id);
                              }
                            }}
                            className="p-1.5 rounded-lg bg-white/5 hover:bg-red-600/20 text-gray-400 hover:text-red-400 cursor-pointer"
                            title="Delete Movie"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: TV SHOWS MANAGEMENT */}
      {activeAdminTab === 'tvshows' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-bold text-white">TV Series Catalogue &amp; Seasons</h3>
            <button
              onClick={() => handleOpenAddTVShow()}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-[#E50914] hover:bg-red-700 text-white text-xs font-bold rounded-lg cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add TV Show / Episode</span>
            </button>
          </div>

          {tvShows.length === 0 ? (
            <div className="p-10 rounded-3xl bg-[#121217] border border-white/5 text-center space-y-2">
              <Tv className="w-8 h-8 mx-auto text-gray-500" />
              <p className="text-sm font-bold text-white">No TV shows in Firestore yet</p>
              <p className="text-xs text-gray-400">Click "Add TV Show / Episode" to publish a series.</p>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-2xl bg-[#121217] border border-white/5">
              <table className="w-full text-left text-xs sm:text-sm text-gray-300">
                <thead className="bg-[#181822] text-[11px] uppercase font-bold text-gray-400 border-b border-white/5">
                  <tr>
                    <th className="py-3 px-4">TV Show</th>
                    <th className="py-3 px-4">Genre</th>
                    <th className="py-3 px-4">Rating</th>
                    <th className="py-3 px-4">Seasons</th>
                    <th className="py-3 px-4">Total Episodes</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {tvShows.map((s) => {
                    const totalEps = s.seasons.reduce((acc, sea) => acc + sea.episodes.length, 0);
                    return (
                      <tr key={s.id} className="hover:bg-white/5 transition-colors">
                        <td className="py-3 px-4 flex items-center gap-3">
                          <img
                            src={toGoogleDriveThumbnailUrl(s.poster || s.posterUrl)}
                            alt={s.title}
                            referrerPolicy="no-referrer"
                            className="w-10 h-14 rounded-lg object-cover shrink-0 bg-black"
                          />
                          <div>
                            <p className="font-bold text-white line-clamp-1">{s.title}</p>
                            <p className="text-[11px] text-gray-400">{s.year} · {s.quality}</p>
                          </div>
                        </td>

                        <td className="py-3 px-4 font-semibold text-gray-200">{s.genre}</td>

                        <td className="py-3 px-4">
                          <span className="text-amber-400 font-bold flex items-center gap-1">
                            <Star className="w-3.5 h-3.5 fill-amber-400" />
                            {s.rating.toFixed(1)}
                          </span>
                        </td>

                        <td className="py-3 px-4">
                          <span className="bg-white/5 border border-white/10 px-2 py-0.5 rounded text-xs">
                            {s.seasons.length} {s.seasons.length === 1 ? 'Season' : 'Seasons'}
                          </span>
                        </td>

                        <td className="py-3 px-4 font-mono">{totalEps} Episodes</td>

                        <td className="py-3 px-4 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              onClick={() => openShowDetails(s)}
                              className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-gray-300 hover:text-white cursor-pointer"
                              title="Manage Episodes & Seasons"
                            >
                              <Layers className="w-3.5 h-3.5" />
                            </button>

                            <button
                              onClick={() => handleOpenEditTVShow(s)}
                              className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-gray-300 hover:text-white cursor-pointer"
                              title="Edit TV Show & Episodes"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>

                            <button
                              onClick={() => handleOpenAddTVShow(s, 'single')}
                              className="p-1.5 rounded-lg bg-red-950/40 text-red-400 border border-red-500/30 hover:bg-red-900/60 cursor-pointer"
                              title="Add Next Episode"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>

                            <button
                              onClick={() => handleOpenAddTVShow(s, 'bulk')}
                              className="p-1.5 rounded-lg bg-amber-500/15 text-amber-300 border border-amber-500/30 hover:bg-amber-500/25 cursor-pointer"
                              title="Bulk Add Episodes"
                            >
                              <Zap className="w-3.5 h-3.5" />
                            </button>

                            <button
                              onClick={() => {
                                if (window.confirm(`Delete TV Show "${s.title}"?`)) {
                                  deleteTVShow(s.id);
                                }
                              }}
                              className="p-1.5 rounded-lg bg-white/5 hover:bg-red-600/20 text-gray-400 hover:text-red-400 cursor-pointer"
                              title="Delete Show"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: LIVE TV MANAGEMENT */}
      {activeAdminTab === 'livetv' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-white">Ugandan Live TV Channels</h3>
              <p className="text-xs text-gray-400">
                Manage station names, logos, and YouTube Live URLs / Embed URLs.
              </p>
            </div>
            <button
              onClick={handleOpenAddLiveChannel}
              className="flex items-center gap-1.5 px-3.5 py-2 bg-[#E50914] hover:bg-red-700 text-white text-xs font-bold rounded-xl cursor-pointer shadow-md shadow-red-600/20"
            >
              <Plus className="w-4 h-4" />
              <span>Add Live TV Channel</span>
            </button>
          </div>

          {liveChannels.length === 0 ? (
            <div className="p-10 rounded-3xl bg-[#121217] border border-white/5 text-center space-y-2">
              <Radio className="w-8 h-8 mx-auto text-[#E50914]" />
              <p className="text-sm font-bold text-white">No Live TV channels added yet</p>
              <p className="text-xs text-gray-400">Click "Add Live TV Channel" to publish a channel.</p>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-2xl bg-[#121217] border border-white/5">
              <table className="w-full text-left text-xs sm:text-sm text-gray-300">
                <thead className="bg-[#181822] text-[11px] uppercase font-bold text-gray-400 border-b border-white/5">
                  <tr>
                    <th className="py-3 px-4">Channel</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4">Watching Now</th>
                    <th className="py-3 px-4">YouTube Live URL</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {liveChannels.map((ch) => (
                    <tr key={ch.id} className="hover:bg-white/5 transition-colors">
                      <td className="py-3 px-4 flex items-center gap-3">
                        <img
                          src={toGoogleDriveThumbnailUrl(ch.logoUrl) || '/pwa-192x192.png'}
                          alt={ch.name}
                          referrerPolicy="no-referrer"
                          className="w-14 h-10 rounded-lg object-cover shrink-0 bg-black border border-white/10"
                        />
                        <div className="min-w-0">
                          <p className="font-bold text-white truncate">{ch.name}</p>
                          {ch.description && (
                            <p className="text-[11px] text-gray-400 truncate max-w-[220px]">
                              {ch.description}
                            </p>
                          )}
                        </div>
                      </td>

                      <td className="py-3 px-4">
                        {ch.isLive !== false ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#E50914] text-white text-[10px] font-black uppercase tracking-wider">
                            LIVE
                          </span>
                        ) : (
                          <span className="text-[10px] font-bold uppercase text-gray-400">Offline</span>
                        )}
                      </td>

                      <td className="py-3 px-4 font-mono tabular-nums text-xs text-white">
                        {(ch.watchingNow || 0).toLocaleString()}
                      </td>

                      <td className="py-3 px-4">
                        <p className="text-[11px] font-mono text-gray-400 truncate max-w-[240px]">
                          {ch.youtubeLiveUrl}
                        </p>
                      </td>

                      <td className="py-3 px-4 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            onClick={() => {
                              setActiveTab('livetv');
                              openLiveChannel(ch);
                            }}
                            className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-gray-300 hover:text-white cursor-pointer"
                            title="Watch Live Stream"
                          >
                            <Play className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => handleOpenEditLiveChannel(ch)}
                            className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-gray-300 hover:text-white cursor-pointer"
                            title="Edit Channel"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => {
                              if (window.confirm(`Remove "${ch.name}" from Live TV?`)) {
                                deleteLiveChannel(ch.id);
                              }
                            }}
                            className="p-1.5 rounded-lg bg-white/5 hover:bg-red-600/20 text-gray-400 hover:text-red-400 cursor-pointer"
                            title="Delete Channel"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 3B: MUSIC VIDEOS MANAGEMENT (Separate from Movies) */}
      {activeAdminTab === 'music' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-white">Music Videos Catalogue</h3>
              <p className="text-xs text-gray-400">
                Dedicated Music Videos collection — appears in the Music Videos tab only, never mixed into Movies.
              </p>
            </div>
            <button
              onClick={() => openAddContentModal('music')}
              className="flex items-center gap-1.5 px-3.5 py-2 bg-[#E50914] hover:bg-red-700 text-white text-xs font-bold rounded-xl cursor-pointer shadow-md shadow-red-600/20"
            >
              <Plus className="w-4 h-4" />
              <span>Add Music Video</span>
            </button>
          </div>

          {musicVideos.length === 0 ? (
            <div className="p-12 rounded-3xl bg-[#121217] border border-white/5 text-center space-y-4">
              <div className="w-16 h-16 mx-auto rounded-2xl bg-[#E50914]/15 text-[#E50914] flex items-center justify-center">
                <Music className="w-8 h-8" />
              </div>
              <div>
                <h3 className="text-lg font-bold text-white">No music videos in Firestore yet</h3>
                <p className="text-xs text-gray-400 mt-1 max-w-md mx-auto">
                  Add Ugandan hits, Gospel, Afrobeat, Zouk, Hip Hop, Oldies, or Comedy Music videos to publish immediately to the Music Videos section.
                </p>
              </div>
              <button
                onClick={() => openAddContentModal('music')}
                className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#E50914] hover:bg-red-700 text-white font-bold text-xs rounded-xl cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Add First Music Video</span>
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-2xl bg-[#121217] border border-white/5">
              <table className="w-full text-left text-xs sm:text-sm text-gray-300">
                <thead className="bg-[#181822] text-[11px] uppercase font-bold text-gray-400 border-b border-white/5">
                  <tr>
                    <th className="py-3 px-4">Song &amp; Artist</th>
                    <th className="py-3 px-4">Category</th>
                    <th className="py-3 px-4">Duration</th>
                    <th className="py-3 px-4">Views / Likes</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {musicVideos.map((mv) => (
                    <tr key={mv.id} className="hover:bg-white/5 transition-colors">
                      <td className="py-3 px-4 flex items-center gap-3">
                        <img
                          src={toGoogleDriveThumbnailUrl(mv.thumbnailUrl) || '/pwa-192x192.png'}
                          alt={mv.title}
                          referrerPolicy="no-referrer"
                          className="w-14 h-9 rounded-lg object-cover shrink-0 bg-black"
                        />
                        <div className="min-w-0">
                          <p className="font-bold text-white line-clamp-1">{mv.title}</p>
                          <p className="text-[11px] text-red-400 font-semibold truncate">{mv.artist}</p>
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <span className="px-2 py-0.5 rounded bg-white/5 border border-white/10 text-xs font-semibold text-gray-200">
                          {mv.category}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-mono text-xs tabular-nums">{mv.duration}</td>
                      <td className="py-3 px-4 text-xs tabular-nums">
                        <span className="text-white font-semibold">
                          {Math.max(0, mv.viewsCount || 0).toLocaleString()} views
                        </span>
                        <span className="text-gray-500"> · </span>
                        <span className="text-red-400 font-semibold">
                          {Math.max(0, mv.likesCount || 0).toLocaleString()} likes
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            onClick={() => playMusicVideo(mv)}
                            className="p-1.5 rounded-lg bg-white/5 hover:bg-[#E50914] text-gray-300 hover:text-white cursor-pointer"
                            title="Play Music Video"
                          >
                            <Play className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => handleOpenEditMusicVideo(mv)}
                            className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-gray-300 hover:text-white cursor-pointer"
                            title="Edit Music Video"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => {
                              if (window.confirm(`Delete music video "${mv.title}" by ${mv.artist}?`)) {
                                void deleteMusicVideo(mv.id);
                              }
                            }}
                            className="p-1.5 rounded-lg bg-white/5 hover:bg-red-600/20 text-gray-400 hover:text-red-400 cursor-pointer"
                            title="Delete Music Video"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 3C: FREE PREMIERES MANAGEMENT (100% FREE by default — no payment, no login) */}
      {activeAdminTab === 'premieres' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-white">Premieres Catalogue (100% FREE)</h3>
              <p className="text-xs text-gray-400">
                Every Premiere added here is 100% FREE for all users — no payment, no subscription, no coins, no login required.
              </p>
            </div>
            <button
              onClick={handleOpenAddPremiere}
              className="flex items-center gap-1.5 px-3.5 py-2 bg-[#25D366] hover:bg-[#1ebe5d] text-black text-xs font-extrabold rounded-xl cursor-pointer shadow-md shadow-[#25D366]/20"
            >
              <Plus className="w-4 h-4" />
              <span>Add Premiere</span>
            </button>
          </div>

          {premieres.length === 0 ? (
            <div className="p-12 rounded-3xl bg-[#121217] border border-white/5 text-center space-y-4">
              <div className="w-16 h-16 mx-auto rounded-2xl bg-[#25D366]/15 text-[#25D366] flex items-center justify-center">
                <Clapperboard className="w-8 h-8" />
              </div>
              <div>
                <h3 className="text-lg font-bold text-white">No Premieres added yet</h3>
                <p className="text-xs text-gray-400 mt-1 max-w-md mx-auto">
                  Add a LIVE, UPCOMING, or PAST premiere movie. All premieres are automatically 100% FREE for everyone.
                </p>
              </div>
              <button
                onClick={handleOpenAddPremiere}
                className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#25D366] hover:bg-[#1ebe5d] text-black font-extrabold text-xs rounded-xl cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Add First Premiere</span>
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-2xl bg-[#121217] border border-white/5">
              <table className="w-full text-left text-xs sm:text-sm text-gray-300">
                <thead className="bg-[#181822] text-[11px] uppercase font-bold text-gray-400 border-b border-white/5">
                  <tr>
                    <th className="py-3 px-4">Premiere</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4">Schedule</th>
                    <th className="py-3 px-4">Access</th>
                    <th className="py-3 px-4">Views</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {premieres.map((premiere) => {
                    const computedStatus = resolvePremiereStatus(premiere, Date.now());
                    return (
                      <tr key={premiere.id} className="hover:bg-white/5 transition-colors">
                        <td className="py-3 px-4 flex items-center gap-3">
                          <img
                            src={toGoogleDriveThumbnailUrl(premiere.posterUrl) || '/pwa-192x192.png'}
                            alt={premiere.title}
                            referrerPolicy="no-referrer"
                            className="w-14 h-9 rounded-lg object-cover shrink-0 bg-black"
                          />
                          <div className="min-w-0">
                            <p className="font-bold text-white line-clamp-1">{premiere.title}</p>
                            <p className="text-[11px] text-gray-400 truncate">
                              {premiere.genre || 'Premiere'}
                              {premiere.vjName ? ` · ${premiere.vjName}` : ''}
                            </p>
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          {computedStatus === 'live' && (
                            <span className="px-2 py-0.5 rounded bg-[#E50914] text-white text-[10px] font-extrabold uppercase">
                              LIVE
                            </span>
                          )}
                          {computedStatus === 'upcoming' && (
                            <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30 text-[10px] font-extrabold uppercase">
                              UPCOMING
                            </span>
                          )}
                          {computedStatus === 'past' && (
                            <span className="px-2 py-0.5 rounded bg-white/10 text-gray-200 text-[10px] font-extrabold uppercase">
                              PAST
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-xs text-gray-300 whitespace-nowrap">
                          {formatPremiereDateTime(premiere.startTime)}
                        </td>
                        <td className="py-3 px-4">
                          <span className="text-xs font-extrabold text-[#25D366]">100% FREE</span>
                        </td>
                        <td className="py-3 px-4 text-xs tabular-nums">
                          {Math.max(0, premiere.viewsCount || 0).toLocaleString()}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            {computedStatus !== 'live' && (
                              <button
                                onClick={() =>
                                  void updatePremiere({
                                    ...premiere,
                                    statusOverride: 'live',
                                    isFree: true,
                                  })
                                }
                                className="px-2 py-1 rounded-lg bg-[#E50914]/20 hover:bg-[#E50914] text-red-300 hover:text-white text-[11px] font-bold cursor-pointer"
                                title="Set LIVE Now"
                              >
                                Go Live
                              </button>
                            )}
                            {computedStatus === 'live' && (
                              <button
                                onClick={() =>
                                  void updatePremiere({
                                    ...premiere,
                                    statusOverride: 'past',
                                    isFree: true,
                                  })
                                }
                                className="px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-gray-200 text-[11px] font-bold cursor-pointer"
                                title="End Live & Switch to Watch the movie - FREE"
                              >
                                Mark Past
                              </button>
                            )}
                            {premiere.videoUrl && (
                              <button
                                onClick={() => playPremiere(premiere)}
                                className="p-1.5 rounded-lg bg-white/5 hover:bg-[#E50914] text-gray-300 hover:text-white cursor-pointer"
                                title="Preview Premiere"
                              >
                                <Play className="w-3.5 h-3.5" />
                              </button>
                            )}
                            <button
                              onClick={() => handleOpenEditPremiere(premiere)}
                              className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-gray-300 hover:text-white cursor-pointer"
                              title="Edit Premiere"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => {
                                if (window.confirm(`Delete premiere "${premiere.title}"?`)) {
                                  void deletePremiere(premiere.id);
                                }
                              }}
                              className="p-1.5 rounded-lg bg-white/5 hover:bg-red-600/20 text-gray-400 hover:text-red-400 cursor-pointer"
                              title="Delete Premiere"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 4: USERS PAGE (Admin-only) */}
      {activeAdminTab === 'users' && (
        <div className="space-y-5">
          {/* Top Total Count + Inline Status Summary + Add User */}
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 bg-[#121217] border border-white/5 rounded-2xl p-5">
            <div className="space-y-1.5">
              <p className="text-xs uppercase tracking-wider font-bold text-gray-400">
                Total Signed Up Users
              </p>
              <div className="flex flex-wrap items-baseline gap-4">
                <span className="text-3xl sm:text-4xl font-black text-white font-mono tabular-nums">
                  {users.length}
                </span>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-gray-400 tabular-nums">
                  <span>
                    <strong className="text-amber-300">{freeTrialUsersCount}</strong> Free Trial
                  </span>
                  <span>
                    <strong className="text-emerald-400">{paidUsersCount}</strong> Paid
                  </span>
                  <span>
                    <strong className="text-red-400">{expiredUsersCount}</strong> Expired
                  </span>
                  <span>
                    <strong className="text-white">{activeUsersCount}</strong> Active
                  </span>
                </div>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
              {/* Search Box by Name or Email */}
              <div className="relative min-w-[240px]">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                <input
                  type="text"
                  value={userSearchQuery}
                  onChange={(e) => setUserSearchQuery(e.target.value)}
                  placeholder="Search by name or email..."
                  className="w-full bg-[#181822] border border-white/10 rounded-xl pl-9 pr-3 py-2 text-xs sm:text-sm text-white placeholder-gray-500 focus:outline-none focus:border-[#E50914]"
                />
              </div>

              <button
                onClick={() => setIsAddUserModalOpen(true)}
                className="flex items-center justify-center gap-1.5 px-3.5 py-2 bg-[#E50914] hover:bg-red-700 text-white text-xs font-bold rounded-xl cursor-pointer shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add User</span>
              </button>
            </div>
          </div>

          {filteredUsers.length === 0 ? (
            <div className="p-10 rounded-3xl bg-[#121217] border border-white/5 text-center space-y-2">
              <Users className="w-8 h-8 mx-auto text-gray-500" />
              <p className="text-sm font-bold text-white">
                {users.length === 0 ? 'No signed up users yet' : 'No users match your search'}
              </p>
              <p className="text-xs text-gray-400">
                {users.length === 0
                  ? 'Every visitor who creates an account will appear here automatically with their 30-day free trial countdown.'
                  : 'Try searching a different name or email address.'}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-2xl bg-[#121217] border border-white/5">
              <table className="w-full text-left text-xs sm:text-sm text-gray-300">
                <thead className="bg-[#181822] text-[11px] uppercase font-bold text-gray-400 border-b border-white/5">
                  <tr>
                    <th className="py-3 px-4">Name</th>
                    <th className="py-3 px-4">Email / Phone</th>
                    <th className="py-3 px-4">Date Signed Up</th>
                    <th className="py-3 px-4">Trial Start</th>
                    <th className="py-3 px-4">Trial End</th>
                    <th className="py-3 px-4">Days Left</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4">Active</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {filteredUsers.map(({ user: u, trial }) => (
                    <tr key={u.id} className="hover:bg-white/5 transition-colors">
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-3">
                          <img
                            src={u.avatar || '/pwa-192x192.png'}
                            alt={u.name}
                            className="w-9 h-9 rounded-full object-cover shrink-0 border border-white/10"
                          />
                          <div className="min-w-0">
                            <p className="font-bold text-white truncate max-w-[160px]">{u.name}</p>
                            <p className="text-[11px] text-gray-500 truncate max-w-[160px]">
                              @{u.username || 'viewer'}
                            </p>
                          </div>
                        </div>
                      </td>

                      <td className="py-3 px-4">
                        <div className="space-y-0.5 text-xs">
                          {u.email && <p className="text-gray-200">{u.email}</p>}
                          {u.phone && <p className="text-gray-400 font-mono">{u.phone}</p>}
                          {!u.email && !u.phone && <span className="text-gray-500">—</span>}
                        </div>
                      </td>

                      <td className="py-3 px-4 text-xs text-gray-300 tabular-nums whitespace-nowrap">
                        {u.joinedDate || trial.trialStartFormatted}
                      </td>

                      <td className="py-3 px-4 text-xs text-gray-300 tabular-nums whitespace-nowrap">
                        {trial.trialStartFormatted}
                      </td>

                      <td className="py-3 px-4 text-xs text-gray-300 tabular-nums whitespace-nowrap">
                        {trial.trialEndFormatted}
                      </td>

                      <td className="py-3 px-4 font-mono tabular-nums whitespace-nowrap">
                        {trial.status === 'Paid' ? (
                          <span className="text-emerald-400 font-bold text-xs">Unlimited</span>
                        ) : trial.status === 'Expired' ? (
                          <span className="text-red-400 font-bold text-xs">0 days</span>
                        ) : (
                          <span
                            className={`font-bold text-xs ${
                              trial.isExpiringSoon ? 'text-amber-300' : 'text-white'
                            }`}
                          >
                            {trial.daysLeft} {trial.daysLeft === 1 ? 'day' : 'days'}
                          </span>
                        )}
                      </td>

                      <td className="py-3 px-4">
                        <select
                          value={trial.status}
                          onChange={(e) => setUserBillingStatus(u.id, e.target.value as TrialStatus)}
                          aria-label={`Billing status for ${u.name}`}
                          className={`text-xs font-bold rounded-lg px-2.5 py-1 border focus:outline-none cursor-pointer ${
                            trial.status === 'Paid'
                              ? 'bg-emerald-950/60 text-emerald-300 border-emerald-500/40'
                              : trial.status === 'Expired'
                                ? 'bg-red-950/60 text-red-300 border-red-500/40'
                                : 'bg-amber-950/60 text-amber-200 border-amber-500/40'
                          }`}
                        >
                          <option value="Free Trial" className="bg-[#121217] text-white">
                            Free Trial
                          </option>
                          <option value="Paid" className="bg-[#121217] text-white">
                            Paid
                          </option>
                          <option value="Expired" className="bg-[#121217] text-white">
                            Expired
                          </option>
                        </select>
                      </td>

                      <td className="py-3 px-4">
                        <button
                          onClick={() => {
                            const nextStatus = u.status === 'active' ? 'suspended' : 'active';
                            updateUser({ ...u, status: nextStatus });
                          }}
                          className={`px-2.5 py-1 rounded-lg text-[10px] font-bold uppercase transition-colors cursor-pointer whitespace-nowrap ${
                            u.status === 'active'
                              ? 'bg-emerald-950/60 text-emerald-400 border border-emerald-500/40'
                              : 'bg-red-950/60 text-red-400 border border-red-500/40'
                          }`}
                        >
                          {u.status === 'active' ? 'Active' : 'Not Active'}
                        </button>
                      </td>

                      <td className="py-3 px-4 text-right">
                        <button
                          onClick={() => {
                            if (window.confirm(`Delete user "${u.name}"?`)) {
                              deleteUser(u.id);
                            }
                          }}
                          className="p-1.5 rounded-lg bg-white/5 hover:bg-red-600/20 text-gray-400 hover:text-red-400 cursor-pointer"
                          title="Delete User"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 5: SUBSCRIPTIONS & PAYMENTS (Admin-only, hidden from Posters) */}
      {activeAdminTab === 'subscriptions' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="p-5 rounded-2xl bg-[#121217] border border-white/5">
              <div className="flex items-center justify-between text-xs text-gray-400 mb-1">
                <span>Paid Subscribers</span>
                <Crown className="w-4 h-4 text-emerald-400" />
              </div>
              <p className="text-2xl font-extrabold text-white font-mono tabular-nums">{paidUsersCount}</p>
              <p className="text-[11px] text-emerald-400 mt-1">Active VIP &amp; Standard HD</p>
            </div>

            <div className="p-5 rounded-2xl bg-[#121217] border border-white/5">
              <div className="flex items-center justify-between text-xs text-gray-400 mb-1">
                <span>On 30-Day Free Trial</span>
                <Clock className="w-4 h-4 text-amber-400" />
              </div>
              <p className="text-2xl font-extrabold text-white font-mono tabular-nums">{freeTrialUsersCount}</p>
              <p className="text-[11px] text-gray-400 mt-1">Auto-started on signup</p>
            </div>

            <div className="p-5 rounded-2xl bg-[#121217] border border-white/5">
              <div className="flex items-center justify-between text-xs text-gray-400 mb-1">
                <span>Expired Trials (Paywalled)</span>
                <Lock className="w-4 h-4 text-red-400" />
              </div>
              <p className="text-2xl font-extrabold text-white font-mono tabular-nums">{expiredUsersCount}</p>
              <p className="text-[11px] text-red-300 mt-1">Blocked until payment</p>
            </div>
          </div>

          {/* PawaPay / MTN MoMo / Airtel Money Payment Settings (Admin Only) */}
          <form
            onSubmit={handleSavePaymentSettings}
            className="p-6 rounded-2xl bg-[#121217] border border-white/10 space-y-4"
          >
            <div className="flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-[#E50914]" />
              <h3 className="text-sm font-bold text-white">
                PawaPay, MTN MoMo &amp; Airtel Money Settings (Admin Only)
              </h3>
            </div>
            <p className="text-xs text-gray-400">
              Only Admin can view or modify payment provider credentials and subscription status. Posters cannot access this section.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div>
                <label className="block text-gray-300 font-semibold mb-1.5">
                  PawaPay / MTN MoMo Merchant ID
                </label>
                <input
                  type="text"
                  value={pawaPayMerchantId}
                  onChange={(e) => setPawaPayMerchantId(e.target.value)}
                  className="w-full bg-[#181822] text-white p-2.5 rounded-xl border border-white/10 focus:outline-none focus:border-[#E50914] font-mono"
                />
              </div>
              <div>
                <label className="block text-gray-300 font-semibold mb-1.5">
                  Airtel Money Merchant Code
                </label>
                <input
                  type="text"
                  value={airtelMerchantCode}
                  onChange={(e) => setAirtelMerchantCode(e.target.value)}
                  className="w-full bg-[#181822] text-white p-2.5 rounded-xl border border-white/10 focus:outline-none focus:border-[#E50914] font-mono"
                />
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                className="px-4 py-2 bg-[#E50914] hover:bg-red-700 text-white font-bold text-xs rounded-xl cursor-pointer"
              >
                Save Payment Settings
              </button>
            </div>
          </form>

          {/* Subscriber Billing Table */}
          {users.length > 0 && (
            <div className="overflow-x-auto rounded-2xl bg-[#121217] border border-white/5">
              <table className="w-full text-left text-xs sm:text-sm text-gray-300">
                <thead className="bg-[#181822] text-[11px] uppercase font-bold text-gray-400 border-b border-white/5">
                  <tr>
                    <th className="py-3 px-4">Subscriber</th>
                    <th className="py-3 px-4">Plan</th>
                    <th className="py-3 px-4">Provider</th>
                    <th className="py-3 px-4">Trial / Billing Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {userTrialSummaries.map(({ user: u, trial }) => (
                    <tr key={u.id} className="hover:bg-white/5 transition-colors">
                      <td className="py-3 px-4">
                        <p className="font-bold text-white">{u.name}</p>
                        <p className="text-[11px] text-gray-400">{u.email || u.phone}</p>
                      </td>
                      <td className="py-3 px-4">
                        <select
                          value={u.subscription}
                          onChange={(e) =>
                            updateUser({
                              ...u,
                              subscription: e.target.value as 'MovieKart VIP' | 'Standard HD' | 'Free Pass',
                              isPaid: e.target.value !== 'Free Pass',
                              trialStatus: e.target.value !== 'Free Pass' ? 'Paid' : trial.status,
                            })
                          }
                          className="bg-black/50 text-xs font-bold text-white border border-white/10 rounded-lg px-2 py-1 focus:outline-none"
                        >
                          <option value="MovieKart VIP">MovieKart VIP</option>
                          <option value="Standard HD">Standard HD</option>
                          <option value="Free Pass">Free Pass</option>
                        </select>
                      </td>
                      <td className="py-3 px-4">
                        <span className="flex items-center gap-1.5 text-xs text-gray-300">
                          <Smartphone className="w-3.5 h-3.5 text-red-500" />
                          {u.momoProvider}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`px-2 py-0.5 rounded text-[11px] font-bold ${
                            trial.status === 'Paid'
                              ? 'bg-emerald-950/60 text-emerald-300 border border-emerald-500/40'
                              : trial.status === 'Expired'
                                ? 'bg-red-950/60 text-red-300 border border-red-500/40'
                                : 'bg-amber-950/60 text-amber-200 border border-amber-500/40'
                          }`}
                        >
                          {trial.status === 'Free Trial'
                            ? `Free Trial (${trial.daysLeft}d left)`
                            : trial.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 6: VOUCHER CODES GENERATOR & REGISTRY (Admin-only) */}
      {activeAdminTab === 'vouchers' && (() => {
        const unusedVouchers = vouchers.filter((v) => v.status === 'unused');
        const usedVouchers = vouchers.filter((v) => v.status === 'used');
        const filteredVouchers =
          voucherFilter === 'unused'
            ? unusedVouchers
            : voucherFilter === 'used'
              ? usedVouchers
              : vouchers;

        const handleCopySingleVoucher = async (code: string) => {
          try {
            await navigator.clipboard.writeText(code);
            setCopiedVoucherCode(code);
            showToast(`Copied ${code}`);
            setTimeout(() => {
              setCopiedVoucherCode((prev) => (prev === code ? null : prev));
            }, 2000);
          } catch {
            showToast(`Code: ${code}`);
          }
        };

        const handleCopyAllUnused = async () => {
          if (unusedVouchers.length === 0) {
            showToast('No unused voucher codes to copy.');
            return;
          }
          const text = unusedVouchers
            .map((v) => `${v.code} (${v.planLabel} - ${v.priceUgx.toLocaleString()} UGX)`)
            .join('\n');
          try {
            await navigator.clipboard.writeText(text);
            showToast(`Copied ${unusedVouchers.length} unused voucher codes!`);
          } catch {
            showToast('Unable to access clipboard — copy codes from the table.');
          }
        };

        const handleGenerateClick = async (e: React.FormEvent) => {
          e.preventDefault();
          setGeneratingVouchers(true);
          try {
            await generateVouchers(voucherPlanId, voucherCount);
          } finally {
            setGeneratingVouchers(false);
          }
        };

        return (
          <div className="space-y-6">
            {/* Generator Box */}
            <form
              onSubmit={handleGenerateClick}
              className="p-5 sm:p-6 rounded-2xl bg-[#121217] border border-white/10 space-y-4"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <span className="p-2 rounded-xl bg-[#E50914]/15 text-[#E50914] border border-[#E50914]/30">
                    <Ticket className="w-5 h-5" />
                  </span>
                  <div>
                    <h3 className="text-base font-extrabold text-white font-['Outfit']">
                      Voucher Codes Generator
                    </h3>
                    <p className="text-xs text-gray-400">
                      Generate unique prepaid codes for Mobile Money / WhatsApp customers.
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleCopyAllUnused}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-black font-extrabold text-xs shadow-md transition-all cursor-pointer shrink-0"
                >
                  <Copy className="w-4 h-4" />
                  <span>Copy All Unused Codes ({unusedVouchers.length})</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                <div>
                  <label className="block text-xs font-bold text-gray-300 mb-1.5">
                    Choose Plan
                  </label>
                  <select
                    value={voucherPlanId}
                    onChange={(e) => setVoucherPlanId(e.target.value as VoucherPlanId)}
                    className="w-full bg-[#181822] text-white p-2.5 rounded-xl border border-white/10 focus:outline-none focus:border-[#E50914] text-xs sm:text-sm font-semibold"
                  >
                    {VOUCHER_PLANS.map((plan) => (
                      <option key={plan.id} value={plan.id}>
                        {plan.label} - {plan.priceUgx.toLocaleString()} UGX
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-300 mb-1.5">
                    How many?
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={voucherCount}
                    onChange={(e) => setVoucherCount(Math.max(1, Math.min(100, Number(e.target.value) || 1)))}
                    className="w-full bg-[#181822] text-white p-2.5 rounded-xl border border-white/10 focus:outline-none focus:border-[#E50914] text-xs sm:text-sm font-mono font-bold"
                  />
                </div>

                <button
                  type="submit"
                  disabled={generatingVouchers}
                  className="w-full py-2.5 px-4 rounded-xl bg-[#E50914] hover:bg-red-700 disabled:opacity-50 text-white font-extrabold text-xs sm:text-sm shadow-md shadow-red-600/30 flex items-center justify-center gap-2 transition-all cursor-pointer"
                >
                  {generatingVouchers ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Plus className="w-4 h-4" />
                  )}
                  <span>Generate Codes</span>
                </button>
              </div>
            </form>

            {/* Filter Strip & Counts */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                {(['all', 'unused', 'used'] as const).map((tab) => {
                  const label =
                    tab === 'all'
                      ? `All (${vouchers.length})`
                      : tab === 'unused'
                        ? `Unused (${unusedVouchers.length})`
                        : `Used (${usedVouchers.length})`;
                  return (
                    <button
                      key={tab}
                      type="button"
                      onClick={() => setVoucherFilter(tab)}
                      className={`px-3.5 py-1.5 rounded-xl text-xs font-bold border transition-colors cursor-pointer tabular-nums ${
                        voucherFilter === tab
                          ? 'bg-[#E50914] text-white border-[#E50914]'
                          : 'bg-[#121217] text-gray-300 border-white/10 hover:border-white/25'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>

              <span className="text-xs text-gray-400">
                Formats: <code className="text-gray-200 font-mono">KART-3D-XXXX</code> ·{' '}
                <code className="text-gray-200 font-mono">KART-14D-XXXX</code> ·{' '}
                <code className="text-gray-200 font-mono">KART-30D-XXXX</code>
              </span>
            </div>

            {/* Voucher List Table */}
            {filteredVouchers.length === 0 ? (
              <div className="p-10 rounded-2xl bg-[#121217] border border-white/5 text-center space-y-2">
                <Ticket className="w-8 h-8 mx-auto text-gray-500" />
                <p className="text-sm font-bold text-white">No voucher codes found</p>
                <p className="text-xs text-gray-400">
                  Choose a plan above and click &ldquo;Generate Codes&rdquo; to create vouchers.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto rounded-2xl bg-[#121217] border border-white/5">
                <table className="w-full text-left text-xs sm:text-sm text-gray-300">
                  <thead className="bg-[#181822] text-[11px] uppercase font-bold text-gray-400 border-b border-white/5">
                    <tr>
                      <th className="py-3 px-4">Code</th>
                      <th className="py-3 px-4">Plan</th>
                      <th className="py-3 px-4">Price</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4">Used By</th>
                      <th className="py-3 px-4">Expires</th>
                      <th className="py-3 px-4 text-right">Copy</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5">
                    {filteredVouchers.map((v) => {
                      const isCopied = copiedVoucherCode === v.code;
                      return (
                        <tr key={v.code} className="hover:bg-white/5 transition-colors">
                          <td className="py-3 px-4 font-mono font-bold text-white whitespace-nowrap select-all">
                            {v.code}
                          </td>
                          <td className="py-3 px-4 font-semibold text-gray-200 whitespace-nowrap">
                            {v.planLabel}
                          </td>
                          <td className="py-3 px-4 font-mono text-gray-300 whitespace-nowrap tabular-nums">
                            {v.priceUgx.toLocaleString()} UGX
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            <span
                              className={`px-2 py-0.5 rounded text-[11px] font-bold border ${
                                v.status === 'unused'
                                  ? 'bg-emerald-950/60 text-emerald-300 border-emerald-500/40'
                                  : 'bg-white/10 text-gray-400 border-white/15'
                              }`}
                            >
                              {v.status === 'unused' ? 'Unused' : 'Used'}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-gray-300 max-w-[160px] truncate">
                            {v.usedBy || '—'}
                          </td>
                          <td className="py-3 px-4 text-gray-300 whitespace-nowrap tabular-nums">
                            {v.expiresAt ? formatOrdinalDate(v.expiresAt) : '—'}
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => handleCopySingleVoucher(v.code)}
                              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold border transition-colors cursor-pointer ${
                                isCopied
                                  ? 'bg-[#25D366]/20 text-[#25D366] border-[#25D366]/40'
                                  : 'bg-white/5 hover:bg-white/15 text-gray-200 border-white/10'
                              }`}
                            >
                              {isCopied ? (
                                <>
                                  <Check className="w-3.5 h-3.5" />
                                  <span>Copied</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3.5 h-3.5" />
                                  <span>Copy</span>
                                </>
                              )}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        );
      })()}

      {/* TAB 7: INSIGHTS (Admin-only) */}
      {activeAdminTab === 'analytics' && (
        <AdminInsightsView
          users={users}
          movies={movies}
          tvShows={tvShows}
          liveChannels={liveChannels}
          onOpenUsersTab={() => setActiveAdminTab('users')}
          onOpenAddUserModal={() => setIsAddUserModalOpen(true)}
        />
      )}

      {/* TAB 7: TEAM MEMBERS PAGE (Admin-only) */}
      {activeAdminTab === 'team' && (
        <div className="space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-[#121217] border border-white/5 rounded-2xl p-5">
            <div>
              <h3 className="text-lg font-extrabold text-white font-['Outfit']">
                Team Members &amp; Poster Permissions
              </h3>
              <p className="text-xs text-gray-400 mt-1 max-w-2xl">
                Admin has full access to everything. Posters (Helpers) can ONLY add/edit Movies, TV Shows &amp; Live TV they posted — they cannot delete Admin posts, see Users/Payments/Insights/Settings, or invite/remove members.
              </p>
            </div>
            <button
              onClick={() => {
                setInviteError(null);
                setInviteEmail('');
                setInvitePassword('');
                setIsInviteModalOpen(true);
              }}
              className="flex items-center justify-center gap-2 px-4 py-2.5 bg-[#E50914] hover:bg-red-700 text-white font-bold text-xs sm:text-sm rounded-xl shadow-md shadow-red-600/30 cursor-pointer shrink-0"
            >
              <UserPlus className="w-4 h-4" />
              <span>Invite New Member</span>
            </button>
          </div>

          <div className="overflow-x-auto rounded-2xl bg-[#121217] border border-white/5">
            <table className="w-full text-left text-xs sm:text-sm text-gray-300">
              <thead className="bg-[#181822] text-[11px] uppercase font-bold text-gray-400 border-b border-white/5">
                <tr>
                  <th className="py-3 px-4">Email</th>
                  <th className="py-3 px-4">Role</th>
                  <th className="py-3 px-4">Access Scope</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {/* Current Owner (Admin) */}
                <tr className="bg-white/[0.02]">
                  <td className="py-3.5 px-4 font-bold text-white">
                    {staffEmail || adminUser?.email || 'Admin'}
                  </td>
                  <td className="py-3.5 px-4">
                    <span className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-red-600/20 text-red-300 border border-red-500/40">
                      Admin
                    </span>
                  </td>
                  <td className="py-3.5 px-4 text-xs text-gray-400">
                    Full access: Movies, TV Shows, Live TV, Users, Payments, Insights &amp; Team
                  </td>
                  <td className="py-3.5 px-4 text-right text-xs text-gray-500 font-semibold">
                    Owner
                  </td>
                </tr>

                {/* Invited Team Members (Posters) */}
                {teamMembers.map((member) => (
                  <tr key={member.id} className="hover:bg-white/5 transition-colors">
                    <td className="py-3.5 px-4 font-semibold text-white">{member.email}</td>
                    <td className="py-3.5 px-4">
                      <span className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-amber-500/15 text-amber-300 border border-amber-500/30">
                        {member.role}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-xs text-gray-400">
                      Add Movie &amp; My Posts only (own Movies, TV Shows &amp; Live TV)
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <button
                        onClick={() => {
                          if (window.confirm(`Remove team member ${member.email}?`)) {
                            removeTeamMember(member.id);
                          }
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-950/50 hover:bg-red-600/30 text-red-300 border border-red-500/30 text-xs font-bold cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Remove</span>
                      </button>
                    </td>
                  </tr>
                ))}

                {teamMembers.length === 0 && (
                  <tr>
                    <td colSpan={4} className="py-8 px-4 text-center text-xs text-gray-400">
                      No Posters invited yet. Click &ldquo;Invite New Member&rdquo; to add a helper who can post movies.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB: SETTINGS (Admin Only) */}
      {activeAdminTab === 'settings' && (
        <div className="space-y-4">
          <div className="p-6 rounded-2xl bg-[#121217] border border-white/10 space-y-5">
            <div className="flex items-center gap-2.5">
              <Settings className="w-5 h-5 text-[#E50914]" />
              <div>
                <h2 className="text-lg font-bold text-white font-['Outfit']">App Settings</h2>
                <p className="text-xs text-gray-400">
                  Admin-only controls for MovieKart UG features. Changes apply immediately.
                </p>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-2xl bg-[#181822] border border-white/10">
              <div className="space-y-1">
                <p className="text-sm font-bold text-white">Enable Download</p>
                <p className="text-xs text-gray-400">
                  {downloadsEnabled
                    ? 'ON — Download buttons are visible on Movies, TV Shows, Player, and Downloads.'
                    : 'OFF — Download buttons are hidden everywhere and replaced with "Download coming soon - Watch Online in 240p Data Saver".'}
                </p>
              </div>

              <button
                type="button"
                onClick={() => setDownloadsEnabled(!downloadsEnabled)}
                className={`inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl font-extrabold text-xs sm:text-sm border transition-all cursor-pointer shrink-0 ${
                  downloadsEnabled
                    ? 'bg-emerald-600 hover:bg-emerald-700 text-white border-emerald-400/50 shadow-md shadow-emerald-600/20'
                    : 'bg-white/10 hover:bg-white/20 text-gray-200 border-white/15'
                }`}
              >
                <span
                  className={`w-2.5 h-2.5 rounded-full ${
                    downloadsEnabled ? 'bg-white' : 'bg-gray-400'
                  }`}
                />
                <span>Enable Download: {downloadsEnabled ? 'ON' : 'OFF'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
        </>
      )}

      {/* FORM MODAL 1: ADD CONTENT (Type: Movie / TV / Music Video) OR EDIT MOVIE / MUSIC VIDEO */}
      {isAddMovieModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md overflow-y-auto">
          <div
            className={`relative w-full bg-[#121218] border border-white/10 rounded-3xl p-6 shadow-2xl my-8 ${
              addContentType === 'tv' && tvModalMode === 'bulk' ? 'max-w-3xl' : 'max-w-2xl'
            }`}
          >
            <div className="flex items-center justify-between pb-4 border-b border-white/10 mb-4">
              <h3 className="text-lg font-bold text-white font-['Outfit']">
                {editingMovie
                  ? 'Edit Movie in Firestore'
                  : editingMusicVideo
                    ? 'Edit Music Video in Firestore'
                    : addContentType === 'music'
                      ? 'Add Music Video'
                      : addContentType === 'tv'
                        ? 'Add TV Show & Episode'
                        : 'Add Content to MovieKart'}
              </h3>
              <button
                onClick={() => {
                  setIsAddMovieModalOpen(false);
                  setEditingMovie(null);
                  setEditingMusicVideo(null);
                }}
                className="p-1 rounded-lg text-gray-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Content Type Selector: Type: Movie / TV / Music Video (plus Premiere for Admin) */}
            {!editingMovie && !editingMusicVideo && (
              <div className="mb-5 p-3 rounded-2xl bg-[#181822] border border-white/10 space-y-2">
                <label className="block text-[11px] font-extrabold uppercase tracking-wider text-gray-300">
                  {isPoster ? 'Type: Movie / TV / Music Video' : 'Type: Movie / TV / Music Video / Premiere'}
                </label>
                <div className={`grid gap-2 ${isPoster ? 'grid-cols-3' : 'grid-cols-2 sm:grid-cols-4'}`}>
                  <button
                    type="button"
                    onClick={() => setAddContentType('movie')}
                    className={`flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                      addContentType === 'movie'
                        ? 'bg-[#E50914] text-white border-[#E50914] shadow-md shadow-red-600/30'
                        : 'bg-black/40 text-gray-300 border-white/10 hover:text-white hover:border-white/25'
                    }`}
                  >
                    <Film className="w-4 h-4" />
                    <span>Movie</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setAddContentType('tv')}
                    className={`flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                      addContentType === 'tv'
                        ? 'bg-[#E50914] text-white border-[#E50914] shadow-md shadow-red-600/30'
                        : 'bg-black/40 text-gray-300 border-white/10 hover:text-white hover:border-white/25'
                    }`}
                  >
                    <Tv className="w-4 h-4" />
                    <span>TV</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setAddContentType('music')}
                    className={`flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                      addContentType === 'music'
                        ? 'bg-[#E50914] text-white border-[#E50914] shadow-md shadow-red-600/30'
                        : 'bg-black/40 text-gray-300 border-white/10 hover:text-white hover:border-white/25'
                    }`}
                  >
                    <Music className="w-4 h-4" />
                    <span>Music Video</span>
                  </button>
                  {!isPoster && (
                    <button
                      type="button"
                      onClick={() => {
                        setIsAddMovieModalOpen(false);
                        handleOpenAddPremiere();
                      }}
                      className="flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl text-xs font-bold border bg-[#25D366]/15 hover:bg-[#25D366]/25 text-[#25D366] border-[#25D366]/40 transition-all cursor-pointer"
                    >
                      <Clapperboard className="w-4 h-4" />
                      <span>Premiere</span>
                    </button>
                  )}
                </div>
              </div>
            )}

            {addContentType === 'music' ? (
              <form onSubmit={handleSaveMusicVideo} className="space-y-4 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-gray-300 font-semibold mb-1">
                      Song Title <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      value={musicForm.title}
                      onChange={(e) => setMusicForm({ ...musicForm, title: e.target.value })}
                      placeholder="e.g. Sitya Loss"
                      className="w-full bg-[#181822] text-white p-2.5 rounded-xl border border-white/10 focus:outline-none focus:border-[#E50914]"
                    />
                  </div>

                  <div>
                    <label className="block text-gray-300 font-semibold mb-1">
                      Artist Name <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      value={musicForm.artist}
                      onChange={(e) => setMusicForm({ ...musicForm, artist: e.target.value })}
                      placeholder="e.g. Eddy Kenzo"
                      className="w-full bg-[#181822] text-white p-2.5 rounded-xl border border-white/10 focus:outline-none focus:border-[#E50914]"
                    />
                  </div>

                  <div>
                    <label className="block text-gray-300 font-semibold mb-1">
                      Category <span className="text-red-500">*</span>
                    </label>
                    <select
                      value={musicForm.category}
                      onChange={(e) =>
                        setMusicForm({ ...musicForm, category: e.target.value as MusicCategory })
                      }
                      className="w-full bg-[#181822] text-white p-2.5 rounded-xl border border-white/10 focus:outline-none focus:border-[#E50914]"
                    >
                      {MUSIC_VIDEO_CATEGORIES.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-gray-300 font-semibold mb-1">
                      Duration <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      value={musicForm.duration}
                      onChange={(e) => setMusicForm({ ...musicForm, duration: e.target.value })}
                      placeholder="e.g. 3:45"
                      className="w-full bg-[#181822] text-white p-2.5 rounded-xl border border-white/10 focus:outline-none focus:border-[#E50914]"
                    />
                  </div>
                </div>

                {/* Thumbnail URL + Optional Upload */}
                <div className="p-3.5 rounded-2xl bg-[#181822] border border-white/10 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <label className="text-gray-200 font-bold flex items-center gap-1.5">
                      <UploadCloud className="w-4 h-4 text-[#E50914]" />
                      <span>Thumbnail URL *</span>
                    </label>
                    {musicForm.thumbnailUrl && !musicThumbUploading && (
                      <span className="text-[11px] text-emerald-400 flex items-center gap-1 font-semibold">
                        <CheckCircle2 className="w-3.5 h-3.5" /> Ready
                      </span>
                    )}
                  </div>
                  <div className="flex flex-col sm:flex-row gap-3 items-start sm:items-center">
                    {musicForm.thumbnailUrl && (
                      <img
                        src={toGoogleDriveThumbnailUrl(musicForm.thumbnailUrl)}
                        alt="Music thumbnail preview"
                        referrerPolicy="no-referrer"
                        className="w-20 h-14 rounded-lg object-cover border border-white/10 shrink-0 bg-black"
                      />
                    )}
                    <div className="flex-1 w-full space-y-2">
                      <label className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-white font-semibold cursor-pointer transition-colors">
                        <UploadCloud className="w-4 h-4 text-[#E50914]" />
                        <span>
                          {musicThumbUploading
                            ? `Uploading ${musicThumbProgress}%...`
                            : 'Upload Thumbnail Image (Optional)'}
                        </span>
                        <input
                          type="file"
                          accept="image/*"
                          onChange={handleMusicThumbFileChange}
                          disabled={musicThumbUploading}
                          className="hidden"
                        />
                      </label>
                      <input
                        type="url"
                        required
                        value={musicForm.thumbnailUrl}
                        onChange={(e) => setMusicForm({ ...musicForm, thumbnailUrl: e.target.value })}
                        placeholder="https://... (poster or YouTube thumbnail URL)"
                        className="w-full bg-black/50 text-white p-2 rounded-xl border border-white/10 focus:outline-none focus:border-[#E50914] font-mono text-[11px]"
                      />
                    </div>
                  </div>
                </div>

                {/* Video URL + Optional Upload */}
                <div className="p-3.5 rounded-2xl bg-[#181822] border border-white/10 space-y-2.5">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <label className="text-gray-200 font-bold flex items-center gap-1.5 flex-wrap">
                      <UploadCloud className="w-4 h-4 text-[#E50914]" />
                      <span>Video URL (Drive, R2, MP4/M3U8, Streamtape, Filemoon, or YouTube) *</span>
                      <VideoHostBadge url={musicForm.videoUrl} />
                    </label>
                    {musicForm.videoUrl && !musicVideoUploading && (
                      <span className="text-[11px] text-emerald-400 flex items-center gap-1 font-semibold">
                        <CheckCircle2 className="w-3.5 h-3.5" /> Ready
                      </span>
                    )}
                  </div>
                  <div className="space-y-2">
                    <label className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-[#E50914]/20 hover:bg-[#E50914]/30 border border-[#E50914]/40 text-white font-semibold cursor-pointer transition-colors">
                      <UploadCloud className="w-4 h-4 text-[#E50914]" />
                      <span>
                        {musicVideoUploading
                          ? `Uploading Video ${musicVideoProgress}%...`
                          : 'Upload Video File (Optional)'}
                      </span>
                      <input
                        type="file"
                        accept=".mp4,.mkv,video/*,video/x-matroska"
                        onChange={handleMusicVideoFileChange}
                        disabled={musicVideoUploading}
                        className="hidden"
                      />
                    </label>
                    <input
                      type="url"
                      required={
                        !musicForm.link480p.trim() &&
                        !musicForm.link720p.trim() &&
                        !musicForm.link1080p.trim() &&
                        !musicForm.downloadLink480p.trim() &&
                        !musicForm.downloadLink720p.trim() &&
                        !musicForm.downloadLink1080p.trim()
                      }
                      value={musicForm.videoUrl}
                      onChange={(e) => {
                        if (musicFastStart?.url === '__local__') setMusicFastStart(null);
                        setMusicForm({ ...musicForm, videoUrl: e.target.value });
                      }}
                      placeholder="https://... (Drive, R2, MP4/M3U8, Streamtape, Filemoon, MixDrop)"
                      className="w-full bg-black/50 text-white p-2 rounded-xl border border-white/10 focus:outline-none focus:border-[#E50914] font-mono text-[11px]"
                    />
                    <FastStartStatusBadge
                      result={musicFastStart?.result ?? null}
                      streamUrls={[musicForm.videoUrl, musicForm.link480p, musicForm.link720p, musicForm.link1080p]}
                      mkvUrls={[musicForm.downloadLink480p, musicForm.downloadLink720p, musicForm.downloadLink1080p]}
                    />
                    <FirebaseCorsStatusBadge
                      urls={[
                        musicForm.videoUrl,
                        musicForm.link480p,
                        musicForm.link720p,
                        musicForm.link1080p,
                        musicForm.downloadLink480p,
                        musicForm.downloadLink720p,
                        musicForm.downloadLink1080p,
                        musicForm.backupVideoUrl,
                      ]}
                    />
                    <QualityLinksFields
                      link480p={musicForm.link480p}
                      link720p={musicForm.link720p}
                      link1080p={musicForm.link1080p}
                      downloadLink480p={musicForm.downloadLink480p}
                      downloadLink720p={musicForm.downloadLink720p}
                      downloadLink1080p={musicForm.downloadLink1080p}
                      onChange={(field, value) => setMusicForm({ ...musicForm, [field]: value })}
                      onLocalInspect={(res) => setMusicFastStart({ url: '__local__', result: res })}
                      onToast={showToast}
                    />
                    <div className="pt-1">
                      <label className="block text-gray-300 font-semibold mb-1">
                        Backup Link <span className="text-gray-400 font-normal">(Legacy link — auto-used if main link fails)</span>
                      </label>
                      <input
                        type="url"
                        value={musicForm.backupVideoUrl}
                        onChange={(e) => setMusicForm({ ...musicForm, backupVideoUrl: e.target.value })}
                        placeholder="https://... or http://... backup stream URL"
                        className="w-full bg-black/50 text-white p-2 rounded-xl border border-white/10 focus:outline-none focus:border-[#E50914] font-mono text-[11px]"
                      />
                    </div>
                  </div>
                </div>

                <p className="text-[11px] text-gray-400">
                  Saved to the dedicated <strong className="text-white">Music Videos</strong> section only (will not appear in Movies).
                </p>

                <div className="flex items-center justify-end gap-2 pt-3 border-t border-white/10">
                  <button
                    type="button"
                    onClick={() => {
                      setIsAddMovieModalOpen(false);
                      setEditingMusicVideo(null);
                    }}
                    className="px-4 py-2 bg-white/5 hover:bg-white/10 text-gray-300 rounded-xl cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={musicThumbUploading || musicVideoUploading || savingMusicVideo}
                    className="px-6 py-2.5 bg-[#E50914] hover:bg-red-700 disabled:opacity-50 text-white font-bold rounded-xl shadow-md shadow-red-600/30 flex items-center gap-2 cursor-pointer"
                  >
                    {savingMusicVideo && <Loader2 className="w-4 h-4 animate-spin" />}
                    <span>{editingMusicVideo ? 'Save Music Video' : 'Publish Music Video'}</span>
                  </button>
                </div>
              </form>
            ) : addContentType === 'tv' ? (
              <div>
                {renderTVModeToggle()}
                {tvModalMode === 'bulk' ? (
                  renderBulkTVSection()
                ) : (
              <form noValidate onSubmit={handleSaveTVShow} className="space-y-3.5 text-xs">
                {tvSaveError && (
                  <div className="p-3 rounded-xl bg-red-950/60 border border-red-500 text-red-200 text-xs font-semibold flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                    <span>{tvSaveError}</span>
                  </div>
                )}

                <div>
                  <label className="block text-gray-300 font-semibold mb-1">
                    TV Show Title <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={tvShowForm.title}
                    onChange={(e) => {
                      setTvFieldErrors((prev) => ({ ...prev, title: false }));
                      setTvShowForm({ ...tvShowForm, title: e.target.value });
                    }}
                    placeholder="e.g. Kampala Nights"
                    className={`w-full bg-[#181822] text-white p-2.5 rounded-xl border focus:outline-none ${
                      tvFieldErrors.title
                        ? 'border-red-500 ring-1 ring-red-500 bg-red-950/20'
                        : 'border-white/10 focus:border-[#E50914]'
                    }`}
                  />
                  {tvFieldErrors.title && (
                    <p className="text-[11px] text-red-400 mt-1">Show Title is required.</p>
                  )}
                </div>

                {/* Language, Conditional VJ Name & Genre */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-xl bg-[#181822] border border-white/10">
                  <div>
                    <label className="block text-gray-300 font-semibold mb-1.5">
                      Language <span className="text-red-500">*</span>
                    </label>
                    <div className="grid grid-cols-2 gap-1.5">
                      {(['English Original', 'VJ Luganda'] as MovieLanguage[]).map((lang) => (
                        <button
                          key={lang}
                          type="button"
                          onClick={() => setTvShowForm({ ...tvShowForm, language: lang })}
                          className={`py-2 px-2.5 rounded-lg text-[11px] font-bold border transition-all cursor-pointer ${
                            tvShowForm.language === lang
                              ? 'bg-[#E50914] text-white border-[#E50914]'
                              : 'bg-black/40 text-gray-300 border-white/10 hover:text-white'
                          }`}
                        >
                          {lang}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <label className="block text-gray-300 font-semibold mb-1.5">Genre</label>
                    <select
                      value={tvShowForm.englishGenre}
                      onChange={(e) =>
                        setTvShowForm({
                          ...tvShowForm,
                          englishGenre: e.target.value as EnglishGenre,
                        })
                      }
                      className="w-full bg-black/50 text-white p-2 rounded-lg border border-white/10 focus:outline-none focus:border-[#E50914] text-[11px] font-semibold"
                    >
                      {ENGLISH_GENRE_ROWS.map((row) => (
                        <option key={row.value} value={row.value}>
                          {row.value}
                        </option>
                      ))}
                    </select>
                  </div>
                  {tvShowForm.language === 'VJ Luganda' && (
                    <div className="sm:col-span-2">
                      <label className="block text-gray-300 font-semibold mb-1.5">
                        VJ Name <span className="text-red-500">*</span>
                      </label>
                      <select
                        value={tvShowForm.vjName}
                        onChange={(e) => setTvShowForm({ ...tvShowForm, vjName: e.target.value })}
                        className="w-full bg-black/50 text-white p-2 rounded-lg border border-white/10 focus:outline-none focus:border-[#E50914] text-[11px] font-semibold"
                      >
                        {NAMED_VJS.map((vj) => (
                          <option key={vj} value={vj}>
                            {vj}
                          </option>
                        ))}
                        <option value="Other VJs">Other VJs</option>
                      </select>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-gray-300 font-semibold mb-1">
                      Season # <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="number"
                      min={1}
                      value={tvShowForm.seasonNumber}
                      onChange={(e) => {
                        setTvFieldErrors((prev) => ({ ...prev, seasonNumber: false }));
                        setTvShowForm({ ...tvShowForm, seasonNumber: Number(e.target.value) });
                      }}
                      className={`w-full bg-[#181822] text-white p-2.5 rounded-xl border focus:outline-none ${
                        tvFieldErrors.seasonNumber
                          ? 'border-red-500 ring-1 ring-red-500 bg-red-950/20'
                          : 'border-white/10 focus:border-[#E50914]'
                      }`}
                    />
                  </div>
                  <div>
                    <label className="block text-gray-300 font-semibold mb-1">
                      Episode Number <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="number"
                      min={1}
                      value={tvShowForm.episodeNumber}
                      onChange={(e) => {
                        setTvFieldErrors((prev) => ({ ...prev, episodeNumber: false }));
                        setTvShowForm({ ...tvShowForm, episodeNumber: Number(e.target.value) });
                      }}
                      className={`w-full bg-[#181822] text-white p-2.5 rounded-xl border focus:outline-none ${
                        tvFieldErrors.episodeNumber
                          ? 'border-red-500 ring-1 ring-red-500 bg-red-950/20'
                          : 'border-white/10 focus:border-[#E50914]'
                      }`}
                    />
                    <p className="text-[10px] text-gray-400 mt-1">
                      Overrides filename &amp; Drive order
                    </p>
                  </div>
                  <div>
                    <label className="block text-gray-300 font-semibold mb-1">
                      Episode Title <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="text"
                      value={tvShowForm.episodeTitle}
                      onChange={(e) => {
                        setTvFieldErrors((prev) => ({ ...prev, episodeTitle: false }));
                        setTvShowForm({ ...tvShowForm, episodeTitle: e.target.value });
                      }}
                      placeholder="e.g. Episode 1"
                      className={`w-full bg-[#181822] text-white p-2.5 rounded-xl border focus:outline-none ${
                        tvFieldErrors.episodeTitle
                          ? 'border-red-500 ring-1 ring-red-500 bg-red-950/20'
                          : 'border-white/10 focus:border-[#E50914]'
                      }`}
                    />
                  </div>
                  <div>
                    <label className="block text-gray-300 font-semibold mb-1">Duration</label>
                    <input
                      type="text"
                      value={tvShowForm.duration}
                      onChange={(e) => setTvShowForm({ ...tvShowForm, duration: e.target.value })}
                      placeholder="e.g. 45min"
                      className="w-full bg-[#181822] text-white p-2.5 rounded-xl border border-white/10 focus:outline-none focus:border-[#E50914]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-gray-300 font-semibold mb-1">
                    Poster URL <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="url"
                    value={tvShowForm.poster}
                    onChange={(e) => {
                      setTvFieldErrors((prev) => ({ ...prev, poster: false }));
                      setTvShowForm({ ...tvShowForm, poster: e.target.value });
                    }}
                    placeholder="https://..."
                    className={`w-full bg-[#181822] text-white p-2.5 rounded-xl border focus:outline-none font-mono text-[11px] ${
                      tvFieldErrors.poster
                        ? 'border-red-500 ring-1 ring-red-500 bg-red-950/20'
                        : 'border-white/10 focus:border-[#E50914]'
                    }`}
                  />
                  {tvFieldErrors.poster && (
                    <p className="text-[11px] text-red-400 mt-1">Poster URL is required.</p>
                  )}
                </div>

                <div
                  className={`p-3.5 rounded-2xl bg-[#181822] border space-y-2.5 ${
                    tvFieldErrors.streams ? 'border-red-500 ring-1 ring-red-500 bg-red-950/20' : 'border-white/10'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-gray-200 font-bold">Video Links (Any HTTPS Host) *</span>
                    <span className="text-[10px] text-emerald-300">Drive · R2 · MP4/M3U8 · Streamtape · Filemoon</span>
                  </div>
                  {[
                    { label: '480p Link', key: 'link480p' as const },
                    { label: '720p Link', key: 'link720p' as const },
                    { label: '1080p Link', key: 'link1080p' as const },
                  ].map((q) => {
                    const val = tvShowForm[q.key];
                    return (
                      <div key={q.key} className="space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <label className="block text-[11px] font-semibold text-gray-300">{q.label}</label>
                          <VideoHostBadge url={val} />
                        </div>
                        <input
                          type="url"
                          value={val}
                          onChange={(e) => {
                            setTvFieldErrors((prev) => ({ ...prev, streams: false }));
                            setTvShowForm({ ...tvShowForm, [q.key]: e.target.value });
                          }}
                          placeholder={`https://... ${q.label} (Drive, R2, MP4, Streamtape, Filemoon)`}
                          className="w-full bg-black/50 text-white p-2 rounded-lg border border-white/10 focus:outline-none focus:border-[#E50914] font-mono text-[11px]"
                        />
                        {isMkvUrl(val) && (
                          <p className="text-[11px] font-bold text-amber-300 flex items-center gap-1">
                            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                            <span>{MKV_UPLOAD_WARNING}</span>
                          </p>
                        )}
                      </div>
                    );
                  })}
                  {tvFieldErrors.streams && (
                    <p className="text-[11px] text-red-400 font-semibold">
                      Provide at least one video URL (480p, 720p, or 1080p).
                    </p>
                  )}

                  <div className="pt-1 border-t border-white/10 space-y-1">
                    <label className="block text-[11px] font-semibold text-amber-300">
                      Download MKV (optional)
                    </label>
                    <input
                      type="url"
                      value={tvShowForm.downloadMkvUrl}
                      onChange={(e) => setTvShowForm({ ...tvShowForm, downloadMkvUrl: e.target.value })}
                      placeholder="https://... .mkv download link for VLC"
                      className="w-full bg-black/50 text-white p-2 rounded-lg border border-white/10 focus:outline-none focus:border-amber-400 font-mono text-[11px]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-gray-300 font-semibold mb-1">Description</label>
                  <textarea
                    rows={2}
                    value={tvShowForm.synopsis}
                    onChange={(e) => setTvShowForm({ ...tvShowForm, synopsis: e.target.value })}
                    placeholder="Show or episode description..."
                    className="w-full bg-[#181822] text-white p-2.5 rounded-xl border border-white/10 focus:outline-none focus:border-[#E50914]"
                  />
                </div>

                {queuedEpisodes.length > 0 && (
                  <div className="p-3 rounded-xl bg-emerald-950/30 border border-emerald-500/30 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold text-emerald-300">
                        Queued Episodes ({queuedEpisodes.length}) — ready to save
                      </span>
                      <button
                        type="button"
                        onClick={() => setQueuedEpisodes([])}
                        className="text-[10px] text-gray-400 hover:text-white cursor-pointer"
                      >
                        Clear Queue
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {queuedEpisodes.map((ep, idx) => (
                        <span
                          key={`${ep.seasonNumber}-${ep.episodeNumber}-${idx}`}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-black/50 border border-white/10 text-[11px] text-gray-200"
                        >
                          <strong className="text-emerald-400">
                            S{ep.seasonNumber}E{ep.episodeNumber}
                          </strong>
                          <span>{ep.episodeTitle}</span>
                          <span className="text-gray-400">({ep.duration})</span>
                          <button
                            type="button"
                            onClick={() =>
                              setQueuedEpisodes((prev) => prev.filter((_, i) => i !== idx))
                            }
                            className="text-gray-400 hover:text-red-400 cursor-pointer"
                            aria-label="Remove queued episode"
                          >
                            ×
                          </button>
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-white/10">
                  <button
                    type="button"
                    onClick={() => {
                      const l480 = tvShowForm.link480p.trim();
                      const l720 = tvShowForm.link720p.trim();
                      const l1080 = tvShowForm.link1080p.trim();
                      const dlMkv = tvShowForm.downloadMkvUrl.trim();
                      const stream = l720 || l480 || l1080 || tvShowForm.videoUrl.trim() || dlMkv;
                      if (!tvShowForm.episodeTitle.trim() || !stream) {
                        setTvSaveError('Enter Episode Title and at least one Google Drive / video link before adding another episode.');
                        return;
                      }
                      setTvSaveError('');
                      setTvFieldErrors((prev) => ({ ...prev, episodeTitle: false, streams: false }));
                      setQueuedEpisodes((prev) => [
                        ...prev,
                        {
                          seasonNumber: Number(tvShowForm.seasonNumber) || 1,
                          episodeNumber: Number(tvShowForm.episodeNumber) || 1,
                          episodeTitle: tvShowForm.episodeTitle.trim(),
                          duration: tvShowForm.duration.trim() || '45min',
                          videoUrl: stream,
                          link480p: l480,
                          link720p: l720,
                          link1080p: l1080,
                          downloadMkvUrl: dlMkv,
                        },
                      ]);
                      setTvShowForm((prev) => ({
                        ...prev,
                        episodeNumber: (Number(prev.episodeNumber) || 1) + 1,
                        episodeTitle: '',
                        videoUrl: '',
                        link480p: '',
                        link720p: '',
                        link1080p: '',
                        downloadMkvUrl: '',
                      }));
                    }}
                    className="px-3.5 py-2 bg-white/10 hover:bg-white/15 text-white font-bold rounded-xl border border-white/15 cursor-pointer"
                  >
                    + Add Another Episode
                  </button>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setIsAddMovieModalOpen(false)}
                      className="px-4 py-2 bg-white/5 hover:bg-white/10 text-gray-300 rounded-xl cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={tvPosterUploading || tvVideoUploading || savingTVShow}
                      className="px-6 py-2.5 bg-[#E50914] hover:bg-red-700 disabled:opacity-50 text-white font-bold rounded-xl shadow-md shadow-red-600/30 flex items-center gap-2 cursor-pointer"
                    >
                      {savingTVShow && <Loader2 className="w-4 h-4 animate-spin" />}
                      <span>
                        {queuedEpisodes.length > 0
                          ? `Save ${queuedEpisodes.length + (tvShowForm.episodeTitle.trim() ? 1 : 0)} Episodes`
                          : 'Save TV Episode'}
                      </span>
                    </button>
                  </div>
                </div>
              </form>
                )}
              </div>
            ) : (
            <form noValidate onSubmit={handleSaveMovie} className="space-y-4 text-xs">
              {movieSaveError && (
                <div className="p-3 rounded-xl bg-red-950/60 border border-red-500 text-red-200 text-xs font-semibold flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                  <span>{movieSaveError}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-gray-300 font-semibold mb-1">
                    Title <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={movieForm.title}
                    onChange={(e) => {
                      setMovieFieldErrors((prev) => ({ ...prev, title: false }));
                      setMovieForm({ ...movieForm, title: e.target.value });
                    }}
                    placeholder="e.g. Kampala Speed 2"
                    className={`w-full bg-[#181822] text-white p-2.5 rounded-xl border focus:outline-none ${
                      movieFieldErrors.title
                        ? 'border-red-500 ring-1 ring-red-500 bg-red-950/20'
                        : 'border-white/10 focus:border-[#E50914]'
                    }`}
                  />
                  {movieFieldErrors.title && (
                    <p className="text-[11px] text-red-400 mt-1">Title is required.</p>
                  )}
                </div>

                <div>
                  <label className="block text-gray-300 font-semibold mb-1">
                    Year <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="number"
                    min={1900}
                    max={2100}
                    value={movieForm.year}
                    onChange={(e) => {
                      setMovieFieldErrors((prev) => ({ ...prev, year: false }));
                      setMovieForm({ ...movieForm, year: Number(e.target.value) });
                    }}
                    className={`w-full bg-[#181822] text-white p-2.5 rounded-xl border focus:outline-none ${
                      movieFieldErrors.year
                        ? 'border-red-500 ring-1 ring-red-500 bg-red-950/20'
                        : 'border-white/10 focus:border-[#E50914]'
                    }`}
                  />
                  {movieFieldErrors.year && (
                    <p className="text-[11px] text-red-400 mt-1">Valid year is required.</p>
                  )}
                </div>
              </div>

              {/* Poster URL + Optional Upload */}
              <div
                className={`p-3.5 rounded-2xl bg-[#181822] border space-y-2.5 ${
                  movieFieldErrors.posterUrl
                    ? 'border-red-500 ring-1 ring-red-500 bg-red-950/20'
                    : 'border-white/10'
                }`}
              >
                <div className="flex items-center justify-between">
                  <label className="text-gray-200 font-bold flex items-center gap-1.5">
                    <UploadCloud className="w-4 h-4 text-[#E50914]" />
                    <span>Poster URL <span className="text-red-500">*</span></span>
                  </label>
                  <label className="text-[10px] font-bold px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-white cursor-pointer">
                    {posterUploading ? `Uploading ${posterUploadProgress}%...` : 'Upload Image'}
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handlePosterFileChange}
                      disabled={posterUploading}
                      className="hidden"
                    />
                  </label>
                </div>
                <div className="flex items-center gap-3">
                  {movieForm.posterUrl && (
                    <img
                      src={toGoogleDriveThumbnailUrl(movieForm.posterUrl)}
                      alt="Poster preview"
                      referrerPolicy="no-referrer"
                      className="w-10 h-14 rounded-lg object-cover border border-white/10 shrink-0"
                    />
                  )}
                  <input
                    type="url"
                    value={movieForm.posterUrl}
                    onChange={(e) => {
                      setMovieFieldErrors((prev) => ({ ...prev, posterUrl: false }));
                      setMovieForm({ ...movieForm, posterUrl: e.target.value });
                    }}
                    placeholder="https://..."
                    className="w-full bg-black/50 text-white p-2 rounded-xl border border-white/10 focus:outline-none focus:border-[#E50914] font-mono text-[11px]"
                  />
                </div>
                {movieFieldErrors.posterUrl && (
                  <p className="text-[11px] text-red-400">Poster URL is required.</p>
                )}
              </div>

              {/* Description */}
              <div>
                <label className="block text-gray-300 font-semibold mb-1">
                  Description <span className="text-red-500">*</span>
                </label>
                <textarea
                  rows={3}
                  value={movieForm.description}
                  onChange={(e) => {
                    setMovieFieldErrors((prev) => ({ ...prev, description: false }));
                    setMovieForm({ ...movieForm, description: e.target.value });
                  }}
                  placeholder="Enter movie description..."
                  className={`w-full bg-[#181822] text-white p-2.5 rounded-xl border focus:outline-none ${
                    movieFieldErrors.description
                      ? 'border-red-500 ring-1 ring-red-500 bg-red-950/20'
                      : 'border-white/10 focus:border-[#E50914]'
                  }`}
                />
                {movieFieldErrors.description && (
                  <p className="text-[11px] text-red-400 mt-1">Description is required.</p>
                )}
              </div>

              {/* Streaming MP4 Links (480p / 720p / 1080p) + Download MKV (optional) */}
              <div
                className={`p-3.5 rounded-2xl bg-[#181822] border space-y-3 ${
                  movieFieldErrors.streams
                    ? 'border-red-500 ring-1 ring-red-500 bg-red-950/20'
                    : 'border-white/10'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-gray-200 font-bold">
                    Streaming Video Links (Any HTTPS Host) <span className="text-red-500">*</span>
                  </span>
                  <span className="text-[10px] text-emerald-300 font-semibold">
                    Drive · R2 · MP4/M3U8 · Streamtape · Filemoon · MixDrop
                  </span>
                </div>

                {[
                  { label: '480p Link', field: 'link480p' as const },
                  { label: '720p Link', field: 'link720p' as const },
                  { label: '1080p Link', field: 'link1080p' as const },
                ].map((tier) => {
                  const val = movieForm[tier.field];
                  return (
                    <div key={tier.field} className="space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 flex-wrap">
                          <label className="text-[11px] font-semibold text-gray-300">
                            {tier.label}
                          </label>
                          <VideoHostBadge url={val} />
                        </div>
                        <label className="text-[10px] font-bold px-2 py-0.5 rounded bg-[#E50914]/25 hover:bg-[#E50914]/40 text-white cursor-pointer border border-[#E50914]/40">
                          {videoUploading && tier.field === 'link720p'
                            ? `${videoUploadProgress}%`
                            : `Upload ${tier.label.split(' ')[0]}`}
                          <input
                            type="file"
                            accept=".mp4,.mkv,video/*,video/x-matroska"
                            onChange={async (e) => {
                              const file = e.target.files?.[0];
                              e.target.value = '';
                              if (!file) return;
                              if (isMkvFile(file)) {
                                showToast(MKV_UPLOAD_WARNING);
                              }
                              setVideoUploading(true);
                              setVideoUploadProgress(0);
                              try {
                                const url = await uploadFileToStorage(file, 'videos', (pct) => {
                                  setVideoUploadProgress(Math.round(pct));
                                });
                                setMovieFieldErrors((prev) => ({ ...prev, streams: false }));
                                setMovieForm((prev) => ({ ...prev, [tier.field]: url }));
                                showToast(`${tier.label} uploaded!`);
                              } catch (err) {
                                const realErr = formatRealError(err);
                                setMovieSaveError(realErr);
                                showToast(realErr);
                              } finally {
                                setVideoUploading(false);
                              }
                            }}
                            disabled={videoUploading}
                            className="hidden"
                          />
                        </label>
                      </div>
                      <input
                        type="url"
                        value={val}
                        onChange={(e) => {
                          setMovieFieldErrors((prev) => ({ ...prev, streams: false }));
                          setMovieForm({ ...movieForm, [tier.field]: e.target.value });
                        }}
                        placeholder={`https://... ${tier.label} (Drive, R2, MP4, Streamtape, Filemoon)`}
                        className="w-full bg-black/50 text-white p-2 rounded-xl border border-white/10 focus:outline-none focus:border-[#E50914] font-mono text-[11px]"
                      />
                      {isMkvUrl(val) && (
                        <p className="text-[11px] font-bold text-amber-300 flex items-center gap-1">
                          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                          <span>{MKV_UPLOAD_WARNING}</span>
                        </p>
                      )}
                    </div>
                  );
                })}

                {movieFieldErrors.streams && (
                  <p className="text-[11px] text-red-400 font-semibold">
                    Enter at least one video URL (480p, 720p, or 1080p).
                  </p>
                )}

                <div className="pt-2 border-t border-white/10 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-[11px] font-bold text-amber-300">
                      Download MKV (optional)
                    </label>
                    <label className="text-[10px] font-bold px-2 py-0.5 rounded bg-amber-500/20 hover:bg-amber-500/35 text-amber-200 cursor-pointer border border-amber-400/40">
                      Upload MKV
                      <input
                        type="file"
                        accept=".mkv,video/x-matroska"
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          e.target.value = '';
                          if (!file) return;
                          setVideoUploading(true);
                          setVideoUploadProgress(0);
                          try {
                            const url = await uploadFileToStorage(file, 'videos', (pct) => {
                              setVideoUploadProgress(Math.round(pct));
                            });
                            setMovieForm((prev) => ({ ...prev, downloadMkvUrl: url }));
                            showToast('MKV download file uploaded!');
                          } catch (err) {
                            const realErr = formatRealError(err);
                            setMovieSaveError(realErr);
                            showToast(realErr);
                          } finally {
                            setVideoUploading(false);
                          }
                        }}
                        disabled={videoUploading}
                        className="hidden"
                      />
                    </label>
                  </div>
                  <input
                    type="url"
                    value={movieForm.downloadMkvUrl}
                    onChange={(e) => setMovieForm({ ...movieForm, downloadMkvUrl: e.target.value })}
                    placeholder="https://... .mkv link for Download / VLC"
                    className="w-full bg-black/50 text-white p-2 rounded-xl border border-white/10 focus:outline-none focus:border-amber-400 font-mono text-[11px]"
                  />
                </div>
              </div>

              {/* 2 New Fields ONLY: Movie Language + Conditional English Genre */}
              <div className="rounded-2xl bg-[#181822] border border-white/10 p-3.5 space-y-3">
                <div>
                  <label className="block text-xs font-bold text-gray-200 mb-2">
                    Movie Language
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    {(['VJ Luganda', 'English Original'] as MovieLanguage[]).map((lang) => {
                      const active = movieForm.language === lang;
                      return (
                        <button
                          key={lang}
                          type="button"
                          onClick={() => setMovieForm({ ...movieForm, language: lang })}
                          className={`py-2 px-3 rounded-xl text-xs font-extrabold border transition-all cursor-pointer ${
                            active
                              ? 'bg-[#E50914] text-white border-[#E50914] shadow-md shadow-red-600/25'
                              : 'bg-black/40 text-gray-300 border-white/10 hover:bg-white/10 hover:text-white'
                          }`}
                        >
                          {lang}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {movieForm.language === 'English Original' && (
                  <div className="pt-2 border-t border-white/10">
                    <label className="block text-xs font-bold text-gray-200 mb-2">
                      Genre
                    </label>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {ENGLISH_GENRE_ROWS.map((row) => {
                        const active = movieForm.englishGenre === row.value;
                        return (
                          <button
                            key={row.value}
                            type="button"
                            onClick={() =>
                              setMovieForm({ ...movieForm, englishGenre: row.value })
                            }
                            className={`py-2 px-2.5 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                              active
                                ? 'bg-[#E50914] text-white border-[#E50914] shadow-md shadow-red-600/25'
                                : 'bg-black/40 text-gray-300 border-white/10 hover:bg-white/10 hover:text-white'
                            }`}
                          >
                            {row.value}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* Hero Banner Slide toggle (Max 5) */}
              <div className="rounded-2xl bg-[#181822] border border-white/10 p-3.5">
                {(() => {
                  const otherBannerCount = countBannerMoviesExcluding(editingMovie?.id);
                  const totalUsed = otherBannerCount + (movieForm.showInBanner ? 1 : 0);
                  return (
                    <label className="flex items-center justify-between gap-2 cursor-pointer">
                      <span className="flex items-center gap-2 text-gray-200 font-semibold">
                        <input
                          type="checkbox"
                          checked={movieForm.showInBanner}
                          onChange={(e) => {
                            const nextChecked = e.target.checked;
                            if (nextChecked && otherBannerCount >= 5) {
                              showToast('Maximum 5 movies allowed in Hero Banner. Uncheck one first.');
                              return;
                            }
                            setMovieForm({ ...movieForm, showInBanner: nextChecked });
                          }}
                          className="rounded accent-[#E50914]"
                        />
                        <span>Show in Hero Banner</span>
                      </span>
                      <span className="text-[11px] text-gray-400 tabular-nums">
                        {totalUsed} / 5 max
                      </span>
                    </label>
                  );
                })()}
              </div>

              {/* Optional Genre, VJ, Trailer & Flags */}
              <div className="rounded-2xl bg-[#181822] border border-white/10 p-3 space-y-3">
                <button
                  type="button"
                  onClick={() => setShowMovieExtras((prev) => !prev)}
                  className="w-full flex items-center justify-between text-left text-xs font-bold text-gray-300 hover:text-white cursor-pointer"
                >
                  <span>More Options (Genre, VJ, Trailer URL, Flags)</span>
                  <span className="text-[11px] text-gray-400">{showMovieExtras ? 'Hide' : 'Show'}</span>
                </button>

                {showMovieExtras && (
                  <div className="space-y-3 pt-2 border-t border-white/10">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-gray-300 font-semibold mb-1">Genre</label>
                        <select
                          value={movieForm.genre}
                          onChange={(e) => setMovieForm({ ...movieForm, genre: e.target.value as Genre })}
                          className="w-full bg-black/50 text-white p-2 rounded-xl border border-white/10 focus:outline-none"
                        >
                          <option value="Action">Action</option>
                          <option value="Drama">Drama</option>
                          <option value="Sci-Fi">Sci-Fi</option>
                          <option value="Comedy">Comedy</option>
                          <option value="Ugandan Hits">Ugandan Hits 🇺🇬</option>
                          <option value="Thriller">Thriller</option>
                          <option value="Animation">Animation</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-gray-300 font-semibold mb-1">Duration</label>
                        <input
                          type="text"
                          value={movieForm.duration}
                          onChange={(e) => setMovieForm({ ...movieForm, duration: e.target.value })}
                          placeholder="1h 45m"
                          className="w-full bg-black/50 text-white p-2 rounded-xl border border-white/10 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-gray-300 font-semibold mb-1">VJ Commentator</label>
                        <select
                          value={movieForm.vjName}
                          onChange={(e) => setMovieForm({ ...movieForm, vjName: e.target.value })}
                          className="w-full bg-black/50 text-white p-2 rounded-xl border border-white/10 focus:outline-none"
                        >
                          {NAMED_VJS.map((vj) => (
                            <option key={vj} value={vj}>{vj}</option>
                          ))}
                          <option value="Other VJs">Other VJs</option>
                          <option value="Original English">Original Studio Track</option>
                        </select>
                      </div>
                    </div>

                    <div>
                      <label className="block text-gray-300 font-semibold mb-1">Trailer URL (Optional)</label>
                      <input
                        type="url"
                        value={movieForm.trailerUrl}
                        onChange={(e) => setMovieForm({ ...movieForm, trailerUrl: e.target.value })}
                        placeholder="https://www.youtube.com/watch?v=... or MP4"
                        className="w-full bg-black/50 text-white p-2 rounded-xl border border-white/10 focus:outline-none font-mono text-[11px]"
                      />
                    </div>

                    <div className="flex flex-wrap items-center gap-4">
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={movieForm.isTrending}
                          onChange={(e) => setMovieForm({ ...movieForm, isTrending: e.target.checked })}
                          className="rounded accent-[#E50914]"
                        />
                        <span>Trending</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={movieForm.isFeatured}
                          onChange={(e) => setMovieForm({ ...movieForm, isFeatured: e.target.checked })}
                          className="rounded accent-[#E50914]"
                        />
                        <span>Featured</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={movieForm.isUgandanExclusive}
                          onChange={(e) => setMovieForm({ ...movieForm, isUgandanExclusive: e.target.checked })}
                          className="rounded accent-[#E50914]"
                        />
                        <span>Ugandan Exclusive</span>
                      </label>
                    </div>
                  </div>
                )}
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-white/10">
                <button
                  type="button"
                  onClick={() => setIsAddMovieModalOpen(false)}
                  className="px-4 py-2 bg-white/5 hover:bg-white/10 text-gray-300 rounded-xl cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={posterUploading || videoUploading || savingMovie}
                  className="px-6 py-2.5 bg-[#E50914] hover:bg-red-700 disabled:opacity-50 text-white font-bold rounded-xl shadow-md shadow-red-600/30 flex items-center gap-2 cursor-pointer"
                >
                  {savingMovie && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>{editingMovie ? 'Save Changes' : 'Save Movie'}</span>
                </button>
              </div>
            </form>
            )}
          </div>
        </div>
      )}

      {/* FORM MODAL 2: ADD / EDIT TV SHOW & EPISODE */}
      {isAddTVShowModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md overflow-y-auto">
          <div
            className={`relative w-full bg-[#121218] border border-white/10 rounded-3xl p-6 shadow-2xl my-8 ${
              tvModalMode === 'bulk' ? 'max-w-3xl' : 'max-w-xl'
            }`}
          >
            <div className="flex items-center justify-between pb-3 border-b border-white/10 mb-4">
              <div className="flex items-center gap-2">
                <Tv className="w-5 h-5 text-[#E50914]" />
                <h3 className="text-lg font-bold text-white font-['Outfit']">
                  {editingTVShow ? `Edit TV Show: ${editingTVShow.title}` : 'Add TV Show & Episode'}
                </h3>
              </div>
              <button
                onClick={() => {
                  setIsAddTVShowModalOpen(false);
                  setEditingTVShow(null);
                  setEditingEpisodeKey('__new__');
                  setTvModalMode('single');
                }}
                className="p-1 rounded-lg text-gray-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {renderTVModeToggle()}

            {tvModalMode === 'bulk' ? (
              renderBulkTVSection()
            ) : (
            <form noValidate onSubmit={handleSaveTVShow} className="space-y-3.5 text-xs">
              {tvSaveError && (
                <div className="p-3 rounded-xl bg-red-950/60 border border-red-500 text-red-200 text-xs font-semibold flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                  <span>{tvSaveError}</span>
                </div>
              )}

              {editingTVShow && editingTVShow.seasons.length > 0 && (
                <div className="p-3 rounded-xl bg-[#181822] border border-white/10 space-y-2">
                  <label className="block text-gray-300 font-bold">
                    Select Episode to Edit (or Add New Episode)
                  </label>
                  <div className="flex items-center gap-2">
                    <select
                      value={editingEpisodeKey}
                      onChange={(e) => {
                        const key = e.target.value;
                        setEditingEpisodeKey(key);
                        setTvFieldErrors({});
                        if (key === '__new__') {
                          const lastSea = editingTVShow.seasons[editingTVShow.seasons.length - 1];
                          setTvShowForm((prev) => ({
                            ...prev,
                            seasonNumber: lastSea?.seasonNumber || 1,
                            episodeNumber: (lastSea?.episodes.length || 0) + 1,
                            episodeTitle: '',
                            videoUrl: '',
                            link480p: '',
                            link720p: '',
                            link1080p: '',
                            downloadMkvUrl: '',
                            downloadLink480p: '',
                            downloadLink720p: '',
                            downloadLink1080p: '',
                            backupVideoUrl: ''
                          }));
                          return;
                        }
                        const [sStr, eStr] = key.split(':');
                        const sea = editingTVShow.seasons.find((x) => x.seasonNumber === Number(sStr));
                        const ep = sea?.episodes.find((x) => x.episodeNumber === Number(eStr));
                        if (ep) {
                          const ep480 = ep.qualities?.['480p'] || ep.link480p || '';
                          const ep720 = ep.qualities?.['720p'] || ep.link720p || (!ep.qualities?.['480p'] && !ep.qualities?.['1080p'] ? ep.videoUrl || '' : '');
                          const ep1080 = ep.qualities?.['1080p'] || ep.link1080p || '';
                          const epMkv = ep.downloadMkvUrl || ep.downloadLink720p || ep.downloadLink480p || ep.downloadLink1080p || '';
                          setTvShowForm((prev) => ({
                            ...prev,
                            seasonNumber: Number(sStr),
                            episodeNumber: ep.episodeNumber,
                            episodeTitle: ep.title,
                            duration: ep.duration || '42m',
                            synopsis: ep.synopsis || prev.synopsis,
                            videoUrl: ep.videoUrl || '',
                            link480p: ep480,
                            link720p: ep720,
                            link1080p: ep1080,
                            downloadMkvUrl: epMkv,
                            downloadLink480p: ep.downloadLink480p || '',
                            downloadLink720p: ep.downloadLink720p || epMkv,
                            downloadLink1080p: ep.downloadLink1080p || '',
                            backupVideoUrl: ep.backupVideoUrl || ''
                          }));
                        }
                      }}
                      className="flex-1 bg-black/50 text-white p-2 rounded-lg border border-white/10 focus:outline-none"
                    >
                      {sortSeasonsAndEpisodes(editingTVShow.seasons).flatMap((sea) =>
                        sea.episodes.map((ep) => (
                          <option
                            key={`${sea.seasonNumber}:${ep.id || ep.episodeNumber}`}
                            value={`${sea.seasonNumber}:${ep.episodeNumber}`}
                          >
                            S{sea.seasonNumber} · Ep {ep.manualEpisodeNumber ?? ep.episodeNumber} — {ep.title}
                          </option>
                        ))
                      )}
                      <option value="__new__">+ Add New Episode to this Show</option>
                    </select>
                    {editingEpisodeKey !== '__new__' && (
                      <button
                        type="button"
                        onClick={async () => {
                          const [sStr, eStr] = editingEpisodeKey.split(':');
                          if (!window.confirm(`Delete Season ${sStr} Episode ${eStr}?`)) return;
                          const nextSeasons = editingTVShow.seasons
                            .map((sea) =>
                              sea.seasonNumber === Number(sStr)
                                ? {
                                    ...sea,
                                    episodes: sea.episodes.filter(
                                      (ep) => ep.episodeNumber !== Number(eStr)
                                    )
                                  }
                                : sea
                            )
                            .filter((sea) => sea.episodes.length > 0);
                          try {
                            await updateTVShow({ ...editingTVShow, seasons: nextSeasons });
                            setIsAddTVShowModalOpen(false);
                            setEditingTVShow(null);
                          } catch (err) {
                            setTvSaveError(formatRealError(err));
                          }
                        }}
                        className="px-2.5 py-2 rounded-lg bg-red-950/60 hover:bg-red-700 text-red-200 border border-red-500/40 font-bold cursor-pointer shrink-0"
                        title="Delete Episode"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-gray-300 font-semibold mb-1">
                    TV Show Title <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={tvShowForm.title}
                    onChange={(e) => {
                      setTvFieldErrors((prev) => ({ ...prev, title: false }));
                      setTvShowForm({ ...tvShowForm, title: e.target.value });
                    }}
                    placeholder="e.g. Kampala Hustle: The Series"
                    className={`w-full bg-[#181822] text-white p-2.5 rounded-xl border focus:outline-none ${
                      tvFieldErrors.title
                        ? 'border-red-500 ring-1 ring-red-500 bg-red-950/20'
                        : 'border-white/10 focus:border-[#E50914]'
                    }`}
                  />
                  {tvFieldErrors.title && (
                    <p className="text-[11px] text-red-400 mt-1">Show Title is required.</p>
                  )}
                </div>

                <div>
                  <label className="block text-gray-300 font-semibold mb-1">Year</label>
                  <input
                    type="number"
                    min={1900}
                    max={2100}
                    value={tvShowForm.year}
                    onChange={(e) => setTvShowForm({ ...tvShowForm, year: Number(e.target.value) })}
                    className="w-full bg-[#181822] text-white p-2.5 rounded-xl border border-white/10 focus:outline-none focus:border-[#E50914]"
                  />
                </div>
              </div>

              {/* Language, Conditional VJ Name & Genre */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-xl bg-[#181822] border border-white/10">
                <div>
                  <label className="block text-gray-300 font-semibold mb-1.5">
                    Language <span className="text-red-500">*</span>
                  </label>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(['English Original', 'VJ Luganda'] as MovieLanguage[]).map((lang) => (
                      <button
                        key={lang}
                        type="button"
                        onClick={() => setTvShowForm({ ...tvShowForm, language: lang })}
                        className={`py-2 px-2.5 rounded-lg text-[11px] font-bold border transition-all cursor-pointer ${
                          tvShowForm.language === lang
                            ? 'bg-[#E50914] text-white border-[#E50914]'
                            : 'bg-black/40 text-gray-300 border-white/10 hover:text-white'
                        }`}
                      >
                        {lang}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <label className="block text-gray-300 font-semibold mb-1.5">Genre</label>
                  <select
                    value={tvShowForm.englishGenre}
                    onChange={(e) =>
                      setTvShowForm({
                        ...tvShowForm,
                        englishGenre: e.target.value as EnglishGenre,
                      })
                    }
                    className="w-full bg-black/50 text-white p-2 rounded-lg border border-white/10 focus:outline-none focus:border-[#E50914] text-[11px] font-semibold"
                  >
                    {ENGLISH_GENRE_ROWS.map((row) => (
                      <option key={row.value} value={row.value}>
                        {row.value}
                      </option>
                    ))}
                  </select>
                </div>
                {tvShowForm.language === 'VJ Luganda' && (
                  <div className="sm:col-span-2">
                    <label className="block text-gray-300 font-semibold mb-1.5">
                      VJ Name <span className="text-red-500">*</span>
                    </label>
                    <select
                      value={tvShowForm.vjName}
                      onChange={(e) => setTvShowForm({ ...tvShowForm, vjName: e.target.value })}
                      className="w-full bg-black/50 text-white p-2 rounded-lg border border-white/10 focus:outline-none focus:border-[#E50914] text-[11px] font-semibold"
                    >
                      {NAMED_VJS.map((vj) => (
                        <option key={vj} value={vj}>
                          {vj}
                        </option>
                      ))}
                      <option value="Other VJs">Other VJs</option>
                    </select>
                  </div>
                )}
              </div>

              <div
                className={`p-3 rounded-xl bg-[#181822] border space-y-2 ${
                  tvFieldErrors.poster
                    ? 'border-red-500 ring-1 ring-red-500 bg-red-950/20'
                    : 'border-white/10'
                }`}
              >
                <div className="flex items-center justify-between">
                  <label className="block text-gray-300 font-semibold">
                    Poster URL <span className="text-red-500">*</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-white cursor-pointer text-[10px] font-bold">
                    <UploadCloud className="w-3.5 h-3.5 text-[#E50914]" />
                    <span>{tvPosterUploading ? `${tvPosterProgress}%` : 'Upload Poster'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleTVPosterUpload}
                      disabled={tvPosterUploading}
                      className="hidden"
                    />
                  </label>
                </div>
                <input
                  type="url"
                  value={tvShowForm.poster}
                  onChange={(e) => {
                    setTvFieldErrors((prev) => ({ ...prev, poster: false }));
                    setTvShowForm({ ...tvShowForm, poster: e.target.value });
                  }}
                  placeholder="https://..."
                  className="w-full bg-black/50 text-white p-2 rounded-lg border border-white/10 focus:outline-none focus:border-[#E50914] font-mono text-[11px]"
                />
                {tvFieldErrors.poster && (
                  <p className="text-[11px] text-red-400">Poster URL is required.</p>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3 p-3 bg-red-950/20 border border-red-500/20 rounded-xl">
                <div>
                  <label className="block text-red-400 font-bold mb-1">
                    Season Number <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={tvShowForm.seasonNumber}
                    onChange={(e) => {
                      setTvFieldErrors((prev) => ({ ...prev, seasonNumber: false }));
                      setTvShowForm({ ...tvShowForm, seasonNumber: Number(e.target.value) });
                    }}
                    className={`w-full bg-[#181822] text-white p-2.5 rounded-lg border focus:outline-none font-mono text-sm ${
                      tvFieldErrors.seasonNumber
                        ? 'border-red-500 ring-1 ring-red-500 bg-red-950/20'
                        : 'border-white/10 focus:border-[#E50914]'
                    }`}
                  />
                </div>

                <div>
                  <label className="block text-red-400 font-bold mb-1">
                    Episode Number <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={tvShowForm.episodeNumber}
                    onChange={(e) => {
                      setTvFieldErrors((prev) => ({ ...prev, episodeNumber: false }));
                      setTvShowForm({ ...tvShowForm, episodeNumber: Number(e.target.value) });
                    }}
                    className={`w-full bg-[#181822] text-white p-2.5 rounded-lg border focus:outline-none font-mono text-sm ${
                      tvFieldErrors.episodeNumber
                        ? 'border-red-500 ring-1 ring-red-500 bg-red-950/20'
                        : 'border-white/10 focus:border-[#E50914]'
                    }`}
                  />
                  <p className="text-[10px] text-amber-300/90 mt-1">
                    Manual override — replaces filename &amp; Drive order
                  </p>
                </div>
              </div>

              <div>
                <label className="block text-gray-300 font-semibold mb-1">
                  Episode Title <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  value={tvShowForm.episodeTitle}
                  onChange={(e) => {
                    setTvFieldErrors((prev) => ({ ...prev, episodeTitle: false }));
                    setTvShowForm({ ...tvShowForm, episodeTitle: e.target.value });
                  }}
                  placeholder="e.g. Pilot: The Nakasero Drop"
                  className={`w-full bg-[#181822] text-white p-2.5 rounded-xl border focus:outline-none ${
                    tvFieldErrors.episodeTitle
                      ? 'border-red-500 ring-1 ring-red-500 bg-red-950/20'
                      : 'border-white/10 focus:border-[#E50914]'
                  }`}
                />
                {tvFieldErrors.episodeTitle && (
                  <p className="text-[11px] text-red-400 mt-1">Episode Title is required.</p>
                )}
              </div>

              <div
                className={`p-3 rounded-xl bg-[#181822] border space-y-2.5 ${
                  tvFieldErrors.streams
                    ? 'border-red-500 ring-1 ring-red-500 bg-red-950/20'
                    : 'border-white/10'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="block text-gray-200 font-bold">
                    Streaming Video Links (Any HTTPS Host) <span className="text-red-500">*</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#E50914]/20 hover:bg-[#E50914]/30 text-white cursor-pointer text-[10px] font-bold">
                    <UploadCloud className="w-3.5 h-3.5 text-[#E50914]" />
                    <span>{tvVideoUploading ? `${tvVideoProgress}%` : 'Upload Episode MP4'}</span>
                    <input
                      type="file"
                      accept=".mp4,.mkv,video/*,video/x-matroska"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (!file) return;
                        if (isMkvFile(file)) {
                          showToast(MKV_UPLOAD_WARNING);
                        }
                        setTvVideoUploading(true);
                        setTvVideoProgress(0);
                        try {
                          const url = await uploadFileToStorage(file, 'videos', (p) =>
                            setTvVideoProgress(Math.round(p))
                          );
                          setTvFieldErrors((prev) => ({ ...prev, streams: false }));
                          setTvShowForm((prev) => ({ ...prev, link720p: url }));
                          showToast('Episode 720p uploaded!');
                        } catch (err) {
                          const realErr = formatRealError(err);
                          setTvSaveError(realErr);
                          showToast(realErr);
                        } finally {
                          setTvVideoUploading(false);
                        }
                      }}
                      disabled={tvVideoUploading}
                      className="hidden"
                    />
                  </label>
                </div>

                {[
                  { label: '480p Link', field: 'link480p' as const },
                  { label: '720p Link', field: 'link720p' as const },
                  { label: '1080p Link', field: 'link1080p' as const },
                ].map((tier) => {
                  const val = tvShowForm[tier.field];
                  return (
                    <div key={tier.field} className="space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <label className="block text-[11px] font-semibold text-gray-300">
                          {tier.label}
                        </label>
                        <VideoHostBadge url={val} />
                      </div>
                      <input
                        type="url"
                        value={val}
                        onChange={(e) => {
                          setTvFieldErrors((prev) => ({ ...prev, streams: false }));
                          setTvShowForm({ ...tvShowForm, [tier.field]: e.target.value });
                        }}
                        placeholder={`https://... ${tier.label} (Drive, R2, MP4, Streamtape, Filemoon)`}
                        className="w-full bg-black/50 text-white p-2 rounded-lg border border-white/10 focus:outline-none focus:border-[#E50914] font-mono text-[11px]"
                      />
                      {isMkvUrl(val) && (
                        <p className="text-[11px] font-bold text-amber-300 flex items-center gap-1">
                          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                          <span>{MKV_UPLOAD_WARNING}</span>
                        </p>
                      )}
                    </div>
                  );
                })}

                {tvFieldErrors.streams && (
                  <p className="text-[11px] text-red-400 font-semibold">
                    Enter at least one video URL (480p, 720p, or 1080p).
                  </p>
                )}

                <div className="pt-2 border-t border-white/10 space-y-1">
                  <label className="block text-[11px] font-bold text-amber-300">
                    Download MKV (optional)
                  </label>
                  <input
                    type="url"
                    value={tvShowForm.downloadMkvUrl}
                    onChange={(e) => setTvShowForm({ ...tvShowForm, downloadMkvUrl: e.target.value })}
                    placeholder="https://... .mkv link for Download / VLC"
                    className="w-full bg-black/50 text-white p-2 rounded-lg border border-white/10 focus:outline-none focus:border-amber-400 font-mono text-[11px]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-gray-400 font-medium mb-1">Description</label>
                <textarea
                  rows={2}
                  value={tvShowForm.synopsis}
                  onChange={(e) => setTvShowForm({ ...tvShowForm, synopsis: e.target.value })}
                  placeholder="Brief show or episode description..."
                  className="w-full bg-[#181822] text-white p-2.5 rounded-xl border border-white/10 focus:outline-none focus:border-[#E50914]"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-white/10">
                <button
                  type="button"
                  onClick={() => {
                    setIsAddTVShowModalOpen(false);
                    setEditingTVShow(null);
                    setEditingEpisodeKey('__new__');
                  }}
                  className="px-4 py-2 bg-white/5 hover:bg-white/10 text-gray-300 rounded-xl cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={tvPosterUploading || tvVideoUploading || savingTVShow}
                  className="px-6 py-2 bg-[#E50914] hover:bg-red-700 disabled:opacity-50 text-white font-bold rounded-xl shadow-md shadow-red-600/30 cursor-pointer flex items-center gap-2"
                >
                  {savingTVShow && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>
                    {savingTVShow
                      ? 'Saving...'
                      : editingTVShow && editingEpisodeKey !== '__new__'
                        ? 'Save Changes'
                        : 'Publish Episode'}
                  </span>
                </button>
              </div>
            </form>
            )}
          </div>
        </div>
      )}

      {/* FORM MODAL 3: ADD USER (Admin-only) */}
      {!isPoster && isAddUserModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md">
          <div className="relative w-full max-w-md bg-[#121218] border border-white/10 rounded-3xl p-6 shadow-2xl">
            <div className="flex items-center justify-between pb-3 border-b border-white/10 mb-4">
              <h3 className="text-base font-bold text-white font-['Outfit']">
                Add New User Account
              </h3>
              <button
                onClick={() => setIsAddUserModalOpen(false)}
                className="p-1 rounded-lg text-gray-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveUser} className="space-y-3 text-xs">
              <div>
                <label className="block text-gray-400 mb-1">Full Name</label>
                <input
                  type="text"
                  required
                  value={userForm.name}
                  onChange={(e) => setUserForm({ ...userForm, name: e.target.value })}
                  placeholder="e.g. Ssekandi Emmanuel"
                  className="w-full bg-[#181822] text-white p-2.5 rounded-xl border border-white/10 focus:outline-none focus:border-[#E50914]"
                />
              </div>

              <div>
                <label className="block text-gray-400 mb-1">Email Address</label>
                <input
                  type="email"
                  required
                  value={userForm.email}
                  onChange={(e) => setUserForm({ ...userForm, email: e.target.value })}
                  placeholder="emmanuel@ugmail.com"
                  className="w-full bg-[#181822] text-white p-2.5 rounded-xl border border-white/10 focus:outline-none focus:border-[#E50914]"
                />
              </div>

              <div>
                <label className="block text-gray-400 mb-1">Uganda Phone (MoMo)</label>
                <input
                  type="tel"
                  required
                  value={userForm.phone}
                  onChange={(e) => setUserForm({ ...userForm, phone: e.target.value })}
                  placeholder="+256 7..."
                  className="w-full bg-[#181822] text-white p-2.5 rounded-xl border border-white/10 focus:outline-none focus:border-[#E50914]"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-gray-400 mb-1">Subscription Plan</label>
                  <select
                    value={userForm.subscription}
                    onChange={(e) => setUserForm({ ...userForm, subscription: e.target.value as any })}
                    className="w-full bg-[#181822] text-white p-2 rounded-xl border border-white/10 focus:outline-none"
                  >
                    <option value="MovieKart VIP">MovieKart VIP</option>
                    <option value="Standard HD">Standard HD</option>
                    <option value="Free Pass">Free Pass</option>
                  </select>
                </div>

                <div>
                  <label className="block text-gray-400 mb-1">Billing Provider</label>
                  <select
                    value={userForm.momoProvider}
                    onChange={(e) => setUserForm({ ...userForm, momoProvider: e.target.value as any })}
                    className="w-full bg-[#181822] text-white p-2 rounded-xl border border-white/10 focus:outline-none"
                  >
                    <option value="MTN Mobile Money">MTN MoMo</option>
                    <option value="Airtel Money">Airtel Money</option>
                  </select>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-white/10">
                <button
                  type="button"
                  onClick={() => setIsAddUserModalOpen(false)}
                  className="px-4 py-2 bg-white/5 hover:bg-white/10 text-gray-300 rounded-xl cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-[#E50914] hover:bg-red-700 text-white font-bold rounded-xl shadow-md shadow-red-600/30 cursor-pointer"
                >
                  Save User
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* FORM MODAL 4: ADD / EDIT LIVE TV CHANNEL */}
      {isLiveTVModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md overflow-y-auto">
          <div className="relative w-full max-w-lg bg-[#121218] border border-white/10 rounded-3xl p-6 shadow-2xl my-8">
            <div className="flex items-center justify-between pb-3 border-b border-white/10 mb-4">
              <div className="flex items-center gap-2">
                <Radio className="w-5 h-5 text-[#E50914]" />
                <h3 className="text-lg font-bold text-white font-['Outfit']">
                  {editingLiveChannel ? `Edit ${editingLiveChannel.name}` : 'Add Live TV Channel'}
                </h3>
              </div>
              <button
                onClick={() => {
                  setIsLiveTVModalOpen(false);
                  setEditingLiveChannel(null);
                }}
                className="p-1 rounded-lg text-gray-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveLiveChannel} className="space-y-4 text-xs">
              <div>
                <label className="block text-gray-300 font-semibold mb-1">
                  Channel Name <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={liveForm.name}
                  onChange={(e) => setLiveForm({ ...liveForm, name: e.target.value })}
                  placeholder="e.g. NTV Uganda"
                  className="w-full bg-[#181822] text-white p-2.5 rounded-xl border border-white/10 focus:outline-none focus:border-[#E50914]"
                />
              </div>

              <div className="p-3 rounded-xl bg-[#181822] border border-white/10 space-y-2">
                <label className="block text-gray-300 font-semibold">
                  Channel Logo URL (or Upload Image)
                </label>
                <div className="flex items-center gap-3">
                  {liveForm.logoUrl && (
                    <img
                      src={toGoogleDriveThumbnailUrl(liveForm.logoUrl)}
                      alt="Logo preview"
                      referrerPolicy="no-referrer"
                      className="w-16 h-10 rounded-lg object-cover border border-white/10 shrink-0 bg-black"
                    />
                  )}
                  <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-white font-semibold cursor-pointer">
                    <UploadCloud className="w-3.5 h-3.5 text-[#E50914]" />
                    <span>{liveLogoUploading ? 'Uploading...' : 'Upload Logo File'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleLiveLogoUpload}
                      disabled={liveLogoUploading}
                      className="hidden"
                    />
                  </label>
                </div>
                <input
                  type="text"
                  value={liveForm.logoUrl}
                  onChange={(e) => setLiveForm({ ...liveForm, logoUrl: e.target.value })}
                  placeholder="https://... or data:image/svg+xml..."
                  className="w-full bg-black/50 text-white p-2 rounded-lg border border-white/10 focus:outline-none focus:border-[#E50914] font-mono text-[11px]"
                />
              </div>

              <div>
                <label className="block text-gray-300 font-semibold mb-1">
                  YouTube Channel Live URL or Video URL <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={liveForm.youtubeLiveUrl}
                  onChange={(e) => setLiveForm({ ...liveForm, youtubeLiveUrl: e.target.value })}
                  placeholder="https://www.youtube.com/@ntvuganda/live"
                  className="w-full bg-[#181822] text-white p-2.5 rounded-xl border border-white/10 focus:outline-none focus:border-[#E50914] font-mono text-[11px]"
                />
                {liveForm.youtubeLiveUrl.trim() && (
                  <p className="text-[10px] text-emerald-400 mt-1 font-mono truncate">
                    Auto-resolves live stream or latest video if offline ({toYouTubeEmbedUrl(liveForm.youtubeLiveUrl)})
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-gray-400 font-medium mb-1">
                    Watching Now Count
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={liveForm.watchingNow}
                    onChange={(e) => setLiveForm({ ...liveForm, watchingNow: Number(e.target.value) })}
                    className="w-full bg-[#181822] text-white p-2.5 rounded-xl border border-white/10 focus:outline-none focus:border-[#E50914] font-mono"
                  />
                </div>

                <div className="flex items-end pb-2">
                  <label className="flex items-center gap-2 cursor-pointer text-gray-200 font-semibold">
                    <input
                      type="checkbox"
                      checked={liveForm.isLive}
                      onChange={(e) => setLiveForm({ ...liveForm, isLive: e.target.checked })}
                      className="rounded accent-[#E50914]"
                    />
                    <span>Show RED LIVE Badge</span>
                  </label>
                </div>
              </div>

              <div>
                <label className="block text-gray-400 font-medium mb-1">Description</label>
                <input
                  type="text"
                  value={liveForm.description}
                  onChange={(e) => setLiveForm({ ...liveForm, description: e.target.value })}
                  placeholder="e.g. Live Ugandan news, Akawungeezi & talk shows"
                  className="w-full bg-[#181822] text-white p-2.5 rounded-xl border border-white/10 focus:outline-none focus:border-[#E50914]"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-white/10">
                <button
                  type="button"
                  onClick={() => {
                    setIsLiveTVModalOpen(false);
                    setEditingLiveChannel(null);
                  }}
                  className="px-4 py-2 bg-white/5 hover:bg-white/10 text-gray-300 rounded-xl cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={liveLogoUploading || savingLiveChannel}
                  className="px-5 py-2.5 bg-[#E50914] hover:bg-red-700 disabled:opacity-50 text-white font-bold rounded-xl shadow-md shadow-red-600/30 flex items-center gap-2 cursor-pointer"
                >
                  {savingLiveChannel && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>{editingLiveChannel ? 'Save Channel Changes' : 'Publish Live Channel'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* FORM MODAL 5: INVITE NEW TEAM MEMBER (Admin-only) */}
      {!isPoster && isInviteModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md">
          <div className="relative w-full max-w-md bg-[#121218] border border-white/10 rounded-3xl p-6 shadow-2xl">
            <div className="flex items-center justify-between pb-3 border-b border-white/10 mb-4">
              <div className="flex items-center gap-2">
                <UserPlus className="w-5 h-5 text-[#E50914]" />
                <h3 className="text-base font-bold text-white font-['Outfit']">
                  Invite New Member
                </h3>
              </div>
              <button
                onClick={() => setIsInviteModalOpen(false)}
                className="p-1 rounded-lg text-gray-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleInviteSubmit} className="space-y-4 text-xs">
              <div>
                <label className="block text-gray-300 font-semibold mb-1.5">
                  Email <span className="text-red-500">*</span>
                </label>
                <div className="relative">
                  <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                  <input
                    type="email"
                    required
                    value={inviteEmail}
                    onChange={(e) => setInviteEmail(e.target.value)}
                    placeholder="helper@moviekart.ug"
                    className="w-full bg-[#181822] text-white pl-9 pr-3 py-2.5 rounded-xl border border-white/10 focus:outline-none focus:border-[#E50914]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-gray-300 font-semibold mb-1.5">Role</label>
                <input
                  type="text"
                  value="Poster"
                  readOnly
                  className="w-full bg-black/50 text-amber-300 font-bold px-3 py-2.5 rounded-xl border border-amber-500/30 cursor-not-allowed"
                />
                <p className="text-[11px] text-gray-500 mt-1">
                  Poster can only add/edit their own Movies, TV Shows &amp; Live TV. No access to Users, Payments, Insights, Settings, or Team Members.
                </p>
              </div>

              <div>
                <label className="block text-gray-300 font-semibold mb-1.5">
                  Password <span className="text-red-500">*</span>
                </label>
                <div className="relative">
                  <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                  <input
                    type={showInvitePassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    value={invitePassword}
                    onChange={(e) => setInvitePassword(e.target.value)}
                    placeholder="Min 6 characters"
                    className="w-full bg-[#181822] text-white pl-9 pr-10 py-2.5 rounded-xl border border-white/10 focus:outline-none focus:border-[#E50914]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowInvitePassword(!showInvitePassword)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-white cursor-pointer"
                  >
                    {showInvitePassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {inviteError && (
                <div className="flex items-start gap-2 p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-300">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{inviteError}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-white/10">
                <button
                  type="button"
                  onClick={() => setIsInviteModalOpen(false)}
                  className="px-4 py-2 bg-white/5 hover:bg-white/10 text-gray-300 rounded-xl cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={inviteSubmitting}
                  className="px-5 py-2.5 bg-[#E50914] hover:bg-red-700 disabled:opacity-60 text-white font-bold rounded-xl shadow-md shadow-red-600/30 flex items-center gap-2 cursor-pointer"
                >
                  {inviteSubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>Send Invite</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* FORM MODAL: ADMIN > ADD / EDIT FREE PREMIERE */}
      {isPremiereModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md overflow-y-auto">
          <div className="relative w-full max-w-2xl bg-[#121218] border border-white/10 rounded-3xl p-6 shadow-2xl my-8">
            <div className="flex items-center justify-between pb-4 border-b border-white/10 mb-4">
              <h3 className="text-lg font-bold text-white font-['Outfit'] flex items-center gap-2">
                <Clapperboard className="w-5 h-5 text-[#25D366]" />
                <span>{editingPremiere ? 'Edit Free Premiere' : 'Add Premiere (100% FREE)'}</span>
              </h3>
              <button
                type="button"
                onClick={() => {
                  setIsPremiereModalOpen(false);
                  setEditingPremiere(null);
                }}
                className="p-1 rounded-lg text-gray-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="mb-4 px-3.5 py-2.5 rounded-xl bg-[#25D366]/10 border border-[#25D366]/30 text-xs text-emerald-200 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-[#25D366] shrink-0" />
              <span>
                All Premieres are <strong className="text-white">100% FREE by default</strong> — no payment, no subscription, no coins, and no login required to watch.
              </span>
            </div>

            <form onSubmit={handleSavePremiere} className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-gray-300 font-semibold mb-1">
                    Premiere Title <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={premiereForm.title}
                    onChange={(e) => setPremiereForm({ ...premiereForm, title: e.target.value })}
                    placeholder="e.g. Kampala Night Heist — Grand Premiere"
                    className="w-full bg-[#181822] text-white p-2.5 rounded-xl border border-white/10 focus:outline-none focus:border-[#25D366]"
                  />
                </div>

                <div>
                  <label className="block text-gray-300 font-semibold mb-1">Premiere Status</label>
                  <select
                    value={premiereForm.statusOverride}
                    onChange={(e) =>
                      setPremiereForm({
                        ...premiereForm,
                        statusOverride: e.target.value as PremiereStatusMode,
                      })
                    }
                    className="w-full bg-[#181822] text-white p-2.5 rounded-xl border border-white/10 focus:outline-none focus:border-[#25D366]"
                  >
                    <option value="auto">Auto (Follow Scheduled Start Time)</option>
                    <option value="live">LIVE Now (&ldquo;Join now - FREE&rdquo;)</option>
                    <option value="upcoming">UPCOMING (&ldquo;Remind Me - FREE&rdquo; + Countdown)</option>
                    <option value="past">PAST (&ldquo;Watch the movie - FREE&rdquo;)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-gray-300 font-semibold mb-1">
                    Start Date &amp; Time
                  </label>
                  <input
                    type="datetime-local"
                    value={premiereForm.startTimeLocal}
                    onChange={(e) =>
                      setPremiereForm({ ...premiereForm, startTimeLocal: e.target.value })
                    }
                    className="w-full bg-[#181822] text-white p-2.5 rounded-xl border border-white/10 focus:outline-none focus:border-[#25D366]"
                  />
                </div>

                <div>
                  <label className="block text-gray-300 font-semibold mb-1">Genre</label>
                  <input
                    type="text"
                    value={premiereForm.genre}
                    onChange={(e) => setPremiereForm({ ...premiereForm, genre: e.target.value })}
                    placeholder="e.g. Ugandan Hits, Action, Drama"
                    className="w-full bg-[#181822] text-white p-2.5 rounded-xl border border-white/10 focus:outline-none focus:border-[#25D366]"
                  />
                </div>

                <div>
                  <label className="block text-gray-300 font-semibold mb-1">VJ / Host (Optional)</label>
                  <input
                    type="text"
                    value={premiereForm.vjName}
                    onChange={(e) => setPremiereForm({ ...premiereForm, vjName: e.target.value })}
                    placeholder="e.g. VJ Junior"
                    className="w-full bg-[#181822] text-white p-2.5 rounded-xl border border-white/10 focus:outline-none focus:border-[#25D366]"
                  />
                </div>

                <div>
                  <label className="block text-gray-300 font-semibold mb-1">Display Duration</label>
                  <input
                    type="text"
                    value={premiereForm.duration}
                    onChange={(e) => setPremiereForm({ ...premiereForm, duration: e.target.value })}
                    placeholder="e.g. 2h 00m"
                    className="w-full bg-[#181822] text-white p-2.5 rounded-xl border border-white/10 focus:outline-none focus:border-[#25D366]"
                  />
                </div>

                <div>
                  <label className="block text-gray-300 font-semibold mb-1">
                    Live Window (Minutes)
                  </label>
                  <input
                    type="number"
                    min={15}
                    max={600}
                    value={premiereForm.durationMinutes}
                    onChange={(e) =>
                      setPremiereForm({
                        ...premiereForm,
                        durationMinutes: Math.max(15, Number(e.target.value) || 120),
                      })
                    }
                    className="w-full bg-[#181822] text-white p-2.5 rounded-xl border border-white/10 focus:outline-none focus:border-[#25D366]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-gray-300 font-semibold mb-1">
                  Poster / Cover Image URL
                </label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="url"
                    value={premiereForm.posterUrl}
                    onChange={(e) => setPremiereForm({ ...premiereForm, posterUrl: e.target.value })}
                    placeholder="https://... poster image URL"
                    className="flex-1 bg-[#181822] text-white p-2.5 rounded-xl border border-white/10 focus:outline-none focus:border-[#25D366]"
                  />
                  <label className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-white font-bold cursor-pointer shrink-0">
                    <UploadCloud className="w-4 h-4 text-[#25D366]" />
                    <span>
                      {premierePosterUploading ? `${premierePosterProgress}%` : 'Upload Poster'}
                    </span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handlePremierePosterUpload}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label className="block text-gray-300 font-semibold">
                    Video URL (Drive, R2, MP4/M3U8, Streamtape, Filemoon, or YouTube)
                  </label>
                  <VideoHostBadge url={premiereForm.videoUrl} />
                </div>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="url"
                    value={premiereForm.videoUrl}
                    onChange={(e) => {
                      if (premiereFastStart?.url === '__local__') setPremiereFastStart(null);
                      setPremiereForm({ ...premiereForm, videoUrl: e.target.value });
                    }}
                    placeholder="https://... (Drive, R2, MP4, Streamtape, Filemoon, YouTube)"
                    className="flex-1 bg-[#181822] text-white p-2.5 rounded-xl border border-white/10 focus:outline-none focus:border-[#25D366]"
                  />
                  <label className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-white font-bold cursor-pointer shrink-0">
                    <UploadCloud className="w-4 h-4 text-[#E50914]" />
                    <span>
                      {premiereVideoUploading ? `${premiereVideoProgress}%` : 'Upload Video'}
                    </span>
                    <input
                      type="file"
                      accept=".mp4,.mkv,video/*,video/x-matroska"
                      onChange={handlePremiereVideoUpload}
                      className="hidden"
                    />
                  </label>
                </div>
                <FastStartStatusBadge
                  result={premiereFastStart?.result ?? null}
                  streamUrls={[premiereForm.videoUrl, premiereForm.link480p, premiereForm.link720p, premiereForm.link1080p]}
                  mkvUrls={[premiereForm.downloadLink480p, premiereForm.downloadLink720p, premiereForm.downloadLink1080p]}
                />
                <FirebaseCorsStatusBadge
                  urls={[
                    premiereForm.videoUrl,
                    premiereForm.link480p,
                    premiereForm.link720p,
                    premiereForm.link1080p,
                    premiereForm.downloadLink480p,
                    premiereForm.downloadLink720p,
                    premiereForm.downloadLink1080p,
                    premiereForm.backupVideoUrl,
                  ]}
                />
              </div>

              <QualityLinksFields
                link480p={premiereForm.link480p}
                link720p={premiereForm.link720p}
                link1080p={premiereForm.link1080p}
                downloadLink480p={premiereForm.downloadLink480p}
                downloadLink720p={premiereForm.downloadLink720p}
                downloadLink1080p={premiereForm.downloadLink1080p}
                onChange={(field, value) => setPremiereForm({ ...premiereForm, [field]: value })}
                onLocalInspect={(res) => setPremiereFastStart({ url: '__local__', result: res })}
                onToast={showToast}
              />

              <div>
                <label className="block text-gray-300 font-semibold mb-1">
                  Backup Link <span className="text-gray-400 font-normal">(Legacy link — Optional)</span>
                </label>
                <input
                  type="url"
                  value={premiereForm.backupVideoUrl}
                  onChange={(e) =>
                    setPremiereForm({ ...premiereForm, backupVideoUrl: e.target.value })
                  }
                  placeholder="https://... or http://... backup stream if main premiere link fails"
                  className="w-full bg-[#181822] text-white p-2.5 rounded-xl border border-white/10 focus:outline-none focus:border-[#25D366]"
                />
              </div>

              <div>
                <label className="block text-gray-300 font-semibold mb-1">Description</label>
                <textarea
                  rows={3}
                  value={premiereForm.description}
                  onChange={(e) =>
                    setPremiereForm({ ...premiereForm, description: e.target.value })
                  }
                  placeholder="Short synopsis about this free MovieKart UG Premiere..."
                  className="w-full bg-[#181822] text-white p-2.5 rounded-xl border border-white/10 focus:outline-none focus:border-[#25D366]"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-white/10">
                <button
                  type="button"
                  onClick={() => {
                    setIsPremiereModalOpen(false);
                    setEditingPremiere(null);
                  }}
                  className="px-4 py-2 bg-white/5 hover:bg-white/10 text-gray-300 rounded-xl cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingPremiere || premierePosterUploading || premiereVideoUploading}
                  className="px-5 py-2.5 bg-[#25D366] hover:bg-[#1ebe5d] disabled:opacity-60 text-black font-extrabold rounded-xl shadow-md shadow-[#25D366]/25 flex items-center gap-2 cursor-pointer"
                >
                  {savingPremiere && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>{editingPremiere ? 'Save Premiere' : 'Publish FREE Premiere'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
