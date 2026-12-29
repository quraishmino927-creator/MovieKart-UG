export type Genre =
  | 'All'
  | 'Action'
  | 'Drama'
  | 'Sci-Fi'
  | 'Comedy'
  | 'Ugandan Hits'
  | 'Thriller'
  | 'Animation';

export type MovieLanguage = 'VJ Luganda' | 'English Original';

export type EnglishGenre =
  | 'Action'
  | 'Comedy'
  | 'Drama/Romance'
  | 'Horror/Thriller'
  | 'Family/Animation'
  | 'Sci-Fi/Adventure';

export const ENGLISH_GENRE_ROWS: ReadonlyArray<{
  value: EnglishGenre;
  label: string;
  shortLabel: string;
}> = [
  { value: 'Action', label: 'English - Action', shortLabel: 'Action' },
  { value: 'Comedy', label: 'English - Comedy', shortLabel: 'Comedy' },
  { value: 'Drama/Romance', label: 'English - Drama / Romance', shortLabel: 'Drama' },
  { value: 'Horror/Thriller', label: 'English - Horror / Thriller', shortLabel: 'Horror' },
  { value: 'Family/Animation', label: 'English - Family / Animation', shortLabel: 'Family' },
  { value: 'Sci-Fi/Adventure', label: 'English - Sci-Fi / Adventure', shortLabel: 'Sci-Fi' },
];

export const TV_SHOW_GENRE_ROWS: ReadonlyArray<{
  value: EnglishGenre;
  label: string;
  shortLabel: string;
}> = [
  { value: 'Action', label: 'TV Shows - Action', shortLabel: 'Action' },
  { value: 'Comedy', label: 'TV Shows - Comedy', shortLabel: 'Comedy' },
  { value: 'Drama/Romance', label: 'TV Shows - Drama / Romance', shortLabel: 'Drama' },
  { value: 'Horror/Thriller', label: 'TV Shows - Horror / Thriller', shortLabel: 'Horror' },
  { value: 'Family/Animation', label: 'TV Shows - Family / Animation', shortLabel: 'Family' },
  { value: 'Sci-Fi/Adventure', label: 'TV Shows - Sci-Fi / Adventure', shortLabel: 'Sci-Fi' },
];

export const ENGLISH_TV_GENRE_ROWS: ReadonlyArray<{
  value: EnglishGenre;
  label: string;
  shortLabel: string;
}> = [
  { value: 'Action', label: 'English TV - Action', shortLabel: 'Action' },
  { value: 'Comedy', label: 'English TV - Comedy', shortLabel: 'Comedy' },
  { value: 'Drama/Romance', label: 'English TV - Drama / Romance', shortLabel: 'Drama' },
  { value: 'Horror/Thriller', label: 'English TV - Horror / Thriller', shortLabel: 'Horror' },
  { value: 'Family/Animation', label: 'English TV - Family / Animation', shortLabel: 'Family' },
  { value: 'Sci-Fi/Adventure', label: 'English TV - Sci-Fi / Adventure', shortLabel: 'Sci-Fi' },
];

export const VJ_TV_GENRE_ROWS: ReadonlyArray<{
  value: EnglishGenre;
  label: string;
  shortLabel: string;
}> = [
  { value: 'Action', label: 'VJ TV - Action', shortLabel: 'Action' },
  { value: 'Comedy', label: 'VJ TV - Comedy', shortLabel: 'Comedy' },
  { value: 'Drama/Romance', label: 'VJ TV - Drama / Romance', shortLabel: 'Drama' },
  { value: 'Horror/Thriller', label: 'VJ TV - Horror / Thriller', shortLabel: 'Horror' },
  { value: 'Family/Animation', label: 'VJ TV - Family / Animation', shortLabel: 'Family' },
  { value: 'Sci-Fi/Adventure', label: 'VJ TV - Sci-Fi / Adventure', shortLabel: 'Sci-Fi' },
];

export type MovieQuickFilter = 'all' | 'premiere_free' | 'english' | 'english_tv' | 'vj';
export type EnglishShortGenreFilter =
  | 'All'
  | 'Action'
  | 'Comedy'
  | 'Drama'
  | 'Horror'
  | 'Family'
  | 'Sci-Fi';

export const NAMED_VJS = [
  'VJ Ice P',
  'VJ Emmy',
  'VJ Junior',
  'VJ Kevo',
  'VJ Uncle T',
  'VJ Ulio',
  'VJ Soul',
  'VJ Jingo',
  'VJ Tonny',
  'VJ Neil',
  'VJ Nelly',
  'VJ HD',
  'VJ Sammy',
  'VJ Shield',
  'VJ Banks',
  'VJ IVO',
  'VJ Little T',
] as const;

export const VJ_FILTER_OPTIONS = [
  'All VJs',
  ...NAMED_VJS,
  'Other VJs',
] as const;

export type VJFilter = (typeof VJ_FILTER_OPTIONS)[number];

export const MUSIC_VIDEO_CATEGORIES = [
  'Ugandan',
  'Gospel',
  'Afrobeat',
  'Zouk',
  'Hip Hop',
  'Oldies',
  'Comedy Music',
] as const;

export const MUSIC_CATEGORIES = ['All', ...MUSIC_VIDEO_CATEGORIES] as const;

export type MusicCategory = (typeof MUSIC_VIDEO_CATEGORIES)[number];
export type MusicCategoryFilter = (typeof MUSIC_CATEGORIES)[number];

export interface MusicVideo {
  id: string;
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
  viewsCount: number;
  likesCount: number;
  likedByUsers?: Record<string, boolean>;
  createdAt?: number;
  createdBy?: string;
  createdByEmail?: string;
}

export type PremiereStatus = 'live' | 'upcoming' | 'past';
export type PremiereStatusMode = 'auto' | PremiereStatus;

export interface Premiere {
  id: string;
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
  startTime: number; // Unix timestamp (ms)
  statusOverride?: PremiereStatusMode;
  isFree: true;
  viewsCount?: number;
  reminderCount?: number;
  createdAt?: number;
  createdBy?: string;
  createdByEmail?: string;
}

export type ContentMode = 'movies' | 'tvshows' | 'livetv' | 'music' | 'premieres';

export type TrialStatus = 'Free Trial' | 'Paid' | 'Expired';

export type VoucherPlanId = '3d' | '14d' | '30d';

export interface VoucherPlanConfig {
  id: VoucherPlanId;
  label: '3 Days' | '2 Weeks' | '1 Month';
  priceUgx: number;
  durationDays: number;
  codeSegment: '3D' | '14D' | '30D';
}

export const VOUCHER_PLANS: VoucherPlanConfig[] = [
  { id: '3d', label: '3 Days', priceUgx: 2000, durationDays: 3, codeSegment: '3D' },
  { id: '14d', label: '2 Weeks', priceUgx: 6000, durationDays: 14, codeSegment: '14D' },
  { id: '30d', label: '1 Month', priceUgx: 10000, durationDays: 30, codeSegment: '30D' },
];

export interface VoucherCode {
  id: string;
  code: string;
  planId: VoucherPlanId;
  planLabel: '3 Days' | '2 Weeks' | '1 Month';
  priceUgx: number;
  durationDays: number;
  status: 'unused' | 'used';
  usedBy?: string;
  usedByUserId?: string;
  usedAt?: number;
  expiresAt?: number;
  createdAt: number;
  createdBy?: string;
}

export interface ActiveVoucherSubscription {
  code: string;
  planId: VoucherPlanId;
  planLabel: string;
  priceUgx: number;
  durationDays: number;
  unlockedAt: number;
  expiresAt: number;
  userId?: string;
}

export type TeamRole = 'Admin' | 'Poster';

export interface TeamMember {
  id: string;
  email: string;
  role: TeamRole;
  password?: string;
  invitedBy?: string;
  createdAt?: number;
  status?: 'active' | 'removed';
}

export interface LiveTVChannel {
  id: string;
  name: string;
  logoUrl: string;
  youtubeLiveUrl: string;
  description?: string;
  watchingNow: number;
  isLive?: boolean;
  isDeleted?: boolean;
  order?: number;
  createdAt?: number;
  updatedAt?: number;
  createdBy?: string;
  createdByEmail?: string;
}

export interface VJTrack {
  id: string;
  name: string; // e.g., 'VJ Junior', 'VJ Emmy', 'VJ Jingo', 'Original English'
  language: string; // 'Luganda', 'English', 'Swahili'
  isDefault?: boolean;
  commentaryQuotes: string[];
}

export interface QualityLinksMap {
  '480p'?: string;
  '720p'?: string;
  '1080p'?: string;
}

export interface Movie {
  id: string;
  slug?: string;
  title: string;
  genre: Genre;
  year: number;
  duration: string;
  rating: number; // e.g. 8.7
  ageRating: '13+' | '16+' | '18+' | 'PG';
  quality: '4K UHD' | '1080p FHD' | '720p HD';
  poster?: string;
  posterUrl: string;
  backdropUrl: string;
  description?: string;
  synopsis: string;
  director: string;
  cast: string[];
  videoUrl: string;
  qualities?: QualityLinksMap;
  link480p?: string;
  link720p?: string;
  link1080p?: string;
  downloadMkvUrl?: string;
  downloadLink480p?: string;
  downloadLink720p?: string;
  downloadLink1080p?: string;
  backupVideoUrl?: string;
  trailerUrl?: string;
  fileSizeMb: number;
  isTrending?: boolean;
  isFeatured?: boolean;
  isUgandanExclusive?: boolean;
  showInBanner?: boolean;
  language?: MovieLanguage;
  englishGenre?: EnglishGenre;
  vjName?: string;
  vjTracks: VJTrack[];
  viewsCount?: number;
  rating5?: number; // 5-star scale average rating (real user ratings only, 0 when unrated)
  ratingsCount?: number; // total real ratings submitted
  ratingsByUser?: Record<string, number>; // real 1-5 ratings keyed by user id
  userRating?: number; // rating submitted by current user (1 - 5)
  createdAt?: number;
  createdBy?: string;
  createdByEmail?: string;
}

export interface Episode {
  id: string;
  episodeNumber: number;
  manualEpisodeNumber?: number;
  sourceFilename?: string;
  title: string;
  duration: string;
  thumbnailUrl: string;
  videoUrl: string;
  qualities?: QualityLinksMap;
  link480p?: string;
  link720p?: string;
  link1080p?: string;
  downloadMkvUrl?: string;
  downloadLink480p?: string;
  downloadLink720p?: string;
  downloadLink1080p?: string;
  backupVideoUrl?: string;
  synopsis: string;
  fileSizeMb: number;
}

export interface Season {
  seasonNumber: number;
  title: string; // e.g. "Season 1"
  episodes: Episode[];
}

export interface TVShow {
  id: string;
  title: string;
  genre: Genre;
  year: number;
  rating: number;
  ageRating: '13+' | '16+' | '18+' | 'PG';
  quality: '4K UHD' | '1080p FHD' | '720p HD';
  poster?: string;
  posterUrl: string;
  backdropUrl: string;
  description?: string;
  synopsis: string;
  creator: string;
  cast: string[];
  isTrending?: boolean;
  isFeatured?: boolean;
  isUgandanExclusive?: boolean;
  language?: MovieLanguage;
  englishGenre?: EnglishGenre;
  vjName?: string;
  vjTracks: VJTrack[];
  seasonsCount?: number;
  seasons: Season[];
  hasEpisodeChunks?: boolean;
  totalEpisodesCount?: number;
  trailerUrl?: string;
  viewsCount?: number;
  rating5?: number;
  ratingsCount?: number;
  ratingsByUser?: Record<string, number>;
  userRating?: number;
  createdAt?: number;
  createdBy?: string;
  createdByEmail?: string;
}

export interface MovieComment {
  id: string;
  mediaId: string;
  mediaType: 'movie' | 'tvshow';
  userId: string;
  userName: string;
  userAvatar: string;
  text: string;
  createdAt: number;
}

export interface PlayableItem {
  id: string;
  movieId?: string;
  showId?: string;
  title: string;
  subTitle?: string; // e.g., "Season 1, Ep 2: Old Taxi Park Trap"
  showTitle?: string;
  seasonNumber?: number;
  episodeNumber?: number;
  videoUrl: string;
  qualities?: QualityLinksMap;
  link480p?: string;
  link720p?: string;
  link1080p?: string;
  downloadMkvUrl?: string;
  downloadLink480p?: string;
  downloadLink720p?: string;
  downloadLink1080p?: string;
  backupVideoUrl?: string;
  posterUrl: string;
  backdropUrl?: string;
  year?: number;
  quality?: string;
  vjTracks?: VJTrack[];
  fileSizeMb?: number;
  durationSeconds?: number;
  isTrailer?: boolean;
  isMusicVideo?: boolean;
  musicVideoId?: string;
  artist?: string;
  musicCategory?: MusicCategory;
  isPremiere?: boolean;
  premiereId?: string;
  premiereStatus?: PremiereStatus;
  description?: string;
  duration?: string;
  offlineOnly?: boolean;
  startTime?: number; // timestamp in seconds to resume playback from
}

export interface ContinueWatchingItem {
  id: string; // unique item id (e.g. movieId 'm3' or episodeId 'tv1_s1_e2')
  itemId: string; // underlying movie or episode id
  type: 'movie' | 'episode';
  title: string;
  showTitle?: string;
  seasonNumber?: number;
  episodeNumber?: number;
  thumbnailUrl: string;
  backdropUrl?: string;
  videoUrl: string;
  genre: string;
  durationString: string;
  currentTime: number;
  duration: number;
  progressPercentage: number; // 0 - 100
  lastWatchedAt: number;
  vjTrackName?: string;
  vjTrackId?: string;
}

export interface DownloadItem {
  movieId: string;
  movieTitle: string;
  genre: string;
  posterUrl: string;
  videoUrl: string;
  quality: string;
  fileSizeMb: number;
  fileSizeBytes?: number;
  durationSeconds?: number;
  downloadedBytes?: number;
  totalBytes?: number;
  mimeType?: string;
  fileName?: string;
  hasLocalBlob?: boolean;
  savedToGallery?: boolean;
  errorMessage?: string;
  progress: number; // 0 - 100
  status: 'downloading' | 'completed' | 'paused' | 'error';
  speedMbps: number;
  downloadedAt?: string;
  isEpisode?: boolean;
  episodeTitle?: string;
}

export interface WatchHistoryItem {
  id: string;
  itemId: string;
  type: 'movie' | 'episode';
  title: string;
  showTitle?: string;
  seasonNumber?: number;
  episodeNumber?: number;
  posterUrl: string;
  videoUrl: string;
  genre?: string;
  duration?: string;
  year?: number;
  watchedAt: number;
}

export interface UserAccount {
  id: string;
  name: string;
  username?: string;
  email: string;
  phone: string;
  avatar: string;
  authProvider?: 'google' | 'phone' | 'email';
  subscription: 'MovieKart VIP' | 'Standard HD' | 'Free Pass';
  status: 'active' | 'suspended';
  joinedDate: string;
  createdAt?: number;
  trialStartDate?: number;
  trialEndDate?: number;
  trialStatus?: TrialStatus;
  isPaid?: boolean;
  paidAt?: number;
  paidUntil?: number;
  activeVoucherCode?: string;
  activeVoucherPlan?: string;
  momoProvider: 'MTN Mobile Money' | 'Airtel Money';
  storageUsedMb: number;
  downloadsCount: number;
  moviesWatchedCount?: number;
}

export type ActiveTab =
  | 'home'
  | 'livetv'
  | 'music'
  | 'premieres'
  | 'search'
  | 'watchlist'
  | 'downloads'
  | 'profile'
  | 'admin'
  | 'poster';
