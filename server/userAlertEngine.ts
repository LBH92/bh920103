/**
 * Server-Side User Stock Alert Evaluation Engine (V1.0 Production Grade)
 *
 * Evaluates shared server-side market data (Kiwoom / Yahoo / Upbit / RSS News / Calendar)
 * against per-user preferences and rules without per-client quote polling.
 *
 * Supported Alert Types (8 Categories):
 * 1. KR / US / COIN Surge (Daily Close % & Short-Term 5m Surge clearly distinguished)
 * 2. KR / US / COIN Drop (Daily Close % & Short-Term 5m Drop clearly distinguished)
 * 3. Watchlist Price Fluctuation
 * 4. Target Price Breakout (Above / Below)
 * 5. Volume Surge (Verifiable 20-day / same-time average ratio)
 * 6. Watchlist Major News
 * 7. KR / US Market Open & Close
 * 8. Major Economic Indicator Releases
 *
 * Safeguards:
 * - Atomic disk persistence (`server/data/alert-engine-state.json`) survives PM2 restarts.
 * - Deduplication + Cooldown + Hysteresis Threshold Re-cross Reset.
 * - Stale / closed / zero-price / mock-data quote rejection.
 * - Explicit Live vs Delayed tagging (`[실시간]` / `[15분 지연]`) on every alert.
 * - DND (Quiet Hours) enforcement in KST (Asia/Seoul).
 * - Strict UID data isolation.
 */

import fs from 'fs';
import path from 'path';
import { Stock, StockIndex, UserAlertRule as AlertRule, AppNotification, UserNotificationSettings } from '../src/types';
import { NewsItem } from './newsApiService';
import { fcmServerService } from './fcmServerService';
import { calendarAlertService } from './calendarAlertService';
import { marketCalendarService } from './marketCalendarService';

export type MarketBucket = 'kr' | 'us' | 'coin';

export interface QuoteFreshnessMeta {
  isRealtime: boolean;
  delayLabel: string;
  asOfMs?: number;
  isMock?: boolean;
  marketSession?: 'OPEN' | 'CLOSED' | 'PRE' | 'AFTER';
}

export interface EvaluateOptions {
  nowMs?: number;
  ignoreMarketClosed?: boolean;
  quoteMetaBySymbol?: Record<string, QuoteFreshnessMeta>;
}

interface ShortTermSample {
  price: number;
  ts: number;
}

interface PersistedAlertEngineState {
  version: number;
  updatedAt: string;
  userAlertRules: AlertRule[];
  userPreferences: Record<string, UserNotificationSettings>;
  activeUserWatchlists: Record<string, string[]>;
  cooldownMap: Record<string, number>;
  activeCrossedState: Record<string, boolean>;
  dispatchedNewsKeys: Record<string, number>;
  dispatchedSessionKeys: Record<string, number>;
  dispatchedCalendarKeys: Record<string, number>;
  serverNotifications: AppNotification[];
}

const DEFAULT_DATA_DIR = path.resolve(process.cwd(), 'server', 'data');
const DEFAULT_STATE_FILE = path.join(DEFAULT_DATA_DIR, 'alert-engine-state.json');

export const DEFAULT_USER_NOTIFICATION_PREFERENCES: Omit<UserNotificationSettings, 'uid' | 'updatedAt'> = {
  masterEnabled: true,
  browserPushEnabled: true,
  surgeGainEnabled: true,
  surgeGainThreshold: 5.0,
  surgeLossEnabled: true,
  surgeLossThreshold: -5.0,
  shortTermSurgeEnabled: true,
  shortTermThreshold: 3.0,
  watchlistAlertEnabled: true,
  targetPriceEnabled: true,
  volumeSurgeEnabled: true,
  volumeSurgeThreshold: 200,
  newsAlertEnabled: true,
  economicAlertEnabled: true,
  marketOpenCloseEnabled: true,
  markets: { kr: true, us: true, coin: true },
  cooldownMinutes: 10,
  soundEnabled: true,
  quietHoursEnabled: false,
  quietHoursStart: '22:00',
  quietHoursEnd: '08:00',
};

// Persistent Engine Stores
let stateFilePath = DEFAULT_STATE_FILE;
let persistTimer: ReturnType<typeof setTimeout> | null = null;

let userAlertRules: AlertRule[] = [];
const userPreferencesMap = new Map<string, UserNotificationSettings>();
const activeUserWatchlists = new Map<string, string[]>();
const cooldownMap = new Map<string, number>();
const activeCrossedState = new Map<string, boolean>();
const dispatchedNewsKeys = new Map<string, number>();
const dispatchedSessionKeys = new Map<string, number>();
const dispatchedCalendarKeys = new Map<string, number>();
let serverNotifications: AppNotification[] = [];

// Short-term rolling price history (in-memory, 5-minute window per symbol)
const shortTermPriceHistory = new Map<string, ShortTermSample[]>();
const SHORT_TERM_WINDOW_MS = 5 * 60 * 1000;
const REALTIME_STALE_LIMIT_MS = 20 * 60 * 1000; // 20 min
const DELAYED_STALE_LIMIT_MS = 45 * 60 * 1000; // 45 min

// =====================================================================
// Persistence (Survives PM2 Restarts)
// =====================================================================

function loadStateFromDisk(): void {
  try {
    if (!fs.existsSync(stateFilePath)) return;
    const raw = fs.readFileSync(stateFilePath, 'utf8');
    const parsed = JSON.parse(raw) as PersistedAlertEngineState;
    if (!parsed || typeof parsed !== 'object') return;

    if (Array.isArray(parsed.userAlertRules)) {
      userAlertRules = parsed.userAlertRules;
    }

    userPreferencesMap.clear();
    if (parsed.userPreferences && typeof parsed.userPreferences === 'object') {
      for (const [uid, pref] of Object.entries(parsed.userPreferences)) {
        if (pref && typeof pref === 'object') {
          userPreferencesMap.set(uid, normalizePreferences(uid, pref));
        }
      }
    }

    activeUserWatchlists.clear();
    if (parsed.activeUserWatchlists && typeof parsed.activeUserWatchlists === 'object') {
      for (const [uid, syms] of Object.entries(parsed.activeUserWatchlists)) {
        if (Array.isArray(syms)) activeUserWatchlists.set(uid, syms);
      }
    }

    cooldownMap.clear();
    if (parsed.cooldownMap) {
      for (const [k, v] of Object.entries(parsed.cooldownMap)) {
        if (typeof v === 'number') cooldownMap.set(k, v);
      }
    }

    activeCrossedState.clear();
    if (parsed.activeCrossedState) {
      for (const [k, v] of Object.entries(parsed.activeCrossedState)) {
        if (typeof v === 'boolean') activeCrossedState.set(k, v);
      }
    }

    dispatchedNewsKeys.clear();
    if (parsed.dispatchedNewsKeys) {
      for (const [k, v] of Object.entries(parsed.dispatchedNewsKeys)) {
        if (typeof v === 'number') dispatchedNewsKeys.set(k, v);
      }
    }

    dispatchedSessionKeys.clear();
    if (parsed.dispatchedSessionKeys) {
      for (const [k, v] of Object.entries(parsed.dispatchedSessionKeys)) {
        if (typeof v === 'number') dispatchedSessionKeys.set(k, v);
      }
    }

    dispatchedCalendarKeys.clear();
    if (parsed.dispatchedCalendarKeys) {
      for (const [k, v] of Object.entries(parsed.dispatchedCalendarKeys)) {
        if (typeof v === 'number') dispatchedCalendarKeys.set(k, v);
      }
    }

    if (Array.isArray(parsed.serverNotifications)) {
      serverNotifications = parsed.serverNotifications.slice(0, 500);
    }
  } catch (err: any) {
    console.warn('[UserAlertEngine] Failed to load persisted state:', err?.message);
  }
}

export function flushAlertEngineStateSync(): void {
  if (persistTimer) {
    clearTimeout(persistTimer);
    persistTimer = null;
  }
  try {
    // Prune stale dedupe keys older than 7 days before saving
    const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
    for (const [k, ts] of dispatchedNewsKeys.entries()) {
      if (ts < cutoff) dispatchedNewsKeys.delete(k);
    }
    for (const [k, ts] of dispatchedSessionKeys.entries()) {
      if (ts < cutoff) dispatchedSessionKeys.delete(k);
    }
    for (const [k, ts] of dispatchedCalendarKeys.entries()) {
      if (ts < cutoff) dispatchedCalendarKeys.delete(k);
    }

    const dir = path.dirname(stateFilePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const snapshot: PersistedAlertEngineState = {
      version: 2,
      updatedAt: new Date().toISOString(),
      userAlertRules,
      userPreferences: Object.fromEntries(userPreferencesMap.entries()),
      activeUserWatchlists: Object.fromEntries(activeUserWatchlists.entries()),
      cooldownMap: Object.fromEntries(cooldownMap.entries()),
      activeCrossedState: Object.fromEntries(activeCrossedState.entries()),
      dispatchedNewsKeys: Object.fromEntries(dispatchedNewsKeys.entries()),
      dispatchedSessionKeys: Object.fromEntries(dispatchedSessionKeys.entries()),
      dispatchedCalendarKeys: Object.fromEntries(dispatchedCalendarKeys.entries()),
      serverNotifications: serverNotifications.slice(0, 500),
    };
    const tmpPath = `${stateFilePath}.tmp.${process.pid}`;
    fs.writeFileSync(tmpPath, JSON.stringify(snapshot, null, 2), 'utf8');
    fs.renameSync(tmpPath, stateFilePath);
  } catch (err: any) {
    console.warn('[UserAlertEngine] Failed to persist state:', err?.message);
  }
}

function schedulePersist(): void {
  if (persistTimer) return;
  persistTimer = setTimeout(() => {
    persistTimer = null;
    flushAlertEngineStateSync();
  }, 300);
  if (typeof persistTimer.unref === 'function') {
    persistTimer.unref();
  }
}

export function setAlertEngineStateFileForTesting(customPath: string): void {
  stateFilePath = customPath;
  resetAlertEngineMemoryOnly();
  loadStateFromDisk();
}

export function reloadAlertEngineStateFromDisk(): void {
  resetAlertEngineMemoryOnly();
  loadStateFromDisk();
}

function resetAlertEngineMemoryOnly(): void {
  userAlertRules = [];
  userPreferencesMap.clear();
  activeUserWatchlists.clear();
  cooldownMap.clear();
  activeCrossedState.clear();
  dispatchedNewsKeys.clear();
  dispatchedSessionKeys.clear();
  dispatchedCalendarKeys.clear();
  shortTermPriceHistory.clear();
  serverNotifications = [];
}

// Initial hydration on module boot
loadStateFromDisk();

// =====================================================================
// Helpers: Preferences, Market Classification, DND, Freshness, Formatting
// =====================================================================

function normalizePreferences(uid: string, input?: Partial<UserNotificationSettings>): UserNotificationSettings {
  const merged: UserNotificationSettings = {
    uid,
    ...DEFAULT_USER_NOTIFICATION_PREFERENCES,
    ...(input || {}),
    markets: {
      kr: input?.markets?.kr ?? DEFAULT_USER_NOTIFICATION_PREFERENCES.markets!.kr,
      us: input?.markets?.us ?? DEFAULT_USER_NOTIFICATION_PREFERENCES.markets!.us,
      coin: input?.markets?.coin ?? DEFAULT_USER_NOTIFICATION_PREFERENCES.markets!.coin,
    },
    updatedAt: input?.updatedAt || new Date().toISOString(),
  };

  // Clamp user-entered percentages safely
  merged.surgeGainThreshold = Math.max(0.5, Math.min(30, Number(merged.surgeGainThreshold) || 5.0));
  merged.surgeLossThreshold = -Math.max(0.5, Math.min(30, Math.abs(Number(merged.surgeLossThreshold) || 5.0)));
  merged.shortTermThreshold = Math.max(0.5, Math.min(20, Number(merged.shortTermThreshold) || 3.0));
  merged.volumeSurgeThreshold = Math.max(120, Math.min(2000, Number(merged.volumeSurgeThreshold) || 200));
  merged.cooldownMinutes = Math.max(1, Math.min(180, Number(merged.cooldownMinutes) || 10));

  return merged;
}

export function getUserNotificationPreferences(uid: string): UserNotificationSettings {
  const existing = userPreferencesMap.get(uid);
  if (existing) return existing;
  return normalizePreferences(uid);
}

export function saveUserNotificationPreferences(
  uid: string,
  updates: Partial<UserNotificationSettings>
): UserNotificationSettings {
  const current = getUserNotificationPreferences(uid);
  const next = normalizePreferences(uid, {
    ...current,
    ...updates,
    markets: {
      ...(current.markets || { kr: true, us: true, coin: true }),
      ...(updates.markets || {}),
    },
    updatedAt: new Date().toISOString(),
  });
  userPreferencesMap.set(uid, next);

  // Keep fcmServerService master toggle synchronized
  if (typeof next.masterEnabled === 'boolean') {
    fcmServerService.updateUserSettings(uid, next.masterEnabled && next.browserPushEnabled);
  }
  schedulePersist();
  return next;
}

export function classifyStockMarketBucket(stock: Pick<Stock, 'symbol' | 'market'>): MarketBucket {
  if (stock.market === 'COIN' || stock.symbol.startsWith('KRW-') || stock.symbol.endsWith('USDT')) {
    return 'coin';
  }
  if (stock.market === 'US' || /^[A-Z]{1,5}(\.[A-Z])?$/.test(stock.symbol)) {
    return 'us';
  }
  return 'kr';
}

export function isWithinQuietHours(prefs: UserNotificationSettings, nowMs: number = Date.now()): boolean {
  if (!prefs.quietHoursEnabled) return false;
  const startStr = prefs.quietHoursStart || '22:00';
  const endStr = prefs.quietHoursEnd || '08:00';

  const [sh, sm] = startStr.split(':').map(n => parseInt(n, 10));
  const [eh, em] = endStr.split(':').map(n => parseInt(n, 10));
  if ([sh, sm, eh, em].some(n => isNaN(n))) return false;

  // Convert nowMs to Asia/Seoul (KST = UTC+9)
  const kstDate = new Date(nowMs + 9 * 60 * 60 * 1000);
  const curMin = kstDate.getUTCHours() * 60 + kstDate.getUTCMinutes();
  const startMin = sh * 60 + sm;
  const endMin = eh * 60 + em;

  if (startMin === endMin) return false;
  if (startMin < endMin) {
    return curMin >= startMin && curMin < endMin;
  }
  // Overnight quiet window (e.g., 22:00 -> 08:00)
  return curMin >= startMin || curMin < endMin;
}

function getDefaultQuoteMeta(stock: Stock, override?: QuoteFreshnessMeta): QuoteFreshnessMeta {
  if (override) return override;
  const bucket = classifyStockMarketBucket(stock);
  if (bucket === 'coin') {
    return { isRealtime: true, delayLabel: '실시간', marketSession: 'OPEN' };
  }
  if (bucket === 'us') {
    return { isRealtime: false, delayLabel: '15분 지연', marketSession: 'OPEN' };
  }
  return { isRealtime: true, delayLabel: '실시간', marketSession: 'OPEN' };
}

function isQuoteValidAndFresh(stock: Stock, meta: QuoteFreshnessMeta, nowMs: number, ignoreMarketClosed?: boolean): boolean {
  if (!stock || typeof stock.price !== 'number' || !isFinite(stock.price) || stock.price <= 0) {
    return false;
  }
  if (typeof stock.changePercent !== 'number' || !isFinite(stock.changePercent)) {
    return false;
  }
  // Guard against corrupted outlier ticks (except crypto which can swing widely)
  const bucket = classifyStockMarketBucket(stock);
  const maxAllowedPct = bucket === 'coin' ? 80 : 32;
  if (Math.abs(stock.changePercent) > maxAllowedPct) {
    return false;
  }
  if (meta.isMock) {
    return false;
  }
  if (!ignoreMarketClosed && meta.marketSession === 'CLOSED' && bucket !== 'coin') {
    return false;
  }
  if (typeof meta.asOfMs === 'number') {
    const ageMs = nowMs - meta.asOfMs;
    const limitMs = meta.isRealtime ? REALTIME_STALE_LIMIT_MS : DELAYED_STALE_LIMIT_MS;
    if (ageMs > limitMs || ageMs < -5 * 60 * 1000) {
      return false;
    }
  }
  return true;
}

function formatPriceByMarket(stock: Pick<Stock, 'price' | 'symbol' | 'market' | 'currency'>): string {
  const bucket = classifyStockMarketBucket(stock);
  if (bucket === 'us' || stock.currency === 'USD') {
    return `$${stock.price.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
  return `${Math.round(stock.price).toLocaleString()}원`;
}

function formatTimestampKST(nowMs: number = Date.now()): string {
  return new Date(nowMs).toLocaleTimeString('ko-KR', {
    timeZone: 'Asia/Seoul',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

function buildDelayTag(meta: QuoteFreshnessMeta): string {
  return meta.isRealtime ? '[실시간]' : `[${meta.delayLabel || '지연 시세'}]`;
}

// =====================================================================
// Threshold Re-cross & Cooldown Guard
// =====================================================================

function evaluateThresholdWithRecross(params: {
  dedupeKey: string;
  isConditionMet: boolean;
  isResetToNormal: boolean;
  cooldownMs: number;
  nowMs: number;
}): boolean {
  const { dedupeKey, isConditionMet, isResetToNormal, cooldownMs, nowMs } = params;

  const isLatched = activeCrossedState.get(dedupeKey) === true;

  if (!isConditionMet) {
    // Only clear latch once value genuinely retreats below hysteresis band
    if (isLatched && isResetToNormal) {
      activeCrossedState.set(dedupeKey, false);
      schedulePersist();
    }
    return false;
  }

  // Condition IS met: block if already latched (waiting for re-cross)
  if (isLatched) {
    return false;
  }

  // Check cooldown window
  const lastFired = cooldownMap.get(dedupeKey);
  if (lastFired && nowMs - lastFired < cooldownMs) {
    return false;
  }

  // Trigger allowed -> latch + record cooldown
  activeCrossedState.set(dedupeKey, true);
  cooldownMap.set(dedupeKey, nowMs);
  schedulePersist();
  return true;
}

// =====================================================================
// Short-Term Price Window Tracker (5-minute rolling delta)
// =====================================================================

function recordAndComputeShortTermDelta(symbol: string, price: number, nowMs: number): number | null {
  const samples = shortTermPriceHistory.get(symbol) || [];
  // Prune older than 6 minutes
  const cutoff = nowMs - (SHORT_TERM_WINDOW_MS + 60 * 1000);
  const pruned = samples.filter(s => s.ts >= cutoff);

  let baselinePrice: number | null = null;
  if (pruned.length > 0) {
    // Use oldest sample within the 5-minute window
    baselinePrice = pruned[0].price;
  }

  // Append sample if at least 10s elapsed or first sample (prevents unbounded growth)
  if (pruned.length === 0 || nowMs - pruned[pruned.length - 1].ts >= 10000 || pruned[pruned.length - 1].price !== price) {
    pruned.push({ price, ts: nowMs });
    if (pruned.length > 60) pruned.shift();
  }
  shortTermPriceHistory.set(symbol, pruned);

  if (!baselinePrice || baselinePrice <= 0) return null;
  return Number((((price - baselinePrice) / baselinePrice) * 100).toFixed(2));
}

// =====================================================================
// Notification Creation & Push Dispatch Helper
// =====================================================================

function pushNotification(
  notif: Omit<AppNotification, 'id' | 'read' | 'createdAt' | 'timestamp'>,
  nowMs: number = Date.now(),
  deepLinkPath?: string
): AppNotification {
  const full: AppNotification = {
    ...notif,
    id: `notif_${nowMs}_${Math.random().toString(36).slice(2, 7)}`,
    read: false,
    createdAt: new Date(nowMs).toISOString(),
    timestamp: formatTimestampKST(nowMs),
  };

  serverNotifications.unshift(full);
  if (serverNotifications.length > 500) {
    serverNotifications.length = 500;
  }
  schedulePersist();

  // Async FCM push dispatch (strictly per-UID, never blocks engine loop)
  if (full.uid) {
    const clickAction =
      deepLinkPath ||
      (full.targetType === 'stock' && full.stockSymbol
        ? `/stocks/${full.stockSymbol}`
        : full.targetType === 'news'
        ? '/news'
        : full.targetType === 'calendar'
        ? '/calendar'
        : '/alerts');

    fcmServerService
      .sendToUser(full.uid, {
        title: full.title,
        body: full.message,
        clickAction,
        channelId: 'byeongdol_alerts',
        data: {
          notificationId: full.id,
          type: String(full.type),
          targetType: full.targetType,
          stockSymbol: full.stockSymbol || '',
          deepLinkTab: full.metrics?.deepLinkTab || (full.targetType === 'stock' ? 'stocks' : full.targetType === 'news' ? 'news' : full.targetType === 'calendar' ? 'calendar' : 'alerts'),
          isRealtime: String(full.metrics?.isRealtime ?? true),
          delayLabel: full.metrics?.delayLabel || '',
          basis: full.metrics?.basis || '',
        },
      })
      .catch(err => {
        console.warn(`[UserAlertEngine] FCM dispatch warning for ${full.uid}:`, err?.message);
      });
  }

  return full;
}

// =====================================================================
// Public CRUD APIs (100% backward compatible + UID scoped)
// =====================================================================

export function setActiveUserWatchlist(uid: string, symbols: string[]): void {
  if (!uid) return;
  const cleaned = Array.from(new Set(symbols.map(s => s.trim()).filter(Boolean)));
  activeUserWatchlists.set(uid, cleaned);
  schedulePersist();
}

export function getActiveUserWatchlists(): { uid: string; symbols: string[] }[] {
  return Array.from(activeUserWatchlists.entries()).map(([uid, symbols]) => ({ uid, symbols }));
}

export function getUserAlertRules(uid?: string): AlertRule[] {
  if (!uid) return [...userAlertRules];
  return userAlertRules.filter(r => r.uid === uid);
}

export function addUserAlertRule(rule: Omit<AlertRule, 'id' | 'createdAt'>): AlertRule {
  const newRule: AlertRule = {
    ...rule,
    id: `rule_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    createdAt: new Date().toISOString(),
  };
  userAlertRules.push(newRule);
  schedulePersist();
  return newRule;
}

export function updateUserAlertRule(id: string, updates: Partial<AlertRule>, uid?: string): AlertRule | null {
  const index = userAlertRules.findIndex(r => r.id === id && (!uid || r.uid === uid));
  if (index === -1) return null;
  userAlertRules[index] = {
    ...userAlertRules[index],
    ...updates,
  };
  schedulePersist();
  return userAlertRules[index];
}

export function deleteUserAlertRule(id: string, uid?: string): boolean {
  const initialLen = userAlertRules.length;
  userAlertRules = userAlertRules.filter(r => !(r.id === id && (!uid || r.uid === uid)));
  if (userAlertRules.length !== initialLen) {
    schedulePersist();
    return true;
  }
  return false;
}

export function getNotifications(uid?: string): AppNotification[] {
  if (!uid) return [...serverNotifications];
  return serverNotifications.filter(n => n.uid === uid);
}

export function addServerNotification(
  notif: Partial<AppNotification> & { title: string; message: string }
): AppNotification {
  const now = Date.now();
  const fullNotif: AppNotification = {
    id: notif.id || `notif_srv_${now}_${Math.random().toString(36).slice(2, 6)}`,
    uid: notif.uid || 'default',
    alertId: notif.alertId,
    type: (notif.type as any) || 'system',
    title: notif.title,
    message: notif.message,
    stockSymbol: notif.stockSymbol,
    stockName: notif.stockName,
    reason: notif.reason,
    metrics: notif.metrics,
    targetType: notif.targetType || (notif.stockSymbol ? 'stock' : 'general'),
    read: notif.read ?? false,
    createdAt: notif.createdAt || new Date(now).toISOString(),
    timestamp: notif.timestamp || formatTimestampKST(now),
  };
  serverNotifications.unshift(fullNotif);
  if (serverNotifications.length > 500) serverNotifications.length = 500;
  schedulePersist();
  return fullNotif;
}

export function markNotificationAsRead(id: string, uid?: string): AppNotification | null {
  const notif = serverNotifications.find(n => n.id === id && (!uid || n.uid === uid));
  if (!notif) return null;
  notif.read = true;
  schedulePersist();
  return notif;
}

export function markAllNotificationsAsRead(uid?: string): number {
  let count = 0;
  for (const n of serverNotifications) {
    if (!uid || n.uid === uid) {
      if (!n.read) {
        n.read = true;
        count++;
      }
    }
  }
  if (count > 0) schedulePersist();
  return count;
}

export function deleteNotification(id: string, uid?: string): boolean {
  const initialLen = serverNotifications.length;
  serverNotifications = serverNotifications.filter(n => !(n.id === id && (!uid || n.uid === uid)));
  if (serverNotifications.length !== initialLen) {
    schedulePersist();
    return true;
  }
  return false;
}

export function clearUserAlertCooldowns(): void {
  cooldownMap.clear();
  activeCrossedState.clear();
  schedulePersist();
}

export function clearServerNotifications(uid?: string): void {
  if (!uid) {
    serverNotifications = [];
  } else {
    serverNotifications = serverNotifications.filter(n => n.uid !== uid);
  }
  schedulePersist();
}

// =====================================================================
// Core Evaluator 1: Price, Short-Term Surge/Drop, Target Price, Volume Surge, Market Index
// =====================================================================

export function evaluateUserAlertRules(
  stocks: Stock[],
  indices: StockIndex[],
  options: EvaluateOptions = {}
): AppNotification[] {
  const nowMs = options.nowMs ?? Date.now();
  const stockMap = new Map<string, Stock>();
  const validStockSet = new Set<string>();
  const metaMap = new Map<string, QuoteFreshnessMeta>();
  const shortTermDeltaMap = new Map<string, number>();

  for (const s of stocks) {
    const meta = getDefaultQuoteMeta(s, options.quoteMetaBySymbol?.[s.symbol]);
    metaMap.set(s.symbol, meta);
    if (!isQuoteValidAndFresh(s, meta, nowMs, options.ignoreMarketClosed)) {
      continue;
    }
    stockMap.set(s.symbol, s);
    validStockSet.add(s.symbol);
    const shortDelta = recordAndComputeShortTermDelta(s.symbol, s.price, nowMs);
    if (shortDelta !== null) {
      shortTermDeltaMap.set(s.symbol, shortDelta);
    }
  }

  const indexMap = new Map<string, StockIndex>();
  for (const idx of indices) {
    if (idx && idx.value > 0 && isFinite(idx.changePercent)) {
      indexMap.set(idx.symbol, idx);
    }
  }

  const generated: AppNotification[] = [];

  // -------------------------------------------------------------------
  // A. Evaluate explicit User Alert Rules (target price, custom %/volume/index)
  // -------------------------------------------------------------------
  for (const rule of userAlertRules) {
    if (!rule.enabled) continue;
    const prefs = getUserNotificationPreferences(rule.uid);
    if (prefs.masterEnabled === false) continue;
    if (isWithinQuietHours(prefs, nowMs)) continue;

    const cooldownMs = Math.max(1, prefs.cooldownMinutes || 10) * 60 * 1000;
    const dedupeKey = `rule_${rule.uid}_${rule.id}`;

    if (rule.type === 'market_event') {
      const kospi = indexMap.get('KOSPI');
      const kosdaq = indexMap.get('KOSDAQ');
      const targetIdx =
        kospi && Math.abs(kospi.changePercent) >= Math.abs(rule.value)
          ? kospi
          : kosdaq && Math.abs(kosdaq.changePercent) >= Math.abs(rule.value)
          ? kosdaq
          : null;

      const maxAbsIdx = Math.max(Math.abs(kospi?.changePercent || 0), Math.abs(kosdaq?.changePercent || 0));
      const isMet = Boolean(targetIdx);
      const isReset = maxAbsIdx < Math.abs(rule.value) * 0.8;

      if (evaluateThresholdWithRecross({ dedupeKey, isConditionMet: isMet, isResetToNormal: isReset, cooldownMs, nowMs }) && targetIdx) {
        const direction = targetIdx.changePercent > 0 ? '급등' : '급락';
        const sign = targetIdx.changePercent > 0 ? '+' : '';
        generated.push(
          pushNotification(
            {
              uid: rule.uid,
              alertId: rule.id,
              type: 'market_event',
              title: `[실시간] 🏛️ ${targetIdx.name} 지수 ${direction} (${sign}${targetIdx.changePercent.toFixed(2)}%)`,
              message: `전일 종가 대비 ${targetIdx.name} 지수가 ${targetIdx.value.toLocaleString()}pt (${sign}${targetIdx.changePercent.toFixed(2)}%)로 기준(±${rule.value}%)을 돌파했습니다.`,
              reason: `지수 변동률 ±${rule.value}% 이상`,
              metrics: {
                currentValue: targetIdx.changePercent,
                threshold: rule.value,
                unit: '%',
                indexValue: targetIdx.value,
                isRealtime: true,
                delayLabel: '실시간',
                basis: 'daily_close',
                deepLinkTab: 'insight',
              },
              targetType: 'market',
            },
            nowMs
          )
        );
      }
      continue;
    }

    if (!validStockSet.has(rule.symbol)) continue;
    const stock = stockMap.get(rule.symbol)!;
    const meta = metaMap.get(rule.symbol)!;
    const bucket = classifyStockMarketBucket(stock);
    if (prefs.markets && prefs.markets[bucket] === false) continue;
    const delayTag = buildDelayTag(meta);
    const priceText = formatPriceByMarket(stock);

    let isMet = false;
    let isReset = false;
    let title = '';
    let message = '';
    let reason = '';
    let basis: NonNullable<AppNotification['metrics']>['basis'] = 'daily_close';

    switch (rule.type) {
      case 'price_rise': {
        if (!prefs.surgeGainEnabled) break;
        const threshold = Math.abs(rule.value);
        isMet = stock.changePercent >= threshold;
        isReset = stock.changePercent < threshold * 0.8;
        title = `${delayTag} 📈 ${stock.name} 전일비 +${stock.changePercent.toFixed(2)}% 급등`;
        message = `전일 종가 대비 +${stock.changePercent.toFixed(2)}% 상승 (현재가 ${priceText} · 기준 +${threshold}%)`;
        reason = `전일 종가 대비 +${threshold}% 이상 상승`;
        basis = 'daily_close';
        break;
      }
      case 'price_fall': {
        if (!prefs.surgeLossEnabled) break;
        const threshold = Math.abs(rule.value);
        isMet = stock.changePercent <= -threshold;
        isReset = stock.changePercent > -(threshold * 0.8);
        title = `${delayTag} 📉 ${stock.name} 전일비 ${stock.changePercent.toFixed(2)}% 급락`;
        message = `전일 종가 대비 ${stock.changePercent.toFixed(2)}% 하락 (현재가 ${priceText} · 기준 -${threshold}%)`;
        reason = `전일 종가 대비 -${threshold}% 이하 하락`;
        basis = 'daily_close';
        break;
      }
      case 'price_target': {
        if (prefs.targetPriceEnabled === false) break;
        const target = rule.value;
        if (rule.condition === 'above') {
          isMet = stock.price >= target;
          isReset = stock.price < target * 0.995;
          title = `${delayTag} 🎯 ${stock.name} 목표가 상향 돌파`;
          message = `현재가 ${priceText} 도달 (설정 목표가 ${formatPriceByMarket({ ...stock, price: target })} 이상)`;
          reason = `목표가 상향 돌파`;
        } else {
          isMet = stock.price <= target;
          isReset = stock.price > target * 1.005;
          title = `${delayTag} 🎯 ${stock.name} 목표가 하향 돌파`;
          message = `현재가 ${priceText} 도달 (설정 목표가 ${formatPriceByMarket({ ...stock, price: target })} 이하)`;
          reason = `목표가 하향 돌파`;
        }
        basis = 'target_price';
        break;
      }
      case 'volume_spike': {
        if (!prefs.volumeSurgeEnabled) break;
        const vr = stock.volumeRatio || 0;
        isMet = stock.volume > 0 && vr >= rule.value;
        isReset = vr < rule.value * 0.8;
        title = `${delayTag} ⚡ ${stock.name} 거래량 급증 (${vr}%)`;
        message = `동일 시간대/20일 평균 대비 거래량 ${vr}% 기록 (현재 거래량 ${stock.volume.toLocaleString()})`;
        reason = `평균 거래량 대비 ${rule.value}% 이상 급증`;
        basis = 'volume_20d';
        break;
      }
      case 'trading_value_spike': {
        const tv = stock.tradingValue || 0;
        isMet = tv >= rule.value;
        isReset = tv < rule.value * 0.85;
        title = `${delayTag} 💰 ${stock.name} 거래대금 급증`;
        message = `당일 누적 거래대금 ${tv.toLocaleString()}억 원 돌파 (기준 ${rule.value.toLocaleString()}억 원)`;
        reason = `거래대금 ${rule.value.toLocaleString()}억 원 이상`;
        basis = 'volume_20d';
        break;
      }
      case 'high_low': {
        if (stock.highPrice && stock.price >= stock.highPrice) {
          isMet = true;
          isReset = stock.price < stock.highPrice * 0.995;
          title = `${delayTag} 🏆 ${stock.name} 장중 신고가 경신`;
          message = `현재가 ${priceText}로 당일 최고가(${formatPriceByMarket({ ...stock, price: stock.highPrice })})를 경신했습니다.`;
          reason = '신고가 경신';
        }
        break;
      }
      default:
        break;
    }

    if (evaluateThresholdWithRecross({ dedupeKey, isConditionMet: isMet, isResetToNormal: isReset, cooldownMs, nowMs })) {
      rule.lastTriggeredAt = nowMs;
      generated.push(
        pushNotification(
          {
            uid: rule.uid,
            alertId: rule.id,
            type: rule.type,
            title,
            message,
            stockSymbol: stock.symbol,
            stockName: stock.name,
            reason,
            metrics: {
              currentValue: rule.type === 'price_target' ? stock.price : rule.type === 'volume_spike' ? stock.volumeRatio : stock.changePercent,
              threshold: rule.value,
              unit: rule.type === 'price_target' ? (bucket === 'us' ? 'USD' : 'KRW') : '%',
              price: stock.price,
              change: stock.change,
              changePercent: stock.changePercent,
              volume: stock.volume,
              volumeRatio: stock.volumeRatio,
              market: stock.market,
              isRealtime: meta.isRealtime,
              delayLabel: meta.delayLabel,
              basis,
              deepLinkTab: 'stocks',
            },
            targetType: 'stock',
          },
          nowMs
        )
      );
    }
  }

  // -------------------------------------------------------------------
  // B. Evaluate Per-User Watchlist Automatic Alerts (Daily Close %, Short-Term 5m %, Volume Surge)
  // -------------------------------------------------------------------
  for (const [uid, symbols] of activeUserWatchlists.entries()) {
    const prefs = getUserNotificationPreferences(uid);
    if (prefs.masterEnabled === false) continue;
    if (prefs.watchlistAlertEnabled === false) continue;
    if (isWithinQuietHours(prefs, nowMs)) continue;

    const cooldownMs = Math.max(1, prefs.cooldownMinutes || 10) * 60 * 1000;
    const gainThreshold = Math.abs(prefs.surgeGainThreshold || 5.0);
    const lossThreshold = Math.abs(prefs.surgeLossThreshold || 5.0);
    const shortTermThreshold = Math.abs(prefs.shortTermThreshold || 3.0);
    const volThreshold = prefs.volumeSurgeThreshold || 200;

    for (const sym of symbols) {
      if (!validStockSet.has(sym)) continue;
      const stock = stockMap.get(sym)!;
      const meta = metaMap.get(sym)!;
      const bucket = classifyStockMarketBucket(stock);
      if (prefs.markets && prefs.markets[bucket] === false) continue;

      const delayTag = buildDelayTag(meta);
      const priceText = formatPriceByMarket(stock);

      // 1) Daily Close Surge (+N%)
      if (prefs.surgeGainEnabled) {
        const key = `wl_daily_rise_${uid}_${sym}`;
        const isMet = stock.changePercent >= gainThreshold;
        const isReset = stock.changePercent < gainThreshold * 0.8;
        if (evaluateThresholdWithRecross({ dedupeKey: key, isConditionMet: isMet, isResetToNormal: isReset, cooldownMs, nowMs })) {
          generated.push(
            pushNotification(
              {
                uid,
                type: 'price_rise',
                title: `${delayTag} 🔥 [관심] ${stock.name} +${stock.changePercent.toFixed(2)}% 급상승`,
                message: `전일 종가 대비 +${stock.changePercent.toFixed(2)}% 상승 · 현재가 ${priceText} (사용자 기준 +${gainThreshold}%)`,
                stockSymbol: stock.symbol,
                stockName: stock.name,
                reason: `관심종목 전일비 급상승 (+${gainThreshold}% 이상)`,
                metrics: {
                  currentValue: stock.changePercent,
                  threshold: gainThreshold,
                  unit: '%',
                  price: stock.price,
                  changePercent: stock.changePercent,
                  market: stock.market,
                  isRealtime: meta.isRealtime,
                  delayLabel: meta.delayLabel,
                  basis: 'daily_close',
                  deepLinkTab: 'stocks',
                },
                targetType: 'stock',
              },
              nowMs
            )
          );
        }
      }

      // 2) Daily Close Drop (-N%)
      if (prefs.surgeLossEnabled) {
        const key = `wl_daily_fall_${uid}_${sym}`;
        const isMet = stock.changePercent <= -lossThreshold;
        const isReset = stock.changePercent > -(lossThreshold * 0.8);
        if (evaluateThresholdWithRecross({ dedupeKey: key, isConditionMet: isMet, isResetToNormal: isReset, cooldownMs, nowMs })) {
          generated.push(
            pushNotification(
              {
                uid,
                type: 'price_fall',
                title: `${delayTag} 🔻 [관심] ${stock.name} ${stock.changePercent.toFixed(2)}% 급락`,
                message: `전일 종가 대비 ${stock.changePercent.toFixed(2)}% 하락 · 현재가 ${priceText} (사용자 기준 -${lossThreshold}%)`,
                stockSymbol: stock.symbol,
                stockName: stock.name,
                reason: `관심종목 전일비 급락 (-${lossThreshold}% 이하)`,
                metrics: {
                  currentValue: stock.changePercent,
                  threshold: -lossThreshold,
                  unit: '%',
                  price: stock.price,
                  changePercent: stock.changePercent,
                  market: stock.market,
                  isRealtime: meta.isRealtime,
                  delayLabel: meta.delayLabel,
                  basis: 'daily_close',
                  deepLinkTab: 'stocks',
                },
                targetType: 'stock',
              },
              nowMs
            )
          );
        }
      }

      // 3) Short-Term Rolling 5-Min Surge/Drop (distinct from daily close %)
      if (prefs.shortTermSurgeEnabled !== false) {
        const stDelta = shortTermDeltaMap.get(sym);
        if (typeof stDelta === 'number') {
          const riseKey = `wl_short_rise_${uid}_${sym}`;
          if (
            evaluateThresholdWithRecross({
              dedupeKey: riseKey,
              isConditionMet: stDelta >= shortTermThreshold,
              isResetToNormal: stDelta < shortTermThreshold * 0.7,
              cooldownMs,
              nowMs,
            })
          ) {
            generated.push(
              pushNotification(
                {
                  uid,
                  type: 'price_rise',
                  title: `${delayTag} ⚡ [단기 급등] ${stock.name} 5분간 +${stDelta.toFixed(2)}%`,
                  message: `단기 5분 내 +${stDelta.toFixed(2)}% 급변동 · 현재가 ${priceText} (전일비 ${stock.changePercent >= 0 ? '+' : ''}${stock.changePercent.toFixed(2)}%)`,
                  stockSymbol: stock.symbol,
                  stockName: stock.name,
                  reason: `단기 5분 급등 (+${shortTermThreshold}% 이상)`,
                  metrics: {
                    currentValue: stDelta,
                    threshold: shortTermThreshold,
                    unit: '%',
                    price: stock.price,
                    changePercent: stock.changePercent,
                    market: stock.market,
                    isRealtime: meta.isRealtime,
                    delayLabel: meta.delayLabel,
                    basis: 'short_term',
                    deepLinkTab: 'stocks',
                  },
                  targetType: 'stock',
                },
                nowMs
              )
            );
          }

          const fallKey = `wl_short_fall_${uid}_${sym}`;
          if (
            evaluateThresholdWithRecross({
              dedupeKey: fallKey,
              isConditionMet: stDelta <= -shortTermThreshold,
              isResetToNormal: stDelta > -(shortTermThreshold * 0.7),
              cooldownMs,
              nowMs,
            })
          ) {
            generated.push(
              pushNotification(
                {
                  uid,
                  type: 'price_fall',
                  title: `${delayTag} ⚡ [단기 급락] ${stock.name} 5분간 ${stDelta.toFixed(2)}%`,
                  message: `단기 5분 내 ${stDelta.toFixed(2)}% 급락 · 현재가 ${priceText} (전일비 ${stock.changePercent >= 0 ? '+' : ''}${stock.changePercent.toFixed(2)}%)`,
                  stockSymbol: stock.symbol,
                  stockName: stock.name,
                  reason: `단기 5분 급락 (-${shortTermThreshold}% 이하)`,
                  metrics: {
                    currentValue: stDelta,
                    threshold: -shortTermThreshold,
                    unit: '%',
                    price: stock.price,
                    changePercent: stock.changePercent,
                    market: stock.market,
                    isRealtime: meta.isRealtime,
                    delayLabel: meta.delayLabel,
                    basis: 'short_term',
                    deepLinkTab: 'stocks',
                  },
                  targetType: 'stock',
                },
                nowMs
              )
            );
          }
        }
      }

      // 4) Volume Surge (20-day / same-time average ratio)
      if (prefs.volumeSurgeEnabled && stock.volume > 0 && (stock.volumeRatio || 0) >= volThreshold) {
        const volKey = `wl_vol_${uid}_${sym}`;
        const vr = stock.volumeRatio || 0;
        if (
          evaluateThresholdWithRecross({
            dedupeKey: volKey,
            isConditionMet: vr >= volThreshold,
            isResetToNormal: vr < volThreshold * 0.8,
            cooldownMs,
            nowMs,
          })
        ) {
          generated.push(
            pushNotification(
              {
                uid,
                type: 'volume_spike',
                title: `${delayTag} 📊 [관심] ${stock.name} 거래량 급증 (${vr}%)`,
                message: `평균 거래량 대비 ${vr}% 돌파 · 현재 거래량 ${stock.volume.toLocaleString()} (현재가 ${priceText})`,
                stockSymbol: stock.symbol,
                stockName: stock.name,
                reason: `평균 거래량 대비 ${volThreshold}% 이상 급증`,
                metrics: {
                  currentValue: vr,
                  threshold: volThreshold,
                  unit: '%',
                  price: stock.price,
                  volume: stock.volume,
                  volumeRatio: vr,
                  market: stock.market,
                  isRealtime: meta.isRealtime,
                  delayLabel: meta.delayLabel,
                  basis: 'volume_20d',
                  deepLinkTab: 'stocks',
                },
                targetType: 'stock',
              },
              nowMs
            )
          );
        }
      }
    }
  }

  return generated;
}

// =====================================================================
// Core Evaluator 2: Watchlist Major News Alerts
// =====================================================================

export function evaluateWatchlistNewsAlerts(
  newsItems: NewsItem[],
  symbolNameMap: Record<string, string> = {},
  nowMs: number = Date.now()
): AppNotification[] {
  if (!Array.isArray(newsItems) || newsItems.length === 0) return [];
  const generated: AppNotification[] = [];
  const freshnessCutoffMs = nowMs - 6 * 60 * 60 * 1000; // Only notify on recent news (<= 6h)

  for (const [uid, symbols] of activeUserWatchlists.entries()) {
    const prefs = getUserNotificationPreferences(uid);
    if (prefs.masterEnabled === false || prefs.newsAlertEnabled === false) continue;
    if (isWithinQuietHours(prefs, nowMs)) continue;

    for (const item of newsItems) {
      if (!item?.id || !item.title) continue;
      if (item.publishedAt && item.publishedAt < freshnessCutoffMs) continue;

      const matchedSymbol = symbols.find(sym => {
        if (item.relatedSymbol && item.relatedSymbol.toUpperCase() === sym.toUpperCase()) return true;
        const name = symbolNameMap[sym];
        if (name && (item.title.includes(name) || item.summary?.includes(name))) return true;
        if (sym.length >= 3 && item.title.toUpperCase().includes(sym.toUpperCase())) return true;
        return false;
      });

      if (!matchedSymbol) continue;

      const dedupeKey = `news_${uid}_${item.id}`;
      if (dispatchedNewsKeys.has(dedupeKey)) continue;

      dispatchedNewsKeys.set(dedupeKey, nowMs);
      schedulePersist();

      const stockLabel = item.relatedSymbolName || symbolNameMap[matchedSymbol] || matchedSymbol;
      generated.push(
        pushNotification(
          {
            uid,
            type: 'related_news',
            title: `📰 [관심 뉴스] ${stockLabel}`,
            message: `${item.title} (${item.source})`,
            stockSymbol: matchedSymbol,
            stockName: stockLabel,
            reason: '관심종목 주요 뉴스 발생',
            metrics: {
              isRealtime: true,
              delayLabel: '실시간 속보',
              basis: 'news',
              deepLinkTab: 'news',
            },
            targetType: 'news',
          },
          nowMs,
          `/news`
        )
      );
    }
  }

  return generated;
}

// =====================================================================
// Core Evaluator 3: KR / US Market Open & Close Alerts
// =====================================================================

function isUsDst(dateUtc: Date): boolean {
  const year = dateUtc.getUTCFullYear();
  // Second Sunday in March
  const march1 = new Date(Date.UTC(year, 2, 1));
  const dstStart = new Date(Date.UTC(year, 2, 8 + ((7 - march1.getUTCDay()) % 7), 7, 0));
  // First Sunday in November
  const nov1 = new Date(Date.UTC(year, 10, 1));
  const dstEnd = new Date(Date.UTC(year, 10, 1 + ((7 - nov1.getUTCDay()) % 7), 6, 0));
  return dateUtc >= dstStart && dateUtc < dstEnd;
}

export function evaluateMarketOpenCloseAlerts(nowMs: number = Date.now()): AppNotification[] {
  const kstDate = new Date(nowMs + 9 * 60 * 60 * 1000);
  const kstDay = kstDate.getUTCDay(); // 0=Sun..6=Sat
  const kstHour = kstDate.getUTCHours();
  const kstMin = kstDate.getUTCMinutes();
  const kstTotalMin = kstHour * 60 + kstMin;
  const dateKey = kstDate.toISOString().slice(0, 10);

  const dst = isUsDst(new Date(nowMs));
  const usOpenMin = dst ? 22 * 60 + 30 : 23 * 60 + 30;
  const usCloseMin = dst ? 5 * 60 : 6 * 60;

  type SessionEvent = {
    market: 'KR' | 'US';
    marketBucket: 'kr' | 'us';
    session: 'OPEN' | 'CLOSE';
    title: string;
    message: string;
  };

  const triggeredSessions: SessionEvent[] = [];

  // KR Market (Mon–Fri, KST)
  if (kstDay >= 1 && kstDay <= 5) {
    if (kstTotalMin >= 9 * 60 && kstTotalMin < 9 * 60 + 5) {
      triggeredSessions.push({
        market: 'KR',
        marketBucket: 'kr',
        session: 'OPEN',
        title: '🔔 [국내 증시 개장] KOSPI · KOSDAQ 정규장 시작',
        message: '국내 주식시장 정규장(09:00~15:30 KST)이 개장했습니다.',
      });
    } else if (kstTotalMin >= 15 * 60 + 30 && kstTotalMin < 15 * 60 + 35) {
      triggeredSessions.push({
        market: 'KR',
        marketBucket: 'kr',
        session: 'CLOSE',
        title: '🔔 [국내 증시 마감] KOSPI · KOSDAQ 정규장 종료',
        message: '국내 주식시장 정규장이 마감되었습니다. 관심종목 종가를 확인하세요.',
      });
    }
  }

  // US Market Open (Mon–Fri night KST) & Close (Tue–Sat morning KST)
  if (kstDay >= 1 && kstDay <= 5 && kstTotalMin >= usOpenMin && kstTotalMin < usOpenMin + 5) {
    triggeredSessions.push({
      market: 'US',
      marketBucket: 'us',
      session: 'OPEN',
      title: '🔔 [미국 증시 개장] NYSE · NASDAQ 정규장 시작',
      message: `미국 주식시장 정규장이 개장했습니다 (${dst ? '서머타임 22:30' : '표준시 23:30'} KST).`,
    });
  }
  if (kstDay >= 2 && kstDay <= 6 && kstTotalMin >= usCloseMin && kstTotalMin < usCloseMin + 5) {
    triggeredSessions.push({
      market: 'US',
      marketBucket: 'us',
      session: 'CLOSE',
      title: '🔔 [미국 증시 마감] NYSE · NASDAQ 정규장 종료',
      message: `미국 주식시장 정규장이 마감되었습니다 (${dst ? '05:00' : '06:00'} KST).`,
    });
  }

  if (triggeredSessions.length === 0) return [];

  const targetUids = new Set<string>([
    ...userPreferencesMap.keys(),
    ...activeUserWatchlists.keys(),
  ]);

  const generated: AppNotification[] = [];

  for (const uid of targetUids) {
    const prefs = getUserNotificationPreferences(uid);
    if (prefs.masterEnabled === false || prefs.marketOpenCloseEnabled === false) continue;
    if (isWithinQuietHours(prefs, nowMs)) continue;

    for (const ev of triggeredSessions) {
      if (prefs.markets && prefs.markets[ev.marketBucket] === false) continue;

      const dedupeKey = `session_${uid}_${dateKey}_${ev.market}_${ev.session}`;
      if (dispatchedSessionKeys.has(dedupeKey)) continue;

      dispatchedSessionKeys.set(dedupeKey, nowMs);
      schedulePersist();

      generated.push(
        pushNotification(
          {
            uid,
            type: 'market_event',
            title: ev.title,
            message: ev.message,
            reason: `${ev.market} 증시 ${ev.session === 'OPEN' ? '개장' : '마감'}`,
            metrics: {
              market: ev.market,
              isRealtime: true,
              delayLabel: '정규장 일정',
              basis: 'market_session',
              deepLinkTab: 'insight',
            },
            targetType: 'market',
          },
          nowMs,
          '/insight'
        )
      );
    }
  }

  return generated;
}

// =====================================================================
// Core Evaluator 4: Major Economic Indicator Calendar Alerts
// =====================================================================

export function evaluateEconomicCalendarAlerts(nowMs: number = Date.now()): AppNotification[] {
  const targetUids = new Set<string>([
    ...userPreferencesMap.keys(),
    ...activeUserWatchlists.keys(),
  ]);
  if (targetUids.size === 0) return [];

  const generated: AppNotification[] = [];
  const currentTime = new Date(nowMs);
  const { events } = marketCalendarService.getEvents();

  for (const uid of targetUids) {
    const prefs = getUserNotificationPreferences(uid);
    if (prefs.masterEnabled === false || prefs.economicAlertEnabled === false) continue;
    if (isWithinQuietHours(prefs, nowMs)) continue;

    const watchlist = activeUserWatchlists.get(uid) || [];

    // 1. Pre-event advance alerts via calendarAlertService (1d / 1h / 15m)
    const advanceAlerts = calendarAlertService.checkAdvanceAlerts(uid, watchlist, currentTime);
    for (const cal of advanceAlerts) {
      const dedupeKey = `cal_${uid}_${cal.eventId}_${cal.timing}`;
      if (dispatchedCalendarKeys.has(dedupeKey)) continue;

      dispatchedCalendarKeys.set(dedupeKey, nowMs);
      schedulePersist();

      generated.push(
        pushNotification(
          {
            uid,
            type: 'market_event',
            title: cal.title,
            message: cal.message,
            reason: `경제 일정 사전 알림 (${cal.timing})`,
            metrics: {
              market: cal.market,
              isRealtime: true,
              delayLabel: '공식 일정',
              basis: 'calendar',
              deepLinkTab: 'calendar',
            },
            targetType: 'calendar',
          },
          nowMs,
          '/calendar'
        )
      );
    }

    // 2. Exact release-time economic indicator alerts (within 0..5 minutes after release)
    for (const ev of events) {
      if (ev.type !== 'ECONOMIC') continue;
      const evMs = new Date(ev.startDateTime).getTime();
      if (isNaN(evMs)) continue;
      const elapsed = nowMs - evMs;
      if (elapsed >= 0 && elapsed <= 5 * 60 * 1000) {
        const dedupeKey = `cal_release_${uid}_${ev.id}`;
        if (dispatchedCalendarKeys.has(dedupeKey)) continue;

        dispatchedCalendarKeys.set(dedupeKey, nowMs);
        schedulePersist();

        generated.push(
          pushNotification(
            {
              uid,
              type: 'market_event',
              title: `📢 [경제지표 발표] ${ev.title}`,
              message: `${ev.title} 발표 시각(${ev.timeKST})입니다. 시장 변동성에 유의하세요. (${ev.source})`,
              reason: '주요 경제지표 발표',
              metrics: {
                market: ev.market,
                isRealtime: true,
                delayLabel: '공식 일정',
                basis: 'calendar',
                deepLinkTab: 'calendar',
              },
              targetType: 'calendar',
            },
            nowMs,
            '/calendar'
          )
        );
      }
    }
  }

  return generated;
}

export function getAlertEngineDiagnostics() {
  return {
    activeRulesCount: userAlertRules.length,
    registeredPreferenceUsers: userPreferencesMap.size,
    activeWatchlistUsers: activeUserWatchlists.size,
    trackedShortTermSymbols: shortTermPriceHistory.size,
    cooldownEntries: cooldownMap.size,
    latchedThresholds: Array.from(activeCrossedState.values()).filter(Boolean).length,
    notificationsStored: serverNotifications.length,
    stateFile: path.basename(stateFilePath),
  };
}
