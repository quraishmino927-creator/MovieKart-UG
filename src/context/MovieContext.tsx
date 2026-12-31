import React, { createContext, useContext, useState, useEffect, useRef, useCallback, ReactNode } from 'react';
import {
  collection,
  onSnapshot,
  addDoc,
  updateDoc,
  deleteDoc,
  getDoc,
  getDocs,
  setDoc,
  doc,
  serverTimestamp,
  Timestamp,
  increment
} from 'firebase/firestore';
import { DEFAULT_LIVE_CHANNELS } from '../lib/liveChannels';
import {
  getEffectiveEpisodeNumber,
  sortEpisodesList,
  sortSeasonsAndEpisodes,
} from '../lib/episodeSorting';
import {
  extractMovieSlugOrIdFromPath,
  findMovieBySlugOrId,
  getMovieSharePath,
} from '../lib/movieShare';
import {
  RealDeviceStorageInfo,
  getRealDeviceStorageInfo,
  getAllOfflineVideoMeta,
  saveOfflineVideoBlob,
  deleteOfflineVideoBlob,
  clearAllOfflineVideoBlobs,
  downloadVideoWithProgress,
  requestPersistentStorage,
  formatMegabytes,
  toGoogleDriveThumbnailUrl
} from '../lib/offlineDownloads';
import { WHATSAPP_LOCAL_NUMBER } from '../lib/whatsapp';
import {
  User,
  GoogleAuthProvider,
  signInWithPopup,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  updateProfile,
  signOut,
  onAuthStateChanged
} from 'firebase/auth';
import {
  db,
  auth,
  adminDb,
  adminAuth,
  inviteAuth,
  OperationType,
  buildFirestoreErrorInfo,
  testFirestoreConnection
} from '../lib/firebase';
import {
  createInitialTrialDates,
  getUserTrialInfo,
  formatOrdinalDate,
  TrialInfo,
  MS_PER_DAY,
  TRIAL_DURATION_DAYS,
  PAID_CYCLE_DAYS
} from '../lib/trial';
import {
  Movie,
  TVShow,
  Season,
  Episode,
  Genre,
  MovieLanguage,
  EnglishGenre,
  DownloadItem,
  UserAccount,
  ActiveTab,
  VJTrack,
  ContentMode,
  PlayableItem,
  ContinueWatchingItem,
  WatchHistoryItem,
  LiveTVChannel,
  VJFilter,
  TeamMember,
  TeamRole,
  TrialStatus,
  MusicVideo,
  MusicCategory,
  MUSIC_VIDEO_CATEGORIES,
  Premiere,
  PremiereStatusMode,
  VoucherPlanId,
  VOUCHER_PLANS,
  VoucherCode,
  ActiveVoucherSubscription
} from '../types';
import { resolvePremiereStatus } from '../lib/premieres';

function formatFirebaseError(error: unknown): string {
  if (error && typeof error === 'object') {
    const errObj = error as { code?: unknown; message?: unknown };
    const code = typeof errObj.code === 'string' && errObj.code.trim() ? errObj.code.trim() : '';
    const message = typeof errObj.message === 'string' && errObj.message.trim() ? errObj.message.trim() : '';
    if (code && message) return `${code}: ${message}`;
    if (code) return code;
    if (message) return message;
  }
  if (error instanceof Error && error.message) return error.message;
  return String(error || 'Unknown Firestore error');
}

interface MovieContextType {
  contentMode: ContentMode;
  setContentMode: (mode: ContentMode) => void;
  movies: Movie[];
  moviesLoading: boolean;
  firestoreError: string | null;
  tvShows: TVShow[];
  tvShowsLoading: boolean;
  musicVideos: MusicVideo[];
  musicVideosLoading: boolean;
  premieres: Premiere[];
  premieresLoading: boolean;
  remindedPremiereIds: string[];
  liveChannels: LiveTVChannel[];
  activeLiveChannel: LiveTVChannel | null;
  users: UserAccount[];
  currentUser: UserAccount | null;
  currentUserTrialInfo: TrialInfo | null;
  hasSignedUpBefore: boolean;
  isAuthenticated: boolean;
  watchlist: string[];
  downloads: DownloadItem[];
  deviceStorage: RealDeviceStorageInfo | null;
  continueWatchingList: ContinueWatchingItem[];
  watchHistory: WatchHistoryItem[];
  offlineMode: boolean;
  downloadsEnabled: boolean;
  setDownloadsEnabled: (enabled: boolean) => void;
  activeTab: ActiveTab;
  selectedGenre: Genre;
  selectedVJ: VJFilter;
  searchQuery: string;
  selectedMovieForDetails: Movie | null;
  selectedShowForDetails: TVShow | null;
  currentlyPlayingItem: PlayableItem | null;
  selectedVJTrack: VJTrack | null;
  adminUser: User | null;
  adminRole: TeamRole | null;
  staffEmail: string | null;
  adminAuthLoading: boolean;
  isAdminAuthenticated: boolean;
  isAdminDeviceUnlocked: boolean;
  hasActiveSubscription: boolean;
  activeVoucherSubscription: ActiveVoucherSubscription | null;
  vouchers: VoucherCode[];
  teamMembers: TeamMember[];
  toastMessage: string | null;

  // Actions
  setActiveTab: (tab: ActiveTab) => void;
  setSelectedGenre: (genre: Genre) => void;
  setSelectedVJ: (vj: VJFilter) => void;
  setSearchQuery: (query: string) => void;
  toggleWatchlist: (id: string) => void;
  isInWatchlist: (id: string) => boolean;
  startDownload: (
    item:
      | Movie
      | {
          id: string;
          title: string;
          genre: string;
          posterUrl: string;
          videoUrl: string;
          fileSizeMb?: number;
          isEpisode?: boolean;
          episodeTitle?: string;
        },
    quality?: string,
    options?: { force?: boolean }
  ) => void;
  pauseDownload: (id: string) => void;
  resumeDownload: (id: string) => void;
  deleteDownload: (id: string) => void;
  deleteBadDownloads: () => void;
  clearAllDownloads: () => void;
  getDownloadStatus: (id: string) => DownloadItem | undefined;
  refreshDeviceStorage: () => Promise<void>;
  playOfflineDownload: (item: DownloadItem) => void;

  // Continue Watching & Watch History Actions
  updateWatchProgress: (params: {
    id: string;
    itemId: string;
    type: 'movie' | 'episode';
    title: string;
    showTitle?: string;
    seasonNumber?: number;
    episodeNumber?: number;
    thumbnailUrl: string;
    backdropUrl?: string;
    videoUrl: string;
    genre?: string;
    durationString?: string;
    currentTime: number;
    duration: number;
    vjTrackName?: string;
    vjTrackId?: string;
  }) => void;
  removeFromContinueWatching: (id: string) => void;
  clearContinueWatching: () => void;
  resumeContinueWatching: (item: ContinueWatchingItem) => void;
  removeFromWatchHistory: (itemId: string) => void;
  clearWatchHistory: () => void;

  // Playback
  playMovie: (movie: Movie, vjTrackId?: string) => void;
  playTrailer: (item: Movie | TVShow) => void;
  playEpisode: (show: TVShow, seasonNumber: number, episode: Episode, vjTrackId?: string) => void;
  playMusicVideo: (video: MusicVideo) => void;
  toggleLikeMusicVideo: (musicVideoId: string) => Promise<void>;
  isMusicVideoLiked: (musicVideoId: string) => boolean;
  playPremiere: (premiere: Premiere) => void;
  togglePremiereReminder: (premiereId: string) => Promise<void>;
  isPremiereReminded: (premiereId: string) => boolean;
  closePlayer: () => void;

  // Details
  openMovieDetails: (movie: Movie) => void;
  closeMovieDetails: () => void;
  openShowDetails: (show: TVShow) => void;
  closeShowDetails: () => void;

  // Rating system
  rateMovie: (movieId: string, rating: number) => Promise<void>;
  rateTVShow: (showId: string, rating: number) => Promise<void>;
  getUserRating: (mediaId: string) => number | undefined;

  // Viewer Session & Profile Actions
  signUpWithEmailOrPhone: (
    fullName: string,
    emailOrPhone: string,
    password: string
  ) => Promise<{ success: boolean; error?: string }>;
  loginWithEmailOrPhone: (
    emailOrPhone: string,
    password: string
  ) => Promise<{ success: boolean; error?: string }>;
  signUpWithGoogle: () => Promise<{ success: boolean; error?: string }>;
  signUpWithPhone: (
    phoneNumber: string,
    name: string,
    momoProvider?: 'MTN Mobile Money' | 'Airtel Money'
  ) => Promise<{ success: boolean; error?: string }>;
  signUpWithEmail: (
    email: string,
    password: string,
    name: string,
    momoProvider?: 'MTN Mobile Money' | 'Airtel Money'
  ) => Promise<{ success: boolean; error?: string }>;
  signInWithEmail: (email: string, password: string) => Promise<{ success: boolean; error?: string }>;
  updateUserProfile: (updates: {
    name: string;
    username: string;
    avatar: string;
  }) => Promise<{ success: boolean; error?: string }>;
  subscribeCurrentUser: (
    plan: 'MovieKart VIP' | 'Standard HD',
    momoProvider: 'MTN Mobile Money' | 'Airtel Money',
    momoPhone?: string
  ) => Promise<{ success: boolean; error?: string }>;
  setUserBillingStatus: (userId: string, status: TrialStatus) => Promise<void>;
  generateVouchers: (planId: VoucherPlanId, count: number) => Promise<VoucherCode[]>;
  redeemVoucherCode: (code: string) => Promise<{
    success: boolean;
    error?: string;
    expiresAt?: number;
    expiresFormatted?: string;
    planLabel?: string;
    durationDays?: number;
    code?: string;
  }>;
  logoutUser: () => Promise<void>;
  switchUserAccount: (user: UserAccount) => void;

  // Preferences
  setOfflineMode: (offline: boolean) => void;
  setCurrentUser: (user: UserAccount | null) => void;

  // Firebase Admin & Poster Auth & Firestore CRUD Actions
  loginAdminWithEmail: (email: string, password: string) => Promise<{ success: boolean; error?: string }>;
  logoutAdmin: () => Promise<void>;
  loginPosterWithEmail: (email: string, password: string) => Promise<{ success: boolean; error?: string }>;
  logoutPoster: () => Promise<void>;
  inviteTeamMember: (
    email: string,
    password: string,
    role?: TeamRole
  ) => Promise<{ success: boolean; error?: string }>;
  removeTeamMember: (memberId: string) => Promise<void>;
  isOwnedByCurrentStaff: (item: { createdBy?: string; createdByEmail?: string }) => boolean;
  addMovie: (movie: Omit<Movie, 'id'>) => Promise<void>;
  updateMovie: (movie: Movie) => Promise<void>;
  deleteMovie: (movieId: string) => Promise<void>;
  addMusicVideo: (video: {
    title: string;
    artist: string;
    thumbnailUrl: string;
    videoUrl: string;
    link480p?: string;
    link720p?: string;
    link1080p?: string;
    downloadLink480p?: string;
    downloadLink720p?: string;
    downloadLink1080p?: string;
    backupVideoUrl?: string;
    category: MusicCategory;
    duration: string;
  }) => Promise<void>;
  updateMusicVideo: (video: MusicVideo) => Promise<void>;
  deleteMusicVideo: (musicVideoId: string) => Promise<void>;
  addPremiere: (premiere: {
    title: string;
    description: string;
    posterUrl: string;
    backdropUrl?: string;
    videoUrl: string;
    link480p?: string;
    link720p?: string;
    link1080p?: string;
    downloadLink480p?: string;
    downloadLink720p?: string;
    downloadLink1080p?: string;
    backupVideoUrl?: string;
    vjName?: string;
    genre?: string;
    duration?: string;
    durationMinutes?: number;
    startTime: number;
    statusOverride?: PremiereStatusMode;
  }) => Promise<void>;
  updatePremiere: (premiere: Premiere) => Promise<void>;
  deletePremiere: (premiereId: string) => Promise<void>;
  addEpisodeToShow: (params: {
    showTitle: string;
    posterUrl?: string;
    year?: number;
    description?: string;
    trailerUrl?: string;
    seasonNumber: number;
    episodeNumber: number;
    episodeTitle: string;
    videoUrl: string;
    link480p?: string;
    link720p?: string;
    link1080p?: string;
    downloadMkvUrl?: string;
    downloadLink480p?: string;
    downloadLink720p?: string;
    downloadLink1080p?: string;
    backupVideoUrl?: string;
    duration?: string;
    synopsis?: string;
    manualEpisodeNumber?: number;
    sourceFilename?: string;
    language?: MovieLanguage;
    englishGenre?: EnglishGenre;
    vjName?: string;
  }) => Promise<void>;
  bulkAddEpisodesToShow: (params: {
    showId?: string;
    showTitle: string;
    posterUrl?: string;
    year?: number;
    description?: string;
    trailerUrl?: string;
    language?: MovieLanguage;
    englishGenre?: EnglishGenre;
    vjName?: string;
    seasonNumber: number;
    episodes: Array<{
      episodeNumber: number;
      manualEpisodeNumber?: number;
      sourceFilename?: string;
      title: string;
      duration?: string;
      videoUrl: string;
    }>;
  }) => Promise<{ showId: string; count: number }>;
  updateTVShow: (show: TVShow) => Promise<void>;
  deleteTVShow: (showId: string) => Promise<void>;
  openLiveChannel: (channel: LiveTVChannel) => void;
  closeLiveChannel: () => void;
  addLiveChannel: (channel: {
    name: string;
    logoUrl: string;
    youtubeLiveUrl: string;
    description?: string;
    watchingNow?: number;
    isLive?: boolean;
  }) => Promise<void>;
  updateLiveChannel: (channel: LiveTVChannel) => Promise<void>;
  deleteLiveChannel: (channelId: string) => Promise<void>;
  addUser: (user: Omit<UserAccount, 'id'>) => void;
  updateUser: (user: UserAccount) => void;
  deleteUser: (userId: string) => void;
  showToast: (msg: string) => void;
}

const MovieContext = createContext<MovieContextType | undefined>(undefined);

const STORAGE_KEYS = {
  CONTENT_MODE: 'moviekart_ug_content_mode',
  USERS: 'moviekart_ug_users',
  WATCHLIST: 'moviekart_ug_watchlist',
  DOWNLOADS: 'moviekart_ug_downloads',
  OFFLINE: 'moviekart_ug_offline_mode',
  USER_RATINGS: 'moviekart_ug_user_ratings',
  CONTINUE_WATCHING: 'moviekart_ug_continue_watching',
  WATCH_HISTORY: 'moviekart_ug_watch_history',
  CURRENT_USER_ID: 'moviekart_ug_current_user_id',
  USER_PASSWORDS: 'moviekart_ug_user_passwords',
  LIVE_CHANNELS: 'moviekart_ug_live_channels',
  HAS_SIGNED_UP: 'moviekart_ug_has_signed_up',
  TEAM_MEMBERS: 'moviekart_ug_team_members',
  POSTER_SESSION: 'moviekart_ug_poster_session',
  ADMIN_EMAIL: 'moviekart_ug_admin_email',
  LIKED_MUSIC_VIDEOS: 'moviekart_ug_liked_music_videos',
  PREMIERE_REMINDERS: 'moviekart_ug_premiere_reminders',
  VOUCHERS: 'moviekart_ug_vouchers',
  VOUCHER_SUBSCRIPTION: 'moviekart_ug_voucher_subscription',
  ADMIN_DEVICE: 'moviekart_ug_admin_device',
  DOWNLOADS_ENABLED: 'moviekart_ug_downloads_enabled',
};

function parseTimestampMs(val: unknown): number {
  if (!val) return 0;
  if (typeof val === 'number') return val;
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'object' && val !== null && 'seconds' in val) {
    return Number((val as { seconds: number }).seconds) * 1000;
  }
  if (typeof val === 'string') {
    const parsed = Date.parse(val);
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  return 0;
}

export const MovieProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [contentMode, setContentMode] = useState<ContentMode>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.CONTENT_MODE);
      return (saved as ContentMode) || 'movies';
    } catch {
      return 'movies';
    }
  });

  const [userRatings, setUserRatings] = useState<Record<string, number>>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.USER_RATINGS);
      return saved ? JSON.parse(saved) : {};
    } catch {
      return {};
    }
  });

  // Live Firestore State (NO fake/demo initial data)
  const [movies, setMovies] = useState<Movie[]>([]);
  const [moviesLoading, setMoviesLoading] = useState<boolean>(true);
  const [firestoreError, setFirestoreError] = useState<string | null>(null);

  const [tvShows, setTvShows] = useState<TVShow[]>([]);
  const [tvShowsLoading, setTvShowsLoading] = useState<boolean>(true);

  const [musicVideos, setMusicVideos] = useState<MusicVideo[]>([]);
  const [musicVideosLoading, setMusicVideosLoading] = useState<boolean>(true);
  const [likedMusicVideoIds, setLikedMusicVideoIds] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.LIKED_MUSIC_VIDEOS);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const [premieres, setPremieres] = useState<Premiere[]>([]);
  const [premieresLoading, setPremieresLoading] = useState<boolean>(true);
  const [remindedPremiereIds, setRemindedPremiereIds] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.PREMIERE_REMINDERS);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const [liveChannels, setLiveChannels] = useState<LiveTVChannel[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.LIVE_CHANNELS);
      if (saved) {
        const parsed = JSON.parse(saved) as LiveTVChannel[];
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed.map((ch) => {
            const def = DEFAULT_LIVE_CHANNELS.find((d) => d.id === ch.id);
            if (def && ch.youtubeLiveUrl?.includes('embed/live_stream?channel=')) {
              return { ...ch, youtubeLiveUrl: def.youtubeLiveUrl };
            }
            return ch;
          });
        }
      }
    } catch {}
    return DEFAULT_LIVE_CHANNELS;
  });
  const [activeLiveChannelId, setActiveLiveChannelId] = useState<string | null>(null);
  const activeLiveChannel = liveChannels.find((c) => c.id === activeLiveChannelId) || null;

  const [users, setUsers] = useState<UserAccount[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.USERS);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const [currentUser, setCurrentUser] = useState<UserAccount | null>(() => {
    try {
      const savedUserId = localStorage.getItem(STORAGE_KEYS.CURRENT_USER_ID);
      if (!savedUserId) return null;
      const savedProfile = localStorage.getItem(`moviekart_ug_user_${savedUserId}_profile`);
      if (savedProfile) return JSON.parse(savedProfile);
      const savedUsers = localStorage.getItem(STORAGE_KEYS.USERS);
      const userList: UserAccount[] = savedUsers ? JSON.parse(savedUsers) : [];
      return userList.find((u) => u.id === savedUserId) || null;
    } catch {
      return null;
    }
  });

  const isAuthenticated = !!currentUser;

  const [watchlist, setWatchlist] = useState<string[]>(() => {
    try {
      const savedUserId = localStorage.getItem(STORAGE_KEYS.CURRENT_USER_ID);
      if (savedUserId) {
        const userSaved = localStorage.getItem(`moviekart_ug_user_${savedUserId}_watchlist`);
        if (userSaved) return JSON.parse(userSaved);
      }
      const saved = localStorage.getItem(STORAGE_KEYS.WATCHLIST);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const [downloads, setDownloads] = useState<DownloadItem[]>(() => {
    try {
      const savedUserId = localStorage.getItem(STORAGE_KEYS.CURRENT_USER_ID);
      if (savedUserId) {
        const userSaved = localStorage.getItem(`moviekart_ug_user_${savedUserId}_downloads`);
        if (userSaved) return JSON.parse(userSaved);
      }
      const saved = localStorage.getItem(STORAGE_KEYS.DOWNLOADS);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const [deviceStorage, setDeviceStorage] = useState<RealDeviceStorageInfo | null>(null);
  const activeDownloadControllersRef = useRef<Map<string, AbortController>>(new Map());

  const [continueWatchingList, setContinueWatchingList] = useState<ContinueWatchingItem[]>(() => {
    try {
      const savedUserId = localStorage.getItem(STORAGE_KEYS.CURRENT_USER_ID);
      if (savedUserId) {
        const userSaved = localStorage.getItem(`moviekart_ug_user_${savedUserId}_continue_watching`);
        if (userSaved) return JSON.parse(userSaved);
      }
      const saved = localStorage.getItem(STORAGE_KEYS.CONTINUE_WATCHING);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const [watchHistory, setWatchHistory] = useState<WatchHistoryItem[]>(() => {
    try {
      const savedUserId = localStorage.getItem(STORAGE_KEYS.CURRENT_USER_ID);
      if (savedUserId) {
        const userSaved = localStorage.getItem(`moviekart_ug_user_${savedUserId}_watch_history`);
        if (userSaved) return JSON.parse(userSaved);
      }
      const saved = localStorage.getItem(STORAGE_KEYS.WATCH_HISTORY);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const [offlineMode, setOfflineMode] = useState<boolean>(() => {
    try {
      if (typeof navigator !== 'undefined' && !navigator.onLine) return true;
      return localStorage.getItem(STORAGE_KEYS.OFFLINE) === 'true';
    } catch {
      return false;
    }
  });

  const isAdminPath = () => {
    if (typeof window === 'undefined') return false;
    const path = window.location.pathname.replace(/\/+$/, '').toLowerCase();
    const hash = window.location.hash.replace(/\/+$/, '').toLowerCase();
    return path.endsWith('/admin') || hash === '#/admin';
  };

  const isPosterPath = () => {
    if (typeof window === 'undefined') return false;
    const path = window.location.pathname.replace(/\/+$/, '').toLowerCase();
    const hash = window.location.hash.replace(/\/+$/, '').toLowerCase();
    return path.endsWith('/poster') || hash === '#/poster';
  };

  const isPremieresPath = () => {
    if (typeof window === 'undefined') return false;
    const path = window.location.pathname.replace(/\/+$/, '').toLowerCase();
    const hash = window.location.hash.replace(/\/+$/, '').toLowerCase();
    return path.endsWith('/premieres') || hash === '#/premieres';
  };

  const [activeTab, setActiveTabState] = useState<ActiveTab>(() => {
    if (isAdminPath()) return 'admin';
    if (isPosterPath()) return 'poster';
    if (isPremieresPath()) return 'premieres';
    // Auto-open Downloads tab immediately when MovieKart opens offline
    if (typeof navigator !== 'undefined' && !navigator.onLine) return 'downloads';
    return 'home';
  });

  const setActiveTab = (tab: ActiveTab) => {
    setActiveTabState(tab);
    if (typeof window !== 'undefined') {
      if (tab === 'admin' && !isAdminPath()) {
        window.history.pushState({}, '', '/admin');
      } else if (tab === 'poster' && !isPosterPath()) {
        window.history.pushState({}, '', '/poster');
      } else if (tab === 'premieres' && !isPremieresPath()) {
        window.history.pushState({}, '', '/premieres');
      } else if (
        tab !== 'admin' &&
        tab !== 'poster' &&
        tab !== 'premieres' &&
        (isAdminPath() || isPosterPath() || isPremieresPath())
      ) {
        window.history.pushState({}, '', '/');
      }
    }
  };

  useEffect(() => {
    const syncRoute = () => {
      setActiveTabState(
        isAdminPath() ? 'admin' : isPosterPath() ? 'poster' : isPremieresPath() ? 'premieres' : 'home'
      );
      if (typeof window !== 'undefined') {
        const slugOrId = extractMovieSlugOrIdFromPath(window.location.pathname);
        if (!slugOrId) {
          setSelectedMovieForDetails(null);
        }
      }
    };
    window.addEventListener('popstate', syncRoute);
    window.addEventListener('hashchange', syncRoute);
    return () => {
      window.removeEventListener('popstate', syncRoute);
      window.removeEventListener('hashchange', syncRoute);
    };
  }, []);

  const [selectedGenre, setSelectedGenre] = useState<Genre>('All');
  const [selectedVJ, setSelectedVJ] = useState<VJFilter>('All VJs');
  const [searchQuery, setSearchQuery] = useState<string>('');

  const [selectedMovieForDetails, setSelectedMovieForDetails] = useState<Movie | null>(null);
  const [selectedShowForDetails, setSelectedShowForDetails] = useState<TVShow | null>(null);
  const [currentlyPlayingItem, setCurrentlyPlayingItem] = useState<PlayableItem | null>(null);
  const [selectedVJTrack, setSelectedVJTrack] = useState<VJTrack | null>(null);

  // Firebase Admin & Poster RBAC Auth state
  const [adminUser, setAdminUser] = useState<User | null>(null);
  const [adminAuthLoading, setAdminAuthLoading] = useState<boolean>(true);
  const [posterSessionEmail, setPosterSessionEmail] = useState<string | null>(() => {
    try {
      return localStorage.getItem(STORAGE_KEYS.POSTER_SESSION) || null;
    } catch {
      return null;
    }
  });
  const [teamMembers, setTeamMembers] = useState<TeamMember[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.TEAM_MEMBERS);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const [hasSignedUpBefore, setHasSignedUpBefore] = useState<boolean>(() => {
    try {
      if (localStorage.getItem(STORAGE_KEYS.HAS_SIGNED_UP) === 'true') return true;
      const savedUsers = localStorage.getItem(STORAGE_KEYS.USERS);
      if (savedUsers) {
        const parsed = JSON.parse(savedUsers);
        if (Array.isArray(parsed) && parsed.length > 0) return true;
      }
      return false;
    } catch {
      return false;
    }
  });

  // Live minute ticker so 30-day free trial countdown updates automatically
  const [trialNowMs, setTrialNowMs] = useState<number>(() => Date.now());
  useEffect(() => {
    const interval = setInterval(() => setTrialNowMs(Date.now()), 60 * 1000);
    return () => clearInterval(interval);
  }, []);

  const currentUserTrialInfo: TrialInfo | null = currentUser
    ? getUserTrialInfo(currentUser, trialNowMs)
    : null;

  const staffEmail = (adminUser?.email || posterSessionEmail || '').trim().toLowerCase() || null;
  const matchedTeamMember = staffEmail
    ? teamMembers.find(
        (m) => m.status !== 'removed' && m.email.trim().toLowerCase() === staffEmail
      )
    : undefined;

  const adminRole: TeamRole | null = !staffEmail
    ? null
    : posterSessionEmail && !adminUser
      ? 'Poster'
      : matchedTeamMember?.role === 'Poster'
        ? 'Poster'
        : 'Admin';

  const isAdminAuthenticated = Boolean(adminUser || posterSessionEmail);

  const [vouchers, setVouchers] = useState<VoucherCode[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.VOUCHERS);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const [adminDeviceFlag, setAdminDeviceFlag] = useState<boolean>(() => {
    try {
      return localStorage.getItem(STORAGE_KEYS.ADMIN_DEVICE) === 'true';
    } catch {
      return false;
    }
  });

  // Admin toggle for downloads (default OFF so users do not waste data while fixing Worker)
  const [downloadsEnabled, setDownloadsEnabledState] = useState<boolean>(() => {
    try {
      return localStorage.getItem(STORAGE_KEYS.DOWNLOADS_ENABLED) === 'true';
    } catch {
      return false;
    }
  });

  const setDownloadsEnabled = (enabled: boolean) => {
    setDownloadsEnabledState(enabled);
    try {
      localStorage.setItem(STORAGE_KEYS.DOWNLOADS_ENABLED, String(enabled));
    } catch {}
    setDoc(
      doc(db, 'settings', 'app'),
      { downloadsEnabled: enabled, updatedAt: Date.now() },
      { merge: true }
    ).catch((err) => {
      console.warn('[MovieKart Settings] Could not sync downloadsEnabled to Firestore:', err);
    });
    showToast(enabled ? 'Downloads Enabled (ON)' : 'Downloads Disabled (OFF)');
  };

  useEffect(() => {
    const unsub = onSnapshot(
      doc(db, 'settings', 'app'),
      (snap) => {
        if (!snap.exists()) return;
        const data = snap.data() as { downloadsEnabled?: unknown };
        if (typeof data.downloadsEnabled === 'boolean') {
          setDownloadsEnabledState(data.downloadsEnabled);
          try {
            localStorage.setItem(STORAGE_KEYS.DOWNLOADS_ENABLED, String(data.downloadsEnabled));
          } catch {}
        }
      },
      () => {
        // Ignore permission/offline errors and keep default OFF / localStorage value
      }
    );
    return () => unsub();
  }, []);

  const [activeVoucherSubscription, setActiveVoucherSubscription] =
    useState<ActiveVoucherSubscription | null>(() => {
      try {
        const savedUserId = localStorage.getItem(STORAGE_KEYS.CURRENT_USER_ID);
        if (savedUserId) {
          const userSub = localStorage.getItem(`${STORAGE_KEYS.VOUCHER_SUBSCRIPTION}_${savedUserId}`);
          if (userSub) return JSON.parse(userSub);
        }
        const globalSub = localStorage.getItem(STORAGE_KEYS.VOUCHER_SUBSCRIPTION);
        return globalSub ? JSON.parse(globalSub) : null;
      } catch {
        return null;
      }
    });

  useEffect(() => {
    if (adminUser && adminRole === 'Admin') {
      setAdminDeviceFlag(true);
      try {
        localStorage.setItem(STORAGE_KEYS.ADMIN_DEVICE, 'true');
      } catch {}
    }
  }, [adminUser, adminRole]);

  const isAdminDeviceUnlocked =
    (isAdminAuthenticated && adminRole === 'Admin') || adminDeviceFlag;

  const currentUserHasPaidUntil = Boolean(
    currentUser &&
      (currentUser.isPaid === true || currentUser.trialStatus === 'Paid') &&
      typeof currentUser.paidUntil === 'number' &&
      currentUser.paidUntil > trialNowMs
  );

  const hasValidVoucherSub = Boolean(
    activeVoucherSubscription && activeVoucherSubscription.expiresAt > trialNowMs
  );

  const hasActiveSubscription =
    isAdminDeviceUnlocked || hasValidVoucherSub || currentUserHasPaidUntil;

  const isOwnedByCurrentStaff = (item: { createdBy?: string; createdByEmail?: string }): boolean => {
    if (adminRole === 'Admin') return true;
    if (adminRole !== 'Poster' || !staffEmail) return false;
    const itemEmail = (item.createdByEmail || '').trim().toLowerCase();
    if (itemEmail && itemEmail === staffEmail) return true;
    if (adminUser?.uid && item.createdBy === adminUser.uid) return true;
    if (item.createdBy && item.createdBy.trim().toLowerCase() === staffEmail) return true;
    return false;
  };

  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage((prev) => (prev === msg ? null : prev));
    }, 3200);
  };

  const markHasSignedUp = () => {
    setHasSignedUpBefore(true);
    try {
      localStorage.setItem(STORAGE_KEYS.HAS_SIGNED_UP, 'true');
    } catch {}
  };

  // 1. Validate Firestore connection & listen to isolated Firebase Admin Auth + Viewer Auth state
  useEffect(() => {
    testFirestoreConnection();

    const unsubscribeAdminAuth = onAuthStateChanged(adminAuth, (user) => {
      setAdminUser(user);
      setAdminAuthLoading(false);
    });

    const unsubscribeViewerAuth = onAuthStateChanged(auth, async (fbUser) => {
      if (!fbUser) return;
      await hydrateViewerFromFirebase(fbUser);
    });

    return () => {
      unsubscribeAdminAuth();
      unsubscribeViewerAuth();
    };
  }, []);

  // Read trialEndDate ONCE from Firestore users/{userId} on initial session load (NEVER reset to today + 14 days)
  useEffect(() => {
    const savedId = currentUser?.id;
    if (!savedId) return;
    getDoc(doc(db, 'users', savedId))
      .then((snap) => {
        if (!snap.exists()) return;
        const data = snap.data() as Record<string, unknown>;
        const remoteTrialStart = parseTimestampMs(data.trialStartDate);
        const remoteTrialEnd = parseTimestampMs(data.trialEndDate);
        const remotePaidUntil =
          parseTimestampMs(data.paidUntil) || parseTimestampMs(data.subscriptionEndDate);

        setCurrentUser((prev) => {
          if (!prev || prev.id !== savedId) return prev;
          const trialStart =
            remoteTrialStart ||
            prev.trialStartDate ||
            parseTimestampMs(data.createdAt) ||
            prev.createdAt ||
            Date.now();
          const trialEnd =
            remoteTrialEnd ||
            prev.trialEndDate ||
            trialStart + TRIAL_DURATION_DAYS * MS_PER_DAY;

          // If legacy Firestore user doc lacked trialEndDate, save it ONCE so it never changes tomorrow
          if (!remoteTrialEnd) {
            setDoc(
              doc(db, 'users', savedId),
              {
                trialStartDate: trialStart,
                trialEndDate: trialEnd,
              },
              { merge: true }
            ).catch(() => {});
          }

          const merged: UserAccount = {
            ...prev,
            name: typeof data.name === 'string' && data.name ? data.name : prev.name,
            username: typeof data.username === 'string' ? data.username : prev.username,
            avatar: typeof data.avatar === 'string' && data.avatar ? data.avatar : prev.avatar,
            joinedDate:
              typeof data.joinedDate === 'string' && data.joinedDate ? data.joinedDate : prev.joinedDate,
            trialStartDate: trialStart,
            trialEndDate: trialEnd,
            trialStatus:
              data.trialStatus === 'Paid' || data.trialStatus === 'Expired' || data.trialStatus === 'Free Trial'
                ? data.trialStatus
                : prev.trialStatus,
            isPaid: typeof data.isPaid === 'boolean' ? data.isPaid : prev.isPaid,
            paidAt: parseTimestampMs(data.paidAt) || prev.paidAt,
            paidUntil: remotePaidUntil || prev.paidUntil,
            status: data.status === 'suspended' ? 'suspended' : prev.status || 'active',
            subscription:
              data.subscription === 'MovieKart VIP' ||
              data.subscription === 'Standard HD' ||
              data.subscription === 'Free Pass'
                ? data.subscription
                : prev.subscription,
            moviesWatchedCount:
              typeof data.moviesWatchedCount === 'number'
                ? data.moviesWatchedCount
                : prev.moviesWatchedCount,
          };
          try {
            localStorage.setItem(`moviekart_ug_user_${savedId}_profile`, JSON.stringify(merged));
          } catch {}
          return merged;
        });
        if (Array.isArray(data.watchlist)) {
          setWatchlist(data.watchlist as string[]);
        }
        if (Array.isArray(data.watchHistory)) {
          setWatchHistory(data.watchHistory as WatchHistoryItem[]);
        }
        if (
          (data.isPaid === true || data.trialStatus === 'Paid') &&
          remotePaidUntil &&
          remotePaidUntil > Date.now()
        ) {
          const syncedSub: ActiveVoucherSubscription = {
            code: typeof data.activeVoucherCode === 'string' ? data.activeVoucherCode : 'VIP-PASS',
            planId:
              data.activeVoucherPlan === '3 Days'
                ? '3d'
                : data.activeVoucherPlan === '2 Weeks'
                  ? '14d'
                  : '30d',
            planLabel:
              typeof data.activeVoucherPlan === 'string' && data.activeVoucherPlan
                ? data.activeVoucherPlan
                : '1 Month',
            priceUgx: 0,
            durationDays: 30,
            unlockedAt: parseTimestampMs(data.paidAt) || Date.now(),
            expiresAt: remotePaidUntil,
            userId: savedId,
          };
          setActiveVoucherSubscription(syncedSub);
          try {
            localStorage.setItem(
              `${STORAGE_KEYS.VOUCHER_SUBSCRIPTION}_${savedId}`,
              JSON.stringify(syncedSub)
            );
            localStorage.setItem(STORAGE_KEYS.VOUCHER_SUBSCRIPTION, JSON.stringify(syncedSub));
          } catch {}
        }
      })
      .catch(() => {});

    getDoc(doc(db, 'voucher_subscriptions', savedId))
      .then((subSnap) => {
        if (!subSnap.exists()) return;
        const d = subSnap.data() as Record<string, unknown>;
        const exp = parseTimestampMs(d.expiresAt);
        if (exp > Date.now()) {
          const restored: ActiveVoucherSubscription = {
            code: typeof d.code === 'string' ? d.code : 'VOUCHER',
            planId: (d.planId === '3d' || d.planId === '14d' || d.planId === '30d' ? d.planId : '30d') as VoucherPlanId,
            planLabel: typeof d.planLabel === 'string' ? d.planLabel : '1 Month',
            priceUgx: Number(d.priceUgx) || 0,
            durationDays: Number(d.durationDays) || 30,
            unlockedAt: parseTimestampMs(d.unlockedAt) || Date.now(),
            expiresAt: exp,
            userId: savedId,
          };
          setActiveVoucherSubscription((prev) =>
            prev && prev.expiresAt >= restored.expiresAt ? prev : restored
          );
          try {
            localStorage.setItem(
              `${STORAGE_KEYS.VOUCHER_SUBSCRIPTION}_${savedId}`,
              JSON.stringify(restored)
            );
            localStorage.setItem(STORAGE_KEYS.VOUCHER_SUBSCRIPTION, JSON.stringify(restored));
          } catch {}
        }
      })
      .catch(() => {});
  }, [currentUser?.id]);

  // 2. Real-time Firestore listener for "movies" collection
  const parseRealRatingsMap = (raw: unknown): Record<string, number> => {
    const clean: Record<string, number> = {};
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
        const num = Number(v);
        if (Number.isFinite(num) && num >= 1 && num <= 5) {
          clean[k] = Math.round(num);
        }
      }
    }
    return clean;
  };

  const getActiveRaterKey = (): string | null => {
    const rawKey = auth.currentUser?.uid || currentUser?.id || currentUser?.email || '';
    const trimmed = rawKey.trim();
    if (!trimmed) return null;
    return trimmed.replace(/[^a-zA-Z0-9_-]/g, '_');
  };

  const computeRealRatingStats = (ratingsMap: Record<string, number>) => {
    const values = Object.values(ratingsMap);
    const count = values.length;
    if (count === 0) {
      return { rating5: 0, ratingsCount: 0, rating10: 0 };
    }
    const avg = +(values.reduce((acc, val) => acc + val, 0) / count).toFixed(1);
    return { rating5: avg, ratingsCount: count, rating10: +(avg * 2).toFixed(1) };
  };

  useEffect(() => {
    const activeRaterKey = getActiveRaterKey();
    const moviesRef = collection(db, 'movies');
    const unsubscribe = onSnapshot(
      moviesRef,
      (snapshot) => {
        const loadedMovies: Movie[] = snapshot.docs.map((docSnap) => {
          const data = docSnap.data() as Record<string, unknown>;
          const ratingsByUser = parseRealRatingsMap(data.ratingsByUser);
          const { rating5, ratingsCount, rating10 } = computeRealRatingStats(ratingsByUser);
          const descriptionText =
            (typeof data.description === 'string' && data.description) ||
            (typeof data.synopsis === 'string' && data.synopsis) ||
            '';
          const posterUrl = toGoogleDriveThumbnailUrl(
            (typeof data.poster === 'string' && data.poster) ||
              (typeof data.posterUrl === 'string' && data.posterUrl) ||
              ''
          );
          const rawQualities =
            data.qualities && typeof data.qualities === 'object' && !Array.isArray(data.qualities)
              ? (data.qualities as Record<string, unknown>)
              : {};
          const link480p =
            (typeof rawQualities['480p'] === 'string' && rawQualities['480p'].trim()) ||
            (typeof data['480pLink'] === 'string' && data['480pLink'].trim()) ||
            (typeof data.link480p === 'string' && data.link480p.trim()) ||
            (typeof data.videoUrl480p === 'string' && data.videoUrl480p.trim()) ||
            '';
          const link720p =
            (typeof rawQualities['720p'] === 'string' && rawQualities['720p'].trim()) ||
            (typeof data['720pLink'] === 'string' && data['720pLink'].trim()) ||
            (typeof data.link720p === 'string' && data.link720p.trim()) ||
            (typeof data.videoUrl720p === 'string' && data.videoUrl720p.trim()) ||
            '';
          const link1080p =
            (typeof rawQualities['1080p'] === 'string' && rawQualities['1080p'].trim()) ||
            (typeof data['1080pLink'] === 'string' && data['1080pLink'].trim()) ||
            (typeof data.link1080p === 'string' && data.link1080p.trim()) ||
            (typeof data.videoUrl1080p === 'string' && data.videoUrl1080p.trim()) ||
            '';
          const downloadLink480p =
            (typeof data.downloadLink480p === 'string' && data.downloadLink480p.trim()) || '';
          const downloadLink720p =
            (typeof data.downloadLink720p === 'string' && data.downloadLink720p.trim()) || '';
          const downloadLink1080p =
            (typeof data.downloadLink1080p === 'string' && data.downloadLink1080p.trim()) || '';
          const downloadMkvUrl =
            (typeof data.downloadMkvUrl === 'string' && data.downloadMkvUrl.trim()) ||
            downloadLink720p ||
            downloadLink480p ||
            downloadLink1080p ||
            '';
          const videoUrl =
            (typeof data.videoUrl === 'string' && data.videoUrl.trim()) ||
            (typeof data.videoURL === 'string' && data.videoURL.trim()) ||
            (typeof data.video_url === 'string' && data.video_url.trim()) ||
            (typeof data.url === 'string' && data.url.trim()) ||
            link720p ||
            link480p ||
            link1080p ||
            '';
          const backupVideoUrl =
            (typeof data.backupVideoUrl === 'string' && data.backupVideoUrl.trim()) ||
            (typeof data.backupLink === 'string' && data.backupLink.trim()) ||
            (typeof data.legacyVideoUrl === 'string' && data.legacyVideoUrl.trim()) ||
            '';
          const trailerUrl =
            (typeof data.trailerUrl === 'string' && data.trailerUrl.trim()) ||
            (typeof data.trailerURL === 'string' && data.trailerURL.trim()) ||
            (typeof data.trailer === 'string' && data.trailer.trim()) ||
            '';

          const rawVjName =
            (typeof data.vjName === 'string' && data.vjName.trim()) ||
            (typeof data.vj === 'string' && data.vj.trim()) ||
            '';
          const loadedVjTracks: VJTrack[] = Array.isArray(data.vjTracks)
            ? (data.vjTracks as VJTrack[])
            : rawVjName
              ? [
                  {
                    id: 'vj_primary',
                    name: rawVjName,
                    language: 'Luganda',
                    isDefault: true,
                    commentaryQuotes: [],
                  },
                ]
              : [];

          const realViewsCount =
            typeof data.viewsCount === 'number' && Number.isFinite(data.viewsCount) && data.viewsCount > 0
              ? Math.floor(data.viewsCount)
              : 0;

          return {
            id: docSnap.id,
            title: typeof data.title === 'string' ? data.title : 'Untitled Movie',
            genre: (typeof data.genre === 'string' ? data.genre : 'Action') as Genre,
            year: Number(data.year) || new Date().getFullYear(),
            duration: typeof data.duration === 'string' ? data.duration : '1h 45m',
            rating: rating10,
            rating5,
            ratingsCount,
            ratingsByUser,
            userRating: activeRaterKey ? ratingsByUser[activeRaterKey] : undefined,
            ageRating: (typeof data.ageRating === 'string' ? data.ageRating : '16+') as Movie['ageRating'],
            quality: (typeof data.quality === 'string' ? data.quality : '1080p FHD') as Movie['quality'],
            poster: posterUrl,
            posterUrl,
            backdropUrl: toGoogleDriveThumbnailUrl(
              (typeof data.backdropUrl === 'string' && data.backdropUrl) || posterUrl
            ),
            description: descriptionText,
            synopsis: descriptionText,
            director: typeof data.director === 'string' ? data.director : '',
            cast: Array.isArray(data.cast) ? (data.cast as string[]) : [],
            videoUrl,
            qualities: {
              '480p': link480p,
              '720p': link720p,
              '1080p': link1080p,
            },
            link480p: link480p || undefined,
            link720p: link720p || undefined,
            link1080p: link1080p || undefined,
            downloadMkvUrl: downloadMkvUrl || undefined,
            downloadLink480p: downloadLink480p || undefined,
            downloadLink720p: downloadLink720p || undefined,
            downloadLink1080p: downloadLink1080p || undefined,
            backupVideoUrl: backupVideoUrl || undefined,
            trailerUrl: trailerUrl || undefined,
            fileSizeMb: typeof data.fileSizeMb === 'number' ? data.fileSizeMb : 450,
            isTrending: Boolean(data.isTrending),
            isFeatured: Boolean(data.isFeatured),
            isUgandanExclusive: Boolean(data.isUgandanExclusive),
            showInBanner: Boolean(data.showInBanner),
            language:
              data.language === 'English Original'
                ? ('English Original' as MovieLanguage)
                : ('VJ Luganda' as MovieLanguage),
            englishGenre:
              typeof data.englishGenre === 'string' && data.englishGenre.trim()
                ? (data.englishGenre.trim() as EnglishGenre)
                : undefined,
            slug: typeof data.slug === 'string' && data.slug.trim() ? data.slug.trim() : undefined,
            vjName: rawVjName || loadedVjTracks[0]?.name || '',
            vjTracks: loadedVjTracks,
            viewsCount: realViewsCount,
            createdAt: parseTimestampMs(data.createdAt),
            createdBy: typeof data.createdBy === 'string' ? data.createdBy : undefined,
            createdByEmail: typeof data.createdByEmail === 'string' ? data.createdByEmail : undefined,
          };
        });

        loadedMovies.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
        setMovies(loadedMovies);
        setSelectedMovieForDetails((prev) => {
          if (!prev) return null;
          return loadedMovies.find((m) => m.id === prev.id) || prev;
        });
        setMoviesLoading(false);
        setFirestoreError(null);
      },
      (error) => {
        const info = buildFirestoreErrorInfo(error, OperationType.LIST, 'movies');
        console.error('Firestore Movies Error:', JSON.stringify(info));
        setFirestoreError(formatFirebaseError(error));
        setMovies([]);
        setMoviesLoading(false);
      }
    );

    return () => unsubscribe();
  }, [currentUser?.id, currentUser?.email]);

  // Auto-open the shared movie when a visitor opens /movie/MOVIE_ID or /movie/movie-name-id directly
  const handledDeepLinkRef = useRef<string | null>(null);
  useEffect(() => {
    if (typeof window === 'undefined' || movies.length === 0) return;
    const syncDeepLinkedMovie = () => {
      const slugOrId = extractMovieSlugOrIdFromPath(window.location.pathname);
      if (!slugOrId) {
        handledDeepLinkRef.current = null;
        return;
      }
      if (handledDeepLinkRef.current === slugOrId) return;
      const matched = findMovieBySlugOrId(movies, slugOrId);
      if (matched) {
        handledDeepLinkRef.current = slugOrId;
        setSelectedMovieForDetails(matched);
      }
    };
    syncDeepLinkedMovie();
    window.addEventListener('popstate', syncDeepLinkedMovie);
    return () => window.removeEventListener('popstate', syncDeepLinkedMovie);
  }, [movies]);

  // 3. Real-time Firestore listener for "tvshows" collection
  useEffect(() => {
    const activeRaterKey = getActiveRaterKey();
    const showsRef = collection(db, 'tvshows');
    const unsubscribe = onSnapshot(
      showsRef,
      (snapshot) => {
        const loadedShows: TVShow[] = snapshot.docs.map((docSnap) => {
          const data = docSnap.data() as Record<string, unknown>;
          const ratingsByUser = parseRealRatingsMap(data.ratingsByUser);
          const { rating5, ratingsCount, rating10 } = computeRealRatingStats(ratingsByUser);
          const trailerUrl =
            (typeof data.trailerUrl === 'string' && data.trailerUrl.trim()) ||
            (typeof data.trailerURL === 'string' && data.trailerURL.trim()) ||
            (typeof data.trailer === 'string' && data.trailer.trim()) ||
            '';
          const realViewsCount =
            typeof data.viewsCount === 'number' && Number.isFinite(data.viewsCount) && data.viewsCount > 0
              ? Math.floor(data.viewsCount)
              : 0;
          const showPoster = toGoogleDriveThumbnailUrl(
            (typeof data.poster === 'string' && data.poster) ||
              (typeof data.posterUrl === 'string' && data.posterUrl) ||
              ''
          );
          const showDesc =
            (typeof data.description === 'string' && data.description) ||
            (typeof data.synopsis === 'string' && data.synopsis) ||
            '';

          return {
            id: docSnap.id,
            title: typeof data.title === 'string' ? data.title : 'Untitled Series',
            genre: (typeof data.genre === 'string' ? data.genre : 'Drama') as Genre,
            year: Number(data.year) || new Date().getFullYear(),
            rating: rating10,
            rating5,
            ratingsCount,
            ratingsByUser,
            userRating: activeRaterKey ? ratingsByUser[activeRaterKey] : undefined,
            ageRating: (typeof data.ageRating === 'string' ? data.ageRating : '16+') as TVShow['ageRating'],
            quality: (typeof data.quality === 'string' ? data.quality : '1080p FHD') as TVShow['quality'],
            poster: showPoster,
            posterUrl: showPoster,
            backdropUrl: toGoogleDriveThumbnailUrl(
              (typeof data.backdropUrl === 'string' && data.backdropUrl) || showPoster
            ),
            description: showDesc,
            synopsis: showDesc,
            creator: typeof data.creator === 'string' ? data.creator : 'MovieKart UG',
            cast: Array.isArray(data.cast) ? (data.cast as string[]) : [],
            isTrending: Boolean(data.isTrending),
            isFeatured: Boolean(data.isFeatured),
            isUgandanExclusive: Boolean(data.isUgandanExclusive),
            language: (data.language === 'English Original' ? 'English Original' : 'VJ Luganda') as MovieLanguage,
            englishGenre: (typeof data.englishGenre === 'string' && data.englishGenre.trim()
              ? data.englishGenre.trim()
              : undefined) as EnglishGenre | undefined,
            vjName:
              data.language === 'English Original'
                ? 'Original English'
                : (typeof data.vjName === 'string' && data.vjName.trim()) ||
                  (Array.isArray(data.vjTracks) && (data.vjTracks[0] as VJTrack | undefined)?.name) ||
                  '',
            vjTracks: Array.isArray(data.vjTracks) ? (data.vjTracks as VJTrack[]) : [],
            seasons: Array.isArray(data.seasons)
              ? sortSeasonsAndEpisodes(
                  (data.seasons as TVShow['seasons']).map((sn) => {
                    const normalizedSeasonNum = Number(sn.seasonNumber) || 1;
                    return {
                      ...sn,
                      seasonNumber: normalizedSeasonNum,
                      episodes: Array.isArray(sn.episodes)
                        ? sn.episodes.map((ep, idx) => {
                            const rawEp = ep as unknown as Record<string, unknown>;
                            const manualEpNum =
                              typeof rawEp.manualEpisodeNumber === 'number' &&
                              Number.isFinite(rawEp.manualEpisodeNumber) &&
                              rawEp.manualEpisodeNumber > 0
                                ? Math.floor(rawEp.manualEpisodeNumber)
                                : undefined;
                            const sourceFilename =
                              typeof rawEp.sourceFilename === 'string' && rawEp.sourceFilename.trim()
                                ? rawEp.sourceFilename.trim()
                                : undefined;
                            const normalizedEpNum =
                              manualEpNum ?? (Number(ep.episodeNumber) || idx + 1);
                            const rawEpQual =
                              rawEp.qualities && typeof rawEp.qualities === 'object' && !Array.isArray(rawEp.qualities)
                                ? (rawEp.qualities as Record<string, unknown>)
                                : {};
                            const ep480 =
                              (typeof rawEpQual['480p'] === 'string' && rawEpQual['480p'].trim()) ||
                              (typeof rawEp['480pLink'] === 'string' && rawEp['480pLink'].trim()) ||
                              (typeof rawEp.link480p === 'string' && rawEp.link480p.trim()) ||
                              undefined;
                            const ep720 =
                              (typeof rawEpQual['720p'] === 'string' && rawEpQual['720p'].trim()) ||
                              (typeof rawEp['720pLink'] === 'string' && rawEp['720pLink'].trim()) ||
                              (typeof rawEp.link720p === 'string' && rawEp.link720p.trim()) ||
                              undefined;
                            const ep1080 =
                              (typeof rawEpQual['1080p'] === 'string' && rawEpQual['1080p'].trim()) ||
                              (typeof rawEp['1080pLink'] === 'string' && rawEp['1080pLink'].trim()) ||
                              (typeof rawEp.link1080p === 'string' && rawEp.link1080p.trim()) ||
                              undefined;
                            const epDlMkv =
                              (typeof rawEp.downloadMkvUrl === 'string' && rawEp.downloadMkvUrl.trim()) ||
                              (typeof rawEp.downloadLink720p === 'string' && rawEp.downloadLink720p.trim()) ||
                              (typeof rawEp.downloadLink480p === 'string' && rawEp.downloadLink480p.trim()) ||
                              (typeof rawEp.downloadLink1080p === 'string' && rawEp.downloadLink1080p.trim()) ||
                              undefined;
                            const epVideoUrl =
                              (typeof rawEp.videoUrl === 'string' && rawEp.videoUrl.trim()) ||
                              ep720 ||
                              ep480 ||
                              ep1080 ||
                              '';
                            const hasExplicitQuals = Boolean(ep480 || ep720 || ep1080 || epDlMkv);
                            const resolved480 = hasExplicitQuals ? ep480 : epVideoUrl || undefined;
                            const resolved720 = hasExplicitQuals ? ep720 : epVideoUrl || undefined;
                            const resolved1080 = hasExplicitQuals ? ep1080 : epVideoUrl || undefined;
                            const resolvedDl = hasExplicitQuals ? epDlMkv : epVideoUrl || undefined;
                            return {
                              ...ep,
                              id: ep.id || `ep_${docSnap.id}_s${normalizedSeasonNum}_${normalizedEpNum}`,
                              episodeNumber: normalizedEpNum,
                              ...(manualEpNum !== undefined ? { manualEpisodeNumber: manualEpNum } : {}),
                              ...(sourceFilename ? { sourceFilename } : {}),
                              thumbnailUrl: toGoogleDriveThumbnailUrl(ep.thumbnailUrl || showPoster),
                              videoUrl: epVideoUrl,
                              qualities: {
                                '480p': resolved480 || '',
                                '720p': resolved720 || '',
                                '1080p': resolved1080 || '',
                              },
                              link480p: resolved480,
                              link720p: resolved720,
                              link1080p: resolved1080,
                              downloadMkvUrl: resolvedDl,
                            };
                          })
                        : [],
                    };
                  })
                )
              : [],
            trailerUrl: trailerUrl || undefined,
            hasEpisodeChunks: Boolean(data.hasEpisodeChunks),
            totalEpisodesCount:
              typeof data.totalEpisodesCount === 'number' && data.totalEpisodesCount > 0
                ? Math.floor(data.totalEpisodesCount)
                : undefined,
            viewsCount: realViewsCount,
            createdAt: parseTimestampMs(data.createdAt),
            createdBy: typeof data.createdBy === 'string' ? data.createdBy : undefined,
            createdByEmail: typeof data.createdByEmail === 'string' ? data.createdByEmail : undefined,
          };
        });
        loadedShows.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
        setTvShows(loadedShows);
        setSelectedShowForDetails((prev) => {
          if (!prev) return null;
          return loadedShows.find((s) => s.id === prev.id) || prev;
        });
        setTvShowsLoading(false);

        // Transparently hydrate overflow episode chunks for very large series (>850KB)
        const chunkedShows = loadedShows.filter((s) => s.hasEpisodeChunks);
        if (chunkedShows.length > 0) {
          Promise.all(
            chunkedShows.map(async (show) => {
              try {
                const chunkSnap = await getDocs(collection(db, 'tvshows', show.id, 'episodeChunks'));
                if (chunkSnap.empty) return null;
                const extraEpisodesBySeason = new Map<number, Episode[]>();
                const sortedDocs = [...chunkSnap.docs].sort((a, b) =>
                  a.id.localeCompare(b.id, undefined, { numeric: true })
                );
                for (const d of sortedDocs) {
                  const payload = d.data() as { seasonNumber?: number; episodes?: Episode[] };
                  const sNum = Number(payload.seasonNumber) || 1;
                  const eps = Array.isArray(payload.episodes) ? payload.episodes : [];
                  if (!extraEpisodesBySeason.has(sNum)) {
                    extraEpisodesBySeason.set(sNum, []);
                  }
                  extraEpisodesBySeason.get(sNum)!.push(
                    ...eps.map((ep, idx) => {
                      const vUrl = (ep.videoUrl || '').trim();
                      const q480 = (ep.link480p || ep.qualities?.['480p'] || '').trim();
                      const q720 = (ep.link720p || ep.qualities?.['720p'] || '').trim();
                      const q1080 = (ep.link1080p || ep.qualities?.['1080p'] || '').trim();
                      const dl = (ep.downloadMkvUrl || '').trim();
                      const hasExplicit = Boolean(q480 || q720 || q1080 || dl);
                      const resolved480 = hasExplicit ? q480 || undefined : vUrl || undefined;
                      const resolved720 = hasExplicit ? q720 || undefined : vUrl || undefined;
                      const resolved1080 = hasExplicit ? q1080 || undefined : vUrl || undefined;
                      const resolvedDl = hasExplicit ? dl || undefined : vUrl || undefined;
                      return {
                        ...ep,
                        id: ep.id || `ep_${show.id}_s${sNum}_${ep.episodeNumber || idx + 1}`,
                        thumbnailUrl: toGoogleDriveThumbnailUrl(ep.thumbnailUrl || show.posterUrl),
                        videoUrl: vUrl,
                        qualities: {
                          '480p': resolved480 || '',
                          '720p': resolved720 || '',
                          '1080p': resolved1080 || '',
                        },
                        link480p: resolved480,
                        link720p: resolved720,
                        link1080p: resolved1080,
                        downloadMkvUrl: resolvedDl,
                        synopsis: ep.synopsis || '',
                        fileSizeMb: Number(ep.fileSizeMb) || 240,
                      };
                    })
                  );
                }
                const mergedSeasonsMap = new Map<number, Season>();
                for (const sn of show.seasons || []) {
                  mergedSeasonsMap.set(sn.seasonNumber, {
                    ...sn,
                    episodes: [...(sn.episodes || [])],
                  });
                }
                for (const [sNum, extraEps] of extraEpisodesBySeason.entries()) {
                  const target = mergedSeasonsMap.get(sNum) || {
                    seasonNumber: sNum,
                    title: `Season ${sNum}`,
                    episodes: [],
                  };
                  const epByKey = new Map<string, Episode>();
                  for (const e of target.episodes) epByKey.set(e.id || `num_${e.episodeNumber}`, e);
                  for (const e of extraEps) epByKey.set(e.id || `num_${e.episodeNumber}`, e);
                  target.episodes = sortEpisodesList(Array.from(epByKey.values()), sNum);
                  mergedSeasonsMap.set(sNum, target);
                }
                return {
                  showId: show.id,
                  seasons: sortSeasonsAndEpisodes(Array.from(mergedSeasonsMap.values())),
                };
              } catch {
                return null;
              }
            })
          ).then((results) => {
            const updates = results.filter(Boolean) as Array<{ showId: string; seasons: Season[] }>;
            if (updates.length === 0) return;
            const updateMap = new Map(updates.map((u) => [u.showId, u.seasons]));
            setTvShows((prev) =>
              prev.map((s) => (updateMap.has(s.id) ? { ...s, seasons: updateMap.get(s.id)! } : s))
            );
            setSelectedShowForDetails((prev) =>
              prev && updateMap.has(prev.id)
                ? { ...prev, seasons: updateMap.get(prev.id)! }
                : prev
            );
          });
        }
      },
      (error) => {
        const info = buildFirestoreErrorInfo(error, OperationType.LIST, 'tvshows');
        console.warn('Firestore TV Shows listener:', JSON.stringify(info));
        setTvShows([]);
        setTvShowsLoading(false);
      }
    );

    return () => unsubscribe();
  }, [currentUser?.id, currentUser?.email]);

  // 4. Real-time Firestore listener for "livetv" collection merged with Ugandan defaults
  useEffect(() => {
    const liveRef = collection(db, 'livetv');
    const unsubscribe = onSnapshot(
      liveRef,
      (snapshot) => {
        const defaultMap = new Map<string, LiveTVChannel>();
        DEFAULT_LIVE_CHANNELS.forEach((ch) => defaultMap.set(ch.id, ch));

        snapshot.docs.forEach((docSnap) => {
          const data = docSnap.data() as Record<string, unknown>;
          const fallback = defaultMap.get(docSnap.id);
          const merged: LiveTVChannel = {
            id: docSnap.id,
            name: typeof data.name === 'string' && data.name ? data.name : fallback?.name || 'Live Channel',
            logoUrl: toGoogleDriveThumbnailUrl(
              typeof data.logoUrl === 'string' && data.logoUrl ? data.logoUrl : fallback?.logoUrl || ''
            ),
            youtubeLiveUrl:
              typeof data.youtubeLiveUrl === 'string' &&
              data.youtubeLiveUrl &&
              !(fallback && data.youtubeLiveUrl.includes('embed/live_stream?channel='))
                ? data.youtubeLiveUrl
                : fallback?.youtubeLiveUrl || '',
            description:
              typeof data.description === 'string'
                ? data.description
                : fallback?.description || '',
            watchingNow:
              typeof data.watchingNow === 'number' && !Number.isNaN(data.watchingNow)
                ? data.watchingNow
                : fallback?.watchingNow || 100,
            isLive: typeof data.isLive === 'boolean' ? data.isLive : true,
            isDeleted: Boolean(data.isDeleted),
            order: typeof data.order === 'number' ? data.order : fallback?.order || 99,
            createdAt: parseTimestampMs(data.createdAt) || fallback?.createdAt || 0,
            updatedAt: parseTimestampMs(data.updatedAt) || 0,
            createdBy: typeof data.createdBy === 'string' ? data.createdBy : undefined,
            createdByEmail: typeof data.createdByEmail === 'string' ? data.createdByEmail : undefined,
          };
          defaultMap.set(docSnap.id, merged);
        });

        const mergedList = Array.from(defaultMap.values())
          .filter((ch) => !ch.isDeleted)
          .sort((a, b) => (a.order ?? 99) - (b.order ?? 99));

        setLiveChannels(mergedList);
        try {
          localStorage.setItem(STORAGE_KEYS.LIVE_CHANNELS, JSON.stringify(mergedList));
        } catch {}
      },
      () => {
        // Fallback smoothly to cached/default Ugandan channels
      }
    );

    return () => unsubscribe();
  }, []);

  // 4b. Real-time Firestore listener for dedicated "musicVideos" collection (separate from movies)
  useEffect(() => {
    const musicRef = collection(db, 'musicVideos');
    const unsubscribe = onSnapshot(
      musicRef,
      (snapshot) => {
        const validCategories = new Set<string>(MUSIC_VIDEO_CATEGORIES);
        const list: MusicVideo[] = snapshot.docs.map((docSnap) => {
          const data = docSnap.data() as Record<string, unknown>;
          const rawCategory = typeof data.category === 'string' ? data.category.trim() : 'Ugandan';
          const category = (validCategories.has(rawCategory) ? rawCategory : 'Ugandan') as MusicCategory;
          const likedByUsers =
            data.likedByUsers && typeof data.likedByUsers === 'object'
              ? (data.likedByUsers as Record<string, boolean>)
              : {};
          const rawViews = typeof data.viewsCount === 'number' && Number.isFinite(data.viewsCount)
            ? Math.max(0, Math.floor(data.viewsCount))
            : 0;
          const rawLikes = typeof data.likesCount === 'number' && Number.isFinite(data.likesCount)
            ? Math.max(0, Math.floor(data.likesCount))
            : Object.values(likedByUsers).filter(Boolean).length;

          return {
            id: docSnap.id,
            title: typeof data.title === 'string' && data.title.trim() ? data.title.trim() : 'Untitled Song',
            artist: typeof data.artist === 'string' && data.artist.trim() ? data.artist.trim() : 'Unknown Artist',
            thumbnailUrl: toGoogleDriveThumbnailUrl(
              typeof data.thumbnailUrl === 'string' ? data.thumbnailUrl : ''
            ),
            videoUrl: typeof data.videoUrl === 'string' ? data.videoUrl : '',
            link480p:
              (typeof data['480pLink'] === 'string' && data['480pLink'].trim()) ||
              (typeof data.link480p === 'string' && data.link480p.trim()) ||
              undefined,
            link720p:
              (typeof data['720pLink'] === 'string' && data['720pLink'].trim()) ||
              (typeof data.link720p === 'string' && data.link720p.trim()) ||
              undefined,
            link1080p:
              (typeof data['1080pLink'] === 'string' && data['1080pLink'].trim()) ||
              (typeof data.link1080p === 'string' && data.link1080p.trim()) ||
              undefined,
            backupVideoUrl:
              (typeof data.backupVideoUrl === 'string' && data.backupVideoUrl.trim()) ||
              (typeof data.backupLink === 'string' && data.backupLink.trim()) ||
              undefined,
            category,
            duration: typeof data.duration === 'string' && data.duration.trim() ? data.duration.trim() : '3:30',
            viewsCount: rawViews,
            likesCount: rawLikes,
            likedByUsers,
            createdAt: parseTimestampMs(data.createdAt) || 0,
            createdBy: typeof data.createdBy === 'string' ? data.createdBy : undefined,
            createdByEmail: typeof data.createdByEmail === 'string' ? data.createdByEmail : undefined,
          };
        });

        list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
        setMusicVideos(list);
        setMusicVideosLoading(false);
      },
      () => {
        setMusicVideosLoading(false);
      }
    );

    return () => unsubscribe();
  }, []);

  // 4c. Real-time Firestore listener for dedicated "premieres" collection (100% FREE for all users)
  useEffect(() => {
    const premieresRef = collection(db, 'premieres');
    const unsubscribe = onSnapshot(
      premieresRef,
      (snapshot) => {
        const list: Premiere[] = snapshot.docs.map((docSnap) => {
          const data = docSnap.data() as Record<string, unknown>;
          const rawOverride = typeof data.statusOverride === 'string' ? data.statusOverride : 'auto';
          const statusOverride: PremiereStatusMode =
            rawOverride === 'live' || rawOverride === 'upcoming' || rawOverride === 'past'
              ? rawOverride
              : 'auto';
          const startTime = parseTimestampMs(data.startTime) || parseTimestampMs(data.createdAt) || Date.now();
          const durationMinutes =
            typeof data.durationMinutes === 'number' && Number.isFinite(data.durationMinutes)
              ? Math.max(15, Math.floor(data.durationMinutes))
              : 120;
          const rawViews =
            typeof data.viewsCount === 'number' && Number.isFinite(data.viewsCount)
              ? Math.max(0, Math.floor(data.viewsCount))
              : 0;
          const rawReminders =
            typeof data.reminderCount === 'number' && Number.isFinite(data.reminderCount)
              ? Math.max(0, Math.floor(data.reminderCount))
              : 0;

          return {
            id: docSnap.id,
            title: typeof data.title === 'string' && data.title.trim() ? data.title.trim() : 'Untitled Premiere',
            description: typeof data.description === 'string' ? data.description.trim() : '',
            posterUrl: toGoogleDriveThumbnailUrl(typeof data.posterUrl === 'string' ? data.posterUrl : ''),
            backdropUrl: toGoogleDriveThumbnailUrl(typeof data.backdropUrl === 'string' ? data.backdropUrl : ''),
            videoUrl: typeof data.videoUrl === 'string' ? data.videoUrl.trim() : '',
            link480p:
              (typeof data['480pLink'] === 'string' && data['480pLink'].trim()) ||
              (typeof data.link480p === 'string' && data.link480p.trim()) ||
              undefined,
            link720p:
              (typeof data['720pLink'] === 'string' && data['720pLink'].trim()) ||
              (typeof data.link720p === 'string' && data.link720p.trim()) ||
              undefined,
            link1080p:
              (typeof data['1080pLink'] === 'string' && data['1080pLink'].trim()) ||
              (typeof data.link1080p === 'string' && data.link1080p.trim()) ||
              undefined,
            backupVideoUrl:
              (typeof data.backupVideoUrl === 'string' && data.backupVideoUrl.trim()) ||
              (typeof data.backupLink === 'string' && data.backupLink.trim()) ||
              undefined,
            vjName: typeof data.vjName === 'string' ? data.vjName.trim() : undefined,
            genre: typeof data.genre === 'string' ? data.genre.trim() : undefined,
            duration: typeof data.duration === 'string' && data.duration.trim() ? data.duration.trim() : `${Math.floor(durationMinutes / 60)}h ${String(durationMinutes % 60).padStart(2, '0')}m`,
            durationMinutes,
            startTime,
            statusOverride,
            isFree: true, // Always 100% FREE — never paid
            viewsCount: rawViews,
            reminderCount: rawReminders,
            createdAt: parseTimestampMs(data.createdAt) || 0,
            createdBy: typeof data.createdBy === 'string' ? data.createdBy : undefined,
            createdByEmail: typeof data.createdByEmail === 'string' ? data.createdByEmail : undefined,
          };
        });

        list.sort((a, b) => (b.createdAt || b.startTime) - (a.createdAt || a.startTime));
        setPremieres(list);
        setPremieresLoading(false);
      },
      () => {
        setPremieresLoading(false);
      }
    );

    return () => unsubscribe();
  }, []);

  // 5. Real-time Firestore listener for "users" collection (powers Admin Users page & live trial/paid sync)
  useEffect(() => {
    const targetDb = adminUser ? adminDb : db;
    const usersRef = collection(targetDb, 'users');
    const unsubscribe = onSnapshot(
      usersRef,
      (snapshot) => {
        const remoteUsers: UserAccount[] = snapshot.docs.map((docSnap) => {
          const data = docSnap.data() as Record<string, unknown>;
          const createdMs =
            parseTimestampMs(data.createdAt) ||
            parseTimestampMs(data.trialStartDate) ||
            (typeof data.joinedDate === 'string' && !Number.isNaN(Date.parse(data.joinedDate))
              ? Date.parse(data.joinedDate)
              : Date.now());
          const trialStartDate = parseTimestampMs(data.trialStartDate) || createdMs;
          const trialEndDate =
            parseTimestampMs(data.trialEndDate) ||
            trialStartDate + TRIAL_DURATION_DAYS * MS_PER_DAY;
          const joinedDate =
            typeof data.joinedDate === 'string' && data.joinedDate && data.joinedDate !== 'Just now'
              ? data.joinedDate
              : new Date(createdMs).toLocaleDateString('en-GB', {
                  day: 'numeric',
                  month: 'short',
                  year: 'numeric',
                });

          return {
            id: docSnap.id,
            name: typeof data.name === 'string' && data.name ? data.name : 'MovieKart Viewer',
            username: typeof data.username === 'string' ? data.username : undefined,
            email: typeof data.email === 'string' ? data.email : '',
            phone: typeof data.phone === 'string' ? data.phone : '',
            avatar: typeof data.avatar === 'string' && data.avatar ? data.avatar : '/pwa-192x192.png',
            authProvider:
              data.authProvider === 'google' || data.authProvider === 'phone' || data.authProvider === 'email'
                ? data.authProvider
                : 'email',
            subscription:
              data.subscription === 'MovieKart VIP' ||
              data.subscription === 'Standard HD' ||
              data.subscription === 'Free Pass'
                ? data.subscription
                : 'Free Pass',
            status: data.status === 'suspended' ? 'suspended' : 'active',
            joinedDate,
            createdAt: createdMs,
            trialStartDate,
            trialEndDate,
            trialStatus:
              data.trialStatus === 'Paid' ||
              data.trialStatus === 'Expired' ||
              data.trialStatus === 'Free Trial'
                ? data.trialStatus
                : undefined,
            isPaid: Boolean(data.isPaid),
            paidAt: parseTimestampMs(data.paidAt) || undefined,
            paidUntil:
              parseTimestampMs(data.paidUntil) ||
              parseTimestampMs(data.subscriptionEndDate) ||
              undefined,
            momoProvider:
              data.momoProvider === 'Airtel Money' ? 'Airtel Money' : 'MTN Mobile Money',
            storageUsedMb: typeof data.storageUsedMb === 'number' ? data.storageUsedMb : 0,
            downloadsCount: typeof data.downloadsCount === 'number' ? data.downloadsCount : 0,
            moviesWatchedCount: typeof data.moviesWatchedCount === 'number' ? data.moviesWatchedCount : 0,
          };
        });

        setUsers((prev) => {
          const map = new Map<string, UserAccount>();
          prev.forEach((u) => map.set(u.id, u));
          remoteUsers.forEach((u) => map.set(u.id, { ...(map.get(u.id) || {}), ...u }));
          const mergedList = Array.from(map.values()).sort(
            (a, b) => (b.createdAt || b.trialStartDate || 0) - (a.createdAt || a.trialStartDate || 0)
          );
          try {
            localStorage.setItem(STORAGE_KEYS.USERS, JSON.stringify(mergedList));
          } catch {}
          return mergedList;
        });

        // Keep logged-in currentUser synced if Admin updates their Paid/Expired/Active status
        setCurrentUser((prev) => {
          if (!prev) return prev;
          const remoteMatch = remoteUsers.find((u) => u.id === prev.id);
          if (!remoteMatch) return prev;
          const updated: UserAccount = {
            ...prev,
            isPaid: remoteMatch.isPaid,
            paidAt: remoteMatch.paidAt || prev.paidAt,
            paidUntil: remoteMatch.paidUntil || prev.paidUntil,
            trialStatus: remoteMatch.trialStatus,
            trialStartDate: remoteMatch.trialStartDate || prev.trialStartDate,
            trialEndDate: remoteMatch.trialEndDate || prev.trialEndDate,
            subscription: remoteMatch.subscription,
            status: remoteMatch.status,
          };
          try {
            localStorage.setItem(`moviekart_ug_user_${updated.id}_profile`, JSON.stringify(updated));
          } catch {}
          return updated;
        });
      },
      () => {
        // Fallback silently to local users cache if Firestore users list rules restrict read
      }
    );

    return () => unsubscribe();
  }, [adminUser?.uid]);

  // 6. Real-time Firestore listener for "team_members" collection
  useEffect(() => {
    const targetDb = adminUser ? adminDb : db;
    const teamRef = collection(targetDb, 'team_members');
    const unsubscribe = onSnapshot(
      teamRef,
      (snapshot) => {
        const remoteMembers: TeamMember[] = snapshot.docs
          .map((docSnap): TeamMember => {
            const data = docSnap.data() as Record<string, unknown>;
            return {
              id: docSnap.id,
              email: typeof data.email === 'string' ? data.email.trim().toLowerCase() : '',
              role: (data.role === 'Admin' ? 'Admin' : 'Poster') as TeamRole,
              password: typeof data.password === 'string' ? data.password : undefined,
              invitedBy: typeof data.invitedBy === 'string' ? data.invitedBy : undefined,
              createdAt: parseTimestampMs(data.createdAt),
              status: (data.status === 'removed' ? 'removed' : 'active') as TeamMember['status'],
            };
          })
          .filter((m) => Boolean(m.email) && m.status !== 'removed');

        setTeamMembers((prev) => {
          const map = new Map<string, TeamMember>();
          prev.forEach((m) => map.set(m.id, m));
          remoteMembers.forEach((m) => map.set(m.id, m));
          const list = Array.from(map.values()).filter((m) => m.status !== 'removed');
          try {
            localStorage.setItem(STORAGE_KEYS.TEAM_MEMBERS, JSON.stringify(list));
          } catch {}
          return list;
        });
      },
      () => {
        // Fallback cleanly to local team_members cache
      }
    );

    return () => unsubscribe();
  }, [adminUser?.uid]);

  // Real-time Firestore listener for "vouchers" collection
  useEffect(() => {
    const targetDb = adminUser ? adminDb : db;
    const vouchersRef = collection(targetDb, 'vouchers');
    const unsubscribe = onSnapshot(
      vouchersRef,
      (snapshot) => {
        const remoteVouchers: VoucherCode[] = snapshot.docs.map((docSnap) => {
          const d = docSnap.data() as Record<string, unknown>;
          const planId = (
            d.planId === '3d' || d.planId === '14d' || d.planId === '30d' ? d.planId : '30d'
          ) as VoucherPlanId;
          const cfg = VOUCHER_PLANS.find((p) => p.id === planId) || VOUCHER_PLANS[2];
          return {
            id: docSnap.id,
            code: typeof d.code === 'string' && d.code ? d.code : docSnap.id,
            planId,
            planLabel:
              d.planLabel === '3 Days' || d.planLabel === '2 Weeks' || d.planLabel === '1 Month'
                ? d.planLabel
                : cfg.label,
            priceUgx: typeof d.priceUgx === 'number' ? d.priceUgx : cfg.priceUgx,
            durationDays: typeof d.durationDays === 'number' ? d.durationDays : cfg.durationDays,
            status: d.status === 'used' ? 'used' : 'unused',
            usedBy: typeof d.usedBy === 'string' ? d.usedBy : undefined,
            usedByUserId: typeof d.usedByUserId === 'string' ? d.usedByUserId : undefined,
            usedAt: parseTimestampMs(d.usedAt) || undefined,
            expiresAt: parseTimestampMs(d.expiresAt) || undefined,
            createdAt: parseTimestampMs(d.createdAt) || Date.now(),
            createdBy: typeof d.createdBy === 'string' ? d.createdBy : undefined,
          };
        });

        setVouchers((prev) => {
          const map = new Map<string, VoucherCode>();
          prev.forEach((v) => map.set(v.code, v));
          remoteVouchers.forEach((v) => map.set(v.code, v));
          const merged = Array.from(map.values()).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
          try {
            localStorage.setItem(STORAGE_KEYS.VOUCHERS, JSON.stringify(merged));
          } catch {}
          return merged;
        });
      },
      () => {
        // Fallback cleanly to local voucher cache
      }
    );

    return () => unsubscribe();
  }, [adminUser?.uid]);

  // Keep selectedMovieForDetails synced if live Firestore data updates
  useEffect(() => {
    if (selectedMovieForDetails) {
      const latest = movies.find((m) => m.id === selectedMovieForDetails.id);
      if (latest) {
        setSelectedMovieForDetails(latest);
      }
    }
  }, [movies, selectedMovieForDetails?.id]);

  // Sync local preferences
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.CONTENT_MODE, contentMode);
    } catch {}
  }, [contentMode]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.USERS, JSON.stringify(users));
    } catch {}
  }, [users]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.WATCHLIST, JSON.stringify(watchlist));
    } catch {}
  }, [watchlist]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.DOWNLOADS, JSON.stringify(downloads));
    } catch {}
  }, [downloads]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.OFFLINE, String(offlineMode));
    } catch {}
  }, [offlineMode]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.CONTINUE_WATCHING, JSON.stringify(continueWatchingList));
    } catch {}
  }, [continueWatchingList]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.WATCH_HISTORY, JSON.stringify(watchHistory));
    } catch {}
  }, [watchHistory]);

  // Per-user isolated storage + Firestore synchronization
  useEffect(() => {
    if (currentUser) {
      try {
        localStorage.setItem(`moviekart_ug_user_${currentUser.id}_watchlist`, JSON.stringify(watchlist));
      } catch {}
      setDoc(
        doc(db, 'users', currentUser.id),
        { watchlist, updatedAt: serverTimestamp() },
        { merge: true }
      ).catch(() => {});
    }
  }, [watchlist, currentUser?.id]);

  useEffect(() => {
    if (currentUser) {
      try {
        localStorage.setItem(`moviekart_ug_user_${currentUser.id}_downloads`, JSON.stringify(downloads));
      } catch {}
    }
  }, [downloads, currentUser?.id]);

  useEffect(() => {
    if (currentUser) {
      try {
        localStorage.setItem(
          `moviekart_ug_user_${currentUser.id}_continue_watching`,
          JSON.stringify(continueWatchingList)
        );
      } catch {}
    }
  }, [continueWatchingList, currentUser?.id]);

  useEffect(() => {
    if (currentUser) {
      try {
        localStorage.setItem(
          `moviekart_ug_user_${currentUser.id}_watch_history`,
          JSON.stringify(watchHistory)
        );
      } catch {}
      setDoc(
        doc(db, 'users', currentUser.id),
        {
          watchHistory: watchHistory.slice(0, 50),
          moviesWatchedCount: watchHistory.length,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      ).catch(() => {});
    }
  }, [watchHistory, currentUser?.id]);

  useEffect(() => {
    if (currentUser) {
      try {
        localStorage.setItem(STORAGE_KEYS.CURRENT_USER_ID, currentUser.id);
        localStorage.setItem(`moviekart_ug_user_${currentUser.id}_profile`, JSON.stringify(currentUser));
      } catch {}
    } else {
      try {
        localStorage.removeItem(STORAGE_KEYS.CURRENT_USER_ID);
      } catch {}
    }
  }, [currentUser]);

  // Measure real phone/device storage via StorageManager API + exact IndexedDB video bytes
  const refreshDeviceStorage = useCallback(async () => {
    try {
      const info = await getRealDeviceStorageInfo();
      setDeviceStorage(info);
      const realMb = +(info.moviesBytes / (1024 * 1024)).toFixed(2);
      setCurrentUser((prev) => {
        if (!prev) return prev;
        if (prev.storageUsedMb === realMb && prev.downloadsCount === info.moviesCount) {
          return prev;
        }
        return {
          ...prev,
          storageUsedMb: realMb,
          downloadsCount: info.moviesCount
        };
      });
    } catch {
      // ignore
    }
  }, []);

  // Reconcile persisted download metadata with actual video Blobs stored in IndexedDB on mount / user switch
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const metaMap = await getAllOfflineVideoMeta();
      if (cancelled) return;

      setDownloads((prev) =>
        prev.map((item) => {
          const isActivelyRunning = activeDownloadControllersRef.current.has(item.movieId);
          const localMeta = metaMap[item.movieId];

          if (localMeta) {
            const realMb = +(localMeta.sizeBytes / (1024 * 1024)).toFixed(2);
            return {
              ...item,
              status: 'completed',
              progress: 100,
              speedMbps: 0,
              fileSizeBytes: localMeta.sizeBytes,
              fileSizeMb: realMb,
              downloadedBytes: localMeta.sizeBytes,
              totalBytes: localMeta.sizeBytes,
              mimeType: localMeta.mimeType,
              fileName: localMeta.fileName,
              hasLocalBlob: true,
              errorMessage: undefined
            };
          }

          if (item.status === 'downloading' && !isActivelyRunning) {
            return { ...item, status: 'paused', speedMbps: 0, hasLocalBlob: false };
          }

          if (item.status === 'completed') {
            return { ...item, hasLocalBlob: false };
          }

          return item;
        })
      );

      await refreshDeviceStorage();
    })();

    return () => {
      cancelled = true;
    };
  }, [currentUser?.id, refreshDeviceStorage]);

  // Auto-switch to Downloads tab whenever the phone loses internet connection
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const handleGoOffline = () => {
      setOfflineMode(true);
      if (!isAdminPath() && !isPosterPath()) {
        setActiveTabState('downloads');
      }
      showToast('Offline Mode — showing your downloaded movies');
    };

    const handleGoOnline = () => {
      setOfflineMode(false);
      showToast('Back online!');
    };

    window.addEventListener('offline', handleGoOffline);
    window.addEventListener('online', handleGoOnline);

    return () => {
      window.removeEventListener('offline', handleGoOffline);
      window.removeEventListener('online', handleGoOnline);
    };
  }, []);

  // Abort any in-flight downloads when provider unmounts
  useEffect(() => {
    return () => {
      activeDownloadControllersRef.current.forEach((ctrl) => ctrl.abort());
      activeDownloadControllersRef.current.clear();
    };
  }, []);

  const toggleWatchlist = (id: string) => {
    setWatchlist((prev) => {
      const exists = prev.includes(id);
      if (exists) {
        showToast('Removed from Watchlist');
        return prev.filter((item) => item !== id);
      } else {
        showToast('Added to your Watchlist');
        return [...prev, id];
      }
    });
  };

  const isInWatchlist = (id: string) => watchlist.includes(id);

  const startDownload = (
    item:
      | Movie
      | {
          id: string;
          title: string;
          genre: string;
          posterUrl: string;
          videoUrl: string;
          fileSizeMb?: number;
          isEpisode?: boolean;
          episodeTitle?: string;
        },
    quality: string = '1080p FHD',
    options?: { force?: boolean }
  ) => {
    if (!downloadsEnabled) {
      showToast('Download is off for now, we are fixing it. Please watch online.');
      return;
    }
    const force = Boolean(options?.force);
    const existing = downloads.find((d) => d.movieId === item.id);
    if (!force && existing && existing.status === 'completed' && existing.hasLocalBlob) {
      showToast(`"${item.title}" is already saved on your phone.`);
      return;
    }

    if (force) {
      const prevController = activeDownloadControllersRef.current.get(item.id);
      if (prevController) {
        prevController.abort();
        activeDownloadControllersRef.current.delete(item.id);
      }
      void deleteOfflineVideoBlob(item.id);
    } else if (activeDownloadControllersRef.current.has(item.id)) {
      showToast(`"${item.title}" is already downloading.`);
      return;
    }

    if (!item.videoUrl || !item.videoUrl.trim()) {
      showToast('This title does not have a downloadable video file.');
      return;
    }

    const isEp = 'isEpisode' in item && !!item.isEpisode;
    const epTitle = 'episodeTitle' in item ? item.episodeTitle : undefined;
    const controller = new AbortController();
    activeDownloadControllersRef.current.set(item.id, controller);

    const newItem: DownloadItem = {
      movieId: item.id,
      movieTitle: item.title,
      genre: item.genre,
      posterUrl: item.posterUrl,
      videoUrl: item.videoUrl,
      quality,
      fileSizeMb: 0,
      fileSizeBytes: 0,
      downloadedBytes: 0,
      totalBytes: undefined,
      progress: 0,
      status: 'downloading',
      speedMbps: 0,
      hasLocalBlob: false,
      savedToGallery: false,
      errorMessage: undefined,
      isEpisode: isEp,
      episodeTitle: epTitle
    };

    setDownloads((prev) => [newItem, ...prev.filter((d) => d.movieId !== item.id)]);
    showToast(`Downloading "${item.title}" inside MovieKart...`);

    void requestPersistentStorage();

    (async () => {
      try {
        // Check available phone storage before downloading (< 1 GB free warning)
        const preStorage = await getRealDeviceStorageInfo();
        setDeviceStorage(preStorage);
        if (preStorage.isLowStorage) {
          showToast(
            `Low phone storage warning (${formatMegabytes(preStorage.availableBytes)} free). Delete old movies if download fails.`
          );
        }

        const result = await downloadVideoWithProgress({
          videoUrl: item.videoUrl,
          title: item.title,
          signal: controller.signal,
          onProgress: (info) => {
            if (controller.signal.aborted) return;
            setDownloads((prev) =>
              prev.map((d) => {
                if (d.movieId !== item.id) return d;
                const realBytes = info.totalBytes ?? info.downloadedBytes;
                return {
                  ...d,
                  progress: info.progress,
                  downloadedBytes: info.downloadedBytes,
                  totalBytes: info.totalBytes ?? undefined,
                  fileSizeBytes: realBytes,
                  fileSizeMb: +(realBytes / (1024 * 1024)).toFixed(2),
                  speedMbps: info.speedMbps,
                  status: 'downloading'
                };
              })
            );
          }
        });

        if (controller.signal.aborted) return;

        // Save verified playable MP4 Blob inside IndexedDB (key = movieId) for 100% in-website offline play
        await saveOfflineVideoBlob({
          id: item.id,
          blob: result.blob,
          sizeBytes: result.sizeBytes,
          mimeType: result.mimeType,
          fileName: result.fileName,
          savedAt: Date.now(),
          durationSeconds: result.durationSeconds
        });

        const realMb = +(result.sizeBytes / (1024 * 1024)).toFixed(2);
        const nowLabel = new Date().toLocaleDateString('en-US', {
          month: 'short',
          day: 'numeric'
        });

        setDownloads((prev) =>
          prev.map((d) =>
            d.movieId === item.id
              ? {
                  ...d,
                  progress: 100,
                  status: 'completed',
                  speedMbps: 0,
                  fileSizeBytes: result.sizeBytes,
                  fileSizeMb: realMb,
                  downloadedBytes: result.sizeBytes,
                  totalBytes: result.sizeBytes,
                  mimeType: result.mimeType,
                  fileName: result.fileName,
                  durationSeconds: result.durationSeconds,
                  hasLocalBlob: true,
                  errorMessage: undefined,
                  downloadedAt: nowLabel
                }
              : d
          )
        );

        await refreshDeviceStorage();
        showToast(
          `"${item.title}" (${formatMegabytes(result.sizeBytes)}) ready to play offline inside MovieKart!`
        );
      } catch (err) {
        if (controller.signal.aborted) return;
        console.error(`[MovieKart Download Error] ${item.title}:`, err);
        const rawMessage = err instanceof Error ? err.message : '';
        const friendlyMessage = rawMessage
          ? rawMessage.toLowerCase().includes('private') ||
            rawMessage.toLowerCase().includes('retry')
            ? rawMessage
            : rawMessage.toLowerCase().startsWith('download failed')
              ? `${rawMessage} - Tap to retry`
              : `Download failed - Tap to retry (${rawMessage})`
          : 'Download failed - Tap to retry';

        // Delete any broken or partial offline file automatically
        void deleteOfflineVideoBlob(item.id).then(() => refreshDeviceStorage());

        setDownloads((prev) =>
          prev.map((d) =>
            d.movieId === item.id
              ? {
                  ...d,
                  progress: 0,
                  status: 'error',
                  speedMbps: 0,
                  hasLocalBlob: false,
                  errorMessage: friendlyMessage
                }
              : d
          )
        );
        showToast(friendlyMessage.length > 90 ? 'Download failed - Tap to retry' : friendlyMessage);
      } finally {
        activeDownloadControllersRef.current.delete(item.id);
      }
    })();
  };

  const pauseDownload = (id: string) => {
    const controller = activeDownloadControllersRef.current.get(id);
    if (controller) {
      controller.abort();
      activeDownloadControllersRef.current.delete(id);
    }
    setDownloads((prev) =>
      prev.map((d) => (d.movieId === id ? { ...d, status: 'paused', speedMbps: 0 } : d))
    );
    showToast('Download paused');
  };

  const resumeDownload = (id: string) => {
    if (!downloadsEnabled) {
      showToast('Download is off for now, we are fixing it. Please watch online.');
      return;
    }
    const existing = downloads.find((d) => d.movieId === id);
    if (!existing) return;
    startDownload(
      {
        id: existing.movieId,
        title: existing.movieTitle,
        genre: existing.genre,
        posterUrl: existing.posterUrl,
        videoUrl: existing.videoUrl,
        fileSizeMb: existing.fileSizeMb,
        isEpisode: existing.isEpisode,
        episodeTitle: existing.episodeTitle
      },
      existing.quality,
      { force: true }
    );
  };

  const deleteDownload = (id: string) => {
    const controller = activeDownloadControllersRef.current.get(id);
    if (controller) {
      controller.abort();
      activeDownloadControllersRef.current.delete(id);
    }
    setDownloads((prev) => prev.filter((d) => d.movieId !== id));
    void (async () => {
      await deleteOfflineVideoBlob(id);
      await refreshDeviceStorage();
    })();
    showToast('Download deleted from phone storage');
  };

  const deleteBadDownloads = () => {
    const MIN_VALID_BYTES = 10 * 1024 * 1024; // 10 MB
    const badIds: string[] = [];
    for (const d of downloads) {
      const sizeBytes =
        d.fileSizeBytes && d.fileSizeBytes > 0
          ? d.fileSizeBytes
          : (d.fileSizeMb || 0) * 1024 * 1024;
      if (d.status === 'error' || !d.hasLocalBlob || sizeBytes < MIN_VALID_BYTES) {
        badIds.push(d.movieId);
      }
    }
    if (badIds.length === 0) {
      showToast('No bad downloads (< 10 MB) found.');
      return;
    }
    const badSet = new Set(badIds);
    for (const id of badIds) {
      const ctrl = activeDownloadControllersRef.current.get(id);
      if (ctrl) {
        ctrl.abort();
        activeDownloadControllersRef.current.delete(id);
      }
    }
    setDownloads((prev) => prev.filter((d) => !badSet.has(d.movieId)));
    void (async () => {
      for (const id of badIds) {
        await deleteOfflineVideoBlob(id);
      }
      await refreshDeviceStorage();
    })();
    showToast(`Deleted ${badIds.length} bad download${badIds.length === 1 ? '' : 's'} (< 10 MB / corrupt)`);
  };

  const clearAllDownloads = () => {
    activeDownloadControllersRef.current.forEach((ctrl) => ctrl.abort());
    activeDownloadControllersRef.current.clear();
    setDownloads([]);
    void (async () => {
      await clearAllOfflineVideoBlobs();
      await refreshDeviceStorage();
    })();
    showToast('All offline downloads cleared from phone storage');
  };

  const requestCinemaFullscreenLandscape = () => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    const isMobileLike =
      window.innerWidth <= 920 ||
      window.matchMedia?.('(pointer: coarse)').matches ||
      /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
    if (!isMobileLike) return;

    const rootEl = document.documentElement as HTMLElement & {
      webkitRequestFullscreen?: () => Promise<void> | void;
    };
    const orientationApi = window.screen?.orientation as
      | (ScreenOrientation & { lock?: (orientation: string) => Promise<void> })
      | undefined;

    const lockLandscape = () => {
      try {
        if (orientationApi && typeof orientationApi.lock === 'function') {
          orientationApi.lock('landscape').catch(() => {});
        }
      } catch {
        // Ignore on browsers that disallow orientation lock
      }
    };

    try {
      if (!document.fullscreenElement) {
        if (typeof rootEl.requestFullscreen === 'function') {
          Promise.resolve(rootEl.requestFullscreen())
            .then(lockLandscape)
            .catch(lockLandscape);
        } else if (typeof rootEl.webkitRequestFullscreen === 'function') {
          Promise.resolve(rootEl.webkitRequestFullscreen())
            .then(lockLandscape)
            .catch(lockLandscape);
        } else {
          lockLandscape();
        }
      } else {
        lockLandscape();
      }
    } catch {
      lockLandscape();
    }
  };

  const exitCinemaFullscreenLandscape = () => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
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
        document.exitFullscreen().catch(() => {});
      } else if (typeof doc.webkitExitFullscreen === 'function') {
        Promise.resolve(doc.webkitExitFullscreen()).catch(() => {});
      }
    } catch {
      // Ignore
    }
  };

  const playOfflineDownload = (item: DownloadItem) => {
    const matchedMovie = movies.find((m) => m.id === item.movieId);
    const defaultTrack =
      matchedMovie?.vjTracks?.find((t) => t.isDefault) || matchedMovie?.vjTracks?.[0] || null;

    requestCinemaFullscreenLandscape();
    // Always play strictly from IndexedDB inside the website <video> player (never Drive iframe or external app)
    setSelectedVJTrack(defaultTrack);
    setCurrentlyPlayingItem({
      id: item.movieId,
      movieId: item.isEpisode ? undefined : item.movieId,
      title: item.movieTitle,
      subTitle: item.episodeTitle,
      videoUrl: item.videoUrl,
      posterUrl: item.posterUrl,
      backdropUrl: matchedMovie?.backdropUrl,
      year: matchedMovie?.year,
      quality: item.quality,
      vjTracks: matchedMovie?.vjTracks,
      fileSizeMb: item.fileSizeMb,
      durationSeconds: item.durationSeconds,
      offlineOnly: true
    });
  };

  const getDownloadStatus = (id: string) => {
    return downloads.find((d) => d.movieId === id);
  };

  const recordWatchHistory = (entry: Omit<WatchHistoryItem, 'watchedAt'>) => {
    const newEntry: WatchHistoryItem = {
      ...entry,
      watchedAt: Date.now(),
    };
    setWatchHistory((prev) => {
      const filtered = prev.filter((h) => h.itemId !== entry.itemId);
      const next = [newEntry, ...filtered].slice(0, 50);
      if (currentUser) {
        setCurrentUser((u) =>
          u ? { ...u, moviesWatchedCount: next.length } : u
        );
      }
      return next;
    });
  };

  const removeFromWatchHistory = (itemId: string) => {
    setWatchHistory((prev) => {
      const next = prev.filter((h) => h.itemId !== itemId);
      if (currentUser) {
        setCurrentUser((u) =>
          u ? { ...u, moviesWatchedCount: next.length } : u
        );
      }
      return next;
    });
    showToast('Removed from Watch History');
  };

  const clearWatchHistory = () => {
    setWatchHistory([]);
    if (currentUser) {
      setCurrentUser((u) => (u ? { ...u, moviesWatchedCount: 0 } : u));
    }
    showToast('Watch History cleared');
  };

  const ensureTrialAllowsPlayback = (): boolean => {
    if ((activeTab === 'admin' || activeTab === 'poster') && isAdminAuthenticated) return true;
    if (isAdminDeviceUnlocked) return true;
    if (!currentUser) {
      showToast('Please sign up or log in to watch.');
      return false;
    }
    if (currentUser.status === 'suspended') {
      showToast('Your account is currently suspended. Contact support.');
      return false;
    }
    return true;
  };

  const incrementMediaViews = async (
    collectionName: 'movies' | 'tvshows' | 'musicVideos' | 'premieres',
    docId: string
  ) => {
    if (!docId) return;

    if (collectionName === 'movies') {
      setMovies((prev) =>
        prev.map((m) => (m.id === docId ? { ...m, viewsCount: (m.viewsCount || 0) + 1 } : m))
      );
      setSelectedMovieForDetails((prev) =>
        prev && prev.id === docId ? { ...prev, viewsCount: (prev.viewsCount || 0) + 1 } : prev
      );
    } else if (collectionName === 'tvshows') {
      setTvShows((prev) =>
        prev.map((s) => (s.id === docId ? { ...s, viewsCount: (s.viewsCount || 0) + 1 } : s))
      );
      setSelectedShowForDetails((prev) =>
        prev && prev.id === docId ? { ...prev, viewsCount: (prev.viewsCount || 0) + 1 } : prev
      );
    } else if (collectionName === 'premieres') {
      setPremieres((prev) =>
        prev.map((p) => (p.id === docId ? { ...p, viewsCount: (p.viewsCount || 0) + 1 } : p))
      );
    } else {
      setMusicVideos((prev) =>
        prev.map((mv) => (mv.id === docId ? { ...mv, viewsCount: (mv.viewsCount || 0) + 1 } : mv))
      );
    }

    try {
      await updateDoc(doc(db, collectionName, docId), {
        viewsCount: increment(1),
      });
    } catch {
      if (adminAuth.currentUser) {
        try {
          await updateDoc(doc(adminDb, collectionName, docId), {
            viewsCount: increment(1),
          });
        } catch (err) {
          console.warn('View count Firestore update skipped:', err);
        }
      }
    }
  };

  const playMovie = (movie: Movie, vjTrackId?: string) => {
    if (!ensureTrialAllowsPlayback()) return;
    if (offlineMode) {
      const isDownloaded = downloads.some(
        (d) => d.movieId === movie.id && d.status === 'completed' && d.hasLocalBlob
      );
      if (!isDownloaded) {
        showToast(`Offline Mode active: "${movie.title}" is not downloaded to your phone yet!`);
        return;
      }
    }

    // Increment real view count in Firebase (+1 on every Play / Watch Now)
    void incrementMediaViews('movies', movie.id);

    recordWatchHistory({
      id: movie.id,
      itemId: movie.id,
      type: 'movie',
      title: movie.title,
      posterUrl: movie.posterUrl,
      videoUrl: movie.videoUrl,
      genre: movie.genre,
      duration: movie.duration,
      year: movie.year,
    });

    const track = vjTrackId
      ? movie.vjTracks?.find((t) => t.id === vjTrackId) || movie.vjTracks?.[0]
      : movie.vjTracks?.find((t) => t.isDefault) || movie.vjTracks?.[0] || null;

    requestCinemaFullscreenLandscape();
    setSelectedVJTrack(track || null);
    setCurrentlyPlayingItem({
      id: movie.id,
      movieId: movie.id,
      title: movie.title,
      videoUrl: movie.videoUrl,
      link480p: movie.link480p || movie.qualities?.['480p'],
      link720p: movie.link720p || movie.qualities?.['720p'],
      link1080p: movie.link1080p || movie.qualities?.['1080p'],
      downloadMkvUrl: movie.downloadMkvUrl,
      downloadLink480p: movie.downloadLink480p,
      downloadLink720p: movie.downloadLink720p,
      downloadLink1080p: movie.downloadLink1080p,
      backupVideoUrl: movie.backupVideoUrl,
      posterUrl: movie.posterUrl || movie.poster || '',
      backdropUrl: movie.backdropUrl,
      description: movie.description || movie.synopsis,
      year: movie.year,
      quality: movie.quality,
      vjTracks: movie.vjTracks,
      fileSizeMb: movie.fileSizeMb
    });
  };

  const playTrailer = (item: Movie | TVShow) => {
    const trailerUrl = (item.trailerUrl || '').trim();
    if (!trailerUrl) {
      showToast('No trailer available for this title.');
      return;
    }
    const isShow = 'seasons' in item;
    const defaultTrack = item.vjTracks?.find((t) => t.isDefault) || item.vjTracks?.[0] || null;
    setSelectedVJTrack(defaultTrack);
    setCurrentlyPlayingItem({
      id: `${item.id}_trailer`,
      movieId: isShow ? undefined : item.id,
      showId: isShow ? item.id : undefined,
      title: `${item.title} (Official Trailer)`,
      subTitle: 'Official Trailer',
      videoUrl: trailerUrl,
      posterUrl: item.posterUrl,
      backdropUrl: item.backdropUrl,
      year: item.year,
      quality: item.quality || 'HD Trailer',
      isTrailer: true,
      vjTracks: item.vjTracks,
      fileSizeMb: 45
    });
    showToast(`Playing "${item.title}" Trailer`);
  };

  const playEpisode = (show: TVShow, seasonNumber: number, episode: Episode, vjTrackId?: string) => {
    if (!ensureTrialAllowsPlayback()) return;
    if (offlineMode) {
      const isDownloaded = downloads.some(
        (d) => d.movieId === episode.id && d.status === 'completed' && d.hasLocalBlob
      );
      if (!isDownloaded) {
        showToast(`Offline Mode active: "${episode.title}" is not downloaded to your phone yet!`);
        return;
      }
    }

    // Increment real view count in Firebase (+1 on every Play / Watch Now)
    void incrementMediaViews('tvshows', show.id);

    recordWatchHistory({
      id: episode.id,
      itemId: episode.id,
      type: 'episode',
      title: episode.title,
      showTitle: show.title,
      seasonNumber,
      episodeNumber: episode.episodeNumber,
      posterUrl: episode.thumbnailUrl || show.posterUrl,
      videoUrl: episode.videoUrl,
      genre: show.genre,
      duration: episode.duration,
      year: show.year,
    });

    const track = vjTrackId
      ? show.vjTracks?.find((t) => t.id === vjTrackId) || show.vjTracks?.[0]
      : show.vjTracks?.find((t) => t.isDefault) || show.vjTracks?.[0] || null;

    requestCinemaFullscreenLandscape();
    setSelectedVJTrack(track || null);
    setCurrentlyPlayingItem({
      id: episode.id,
      showId: show.id,
      title: show.title,
      subTitle: `Season ${seasonNumber}, Ep ${episode.episodeNumber}: ${episode.title}`,
      showTitle: show.title,
      seasonNumber,
      episodeNumber: episode.episodeNumber,
      videoUrl: episode.videoUrl,
      link480p: episode.link480p || episode.qualities?.['480p'],
      link720p: episode.link720p || episode.qualities?.['720p'],
      link1080p: episode.link1080p || episode.qualities?.['1080p'],
      downloadMkvUrl: episode.downloadMkvUrl,
      downloadLink480p: episode.downloadLink480p,
      downloadLink720p: episode.downloadLink720p,
      downloadLink1080p: episode.downloadLink1080p,
      backupVideoUrl: episode.backupVideoUrl,
      posterUrl: episode.thumbnailUrl || show.posterUrl || show.poster || '',
      backdropUrl: show.backdropUrl,
      description: episode.synopsis || show.description || show.synopsis,
      year: show.year,
      quality: show.quality,
      vjTracks: show.vjTracks,
      fileSizeMb: episode.fileSizeMb
    });
  };

  const playMusicVideo = (video: MusicVideo) => {
    if (!ensureTrialAllowsPlayback()) return;
    if (offlineMode) {
      const isDownloaded = downloads.some(
        (d) => d.movieId === video.id && d.status === 'completed' && d.hasLocalBlob
      );
      if (!isDownloaded) {
        showToast(`Offline Mode active: "${video.title}" is not downloaded yet!`);
        return;
      }
    }

    void incrementMediaViews('musicVideos', video.id);

    requestCinemaFullscreenLandscape();
    setSelectedVJTrack(null);
    setCurrentlyPlayingItem({
      id: video.id,
      musicVideoId: video.id,
      isMusicVideo: true,
      title: video.title,
      subTitle: video.artist,
      artist: video.artist,
      musicCategory: video.category,
      duration: video.duration,
      videoUrl: video.videoUrl,
      link480p: video.link480p,
      link720p: video.link720p,
      link1080p: video.link1080p,
      downloadLink480p: video.downloadLink480p,
      downloadLink720p: video.downloadLink720p,
      downloadLink1080p: video.downloadLink1080p,
      backupVideoUrl: video.backupVideoUrl,
      posterUrl: video.thumbnailUrl,
      backdropUrl: video.thumbnailUrl,
      quality: 'HD Music',
    });
  };

  const isMusicVideoLiked = (musicVideoId: string) => {
    const rawKey = currentUser?.id || currentUser?.email?.toLowerCase() || '';
    const safeKey = rawKey.replace(/[.#$/[\]]/g, '_');
    const found = musicVideos.find((mv) => mv.id === musicVideoId);
    if (safeKey && found?.likedByUsers && typeof found.likedByUsers[safeKey] === 'boolean') {
      return Boolean(found.likedByUsers[safeKey]);
    }
    return likedMusicVideoIds.includes(musicVideoId);
  };

  const toggleLikeMusicVideo = async (musicVideoId: string) => {
    const target = musicVideos.find((mv) => mv.id === musicVideoId);
    if (!target) return;

    const alreadyLiked = isMusicVideoLiked(musicVideoId);
    const delta = alreadyLiked ? -1 : 1;
    const nextLikedIds = alreadyLiked
      ? likedMusicVideoIds.filter((id) => id !== musicVideoId)
      : Array.from(new Set([...likedMusicVideoIds, musicVideoId]));

    setLikedMusicVideoIds(nextLikedIds);
    try {
      localStorage.setItem(STORAGE_KEYS.LIKED_MUSIC_VIDEOS, JSON.stringify(nextLikedIds));
    } catch {}

    const rawKey = currentUser?.id || currentUser?.email?.toLowerCase() || '';
    const safeKey = rawKey.replace(/[.#$/[\]]/g, '_');
    const nextLikesCount = Math.max(0, (target.likesCount || 0) + delta);

    setMusicVideos((prev) =>
      prev.map((mv) => {
        if (mv.id !== musicVideoId) return mv;
        const nextMap = { ...(mv.likedByUsers || {}) };
        if (safeKey) {
          nextMap[safeKey] = !alreadyLiked;
        }
        return {
          ...mv,
          likesCount: nextLikesCount,
          likedByUsers: nextMap,
        };
      })
    );

    const updatePayload: Record<string, unknown> = {
      likesCount: nextLikesCount,
    };
    if (safeKey) {
      updatePayload[`likedByUsers.${safeKey}`] = !alreadyLiked;
    }

    try {
      await updateDoc(doc(db, 'musicVideos', musicVideoId), updatePayload);
    } catch {
      if (adminAuth.currentUser) {
        try {
          await updateDoc(doc(adminDb, 'musicVideos', musicVideoId), updatePayload);
        } catch (err) {
          console.warn('Music video like Firestore update skipped:', err);
        }
      }
    }
  };

  // ALL Premieres are 100% FREE — NO payment, NO subscription, NO coins, NO login required!
  const playPremiere = (premiere: Premiere) => {
    const cleanUrl = (premiere.videoUrl || '').trim();
    if (!cleanUrl) {
      showToast('Video link for this premiere will be available shortly.');
      return;
    }

    const liveStatus = resolvePremiereStatus(premiere, Date.now());
    void incrementMediaViews('premieres', premiere.id);
    requestCinemaFullscreenLandscape();
    setSelectedVJTrack(null);
    setCurrentlyPlayingItem({
      id: `premiere_${premiere.id}`,
      premiereId: premiere.id,
      isPremiere: true,
      premiereStatus: liveStatus,
      title: premiere.title,
      subTitle:
        liveStatus === 'live'
          ? `LIVE Premiere · FREE${premiere.vjName ? ` · ${premiere.vjName}` : ''}`
          : `Premiere Movie · FREE${premiere.vjName ? ` · ${premiere.vjName}` : ''}`,
      description: premiere.description,
      duration: premiere.duration,
      videoUrl: cleanUrl,
      link480p: premiere.link480p,
      link720p: premiere.link720p,
      link1080p: premiere.link1080p,
      downloadLink480p: premiere.downloadLink480p,
      downloadLink720p: premiere.downloadLink720p,
      downloadLink1080p: premiere.downloadLink1080p,
      backupVideoUrl: premiere.backupVideoUrl,
      posterUrl: premiere.posterUrl,
      backdropUrl: premiere.backdropUrl || premiere.posterUrl,
      quality: 'HD FREE',
    });
  };

  const isPremiereReminded = (premiereId: string) => remindedPremiereIds.includes(premiereId);

  const togglePremiereReminder = async (premiereId: string) => {
    const alreadyReminded = remindedPremiereIds.includes(premiereId);
    const nextIds = alreadyReminded
      ? remindedPremiereIds.filter((id) => id !== premiereId)
      : Array.from(new Set([...remindedPremiereIds, premiereId]));

    setRemindedPremiereIds(nextIds);
    try {
      localStorage.setItem(STORAGE_KEYS.PREMIERE_REMINDERS, JSON.stringify(nextIds));
    } catch {}

    if (!alreadyReminded && typeof window !== 'undefined' && 'Notification' in window) {
      try {
        if (Notification.permission === 'default') {
          void Notification.requestPermission();
        }
      } catch {}
    }

    const delta = alreadyReminded ? -1 : 1;
    setPremieres((prev) =>
      prev.map((p) =>
        p.id === premiereId
          ? { ...p, reminderCount: Math.max(0, (p.reminderCount || 0) + delta) }
          : p
      )
    );

    showToast(
      alreadyReminded
        ? 'Premiere reminder removed.'
        : 'Reminder set — FREE! We will alert you when the premiere starts.'
    );

    try {
      await updateDoc(doc(db, 'premieres', premiereId), {
        reminderCount: increment(delta),
      });
    } catch {
      // Guest reminder still works cleanly via localStorage without requiring login
    }
  };

  const resumeContinueWatching = (item: ContinueWatchingItem) => {
    if (!ensureTrialAllowsPlayback()) return;
    if (offlineMode) {
      const isDownloaded = downloads.some(
        (d) => d.movieId === item.itemId && d.status === 'completed' && d.hasLocalBlob
      );
      if (!isDownloaded) {
        showToast(`Offline Mode active: "${item.title}" is not downloaded to your phone yet!`);
        return;
      }
    }

    recordWatchHistory({
      id: item.itemId,
      itemId: item.itemId,
      type: item.type,
      title: item.title,
      showTitle: item.showTitle,
      seasonNumber: item.seasonNumber,
      episodeNumber: item.episodeNumber,
      posterUrl: item.thumbnailUrl,
      videoUrl: item.videoUrl,
      genre: item.genre,
      duration: item.durationString,
    });

    requestCinemaFullscreenLandscape();

    if (item.type === 'movie') {
      const targetMovie = movies.find((m) => m.id === item.itemId);
      const track = item.vjTrackId
        ? targetMovie?.vjTracks?.find((t) => t.id === item.vjTrackId)
        : targetMovie?.vjTracks?.find((t) => t.isDefault) || targetMovie?.vjTracks?.[0];

      setSelectedVJTrack(track || null);
      setCurrentlyPlayingItem({
        id: item.itemId,
        movieId: item.itemId,
        title: item.title,
        videoUrl: targetMovie?.videoUrl || item.videoUrl,
        link480p: targetMovie?.link480p || targetMovie?.qualities?.['480p'],
        link720p: targetMovie?.link720p || targetMovie?.qualities?.['720p'],
        link1080p: targetMovie?.link1080p || targetMovie?.qualities?.['1080p'],
        downloadMkvUrl: targetMovie?.downloadMkvUrl,
        downloadLink480p: targetMovie?.downloadLink480p,
        downloadLink720p: targetMovie?.downloadLink720p,
        downloadLink1080p: targetMovie?.downloadLink1080p,
        backupVideoUrl: targetMovie?.backupVideoUrl,
        posterUrl: targetMovie?.posterUrl || item.thumbnailUrl,
        backdropUrl: targetMovie?.backdropUrl || item.backdropUrl,
        year: targetMovie?.year,
        quality: targetMovie?.quality || '1080p FHD',
        startTime: item.currentTime,
        vjTracks: targetMovie?.vjTracks
      });
    } else {
      const targetShow = tvShows.find(
        (s) =>
          s.title === item.showTitle ||
          s.id === item.itemId ||
          s.seasons?.some((sn) => sn.episodes?.some((ep) => ep.id === item.itemId))
      );
      const matchedEp = targetShow?.seasons
        ?.flatMap((sn) => sn.episodes || [])
        .find((ep) => ep.id === item.itemId);
      const track = item.vjTrackId
        ? targetShow?.vjTracks?.find((t) => t.id === item.vjTrackId)
        : targetShow?.vjTracks?.find((t) => t.isDefault) || targetShow?.vjTracks?.[0];

      setSelectedVJTrack(track || null);
      setCurrentlyPlayingItem({
        id: item.itemId,
        showId: targetShow?.id,
        title: item.showTitle || item.title,
        subTitle: item.seasonNumber
          ? `Season ${item.seasonNumber}, Ep ${item.episodeNumber}: ${item.title}`
          : item.title,
        showTitle: item.showTitle,
        seasonNumber: item.seasonNumber,
        episodeNumber: item.episodeNumber,
        videoUrl: matchedEp?.videoUrl || item.videoUrl,
        link480p: matchedEp?.link480p || matchedEp?.qualities?.['480p'],
        link720p: matchedEp?.link720p || matchedEp?.qualities?.['720p'],
        link1080p: matchedEp?.link1080p || matchedEp?.qualities?.['1080p'],
        downloadMkvUrl: matchedEp?.downloadMkvUrl,
        downloadLink480p: matchedEp?.downloadLink480p,
        downloadLink720p: matchedEp?.downloadLink720p,
        downloadLink1080p: matchedEp?.downloadLink1080p,
        backupVideoUrl: matchedEp?.backupVideoUrl,
        posterUrl: item.thumbnailUrl,
        backdropUrl: item.backdropUrl,
        year: targetShow?.year,
        quality: targetShow?.quality || '1080p FHD',
        startTime: item.currentTime,
        vjTracks: targetShow?.vjTracks
      });
    }

    const mins = Math.floor(item.currentTime / 60);
    const secs = Math.floor(item.currentTime % 60);
    showToast(`Resuming "${item.title}" at ${mins}:${secs < 10 ? '0' : ''}${secs}`);
  };

  const updateWatchProgress = (params: {
    id: string;
    itemId: string;
    type: 'movie' | 'episode';
    title: string;
    showTitle?: string;
    seasonNumber?: number;
    episodeNumber?: number;
    thumbnailUrl: string;
    backdropUrl?: string;
    videoUrl: string;
    genre?: string;
    durationString?: string;
    currentTime: number;
    duration: number;
    vjTrackName?: string;
    vjTrackId?: string;
  }) => {
    if (params.currentTime < 5) return;

    const duration = params.duration > 0 ? params.duration : 1;
    const progressPercentage = Math.min(100, Math.round((params.currentTime / duration) * 100));

    if (progressPercentage >= 95) {
      setContinueWatchingList((prev) => prev.filter((item) => item.id !== params.id));
      return;
    }

    setContinueWatchingList((prev) => {
      const existing = prev.find((item) => item.id === params.id);
      const newItem: ContinueWatchingItem = {
        id: params.id,
        itemId: params.itemId,
        type: params.type,
        title: params.title,
        showTitle: params.showTitle || existing?.showTitle,
        seasonNumber: params.seasonNumber ?? existing?.seasonNumber,
        episodeNumber: params.episodeNumber ?? existing?.episodeNumber,
        thumbnailUrl: params.thumbnailUrl || existing?.thumbnailUrl || '',
        backdropUrl: params.backdropUrl || existing?.backdropUrl,
        videoUrl: params.videoUrl || existing?.videoUrl || '',
        genre: params.genre || existing?.genre || 'Action',
        durationString: params.durationString || existing?.durationString || '45m',
        currentTime: Math.floor(params.currentTime),
        duration: Math.floor(duration),
        progressPercentage,
        lastWatchedAt: Date.now(),
        vjTrackName: params.vjTrackName || existing?.vjTrackName,
        vjTrackId: params.vjTrackId || existing?.vjTrackId
      };

      const remaining = prev.filter((item) => item.id !== params.id);
      return [newItem, ...remaining].slice(0, 15);
    });
  };

  const removeFromContinueWatching = (id: string) => {
    setContinueWatchingList((prev) => prev.filter((item) => item.id !== id));
    showToast('Removed from Continue Watching');
  };

  const clearContinueWatching = () => {
    setContinueWatchingList([]);
    showToast('Continue Watching list cleared');
  };

  const closePlayer = () => {
    exitCinemaFullscreenLandscape();
    setCurrentlyPlayingItem(null);
    setSelectedVJTrack(null);
  };

  const openMovieDetails = (movie: Movie) => {
    setSelectedMovieForDetails(movie);
    if (typeof window !== 'undefined') {
      const sharePath = getMovieSharePath(movie);
      if (window.location.pathname !== sharePath) {
        window.history.pushState({}, '', sharePath);
      }
      handledDeepLinkRef.current = extractMovieSlugOrIdFromPath(sharePath);
    }
  };

  const closeMovieDetails = () => {
    setSelectedMovieForDetails(null);
    if (typeof window !== 'undefined' && extractMovieSlugOrIdFromPath(window.location.pathname)) {
      handledDeepLinkRef.current = null;
      window.history.pushState({}, '', '/');
    }
  };

  const openShowDetails = (show: TVShow) => {
    setSelectedShowForDetails(show);
  };

  const closeShowDetails = () => {
    setSelectedShowForDetails(null);
  };

  // Real 5-Star Rating System (1 rating per logged-in user per movie/show, saved to Firebase)
  const rateMovie = async (movieId: string, rating: number) => {
    const raterKey = getActiveRaterKey();
    if (!currentUser || !raterKey) {
      showToast('Please log in to rate this movie.');
      return;
    }

    const clampedRating = Math.max(1, Math.min(5, Math.round(rating)));
    const targetMovie = movies.find((m) => m.id === movieId);
    if (!targetMovie) return;

    const hadPrevious = targetMovie.ratingsByUser?.[raterKey] !== undefined;
    const nextRatingsByUser: Record<string, number> = {
      ...(targetMovie.ratingsByUser || {}),
      [raterKey]: clampedRating,
    };
    const { rating5: newAvg, ratingsCount: newCount, rating10: newRating10 } =
      computeRealRatingStats(nextRatingsByUser);

    setUserRatings((prev) => {
      const updated = { ...prev, [movieId]: clampedRating };
      try {
        localStorage.setItem(STORAGE_KEYS.USER_RATINGS, JSON.stringify(updated));
      } catch {}
      return updated;
    });

    const updatedMovie: Movie = {
      ...targetMovie,
      rating5: newAvg,
      rating: newRating10,
      ratingsCount: newCount,
      ratingsByUser: nextRatingsByUser,
      userRating: clampedRating,
    };

    setMovies((prev) => prev.map((m) => (m.id === movieId ? updatedMovie : m)));
    if (selectedMovieForDetails?.id === movieId) {
      setSelectedMovieForDetails(updatedMovie);
    }

    showToast(
      hadPrevious
        ? `Updated your rating to ${clampedRating}★ (Average: ${newAvg.toFixed(1)}/5)`
        : `You rated "${targetMovie.title}" ${clampedRating}★ (Average: ${newAvg.toFixed(1)}/5)`
    );

    try {
      await updateDoc(doc(db, 'movies', movieId), {
        [`ratingsByUser.${raterKey}`]: clampedRating,
        rating: newRating10,
        rating5: newAvg,
        ratingsCount: newCount,
      });
    } catch (error) {
      const info = buildFirestoreErrorInfo(error, OperationType.UPDATE, `movies/${movieId}`);
      console.warn('Rating Firestore sync skipped or denied:', JSON.stringify(info));
    }
  };

  const rateTVShow = async (showId: string, rating: number) => {
    const raterKey = getActiveRaterKey();
    if (!currentUser || !raterKey) {
      showToast('Please log in to rate this TV show.');
      return;
    }

    const clampedRating = Math.max(1, Math.min(5, Math.round(rating)));
    const targetShow = tvShows.find((s) => s.id === showId);
    if (!targetShow) return;

    const hadPrevious = targetShow.ratingsByUser?.[raterKey] !== undefined;
    const nextRatingsByUser: Record<string, number> = {
      ...(targetShow.ratingsByUser || {}),
      [raterKey]: clampedRating,
    };
    const { rating5: newAvg, ratingsCount: newCount, rating10: newRating10 } =
      computeRealRatingStats(nextRatingsByUser);

    const updatedShow: TVShow = {
      ...targetShow,
      rating5: newAvg,
      rating: newRating10,
      ratingsCount: newCount,
      ratingsByUser: nextRatingsByUser,
      userRating: clampedRating,
    };

    setTvShows((prev) => prev.map((s) => (s.id === showId ? updatedShow : s)));
    if (selectedShowForDetails?.id === showId) {
      setSelectedShowForDetails(updatedShow);
    }

    showToast(
      hadPrevious
        ? `Updated your rating to ${clampedRating}★ (Average: ${newAvg.toFixed(1)}/5)`
        : `You rated "${targetShow.title}" ${clampedRating}★ (Average: ${newAvg.toFixed(1)}/5)`
    );

    try {
      await updateDoc(doc(db, 'tvshows', showId), {
        [`ratingsByUser.${raterKey}`]: clampedRating,
        rating: newRating10,
        rating5: newAvg,
        ratingsCount: newCount,
      });
    } catch (error) {
      const info = buildFirestoreErrorInfo(error, OperationType.UPDATE, `tvshows/${showId}`);
      console.warn('TV Show rating Firestore sync skipped or denied:', JSON.stringify(info));
    }
  };

  const getUserRating = (mediaId: string) => {
    const raterKey = getActiveRaterKey();
    if (!raterKey) return undefined;
    const movieMatch = movies.find((m) => m.id === mediaId);
    if (movieMatch) return movieMatch.ratingsByUser?.[raterKey];
    const showMatch = tvShows.find((s) => s.id === mediaId);
    if (showMatch) return showMatch.ratingsByUser?.[raterKey];
    return undefined;
  };

  // Firebase Admin & Poster Authentication (Isolated adminAuth instance + invited Poster fallback)
  const loginAdminWithEmail = async (
    email: string,
    password: string
  ): Promise<{ success: boolean; error?: string }> => {
    const cleanEmail = email.trim().toLowerCase();
    const invitedPoster = teamMembers.find(
      (m) => m.status !== 'removed' && m.email.trim().toLowerCase() === cleanEmail && m.role === 'Poster'
    );

    try {
      await signInWithEmailAndPassword(adminAuth, cleanEmail, password);
      setPosterSessionEmail(null);
      try {
        localStorage.removeItem(STORAGE_KEYS.POSTER_SESSION);
        if (!invitedPoster) {
          localStorage.setItem(STORAGE_KEYS.ADMIN_EMAIL, cleanEmail);
          localStorage.setItem(STORAGE_KEYS.ADMIN_DEVICE, 'true');
          setAdminDeviceFlag(true);
        }
      } catch {}
      showToast(invitedPoster ? `Signed in as Poster (${cleanEmail})` : 'Admin signed in with Firebase Auth');
      return { success: true };
    } catch (error: unknown) {
      // Fallback for invited Poster accounts when Firebase Auth creation wasn't enabled or was created locally
      if (invitedPoster && invitedPoster.password && invitedPoster.password === password) {
        setPosterSessionEmail(cleanEmail);
        try {
          localStorage.setItem(STORAGE_KEYS.POSTER_SESSION, cleanEmail);
        } catch {}
        showToast(`Signed in as Poster (${cleanEmail})`);
        return { success: true };
      }

      const code = (error as { code?: string })?.code || '';
      let message = 'Failed to sign in. Check your email and password.';
      if (
        code === 'auth/invalid-credential' ||
        code === 'auth/wrong-password' ||
        code === 'auth/user-not-found'
      ) {
        message = 'Invalid email or password.';
      } else if (code === 'auth/too-many-requests') {
        message = 'Too many failed attempts. Please wait a moment and try again.';
      } else if (code === 'auth/invalid-email') {
        message = 'Please enter a valid email address.';
      } else if (error instanceof Error && error.message) {
        message = error.message;
      }
      return { success: false, error: message };
    }
  };

  // Dedicated /poster Login: ONLY invited emails in Team Members with role === 'Poster'
  const loginPosterWithEmail = async (
    email: string,
    password: string
  ): Promise<{ success: boolean; error?: string }> => {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      return { success: false, error: 'Please enter a valid email address.' };
    }
    if (!password) {
      return { success: false, error: 'Please enter your password.' };
    }

    // 1. Gather latest team members from local state + Firestore team_members collection
    let matchedMember: TeamMember | undefined = teamMembers.find(
      (m) => m.status !== 'removed' && m.email.trim().toLowerCase() === cleanEmail
    );
    const knownAdminEmails = new Set<string>();
    try {
      const savedAdminEmail = localStorage.getItem(STORAGE_KEYS.ADMIN_EMAIL);
      if (savedAdminEmail) knownAdminEmails.add(savedAdminEmail.trim().toLowerCase());
    } catch {}
    if (adminUser?.email && adminRole === 'Admin') {
      knownAdminEmails.add(adminUser.email.trim().toLowerCase());
    }
    teamMembers.forEach((m) => {
      if (m.invitedBy && m.invitedBy.includes('@')) {
        knownAdminEmails.add(m.invitedBy.trim().toLowerCase());
      }
      if (m.role === 'Admin' && m.status !== 'removed') {
        knownAdminEmails.add(m.email.trim().toLowerCase());
      }
    });

    if (!matchedMember) {
      const memberId = `tm_${cleanEmail.replace(/[^a-z0-9]/g, '_')}`;
      try {
        const directSnap = await getDoc(doc(db, 'team_members', memberId));
        if (directSnap.exists()) {
          const data = directSnap.data() as Record<string, unknown>;
          if (data.status !== 'removed') {
            matchedMember = {
              id: directSnap.id,
              email: typeof data.email === 'string' ? data.email.trim().toLowerCase() : cleanEmail,
              role: (data.role === 'Admin' ? 'Admin' : 'Poster') as TeamRole,
              password: typeof data.password === 'string' ? data.password : undefined,
              invitedBy: typeof data.invitedBy === 'string' ? data.invitedBy : undefined,
              createdAt: parseTimestampMs(data.createdAt),
              status: 'active',
            };
          }
        }
      } catch {
        // Ignore if Firestore rules restrict single-doc read
      }
    }

    if (!matchedMember) {
      try {
        const snap = await getDocs(collection(db, 'team_members'));
        snap.docs.forEach((docSnap) => {
          const data = docSnap.data() as Record<string, unknown>;
          const docEmail = typeof data.email === 'string' ? data.email.trim().toLowerCase() : '';
          if (typeof data.invitedBy === 'string' && data.invitedBy.includes('@')) {
            knownAdminEmails.add(data.invitedBy.trim().toLowerCase());
          }
          if (data.status !== 'removed' && docEmail === cleanEmail) {
            matchedMember = {
              id: docSnap.id,
              email: docEmail,
              role: (data.role === 'Admin' ? 'Admin' : 'Poster') as TeamRole,
              password: typeof data.password === 'string' ? data.password : undefined,
              invitedBy: typeof data.invitedBy === 'string' ? data.invitedBy : undefined,
              createdAt: parseTimestampMs(data.createdAt),
              status: 'active',
            };
          }
        });
      } catch {
        // Ignore if Firestore rules restrict collection read
      }
    }

    // 2. Enforce strict Poster-only invitation & role checks
    if (!matchedMember) {
      if (knownAdminEmails.has(cleanEmail)) {
        return { success: false, error: 'This login is for Posters only.' };
      }
      return { success: false, error: 'You are not invited as a Poster. Contact Admin.' };
    }

    if (matchedMember.role !== 'Poster') {
      return { success: false, error: 'This login is for Posters only.' };
    }

    // Keep matched Poster synced in local teamMembers state so adminRole resolves immediately to 'Poster'
    const verifiedPoster = matchedMember;
    setTeamMembers((prev) => {
      const exists = prev.some((m) => m.id === verifiedPoster.id);
      if (exists) return prev;
      const next = [verifiedPoster, ...prev];
      try {
        localStorage.setItem(STORAGE_KEYS.TEAM_MEMBERS, JSON.stringify(next));
      } catch {}
      return next;
    });

    // 3. Authenticate Poster via Firebase Auth (with fallback to invited password)
    try {
      await signInWithEmailAndPassword(adminAuth, cleanEmail, password);
      setPosterSessionEmail(cleanEmail);
      try {
        localStorage.setItem(STORAGE_KEYS.POSTER_SESSION, cleanEmail);
      } catch {}
      showToast(`Signed in as Poster (${cleanEmail})`);
      return { success: true };
    } catch {
      if (verifiedPoster.password && verifiedPoster.password === password) {
        if (adminAuth.currentUser) {
          await signOut(adminAuth).catch(() => {});
        }
        setPosterSessionEmail(cleanEmail);
        try {
          localStorage.setItem(STORAGE_KEYS.POSTER_SESSION, cleanEmail);
        } catch {}
        showToast(`Signed in as Poster (${cleanEmail})`);
        return { success: true };
      }
      return { success: false, error: 'Invalid email or password.' };
    }
  };

  const logoutAdmin = async () => {
    try {
      if (adminAuth.currentUser) {
        await signOut(adminAuth);
      }
    } catch (error) {
      console.error('Admin sign out error:', error);
    }
    setPosterSessionEmail(null);
    setAdminDeviceFlag(false);
    try {
      localStorage.removeItem(STORAGE_KEYS.POSTER_SESSION);
      localStorage.removeItem(STORAGE_KEYS.ADMIN_DEVICE);
    } catch {}
    showToast('Signed out of Admin Portal');
  };

  const logoutPoster = async () => {
    try {
      if (adminAuth.currentUser) {
        await signOut(adminAuth);
      }
    } catch (error) {
      console.error('Poster sign out error:', error);
    }
    setPosterSessionEmail(null);
    try {
      localStorage.removeItem(STORAGE_KEYS.POSTER_SESSION);
    } catch {}
    setActiveTab('poster');
    showToast('Logged out of Poster Portal');
  };

  // Team Members Management (Admin only)
  const inviteTeamMember = async (
    email: string,
    password: string,
    role: TeamRole = 'Poster'
  ): Promise<{ success: boolean; error?: string }> => {
    if (adminRole !== 'Admin') {
      showToast('Only Admin can invite team members.');
      return { success: false, error: 'Only Admin can invite team members.' };
    }

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      return { success: false, error: 'Please enter a valid member email address.' };
    }
    if (!password || password.length < 6) {
      return { success: false, error: 'Password must be at least 6 characters.' };
    }
    if (cleanEmail === staffEmail) {
      return { success: false, error: 'You cannot invite your own Admin email as a Poster.' };
    }

    const existing = teamMembers.find(
      (m) => m.status !== 'removed' && m.email.toLowerCase() === cleanEmail
    );
    if (existing) {
      return { success: false, error: 'This email is already a team member.' };
    }

    // Create real Firebase Auth account on isolated inviteAuth so Admin remains signed in
    try {
      await createUserWithEmailAndPassword(inviteAuth, cleanEmail, password);
      await signOut(inviteAuth).catch(() => {});
    } catch (authErr: unknown) {
      const code = (authErr as { code?: string })?.code || '';
      if (code !== 'auth/email-already-in-use') {
        console.warn('Secondary Firebase Auth invite notice:', code);
      }
    }

    const memberId = `tm_${cleanEmail.replace(/[^a-z0-9]/g, '_')}`;
    const newMember: TeamMember = {
      id: memberId,
      email: cleanEmail,
      role,
      password,
      invitedBy: staffEmail || 'admin',
      createdAt: Date.now(),
      status: 'active',
    };

    try {
      await setDoc(doc(adminDb, 'team_members', memberId), {
        ...newMember,
        createdAt: serverTimestamp(),
      });
    } catch (err) {
      console.warn('Firestore team_members sync notice (saved locally):', err);
    }

    setTeamMembers((prev) => {
      const next = [newMember, ...prev.filter((m) => m.id !== memberId)];
      try {
        localStorage.setItem(STORAGE_KEYS.TEAM_MEMBERS, JSON.stringify(next));
      } catch {}
      return next;
    });

    showToast(`Invite sent! ${cleanEmail} added as ${role}.`);
    return { success: true };
  };

  const removeTeamMember = async (memberId: string) => {
    if (adminRole !== 'Admin') {
      showToast('Only Admin can remove team members.');
      return;
    }

    try {
      await deleteDoc(doc(adminDb, 'team_members', memberId));
    } catch (err) {
      console.warn('Firestore remove team_member notice:', err);
    }

    setTeamMembers((prev) => {
      const next = prev.filter((m) => m.id !== memberId);
      try {
        localStorage.setItem(STORAGE_KEYS.TEAM_MEMBERS, JSON.stringify(next));
      } catch {}
      return next;
    });
    showToast('Team member removed');
  };

  // Firestore Movie CRUD (Admin & Poster, with ownership tracking & RBAC)
  const addMovie = async (movieData: Omit<Movie, 'id'>) => {
    if (!isAdminAuthenticated) {
      const msg = 'auth/unauthenticated: Staff sign-in required to add movies.';
      showToast(msg);
      throw new Error(msg);
    }

    const cleanTitle = (movieData.title || '').trim();
    const cleanPoster = (movieData.posterUrl || movieData.poster || '').trim();
    const descriptionText = (movieData.description || movieData.synopsis || '').trim();
    const q480 = (movieData.link480p || movieData.qualities?.['480p'] || '').trim();
    const q720 = (movieData.link720p || movieData.qualities?.['720p'] || '').trim();
    const q1080 = (movieData.link1080p || movieData.qualities?.['1080p'] || '').trim();
    const downloadMkvUrl = (
      movieData.downloadMkvUrl ||
      movieData.downloadLink720p ||
      movieData.downloadLink480p ||
      movieData.downloadLink1080p ||
      ''
    ).trim();
    const resolvedVideoUrl = (movieData.videoUrl || q720 || q480 || q1080 || downloadMkvUrl || '').trim();

    if (!cleanTitle || !cleanPoster || !descriptionText || !resolvedVideoUrl) {
      const msg = 'validation/missing-fields: Title, Poster URL, Description, and at least one Video URL are required.';
      showToast(msg);
      throw new Error(msg);
    }

    const vjTracks =
      movieData.vjTracks && movieData.vjTracks.length > 0
        ? movieData.vjTracks
        : [
            {
              id: `vj_${Date.now()}`,
              name: 'VJ Junior',
              language: 'Luganda',
              isDefault: true,
              commentaryQuotes: ['MovieKart UG Premiere!']
            }
          ];

    const authorUid = adminAuth.currentUser?.uid || staffEmail || 'staff';
    const authorEmail = staffEmail || adminAuth.currentUser?.email?.toLowerCase() || '';

    const payload = {
      title: cleanTitle,
      poster: cleanPoster,
      posterUrl: cleanPoster,
      backdropUrl: (movieData.backdropUrl || cleanPoster).trim(),
      description: descriptionText,
      synopsis: descriptionText,
      year: Number(movieData.year) || new Date().getFullYear(),
      qualities: {
        '480p': q480,
        '720p': q720,
        '1080p': q1080,
      },
      link480p: q480,
      link720p: q720,
      link1080p: q1080,
      downloadMkvUrl,
      downloadLink480p: (movieData.downloadLink480p || '').trim(),
      downloadLink720p: (movieData.downloadLink720p || downloadMkvUrl).trim(),
      downloadLink1080p: (movieData.downloadLink1080p || '').trim(),
      videoUrl: resolvedVideoUrl,
      backupVideoUrl: (movieData.backupVideoUrl || '').trim(),
      trailerUrl: (movieData.trailerUrl || '').trim(),
      genre: movieData.genre || 'Action',
      rating: 0,
      rating5: 0,
      ratingsCount: 0,
      ratingsByUser: {},
      duration: movieData.duration || '1h 45m',
      ageRating: movieData.ageRating || '16+',
      quality: movieData.quality || '720p HD',
      director: movieData.director || '',
      cast: movieData.cast || [],
      fileSizeMb: Number(movieData.fileSizeMb) || 450,
      isTrending: Boolean(movieData.isTrending),
      isFeatured: Boolean(movieData.isFeatured),
      isUgandanExclusive: Boolean(movieData.isUgandanExclusive),
      showInBanner: Boolean(movieData.showInBanner),
      language:
        movieData.language === 'English Original' ? 'English Original' : 'VJ Luganda',
      englishGenre:
        movieData.language === 'English Original'
          ? movieData.englishGenre || 'Action'
          : '',
      vjName: vjTracks[0]?.name || '',
      vjTracks,
      viewsCount: 0,
      createdAt: serverTimestamp(),
      createdBy: authorUid,
      createdByEmail: authorEmail,
    };

    try {
      await addDoc(collection(adminAuth.currentUser ? adminDb : db, 'movies'), payload);
      showToast(`Published "${payload.title}" live to MovieKart UG!`);
    } catch (error) {
      const info = buildFirestoreErrorInfo(error, OperationType.CREATE, 'movies');
      console.error('Firestore Add Movie Error:', JSON.stringify(info));
      const realError = formatFirebaseError(error);
      showToast(realError);
      throw new Error(realError);
    }
  };

  const updateMovie = async (updatedMovie: Movie) => {
    if (!isAdminAuthenticated) {
      const msg = 'auth/unauthenticated: Staff sign-in required to update movies.';
      showToast(msg);
      throw new Error(msg);
    }

    if (adminRole === 'Poster' && !isOwnedByCurrentStaff(updatedMovie)) {
      const msg = 'permission-denied: Posters can only edit movies they posted.';
      showToast(msg);
      throw new Error(msg);
    }

    const cleanTitle = (updatedMovie.title || '').trim();
    const cleanPoster = (updatedMovie.posterUrl || updatedMovie.poster || '').trim();
    const descriptionText = (updatedMovie.description || updatedMovie.synopsis || '').trim();
    const q480 = (updatedMovie.link480p || updatedMovie.qualities?.['480p'] || '').trim();
    const q720 = (updatedMovie.link720p || updatedMovie.qualities?.['720p'] || '').trim();
    const q1080 = (updatedMovie.link1080p || updatedMovie.qualities?.['1080p'] || '').trim();
    const downloadMkvUrl = (
      updatedMovie.downloadMkvUrl ||
      updatedMovie.downloadLink720p ||
      updatedMovie.downloadLink480p ||
      updatedMovie.downloadLink1080p ||
      ''
    ).trim();
    const resolvedVideoUrl = (updatedMovie.videoUrl || q720 || q480 || q1080 || downloadMkvUrl || '').trim();

    if (!cleanTitle || !cleanPoster || !descriptionText || !resolvedVideoUrl) {
      const msg = 'validation/missing-fields: Title, Poster URL, Description, and at least one Video URL are required.';
      showToast(msg);
      throw new Error(msg);
    }

    try {
      await updateDoc(doc(adminAuth.currentUser ? adminDb : db, 'movies', updatedMovie.id), {
        title: cleanTitle,
        poster: cleanPoster,
        posterUrl: cleanPoster,
        backdropUrl: (updatedMovie.backdropUrl || cleanPoster).trim(),
        description: descriptionText,
        synopsis: descriptionText,
        year: Number(updatedMovie.year) || new Date().getFullYear(),
        qualities: {
          '480p': q480,
          '720p': q720,
          '1080p': q1080,
        },
        link480p: q480,
        link720p: q720,
        link1080p: q1080,
        downloadMkvUrl,
        downloadLink480p: (updatedMovie.downloadLink480p || '').trim(),
        downloadLink720p: (updatedMovie.downloadLink720p || downloadMkvUrl).trim(),
        downloadLink1080p: (updatedMovie.downloadLink1080p || '').trim(),
        videoUrl: resolvedVideoUrl,
        backupVideoUrl: (updatedMovie.backupVideoUrl || '').trim(),
        trailerUrl: (updatedMovie.trailerUrl || '').trim(),
        genre: updatedMovie.genre,
        duration: updatedMovie.duration,
        ageRating: updatedMovie.ageRating,
        quality: updatedMovie.quality,
        director: updatedMovie.director,
        cast: updatedMovie.cast,
        fileSizeMb: Number(updatedMovie.fileSizeMb) || 450,
        isTrending: Boolean(updatedMovie.isTrending),
        isFeatured: Boolean(updatedMovie.isFeatured),
        isUgandanExclusive: Boolean(updatedMovie.isUgandanExclusive),
        showInBanner: Boolean(updatedMovie.showInBanner),
        language:
          updatedMovie.language === 'English Original' ? 'English Original' : 'VJ Luganda',
        englishGenre:
          updatedMovie.language === 'English Original'
            ? updatedMovie.englishGenre || 'Action'
            : '',
        vjName: updatedMovie.vjTracks?.[0]?.name || updatedMovie.vjName || '',
        vjTracks: updatedMovie.vjTracks || [],
      });
      showToast(`Updated "${cleanTitle}"`);
    } catch (error) {
      const info = buildFirestoreErrorInfo(error, OperationType.UPDATE, `movies/${updatedMovie.id}`);
      console.error('Firestore Update Movie Error:', JSON.stringify(info));
      const realError = formatFirebaseError(error);
      showToast(realError);
      throw new Error(realError);
    }
  };

  const deleteMovie = async (movieId: string) => {
    if (!isAdminAuthenticated) {
      showToast('auth/unauthenticated: Staff sign-in required to delete movies.');
      return;
    }

    const target = movies.find((m) => m.id === movieId);
    if (adminRole === 'Poster' && (!target || !isOwnedByCurrentStaff(target))) {
      showToast('permission-denied: Posters cannot delete Admin movies.');
      return;
    }

    try {
      await deleteDoc(doc(adminAuth.currentUser ? adminDb : db, 'movies', movieId));
      showToast('Movie deleted from Firestore');
    } catch (error) {
      const info = buildFirestoreErrorInfo(error, OperationType.DELETE, `movies/${movieId}`);
      console.error('Firestore Delete Movie Error:', JSON.stringify(info));
      showToast(formatFirebaseError(error));
    }
  };

  // Firestore Music Video CRUD (strictly separate "musicVideos" collection — never mixes into "movies")
  const addMusicVideo = async (videoData: {
    title: string;
    artist: string;
    thumbnailUrl: string;
    videoUrl: string;
    link480p?: string;
    link720p?: string;
    link1080p?: string;
    downloadLink480p?: string;
    downloadLink720p?: string;
    downloadLink1080p?: string;
    backupVideoUrl?: string;
    category: MusicCategory;
    duration: string;
  }) => {
    if (!isAdminAuthenticated) {
      const msg = 'auth/unauthenticated: Staff sign-in required to add music videos.';
      showToast(msg);
      throw new Error(msg);
    }

    const authorUid = adminAuth.currentUser?.uid || staffEmail || 'staff';
    const authorEmail = staffEmail || adminAuth.currentUser?.email?.toLowerCase() || '';

    const payload = {
      title: videoData.title.trim(),
      artist: videoData.artist.trim(),
      thumbnailUrl: videoData.thumbnailUrl.trim(),
      videoUrl: videoData.videoUrl.trim(),
      link480p: (videoData.link480p || '').trim(),
      link720p: (videoData.link720p || '').trim(),
      link1080p: (videoData.link1080p || '').trim(),
      downloadLink480p: (videoData.downloadLink480p || '').trim(),
      downloadLink720p: (videoData.downloadLink720p || '').trim(),
      downloadLink1080p: (videoData.downloadLink1080p || '').trim(),
      backupVideoUrl: (videoData.backupVideoUrl || '').trim(),
      category: videoData.category || 'Ugandan',
      duration: videoData.duration.trim() || '3:30',
      viewsCount: 0,
      likesCount: 0,
      likedByUsers: {},
      createdAt: serverTimestamp(),
      createdBy: authorUid,
      createdByEmail: authorEmail,
    };

    try {
      await addDoc(collection(adminAuth.currentUser ? adminDb : db, 'musicVideos'), payload);
      showToast(`Published "${payload.title}" to Music Videos!`);
    } catch (error) {
      const info = buildFirestoreErrorInfo(error, OperationType.CREATE, 'musicVideos');
      console.error('Firestore Add Music Video Error:', JSON.stringify(info));
      const realError = formatFirebaseError(error);
      showToast(realError);
      throw new Error(realError);
    }
  };

  const updateMusicVideo = async (updatedVideo: MusicVideo) => {
    if (!isAdminAuthenticated) {
      const msg = 'auth/unauthenticated: Staff sign-in required to update music videos.';
      showToast(msg);
      throw new Error(msg);
    }

    if (adminRole === 'Poster' && !isOwnedByCurrentStaff(updatedVideo)) {
      const msg = 'permission-denied: Posters can only edit music videos they posted.';
      showToast(msg);
      throw new Error(msg);
    }

    try {
      await updateDoc(doc(adminAuth.currentUser ? adminDb : db, 'musicVideos', updatedVideo.id), {
        title: updatedVideo.title.trim(),
        artist: updatedVideo.artist.trim(),
        thumbnailUrl: updatedVideo.thumbnailUrl.trim(),
        videoUrl: updatedVideo.videoUrl.trim(),
        link480p: (updatedVideo.link480p || '').trim(),
        link720p: (updatedVideo.link720p || '').trim(),
        link1080p: (updatedVideo.link1080p || '').trim(),
        downloadLink480p: (updatedVideo.downloadLink480p || '').trim(),
        downloadLink720p: (updatedVideo.downloadLink720p || '').trim(),
        downloadLink1080p: (updatedVideo.downloadLink1080p || '').trim(),
        backupVideoUrl: (updatedVideo.backupVideoUrl || '').trim(),
        category: updatedVideo.category,
        duration: updatedVideo.duration.trim() || '3:30',
      });
      showToast(`Updated "${updatedVideo.title}"`);
    } catch (error) {
      const info = buildFirestoreErrorInfo(error, OperationType.UPDATE, `musicVideos/${updatedVideo.id}`);
      console.error('Firestore Update Music Video Error:', JSON.stringify(info));
      const realError = formatFirebaseError(error);
      showToast(realError);
      throw new Error(realError);
    }
  };

  const deleteMusicVideo = async (musicVideoId: string) => {
    if (!isAdminAuthenticated) {
      showToast('auth/unauthenticated: Staff sign-in required to delete music videos.');
      return;
    }

    const target = musicVideos.find((mv) => mv.id === musicVideoId);
    if (adminRole === 'Poster' && (!target || !isOwnedByCurrentStaff(target))) {
      showToast('permission-denied: Posters cannot delete Admin music videos.');
      return;
    }

    try {
      await deleteDoc(doc(adminAuth.currentUser ? adminDb : db, 'musicVideos', musicVideoId));
      showToast('Music video deleted from Firestore');
    } catch (error) {
      const info = buildFirestoreErrorInfo(error, OperationType.DELETE, `musicVideos/${musicVideoId}`);
      console.error('Firestore Delete Music Video Error:', JSON.stringify(info));
      showToast(formatFirebaseError(error));
    }
  };

  // Firestore Premieres CRUD (100% FREE by default — no payment, no subscription, no coins, no login)
  const addPremiere = async (premiereData: {
    title: string;
    description: string;
    posterUrl: string;
    backdropUrl?: string;
    videoUrl: string;
    link480p?: string;
    link720p?: string;
    link1080p?: string;
    downloadLink480p?: string;
    downloadLink720p?: string;
    downloadLink1080p?: string;
    backupVideoUrl?: string;
    vjName?: string;
    genre?: string;
    duration?: string;
    durationMinutes?: number;
    startTime: number;
    statusOverride?: PremiereStatusMode;
  }) => {
    if (!isAdminAuthenticated) {
      const msg = 'auth/unauthenticated: Admin sign-in required to add premieres.';
      showToast(msg);
      throw new Error(msg);
    }

    const authorUid = adminAuth.currentUser?.uid || staffEmail || 'admin';
    const authorEmail = staffEmail || adminAuth.currentUser?.email?.toLowerCase() || '';
    const durationMinutes = Math.max(15, Math.floor(Number(premiereData.durationMinutes) || 120));

    const payload = {
      title: premiereData.title.trim(),
      description: premiereData.description.trim(),
      posterUrl: premiereData.posterUrl.trim(),
      backdropUrl: (premiereData.backdropUrl || premiereData.posterUrl).trim(),
      videoUrl: premiereData.videoUrl.trim(),
      link480p: (premiereData.link480p || '').trim(),
      link720p: (premiereData.link720p || '').trim(),
      link1080p: (premiereData.link1080p || '').trim(),
      downloadLink480p: (premiereData.downloadLink480p || '').trim(),
      downloadLink720p: (premiereData.downloadLink720p || '').trim(),
      downloadLink1080p: (premiereData.downloadLink1080p || '').trim(),
      backupVideoUrl: (premiereData.backupVideoUrl || '').trim(),
      vjName: (premiereData.vjName || '').trim(),
      genre: (premiereData.genre || 'Ugandan Hits').trim(),
      duration:
        (premiereData.duration || '').trim() ||
        `${Math.floor(durationMinutes / 60)}h ${String(durationMinutes % 60).padStart(2, '0')}m`,
      durationMinutes,
      startTime: Number(premiereData.startTime) || Date.now(),
      statusOverride: premiereData.statusOverride || 'auto',
      isFree: true,
      viewsCount: 0,
      reminderCount: 0,
      createdAt: serverTimestamp(),
      createdBy: authorUid,
      createdByEmail: authorEmail,
    };

    try {
      await addDoc(collection(adminAuth.currentUser ? adminDb : db, 'premieres'), payload);
      showToast(`Published FREE Premiere "${payload.title}"!`);
    } catch (error) {
      const info = buildFirestoreErrorInfo(error, OperationType.CREATE, 'premieres');
      console.error('Firestore Add Premiere Error:', JSON.stringify(info));
      const realError = formatFirebaseError(error);
      showToast(realError);
      throw new Error(realError);
    }
  };

  const updatePremiere = async (updatedPremiere: Premiere) => {
    if (!isAdminAuthenticated) {
      const msg = 'auth/unauthenticated: Admin sign-in required to update premieres.';
      showToast(msg);
      throw new Error(msg);
    }

    const durationMinutes = Math.max(15, Math.floor(Number(updatedPremiere.durationMinutes) || 120));

    try {
      await updateDoc(doc(adminAuth.currentUser ? adminDb : db, 'premieres', updatedPremiere.id), {
        title: updatedPremiere.title.trim(),
        description: (updatedPremiere.description || '').trim(),
        posterUrl: updatedPremiere.posterUrl.trim(),
        backdropUrl: (updatedPremiere.backdropUrl || updatedPremiere.posterUrl).trim(),
        videoUrl: updatedPremiere.videoUrl.trim(),
        link480p: (updatedPremiere.link480p || '').trim(),
        link720p: (updatedPremiere.link720p || '').trim(),
        link1080p: (updatedPremiere.link1080p || '').trim(),
        downloadLink480p: (updatedPremiere.downloadLink480p || '').trim(),
        downloadLink720p: (updatedPremiere.downloadLink720p || '').trim(),
        downloadLink1080p: (updatedPremiere.downloadLink1080p || '').trim(),
        backupVideoUrl: (updatedPremiere.backupVideoUrl || '').trim(),
        vjName: (updatedPremiere.vjName || '').trim(),
        genre: (updatedPremiere.genre || 'Ugandan Hits').trim(),
        duration:
          (updatedPremiere.duration || '').trim() ||
          `${Math.floor(durationMinutes / 60)}h ${String(durationMinutes % 60).padStart(2, '0')}m`,
        durationMinutes,
        startTime: Number(updatedPremiere.startTime) || Date.now(),
        statusOverride: updatedPremiere.statusOverride || 'auto',
        isFree: true,
      });
      showToast(`Updated FREE Premiere "${updatedPremiere.title}"`);
    } catch (error) {
      const info = buildFirestoreErrorInfo(error, OperationType.UPDATE, `premieres/${updatedPremiere.id}`);
      console.error('Firestore Update Premiere Error:', JSON.stringify(info));
      const realError = formatFirebaseError(error);
      showToast(realError);
      throw new Error(realError);
    }
  };

  const deletePremiere = async (premiereId: string) => {
    if (!isAdminAuthenticated) {
      showToast('auth/unauthenticated: Admin sign-in required to delete premieres.');
      return;
    }

    try {
      await deleteDoc(doc(adminAuth.currentUser ? adminDb : db, 'premieres', premiereId));
      showToast('Premiere deleted from Firestore');
    } catch (error) {
      const info = buildFirestoreErrorInfo(error, OperationType.DELETE, `premieres/${premiereId}`);
      console.error('Firestore Delete Premiere Error:', JSON.stringify(info));
      showToast(formatFirebaseError(error));
    }
  };

  const sanitizeSeasonsForFirestore = (seasons: TVShow['seasons'], fallbackPoster: string) =>
    sortSeasonsAndEpisodes(seasons || []).map((sn) => ({
      seasonNumber: Number(sn.seasonNumber) || 1,
      title: sn.title || `Season ${Number(sn.seasonNumber) || 1}`,
      episodes: (sn.episodes || []).map((ep) => {
        const manualEpNum =
          typeof ep.manualEpisodeNumber === 'number' &&
          Number.isFinite(ep.manualEpisodeNumber) &&
          ep.manualEpisodeNumber > 0
            ? Math.floor(ep.manualEpisodeNumber)
            : undefined;
        const sourceFilename =
          typeof ep.sourceFilename === 'string' && ep.sourceFilename.trim()
            ? ep.sourceFilename.trim()
            : undefined;
        const q480 = (ep.link480p || ep.qualities?.['480p'] || '').trim();
        const q720 = (ep.link720p || ep.qualities?.['720p'] || '').trim();
        const q1080 = (ep.link1080p || ep.qualities?.['1080p'] || '').trim();
        const dlMkv = (
          ep.downloadMkvUrl ||
          ep.downloadLink720p ||
          ep.downloadLink480p ||
          ep.downloadLink1080p ||
          ''
        ).trim();
        return {
          id: ep.id || `ep_${Date.now()}_${manualEpNum ?? ep.episodeNumber}`,
          episodeNumber: manualEpNum ?? (Number(ep.episodeNumber) || 1),
          ...(manualEpNum !== undefined ? { manualEpisodeNumber: manualEpNum } : {}),
          ...(sourceFilename ? { sourceFilename } : {}),
          title: (ep.title || '').trim(),
          duration: (ep.duration || '42m').trim(),
          thumbnailUrl: (ep.thumbnailUrl || fallbackPoster || '').trim(),
          videoUrl: (ep.videoUrl || q720 || q480 || q1080 || dlMkv || '').trim(),
          qualities: {
            '480p': q480,
            '720p': q720,
            '1080p': q1080,
          },
          link480p: q480,
          link720p: q720,
          link1080p: q1080,
          downloadMkvUrl: dlMkv,
          downloadLink480p: (ep.downloadLink480p || '').trim(),
          downloadLink720p: (ep.downloadLink720p || dlMkv).trim(),
          downloadLink1080p: (ep.downloadLink1080p || '').trim(),
          backupVideoUrl: (ep.backupVideoUrl || '').trim(),
          synopsis: (ep.synopsis || '').trim(),
          fileSizeMb: Number(ep.fileSizeMb) || 240,
        };
      }),
    }));

  // Firestore TV Show CRUD (Admin & Poster with ownership checks)
  const addEpisodeToShow = async (params: {
    showTitle: string;
    posterUrl?: string;
    year?: number;
    description?: string;
    trailerUrl?: string;
    seasonNumber: number;
    episodeNumber: number;
    episodeTitle: string;
    videoUrl: string;
    link480p?: string;
    link720p?: string;
    link1080p?: string;
    downloadMkvUrl?: string;
    downloadLink480p?: string;
    downloadLink720p?: string;
    downloadLink1080p?: string;
    backupVideoUrl?: string;
    duration?: string;
    synopsis?: string;
    manualEpisodeNumber?: number;
    sourceFilename?: string;
    language?: MovieLanguage;
    englishGenre?: EnglishGenre;
    vjName?: string;
  }) => {
    if (!isAdminAuthenticated) {
      const msg = 'auth/unauthenticated: Staff sign-in required to add TV episodes.';
      showToast(msg);
      throw new Error(msg);
    }

    const normalizedTitle = params.showTitle.trim();
    const cleanPoster = (params.posterUrl || '').trim();
    const cleanDesc = (params.description || params.synopsis || '').trim();
    const q480 = (params.link480p || '').trim();
    const q720 = (params.link720p || '').trim();
    const q1080 = (params.link1080p || '').trim();
    const dlMkv = (
      params.downloadMkvUrl ||
      params.downloadLink720p ||
      params.downloadLink480p ||
      params.downloadLink1080p ||
      ''
    ).trim();
    const resolvedEpVideoUrl = (params.videoUrl || q720 || q480 || q1080 || dlMkv || '').trim();

    if (!normalizedTitle || !cleanPoster || !params.episodeTitle.trim() || !resolvedEpVideoUrl) {
      const msg = 'validation/missing-fields: Show Title, Poster URL, Episode Title, and Episode Video URL are required.';
      showToast(msg);
      throw new Error(msg);
    }

    const existingShow = tvShows.find(
      (s) => s.title.toLowerCase() === normalizedTitle.toLowerCase()
    );

    if (existingShow && adminRole === 'Poster' && !isOwnedByCurrentStaff(existingShow)) {
      const msg = 'permission-denied: Posters can only edit TV Shows they posted.';
      showToast(msg);
      throw new Error(msg);
    }

    const resolvedManualEpNum =
      typeof params.manualEpisodeNumber === 'number' &&
      Number.isFinite(params.manualEpisodeNumber) &&
      params.manualEpisodeNumber > 0
        ? Math.floor(params.manualEpisodeNumber)
        : undefined;
    const newEp: Episode = {
      id: `ep_${Date.now()}_${resolvedManualEpNum ?? params.episodeNumber}`,
      episodeNumber: resolvedManualEpNum ?? Number(params.episodeNumber),
      ...(resolvedManualEpNum !== undefined ? { manualEpisodeNumber: resolvedManualEpNum } : {}),
      ...(params.sourceFilename && params.sourceFilename.trim()
        ? { sourceFilename: params.sourceFilename.trim() }
        : {}),
      title: params.episodeTitle.trim(),
      duration: params.duration || '42m',
      thumbnailUrl: cleanPoster,
      videoUrl: resolvedEpVideoUrl,
      qualities: {
        '480p': q480,
        '720p': q720,
        '1080p': q1080,
      },
      link480p: q480,
      link720p: q720,
      link1080p: q1080,
      downloadMkvUrl: dlMkv,
      downloadLink480p: (params.downloadLink480p || '').trim(),
      downloadLink720p: (params.downloadLink720p || dlMkv).trim(),
      downloadLink1080p: (params.downloadLink1080p || '').trim(),
      backupVideoUrl: (params.backupVideoUrl || '').trim(),
      synopsis: (params.synopsis || cleanDesc || `Episode ${params.episodeNumber} of ${normalizedTitle}`).trim(),
      fileSizeMb: 240
    };

    const targetDb = adminAuth.currentUser ? adminDb : db;
    const authorUid = adminAuth.currentUser?.uid || staffEmail || 'staff';
    const authorEmail = staffEmail || adminAuth.currentUser?.email?.toLowerCase() || '';

    try {
      if (existingShow) {
        const seasonNum = Number(params.seasonNumber);
        const updatedSeasons = existingShow.seasons.map((s) => ({
          ...s,
          episodes: [...s.episodes]
        }));
        const seasonIndex = updatedSeasons.findIndex((s) => s.seasonNumber === seasonNum);

        if (seasonIndex >= 0) {
          const season = updatedSeasons[seasonIndex];
          const epIndex = season.episodes.findIndex((e) => e.episodeNumber === newEp.episodeNumber);
          if (epIndex >= 0) {
            season.episodes[epIndex] = newEp;
          } else {
            season.episodes.push(newEp);
          }
          season.episodes = sortEpisodesList(season.episodes, seasonNum);
        } else {
          updatedSeasons.push({
            seasonNumber: seasonNum,
            title: `Season ${seasonNum}`,
            episodes: [newEp]
          });
          updatedSeasons.sort((a, b) => a.seasonNumber - b.seasonNumber);
        }

        const updatePayload: Record<string, unknown> = {
          poster: cleanPoster || existingShow.posterUrl,
          posterUrl: cleanPoster || existingShow.posterUrl,
          backdropUrl: cleanPoster || existingShow.backdropUrl || existingShow.posterUrl,
          seasons: sanitizeSeasonsForFirestore(updatedSeasons, cleanPoster || existingShow.posterUrl),
        };
        if (params.year) {
          updatePayload.year = Number(params.year);
        }
        if (cleanDesc) {
          updatePayload.description = cleanDesc;
          updatePayload.synopsis = cleanDesc;
        }
        if (params.trailerUrl !== undefined && params.trailerUrl.trim()) {
          updatePayload.trailerUrl = params.trailerUrl.trim();
        }
        if (params.language) {
          updatePayload.language = params.language;
        }
        if (params.englishGenre) {
          updatePayload.englishGenre = params.englishGenre;
        }
        if (params.language === 'English Original') {
          updatePayload.vjName = 'Original English';
          updatePayload.vjTracks = [
            {
              id: 'orig_en',
              name: 'Original English',
              language: 'English',
              isDefault: true,
              commentaryQuotes: []
            }
          ];
        } else if (params.vjName && params.vjName.trim()) {
          const cleanVj = params.vjName.trim();
          updatePayload.vjName = cleanVj;
          updatePayload.vjTracks = [
            {
              id: `vj_${cleanVj.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`,
              name: cleanVj,
              language: 'Luganda',
              isDefault: true,
              commentaryQuotes: ['MovieKart UG Series!']
            }
          ];
        }
        await updateDoc(doc(targetDb, 'tvshows', existingShow.id), updatePayload);
        showToast(`Saved Season ${params.seasonNumber} Ep ${params.episodeNumber} to "${existingShow.title}"`);
      } else {
        const showSummary = cleanDesc || `Series: ${normalizedTitle}`;
        const resolvedLanguage: MovieLanguage = params.language || 'VJ Luganda';
        const isEnglishShow = resolvedLanguage === 'English Original';
        const resolvedVjName = isEnglishShow
          ? 'Original English'
          : (params.vjName || '').trim() || 'VJ Junior';
        const mappedGenre: Genre =
          params.englishGenre === 'Comedy'
            ? 'Comedy'
            : params.englishGenre === 'Drama/Romance'
              ? 'Drama'
              : params.englishGenre === 'Horror/Thriller'
                ? 'Thriller'
                : params.englishGenre === 'Family/Animation'
                  ? 'Animation'
                  : params.englishGenre === 'Sci-Fi/Adventure'
                    ? 'Sci-Fi'
                    : params.englishGenre === 'Action'
                      ? 'Action'
                      : 'Drama';
        const newShowPayload = {
          title: normalizedTitle,
          genre: mappedGenre,
          language: resolvedLanguage,
          vjName: resolvedVjName,
          ...(params.englishGenre ? { englishGenre: params.englishGenre } : {}),
          year: Number(params.year) || new Date().getFullYear(),
          rating: 0,
          rating5: 0,
          ratingsCount: 0,
          ratingsByUser: {},
          viewsCount: 0,
          trailerUrl: (params.trailerUrl || '').trim(),
          ageRating: '16+',
          quality: '720p HD',
          poster: cleanPoster,
          posterUrl: cleanPoster,
          backdropUrl: cleanPoster,
          description: showSummary,
          synopsis: showSummary,
          creator: 'MovieKart UG',
          cast: [],
          isTrending: true,
          vjTracks: isEnglishShow
            ? [
                {
                  id: 'orig_en',
                  name: 'Original English',
                  language: 'English',
                  isDefault: true,
                  commentaryQuotes: []
                }
              ]
            : [
                {
                  id: `vj_${resolvedVjName.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`,
                  name: resolvedVjName,
                  language: 'Luganda',
                  isDefault: true,
                  commentaryQuotes: ['MovieKart UG Series!']
                }
              ],
          seasons: sanitizeSeasonsForFirestore(
            [
              {
                seasonNumber: Number(params.seasonNumber),
                title: `Season ${params.seasonNumber}`,
                episodes: [newEp]
              }
            ],
            cleanPoster
          ),
          createdAt: serverTimestamp(),
          createdBy: authorUid,
          createdByEmail: authorEmail,
        };
        await addDoc(collection(targetDb, 'tvshows'), newShowPayload);
        showToast(`Created TV Show "${normalizedTitle}" in Firestore`);
      }
    } catch (error) {
      const info = buildFirestoreErrorInfo(error, OperationType.WRITE, 'tvshows');
      console.error('Firestore TV Show Error:', JSON.stringify(info));
      const realError = formatFirebaseError(error);
      showToast(realError);
      throw new Error(realError);
    }
  };

  // Compact single-write bulk episode uploader with automatic chunking beyond Firestore's 1MB doc limit
  const bulkAddEpisodesToShow = async (params: {
    showId?: string;
    showTitle: string;
    posterUrl?: string;
    year?: number;
    description?: string;
    trailerUrl?: string;
    language?: MovieLanguage;
    englishGenre?: EnglishGenre;
    vjName?: string;
    seasonNumber: number;
    episodes: Array<{
      episodeNumber: number;
      manualEpisodeNumber?: number;
      sourceFilename?: string;
      title: string;
      duration?: string;
      videoUrl: string;
    }>;
  }): Promise<{ showId: string; count: number }> => {
    if (!isAdminAuthenticated) {
      const msg = 'auth/unauthenticated: Staff sign-in required to bulk add episodes.';
      showToast(msg);
      throw new Error(msg);
    }

    const normalizedTitle = params.showTitle.trim();
    const cleanPoster = (params.posterUrl || '').trim();
    const cleanDesc = (params.description || '').trim();
    const seasonNum = Math.max(1, Number(params.seasonNumber) || 1);
    const validEpisodes = params.episodes.filter((ep) => ep.videoUrl && ep.videoUrl.trim());

    if (!normalizedTitle || validEpisodes.length === 0) {
      const msg = 'validation/missing-fields: TV Show Title and at least one episode link are required.';
      showToast(msg);
      throw new Error(msg);
    }

    const existingShow = params.showId
      ? tvShows.find((s) => s.id === params.showId)
      : tvShows.find((s) => s.title.toLowerCase() === normalizedTitle.toLowerCase());

    if (!existingShow && !cleanPoster) {
      const msg = 'validation/missing-fields: Poster URL is required when creating a new TV Show.';
      showToast(msg);
      throw new Error(msg);
    }

    if (existingShow && adminRole === 'Poster' && !isOwnedByCurrentStaff(existingShow)) {
      const msg = 'permission-denied: Posters can only edit TV Shows they posted.';
      showToast(msg);
      throw new Error(msg);
    }

    const targetDb = adminAuth.currentUser ? adminDb : db;
    const authorUid = adminAuth.currentUser?.uid || staffEmail || 'staff';
    const authorEmail = staffEmail || adminAuth.currentUser?.email?.toLowerCase() || '';
    const stamp = Date.now();

    const compactNewEps = validEpisodes.map((ep, idx) => {
      const manualEpNum =
        typeof ep.manualEpisodeNumber === 'number' &&
        Number.isFinite(ep.manualEpisodeNumber) &&
        ep.manualEpisodeNumber > 0
          ? Math.floor(ep.manualEpisodeNumber)
          : undefined;
      const sourceFilename =
        typeof ep.sourceFilename === 'string' && ep.sourceFilename.trim()
          ? ep.sourceFilename.trim()
          : undefined;
      const epNum = manualEpNum ?? (Number(ep.episodeNumber) || idx + 1);
      return {
        id: `ep_${stamp}_${seasonNum}_${epNum}_${idx}`,
        episodeNumber: epNum,
        ...(manualEpNum !== undefined ? { manualEpisodeNumber: manualEpNum } : {}),
        ...(sourceFilename ? { sourceFilename } : {}),
        title: (ep.title || `Episode ${epNum}`).trim(),
        duration: (ep.duration || '45min').trim(),
        videoUrl: ep.videoUrl.trim(),
      };
    });

    const compactExistingSeasons = (existingShow?.seasons || []).map((s) => ({
      seasonNumber: Number(s.seasonNumber) || 1,
      title: s.title || `Season ${Number(s.seasonNumber) || 1}`,
      episodes: (s.episodes || []).map((e) => {
        const manualEpNum =
          typeof e.manualEpisodeNumber === 'number' &&
          Number.isFinite(e.manualEpisodeNumber) &&
          e.manualEpisodeNumber > 0
            ? Math.floor(e.manualEpisodeNumber)
            : undefined;
        const sourceFilename =
          typeof e.sourceFilename === 'string' && e.sourceFilename.trim()
            ? e.sourceFilename.trim()
            : undefined;
        const vUrl = (e.videoUrl || '').trim();
        const isRedundantBulkClone =
          Boolean(vUrl) &&
          !(e.synopsis || '').trim() &&
          (e.link480p || '').trim() === vUrl &&
          (e.link720p || '').trim() === vUrl &&
          (e.link1080p || '').trim() === vUrl &&
          (e.downloadMkvUrl || '').trim() === vUrl;
        const hasExtraQuals =
          !isRedundantBulkClone &&
          Boolean(e.link480p || e.link720p || e.link1080p || e.downloadMkvUrl);
        if (hasExtraQuals) {
          return {
            id: e.id,
            episodeNumber: manualEpNum ?? (Number(e.episodeNumber) || 1),
            ...(manualEpNum !== undefined ? { manualEpisodeNumber: manualEpNum } : {}),
            ...(sourceFilename ? { sourceFilename } : {}),
            title: (e.title || '').trim(),
            duration: (e.duration || '45min').trim(),
            thumbnailUrl: e.thumbnailUrl || '',
            videoUrl: (e.videoUrl || '').trim(),
            qualities: {
              '480p': (e.link480p || e.qualities?.['480p'] || '').trim(),
              '720p': (e.link720p || e.qualities?.['720p'] || '').trim(),
              '1080p': (e.link1080p || e.qualities?.['1080p'] || '').trim(),
            },
            link480p: (e.link480p || '').trim(),
            link720p: (e.link720p || '').trim(),
            link1080p: (e.link1080p || '').trim(),
            downloadMkvUrl: (e.downloadMkvUrl || '').trim(),
            synopsis: (e.synopsis || '').trim(),
            fileSizeMb: Number(e.fileSizeMb) || 240,
          };
        }
        return {
          id: e.id,
          episodeNumber: manualEpNum ?? (Number(e.episodeNumber) || 1),
          ...(manualEpNum !== undefined ? { manualEpisodeNumber: manualEpNum } : {}),
          ...(sourceFilename ? { sourceFilename } : {}),
          title: (e.title || '').trim(),
          duration: (e.duration || '45min').trim(),
          videoUrl: (e.videoUrl || '').trim(),
        };
      }),
    }));

    const seasonIdx = compactExistingSeasons.findIndex((s) => s.seasonNumber === seasonNum);
    if (seasonIdx >= 0) {
      const epMap = new Map<number, (typeof compactExistingSeasons)[number]['episodes'][number]>();
      for (const e of compactExistingSeasons[seasonIdx].episodes) {
        epMap.set(getEffectiveEpisodeNumber(e), e);
      }
      for (const e of compactNewEps) {
        epMap.set(getEffectiveEpisodeNumber(e), e);
      }
      compactExistingSeasons[seasonIdx].episodes = sortEpisodesList(
        Array.from(epMap.values()) as Episode[],
        seasonNum
      ) as (typeof compactExistingSeasons)[number]['episodes'];
    } else {
      compactExistingSeasons.push({
        seasonNumber: seasonNum,
        title: `Season ${seasonNum}`,
        episodes: sortEpisodesList(
          [...compactNewEps] as Episode[],
          seasonNum
        ) as (typeof compactExistingSeasons)[number]['episodes'],
      });
      compactExistingSeasons.sort((a, b) => a.seasonNumber - b.seasonNumber);
    }

    const totalEpisodesCount = compactExistingSeasons.reduce(
      (sum, s) => sum + s.episodes.length,
      0
    );

    const resolveSizeBytes = (obj: unknown) => {
      try {
        return new TextEncoder().encode(JSON.stringify(obj)).length;
      } catch {
        return JSON.stringify(obj).length;
      }
    };

    const SAFE_INLINE_LIMIT_BYTES = 820_000;
    const CHUNK_TARGET_BYTES = 500_000;

    let inlineSeasons = compactExistingSeasons;
    const overflowChunks: Array<{ id: string; seasonNumber: number; episodes: unknown[] }> = [];

    if (resolveSizeBytes(compactExistingSeasons) > SAFE_INLINE_LIMIT_BYTES) {
      inlineSeasons = [];
      let runningBytes = 0;
      let chunkIdx = 0;
      for (const sn of compactExistingSeasons) {
        const inlineEps: unknown[] = [];
        let pendingChunkEps: unknown[] = [];
        let pendingBytes = 0;
        for (const ep of sn.episodes) {
          const epBytes = resolveSizeBytes(ep) + 4;
          if (runningBytes + epBytes <= SAFE_INLINE_LIMIT_BYTES - 15_000) {
            inlineEps.push(ep);
            runningBytes += epBytes;
          } else {
            if (pendingBytes + epBytes > CHUNK_TARGET_BYTES && pendingChunkEps.length > 0) {
              overflowChunks.push({
                id: `chunk_${chunkIdx++}`,
                seasonNumber: sn.seasonNumber,
                episodes: pendingChunkEps,
              });
              pendingChunkEps = [];
              pendingBytes = 0;
            }
            pendingChunkEps.push(ep);
            pendingBytes += epBytes;
          }
        }
        if (pendingChunkEps.length > 0) {
          overflowChunks.push({
            id: `chunk_${chunkIdx++}`,
            seasonNumber: sn.seasonNumber,
            episodes: pendingChunkEps,
          });
        }
        inlineSeasons.push({
          seasonNumber: sn.seasonNumber,
          title: sn.title,
          episodes: inlineEps as (typeof compactExistingSeasons)[number]['episodes'],
        });
      }
    }

    const resolvedLanguage: MovieLanguage = params.language || existingShow?.language || 'VJ Luganda';
    const isEnglishShow = resolvedLanguage === 'English Original';
    const resolvedVjName = isEnglishShow
      ? 'Original English'
      : (params.vjName || existingShow?.vjName || existingShow?.vjTracks?.[0]?.name || 'VJ Junior').trim();

    try {
      let targetShowId = existingShow?.id || '';
      if (existingShow) {
        const updatePayload: Record<string, unknown> = {
          seasons: inlineSeasons,
          hasEpisodeChunks: overflowChunks.length > 0,
          totalEpisodesCount,
        };
        if (cleanPoster) {
          updatePayload.poster = cleanPoster;
          updatePayload.posterUrl = cleanPoster;
          updatePayload.backdropUrl = cleanPoster;
        }
        if (params.year) updatePayload.year = Number(params.year);
        if (cleanDesc) {
          updatePayload.description = cleanDesc;
          updatePayload.synopsis = cleanDesc;
        }
        if (params.trailerUrl && params.trailerUrl.trim()) {
          updatePayload.trailerUrl = params.trailerUrl.trim();
        }
        if (params.language) updatePayload.language = resolvedLanguage;
        if (params.englishGenre) updatePayload.englishGenre = params.englishGenre;
        if (params.language || params.vjName) {
          updatePayload.vjName = resolvedVjName;
          updatePayload.vjTracks = isEnglishShow
            ? [
                {
                  id: 'orig_en',
                  name: 'Original English',
                  language: 'English',
                  isDefault: true,
                  commentaryQuotes: [],
                },
              ]
            : [
                {
                  id: `vj_${resolvedVjName.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`,
                  name: resolvedVjName,
                  language: 'Luganda',
                  isDefault: true,
                  commentaryQuotes: ['MovieKart UG Series!'],
                },
              ];
        }
        await updateDoc(doc(targetDb, 'tvshows', existingShow.id), updatePayload);
      } else {
        const mappedGenre: Genre =
          params.englishGenre === 'Comedy'
            ? 'Comedy'
            : params.englishGenre === 'Drama/Romance'
              ? 'Drama'
              : params.englishGenre === 'Horror/Thriller'
                ? 'Thriller'
                : params.englishGenre === 'Family/Animation'
                  ? 'Animation'
                  : params.englishGenre === 'Sci-Fi/Adventure'
                    ? 'Sci-Fi'
                    : params.englishGenre === 'Action'
                      ? 'Action'
                      : 'Drama';
        const showSummary = cleanDesc || `Series: ${normalizedTitle}`;
        const createdRef = await addDoc(collection(targetDb, 'tvshows'), {
          title: normalizedTitle,
          genre: mappedGenre,
          language: resolvedLanguage,
          vjName: resolvedVjName,
          ...(params.englishGenre ? { englishGenre: params.englishGenre } : {}),
          year: Number(params.year) || new Date().getFullYear(),
          rating: 0,
          rating5: 0,
          ratingsCount: 0,
          ratingsByUser: {},
          viewsCount: 0,
          trailerUrl: (params.trailerUrl || '').trim(),
          ageRating: '16+',
          quality: '720p HD',
          poster: cleanPoster,
          posterUrl: cleanPoster,
          backdropUrl: cleanPoster,
          description: showSummary,
          synopsis: showSummary,
          creator: 'MovieKart UG',
          cast: [],
          isTrending: true,
          vjTracks: isEnglishShow
            ? [
                {
                  id: 'orig_en',
                  name: 'Original English',
                  language: 'English',
                  isDefault: true,
                  commentaryQuotes: [],
                },
              ]
            : [
                {
                  id: `vj_${resolvedVjName.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`,
                  name: resolvedVjName,
                  language: 'Luganda',
                  isDefault: true,
                  commentaryQuotes: ['MovieKart UG Series!'],
                },
              ],
          seasons: inlineSeasons,
          hasEpisodeChunks: overflowChunks.length > 0,
          totalEpisodesCount,
          createdAt: serverTimestamp(),
          createdBy: authorUid,
          createdByEmail: authorEmail,
        });
        targetShowId = createdRef.id;
      }

      if (overflowChunks.length > 0 && targetShowId) {
        for (const chunk of overflowChunks) {
          await setDoc(doc(targetDb, 'tvshows', targetShowId, 'episodeChunks', chunk.id), {
            seasonNumber: chunk.seasonNumber,
            episodes: chunk.episodes,
          });
        }
      }

      showToast(`${validEpisodes.length} Episodes added successfully`);
      return { showId: targetShowId, count: validEpisodes.length };
    } catch (error) {
      const info = buildFirestoreErrorInfo(error, OperationType.WRITE, 'tvshows');
      console.error('Firestore Bulk Episodes Error:', JSON.stringify(info));
      const realError = formatFirebaseError(error);
      showToast(realError);
      throw new Error(realError);
    }
  };

  const updateTVShow = async (updatedShow: TVShow) => {
    if (!isAdminAuthenticated) {
      const msg = 'auth/unauthenticated: Staff sign-in required to update TV Shows.';
      showToast(msg);
      throw new Error(msg);
    }
    if (adminRole === 'Poster' && !isOwnedByCurrentStaff(updatedShow)) {
      const msg = 'permission-denied: Posters can only edit TV Shows they posted.';
      showToast(msg);
      throw new Error(msg);
    }

    const cleanTitle = (updatedShow.title || '').trim();
    const cleanPoster = (updatedShow.posterUrl || updatedShow.poster || '').trim();
    const cleanDesc = (updatedShow.description || updatedShow.synopsis || '').trim();

    if (!cleanTitle || !cleanPoster) {
      const msg = 'validation/missing-fields: TV Show Title and Poster URL are required.';
      showToast(msg);
      throw new Error(msg);
    }

    try {
      await updateDoc(doc(adminAuth.currentUser ? adminDb : db, 'tvshows', updatedShow.id), {
        title: cleanTitle,
        poster: cleanPoster,
        posterUrl: cleanPoster,
        backdropUrl: (updatedShow.backdropUrl || cleanPoster).trim(),
        description: cleanDesc,
        synopsis: cleanDesc,
        year: Number(updatedShow.year) || new Date().getFullYear(),
        trailerUrl: (updatedShow.trailerUrl || '').trim(),
        language: updatedShow.language || 'VJ Luganda',
        vjName:
          updatedShow.language === 'English Original'
            ? 'Original English'
            : (updatedShow.vjName || updatedShow.vjTracks?.[0]?.name || 'VJ Junior').trim(),
        vjTracks:
          updatedShow.language === 'English Original'
            ? [
                {
                  id: 'orig_en',
                  name: 'Original English',
                  language: 'English',
                  isDefault: true,
                  commentaryQuotes: []
                }
              ]
            : [
                {
                  id: `vj_${((updatedShow.vjName || updatedShow.vjTracks?.[0]?.name || 'VJ Junior').trim()).toLowerCase().replace(/[^a-z0-9]+/g, '_')}`,
                  name: (updatedShow.vjName || updatedShow.vjTracks?.[0]?.name || 'VJ Junior').trim(),
                  language: 'Luganda',
                  isDefault: true,
                  commentaryQuotes: ['MovieKart UG Series!']
                }
              ],
        ...(updatedShow.englishGenre ? { englishGenre: updatedShow.englishGenre } : {}),
        seasons: sanitizeSeasonsForFirestore(updatedShow.seasons || [], cleanPoster),
      });
      showToast(`Updated TV Show "${cleanTitle}"`);
    } catch (error) {
      const info = buildFirestoreErrorInfo(error, OperationType.UPDATE, `tvshows/${updatedShow.id}`);
      console.error('Firestore Update TV Show Error:', JSON.stringify(info));
      const realError = formatFirebaseError(error);
      showToast(realError);
      throw new Error(realError);
    }
  };

  const deleteTVShow = async (showId: string) => {
    if (!isAdminAuthenticated) {
      showToast('auth/unauthenticated: Staff sign-in required.');
      return;
    }
    const target = tvShows.find((s) => s.id === showId);
    if (adminRole === 'Poster' && (!target || !isOwnedByCurrentStaff(target))) {
      showToast('permission-denied: Posters cannot delete Admin TV Shows.');
      return;
    }
    try {
      await deleteDoc(doc(adminAuth.currentUser ? adminDb : db, 'tvshows', showId));
      showToast('TV Show deleted from Firestore');
    } catch (error) {
      const info = buildFirestoreErrorInfo(error, OperationType.DELETE, `tvshows/${showId}`);
      console.error('Firestore Delete TV Show Error:', JSON.stringify(info));
      showToast(formatFirebaseError(error));
    }
  };

  // Live TV Playback & Watching Now Counter
  const openLiveChannel = (channel: LiveTVChannel) => {
    if (!ensureTrialAllowsPlayback()) return;
    setActiveLiveChannelId(channel.id);
    setLiveChannels((prev) => {
      const next = prev.map((c) =>
        c.id === channel.id ? { ...c, watchingNow: (c.watchingNow || 0) + 1 } : c
      );
      try {
        localStorage.setItem(STORAGE_KEYS.LIVE_CHANNELS, JSON.stringify(next));
      } catch {}
      return next;
    });

    // Sync watchingNow increment to Firestore if allowed
    setDoc(
      doc(db, 'livetv', channel.id),
      {
        name: channel.name,
        logoUrl: channel.logoUrl,
        youtubeLiveUrl: channel.youtubeLiveUrl,
        description: channel.description || '',
        isLive: channel.isLive !== false,
        order: channel.order ?? 99,
        watchingNow: increment(1),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    ).catch(() => {});
  };

  const closeLiveChannel = () => {
    const closingId = activeLiveChannelId;
    setActiveLiveChannelId(null);
    if (closingId) {
      setLiveChannels((prev) =>
        prev.map((c) =>
          c.id === closingId ? { ...c, watchingNow: Math.max(1, (c.watchingNow || 1) - 1) } : c
        )
      );
    }
  };

  // Admin & Poster CRUD: Add, Update, Delete Live TV Channels
  const addLiveChannel = async (channelData: {
    name: string;
    logoUrl: string;
    youtubeLiveUrl: string;
    description?: string;
    watchingNow?: number;
    isLive?: boolean;
  }) => {
    if (!isAdminAuthenticated) {
      showToast('Staff sign-in required to add Live TV channels.');
      throw new Error('Staff authentication required');
    }

    const authorUid = adminAuth.currentUser?.uid || staffEmail || 'staff';
    const authorEmail = staffEmail || adminAuth.currentUser?.email?.toLowerCase() || '';
    const id = `live_${Date.now()}`;
    const newChannel: LiveTVChannel = {
      id,
      name: channelData.name.trim(),
      logoUrl: channelData.logoUrl.trim(),
      youtubeLiveUrl: channelData.youtubeLiveUrl.trim(),
      description: (channelData.description || '').trim() || `Watch ${channelData.name.trim()} live on MovieKart UG.`,
      watchingNow: Math.max(0, Number(channelData.watchingNow) || 120),
      isLive: channelData.isLive !== false,
      order: liveChannels.length + 1,
      createdAt: Date.now(),
      createdBy: authorUid,
      createdByEmail: authorEmail,
    };

    try {
      await setDoc(doc(adminAuth.currentUser ? adminDb : db, 'livetv', id), {
        ...newChannel,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdBy: authorUid,
        createdByEmail: authorEmail,
      });
      setLiveChannels((prev) => {
        const next = [...prev.filter((c) => c.id !== id), newChannel];
        try {
          localStorage.setItem(STORAGE_KEYS.LIVE_CHANNELS, JSON.stringify(next));
        } catch {}
        return next;
      });
      showToast(`Added "${newChannel.name}" to Live TV!`);
    } catch (error) {
      const info = buildFirestoreErrorInfo(error, OperationType.CREATE, `livetv/${id}`);
      console.error('Firestore Add Live TV Error:', JSON.stringify(info));
      setLiveChannels((prev) => {
        const next = [...prev, newChannel];
        try {
          localStorage.setItem(STORAGE_KEYS.LIVE_CHANNELS, JSON.stringify(next));
        } catch {}
        return next;
      });
      showToast(`Saved "${newChannel.name}" locally (check Firestore livetv rules for cloud sync).`);
    }
  };

  const updateLiveChannel = async (channel: LiveTVChannel) => {
    if (!isAdminAuthenticated) {
      showToast('Staff sign-in required to update Live TV channels.');
      throw new Error('Staff authentication required');
    }
    if (adminRole === 'Poster' && !isOwnedByCurrentStaff(channel)) {
      showToast('Posters can only edit Live TV channels they posted.');
      throw new Error('Permission denied');
    }

    const updated: LiveTVChannel = {
      ...channel,
      name: channel.name.trim(),
      logoUrl: channel.logoUrl.trim(),
      youtubeLiveUrl: channel.youtubeLiveUrl.trim(),
      description: (channel.description || '').trim(),
      watchingNow: Math.max(0, Number(channel.watchingNow) || 0),
      isLive: channel.isLive !== false,
      updatedAt: Date.now(),
    };

    try {
      await setDoc(
        doc(adminAuth.currentUser ? adminDb : db, 'livetv', channel.id),
        {
          name: updated.name,
          logoUrl: updated.logoUrl,
          youtubeLiveUrl: updated.youtubeLiveUrl,
          description: updated.description,
          watchingNow: updated.watchingNow,
          isLive: updated.isLive,
          order: updated.order ?? 99,
          isDeleted: false,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      setLiveChannels((prev) => {
        const next = prev.map((c) => (c.id === updated.id ? updated : c));
        try {
          localStorage.setItem(STORAGE_KEYS.LIVE_CHANNELS, JSON.stringify(next));
        } catch {}
        return next;
      });
      showToast(`Updated Live TV channel "${updated.name}"`);
    } catch (error) {
      const info = buildFirestoreErrorInfo(error, OperationType.UPDATE, `livetv/${channel.id}`);
      console.error('Firestore Update Live TV Error:', JSON.stringify(info));
      setLiveChannels((prev) => {
        const next = prev.map((c) => (c.id === updated.id ? updated : c));
        try {
          localStorage.setItem(STORAGE_KEYS.LIVE_CHANNELS, JSON.stringify(next));
        } catch {}
        return next;
      });
      showToast(`Updated "${updated.name}" locally.`);
    }
  };

  const deleteLiveChannel = async (channelId: string) => {
    if (!isAdminAuthenticated) {
      showToast('Staff sign-in required to delete Live TV channels.');
      return;
    }

    const target = liveChannels.find((c) => c.id === channelId);
    if (adminRole === 'Poster' && (!target || !isOwnedByCurrentStaff(target))) {
      showToast('Posters cannot delete Admin Live TV channels.');
      return;
    }

    const isDefault = DEFAULT_LIVE_CHANNELS.some((d) => d.id === channelId);
    try {
      if (isDefault) {
        await setDoc(
          doc(adminAuth.currentUser ? adminDb : db, 'livetv', channelId),
          { isDeleted: true, updatedAt: serverTimestamp() },
          { merge: true }
        );
      } else {
        await deleteDoc(doc(adminAuth.currentUser ? adminDb : db, 'livetv', channelId));
      }
    } catch (error) {
      console.warn('Firestore Delete Live TV error:', error);
    }

    setLiveChannels((prev) => {
      const next = prev.filter((c) => c.id !== channelId);
      try {
        localStorage.setItem(STORAGE_KEYS.LIVE_CHANNELS, JSON.stringify(next));
      } catch {}
      return next;
    });
    if (activeLiveChannelId === channelId) {
      setActiveLiveChannelId(null);
    }
    showToast('Live TV channel removed');
  };

  // User account management (Admin only, synced to Firestore + localStorage)
  const addUser = (userData: Omit<UserAccount, 'id'>) => {
    const now = Date.now();
    const { trialStartDate, trialEndDate } = createInitialTrialDates(now);
    const newUser: UserAccount = {
      ...userData,
      id: `u_${now}`,
      createdAt: now,
      trialStartDate: userData.trialStartDate || trialStartDate,
      trialEndDate: userData.trialEndDate || trialEndDate,
      trialStatus: userData.isPaid ? 'Paid' : userData.trialStatus || 'Free Trial',
      isPaid: Boolean(userData.isPaid),
    };
    setUsers((prev) => [newUser, ...prev]);
    setDoc(
      doc(adminAuth.currentUser ? adminDb : db, 'users', newUser.id),
      { ...newUser, createdAt: serverTimestamp(), updatedAt: serverTimestamp() },
      { merge: true }
    ).catch(() => {});
    showToast(`Created user account for ${newUser.name}`);
  };

  const updateUser = (updatedUser: UserAccount) => {
    setUsers((prev) => prev.map((u) => (u.id === updatedUser.id ? updatedUser : u)));
    if (currentUser && currentUser.id === updatedUser.id) {
      setCurrentUser(updatedUser);
      try {
        localStorage.setItem(`moviekart_ug_user_${updatedUser.id}_profile`, JSON.stringify(updatedUser));
      } catch {}
    }
    setDoc(
      doc(adminAuth.currentUser ? adminDb : db, 'users', updatedUser.id),
      {
        name: updatedUser.name,
        email: updatedUser.email,
        phone: updatedUser.phone,
        subscription: updatedUser.subscription,
        status: updatedUser.status,
        momoProvider: updatedUser.momoProvider,
        trialStartDate: updatedUser.trialStartDate || Date.now(),
        trialEndDate: updatedUser.trialEndDate || Date.now() + TRIAL_DURATION_DAYS * MS_PER_DAY,
        trialStatus: updatedUser.trialStatus || 'Free Trial',
        isPaid: Boolean(updatedUser.isPaid),
        paidAt: updatedUser.paidAt || null,
        paidUntil: updatedUser.paidUntil || null,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    ).catch(() => {});
    showToast(`Updated user: ${updatedUser.name}`);
  };

  const setUserBillingStatus = async (userId: string, status: TrialStatus) => {
    const target = users.find((u) => u.id === userId);
    if (!target) return;
    const now = Date.now();
    let updated: UserAccount;
    if (status === 'Paid') {
      const nextPaidUntil =
        target.paidUntil && target.paidUntil > now
          ? target.paidUntil
          : now + PAID_CYCLE_DAYS * MS_PER_DAY;
      updated = {
        ...target,
        isPaid: true,
        trialStatus: 'Paid',
        paidAt: now,
        paidUntil: nextPaidUntil,
        subscription: target.subscription === 'Free Pass' ? 'MovieKart VIP' : target.subscription,
        status: 'active',
      };
    } else if (status === 'Expired') {
      updated = {
        ...target,
        isPaid: false,
        trialStatus: 'Expired',
        trialEndDate: now - MS_PER_DAY,
        subscription: 'Free Pass',
      };
    } else {
      const freshDates = createInitialTrialDates(now);
      updated = {
        ...target,
        isPaid: false,
        trialStatus: 'Free Trial',
        trialStartDate: freshDates.trialStartDate,
        trialEndDate: freshDates.trialEndDate,
        subscription: 'Free Pass',
        status: 'active',
      };
    }
    updateUser(updated);
  };

  const subscribeCurrentUser = async (
    plan: 'MovieKart VIP' | 'Standard HD',
    momoProvider: 'MTN Mobile Money' | 'Airtel Money',
    momoPhone?: string
  ): Promise<{ success: boolean; error?: string }> => {
    if (!currentUser) {
      return { success: false, error: 'Please log in first.' };
    }
    const now = Date.now();
    const paidUntil = now + PAID_CYCLE_DAYS * MS_PER_DAY;
    const upgraded: UserAccount = {
      ...currentUser,
      isPaid: true,
      trialStatus: 'Paid',
      paidAt: now,
      paidUntil,
      subscription: plan,
      momoProvider,
      phone: momoPhone?.trim() ? momoPhone.trim() : currentUser.phone,
      status: 'active',
    };

    setCurrentUser(upgraded);
    setUsers((prev) => [upgraded, ...prev.filter((u) => u.id !== upgraded.id)]);
    try {
      localStorage.setItem(`moviekart_ug_user_${upgraded.id}_profile`, JSON.stringify(upgraded));
    } catch {}

    await setDoc(
      doc(db, 'users', upgraded.id),
      {
        isPaid: true,
        trialStatus: 'Paid',
        paidAt: now,
        paidUntil,
        subscription: plan,
        momoProvider,
        phone: upgraded.phone,
        status: 'active',
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    ).catch(() => {});

    setActiveTab('home');
    showToast(`Subscribed to ${plan}! Full unlimited streaming unlocked.`);
    return { success: true };
  };

  // Generate unique Voucher Codes in Admin (3 Days / 2 Weeks / 1 Month)
  const generateVouchers = async (planId: VoucherPlanId, count: number): Promise<VoucherCode[]> => {
    const plan = VOUCHER_PLANS.find((p) => p.id === planId) || VOUCHER_PLANS[0];
    const safeCount = Math.max(1, Math.min(100, Math.floor(count || 10)));
    const charset = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const existingCodes = new Set<string>(vouchers.map((v) => v.code.toUpperCase()));
    const createdList: VoucherCode[] = [];
    const now = Date.now();

    for (let i = 0; i < safeCount; i++) {
      let code = '';
      for (let attempt = 0; attempt < 50; attempt++) {
        let suffix = '';
        for (let j = 0; j < 4; j++) {
          suffix += charset.charAt(Math.floor(Math.random() * charset.length));
        }
        const candidate = `KART-${plan.codeSegment}-${suffix}`;
        if (!existingCodes.has(candidate)) {
          existingCodes.add(candidate);
          code = candidate;
          break;
        }
      }
      if (!code) continue;

      const voucherObj: VoucherCode = {
        id: code,
        code,
        planId: plan.id,
        planLabel: plan.label,
        priceUgx: plan.priceUgx,
        durationDays: plan.durationDays,
        status: 'unused',
        createdAt: now + i,
        createdBy: staffEmail || adminUser?.email || 'admin',
      };
      createdList.push(voucherObj);
    }

    const nextVouchers = [...createdList, ...vouchers];
    setVouchers(nextVouchers);
    try {
      localStorage.setItem(STORAGE_KEYS.VOUCHERS, JSON.stringify(nextVouchers));
    } catch {}

    const targetDb = adminAuth.currentUser ? adminDb : db;
    await Promise.all(
      createdList.map((v) =>
        setDoc(doc(targetDb, 'vouchers', v.code), {
          ...v,
        }).catch(() => {})
      )
    );

    showToast(`Generated ${createdList.length} ${plan.label} voucher codes!`);
    return createdList;
  };

  // Redeem Voucher Code for Viewer (saves to localStorage + Firestore, marks voucher used)
  const redeemVoucherCode = async (rawCode: string) => {
    const cleanCode = rawCode.trim().toUpperCase().replace(/\s+/g, '');
    if (!cleanCode) {
      return {
        success: false,
        error: `Code already used or invalid. Buy new code on WhatsApp ${WHATSAPP_LOCAL_NUMBER}`,
      };
    }

    let matchedVoucher: VoucherCode | undefined = vouchers.find(
      (v) => v.code.toUpperCase() === cleanCode
    );

    // Check live Firestore vouchers/{code} first so used status across devices is authoritative
    try {
      const snap = await getDoc(doc(db, 'vouchers', cleanCode));
      if (snap.exists()) {
        const d = snap.data() as Record<string, unknown>;
        const planId = (
          d.planId === '3d' || d.planId === '14d' || d.planId === '30d' ? d.planId : '30d'
        ) as VoucherPlanId;
        const cfg = VOUCHER_PLANS.find((p) => p.id === planId) || VOUCHER_PLANS[2];
        matchedVoucher = {
          id: snap.id,
          code: typeof d.code === 'string' && d.code ? d.code : snap.id,
          planId,
          planLabel:
            d.planLabel === '3 Days' || d.planLabel === '2 Weeks' || d.planLabel === '1 Month'
              ? d.planLabel
              : cfg.label,
          priceUgx: typeof d.priceUgx === 'number' ? d.priceUgx : cfg.priceUgx,
          durationDays: typeof d.durationDays === 'number' ? d.durationDays : cfg.durationDays,
          status: d.status === 'used' ? 'used' : 'unused',
          usedBy: typeof d.usedBy === 'string' ? d.usedBy : undefined,
          usedByUserId: typeof d.usedByUserId === 'string' ? d.usedByUserId : undefined,
          usedAt: parseTimestampMs(d.usedAt) || undefined,
          expiresAt: parseTimestampMs(d.expiresAt) || undefined,
          createdAt: parseTimestampMs(d.createdAt) || Date.now(),
        };
      }
    } catch {
      // Fallback to local state / cache
    }

    if (!matchedVoucher || matchedVoucher.status === 'used') {
      return {
        success: false,
        error: `Code already used or invalid. Buy new code on WhatsApp ${WHATSAPP_LOCAL_NUMBER}`,
      };
    }

    const now = Date.now();
    const existingExpiry = Math.max(
      activeVoucherSubscription?.expiresAt || 0,
      currentUser?.paidUntil || 0
    );
    const baseMs = existingExpiry > now ? existingExpiry : now;
    const expiresAt = baseMs + matchedVoucher.durationDays * MS_PER_DAY;
    const usedByLabel =
      currentUser?.name || currentUser?.phone || currentUser?.email || 'MovieKart User';
    const userId = currentUser?.id || 'guest_device';

    const usedVoucher: VoucherCode = {
      ...matchedVoucher,
      status: 'used',
      usedBy: usedByLabel,
      usedByUserId: userId,
      usedAt: now,
      expiresAt,
    };

    // Update vouchers list + localStorage immediately
    setVouchers((prev) => {
      const updated = [usedVoucher, ...prev.filter((v) => v.code !== usedVoucher.code)];
      try {
        localStorage.setItem(STORAGE_KEYS.VOUCHERS, JSON.stringify(updated));
      } catch {}
      return updated;
    });

    // Mark voucher used in Firestore
    try {
      await updateDoc(doc(db, 'vouchers', usedVoucher.code), {
        status: 'used',
        usedBy: usedByLabel,
        usedByUserId: userId,
        usedAt: now,
        expiresAt,
      });
    } catch {
      if (adminAuth.currentUser) {
        await updateDoc(doc(adminDb, 'vouchers', usedVoucher.code), {
          status: 'used',
          usedBy: usedByLabel,
          usedByUserId: userId,
          usedAt: now,
          expiresAt,
        }).catch(() => {});
      }
    }

    // Save active subscription in localStorage + Firestore
    const subRecord: ActiveVoucherSubscription = {
      code: usedVoucher.code,
      planId: usedVoucher.planId,
      planLabel: usedVoucher.planLabel,
      priceUgx: usedVoucher.priceUgx,
      durationDays: usedVoucher.durationDays,
      unlockedAt: now,
      expiresAt,
      userId,
    };
    setActiveVoucherSubscription(subRecord);
    try {
      localStorage.setItem(STORAGE_KEYS.VOUCHER_SUBSCRIPTION, JSON.stringify(subRecord));
      localStorage.setItem(
        `${STORAGE_KEYS.VOUCHER_SUBSCRIPTION}_${userId}`,
        JSON.stringify(subRecord)
      );
    } catch {}

    if (currentUser) {
      const upgraded: UserAccount = {
        ...currentUser,
        isPaid: true,
        trialStatus: 'Paid',
        paidAt: now,
        paidUntil: expiresAt,
        subscription: 'MovieKart VIP',
        activeVoucherCode: usedVoucher.code,
        activeVoucherPlan: usedVoucher.planLabel,
        status: 'active',
      };
      setCurrentUser(upgraded);
      setUsers((prev) => [upgraded, ...prev.filter((u) => u.id !== upgraded.id)]);
      try {
        localStorage.setItem(`moviekart_ug_user_${upgraded.id}_profile`, JSON.stringify(upgraded));
      } catch {}

      await setDoc(
        doc(db, 'users', upgraded.id),
        {
          isPaid: true,
          trialStatus: 'Paid',
          paidAt: now,
          paidUntil: expiresAt,
          subscription: 'MovieKart VIP',
          activeVoucherCode: usedVoucher.code,
          activeVoucherPlan: usedVoucher.planLabel,
          status: 'active',
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      ).catch(() => {});
    }

    await setDoc(
      doc(db, 'voucher_subscriptions', userId),
      {
        ...subRecord,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    ).catch(() => {});

    const expiresFormatted = formatOrdinalDate(expiresAt);
    showToast(`Unlocked until ${expiresFormatted}`);
    return {
      success: true,
      expiresAt,
      expiresFormatted,
      planLabel: usedVoucher.planLabel,
      durationDays: usedVoucher.durationDays,
      code: usedVoucher.code,
    };
  };

  const deleteUser = (userId: string) => {
    setUsers((prev) => prev.filter((u) => u.id !== userId));
    deleteDoc(doc(adminAuth.currentUser ? adminDb : db, 'users', userId)).catch(() => {});
    showToast('User account deleted');
  };

  // Helper: format join date nicely
  const formatJoinDate = (rawDate?: string) => {
    if (rawDate && rawDate !== 'Just now') return rawDate;
    return new Date().toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  };

  // Helper: derive default handle from name/email
  const deriveUsername = (name: string, email: string) => {
    const base = (name || email.split('@')[0] || 'viewer')
      .toLowerCase()
      .replace(/[^a-z0-9_]/g, '_')
      .replace(/_+/g, '_')
      .replace(/^_|_$/g, '');
    return base || 'moviefan';
  };

  // Local credential store helper (fallback for phone/offline accounts)
  const readLocalPasswords = (): Record<string, string> => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.USER_PASSWORDS);
      return saved ? JSON.parse(saved) : {};
    } catch {
      return {};
    }
  };

  const saveLocalPassword = (identifier: string, password: string) => {
    try {
      const map = readLocalPasswords();
      map[identifier.trim().toLowerCase()] = password;
      localStorage.setItem(STORAGE_KEYS.USER_PASSWORDS, JSON.stringify(map));
    } catch {}
  };

  const normalizeEmailOrPhone = (rawInput: string) => {
    const trimmed = rawInput.trim();
    const isEmail = trimmed.includes('@');
    if (isEmail) {
      const cleanEmail = trimmed.toLowerCase();
      return {
        isEmail: true,
        cleanEmail,
        firebaseEmail: cleanEmail,
        phoneDigits: '',
        formattedPhone: '',
        lookupKey: cleanEmail,
      };
    }
    let digits = trimmed.replace(/\D/g, '');
    if (digits.startsWith('0') && digits.length >= 9) {
      digits = `256${digits.slice(1)}`;
    } else if (digits.length === 9 && digits.startsWith('7')) {
      digits = `256${digits}`;
    }
    const formattedPhone = digits.startsWith('256')
      ? `+256 ${digits.slice(3, 6)} ${digits.slice(6, 9)} ${digits.slice(9)}`.trim()
      : `+${digits}`;
    return {
      isEmail: false,
      cleanEmail: '',
      firebaseEmail: `u${digits}@phone.moviekart.ug`,
      phoneDigits: digits,
      formattedPhone,
      lookupKey: `phone:${digits}`,
    };
  };

  // Hydrate Viewer Session from Firebase Auth user + Firestore users/{uid} + localStorage
  async function hydrateViewerFromFirebase(fbUser: User, explicitName?: string) {
    let localProfile: Partial<UserAccount> = {};
    try {
      const savedLocal = localStorage.getItem(`moviekart_ug_user_${fbUser.uid}_profile`);
      if (savedLocal) localProfile = JSON.parse(savedLocal);
    } catch {}

    let remoteData: Record<string, unknown> | null = null;
    try {
      const snap = await getDoc(doc(db, 'users', fbUser.uid));
      if (snap.exists()) {
        remoteData = snap.data() as Record<string, unknown>;
      }
    } catch {}

    const baseName =
      (typeof remoteData?.name === 'string' && remoteData.name) ||
      localProfile.name ||
      explicitName ||
      fbUser.displayName ||
      fbUser.email?.split('@')[0] ||
      'MovieKart Viewer';

    const rawFbEmail = fbUser.email || localProfile.email || '';
    const isSyntheticPhoneEmail = rawFbEmail.endsWith('@phone.moviekart.ug');
    const baseEmail =
      (typeof remoteData?.email === 'string' && remoteData.email) ||
      (isSyntheticPhoneEmail ? '' : rawFbEmail);

    const basePhone =
      (typeof remoteData?.phone === 'string' && remoteData.phone) ||
      localProfile.phone ||
      fbUser.phoneNumber ||
      '';

    const baseUsername =
      (typeof remoteData?.username === 'string' && remoteData.username) ||
      localProfile.username ||
      deriveUsername(baseName, baseEmail || basePhone);

    const baseAvatar =
      (typeof remoteData?.avatar === 'string' && remoteData.avatar) ||
      localProfile.avatar ||
      fbUser.photoURL ||
      '/pwa-192x192.png';

    const creationMs =
      parseTimestampMs(remoteData?.trialStartDate) ||
      parseTimestampMs(remoteData?.createdAt) ||
      localProfile.trialStartDate ||
      localProfile.createdAt ||
      (fbUser.metadata?.creationTime ? Date.parse(fbUser.metadata.creationTime) : Date.now()) ||
      Date.now();

    const defaultTrial = createInitialTrialDates(creationMs);
    const trialStartDate =
      parseTimestampMs(remoteData?.trialStartDate) ||
      localProfile.trialStartDate ||
      defaultTrial.trialStartDate;
    const trialEndDate =
      parseTimestampMs(remoteData?.trialEndDate) ||
      localProfile.trialEndDate ||
      defaultTrial.trialEndDate;

    const isPaid =
      remoteData?.isPaid === true ||
      remoteData?.trialStatus === 'Paid' ||
      localProfile.isPaid === true ||
      localProfile.trialStatus === 'Paid';

    const joinedDate =
      (typeof remoteData?.joinedDate === 'string' && remoteData.joinedDate !== 'Just now' && remoteData.joinedDate) ||
      (localProfile.joinedDate && localProfile.joinedDate !== 'Just now' ? localProfile.joinedDate : '') ||
      new Date(creationMs).toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      });

    const remoteWatchlist = Array.isArray(remoteData?.watchlist)
      ? (remoteData!.watchlist as string[])
      : undefined;
    const remoteHistory = Array.isArray(remoteData?.watchHistory)
      ? (remoteData!.watchHistory as WatchHistoryItem[])
      : undefined;

    const hydratedUser: UserAccount = {
      id: fbUser.uid,
      name: baseName,
      username: baseUsername,
      email: baseEmail,
      phone: basePhone,
      avatar: baseAvatar,
      authProvider:
        fbUser.providerData?.some((p) => p.providerId === 'google.com')
          ? 'google'
          : isSyntheticPhoneEmail
            ? 'phone'
            : 'email',
      subscription:
        (typeof remoteData?.subscription === 'string'
          ? (remoteData.subscription as UserAccount['subscription'])
          : localProfile.subscription) || (isPaid ? 'MovieKart VIP' : 'Free Pass'),
      status:
        remoteData?.status === 'suspended' || localProfile.status === 'suspended'
          ? 'suspended'
          : 'active',
      joinedDate,
      createdAt: creationMs,
      trialStartDate,
      trialEndDate,
      trialStatus: isPaid
        ? 'Paid'
        : Date.now() >= trialEndDate
          ? 'Expired'
          : 'Free Trial',
      isPaid,
      paidAt: parseTimestampMs(remoteData?.paidAt) || localProfile.paidAt,
      paidUntil:
        parseTimestampMs(remoteData?.paidUntil) ||
        parseTimestampMs(remoteData?.subscriptionEndDate) ||
        localProfile.paidUntil,
      momoProvider:
        (typeof remoteData?.momoProvider === 'string'
          ? (remoteData.momoProvider as UserAccount['momoProvider'])
          : localProfile.momoProvider) || 'MTN Mobile Money',
      storageUsedMb: localProfile.storageUsedMb || 0,
      downloadsCount: localProfile.downloadsCount || 0,
      moviesWatchedCount:
        remoteHistory?.length ??
        (typeof remoteData?.moviesWatchedCount === 'number'
          ? remoteData.moviesWatchedCount
          : localProfile.moviesWatchedCount || 0),
    };

    setUsers((prev) => {
      const others = prev.filter((u) => u.id !== hydratedUser.id);
      return [hydratedUser, ...others];
    });
    setCurrentUser(hydratedUser);
    markHasSignedUp();

    try {
      localStorage.setItem(STORAGE_KEYS.CURRENT_USER_ID, hydratedUser.id);
      localStorage.setItem(`moviekart_ug_user_${hydratedUser.id}_profile`, JSON.stringify(hydratedUser));

      if (remoteWatchlist) {
        setWatchlist(remoteWatchlist);
      } else {
        const localWL = localStorage.getItem(`moviekart_ug_user_${hydratedUser.id}_watchlist`);
        if (localWL) setWatchlist(JSON.parse(localWL));
      }

      if (remoteHistory) {
        setWatchHistory(remoteHistory);
      } else {
        const localWH = localStorage.getItem(`moviekart_ug_user_${hydratedUser.id}_watch_history`);
        if (localWH) setWatchHistory(JSON.parse(localWH));
      }

      const localDL = localStorage.getItem(`moviekart_ug_user_${hydratedUser.id}_downloads`);
      if (localDL) setDownloads(JSON.parse(localDL));

      const localCW = localStorage.getItem(`moviekart_ug_user_${hydratedUser.id}_continue_watching`);
      if (localCW) setContinueWatchingList(JSON.parse(localCW));
    } catch {}

    // Ensure initial user profile + 30-day free trial record exists in Firestore
    if (!remoteData || !remoteData.trialStartDate || !remoteData.trialEndDate) {
      setDoc(
        doc(db, 'users', hydratedUser.id),
        {
          id: hydratedUser.id,
          name: hydratedUser.name,
          username: hydratedUser.username,
          email: hydratedUser.email,
          phone: hydratedUser.phone,
          avatar: hydratedUser.avatar,
          authProvider: hydratedUser.authProvider,
          subscription: hydratedUser.subscription,
          status: hydratedUser.status,
          joinedDate: hydratedUser.joinedDate,
          createdAt: hydratedUser.createdAt,
          trialStartDate: hydratedUser.trialStartDate,
          trialEndDate: hydratedUser.trialEndDate,
          trialStatus: hydratedUser.trialStatus,
          isPaid: hydratedUser.isPaid,
          momoProvider: hydratedUser.momoProvider,
          moviesWatchedCount: hydratedUser.moviesWatchedCount || 0,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      ).catch(() => {});
    }

    return hydratedUser;
  }

  // Viewer Session & Authentication Helpers (NO fake defaults)
  const activateUserSession = (user: UserAccount) => {
    setCurrentUser(user);
    setUsers((prev) => [user, ...prev.filter((u) => u.id !== user.id)]);
    markHasSignedUp();
    try {
      localStorage.setItem(STORAGE_KEYS.CURRENT_USER_ID, user.id);
      localStorage.setItem(`moviekart_ug_user_${user.id}_profile`, JSON.stringify(user));

      const userWatchlist = localStorage.getItem(`moviekart_ug_user_${user.id}_watchlist`);
      setWatchlist(userWatchlist ? JSON.parse(userWatchlist) : []);

      const userDownloads = localStorage.getItem(`moviekart_ug_user_${user.id}_downloads`);
      setDownloads(userDownloads ? JSON.parse(userDownloads) : []);

      const userCW = localStorage.getItem(`moviekart_ug_user_${user.id}_continue_watching`);
      setContinueWatchingList(userCW ? JSON.parse(userCW) : []);

      const userWH = localStorage.getItem(`moviekart_ug_user_${user.id}_watch_history`);
      setWatchHistory(userWH ? JSON.parse(userWH) : []);

      const userSub = localStorage.getItem(`${STORAGE_KEYS.VOUCHER_SUBSCRIPTION}_${user.id}`);
      if (userSub) {
        setActiveVoucherSubscription(JSON.parse(userSub));
      } else if (user.paidUntil && user.paidUntil > Date.now()) {
        setActiveVoucherSubscription({
          code: user.activeVoucherCode || 'VIP-PASS',
          planId: '30d',
          planLabel: user.activeVoucherPlan || '1 Month',
          priceUgx: 0,
          durationDays: 30,
          unlockedAt: user.paidAt || Date.now(),
          expiresAt: user.paidUntil,
          userId: user.id,
        });
      } else {
        setActiveVoucherSubscription(null);
      }
    } catch (e) {
      console.warn('Error activating user session', e);
    }
  };

  const switchUserAccount = (user: UserAccount) => {
    activateUserSession(user);
    setActiveTab('profile');
    showToast(`Switched account to ${user.name}`);
  };

  const logoutUser = async () => {
    if (currentUser) {
      try {
        localStorage.setItem(`moviekart_ug_user_${currentUser.id}_watchlist`, JSON.stringify(watchlist));
        localStorage.setItem(`moviekart_ug_user_${currentUser.id}_downloads`, JSON.stringify(downloads));
        localStorage.setItem(
          `moviekart_ug_user_${currentUser.id}_continue_watching`,
          JSON.stringify(continueWatchingList)
        );
        localStorage.setItem(
          `moviekart_ug_user_${currentUser.id}_watch_history`,
          JSON.stringify(watchHistory)
        );
        localStorage.setItem(`moviekart_ug_user_${currentUser.id}_profile`, JSON.stringify(currentUser));
      } catch {}
    }

    try {
      if (auth.currentUser) {
        await signOut(auth);
      }
    } catch (err) {
      console.warn('Viewer signOut warning:', err);
    }

    setCurrentUser(null);
    setCurrentlyPlayingItem(null);
    setActiveLiveChannelId(null);
    setWatchlist([]);
    setWatchHistory([]);
    setDownloads([]);
    setContinueWatchingList([]);
    try {
      localStorage.removeItem(STORAGE_KEYS.CURRENT_USER_ID);
    } catch {}
    markHasSignedUp();
    setActiveTab('home');
    showToast('Logged out of MovieKart UG');
  };

  // Real Profile Editor: Saves Name, Username, and Profile Photo to localStorage + Firebase
  const updateUserProfile = async (updates: {
    name: string;
    username: string;
    avatar: string;
  }): Promise<{ success: boolean; error?: string }> => {
    if (!currentUser) {
      return { success: false, error: 'Please log in first to edit your profile.' };
    }

    const cleanName = updates.name.trim();
    if (!cleanName) {
      return { success: false, error: 'Name cannot be empty.' };
    }

    const cleanUsername = updates.username
      .trim()
      .replace(/^@+/, '')
      .replace(/\s+/g, '_')
      .toLowerCase();

    const finalAvatar = updates.avatar.trim() || currentUser.avatar || '/pwa-192x192.png';

    const updatedUser: UserAccount = {
      ...currentUser,
      name: cleanName,
      username: cleanUsername || deriveUsername(cleanName, currentUser.email),
      avatar: finalAvatar,
    };

    // 1. Update local state & localStorage immediately
    setCurrentUser(updatedUser);
    setUsers((prev) => [updatedUser, ...prev.filter((u) => u.id !== updatedUser.id)]);
    try {
      localStorage.setItem(STORAGE_KEYS.CURRENT_USER_ID, updatedUser.id);
      localStorage.setItem(`moviekart_ug_user_${updatedUser.id}_profile`, JSON.stringify(updatedUser));
    } catch (err) {
      console.warn('Failed to write profile to localStorage:', err);
    }

    // 2. Sync Firebase Auth profile if authenticated via Firebase Auth
    try {
      if (auth.currentUser && auth.currentUser.uid === updatedUser.id) {
        const photoUpdate = finalAvatar.startsWith('http') ? finalAvatar : undefined;
        await updateProfile(auth.currentUser, {
          displayName: updatedUser.name,
          ...(photoUpdate ? { photoURL: photoUpdate } : {}),
        });
      }
    } catch (err) {
      console.warn('Firebase Auth updateProfile skipped:', err);
    }

    // 3. Persist to Firestore users/{userId}
    try {
      await setDoc(
        doc(db, 'users', updatedUser.id),
        {
          id: updatedUser.id,
          name: updatedUser.name,
          username: updatedUser.username,
          email: updatedUser.email,
          phone: updatedUser.phone,
          avatar: updatedUser.avatar,
          joinedDate: updatedUser.joinedDate,
          moviesWatchedCount: watchHistory.length,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      showToast('Profile saved to MovieKart UG & Firebase!');
      return { success: true };
    } catch (error) {
      console.warn('Firestore profile sync warning (saved locally):', error);
      showToast('Profile saved locally! (Enable Firestore users rules to sync cloud)');
      return { success: true };
    }
  };

  // Unified Forced-Gate Sign Up (Full Name + Email or Phone + Password) with automatic 30-Day Free Trial
  const signUpWithEmailOrPhone = async (
    fullName: string,
    emailOrPhone: string,
    password: string
  ): Promise<{ success: boolean; error?: string }> => {
    const cleanName = fullName.trim();
    if (!cleanName || cleanName.length < 2) {
      return { success: false, error: 'Please enter your Full Name.' };
    }
    if (!emailOrPhone.trim()) {
      return { success: false, error: 'Please enter your Email or Phone number.' };
    }
    if (!password || password.length < 6) {
      return { success: false, error: 'Password must be at least 6 characters.' };
    }

    const parsed = normalizeEmailOrPhone(emailOrPhone);
    if (!parsed.isEmail && parsed.phoneDigits.length < 8) {
      return {
        success: false,
        error: 'Enter a valid email address or phone number (e.g. +256 772 123 456).',
      };
    }

    // Prevent duplicate signup in current users list
    const duplicate = users.find((u) => {
      if (parsed.isEmail) {
        return u.email && u.email.trim().toLowerCase() === parsed.cleanEmail;
      }
      const existingDigits = (u.phone || '').replace(/\D/g, '');
      return existingDigits && existingDigits === parsed.phoneDigits;
    });
    if (duplicate) {
      return {
        success: false,
        error: 'An account with this Email/Phone already exists. Please click Login.',
      };
    }

    const now = Date.now();
    const trialDates = createInitialTrialDates(now);
    const joinedDate = formatJoinDate();

    try {
      const cred = await createUserWithEmailAndPassword(auth, parsed.firebaseEmail, password);
      await updateProfile(cred.user, { displayName: cleanName }).catch(() => {});

      const newUser: UserAccount = {
        id: cred.user.uid,
        name: cleanName,
        username: deriveUsername(cleanName, parsed.cleanEmail || parsed.formattedPhone),
        email: parsed.isEmail ? parsed.cleanEmail : '',
        phone: parsed.isEmail ? '' : parsed.formattedPhone,
        avatar: '/pwa-192x192.png',
        authProvider: parsed.isEmail ? 'email' : 'phone',
        subscription: 'Free Pass',
        status: 'active',
        joinedDate,
        createdAt: now,
        trialStartDate: trialDates.trialStartDate,
        trialEndDate: trialDates.trialEndDate,
        trialStatus: 'Free Trial',
        isPaid: false,
        momoProvider: 'MTN Mobile Money',
        storageUsedMb: 0,
        downloadsCount: 0,
        moviesWatchedCount: 0,
      };

      saveLocalPassword(parsed.lookupKey, password);
      if (parsed.isEmail) saveLocalPassword(parsed.cleanEmail, password);

      await setDoc(
        doc(db, 'users', newUser.id),
        {
          ...newUser,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      ).catch(() => {});

      activateUserSession(newUser);
      setActiveTab('home');
      showToast(`Welcome, ${newUser.name}! Your 14-day Free Trial is now active.`);
      return { success: true };
    } catch (error: unknown) {
      const code = (error as { code?: string })?.code || '';
      if (code === 'auth/email-already-in-use') {
        return {
          success: false,
          error: 'An account with this Email/Phone already exists. Please switch to Login.',
        };
      }
      if (code === 'auth/weak-password') {
        return { success: false, error: 'Password must be at least 6 characters.' };
      }
      if (code === 'auth/invalid-email') {
        return { success: false, error: 'Please enter a valid Email or Phone number.' };
      }

      // Fallback: Save directly to Firestore + localStorage if Firebase Auth is unavailable
      const fallbackId = parsed.isEmail
        ? `user_${now}_${Math.random().toString(36).slice(2, 7)}`
        : `phone_${parsed.phoneDigits}`;
      const fallbackUser: UserAccount = {
        id: fallbackId,
        name: cleanName,
        username: deriveUsername(cleanName, parsed.cleanEmail || parsed.formattedPhone),
        email: parsed.isEmail ? parsed.cleanEmail : '',
        phone: parsed.isEmail ? '' : parsed.formattedPhone,
        avatar: '/pwa-192x192.png',
        authProvider: parsed.isEmail ? 'email' : 'phone',
        subscription: 'Free Pass',
        status: 'active',
        joinedDate,
        createdAt: now,
        trialStartDate: trialDates.trialStartDate,
        trialEndDate: trialDates.trialEndDate,
        trialStatus: 'Free Trial',
        isPaid: false,
        momoProvider: 'MTN Mobile Money',
        storageUsedMb: 0,
        downloadsCount: 0,
        moviesWatchedCount: 0,
      };

      saveLocalPassword(parsed.lookupKey, password);
      if (parsed.isEmail) saveLocalPassword(parsed.cleanEmail, password);

      await setDoc(
        doc(db, 'users', fallbackUser.id),
        {
          ...fallbackUser,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      ).catch(() => {});

      activateUserSession(fallbackUser);
      setActiveTab('home');
      showToast(`Welcome, ${fallbackUser.name}! Your 14-day Free Trial is now active.`);
      return { success: true };
    }
  };

  // Unified Forced-Gate Login (Email or Phone + Password)
  const loginWithEmailOrPhone = async (
    emailOrPhone: string,
    password: string
  ): Promise<{ success: boolean; error?: string }> => {
    if (!emailOrPhone.trim()) {
      return { success: false, error: 'Please enter your Email or Phone number.' };
    }
    if (!password) {
      return { success: false, error: 'Please enter your password.' };
    }

    const parsed = normalizeEmailOrPhone(emailOrPhone);
    if (!parsed.isEmail && parsed.phoneDigits.length < 8) {
      return { success: false, error: 'Please enter a valid Email or Phone number.' };
    }

    try {
      const cred = await signInWithEmailAndPassword(auth, parsed.firebaseEmail, password);
      const user = await hydrateViewerFromFirebase(cred.user);
      if (user.status === 'suspended') {
        await signOut(auth).catch(() => {});
        setCurrentUser(null);
        return {
          success: false,
          error: 'This account has been suspended. Contact MovieKart UG support on WhatsApp.',
        };
      }
      saveLocalPassword(parsed.lookupKey, password);
      setActiveTab('home');
      showToast(`Welcome back, ${user.name}!`);
      return { success: true };
    } catch (error: unknown) {
      // Fallback: check local/Firestore users list with saved local password
      const passwordMap = readLocalPasswords();
      const expectedPassword =
        passwordMap[parsed.lookupKey] ||
        (parsed.isEmail ? passwordMap[parsed.cleanEmail] : undefined);

      const matchedUser = users.find((u) => {
        if (parsed.isEmail) {
          return u.email && u.email.trim().toLowerCase() === parsed.cleanEmail;
        }
        const existingDigits = (u.phone || '').replace(/\D/g, '');
        return existingDigits && existingDigits === parsed.phoneDigits;
      });

      if (matchedUser && expectedPassword && expectedPassword === password) {
        if (matchedUser.status === 'suspended') {
          return {
            success: false,
            error: 'This account has been suspended. Contact MovieKart UG support on WhatsApp.',
          };
        }
        activateUserSession(matchedUser);
        setActiveTab('home');
        showToast(`Welcome back, ${matchedUser.name}!`);
        return { success: true };
      }

      const code = (error as { code?: string })?.code || '';
      if (
        code === 'auth/invalid-credential' ||
        code === 'auth/wrong-password' ||
        code === 'auth/user-not-found'
      ) {
        return { success: false, error: 'Invalid Email/Phone or password.' };
      }
      if (code === 'auth/too-many-requests') {
        return { success: false, error: 'Too many failed login attempts. Try again shortly.' };
      }
      return {
        success: false,
        error: 'Invalid Email/Phone or password. If you are new, click Create Account.',
      };
    }
  };

  // Real Google Sign-In via Firebase GoogleAuthProvider
  const signUpWithGoogle = async (): Promise<{ success: boolean; error?: string }> => {
    try {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      const result = await signInWithPopup(auth, provider);
      const user = await hydrateViewerFromFirebase(result.user);
      setActiveTab('home');
      showToast(`Welcome, ${user.name}!`);
      return { success: true };
    } catch (error: unknown) {
      const code = (error as { code?: string })?.code || '';
      let message = 'Google Sign-In failed. Please try Email/Phone & Password.';
      if (code === 'auth/popup-closed-by-user') {
        message = 'Google sign-in popup was closed before completing.';
      } else if (code === 'auth/popup-blocked') {
        message = 'Popup blocked by browser. Allow popups or use Email/Phone & Password.';
      } else if (code === 'auth/operation-not-allowed') {
        message = 'Google Sign-In is not enabled in Firebase Auth Console yet. Please use Email/Phone & Password.';
      } else if (code === 'auth/unauthorized-domain') {
        const host =
          typeof window !== 'undefined' ? window.location.hostname : 'moviekart-ug.quraishmino927.workers.dev';
        message = `Domain (${host}) is not in Firebase Auth Authorized Domains yet. Add moviekart-ug.quraishmino927.workers.dev in Firebase Console, or sign in with Email/Phone & Password.`;
      } else if (error instanceof Error && error.message) {
        message = error.message;
      }
      return { success: false, error: message };
    }
  };

  // Phone Sign-Up / Sign-In backed by Firestore + localStorage with 30-day free trial
  const signUpWithPhone = async (
    phoneNumber: string,
    name: string,
    momoProvider: 'MTN Mobile Money' | 'Airtel Money' = 'MTN Mobile Money'
  ): Promise<{ success: boolean; error?: string }> => {
    const cleanDigits = phoneNumber.replace(/\D/g, '');
    if (cleanDigits.length < 8) {
      return { success: false, error: 'Please enter a valid Ugandan phone number.' };
    }
    const formattedPhone = cleanDigits.startsWith('256') ? `+${cleanDigits}` : `+256 ${cleanDigits}`;
    const displayName = name.trim() || 'MovieKart Streamer';
    const docId = `phone_${cleanDigits}`;

    let existingUser = users.find((u) => u.id === docId || u.phone.replace(/\D/g, '') === cleanDigits);

    if (!existingUser) {
      try {
        const snap = await getDoc(doc(db, 'users', docId));
        if (snap.exists()) {
          const data = snap.data() as Record<string, unknown>;
          const createdMs =
            parseTimestampMs(data.trialStartDate) ||
            parseTimestampMs(data.createdAt) ||
            Date.now();
          const trialDates = createInitialTrialDates(createdMs);
          const isPaid = data.isPaid === true || data.trialStatus === 'Paid';
          existingUser = {
            id: docId,
            name: typeof data.name === 'string' ? data.name : displayName,
            username:
              typeof data.username === 'string'
                ? data.username
                : deriveUsername(displayName, ''),
            email: typeof data.email === 'string' ? data.email : '',
            phone: formattedPhone,
            avatar: typeof data.avatar === 'string' ? data.avatar : '/pwa-192x192.png',
            authProvider: 'phone',
            subscription: isPaid ? 'MovieKart VIP' : 'Free Pass',
            status: data.status === 'suspended' ? 'suspended' : 'active',
            joinedDate:
              typeof data.joinedDate === 'string' ? data.joinedDate : formatJoinDate(),
            createdAt: createdMs,
            trialStartDate: parseTimestampMs(data.trialStartDate) || trialDates.trialStartDate,
            trialEndDate: parseTimestampMs(data.trialEndDate) || trialDates.trialEndDate,
            trialStatus: isPaid ? 'Paid' : 'Free Trial',
            isPaid,
            momoProvider,
            storageUsedMb: 0,
            downloadsCount: 0,
            moviesWatchedCount:
              typeof data.moviesWatchedCount === 'number' ? data.moviesWatchedCount : 0,
          };
          if (Array.isArray(data.watchlist)) {
            localStorage.setItem(`moviekart_ug_user_${docId}_watchlist`, JSON.stringify(data.watchlist));
          }
          if (Array.isArray(data.watchHistory)) {
            localStorage.setItem(`moviekart_ug_user_${docId}_watch_history`, JSON.stringify(data.watchHistory));
          }
        }
      } catch {}
    }

    if (!existingUser) {
      const now = Date.now();
      const trialDates = createInitialTrialDates(now);
      existingUser = {
        id: docId,
        name: displayName,
        username: deriveUsername(displayName, ''),
        email: '',
        phone: formattedPhone,
        avatar: '/pwa-192x192.png',
        authProvider: 'phone',
        subscription: 'Free Pass',
        status: 'active',
        joinedDate: formatJoinDate(),
        createdAt: now,
        trialStartDate: trialDates.trialStartDate,
        trialEndDate: trialDates.trialEndDate,
        trialStatus: 'Free Trial',
        isPaid: false,
        momoProvider,
        storageUsedMb: 0,
        downloadsCount: 0,
        moviesWatchedCount: 0,
      };
      setDoc(
        doc(db, 'users', docId),
        {
          ...existingUser,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      ).catch(() => {});
    }

    activateUserSession(existingUser);
    setActiveTab('home');
    showToast(`Welcome, ${existingUser.name}! Your 14-day Free Trial is active.`);
    return { success: true };
  };

  // Real Email & Password Sign-Up with Firebase Auth + Firestore
  const signUpWithEmail = async (
    email: string,
    password: string,
    name: string,
    momoProvider: 'MTN Mobile Money' | 'Airtel Money' = 'MTN Mobile Money'
  ): Promise<{ success: boolean; error?: string }> => {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      return { success: false, error: 'Please enter a valid email address.' };
    }
    if (!password || password.length < 6) {
      return { success: false, error: 'Password must be at least 6 characters long.' };
    }

    const displayName = name.trim() || cleanEmail.split('@')[0];

    try {
      const cred = await createUserWithEmailAndPassword(auth, cleanEmail, password);
      await updateProfile(cred.user, { displayName });
      const user = await hydrateViewerFromFirebase(cred.user, displayName);
      const updatedWithMomo = { ...user, momoProvider };
      saveLocalPassword(cleanEmail, password);
      setCurrentUser(updatedWithMomo);
      localStorage.setItem(`moviekart_ug_user_${user.id}_profile`, JSON.stringify(updatedWithMomo));
      setDoc(doc(db, 'users', user.id), { momoProvider }, { merge: true }).catch(() => {});
      setActiveTab('home');
      showToast(`Account created for ${user.name}! 30-Day Free Trial started.`);
      return { success: true };
    } catch (error: unknown) {
      const code = (error as { code?: string })?.code || '';
      if (code === 'auth/email-already-in-use') {
        return { success: false, error: 'An account with this email already exists. Please switch to Login.' };
      }
      if (code === 'auth/weak-password') {
        return { success: false, error: 'Password must be at least 6 characters.' };
      }
      if (code === 'auth/invalid-email') {
        return { success: false, error: 'Please enter a valid email address.' };
      }
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unable to create account.',
      };
    }
  };

  // Real Email & Password Sign-In with Firebase Auth + Firestore restore
  const signInWithEmail = async (
    email: string,
    password: string
  ): Promise<{ success: boolean; error?: string }> => {
    return loginWithEmailOrPhone(email, password);
  };

  return (
    <MovieContext.Provider
      value={{
        contentMode,
        setContentMode,
        movies,
        moviesLoading,
        firestoreError,
        tvShows,
        tvShowsLoading,
        musicVideos,
        musicVideosLoading,
        premieres,
        premieresLoading,
        remindedPremiereIds,
        liveChannels,
        activeLiveChannel,
        users,
        currentUser,
        currentUserTrialInfo,
        hasSignedUpBefore,
        isAuthenticated,
        watchlist,
        downloads,
        deviceStorage,
        continueWatchingList,
        watchHistory,
        offlineMode,
        downloadsEnabled,
        setDownloadsEnabled,
        activeTab,
        selectedGenre,
        selectedVJ,
        searchQuery,
        selectedMovieForDetails,
        selectedShowForDetails,
        currentlyPlayingItem,
        selectedVJTrack,
        adminUser,
        adminAuthLoading,
        isAdminAuthenticated,
        isAdminDeviceUnlocked,
        hasActiveSubscription,
        activeVoucherSubscription,
        vouchers,
        adminRole,
        staffEmail,
        teamMembers,
        toastMessage,
        setActiveTab,
        setSelectedGenre,
        setSelectedVJ,
        setSearchQuery,
        toggleWatchlist,
        isInWatchlist,
        startDownload,
        pauseDownload,
        resumeDownload,
        deleteDownload,
        deleteBadDownloads,
        clearAllDownloads,
        getDownloadStatus,
        refreshDeviceStorage,
        playOfflineDownload,
        updateWatchProgress,
        removeFromContinueWatching,
        clearContinueWatching,
        resumeContinueWatching,
        removeFromWatchHistory,
        clearWatchHistory,
        playMovie,
        playTrailer,
        playEpisode,
        playMusicVideo,
        toggleLikeMusicVideo,
        isMusicVideoLiked,
        playPremiere,
        togglePremiereReminder,
        isPremiereReminded,
        closePlayer,
        openMovieDetails,
        closeMovieDetails,
        openShowDetails,
        closeShowDetails,
        rateMovie,
        rateTVShow,
        getUserRating,
        setOfflineMode,
        setCurrentUser,
        signUpWithEmailOrPhone,
        loginWithEmailOrPhone,
        signUpWithGoogle,
        signUpWithPhone,
        signUpWithEmail,
        signInWithEmail,
        updateUserProfile,
        subscribeCurrentUser,
        setUserBillingStatus,
        generateVouchers,
        redeemVoucherCode,
        logoutUser,
        switchUserAccount,
        loginAdminWithEmail,
        logoutAdmin,
        loginPosterWithEmail,
        logoutPoster,
        inviteTeamMember,
        removeTeamMember,
        isOwnedByCurrentStaff,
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
        openLiveChannel,
        closeLiveChannel,
        addLiveChannel,
        updateLiveChannel,
        deleteLiveChannel,
        addUser,
        updateUser,
        deleteUser,
        showToast,
      }}
    >
      {children}
    </MovieContext.Provider>
  );
};

export const useMovieContext = () => {
  const context = useContext(MovieContext);
  if (!context) {
    throw new Error('useMovieContext must be used within a MovieProvider');
  }
  return context;
};
