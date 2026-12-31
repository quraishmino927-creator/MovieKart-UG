import React, { useState } from 'react';
import { MovieProvider, useMovieContext } from './context/MovieContext';
import { AuthScreen } from './components/AuthScreen';
import { Header } from './components/Header';
import { HeroCarousel } from './components/HeroCarousel';
import { ContinueWatchingRow } from './components/ContinueWatchingRow';
import { CategoryBar } from './components/CategoryBar';
import { MovieGrid } from './components/MovieGrid';
import { MovieDetailsModal } from './components/MovieDetailsModal';
import { TVShowDetailsModal } from './components/TVShowDetailsModal';
import { TVShowsSection } from './components/TVShowsSection';
import { LiveTVSection } from './components/LiveTVSection';
import { MusicVideosSection } from './components/MusicVideosSection';
import { PremieresSection } from './components/PremieresSection';
import {
  EnglishMoviesSection,
  isEnglishOriginalMovie,
  movieMatchesEnglishShortGenre,
} from './components/EnglishMoviesSection';
import {
  EnglishTVShowsSection,
  isEnglishOriginalTVShow,
  tvShowMatchesEnglishShortGenre,
} from './components/EnglishTVShowsSection';
import { TVShowCard } from './components/TVShowCard';
import { VideoPlayerModal } from './components/VideoPlayerModal';
import { SearchView } from './components/SearchView';
import { WatchlistView } from './components/WatchlistView';
import { DownloadsView } from './components/DownloadsView';
import { ProfileView } from './components/ProfileView';
import { AdminDashboard } from './components/AdminDashboard';
import { BottomNavBar } from './components/BottomNavBar';
import { OfflineIndicator } from './components/PWAInstallButton';
import { WhatsAppSupportButton } from './components/WhatsAppSupportButton';
import { SubscriptionLockedModal } from './components/SubscriptionLockedModal';
import { WifiOff, Film, Loader2, AlertCircle, Ticket, MessageCircle } from 'lucide-react';
import {
  EnglishShortGenreFilter,
  Movie,
  MovieQuickFilter,
  NAMED_VJS,
  VJFilter,
} from './types';
import {
  WHATSAPP_DISPLAY_NUMBER,
  WHATSAPP_LOCAL_NUMBER,
  WHATSAPP_URL,
} from './lib/whatsapp';

const normalizeLabel = (val: string) => val.trim().toLowerCase().replace(/\s+/g, ' ');

function movieMatchesSelectedVJ(movie: Movie, selectedVJ: VJFilter): boolean {
  if (selectedVJ === 'All VJs') return true;

  const trackNames = (movie.vjTracks || []).map((t) => normalizeLabel(t.name)).filter(Boolean);
  const explicitVj = movie.vjName ? normalizeLabel(movie.vjName) : '';
  const searchableText = normalizeLabel(`${movie.title || ''} ${movie.description || ''}`);

  const matchesNamedVJ = (vjLabel: string): boolean => {
    const target = normalizeLabel(vjLabel);
    if (trackNames.some((n) => n === target || n.includes(target))) return true;
    if (explicitVj && (explicitVj === target || explicitVj.includes(target))) return true;
    if (searchableText.includes(target)) return true;
    return false;
  };

  if (selectedVJ === 'Other VJs') {
    return !NAMED_VJS.some((known) => matchesNamedVJ(known));
  }

  return matchesNamedVJ(selectedVJ);
}

const MainContent: React.FC = () => {
  const {
    currentUser,
    contentMode,
    activeTab,
    selectedGenre,
    setSelectedGenre,
    selectedVJ,
    setSelectedVJ,
    movies,
    moviesLoading,
    tvShows,
    firestoreError,
    offlineMode,
    toastMessage,
    currentlyPlayingItem,
    hasActiveSubscription
  } = useMovieContext();

  const [filterVJOnly, setFilterVJOnly] = useState(false);
  const [quickFilter, setQuickFilter] = useState<MovieQuickFilter>('all');
  const [englishGenreFilter, setEnglishGenreFilter] = useState<EnglishShortGenreFilter>('All');
  const [showSubscriptionLockedModal, setShowSubscriptionLockedModal] = useState(false);

  // Admin route (/admin): only accessible by typing /admin at the end of the URL
  if (activeTab === 'admin') {
    return (
      <div className="min-h-screen bg-[#070709] text-gray-100 flex flex-col font-['Plus_Jakarta_Sans']">
        <Header />
        <main className="flex-1">
          <AdminDashboard />
        </main>
        {toastMessage && (
          <div className="fixed top-20 right-4 sm:right-8 z-50 animate-bounce duration-200">
            <div className="bg-[#181824] border border-red-500/50 text-white px-4 py-2.5 rounded-2xl shadow-2xl flex items-center gap-2.5 text-xs sm:text-sm font-semibold backdrop-blur-md">
              <span className="w-2 h-2 rounded-full bg-red-500 animate-ping" />
              <span>{toastMessage}</span>
            </div>
          </div>
        )}
        <VideoPlayerModal />
      </div>
    );
  }

  // Dedicated Poster Portal route (/poster): ONLY Poster Login / Poster Dashboard — NO viewer movies or nav
  if (activeTab === 'poster') {
    return (
      <div className="min-h-screen bg-[#070709] text-gray-100 flex flex-col font-['Plus_Jakarta_Sans']">
        <main className="flex-1">
          <AdminDashboard portalMode="poster" />
        </main>
        {toastMessage && (
          <div className="fixed top-6 right-4 sm:right-8 z-50">
            <div className="bg-[#181824] border border-red-500/50 text-white px-4 py-2.5 rounded-2xl shadow-2xl flex items-center gap-2.5 text-xs sm:text-sm font-semibold backdrop-blur-md">
              <span className="w-2 h-2 rounded-full bg-red-500 animate-ping" />
              <span>{toastMessage}</span>
            </div>
          </div>
        )}
        <VideoPlayerModal />
      </div>
    );
  }

  // 0. FREE PREMIERES ACCESS: ALL Premieres are 100% FREE with NO login, NO payment, NO subscription required.
  if (!currentUser && activeTab === 'premieres') {
    return (
      <div className="min-h-screen bg-[#070709] text-gray-100 flex flex-col font-['Plus_Jakarta_Sans'] pb-12">
        {!currentlyPlayingItem && <Header />}
        <main className="flex-1">
          <PremieresSection />
        </main>
        {!currentlyPlayingItem && (
          <footer className="border-t border-white/5 bg-[#0a0a0f] mt-10">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-gray-400">
              <div className="text-center sm:text-left">
                <p className="font-bold text-white font-['Outfit']">
                  Movie<span className="text-[#E50914]">Kart</span> UG
                </p>
                <p className="text-[11px] text-gray-500 mt-0.5">
                  All Premieres are 100% FREE · Help &amp; Support:{' '}
                  <span className="text-[#25D366] font-semibold">{WHATSAPP_DISPLAY_NUMBER}</span>
                </p>
              </div>
              <a
                href={WHATSAPP_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-black font-extrabold text-xs shadow-md transition-all active:scale-95"
              >
                <span>WhatsApp Support: {WHATSAPP_DISPLAY_NUMBER}</span>
              </a>
            </div>
          </footer>
        )}
        {toastMessage && (
          <div className="fixed top-20 right-4 sm:right-8 z-50">
            <div className="bg-[#181824] border border-red-500/50 text-white px-4 py-2.5 rounded-2xl shadow-2xl flex items-center gap-2.5 text-xs sm:text-sm font-semibold backdrop-blur-md">
              <span>{toastMessage}</span>
            </div>
          </div>
        )}
        <VideoPlayerModal />
      </div>
    );
  }

  // 1. FORCE SIGN UP / LOGIN GATE: Block ALL online browsing until signed in,
  //    EXCEPT Premieres (always 100% FREE, no login) and offline downloads.
  const isDeviceOffline = typeof navigator !== 'undefined' && !navigator.onLine;
  if (!currentUser && !isDeviceOffline) {
    return (
      <>
        <AuthScreen isForcedGate={true} />
        {toastMessage && (
          <div className="fixed top-6 right-4 sm:right-8 z-50">
            <div className="bg-[#181824] border border-red-500/50 text-white px-4 py-2.5 rounded-2xl shadow-2xl flex items-center gap-2.5 text-xs sm:text-sm font-semibold backdrop-blur-md">
              <span className="w-2 h-2 rounded-full bg-red-500 animate-ping" />
              <span>{toastMessage}</span>
            </div>
          </div>
        )}
      </>
    );
  }

  if (!currentUser && isDeviceOffline) {
    return (
      <div className="min-h-screen bg-[#070709] text-gray-100 flex flex-col font-['Plus_Jakarta_Sans'] pb-24">
        {!currentlyPlayingItem && (
          <Header onLockedSubscribeClick={() => setShowSubscriptionLockedModal(true)} />
        )}
        {!currentlyPlayingItem && (
          <div className="bg-amber-500/20 border-b border-amber-500/40 px-4 py-2 text-center text-xs text-amber-200 font-semibold flex items-center justify-center gap-2">
            <WifiOff className="w-4 h-4 text-amber-400" />
            <span>You are offline — Play your downloaded movies below without internet.</span>
          </div>
        )}
        <main className="flex-1">
          <DownloadsView />
        </main>
        {!currentlyPlayingItem && <BottomNavBar />}
        <VideoPlayerModal />
      </div>
    );
  }

  // Filtered lists for Movies Home sections (all sourced LIVE from Firestore)
  const trendingMovies = movies.filter((m) => m.isTrending);
  const ugandanMovies = movies.filter((m) => m.genre === 'Ugandan Hits' || m.isUgandanExclusive);
  const actionMovies = movies.filter((m) => m.genre === 'Action');
  const sciFiMovies = movies.filter((m) => m.genre === 'Sci-Fi');
  const comedyMovies = movies.filter((m) => m.genre === 'Comedy');
  const dramaMovies = movies.filter((m) => m.genre === 'Drama');
  const thrillerMovies = movies.filter((m) => m.genre === 'Thriller');

  // Currently filtered view when a specific genre, VJ toggle, Browse-by-VJ chip, or new quick filter pill is active
  const isFilteredView =
    selectedGenre !== 'All' ||
    filterVJOnly ||
    selectedVJ !== 'All VJs' ||
    quickFilter !== 'all' ||
    englishGenreFilter !== 'All';
  const activeGenreMovies = movies.filter((m) => {
    const matchesGenre = selectedGenre === 'All' || m.genre === selectedGenre;
    const matchesVJToggle = !filterVJOnly || (m.vjTracks && m.vjTracks.length > 0);
    const matchesSelectedVJ = movieMatchesSelectedVJ(m, selectedVJ);
    const matchesQuick =
      quickFilter === 'all' ||
      quickFilter === 'premiere_free' ||
      (quickFilter === 'english' && isEnglishOriginalMovie(m)) ||
      (quickFilter === 'vj' && !isEnglishOriginalMovie(m));
    const matchesEnglishGenre = movieMatchesEnglishShortGenre(m, englishGenreFilter);
    return (
      matchesGenre &&
      matchesVJToggle &&
      matchesSelectedVJ &&
      matchesQuick &&
      matchesEnglishGenre
    );
  });

  const activeEnglishTVShows = tvShows.filter((s) => {
    if (!isEnglishOriginalTVShow(s)) return false;
    return tvShowMatchesEnglishShortGenre(s, englishGenreFilter);
  });

  const filteredTitle =
    quickFilter === 'english_tv'
      ? englishGenreFilter !== 'All'
        ? `English TV Shows · ${englishGenreFilter}`
        : 'English TV Shows - Series in English'
      : quickFilter === 'english'
        ? englishGenreFilter !== 'All'
          ? `English Movies · ${englishGenreFilter}`
          : 'English Movies - Original Hollywood'
        : quickFilter === 'vj'
          ? englishGenreFilter !== 'All'
            ? `VJ Movies · ${englishGenreFilter}`
            : 'VJ Luganda Movies'
          : englishGenreFilter !== 'All'
            ? `${englishGenreFilter} Movies`
            : selectedVJ !== 'All VJs' && selectedGenre !== 'All'
              ? `${selectedVJ} · ${selectedGenre} Films`
              : selectedVJ !== 'All VJs'
                ? `${selectedVJ} Movies`
                : selectedGenre === 'All'
                  ? 'VJ Translated Films'
                  : `${selectedGenre} Films`;

  const filteredEmptyMessage =
    quickFilter === 'english_tv'
      ? 'No English Original TV Shows found in this genre yet.'
      : quickFilter === 'english'
        ? 'No English Original movies found in this genre yet.'
        : quickFilter === 'vj'
          ? 'No VJ Luganda movies found matching this filter.'
          : selectedVJ !== 'All VJs'
            ? `No movies found for ${selectedVJ} yet. Try selecting All VJs or another VJ.`
            : 'No movies found in this category.';

  return (
    <div className="min-h-screen bg-[#070709] text-gray-100 flex flex-col font-['Plus_Jakarta_Sans'] pb-24">
      {/* Top Header with Movies / TV Shows Toggle & Locked Subscribe Button (hidden during playback and on Premieres) */}
      {!currentlyPlayingItem && (
        <Header
          onLockedSubscribeClick={
            activeTab === 'premieres' ? undefined : () => setShowSubscriptionLockedModal(true)
          }
        />
      )}

      {/* Offline Mode Banner */}
      {offlineMode && (
        <div className="bg-amber-500/20 border-b border-amber-500/40 px-4 py-2 text-center text-xs text-amber-200 font-semibold flex items-center justify-center gap-2">
          <WifiOff className="w-4 h-4 text-amber-400" />
          <span>Offline Mode is ON — Showing downloaded content ready to stream without internet data.</span>
        </div>
      )}

      {/* Subscription / Voucher Banner (shown ONLY when not subscribed and not Admin device) */}
      {!hasActiveSubscription && !currentlyPlayingItem && activeTab !== 'premieres' && (
        <div className="bg-gradient-to-r from-[#1a0b0d] via-[#14141c] to-[#0b1a11] border-b border-white/10 px-3 sm:px-6 py-2.5">
          <div className="max-w-7xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 text-gray-100 font-semibold">
              <Ticket className="w-4 h-4 text-[#E50914] shrink-0" />
              <span>
                Subscribe - <strong className="text-white">3 Days 2,000</strong> |{' '}
                <strong className="text-white">2 Weeks 6,000</strong> |{' '}
                <strong className="text-white">1 Month 10,000</strong> - Enter Voucher Code
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setShowSubscriptionLockedModal(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#E50914] hover:bg-red-700 text-white font-extrabold text-[11px] sm:text-xs shadow transition-all cursor-pointer active:scale-95"
              >
                <Ticket className="w-3.5 h-3.5" />
                <span>Enter Voucher Code</span>
              </button>
              <a
                href={WHATSAPP_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#25D366] hover:bg-[#1ebe5d] text-black font-extrabold text-[11px] sm:text-xs shadow transition-all active:scale-95"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                <span>WhatsApp: {WHATSAPP_LOCAL_NUMBER}</span>
              </a>
            </div>
          </div>
        </div>
      )}

      {/* Main Tab Routing */}
      <main className="flex-1">
        {activeTab === 'home' && (
          <div>
            {/* If TV Shows mode is active */}
            {contentMode === 'tvshows' ? (
              <TVShowsSection />
            ) : (
              /* If Movies mode is active */
              <div className="space-y-6">
                {moviesLoading ? (
                  <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-28 flex flex-col items-center justify-center text-center">
                    <div className="w-16 h-16 rounded-2xl bg-red-600/15 border border-red-500/30 flex items-center justify-center mb-4">
                      <Loader2 className="w-8 h-8 text-red-500 animate-spin" />
                    </div>
                    <h2 className="text-lg sm:text-xl font-extrabold text-white font-['Outfit']">
                      Loading MovieKart UG...
                    </h2>
                    <p className="text-xs sm:text-sm text-gray-400 mt-1">
                      Connecting live to Firestore catalog
                    </p>
                  </div>
                ) : movies.length === 0 ? (
                  <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-24 text-center">
                    <div className="p-8 sm:p-12 rounded-3xl bg-[#0e0e14] border border-white/10 shadow-2xl space-y-4">
                      <div className="w-16 h-16 mx-auto rounded-2xl bg-red-600/15 border border-red-500/30 flex items-center justify-center text-red-500">
                        <Film className="w-8 h-8" />
                      </div>
                      <h2 className="text-2xl sm:text-3xl font-extrabold text-white font-['Outfit'] tracking-tight">
                        No movies yet, Admin will add soon
                      </h2>
                      <p className="text-xs sm:text-sm text-gray-400 max-w-md mx-auto leading-relaxed">
                        New films added by the Admin will appear here instantaneously for all viewers across Uganda.
                      </p>
                      {firestoreError && (
                        <div className="mt-4 inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-300">
                          <AlertCircle className="w-4 h-4 shrink-0" />
                          <span>{firestoreError}</span>
                        </div>
                      )}
                    </div>
                  </div>
                ) : (
                  <>
                    {/* Hero Carousel (Live Firestore Featured / Latest) */}
                    <HeroCarousel />

                    {/* Continue Watching Row */}
                    <ContinueWatchingRow />

                    {/* 🎬 ENGLISH MOVIES - Original Hollywood (hidden cleanly when 0 English movies, placed BEFORE Browse by VJ) */}
                    <EnglishMoviesSection movies={movies} />

                    {/* 📺 ENGLISH TV SHOWS - Series in English (hidden cleanly when 0 English TV Shows, placed AFTER English Movies and BEFORE Browse by VJ) */}
                    <EnglishTVShowsSection tvShows={tvShows} />

                    {/* Category Navigation Bar (includes existing filters + Browse by VJ + new filter pills) */}
                    <CategoryBar
                      showSubFilters={true}
                      filterVJOnly={filterVJOnly}
                      setFilterVJOnly={setFilterVJOnly}
                      quickFilter={quickFilter}
                      setQuickFilter={setQuickFilter}
                      englishGenreFilter={englishGenreFilter}
                      setEnglishGenreFilter={setEnglishGenreFilter}
                    />

                    {/* When Premiere FREE filter pill is selected */}
                    {quickFilter === 'premiere_free' ? (
                      <div className="py-2">
                        <PremieresSection />
                      </div>
                    ) : quickFilter === 'english_tv' ? (
                      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
                        <div className="flex items-end justify-between mb-6 border-b border-white/5 pb-3">
                          <div>
                            <div className="flex items-center gap-2 flex-wrap">
                              <h2 className="text-xl sm:text-2xl font-extrabold text-white font-['Outfit'] tracking-tight">
                                {filteredTitle}
                              </h2>
                              <span className="text-xs font-bold text-red-500 bg-red-950/40 border border-red-800/30 px-2 py-0.5 rounded-full">
                                {activeEnglishTVShows.length}
                              </span>
                            </div>
                            <p className="text-xs sm:text-sm text-gray-400 mt-1">
                              Original English Audio - No VJ
                            </p>
                          </div>
                        </div>

                        {activeEnglishTVShows.length === 0 ? (
                          <div className="flex flex-col items-center justify-center py-16 px-4 text-center rounded-3xl bg-[#121217] border border-white/5">
                            <p className="text-sm sm:text-base font-bold text-gray-200 mb-3">
                              {filteredEmptyMessage}
                            </p>
                            <button
                              type="button"
                              onClick={() => {
                                setQuickFilter('all');
                                setEnglishGenreFilter('All');
                              }}
                              className="px-5 py-2.5 bg-red-600 hover:bg-red-700 text-white text-xs sm:text-sm font-bold rounded-xl cursor-pointer transition-colors"
                            >
                              Explore All
                            </button>
                          </div>
                        ) : (
                          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3 sm:gap-5">
                            {activeEnglishTVShows.map((show) => (
                              <TVShowCard key={show.id} show={show} />
                            ))}
                          </div>
                        )}
                      </section>
                    ) : isFilteredView ? (
                      <div className="py-2">
                        <MovieGrid
                          title={filteredTitle}
                          subtitle={
                            quickFilter === 'english'
                              ? 'Original Hollywood movies with existing player, Voucher & Data Saver'
                              : selectedVJ !== 'All VJs'
                                ? `Showing ${activeGenreMovies.length} ${activeGenreMovies.length === 1 ? 'movie' : 'movies'} translated by ${selectedVJ}`
                                : `Discover curated ${selectedGenre.toLowerCase()} cinema with high-definition audio & VJ translation`
                          }
                          movies={activeGenreMovies}
                          emptyMessage={filteredEmptyMessage}
                          onExploreAll={() => {
                            setSelectedGenre('All');
                            setSelectedVJ('All VJs');
                            setFilterVJOnly(false);
                            setQuickFilter('all');
                            setEnglishGenreFilter('All');
                          }}
                        />
                      </div>
                    ) : (
                      /* When "All" is active, show Latest Movies first + non-empty category shelves */
                      <div className="space-y-8 py-2">
                        {/* 0. Latest Movies on MovieKart UG (ensures every published movie appears instantly) */}
                        <MovieGrid
                          title="🎬 Latest Movies on MovieKart UG"
                          subtitle="Live catalog updated directly by Admin"
                          movies={movies}
                        />

                        {trendingMovies.length > 0 && (
                          <div className="bg-[#0c0c12] py-4 border-y border-white/5">
                            <MovieGrid
                              title="🔥 Trending Movies in Uganda"
                              subtitle="Most watched titles across Kampala, Jinja, Entebbe, and Mbarara"
                              movies={trendingMovies}
                            />
                          </div>
                        )}

                        {ugandanMovies.length > 0 && (
                          <MovieGrid
                            title="🇺🇬 Ugandan Hits & VJ Translated Cinema"
                            subtitle="Iconic Luganda commentary and Ugandan blockbusters"
                            movies={ugandanMovies}
                          />
                        )}

                        {actionMovies.length > 0 && (
                          <MovieGrid
                            title="⚡ Action & Martial Arts"
                            subtitle="High adrenaline stunts, tactical squads, and non-stop combat"
                            movies={actionMovies}
                          />
                        )}

                        {sciFiMovies.length > 0 && (
                          <MovieGrid
                            title="🚀 Sci-Fi & Cyber Visions"
                            subtitle="Futuristic dimensions, AI insurgencies, and cosmic quests"
                            movies={sciFiMovies}
                          />
                        )}

                        {comedyMovies.length > 0 && (
                          <div className="bg-[#0c0c12] py-4 border-y border-white/5">
                            <MovieGrid
                              title="😂 Comedy & Stand-Up Specials"
                              subtitle="Laughs and feel-good adventures"
                              movies={comedyMovies}
                            />
                          </div>
                        )}

                        {dramaMovies.length > 0 && (
                          <MovieGrid
                            title="🎭 Drama & Compelling Stories"
                            subtitle="Inspirational human sagas and deep emotional storytelling"
                            movies={dramaMovies}
                          />
                        )}

                        {thrillerMovies.length > 0 && (
                          <MovieGrid
                            title="🕵️ Thriller & Suspense"
                            subtitle="Edge-of-your-seat mysteries and high-stakes plots"
                            movies={thrillerMovies}
                          />
                        )}
                      </div>
                    )}
                  </>
                )}
              </div>
            )}
          </div>
        )}

        {activeTab === 'livetv' && <LiveTVSection />}
        {activeTab === 'music' && <MusicVideosSection />}
        {activeTab === 'premieres' && <PremieresSection />}
        {activeTab === 'search' && <SearchView />}
        {activeTab === 'watchlist' && <WatchlistView />}
        {activeTab === 'downloads' && <DownloadsView />}
        {activeTab === 'profile' && (currentUser ? <ProfileView /> : <AuthScreen />)}
      </main>

      {/* Site Footer with WhatsApp Contact & Support */}
      <footer className="border-t border-white/5 bg-[#0a0a0f] mt-10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-gray-400">
          <div className="text-center sm:text-left">
            <p className="font-bold text-white font-['Outfit']">
              Movie<span className="text-[#E50914]">Kart</span> UG
            </p>
            <p className="text-[11px] text-gray-500 mt-0.5">
              Watch movies & TV shows in Uganda and around the world · Help & Support:{' '}
              <span className="text-[#25D366] font-semibold">{WHATSAPP_DISPLAY_NUMBER}</span>
            </p>
          </div>

          <a
            href={WHATSAPP_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-black font-extrabold text-xs shadow-md transition-all active:scale-95"
          >
            <span>WhatsApp Support: {WHATSAPP_DISPLAY_NUMBER}</span>
          </a>
        </div>
      </footer>

      {/* Floating Toast Notification */}
      {toastMessage && (
        <div className="fixed top-20 right-4 sm:right-8 z-50 animate-bounce duration-200">
          <div className="bg-[#181824] border border-red-500/50 text-white px-4 py-2.5 rounded-2xl shadow-2xl flex items-center gap-2.5 text-xs sm:text-sm font-semibold backdrop-blur-md">
            <span className="w-2 h-2 rounded-full bg-red-500 animate-ping" />
            <span>{toastMessage}</span>
          </div>
        </div>
      )}

      {/* Modals */}
      <MovieDetailsModal />
      <TVShowDetailsModal />
      <VideoPlayerModal />
      <SubscriptionLockedModal
        isOpen={showSubscriptionLockedModal}
        onClose={() => setShowSubscriptionLockedModal(false)}
      />

      {/* Offline Connectivity Indicator (hidden during playback) */}
      {!currentlyPlayingItem && <OfflineIndicator />}

      {/* Floating WhatsApp Support Button (hidden during playback) */}
      {!currentlyPlayingItem && <WhatsAppSupportButton />}

      {/* Bottom Navigation Bar (hidden during playback) */}
      {!currentlyPlayingItem && <BottomNavBar />}
    </div>
  );
};

export default function App() {
  return (
    <MovieProvider>
      <MainContent />
    </MovieProvider>
  );
}
