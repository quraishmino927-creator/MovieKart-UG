import React, { useState } from 'react';
import { MovieProvider, useMovieContext } from './context/MovieContext';
import { AuthScreen } from './components/AuthScreen';
import { Header } from './components/Header';
import { MovieBoxShowcase } from './components/MovieBoxShowcase';
import { MovieDetailsModal } from './components/MovieDetailsModal';
import { TVShowDetailsModal } from './components/TVShowDetailsModal';
import { TVShowsSection } from './components/TVShowsSection';
import { LiveTVSection } from './components/LiveTVSection';
import { MusicVideosSection } from './components/MusicVideosSection';
import { PremieresSection } from './components/PremieresSection';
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
import { WifiOff, Film, Loader2, AlertCircle } from 'lucide-react';

const MainContent: React.FC = () => {
  const {
    currentUser,
    contentMode,
    activeTab,
    movies,
    tvShows,
    moviesLoading,
    tvShowsLoading,
    firestoreError,
    offlineMode,
    toastMessage,
    currentlyPlayingItem
  } = useMovieContext();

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
                  <span className="text-[#25D366] font-semibold">+256 741 094 332</span>
                </p>
              </div>
              <a
                href="https://wa.me/256741094332"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-black font-extrabold text-xs shadow-md transition-all active:scale-95"
              >
                <span>WhatsApp Support: +256 741 094 332</span>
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

  const hasMoviesPageItems =
    movies.some((m) => !m.showOn || m.showOn === 'Movies' || m.showOn === 'Both') ||
    tvShows.some((s) => s.showOn === 'Movies' || s.showOn === 'Both');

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

      {/* Main Tab Routing */}
      <main className="flex-1">
        {activeTab === 'home' && (
          <div>
            {/* If TV Shows mode is active */}
            {contentMode === 'tvshows' ? (
              <TVShowsSection />
            ) : (
              /* If Movies mode is active */
              <div>
                {moviesLoading && tvShowsLoading ? (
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
                ) : !hasMoviesPageItems && movies.length === 0 ? (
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
                  <MovieBoxShowcase mode="movies" />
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
              <span className="text-[#25D366] font-semibold">+256 741 094 332</span>
            </p>
          </div>

          <a
            href="https://wa.me/256741094332"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-black font-extrabold text-xs shadow-md transition-all active:scale-95"
          >
            <span>WhatsApp Support: +256 741 094 332</span>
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
