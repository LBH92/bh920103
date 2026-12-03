import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { onAuthStateChanged, signOut, User as FirebaseUser } from 'firebase/auth';
import { auth } from '../services/firebase';
import { firebaseRepository } from '../services/firebaseRepository';
import { Stock, StockIndex, ExchangeRate, MarketEvent, UserProfile, ViewTab, PriceAlert, ChatMessage, InsightCategory } from '../types';
import { INITIAL_STOCKS, INITIAL_INDICES, INITIAL_EXCHANGE_RATE } from '../services/mockData';
import { storageService } from '../services/storageService';
import { stockRepository, StockDataSourceType } from '../services/stockRepository';
import { stockCache } from '../services/stockCache';
import { notificationService } from '../services/notificationService';
import { fcmPushService } from '../services/fcmPushService';
import { isPreviewEnvironment } from '../utils/environment';
import { crashlyticsService } from '../services/crashlyticsService';
import { formatMoney, inferStockCurrency, inferStockExchange } from '../utils/currency';
import { dedupeById } from '../utils/dedupe';

export type StaticPageName = 'about' | 'privacy' | 'terms' | 'disclaimer' | 'contact';

export interface PublicRouteState {
  type: 'static' | 'insights';
  staticPage?: StaticPageName;
  insightCategory?: InsightCategory;
  insightArticleId?: string;
}

export interface ToastMessage {
  id: string;
  type: 'success' | 'info' | 'warning' | 'error';
  message: string;
}

interface AppContextType {
  // Theme
  isDark: boolean;
  toggleTheme: () => void;

  // Navigation
  activeTab: ViewTab;
  setActiveTab: (tab: ViewTab) => void;
  selectedSymbol: string | null;
  navigateToStock: (symbol: string) => void;
  selectedIndexSymbol: 'KOSPI' | 'KOSDAQ' | null;
  navigateToIndex: (symbol: 'KOSPI' | 'KOSDAQ') => void;
  clearSelectedIndex: () => void;
  selectedPostId: string | null;
  setSelectedPostId: (postId: string | null) => void;
  navigateToPost: (postId: string) => void;
  navigateToPostList: () => void;
  communityAuthorFilter: string | null;
  setCommunityAuthorFilter: (authorId: string | null) => void;
  navigateToMyPosts: () => void;
  
  // Public Editorial & Policy Routes (AdSense)
  publicRoute: PublicRouteState | null;
  navigateToStaticPage: (page: StaticPageName) => void;
  navigateToInsights: (category?: InsightCategory, articleId?: string) => void;
  clearPublicRoute: () => void;

  // Stocks & Indices
  stocks: Stock[];
  indices: StockIndex[];
  exchangeRate: ExchangeRate;
  getStock: (symbol: string) => Stock | undefined;
  isSimulatingLiveTicks: boolean;
  toggleLiveSimulation: () => void;
  stockDataSource: StockDataSourceType;
  toggleStockDataSource: () => void;
  isStockLoading: boolean;
  realtimeStatus: 'connected' | 'connecting' | 'failed';
  checkRealtimeConnection: () => Promise<void>;

  // Watchlist
  watchlist: string[];
  watchlistDetails: Stock[];
  addToWatchlist: (symbol: string, itemData?: Partial<Stock>) => Promise<void>;
  removeFromWatchlist: (symbol: string) => Promise<void>;
  toggleWatchlist: (symbol: string) => void;
  reorderWatchlist: (newOrder: string[]) => void;
  isWatchlisted: (symbol: string) => boolean;
  refreshWatchlistQuotes: () => Promise<void>;

  // Market Events
  marketEvents: MarketEvent[];
  addMarketEvent: (event: Omit<MarketEvent, 'id' | 'timestamp' | 'active'>) => void;

  // Real Auth State
  firebaseUser: FirebaseUser | null;
  isAuthenticated: boolean;
  isAuthLoading: boolean;
  user: UserProfile | null;
  isAdmin: boolean;
  updateUser: (updates: Partial<UserProfile>) => void;
  logout: () => Promise<void>;
  requireAuth: (actionName?: string) => boolean;
  isAuthModalOpen: boolean;
  setIsAuthModalOpen: (open: boolean) => void;

  // Search Modal
  isSearchOpen: boolean;
  setIsSearchOpen: (open: boolean) => void;

  // Mobile Menu Drawer State
  mobileMenuOpen: boolean;
  setMobileMenuOpen: (open: boolean) => void;

  // Side Chat Panel State
  isSideChatOpen: boolean;
  setIsSideChatOpen: (open: boolean) => void;
  toggleSideChat: () => void;
  unreadChatCount: number;
  setUnreadChatCount: React.Dispatch<React.SetStateAction<number>>;
  
  // Centralized Chat State
  activeRoomId: string;
  setActiveRoomId: (roomId: string) => void;
  chatMessages: ChatMessage[];
  setChatMessages: React.Dispatch<React.SetStateAction<ChatMessage[]>>;
  loadMoreChatMessages: () => void;
  chatMessageLimit: number;
  registerChatConsumer: () => () => void;

  // Price Alerts (Firestore Real-time Target Price Monitoring)
  priceAlerts: PriceAlert[];
  addPriceAlert: (alert: { symbol: string; symbolName: string; targetPrice: number; condition: 'above' | 'below'; note?: string }) => Promise<void>;
  removePriceAlert: (alertId: string) => Promise<void>;
  togglePriceAlert: (alertId: string, enabled: boolean) => Promise<void>;

  // Toast
  toasts: ToastMessage[];
  showToast: (message: string, type?: 'success' | 'info' | 'warning' | 'error') => void;
  removeToast: (id: string) => void;
}

const AppContext = createContext<AppContextType | undefined>(undefined);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // Theme
  const [isDark, setIsDark] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('bd_theme');
      if (saved) return saved === 'dark';
      return true; // Default to dark mode
    } catch {
      return true;
    }
  });

  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
      root.style.backgroundColor = '#171D26';
      localStorage.setItem('bd_theme', 'dark');
    } else {
      root.classList.remove('dark');
      root.style.backgroundColor = '#F3F5F7';
      localStorage.setItem('bd_theme', 'light');
    }
  }, [isDark]);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    const handleMediaChange = (e: MediaQueryListEvent) => {
      const saved = localStorage.getItem('bd_theme');
      if (!saved) {
        setIsDark(e.matches);
      }
    };
    mediaQuery.addEventListener('change', handleMediaChange);
    return () => mediaQuery.removeEventListener('change', handleMediaChange);
  }, []);

  const toggleTheme = useCallback(() => setIsDark(prev => !prev), []);

  // Navigation
  const [activeTab, setActiveTabState] = useState<ViewTab>('home');
  const [selectedSymbol, setSelectedSymbol] = useState<string | null>(null);
  const [selectedIndexSymbol, setSelectedIndexSymbol] = useState<'KOSPI' | 'KOSDAQ' | null>(null);
  const [selectedPostId, setSelectedPostId] = useState<string | null>(null);
  const [communityAuthorFilter, setCommunityAuthorFilter] = useState<string | null>(null);
  const [publicRoute, setPublicRoute] = useState<PublicRouteState | null>(null);

  const navigateToStaticPage = useCallback((page: StaticPageName) => {
    setPublicRoute({ type: 'static', staticPage: page });
    setSelectedSymbol(null);
    setSelectedIndexSymbol(null);
    setSelectedPostId(null);
    window.history.pushState({ staticPage: page }, '', `/${page}`);
    window.scrollTo({ top: 0, behavior: 'smooth' });
    crashlyticsService.logBreadcrumb(`User navigated to static policy: ${page}`);
  }, []);

  const navigateToInsights = useCallback((category?: InsightCategory, articleId?: string) => {
    setPublicRoute({
      type: 'insights',
      insightCategory: category,
      insightArticleId: articleId,
    });
    setSelectedSymbol(null);
    setSelectedIndexSymbol(null);
    setSelectedPostId(null);
    const path = articleId
      ? `/insights/${articleId}`
      : category
      ? `/insights/${category}`
      : '/insights';
    window.history.pushState({ category, articleId }, '', path);
    window.scrollTo({ top: 0, behavior: 'smooth' });
    crashlyticsService.logBreadcrumb(`User navigated to insights: ${path}`);
  }, []);

  const clearPublicRoute = useCallback(() => {
    setPublicRoute(null);
    setActiveTabState('home');
    window.history.pushState(null, '', '/');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const setActiveTab = useCallback((tab: ViewTab) => {
    setPublicRoute(null);
    setActiveTabState(tab);
    setSelectedIndexSymbol(null);
    setSelectedSymbol(null);
    if (tab !== 'community') {
      setSelectedPostId(null);
    }
    window.history.pushState(null, '', `/${tab === 'home' ? '' : tab}`);
    crashlyticsService.setCustomKey('active_tab', tab);
    crashlyticsService.logBreadcrumb(`User navigated to tab: ${tab}`);
  }, []);

  const [activeRoomId, setActiveRoomId] = useState<string>('domestic');
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatMessageLimit, setChatMessageLimit] = useState<number>(50);
  const [activeChatConsumers, setActiveChatConsumers] = useState<number>(0);

  const registerChatConsumer = useCallback(() => {
    setActiveChatConsumers(c => c + 1);
    return () => setActiveChatConsumers(c => Math.max(0, c - 1));
  }, []);

  const handleSetActiveRoomId = useCallback((roomId: string) => {
    setActiveRoomId(roomId);
    setChatMessageLimit(50);
  }, []);

  const loadMoreChatMessages = useCallback(() => {
    setChatMessageLimit(prev => prev + 30);
  }, []);

  const navigateToStock = useCallback((symbol: string) => {
    setPublicRoute(null);
    setSelectedSymbol(symbol);
    setSelectedIndexSymbol(null);
    setActiveTabState('stocks');
    window.history.pushState({ symbol }, '', `/stocks/${symbol}`);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const navigateToIndex = useCallback((symbol: 'KOSPI' | 'KOSDAQ') => {
    setPublicRoute(null);
    setSelectedIndexSymbol(symbol);
    setSelectedSymbol(null);
    setSelectedPostId(null);
    window.history.pushState({ indexSymbol: symbol }, '', `/indices/${symbol}`);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const clearSelectedIndex = useCallback(() => {
    setSelectedIndexSymbol(null);
    if (window.history.length > 1) {
      window.history.back();
    } else {
      setActiveTab('home');
    }
  }, [setActiveTab]);

  const navigateToPostList = useCallback(() => {
    setPublicRoute(null);
    setSelectedPostId(null);
    setSelectedIndexSymbol(null);
    setActiveTabState('community');
    window.history.pushState(null, '', '/community');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const navigateToPost = useCallback((postId: string) => {
    setPublicRoute(null);
    setSelectedPostId(postId);
    setSelectedIndexSymbol(null);
    setActiveTabState('community');
    window.history.pushState({ postId }, '', `/community?post=${postId}`);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  // Sync /stocks/:symbol, /indices/:symbol, /community?post=:id, and tabs from URL on initial load and browser back/forward
  useEffect(() => {
    const handleUrlRoute = () => {
      const pathname = window.location.pathname;
      const search = window.location.search;
      const params = new URLSearchParams(search);

      // 0. Static Policy Pages (/about, /privacy, /terms, /disclaimer, /contact)
      const cleanPath = pathname.replace(/^\//, '').split('/')[0];
      if (['about', 'privacy', 'terms', 'disclaimer', 'contact'].includes(cleanPath)) {
        setPublicRoute({ type: 'static', staticPage: cleanPath as StaticPageName });
        setSelectedSymbol(null);
        setSelectedIndexSymbol(null);
        setSelectedPostId(null);
        return;
      }

      // 0-B. Editorial Insights (/insights, /insights/:category, /insights/:id)
      if (cleanPath === 'insights') {
        const parts = pathname.split('/').filter(Boolean);
        const sub = parts[1];
        const validCategories: InsightCategory[] = ['domestic-market', 'us-market', 'economy'];
        if (sub && validCategories.includes(sub as InsightCategory)) {
          setPublicRoute({ type: 'insights', insightCategory: sub as InsightCategory });
        } else if (sub) {
          setPublicRoute({ type: 'insights', insightArticleId: sub });
        } else {
          setPublicRoute({ type: 'insights' });
        }
        setSelectedSymbol(null);
        setSelectedIndexSymbol(null);
        setSelectedPostId(null);
        return;
      }

      // Not a public page: clear publicRoute
      setPublicRoute(null);

      // 1. Index detail: /indices/:symbol (KOSPI or KOSDAQ)
      const indexMatch = pathname.match(/\/indices\/([A-Za-z]+)/i);
      if (indexMatch && (indexMatch[1].toUpperCase() === 'KOSPI' || indexMatch[1].toUpperCase() === 'KOSDAQ')) {
        setSelectedIndexSymbol(indexMatch[1].toUpperCase() as 'KOSPI' | 'KOSDAQ');
        setSelectedSymbol(null);
        setSelectedPostId(null);
        return;
      } else {
        setSelectedIndexSymbol(null);
      }

      // 2. Stock detail: /stocks/:symbol (supports Korean codes, US tickers like BRK.B, and crypto like KRW-BTC)
      const stockMatch = pathname.match(/\/stocks\/([0-9A-Za-z.\-_:]+)/);
      if (stockMatch && stockMatch[1]) {
        setSelectedSymbol(stockMatch[1]);
        setActiveTabState('stocks');
        return;
      } else {
        setSelectedSymbol(null);
      }

      // 3. Community: /community?post=:id
      const postParam = params.get('post');
      if (pathname.startsWith('/community')) {
        setActiveTabState('community');
        if (postParam) {
          setSelectedPostId(postParam);
        } else {
          setSelectedPostId(null);
        }
        return;
      }

      // 4. Other views
      const validTabs: ViewTab[] = ['home', 'stocks', 'ranking', 'watchlist', 'community', 'chat', 'alerts', 'insight', 'profile', 'news', 'admin'];
      if (validTabs.includes(cleanPath as ViewTab)) {
        setActiveTabState(cleanPath as ViewTab);
        setSelectedPostId(null);
      } else if (!cleanPath) {
        setActiveTabState('home');
        setSelectedPostId(null);
      }
    };

    handleUrlRoute();
    window.addEventListener('popstate', handleUrlRoute);
    return () => window.removeEventListener('popstate', handleUrlRoute);
  }, []);

  const navigateToMyPosts = () => {
    if (!user) {
      requireAuth('내 게시글 확인');
      return;
    }
    setCommunityAuthorFilter(user.id);
    setActiveTab('community');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Stocks & Indices Data
  const [stocks, setStocks] = useState<Stock[]>(INITIAL_STOCKS);
  const [indices, setIndices] = useState<StockIndex[]>(INITIAL_INDICES);
  const [exchangeRate, setExchangeRate] = useState<ExchangeRate>(INITIAL_EXCHANGE_RATE);
  const [isSimulatingLiveTicks, setIsSimulatingLiveTicks] = useState<boolean>(true);
  const [stockDataSource, setStockDataSource] = useState<StockDataSourceType>(() => stockRepository.getCurrentSource());
  const [isStockLoading, setIsStockLoading] = useState<boolean>(false);
  const [realtimeStatus, setRealtimeStatus] = useState<'connected' | 'connecting' | 'failed'>('connecting');

  const checkRealtimeConnection = async () => {
    setRealtimeStatus('connecting');
    const isPreview = isPreviewEnvironment();

    try {
      const res = await fetch('/api/kiwoom/test');
      if (res.ok) {
        const data = await res.json();
        if (data.configured && data.diagnostics?.tokenTest?.success) {
          setRealtimeStatus('connected');
        } else {
          setRealtimeStatus('failed');
        }
      } else {
        setRealtimeStatus('failed');
      }
    } catch {
      setRealtimeStatus('failed');
    }
  };

  useEffect(() => {
    checkRealtimeConnection();
  }, [stockDataSource]);

  const toggleStockDataSource = async () => {
    const isPreview = isPreviewEnvironment();

    if (isPreview && stockDataSource === 'MOCK') {
      showToast('AI 스튜디오 미리보기 환경에서는 키움 고정 IP 검증 실패 방지를 위해 [시뮬레이션 데이터 모드]로 안전하게 유지됩니다.', 'info');
      return;
    }

    const nextSource = stockDataSource === 'REAL' ? 'MOCK' : 'REAL';
    setIsStockLoading(true);
    stockRepository.setSource(nextSource);
    setStockDataSource(nextSource);

    try {
      const freshStocks = await stockRepository.getAllStocks(true);
      if (freshStocks && freshStocks.length > 0) setStocks(freshStocks);
      const freshIndices = await stockRepository.getIndices();
      if (freshIndices && freshIndices.length > 0) setIndices(freshIndices);
      const freshExchange = await stockRepository.getExchangeRate();
      if (freshExchange) setExchangeRate(freshExchange);

      showToast(
        nextSource === 'REAL'
          ? '데이터 공급원이 [실제 주식 API (REAL)]로 전환되었습니다.'
          : '데이터 공급원이 [시뮬레이션 데이터 모드]로 전환되었습니다.',
        'info'
      );
    } catch {
      showToast('데이터 공급원 전환 중 오류가 발생했습니다.', 'error');
    } finally {
      setIsStockLoading(false);
    }
  };

  // Auth State
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [isAuthLoading, setIsAuthLoading] = useState<boolean>(true);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState<boolean>(false);

  // Centralized Chat Subscription (only active when authenticated and chat view or side panel is mounted)
  useEffect(() => {
    if (!firebaseUser) {
      setChatMessages([]);
      return;
    }
    if (activeTab !== 'chat' && activeChatConsumers === 0) {
      return;
    }
    const unsubscribe = firebaseRepository.subscribeChat(
      activeRoomId,
      (messages) => {
        setChatMessages(dedupeById(messages));
      },
      chatMessageLimit
    );
    return () => unsubscribe();
  }, [firebaseUser, activeRoomId, chatMessageLimit, activeTab, activeChatConsumers]);

  // Sync authenticated user context with Firebase Crashlytics
  useEffect(() => {
    if (user?.id) {
      crashlyticsService.setUserId(user.id);
      crashlyticsService.setCustomKey('user_role', user.role || 'user');
      crashlyticsService.setCustomKey('user_tier', user.tier || '일반회원');
      crashlyticsService.logBreadcrumb(`User authenticated: ${user.id} (${user.name})`);
    } else {
      crashlyticsService.setUserId(null);
      crashlyticsService.setCustomKey('user_role', 'guest');
    }
  }, [user]);

  // Watchlist (Per-User Isolation, Default empty, No mock data)
  const [watchlist, setWatchlist] = useState<string[]>([]);
  const [watchlistDetails, setWatchlistDetails] = useState<Stock[]>([]);
  const watchlistRef = useRef<string[]>(watchlist);
  watchlistRef.current = watchlist;
  const stocksRef = useRef<Stock[]>(stocks);
  stocksRef.current = stocks;
  const initializedWatchlistCheckedRef = useRef<Set<string>>(new Set());

  // Fetch live quotes for watchlist symbols and merge into stocks & watchlist state
  const fetchWatchlistQuotes = useCallback(async (symbolsToFetch?: string[]) => {
    const targetSymbols = symbolsToFetch || watchlistRef.current;
    if (!targetSymbols || targetSymbols.length === 0) return;

    try {
      const freshQuotes = await stockRepository.getStocksBySymbols(targetSymbols);
      if (freshQuotes && freshQuotes.length > 0) {
        setWatchlistDetails(prev => {
          const map = new Map(prev.map(s => [s.symbol, s]));
          for (const q of freshQuotes) {
            const existing = map.get(q.symbol);
            map.set(q.symbol, { ...(existing || {}), ...q });
          }
          const fullList = Array.from(new Set([...watchlistRef.current, ...(symbolsToFetch || [])]));
          const ordered: Stock[] = [];
          for (const sym of fullList) {
            const item = map.get(sym);
            if (item) ordered.push(item);
          }
          return ordered;
        });

        setStocks(prev => {
          const map = new Map(prev.map(s => [s.symbol, s]));
          for (const s of freshQuotes) {
            const existing = map.get(s.symbol);
            map.set(s.symbol, { ...existing, ...s });
          }
          return Array.from(map.values());
        });
      }
    } catch (err) {
      console.warn('Failed to fetch watchlist quotes:', err);
    }
  }, []);

  const refreshWatchlistQuotes = useCallback(async () => {
    await fetchWatchlistQuotes();
  }, [fetchWatchlistQuotes]);

  // Periodic Watchlist Price Refresh (every 30s when visible)
  useEffect(() => {
    if (watchlist.length === 0) return;
    fetchWatchlistQuotes();
    const interval = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      fetchWatchlistQuotes();
    }, 30000);
    return () => clearInterval(interval);
  }, [watchlist.join(','), fetchWatchlistQuotes]);

  // Listen to Firebase Auth state
  useEffect(() => {
    let authTimeout: NodeJS.Timeout;
    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      clearTimeout(authTimeout);
      setIsAuthLoading(true);
      if (fbUser) {
        setFirebaseUser(fbUser);
        try {
          const profile = await firebaseRepository.syncUserProfile(
            fbUser.uid,
            fbUser.email || 'user@byeongdol.kr',
            fbUser.displayName || undefined,
            fbUser.photoURL || undefined
          );
          setUser(profile);
        } catch (err) {
          console.warn('Failed to load user profile from Firestore:', err);
        }
      } else {
        // 10. Clear user watchlist on logout to prevent data leaking
        setFirebaseUser(null);
        setUser(null);
        setWatchlist([]);
        setWatchlistDetails([]);
        storageService.clearWatchlist();
      }
      setIsAuthLoading(false);
    });

    // Fallback: If auth takes longer than 10s, force stop loading
    authTimeout = setTimeout(() => {
      console.warn('[AppContext] Firebase Auth timed out, forcing load completion');
      setIsAuthLoading(false);
    }, 10000);

    return () => {
      unsubscribe();
      clearTimeout(authTimeout);
    };
  }, []);


  const requireAuth = (actionName?: string): boolean => {
    if (!firebaseUser && !user) {
      showToast(actionName ? `${actionName} 기능은 로그인 후 이용 가능합니다.` : '로그인이 필요한 서비스입니다.', 'warning');
      setIsAuthModalOpen(true);
      return false;
    }
    return true;
  };

  const logout = async () => {
    try {
      if (user?.id) {
        // 10. Invalidate FCM Web Push token for logged out account to prevent push leakage
        await fcmPushService.invalidateOnLogout(user.id);
      }
      await signOut(auth);
      setFirebaseUser(null);
      setUser(null);
      // 10. Isolate and clear user watchlist upon logout
      setWatchlist([]);
      storageService.clearWatchlist();
      showToast('로그아웃되었습니다.', 'info');
      if (activeTab === 'admin') {
        setActiveTab('home');
      }
    } catch (err) {
      console.error('Logout error:', err);
      showToast('로그아웃 처리 중 오류가 발생했습니다.', 'error');
    }
  };

  const updateUser = (updates: Partial<UserProfile>) => {
    if (!user) return;
    const updated = { ...user, ...updates };
    setUser(updated);
    storageService.updateUser(updates);
    showToast('프로필 정보가 수정되었습니다.', 'success');
  };

  // Real-time Firestore sync for user's own watchlists (single source of truth, avoids duplicate initial fetch)
  useEffect(() => {
    if (!user?.id) {
      setWatchlist([]);
      return;
    }
    const uid = user.id;
    const unsub = firebaseRepository.subscribeUserWatchlists(uid, async (symbols) => {
      const uniqueSymbols = Array.from(new Set(symbols || []));
      if (uniqueSymbols.length > 0) {
        setWatchlist(uniqueSymbols);
        storageService.saveUserWatchlist(uid, uniqueSymbols);
        fetchWatchlistQuotes(uniqueSymbols);
        notificationService.syncWatchlistForMonitoring(uid, uniqueSymbols);
      } else {
        setWatchlist([]);
        storageService.saveUserWatchlist(uid, []);
        if (!initializedWatchlistCheckedRef.current.has(uid)) {
          initializedWatchlistCheckedRef.current.add(uid);
          try {
            const hasInitialized = await firebaseRepository.hasInitializedWatchlist(uid);
            if (!hasInitialized) {
              const defaultSymbols = ['KOSPI', 'KOSDAQ', 'NDAQ', 'SPX', 'USDKRW', 'US10Y', 'BTC', 'ETH'];
              for (let i = 0; i < defaultSymbols.length; i++) {
                await firebaseRepository.addWatchlist(uid, defaultSymbols[i], i);
              }
              await firebaseRepository.markInitializedWatchlist(uid);
              setWatchlist(defaultSymbols);
              fetchWatchlistQuotes(defaultSymbols);
            }
          } catch (err) {
            console.warn('Failed to initialize default watchlist:', err);
          }
        }
      }
    });
    return () => unsub();
  }, [user?.id, fetchWatchlistQuotes]);

  // 1 & 2. Add to Watchlist (Duplicate prevention & Firestore sync)
  const addToWatchlist = async (symbol: string, itemData?: Partial<Stock>) => {
    if (!requireAuth('관심종목 저장')) {
      return;
    }
    if (!user?.id) return;

    // 8. Prevent duplicate additions
    if (watchlist.includes(symbol)) {
      showToast('이미 관심종목에 등록되어 있는 종목입니다.', 'info');
      return;
    }

    const stock = stocks.find(s => s.symbol === symbol) || (itemData ? (itemData as Stock) : undefined);
    const market = stock?.market || itemData?.market || 'UNKNOWN';
    const resolvedCurrency = inferStockCurrency(symbol, market, itemData?.currency || stock?.currency);
    const resolvedExchange = inferStockExchange(symbol, market, itemData?.exchange || stock?.exchange);
    const isUSD = resolvedCurrency === 'USD';

    // Immediate optimistic local update for instant UI feedback
    if (itemData && !watchlistDetails.some(w => w.symbol === symbol)) {
      const fullStock: Stock = {
        symbol,
        name: itemData.name || symbol,
        price: itemData.price || 0,
        change: itemData.change || 0,
        changePercent: itemData.changePercent || 0,
        market: market as any,
        sector: itemData.sector || '',
        volume: itemData.volume || 0,
        volumeRatio: itemData.volumeRatio || 100,
        tradingValue: itemData.tradingValue || 0,
        high52w: itemData.high52w || (itemData.price ? (isUSD ? Number((itemData.price * 1.3).toFixed(2)) : Math.round(itemData.price * 1.3)) : 0),
        low52w: itemData.low52w || (itemData.price ? (isUSD ? Number((itemData.price * 0.7).toFixed(2)) : Math.round(itemData.price * 0.7)) : 0),
        marketCap: itemData.marketCap || 0,
        per: itemData.per || 15,
        pbr: itemData.pbr || 1.2,
        eps: itemData.eps || 0,
        dividendYield: itemData.dividendYield || 0,
        openPrice: itemData.openPrice || itemData.price || 0,
        highPrice: itemData.highPrice || itemData.price || 0,
        lowPrice: itemData.lowPrice || itemData.price || 0,
        prevClose: itemData.prevClose || itemData.price || 0,
        foreignNetBuy: itemData.foreignNetBuy ?? null,
        instNetBuy: itemData.instNetBuy ?? null,
        individualNetBuy: itemData.individualNetBuy ?? null,
        investorDataAvailable: itemData.investorDataAvailable ?? false,
        investorDataSource: itemData.investorDataSource,
        investorBaseDate: itemData.investorBaseDate,
        candles: itemData.candles || [],
        sparkline: itemData.sparkline || [],
        currency: resolvedCurrency,
        exchange: resolvedExchange,
        productType: itemData.productType,
      };
      setWatchlistDetails(prev => [...prev.filter(p => p.symbol !== symbol), fullStock]);
      setStocks(prev => prev.some(s => s.symbol === symbol) ? prev : [...prev, fullStock]);
    }

    const updated = [...watchlist, symbol];
    setWatchlist(updated);
    storageService.saveUserWatchlist(user.id, updated);

    // Persist to Firestore with safe ID & metadata
    try {
      await firebaseRepository.addWatchlist(user.id, symbol, updated.length, market, stock || itemData);
    } catch (err) {
      console.warn('Firebase add watchlist failed:', err);
    }

    // Immediately fetch quote so it displays with real price right away
    fetchWatchlistQuotes([symbol]);

    const name = stock ? stock.name : (itemData?.name || symbol);
    showToast(`'${name}' 관심종목에 추가되었습니다.`, 'success');
  };

  // 9. Remove from Watchlist (Firestore sync & State update)
  const removeFromWatchlist = async (symbol: string) => {
    if (!user?.id) {
      if (!requireAuth('관심종목 관리')) return;
      return;
    }

    const updated = watchlist.filter(s => s !== symbol);
    setWatchlist(updated);
    storageService.saveUserWatchlist(user.id, updated);

    const stock = stocks.find(s => s.symbol === symbol);
    const market = stock?.market || 'UNKNOWN';

    // Delete from Firestore
    try {
      await firebaseRepository.removeWatchlist(user.id, symbol, market);
    } catch (err) {
      console.warn('Firebase remove watchlist failed:', err);
    }

    const name = stock ? stock.name : symbol;
    showToast(`'${name}' 관심종목에서 삭제되었습니다.`, 'info');
  };

  const toggleWatchlist = (symbol: string) => {
    if (watchlist.includes(symbol)) {
      removeFromWatchlist(symbol);
    } else {
      addToWatchlist(symbol);
    }
  };

  const reorderWatchlist = (newOrder: string[]) => {
    setWatchlist(newOrder);
    setWatchlistDetails(prev => {
      const map = new Map(prev.map(p => [p.symbol, p]));
      return newOrder.map(sym => map.get(sym)).filter((p): p is Stock => Boolean(p));
    });

    if (user?.id) {
      storageService.saveUserWatchlist(user.id, newOrder);
      const orders = newOrder.map((symbol, idx) => {
        const stock = stocks.find(s => s.symbol === symbol) || watchlistDetails.find(w => w.symbol === symbol);
        return { symbol, market: stock?.market || 'UNKNOWN', orderIndex: idx };
      });
      firebaseRepository.updateWatchlistOrder(user.id, orders);
    }
    showToast('관심종목 정렬 순서가 저장되었습니다.', 'info');
  };

  const isWatchlisted = useCallback((symbol: string) => watchlistRef.current.includes(symbol), []);
  const getStock = useCallback((symbol: string) => stocksRef.current.find(s => s.symbol === symbol), []);

  // Market Events
  const [marketEvents, setMarketEvents] = useState<MarketEvent[]>(() => storageService.getMarketEvents());

  const addMarketEvent = (eventData: Omit<MarketEvent, 'id' | 'timestamp' | 'active'>) => {
    const newEvent = storageService.broadcastMarketEvent(eventData);
    setMarketEvents(storageService.getMarketEvents());
    showToast(`시장 긴급 이벤트 발령: ${newEvent.title}`, 'warning');
  };

  // Search Modal
  const [isSearchOpen, setIsSearchOpen] = useState<boolean>(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState<boolean>(false);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        setIsSearchOpen(prev => !prev);
      }
      if (e.key === 'Escape') {
        setIsSearchOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Side Chat Panel State (defaults to open on desktop screens, persistent via localStorage)
  const [isSideChatOpen, setIsSideChatOpen] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('bd_side_chat_open');
      if (saved !== null) return saved === 'true';
      // Default to open on desktop viewport (>= 1280px)
      return typeof window !== 'undefined' ? window.innerWidth >= 1280 : true;
    } catch {
      return true;
    }
  });

  const [unreadChatCount, setUnreadChatCount] = useState<number>(0);

  const toggleSideChat = useCallback(() => {
    setIsSideChatOpen(prev => {
      const next = !prev;
      try {
        localStorage.setItem('bd_side_chat_open', String(next));
      } catch {}
      return next;
    });
  }, []);

  // Toasts
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const removeToast = useCallback((id: string) => {
    setToasts(prev => prev.filter(t => t.id !== id));
  }, []);

  const showToast = useCallback((message: string, type: 'success' | 'info' | 'warning' | 'error' = 'info') => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`;
    setToasts(prev => [...prev, { id, type, message }]);
    setTimeout(() => {
      removeToast(id);
    }, 3500);
  }, [removeToast]);

  // -------------------------------------------------------------
  // Price Alerts: Target Price Thresholds in Firestore & Realtime Evaluation
  // -------------------------------------------------------------
  const [priceAlerts, setPriceAlerts] = useState<PriceAlert[]>([]);
  const triggeredAlertIdsRef = useRef<Set<string>>(new Set());

  // Subscribe to user's price alerts from Firestore
  useEffect(() => {
    const currentUid = firebaseUser?.uid || user?.id;
    if (!currentUid) {
      setPriceAlerts([]);
      triggeredAlertIdsRef.current.clear();
      return;
    }

    const unsubscribe = firebaseRepository.subscribeUserPriceAlerts(currentUid, (alerts) => {
      const uniqueAlerts = dedupeById(alerts);
      setPriceAlerts(uniqueAlerts);
      // Synchronize already triggered alerts into the in-memory cache to prevent re-firing
      uniqueAlerts.forEach(a => {
        if (a.isTriggered) {
          triggeredAlertIdsRef.current.add(a.id);
        }
      });
    });

    return () => unsubscribe();
  }, [firebaseUser?.uid, user?.id]);

  // Real-time market price crossing evaluation & Toast notification
  useEffect(() => {
    if (!priceAlerts.length || !stocks.length) return;

    priceAlerts.forEach(alert => {
      // Only process enabled alerts that haven't triggered yet
      if (alert.enabled === false || alert.isTriggered || triggeredAlertIdsRef.current.has(alert.id)) {
        return;
      }

      const currentStock = stocks.find(s => s.symbol === alert.symbol);
      if (!currentStock || !currentStock.price) return;

      const isAboveCrossed = alert.condition === 'above' && currentStock.price >= alert.targetPrice;
      const isBelowCrossed = alert.condition === 'below' && currentStock.price <= alert.targetPrice;

      if (isAboveCrossed || isBelowCrossed) {
        // Prevent duplicate toast notifications on subsequent real-time ticks
        triggeredAlertIdsRef.current.add(alert.id);

        const condLabel = alert.condition === 'above' ? '목표가 돌파(이상)' : '목표가 하락(이하)';
        const toastType = alert.condition === 'above' ? 'success' : 'warning';
        const alertCurrency = inferStockCurrency(alert.symbol, currentStock.market, currentStock.currency);
        
        // Trigger Toast Notification
        showToast(
          `🔔 [${alert.symbolName}] ${condLabel} 도달! 설정가: ${formatMoney(alert.targetPrice, alertCurrency)} / 현재가: ${formatMoney(currentStock.price, alertCurrency)}`,
          toastType
        );

        // Update Firestore document with triggered state
        firebaseRepository.markAlertTriggered(alert.id, currentStock.price).catch(err => {
          console.warn('[AppContext] Failed to update alert trigger in Firestore:', err);
        });

        // Add to persistent notification feed
        const currentUid = firebaseUser?.uid || user?.id;
        if (currentUid) {
          notificationService.createNotification(
            `[${alert.symbolName}] 목표가 도달 알림`,
            `설정하신 목표 가격 ${formatMoney(alert.targetPrice, alertCurrency)}에 도달했습니다. (현재 체결가: ${formatMoney(currentStock.price, alertCurrency)})`,
            'price_target',
            alert.symbol,
            currentUid,
            alert.symbolName
          ).catch(() => {});
        }
      }
    });
  }, [stocks, priceAlerts]);

  const addPriceAlert = async (alert: { symbol: string; symbolName: string; targetPrice: number; condition: 'above' | 'below'; note?: string }) => {
    const currentUid = firebaseUser?.uid || user?.id;
    if (!currentUid) {
      showToast('로그인 후 가격 알림을 설정할 수 있습니다.', 'warning');
      setIsAuthModalOpen(true);
      return;
    }

    try {
      await firebaseRepository.createAlert(currentUid, alert);
      const stockObj = stocks.find(s => s.symbol === alert.symbol);
      const alertCurrency = inferStockCurrency(alert.symbol, stockObj?.market, stockObj?.currency);
      showToast(
        `[${alert.symbolName}] 목표가 ${formatMoney(alert.targetPrice, alertCurrency)} ${alert.condition === 'above' ? '이상' : '이하'} 알림이 등록되었습니다.`,
        'success'
      );
    } catch (err: any) {
      showToast('가격 알림 등록 중 오류가 발생했습니다.', 'error');
      throw err;
    }
  };

  const removePriceAlert = async (alertId: string) => {
    try {
      await firebaseRepository.deleteAlert(alertId);
      triggeredAlertIdsRef.current.delete(alertId);
      showToast('가격 알림이 삭제되었습니다.', 'info');
    } catch {
      showToast('가격 알림 삭제에 실패했습니다.', 'error');
    }
  };

  const togglePriceAlert = async (alertId: string, enabled: boolean) => {
    try {
      await firebaseRepository.toggleAlertEnabled(alertId, enabled);
      showToast(enabled ? '가격 알림이 활성화되었습니다.' : '가격 알림이 비활성화되었습니다.', 'info');
    } catch {
      showToast('알림 상태 변경 실패', 'error');
    }
  };

  // -------------------------------------------------------------
  // Data Pipeline: API -> 서버 -> StockRepository -> Firebase/Cache -> 웹
  // -------------------------------------------------------------
  useEffect(() => {
    // Initial fetch from StockRepository (with L1/L2 cache acceleration)
    stockRepository.getAllStocks().then(res => {
      if (res && res.length > 0) setStocks(res);
    });
    stockRepository.getIndices().then(res => {
      if (res && res.length > 0) setIndices(res);
    });
    stockRepository.getExchangeRate().then(res => {
      if (res) setExchangeRate(res);
    });
  }, []);

  // Real-time stock ticks subscription through StockRepository
  useEffect(() => {
    if (!isSimulatingLiveTicks) return;

    const unsubTicks = stockRepository.subscribeTicks(freshStocks => {
      setStocks(freshStocks);
    });

    const syncMarketHeaders = async () => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      try {
        const [freshIndices, freshExchange] = await Promise.all([
          stockRepository.getIndices(),
          stockRepository.getExchangeRate(),
        ]);
        if (freshIndices && freshIndices.length > 0) {
          setIndices(prev => {
            if (
              prev.length === freshIndices.length &&
              prev.every((p, idx) => {
                const n = freshIndices[idx];
                return p.symbol === n.symbol && p.value === n.value && p.change === n.change &&
                  p.changePercent === n.changePercent && p.dataSource === n.dataSource &&
                  p.isStale === n.isStale && p.lastUpdated === n.lastUpdated;
              })
            ) {
              return prev;
            }
            return freshIndices;
          });
        }
        if (freshExchange) {
          setExchangeRate(prev => {
            if (
              prev.rate === freshExchange.rate &&
              prev.change === freshExchange.change &&
              prev.changePercent === freshExchange.changePercent &&
              prev.timestamp === freshExchange.timestamp
            ) {
              return prev;
            }
            return freshExchange;
          });
        }
      } catch {}
    };

    const indexInterval = setInterval(syncMarketHeaders, 15000);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        syncMarketHeaders();
      }
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibility);
    }

    return () => {
      unsubTicks();
      clearInterval(indexInterval);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibility);
      }
    };
  }, [isSimulatingLiveTicks]);

  const toggleLiveSimulation = useCallback(() => {
    setIsSimulatingLiveTicks(prev => {
      const next = !prev;
      showToast(prev ? '실시간 시세 틱 정지' : '실시간 시세 틱 재개', 'info');
      return next;
    });
  }, [showToast]);

  const contextValue = useMemo<AppContextType>(() => ({
    isDark,
    toggleTheme,
    activeTab,
    setActiveTab,
    selectedSymbol,
    navigateToStock,
    selectedIndexSymbol,
    navigateToIndex,
    clearSelectedIndex,
    selectedPostId,
    setSelectedPostId,
    navigateToPost,
    navigateToPostList,
    communityAuthorFilter,
    setCommunityAuthorFilter,
    navigateToMyPosts,
    publicRoute,
    navigateToStaticPage,
    navigateToInsights,
    clearPublicRoute,
    stocks,
    indices,
    exchangeRate,
    getStock,
    isSimulatingLiveTicks,
    toggleLiveSimulation,
    stockDataSource,
    toggleStockDataSource,
    isStockLoading,
    realtimeStatus,
    checkRealtimeConnection,
    watchlist,
    watchlistDetails,
    addToWatchlist,
    removeFromWatchlist,
    toggleWatchlist,
    reorderWatchlist,
    isWatchlisted,
    refreshWatchlistQuotes,
    marketEvents,
    addMarketEvent,
    firebaseUser,
    isAuthenticated: !!firebaseUser,
    isAuthLoading,
    user,
    isAdmin: !!(user && ['admin', 'superadmin', 'moderator'].includes(user.role || '')),
    updateUser,
    logout,
    requireAuth,
    isAuthModalOpen,
    setIsAuthModalOpen,
    isSearchOpen,
    setIsSearchOpen,
    mobileMenuOpen,
    setMobileMenuOpen,
    isSideChatOpen,
    setIsSideChatOpen,
    toggleSideChat,
    unreadChatCount,
    setUnreadChatCount,
    activeRoomId,
    setActiveRoomId: handleSetActiveRoomId,
    chatMessages,
    setChatMessages,
    loadMoreChatMessages,
    chatMessageLimit,
    registerChatConsumer,
    priceAlerts,
    addPriceAlert,
    removePriceAlert,
    togglePriceAlert,
    toasts,
    showToast,
    removeToast,
  }), [
    isDark, toggleTheme, activeTab, setActiveTab, selectedSymbol, navigateToStock,
    selectedIndexSymbol, navigateToIndex, clearSelectedIndex, selectedPostId,
    navigateToPost, navigateToPostList, communityAuthorFilter, navigateToMyPosts,
    publicRoute, navigateToStaticPage, navigateToInsights, clearPublicRoute,
    stocks, indices, exchangeRate, getStock, isSimulatingLiveTicks, toggleLiveSimulation,
    stockDataSource, toggleStockDataSource, isStockLoading, realtimeStatus, checkRealtimeConnection,
    watchlist, watchlistDetails, addToWatchlist, removeFromWatchlist, toggleWatchlist,
    reorderWatchlist, isWatchlisted, refreshWatchlistQuotes, marketEvents, addMarketEvent,
    firebaseUser, isAuthLoading, user, updateUser, logout, requireAuth,
    isAuthModalOpen, isSearchOpen, mobileMenuOpen, isSideChatOpen, toggleSideChat, unreadChatCount,
    activeRoomId, handleSetActiveRoomId, chatMessages, loadMoreChatMessages, chatMessageLimit,
    registerChatConsumer, priceAlerts, addPriceAlert, removePriceAlert, togglePriceAlert,
    toasts, showToast, removeToast,
  ]);

  return (
    <AppContext.Provider value={contextValue}>
      {children}
    </AppContext.Provider>
  );
};

export const useApp = () => {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error('useApp must be used within an AppProvider');
  }
  return context;
};
