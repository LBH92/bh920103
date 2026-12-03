export interface Stock {
  symbol: string;
  name: string;
  market: 'KOSPI' | 'KOSDAQ' | 'US' | 'COIN';
  sector: string;
  price: number;
  change: number;
  changePercent: number;
  volume: number;
  volumeRatio: number; // vs 20-day avg (e.g., 340% for volume surge)
  tradingValue: number; // in 억 원 (KRW) or 백만 달러 (USD)
  high52w: number;
  low52w: number;
  marketCap: number; // in 조/억 원 (KRW) or 억 달러 (USD)
  per: number;
  pbr: number;
  eps: number;
  dividendYield: number;
  openPrice: number;
  highPrice: number;
  lowPrice: number;
  prevClose: number;
  foreignNetBuy?: number | null; // 외인 순매수 (억 원)
  instNetBuy?: number | null; // 기관 순매수 (억 원)
  individualNetBuy?: number | null; // 개인 순매수 (억 원)
  foreignNetBuyAmountMillion?: number | null; // 외인 순매수 원시 금액 (백만원)
  instNetBuyAmountMillion?: number | null; // 기관 순매수 원시 금액 (백만원)
  individualNetBuyAmountMillion?: number | null; // 개인 순매수 원시 금액 (백만원)
  foreignNetBuyQty?: number | null; // 외인 순매수 수량 (주)
  instNetBuyQty?: number | null; // 기관 순매수 수량 (주)
  individualNetBuyQty?: number | null; // 개인 순매수 수량 (주)
  investorUnit?: '억원' | '백만원' | '주' | '천주';
  investorQtyUnit?: '주' | '천주';
  investorDataSource?: string;
  investorBaseDate?: string;
  investorUpdateTime?: string;
  investorDataAvailable?: boolean;
  candles: CandleData[];
  sparkline: number[];
  currency?: 'KRW' | 'USD' | 'USDT' | 'BTC';
  exchange?: string;
  delayStatus?: string;
  delayLabel?: string;
  marketSession?: 'REGULAR' | 'PRE' | 'POST' | 'CLOSED';
  lastUpdated?: string;
  dataSource?: 'kiwoom' | 'yahoo' | 'upbit' | 'binance' | 'mock';
  nameEn?: string;
  productType?: 'EQUITY' | 'ETF' | 'ADR' | 'INDEX' | 'SPOT';
  tradingPair?: string;
  baseCurrency?: string;
  quoteCurrency?: string;
  warning?: boolean;
  quoteAvailable?: boolean;
  isStale?: boolean;
}

export interface CandleData {
  time: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export type ChartCandleType = 'minute' | 'day' | 'week' | 'month';

export type KiwoomChartPeriod =
  | '1m' | '5m' | '15m' | '30m' | '1h' | 'day' | 'week' | 'month'
  | '1d' | '1w' | '1mo' | '3mo' | '6mo' | 'ytd' | '1y' | '3y' | '5y' | 'all';

export interface KiwoomChartResponse {
  symbol: string;
  period: KiwoomChartPeriod | string;
  periodLabel: string;
  candleType?: ChartCandleType;
  interval?: string;
  trId: string;
  ticScope?: string;
  supported: boolean;
  candles: CandleData[];
  currentPrice?: number;
  lastCandleClose?: number;
  selectedDateClose?: number;
  selectedDate?: string;
  isHistoricalView?: boolean;
  isStale?: boolean;
  marketStatus?: 'OPEN' | 'CLOSED' | 'DELAYED';
  source: 'kiwoom' | 'yahoo' | 'upbit' | 'binance' | 'mock';
  cached: boolean;
  timestamp: number;
  error?: string | null;
  serverIp?: string;
  currency?: 'KRW' | 'USD' | 'USDT' | 'BTC';
}

export interface StockIndex {
  symbol: 'KOSPI' | 'KOSDAQ';
  name: string;
  value: number;
  change: number;
  changePercent: number;
  high: number;
  low: number;
  open?: number;
  prevClose?: number;
  volume: number; // 천 주
  tradingValue: number; // 조 원
  advanceCount: number; // 상승 종목수
  declineCount: number; // 하락 종목수
  unchangedCount?: number; // 보합 종목수
  sparkline: number[];
  lastUpdated?: string;
  dataSource?: 'kiwoom' | 'yahoo' | 'cache' | 'mock';
  isStale?: boolean;
}

export type IndexChartPeriod = '1d' | '1mo' | '3mo' | '1y' | '3y' | 'day';

export interface IndexChartResponse {
  symbol: 'KOSPI' | 'KOSDAQ';
  name: string;
  period: IndexChartPeriod;
  periodLabel: string;
  candles: CandleData[];
  currentValue: number;
  prevClose: number;
  change: number;
  changePercent: number;
  high: number;
  low: number;
  volume: number;
  tradingValue: number;
  lastUpdated: string;
  dataSource: 'kiwoom' | 'yahoo' | 'cache' | 'mock';
  trId?: string;
  isStale?: boolean;
  error?: string | null;
}

export interface ExchangeRate {
  currency: string;
  baseCurrency?: 'USD' | string;
  quoteCurrency?: 'KRW' | string;
  pair?: string;
  name: string;
  rate: number;
  change: number;
  changePercent: number;
  high: number;
  low: number;
  sparkline: number[];
  lastUpdated?: string;
  timestamp?: number;
  status?: 'ok' | 'delayed' | 'stale' | 'error' | 'unavailable';
  isStale?: boolean;
  provider?: string;
  errorMessage?: string;
}

export interface MarketEvent {
  id: string;
  type: 'sidecar' | 'circuit_breaker' | 'disclosure' | 'earnings' | 'macro';
  title: string;
  description: string;
  market?: 'KOSPI' | 'KOSDAQ' | 'US' | 'ALL';
  symbol?: string;
  symbolName?: string;
  timestamp: string; // 표기 시간 (e.g., 2024.08.05 11:00 KST)
  severity: 'urgent' | 'warning' | 'info';
  active: boolean; // 현재 장중 발동 상태 여부 (실제 실시간 확인 데이터가 있을 때만 true)
  sidecarType?: 'BUY' | 'SELL'; // 매수 사이드카 / 매도 사이드카
  triggerDateTime?: string; // 발동 기준 일시 (YYYY-MM-DD HH:mm:ss KST)
  sourceUrl?: string; // 신뢰할 수 있는 공식 거래소/보도 출처 URL
  lastVerifiedAt?: string; // 데이터 마지막 확인 시각
  isHistorical?: boolean; // 과거 실제 발동 기록 여부
  verifiedStatus?: 'VERIFIED_OFFICIAL' | 'INACTIVE' | 'UNVERIFIABLE'; // 데이터 검증 상태
}

export interface OrderBookLevel {
  price: number;
  volume: number;
  change: number;
  changePercent: number;
  barPercent: number;
}

export interface OrderBook {
  symbol: string;
  currentPrice: number;
  asks: OrderBookLevel[]; // 매도 호가 (10 levels, sorted descending)
  bids: OrderBookLevel[]; // 매수 호가 (10 levels, sorted descending)
  totalAskVolume: number;
  totalBidVolume: number;
  bestAskPrice?: number; // 최우선 매도호가 (Ask 1: 매수 체결 기준가)
  bestBidPrice?: number; // 최우선 매수호가 (Bid 1: 매도 체결 기준가)
  timestamp?: string;
  status?: string;
  dataSource?: string;
  message?: string;
}

export interface StockNews {
  id: string;
  title: string;
  summary: string;
  source: string;
  time: string;
  pubDate?: string;
  publishedAt?: number;
  timeAgo?: string;
  url: string;
  relatedSymbols?: string[];
  relatedSymbolName?: string;
  category?: string;
  sentiment?: 'positive' | 'negative' | 'neutral';
}

export type UserRole = 'user' | 'moderator' | 'admin' | 'superadmin';

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  avatar: string;
  role: UserRole;
  tier: string;
  joinedDate: string;
  bio: string;
  postCount: number;
  commentCount: number;
  winRate?: number;
  status?: 'active' | 'suspended' | 'deleted';
  createdAt?: string;
  chatRestricted?: boolean;
  chatMutedUntil?: string;
  suspendedReason?: string;
  lastLoginAt?: string;
  reportedCount?: number;
  reportSubmitCount?: number;
  level: number;
  title: string; // Current selected title
  badge: string; // Current selected badge
  badges: string[]; // List of all acquired badges
}

export interface WatchlistBuyEntry {
  id: string;
  price: number;
  quantity: number;
  date: string; // YYYY-MM-DD
}

export interface WatchlistItem {
  symbol: string;
  name: string;
  market?: string;
  exchange?: string;
  currency?: 'KRW' | 'USD' | 'USDT' | 'BTC';
  addedAt: string;
  memo?: string;
  targetPrice?: number;
  buyEntries: WatchlistBuyEntry[];
}

export type PostCategory = 'free' | 'discussion' | 'market' | 'invest' | 'qa' | 'notice';

export interface CommunityPost {
  id: string;
  author: {
    id: string;
    name: string;
    avatar: string;
    badge: string;
    tier: string;
    level: number;
    title: string;
  };
  category: PostCategory;
  title: string;
  content: string;
  symbol?: string;
  symbolName?: string;
  likes: number;
  likedBy?: string[];
  views: number;
  commentsCount: number;
  createdAt: string;
  updatedAt?: string;
  isHot?: boolean;
  isNotice?: boolean;
  tags: string[];
  comments?: CommentItem[];
  status?: 'published' | 'hidden' | 'deleted';
  isDeleted?: boolean;
}

export interface CommentItem {
  id: string;
  postId: string;
  author: {
    id: string;
    name: string;
    avatar: string;
    badge: string;
  };
  content: string;
  createdAt: string;
  updatedAt?: string;
  likes: number;
  likedBy?: string[];
  status?: 'published' | 'hidden' | 'deleted';
}

export interface ReportItem {
  id: string;
  reporterId: string;
  reporterName: string;
  targetType: 'post' | 'comment' | 'chat' | 'user';
  targetId: string;
  postId?: string;
  targetTitle?: string;
  targetContent: string;
  targetAuthorName: string;
  reason: string;
  createdAt: string;
  status: 'pending' | 'resolved' | 'dismissed';
}

export interface ChatRoomInfo {
  id: string;
  name: string;
  desc: string;
  icon: string;
  count?: number;
  category?: string;
  creatorId?: string;
  creatorName?: string;
  symbol?: string;
  createdAt?: string;
}

export interface ChatMessage {
  id: string;
  roomId: string;
  symbol?: string;
  author: {
    id: string;
    name: string;
    avatar: string;
    role?: string;
  };
  message: string;
  imageUrl?: string;
  imageMeta?: {
    fileType: string;
    fileSize: number;
    fileName?: string;
    width?: number;
    height?: number;
  };
  timestamp: string;
  createdAt?: string;
  sentiment?: 'bull' | 'bear' | 'neutral';
  likes: number;
  tempId?: string;
  _sortTime?: number;
  isDeleted?: boolean;
  status?: 'sending' | 'sent' | 'failed';
}

export interface PriceAlert {
  id: string;
  uid?: string;
  symbol: string;
  symbolName: string;
  targetPrice: number;
  condition: 'above' | 'below';
  createdAt: string;
  isTriggered: boolean;
  triggeredAt?: string;
  triggeredPrice?: number;
  enabled?: boolean;
  note?: string;
}

export type AlertRuleType =
  | 'price_rise'           // 가격 상승
  | 'price_fall'           // 가격 하락
  | 'volume_spike'         // 거래량 급증
  | 'trading_value_spike'  // 거래대금 급증
  | 'related_news'         // 관련 뉴스
  | 'market_event'         // 시장 이벤트
  | 'price_target'         // 목표가 도달
  | 'high_low';            // 신고가/신저가

export interface UserAlertRule {
  id: string;
  uid: string;
  symbol: string;
  symbolName: string;
  type: AlertRuleType;
  value: number; // 직접 입력한 기준값 (예: 5.0, 3.0, 200, 3000)
  condition?: 'above' | 'below' | 'event';
  enabled: boolean;
  createdAt: string;
  lastTriggeredAt?: number;
}

export interface AppNotification {
  id: string;
  uid: string;
  alertId?: string;
  type: AlertRuleType | 'system';
  title: string;
  message: string;
  stockSymbol?: string;
  stockName?: string;
  reason?: string; // 감지 사유
  metrics?: {
    currentValue?: number;
    threshold?: number;
    unit?: string;
    price?: number;
    change?: number;
    changePercent?: number;
    volume?: number;
    tradingValue?: number;
    volumeRatio?: number;
    indexValue?: number;
    market?: string;
    sidecarStatus?: string;
    isRealtime?: boolean;
    delayLabel?: string;
    basis?: 'daily_close' | 'short_term' | 'volume_20d' | 'target_price' | 'news' | 'calendar' | 'market_session';
    deepLinkTab?: 'stocks' | 'news' | 'calendar' | 'alerts' | 'insight';
  };
  targetType: 'stock' | 'market' | 'general' | 'news' | 'calendar';
  read: boolean; // 읽음 / 읽지 않음 상태 구분
  createdAt: string;
  timestamp: string;
}

export interface UserNotificationSettings {
  uid: string;
  masterEnabled?: boolean;              // 전체 알림 ON/OFF
  browserPushEnabled: boolean;          // 브라우저/앱 푸시 알림
  surgeGainEnabled: boolean;            // 급상승 알림
  surgeGainThreshold: number;           // 급등 기준 등락률 (%) 기본 5.0
  surgeLossEnabled: boolean;            // 급락 알림
  surgeLossThreshold: number;           // 급락 기준 등락률 (%) 기본 -5.0
  shortTermSurgeEnabled?: boolean;      // 단기 급등락 알림 (5분 윈도우)
  shortTermThreshold?: number;          // 단기 급등락 기준 (%) 기본 3.0
  watchlistAlertEnabled?: boolean;      // 관심종목 주가 변동 알림
  targetPriceEnabled?: boolean;         // 목표가 상향·하향 돌파 알림
  volumeSurgeEnabled: boolean;          // 거래량 급증 알림
  volumeSurgeThreshold: number;         // 거래량 급증 기준 (%) 기본 200
  newsAlertEnabled?: boolean;           // 관심종목 주요 뉴스 알림
  economicAlertEnabled?: boolean;       // 주요 경제지표 발표 알림
  marketOpenCloseEnabled?: boolean;     // 국내·미국 증시 개장·마감 알림
  markets?: {
    kr: boolean;
    us: boolean;
    coin: boolean;
  };
  cooldownMinutes: number;              // 동일 종목 재알림 방지 쿨다운 시간(분)
  soundEnabled: boolean;                // 알림 효과음 재생
  quietHoursEnabled: boolean;           // 방해금지 시간대 설정
  quietHoursStart: string;              // 방해금지 시작 e.g. "22:00"
  quietHoursEnd: string;                // 방해금지 종료 e.g. "08:00"
  updatedAt: string;
}

export interface StockSmartAlert {
  id: string;
  symbol: string;
  symbolName: string;
  rise5Percent: boolean;      // ☑ +5% 상승
  fall5Percent: boolean;      // ☑ -5% 하락
  volume200Percent: boolean;  // ☑ 거래량 200%
  newsAlert: boolean;         // ☑ 뉴스 발생
  aiBriefingAlert: boolean;   // ☑ AI 브리핑
  targetPrice?: number;       // ☑ 목표가 설정
  highLowAlert: boolean;      // ☑ 신고가/신저가 알림
  updatedAt: string;
}

export interface AdminReport {
  id: string;
  type: 'post' | 'comment' | 'chat' | 'user';
  targetId: string;
  targetTitle: string;
  targetContent?: string;
  targetAuthorId?: string;
  targetAuthorName?: string;
  reportedBy: string;
  reporterId?: string;
  reason: string;
  status: 'pending' | 'investigating' | 'resolved' | 'dismissed';
  handlerName?: string;
  handledAt?: string;
  actionTaken?: string;
  createdAt: string;
}

export interface AdminNotice {
  id: string;
  title: string;
  content: string;
  author: string;
  authorId?: string;
  isPinned: boolean;
  category: 'system' | 'event' | 'service' | 'maintenance';
  viewCount: number;
  createdAt: string;
}

export interface BannedWordItem {
  id: string;
  word: string;
  reason: string;
  severity: 'warning' | 'block' | 'mute';
  addedBy: string;
  createdAt: string;
}

export interface SystemMetricInfo {
  status: 'HEALTHY' | 'DEGRADED' | 'CRITICAL';
  cpuUsage: number;
  memoryUsage: number;
  uptimeSeconds: number;
  activeSockets: number;
  activeAlertRules: number;
  unprocessedReports: number;
  dbStatus: 'CONNECTED' | 'DISCONNECTED';
  geminiApiStatus: 'READY' | 'UNCONFIGURED';
  lastCheckedAt: string;
}

export type AdminSubTab = 
  | 'dashboard'
  | 'users'
  | 'posts'
  | 'comments'
  | 'reports'
  | 'chat'
  | 'notices'
  | 'filters'
  | 'alerts'
  | 'market'
  | 'logs'
  | 'settings'
  | 'ads'
  | 'ads_stats'
  | 'inquiries'
  | 'insights';

export interface AdminLogItem {
  id: string;
  adminId: string;
  adminName: string;
  adminRole: UserRole;
  action: string;
  targetType: 'user' | 'post' | 'comment' | 'chat' | 'notice' | 'filter' | 'alert' | 'setting' | 'system';
  targetId: string;
  targetTitle?: string;
  details?: string;
  beforeData?: any;
  afterData?: any;
  createdAt: string;
  timestamp: number;
}

export interface AdminSettingItem {
  key: string;
  label: string;
  value: any;
  type: 'boolean' | 'string' | 'number' | 'select';
  options?: { label: string; value: any }[];
  description: string;
  category: 'system' | 'community' | 'chat' | 'ai' | 'market';
  updatedBy: string;
  updatedAt: string;
}

export interface AdminFilterItem {
  id: string;
  word: string;
  category: string;
  enabled: boolean;
  action: 'block' | 'review' | 'replace';
  severity: 'warning' | 'block' | 'mute';
  hitCount?: number;
  createdBy: string;
  createdAt: string;
}

export interface AdminNotificationItem {
  id: string;
  targetType: 'all' | 'user' | 'stock' | 'market' | 'system';
  targetId?: string;
  targetName?: string;
  title: string;
  message: string;
  priority: 'normal' | 'high' | 'urgent';
  createdBy: string;
  createdAt: string;
  sentCount?: number;
  status: 'sent' | 'scheduled';
}

export type MarketFilterType = 'ALL' | 'KOSPI' | 'KOSDAQ' | 'US' | 'COIN';
export type RankingSortType = 'change_rise' | 'change_fall' | 'volume' | 'trading_value';

export interface StockRankingItem {
  rank: number;
  symbol: string;
  name: string;
  market: 'KOSPI' | 'KOSDAQ' | 'US' | 'COIN';
  sector: string;
  price: number;
  change: number;
  changePercent: number;
  volume: number;
  tradingValue: number; // in 억 원
  openPrice?: number;
  highPrice?: number;
  lowPrice?: number;
  prevClose?: number;
}

export interface StockRankingResponse {
  market: MarketFilterType;
  sort: RankingSortType;
  total: number;
  items: StockRankingItem[];
  lastUpdated: string;
  isStale?: boolean;
  dataSource: 'kiwoom' | 'live' | 'cache';
  trId?: string;
  kiwoomNotice?: string;
}

export type ViewTab = 'home' | 'stocks' | 'ranking' | 'insight' | 'watchlist' | 'portfolio' | 'community' | 'chat' | 'alerts' | 'news' | 'profile' | 'admin' | 'calendar' | 'inquiry' | 'compare' | 'games';

// ==========================================
// Market Calendar & Schedule Types
// ==========================================
export type CalendarMarket = 'ALL' | 'KR' | 'US';
export type CalendarEventType = 'HOLIDAY' | 'ECONOMIC' | 'EARNINGS' | 'DIVIDEND';
export type CalendarEventImportance = 'HIGH' | 'MEDIUM' | 'LOW';
export type CalendarEventStatus = 'CONFIRMED' | 'ESTIMATED' | 'CANCELLED';

export interface CalendarEvent {
  id: string;
  title: string;
  market: 'KR' | 'US' | 'GLOBAL';
  type: CalendarEventType;
  importance: CalendarEventImportance;
  symbol?: string;
  symbolName?: string;
  date: string; // YYYY-MM-DD (KST date)
  startDateTime: string; // ISO 8601 string
  allDay: boolean;
  timeKST: string; // e.g. "21:30" or "종일"
  localTime?: string; // e.g. "08:30 EDT" (미국 현지 시간 및 서머타임)
  status: CalendarEventStatus;
  source: string; // Official source identifier (e.g. "한국거래소(KRX)", "한국은행(BOK)", "미국 연준(Fed)", "미국 노동통계국(BLS)", "기업 IR/공시")
  sourceUrl?: string;
  description?: string;
  forecast?: string;
  previous?: string;
  actual?: string;
  dividendAmount?: string;
  dividendYield?: string;
  isEarlyClose?: boolean;
  closeTime?: string;
  updatedAt: string;
}

export interface CalendarSummary {
  todayEvents: CalendarEvent[];
  weekEvents: CalendarEvent[];
  upcomingHighImpact: CalendarEvent[];
  counts: {
    totalThisMonth: number;
    holidays: number;
    economic: number;
    earnings: number;
    dividends: number;
  };
  serverTime: string;
}

export interface CalendarAlertSettings {
  enabled: boolean;
  timings: ('1d' | '1h' | '15m')[];
  types: CalendarEventType[];
  markets: ('KR' | 'US')[];
  watchlistOnly: boolean;
  browserPushEnabled: boolean;
  updatedAt?: string;
}

// ==========================================
// Virtual Holdings (가상 보유 내역) Types
// ==========================================
export interface VirtualHolding {
  id: string; // Document ID (e.g. `${uid}_${symbol}`)
  uid: string; // User ID
  symbol: string; // e.g. "005930" or "AAPL"
  name: string; // 종목명
  market: string; // "KOSPI" | "KOSDAQ" | "US" | "GLOBAL"
  exchange?: string;
  currency: 'KRW' | 'USD';
  quantity: number; // 총 보유 수량
  avgBuyPrice: number; // 평균 매입가
  totalBuyAmount: number; // 총 매입금액 (quantity * avgBuyPrice)
  buyDate: string; // 최초 매수일 (YYYY-MM-DD)
  entryExchangeRate?: number; // USD 매수 시 기준 환율 (환차익/종목손익 분리용)
  memo?: string; // 투자 메모
  createdAt: string;
  updatedAt: string;
}

export interface VirtualHoldingTrade {
  id: string;
  uid: string;
  holdingId?: string;
  symbol: string;
  name: string;
  currency?: 'KRW' | 'USD';
  exchangeRate?: number;
  tradeType: 'BUY' | 'ADD_BUY' | 'SELL';
  price: number;
  quantity: number;
  totalAmount: number;
  tradeDate: string; // YYYY-MM-DD
  realizedProfit?: number; // 매도 시 실현손익
  realizedProfitRate?: number; // 매도 시 실현수익률 (%)
  fee?: number; // 거래 수수료
  tax?: number; // 증권거래세
  memo?: string; // 매매 사유/메모
  createdAt: string;
}

// ==========================================
// Mock Investment (모의 투자) Types
// ==========================================
export interface MockAccount {
  uid: string;
  initialBalance: number; // 초기 가상 자금 (기본 100,000,000 KRW)
  currentCash: number; // 보유 원화 현금 / 예수금 (KRW)
  initialBalanceUsd?: number; // 초기 가상 외화 자금 (기본 100,000 USD)
  currentCashUsd?: number; // 보유 외화 현금 / 예수금 (USD)
  commissionRate: number; // 매매 수수료율 (기본 0.015% = 0.00015, 설정 가능)
  taxRate: number; // 매도시 증권거래세율 (기본 0.18% = 0.0018, 설정 가능)
  createdAt: string;
  updatedAt: string;
}

export interface MockPosition {
  id: string; // Document ID: `${uid}_${symbol}`
  uid: string;
  symbol: string;
  name: string;
  market: string;
  exchange?: string;
  currency: 'KRW' | 'USD';
  quantity: number;
  avgBuyPrice: number;
  totalInvested: number;
  entryExchangeRate?: number;
  updatedAt: string;
}

export interface MockOrderFill {
  price: number;
  quantity: number;
  amount: number;
  level: number;
  executedAt: string;
}

export interface MockOrder {
  id: string;
  uid: string;
  symbol: string;
  name: string;
  orderType: 'BUY' | 'SELL';
  orderKind?: 'MARKET' | 'LIMIT';
  status?: 'FILLED' | 'PARTIALLY_FILLED' | 'PENDING' | 'CANCELLED' | 'REJECTED';
  price: number;
  quantity: number;
  requestedQuantity?: number;
  filledQuantity?: number;
  unfilledQuantity?: number;
  totalAmount: number;
  fee: number;
  tax: number;
  settledAmount: number; // BUY: total + fee, SELL: total - fee - tax
  realizedProfit?: number; // SELL: (price - avgBuyPrice) * qty - fee - tax
  realizedProfitRate?: number;
  reason?: string; // 매매 사유
  executedAt: string;
  currency: 'KRW' | 'USD';
  exchangeRate?: number;
  idempotencyKey?: string;
  quoteSource?: string;
  quoteTimestamp?: string;
  isDelayedQuote?: boolean;
  rejectReason?: string;
  fills?: MockOrderFill[];
}

export interface TradingFeeSettings {
  commissionRatePercent: number; // 예: 0.015 (%)
  taxRatePercent: number; // 예: 0.18 (%)
}

// ==========================================
// Historical Simulation (과거 차트 매매 시뮬레이션)
// ==========================================
export interface HistoricalSimulationScenario {
  id: string;
  name: string; // e.g. "시나리오 A: 목표가 +10% / 손절가 -5%"
  targetRate?: number; // e.g. 10 (%)
  targetPrice?: number;
  stopLossRate?: number; // e.g. -5 (%)
  stopLossPrice?: number;
  customExitDate?: string;
  customExitPrice?: number;
  exitDate?: string;
  exitPrice?: number;
  exitReason: string; // "목표가 도달" | "손절가 이탈" | "지정일 매도" | "보유 중(미도달)"
  grossProfit: number;
  fee: number;
  tax: number;
  netProfit: number;
  returnRate: number;
  holdingDays: number;
  isHit: boolean;
  
  // New Fields for MDD/CAGR
  mdd?: number; // %
  cagr?: number; // %
}

export interface HistoricalSimulationRecord {
  id: string;
  uid: string;
  symbol: string;
  stockName: string;
  market: string;
  entryDate: string;
  entryPrice: number;
  quantity: number;
  totalInvestment: number;
  investmentType: 'LUMP_SUM' | 'RECURRING'; // New Field
  recurringAmount?: number; // New Field
  recurringFrequency?: 'MONTHLY'; // New Field
  selectedExitDate?: string;
  selectedExitPrice?: number;
  netProfit?: number;
  returnRate?: number;
  holdingDays?: number;
  scenarios: HistoricalSimulationScenario[];
  notes?: string;
  createdAt: string;
}

export type GlobalMarketCategory = 
  | 'domestic' 
  | 'us' 
  | 'asia' 
  | 'europe' 
  | 'crypto' 
  | 'commodity' 
  | 'forex' 
  | 'rates' 
  | 'macro';

export interface GlobalMarketItem {
  id: string;
  category: 'us' | 'asia' | 'europe' | 'forex' | 'rates' | 'crypto' | 'commodity' | 'macro' | 'domestic';
  name: string;
  symbol: string;
  value: number;
  displayValue?: string;
  change: number;
  changePercent: number;
  currency: string;
  unit?: string;
  high?: number;
  low?: number;
  open?: number;
  prevClose?: number;
  volume?: number;
  tradingValue?: number;
  sparkline?: number[];
  provider: string;
  delayStatus: 'delayed_15m' | 'delayed_20m' | 'official_close' | 'official_notice' | 'realtime' | 'annual' | 'monthly';
  delayLabel: string;
  isRealtime: boolean;
  marketSession?: 'OPEN' | 'CLOSED' | 'PRE' | 'POST';
  marketTime?: string;
  lastUpdated: string;
  status: 'ok' | 'delayed' | 'error' | 'unavailable';
  errorMessage?: string;
  notes?: string;
  license?: string;
}

export interface ProviderMetadata {
  name: string;
  assetScope: string;
  cost: string;
  license: string;
  updateFrequency: string;
  officialSourceUrl: string;
}

export interface GlobalMarketSummaryResponse {
  groups: {
    domestic?: GlobalMarketItem[];
    us: GlobalMarketItem[];
    asia: GlobalMarketItem[];
    europe: GlobalMarketItem[];
    crypto: GlobalMarketItem[];
    commodity: GlobalMarketItem[];
    forex: GlobalMarketItem[];
    rates: GlobalMarketItem[];
    macro: GlobalMarketItem[];
  };
  fetchedAt: string;
  cached: boolean;
  providerInfo: {
    primary: string;
    description: string;
    disclaimer: string;
  };
  providers?: ProviderMetadata[];
}

// ==========================================
// User Personal AI Connection (개인 AI 계정 연결) Types
// ==========================================
export type AiProviderType = 'gemini';

export interface UserAiConnectionStatus {
  connected: boolean;
  provider: AiProviderType;
  model: string;
  connectedAt?: string;
  keyMasked?: string;
  verified: boolean;
  lastUsedAt?: string;
  callCount?: number;
  rateLimitStatus?: string;
  officialBillingNotice: string;
}

export interface UserAiConnectionUpdateRequest {
  apiKey: string;
  model?: string;
}

// Root Superadmin identification constants (Client-safe)
export const ROOT_SUPERADMIN_UID = 'lr018vf8CcW5fAv707vsl77qJy53';
export const ROOT_SUPERADMIN_EMAIL = 'byunghyunlim92@gmail.com';

// ==========================================
// Market Heatmap Types
// ==========================================
export interface HeatmapStockItem {
  symbol: string;
  name: string;
  nameEn: string;
  market: 'KR' | 'US';
  exchange: 'KOSPI' | 'KOSDAQ' | 'NASDAQ' | 'NYSE';
  sector: string;
  price: number;
  currency: 'KRW' | 'USD';
  marketCap: number; // in KRW 억 or USD million
  formattedMarketCap: string;
  changePercent1D: number;
  changePercent1M: number;
  changePercent1Y: number;
  delayStatus?: 'realtime' | 'delayed_15m';
  status?: 'realtime' | 'delayed' | 'closed';
  lastUpdated: string;
  baseline: {
    price1DPrev: number;
    price1MPrev: number;
    price1YPrev: number;
  };
}

export interface HeatmapResponse {
  market: 'ALL' | 'KR' | 'US' | 'KOSPI' | 'KOSDAQ' | 'NASDAQ' | 'NYSE';
  period: '1D' | '1M' | '1Y';
  items: HeatmapStockItem[];
  meta: {
    krMarketStatus: 'OPEN' | 'CLOSED';
    usMarketStatus: 'OPEN' | 'CLOSED';
    serverTimeKST: string;
    serverTimeEST: string;
    calculationBaseline: string;
    totalTracked: number;
    source: string;
    lastUpdated: string;
  };
}

export interface Inquiry {
  id: string;
  userId: string;
  userName: string;
  type: 'account' | 'technical' | 'market' | 'other';
  title: string;
  content: string;
  contact?: string;
  status: 'pending' | 'processing' | 'answered';
  answer?: string;
  createdAt: string;
  updatedAt?: string;
}
export interface Advertisement {
  id: string;
  name: string;
  advertiser: string;
  type: 'image' | 'text';
  location: 'top_banner' | 'sidebar' | 'content_card';
  imageUrl?: string;
  textTitle?: string;
  textDescription?: string;
  ctaText?: string;
  url: string;
  startDate: string;
  endDate: string;
  priority: number;
  intervalMs?: number;
  isActive: boolean;
  createdAt: string;
}




export interface CurrencyPortfolioBreakdown {
  currency: 'KRW' | 'USD';
  totalAssets: number;
  totalCash: number;
  totalInvested: number;
  evaluationAmount: number;
  unrealizedPnL: number;
  realizedPnL: number;
  totalPnL: number;
  roi: number;
  holdingsCount: number;
}

export interface PortfolioSummary {
  totalAssets: number; // 평가금액 + 현금 (KRW 환산 기준; 환율 미확인 시 KRW만 합산)
  totalCash: number;
  totalInvested: number;
  evaluationAmount: number; // 보유 종목 평가 합계
  unrealizedPnL: number;
  realizedPnL: number;
  totalPnL: number;
  roi: number;
  currency: 'KRW' | 'USD';
  krw?: CurrencyPortfolioBreakdown;
  usd?: CurrencyPortfolioBreakdown;
  fxRate?: number | null;
  fxTimestamp?: string;
  fxValid?: boolean;
  fxStatus?: string;
  stockPnLKRW?: number | null;
  fxPnLKRW?: number | null;
  hasEntryFxData?: boolean;
  holdings: PortfolioHolding[];
  sectorAllocations: { sector: string; amount: number; weight: number }[];
  marketAllocations: { market: string; amount: number; weight: number }[];
  lastUpdated: string;
}

export interface PortfolioHolding {
  id?: string;
  symbol: string;
  name: string;
  quantity: number;
  avgBuyPrice: number;
  currentPrice: number;
  marketValue: number;
  unrealizedPnL: number;
  unrealizedPnLRate: number;
  weight: number; // 포트폴리오 내 비중 (%)
  sector: string;
  market: 'KOSPI' | 'KOSDAQ' | 'US';
  exchange?: string;
  currency: 'KRW' | 'USD';
}

export interface DisclosureEvent {
  id: string;
  symbol: string;
  title: string;
  date: string;
  type: '유상증자' | '전환사채' | '신주인수권부사채' | '자사주' | '계약' | '실적' | '기타';
  link: string;
  summary?: string;
  riskLevel: 'high' | 'medium' | 'low';
}

export interface QuoteResult {
  symbol: string;
  name: string;
  price: number;
  change: number;
  changePercent: number;
  currency: 'KRW' | 'USD';
  market: string;
  exchange?: string;
  delayLabel: string;
  isRealtime: boolean;
  provider: string;
  status: 'ok' | 'delayed' | 'error' | 'unavailable';
  asOf: string;
  quoteTimestamp?: number;
  bestAskPrice: number;
  bestBidPrice: number;
}

export * from './insights';
