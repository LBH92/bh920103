import React, { useEffect } from 'react';
import { AppProvider, useApp } from './context/AppContext';
import { TimeProvider } from './context/TimeContext';
import { Navbar } from './components/layout/Navbar';
import { MobileNav } from './components/layout/MobileNav';
import { SearchModal } from './components/layout/SearchModal';
import { AuthModal } from './components/layout/AuthModal';
import { ToastContainer } from './components/common/ToastContainer';
import { Footer } from './components/layout/Footer';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import { AdminGuard } from './components/admin/AdminGuard';
import { LeftSidebar } from './components/layout/LeftSidebar';
import { useWatchlistPriceMonitor } from './hooks/useWatchlistPriceMonitor';

import { Suspense, lazy } from 'react';



// Resilient Lazy Loader with single retry and safe fallback (no infinite reload loop)
const lazyWithRetry = <T extends React.ComponentType<any>>(
  factory: () => Promise<{ default: T }>
) =>
  lazy(async () => {
    try {
      return await factory();
    } catch (err) {
      console.warn('[LazyLoader] Dynamic import failed, retrying once...', err);
      try {
        await new Promise(res => setTimeout(res, 500));
        return await factory();
      } catch (retryErr) {
        console.error('[LazyLoader] Final lazy import failure:', retryErr);
        // Return a safe fallback component module instead of throwing or reloading infinitely
        return {
          default: (() => (
            <div className="p-8 text-center text-slate-300">
              <h3 className="text-lg font-bold text-rose-400 mb-2">모듈 로딩 안내</h3>
              <p className="text-sm text-slate-400">화면을 불러오는 중 일시적인 네트워크 오류가 발생했습니다. 잠시 후 다시 시도해주세요.</p>
            </div>
          )) as unknown as T
        };
      }
    }
  });

// Views - Lazy Loaded with retry resilience
const StockDetailView = lazyWithRetry(() => import('./components/stocks/StockDetailView').then(m => ({ default: m.StockDetailView })));
const HomeView = lazyWithRetry(() => import('./components/home/HomeView').then(m => ({ default: m.HomeView })));
const StockListView = lazyWithRetry(() => import('./components/stocks/StockListView').then(m => ({ default: m.StockListView })));
const WatchlistView = lazyWithRetry(() => import('./components/watchlist/WatchlistView').then(m => ({ default: m.WatchlistView })));
const CommunityView = lazyWithRetry(() => import('./components/community/CommunityView').then(m => ({ default: m.CommunityView })));
const PostDetailView = lazyWithRetry(() => import('./components/community/PostDetailView').then(m => ({ default: m.PostDetailView })));
const ChatView = lazyWithRetry(() => import('./components/chat/ChatView').then(m => ({ default: m.ChatView })));
const AlertsView = lazyWithRetry(() => import('./components/alerts/AlertsView').then(m => ({ default: m.AlertsView })));
const StockInsightView = lazyWithRetry(() => import('./components/insight/StockInsightView').then(m => ({ default: m.StockInsightView })));
const ProfileView = lazyWithRetry(() => import('./components/profile/ProfileView').then(m => ({ default: m.ProfileView })));
const AdminView = lazyWithRetry(() => import('./components/admin/AdminView').then(m => ({ default: m.AdminView })));
const NewsView = lazyWithRetry(() => import('./components/news/NewsView').then(m => ({ default: m.NewsView })));
const StockRankingView = lazyWithRetry(() => import('./components/stocks/StockRankingView').then(m => ({ default: m.StockRankingView })));
const IndexDetailView = lazyWithRetry(() => import('./components/indices/IndexDetailView').then(m => ({ default: m.IndexDetailView })));
const PortfolioView = lazyWithRetry(() => import('./components/portfolio/PortfolioView').then(m => ({ default: m.PortfolioView })));
const StockComparisonView = lazyWithRetry(() => import('./components/stocks/StockComparisonView').then(m => ({ default: m.StockComparisonView })));
const CalendarView = lazyWithRetry(() => import('./components/calendar/CalendarView').then(m => ({ default: m.CalendarView })));
const InquiryPage = lazyWithRetry(() => import('./components/inquiry/InquiryPage').then(m => ({ default: m.InquiryPage })));
const MiniGames = lazyWithRetry(() => import('./components/games/MiniGames').then(m => ({ default: m.MiniGames || m.default })));
const StaticPageView = lazyWithRetry(() => import('./components/static/StaticPageView').then(m => ({ default: m.StaticPageView })));
const PublicInsightsView = lazyWithRetry(() => import('./components/insights/PublicInsightsView').then(m => ({ default: m.PublicInsightsView })));
import { RightSidebar } from './components/layout/RightSidebar';

// Loading component
const ViewLoader = () => (
  <div className="min-h-[400px] flex items-center justify-center">
    <div className="w-8 h-8 border-4 border-rose-500/30 border-t-rose-600 rounded-full animate-spin" />
  </div>
);

const LoggedView = ({ Component, props }: { Component: any; name?: string; props: any }) => (
  <Component {...props} />
);

// ... (inside MainLayout, replace renderActiveView)
const MainLayout: React.FC = () => {
  const { 
    activeTab, 
    selectedSymbol, 
    selectedIndexSymbol,
    selectedPostId,
    setActiveTab, 
    user, 
    isAuthenticated, 
    showToast,
    isSideChatOpen,
    isAuthLoading,
    stocks,
    watchlist,
    navigateToStock,
    publicRoute,
    navigateToStaticPage,
    navigateToInsights,
    clearPublicRoute,
  } = useApp();

  // Active Watchlist Fluctuation Monitor for Browser Push Notifications
  useWatchlistPriceMonitor({
    watchlist,
    stocks,
    userId: user?.id,
    onNavigateStock: navigateToStock,
  });

  useEffect(() => {
    import('@capacitor/app').then(({ App }) => {
      App.addListener('backButton', ({ canGoBack }) => {
        if (!canGoBack) {
          App.exitApp();
        } else {
          window.history.back();
        }
      });
    });

    // Initialize AdMob and show banner on native mobile for Home & Stock Detail views
    import('./services/adMobService').then(({ adMobService }) => {
      adMobService.initialize().then(() => {
        adMobService.showBanner(60);
      }).catch(err => console.warn('[AdMob] Init warning:', err));
    });

    return () => {
      import('./services/adMobService').then(({ adMobService }) => {
        adMobService.hideBanner();
      });
    };
  }, []);

  // Wire unified Android Native + Web Push FCM lifecycle, foreground toast, and tap deep-linking
  useEffect(() => {
    let unsubFg: (() => void) | undefined;
    let unsubLink: (() => void) | undefined;
    import('./services/fcmPushService').then(({ fcmPushService }) => {
      fcmPushService.syncUserSession(user?.id || null).catch(() => {});

      unsubFg = fcmPushService.onForegroundMessage(payload => {
        showToast(`${payload.title}${payload.body ? ` — ${payload.body}` : ''}`, 'info');
      });

      unsubLink = fcmPushService.onDeepLinkNavigation(target => {
        if (target.stockSymbol) {
          navigateToStock(target.stockSymbol);
        } else if (target.tab === 'news') {
          setActiveTab('news');
        } else if (target.tab === 'calendar') {
          setActiveTab('calendar');
        } else if (target.tab === 'insight') {
          setActiveTab('insight');
        } else {
          setActiveTab('alerts');
        }
      });
    });
    return () => {
      unsubFg?.();
      unsubLink?.();
    };
  }, [user?.id, navigateToStock, setActiveTab, showToast]);

  // Manage banner visibility based on activeTab / selectedSymbol
  useEffect(() => {
    import('./services/adMobService').then(({ adMobService }) => {
      if (activeTab === 'home' || (activeTab === 'stocks')) {
        adMobService.showBanner(60);
      } else {
        adMobService.hideBanner();
      }
    });
  }, [activeTab, selectedSymbol]);

  // Trigger on sidebar interaction
  useEffect(() => {
    if (isSideChatOpen) {
      import('./components/stocks/StockDetailView');
      import('./components/community/CommunityView');
      import('./components/stocks/StockListView');
    }
  }, [isSideChatOpen]);

  if (isAuthLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-[#0c0f17]">
        <div className="w-10 h-10 border-4 border-purple-500/30 border-t-purple-600 rounded-full animate-spin" />
      </div>
    );
  }

  // If in Admin Mode, render the dedicated Admin System (completely separate AdminLayout)
  if (activeTab === 'admin') {
    return (
      <AdminGuard>
        <AdminView />
        <SearchModal />
        <AuthModal />
        <ToastContainer />
      </AdminGuard>
    );
  }

  const renderActiveView = () => {
    // 0. Public Policy and Insights Views (AdSense)
    if (publicRoute?.type === 'static') {
      return (
        <Suspense fallback={<ViewLoader />}>
          <StaticPageView
            page={publicRoute.staticPage || 'about'}
            onNavigateHome={clearPublicRoute}
            onNavigatePage={navigateToStaticPage}
          />
        </Suspense>
      );
    }

    if (publicRoute?.type === 'insights') {
      return (
        <Suspense fallback={<ViewLoader />}>
          <PublicInsightsView
            initialCategory={publicRoute.insightCategory}
            initialInsightId={publicRoute.insightArticleId}
            onNavigateHome={clearPublicRoute}
            onSelectCategory={(cat) => navigateToInsights(cat)}
            onSelectArticle={(id) => navigateToInsights(publicRoute.insightCategory, id)}
          />
        </Suspense>
      );
    }

    // Determine which view to render
    let Component;
    let componentKey = 'home'; // Default

    if (selectedIndexSymbol) {
      Component = IndexDetailView;
      componentKey = 'IndexDetailView';
    } else if (activeTab === 'stocks' && selectedSymbol) {
      Component = StockDetailView;
      componentKey = 'StockDetailView';
    } else if (activeTab === 'community' && selectedPostId) {
      Component = PostDetailView;
      componentKey = 'PostDetailView';
    } else {
      const viewMap: Record<string, any> = {
        home: HomeView,
        stocks: StockListView,
        compare: StockComparisonView,
        ranking: StockRankingView,
        insight: StockInsightView,
        watchlist: WatchlistView,
        calendar: CalendarView,
        portfolio: PortfolioView,
        community: CommunityView,
        chat: ChatView,
        alerts: AlertsView,
        inquiry: InquiryPage,
        news: NewsView,
        profile: ProfileView,
        games: MiniGames,
      };
      Component = viewMap[activeTab] || HomeView;
      componentKey = activeTab || 'home';
    }
    
    // Props helper
    const getProps = () => {
      if (selectedIndexSymbol) return { symbol: selectedIndexSymbol };
      if (activeTab === 'stocks' && selectedSymbol) return { symbol: selectedSymbol };
      if (activeTab === 'community' && selectedPostId) return { postId: selectedPostId };
      return {};
    };

    return (
      <Suspense fallback={<ViewLoader />}>
        <LoggedView Component={Component} name={componentKey} props={getProps()} />
      </Suspense>
    );
  };

  return (
    <div className="h-[100dvh] flex flex-col bg-finance-bg text-finance-text font-sans transition-colors duration-150">
      <Navbar />

      <div className="flex-1 flex overflow-hidden">
        {/* Left Panel - Fixed width on Desktop (>= 1280px) */}
        <div className="hidden xl:flex flex-col w-64 border-r border-finance-border bg-finance-card overflow-hidden">
          <LeftSidebar />
        </div>

        {/* Center Content - Flex 1, starts immediately below sticky Navbar */}
        <main className="flex-1 flex flex-col min-w-0 overflow-y-auto">
          <div data-testid="main-content-start" className="flex-1 px-2 pt-1 sm:px-4 sm:pt-3 lg:px-6 lg:pt-4 pb-24 md:pb-6">
            <ErrorBoundary key={`${publicRoute ? JSON.stringify(publicRoute) : activeTab}-${selectedSymbol || ''}-${selectedIndexSymbol || ''}-${selectedPostId || ''}`} fallbackTitle="화면을 불러오는 중 문제가 발생했습니다.">
              {renderActiveView()}
            </ErrorBoundary>
          </div>
          <Footer />
        </main>

        {/* Right Panel - Watchlist on Desktop Screens */}
        <div className="hidden 2xl:flex flex-col w-[320px] xl:w-[360px] border-l border-finance-border bg-finance-card overflow-hidden">
          {activeTab !== 'chat' && (
            <RightSidebar onOpenFullChat={() => setActiveTab('chat')} />
          )}
        </div>
      </div>

      <MobileNav />
      <SearchModal />
      <AuthModal />
      <ToastContainer />
    </div>
  );
};

export default function App() {
  return (
    <ErrorBoundary fallbackTitle="서비스를 초기화하는 중 문제가 발생했습니다.">
      <AppProvider>
        <TimeProvider>
          <MainLayout />
        </TimeProvider>
      </AppProvider>
    </ErrorBoundary>
  );
}
