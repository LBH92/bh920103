import 'dotenv/config';

// Suppress benign internal Firestore idle stream disconnect logs in Node.js runtime
if (typeof console !== 'undefined') {
  const originalError = console.error;
  console.error = (...args: any[]) => {
    const str = args.map(a => (typeof a === 'string' ? a : (a?.message || ''))).join(' ');
    if (
      str.includes('Disconnecting idle stream') ||
      str.includes('Timed out waiting for new targets') ||
      (str.includes('@firebase/firestore') && str.includes('CANCELLED'))
    ) {
      console.debug('[Server][Firebase] Idle stream disconnected:', ...args);
      return;
    }
    originalError.apply(console, args);
  };
}

import express from 'express';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import fs from 'fs';
import zlib from 'zlib';
import { monitorEventLoopDelay } from 'perf_hooks';
import { fileURLToPath } from 'url';
import { 
  fetchRealStockData, 
  fetchRealStockDataWithSource,
  fetchAllRealStocks, 
  fetchAllRealStocksWithSource,
  fetchRealIndices, 
  fetchRealIndicesWithSource,
  fetchRealExchangeRate,
  fetchUnifiedStockChart,
  fetchStockInvestorFlow,
  flushLastValidStockCache,
  pruneServerCache,
  toCompactStockQuote,
  TRACKED_STOCKS
} from './server/stockApiService';
import { Stock, AppNotification, MarketFilterType, RankingSortType, KiwoomChartResponse, ChartCandleType } from './src/types';
import { kiwoomApiService } from './server/kiwoomApiService';
import { rankingApiService } from './server/rankingApiService';
import { indexApiService } from './server/indexApiService';
import { matchHangulSearch } from './src/utils/hangul';
import { isUSStockSymbol, standardizeTicker } from './src/utils/stocks/ticker';
import { sanitizeAndValidateCandles } from './src/utils/chartSanitizer';
import { usStockSearchService } from './server/usStockMaster';
import { cryptoMasterService } from './server/cryptoMasterService';
import { getKrStockEnMeta } from './server/krStockEnNames';
import { serverResilienceService } from './server/serverResilienceService';
import { randomUUID } from 'crypto';
import { INITIAL_STOCKS, INITIAL_INDICES, INITIAL_EXCHANGE_RATE, generateOrderBook } from './src/services/mockData';

const eventLoopMonitor = monitorEventLoopDelay({ resolution: 20 });
eventLoopMonitor.enable();

process.on('unhandledRejection', (reason: any) => {
  const msg = reason?.message || String(reason || 'Unhandled Rejection');
  console.error('[Process][unhandledRejection]', msg);
  serverResilienceService.recordError({
    type: 'INTERNAL_SERVER_ERROR',
    message: `UnhandledRejection: ${msg}`,
    service: 'Process',
  });
});

process.on('uncaughtException', (err: Error) => {
  console.error('[Process][uncaughtException]', err?.message || err);
  serverResilienceService.recordError({
    type: 'INTERNAL_SERVER_ERROR',
    message: `UncaughtException: ${err?.message || String(err)}`,
    service: 'Process',
  });
});

async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  if (items.length === 0) return [];
  const results = new Array<R>(items.length);
  let nextIndex = 0;
  const workerCount = Math.min(Math.max(1, concurrency), items.length);
  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (nextIndex < items.length) {
        const current = nextIndex++;
        results[current] = await worker(items[current], current);
      }
    })
  );
  return results;
}
import {
  evaluateMarketData,
  getMonitoringConfig,
  updateMonitoringConfig,
  getRecentAlertEvents,
  pushAlertEvent,
  explainMarketEventWithGemini,
  seedInitialMarketEvents,
} from './server/marketMonitorService';
import {
  evaluateUserAlertRules,
  getUserAlertRules,
  addUserAlertRule,
  updateUserAlertRule,
  deleteUserAlertRule,
  getNotifications,
  addServerNotification,
  markNotificationAsRead,
  markAllNotificationsAsRead,
  deleteNotification,
  setActiveUserWatchlist,
  getActiveUserWatchlists,
  clearUserAlertCooldowns,
  clearServerNotifications,
  getUserNotificationPreferences,
  saveUserNotificationPreferences,
  evaluateWatchlistNewsAlerts,
  evaluateMarketOpenCloseAlerts,
  evaluateEconomicCalendarAlerts,
  flushAlertEngineStateSync,
  getAlertEngineDiagnostics,
  QuoteFreshnessMeta,
} from './server/userAlertEngine';
import {
  generateAiStockBriefing,
  updateServerDataReferences,
  get_stock_quote,
  get_stock_chart,
  get_stock_news,
  get_market_status,
  get_related_posts,
} from './server/aiBriefingService';
import {
  processStockDataQuery,
  updateQueryServiceData,
  get_stock_volume,
  get_watchlist,
  get_market_summary,
  get_top_gainers,
  get_top_losers,
  get_volume_spikes,
} from './server/aiStockQueryService';
import { newsApiService } from './server/newsApiService';
import { createAdminRouter, verifyFirebaseIdToken } from './server/adminServerService';
import { fcmServerService } from './server/fcmServerService';
import { getGlobalMarketSummary } from './server/globalMarketService';
import { unifiedFinancialHubService } from './server/unifiedFinancialHubService';
import { userAiVaultService } from './server/userAiVaultService';
import { marketCalendarService } from './server/marketCalendarService';
import { calendarAlertService } from './server/calendarAlertService';
import { marketHeatmapService } from './server/marketHeatmapService';
import { chatImageUploadService } from './server/chatImageUploadService';
import multer from 'multer';
import { verifyAndAward } from './server/activityService';
import { disclosureApiService } from './server/disclosureApiService';
import { editorialContentService } from './server/editorialContentService';
import { seoPrerenderService, STATIC_PAGE_SEO } from './server/seoPrerenderService';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const isProduction = process.env.NODE_ENV === 'production';
const PORT = isProduction ? (Number(process.env.PORT) || 3000) : 3000;

// Environment Data Source Configuration:
// Default strictly to REAL stock data source (Live Exchange & Yahoo Finance feeds)
const isFixedIpServer = kiwoomApiService.isFixedIpServer();
const RAW_STOCK_DATA_SOURCE = (process.env.STOCK_DATA_SOURCE || 'REAL').trim().toUpperCase();
const DEFAULT_SOURCE = (RAW_STOCK_DATA_SOURCE === 'MOCK' || RAW_STOCK_DATA_SOURCE === 'TEST') ? 'MOCK' : 'REAL';

console.log(`[Server] Default Stock Data Source: ${DEFAULT_SOURCE} (raw: ${RAW_STOCK_DATA_SOURCE}, isProduction: ${isProduction}, isFixedIpServer: ${isFixedIpServer}, KiwoomConfigured: ${kiwoomApiService.isConfigured()})`);

// In-Memory Server Mock Stock Data State (Simulating Exchange Live Feed for MOCK mode)
let mockServerStocks = [...INITIAL_STOCKS];
let mockServerIndices = [...INITIAL_INDICES];
let mockServerExchangeRate = { ...INITIAL_EXCHANGE_RATE };

// Market Anomaly Detection Engine (Real events only, zero dummy seeding)
// Note: Only real-time verified anomalies are accumulated

// Centralized Server-Side Market Anomaly Detection Engine (Real Kiwoom Data Only)
export async function runRealKiwoomMarketEvaluation(
  specificUid?: string, 
  specificWatchlist?: string[]
): Promise<AppNotification[]> {
  try {
    if (specificUid && specificWatchlist && specificWatchlist.length > 0) {
      setActiveUserWatchlist(specificUid, specificWatchlist);
    }

    // 1. Collect all monitored stock symbols across user alert rules & watchlists
    const symbolSet = new Set<string>();
    const allRules = getUserAlertRules();
    for (const rule of allRules) {
      if (rule.enabled && rule.symbol && rule.symbol !== 'MARKET') {
        symbolSet.add(rule.symbol);
      }
    }

    for (const item of getActiveUserWatchlists()) {
      for (const sym of item.symbols) {
        if (sym && sym !== 'MARKET') symbolSet.add(sym);
      }
    }

    if (specificWatchlist) {
      for (const sym of specificWatchlist) {
        if (sym && sym !== 'MARKET') symbolSet.add(sym);
      }
    }

    // Ensure core benchmark stocks are monitored
    if (symbolSet.size === 0) {
      symbolSet.add('005930');
      symbolSet.add('000660');
    }

    // 2. Fetch real quotes concurrently (bounded) for monitored symbols
    // (Uses serverCache & kiwoom stockPriceCache so multiple users watching the same stock share 1 fetch)
    const realStocks: Stock[] = [];
    const quoteMetaBySymbol: Record<string, QuoteFreshnessMeta> = {};
    const evalNowMs = Date.now();
    await mapWithConcurrency(Array.from(symbolSet), 6, async (sym) => {
      try {
        const res = await fetchRealStockDataWithSource(sym);
        if (
          res.stock && 
          res.stock.price > 0 && 
          !isNaN(res.stock.price) && 
          res.stock.volume >= 0
        ) {
          realStocks.push(res.stock);
          const isUs = res.stock.market === 'US' || /^[A-Z]{1,5}(\.[A-Z])?$/.test(res.stock.symbol);
          const isCoin = res.stock.market === 'COIN' || res.stock.symbol.startsWith('KRW-');
          quoteMetaBySymbol[res.stock.symbol] = {
            isRealtime: !isUs && res.dataSource !== 'mock',
            delayLabel: isCoin ? '실시간 (Upbit)' : isUs ? '15분 지연 (Yahoo)' : '실시간 (KRX)',
            asOfMs: evalNowMs,
            isMock: res.dataSource === 'mock',
            marketSession: 'OPEN',
          };
        }
      } catch {
        // Safe skip on single symbol network/rate-limit error
      }
    });

    // 3. Fetch real Kiwoom indices (KOSPI & KOSDAQ)
    const indicesRes = await fetchRealIndicesWithSource();
    const realIndices = indicesRes.indices;

    // 4. Update AI server references with real data & real FX
    try {
      const latestFx = await fetchRealExchangeRate().catch(() => mockServerExchangeRate);
      updateServerDataReferences(realStocks, realIndices, latestFx);
      updateQueryServiceData(realStocks, realIndices, latestFx);
    } catch {}

    // 5. Run Market-Wide and User Anomaly Evaluation on shared server quotes
    evaluateMarketData(realStocks, realIndices);
    const notifications = evaluateUserAlertRules(realStocks, realIndices, {
      nowMs: evalNowMs,
      quoteMetaBySymbol,
    });
    return notifications;
  } catch (err) {
    console.warn('[RealMarketMonitor] Error running evaluation:', err);
    return [];
  }
}

// Background Periodic Evaluation Loop (runs every 15 seconds, deduplicated & tracked)
let isEvaluatingBackground = false;
let lastExtendedAlertCheckMs = 0;
const bgEvalInterval = setInterval(async () => {
  if (isEvaluatingBackground) return;
  isEvaluatingBackground = true;
  try {
    await runRealKiwoomMarketEvaluation();

    // Run shared News / Market Open-Close / Economic Calendar evaluation every 60s
    const now = Date.now();
    if (now - lastExtendedAlertCheckMs >= 60 * 1000) {
      lastExtendedAlertCheckMs = now;
      evaluateMarketOpenCloseAlerts(now);
      evaluateEconomicCalendarAlerts(now);
      if (getActiveUserWatchlists().length > 0) {
        try {
          const newsRes = await newsApiService.getNews('', 'all', 1, 30);
          if (newsRes?.items?.length) {
            evaluateWatchlistNewsAlerts(newsRes.items, {}, now);
          }
        } catch {}
      }
    }
  } catch (err) {
    console.warn('[RealMarketMonitor] Background interval error:', err);
  } finally {
    isEvaluatingBackground = false;
  }
}, 15000);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024 }, // 20MB limit
});

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '10mb' }));

  // Origin-allowlisted CORS for Capacitor mobile WebView & Cloud Run preview domains
  app.use('/api', (req, res, next) => {
    const origin = req.headers.origin;
    if (origin) {
      const isAllowed =
        origin === 'capacitor://localhost' ||
        origin === 'ionic://localhost' ||
        origin === 'http://localhost' ||
        origin === 'https://localhost' ||
        origin.startsWith('http://localhost:') ||
        origin.startsWith('http://127.0.0.1:') ||
        /^https:\/\/[a-z0-9.-]+\.run\.app$/i.test(origin) ||
        (process.env.APP_URL && origin === process.env.APP_URL.replace(/\/+$/, ''));
      if (isAllowed) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-User-Uid, X-Requested-With');
        res.setHeader('Access-Control-Allow-Credentials', 'true');
      }
    }
    if (req.method === 'OPTIONS') {
      return res.sendStatus(204);
    }
    next();
  });

  const clientTickStreams = new Set<express.Response>();
  const clientOrderBookStreams = new Set<express.Response>();

  // Non-blocking gzip compression for JSON payloads >= 1KB (Nginx/proxy compatible)
  app.use((req, res, next) => {
    if (req.method === 'HEAD') return next();
    const acceptEncoding = String(req.headers['accept-encoding'] || '');

    const origJson = res.json.bind(res);
    res.json = ((body?: any) => {
      res.vary('Accept-Encoding');
      if (
        !/\bgzip\b/i.test(acceptEncoding) ||
        res.headersSent ||
        res.getHeader('Content-Encoding') ||
        res.statusCode === 204 ||
        res.statusCode === 304
      ) {
        return origJson(body);
      }
      let jsonStr: string;
      try {
        jsonStr = JSON.stringify(body);
      } catch {
        return origJson(body);
      }
      if (!jsonStr || Buffer.byteLength(jsonStr, 'utf8') < 1024) {
        return origJson(body);
      }
      zlib.gzip(jsonStr, (err, compressed) => {
        if (err || res.headersSent) {
          return origJson(body);
        }
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Content-Encoding', 'gzip');
        res.setHeader('Content-Length', String(compressed.length));
        res.end(compressed);
      });
      return res;
    }) as any;
    next();
  });

  // -------------------------------------------------------------
  // Request ID Tracing & Sanitized Logger Middleware
  // -------------------------------------------------------------
  app.use((req, res, next) => {
    const requestId = (req.headers['x-request-id'] as string) || randomUUID();
    (req as any).requestId = requestId;
    res.setHeader('X-Request-Id', requestId);
    next();
  });

  // Dedicated routes for Service Worker and PWA Manifest
  app.get('/firebase-messaging-sw.js', (_req, res) => {
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.setHeader('Service-Worker-Allowed', '/');
    res.sendFile(path.join(__dirname, 'public', 'firebase-messaging-sw.js'));
  });

  app.get('/manifest.json', (_req, res) => {
    res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
    res.sendFile(path.join(__dirname, 'public', 'manifest.json'));
  });

  // -------------------------------------------------------------
  // Dynamic SEO Sitemap & Robots.txt (Must precede static public file middleware)
  // -------------------------------------------------------------
  app.get('/robots.txt', (req, res) => {
    const baseUrl = seoPrerenderService.resolveBaseUrl(req);
    const content = `# robots.txt for Byeongdol Investment
User-agent: *
Allow: /
Allow: /insights
Allow: /insights/*
Allow: /about
Allow: /privacy
Allow: /terms
Allow: /disclaimer
Allow: /contact

Disallow: /admin
Disallow: /admin/*
Disallow: /profile
Disallow: /api/*

Sitemap: ${baseUrl}/sitemap.xml
`;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(content);
  });

  app.get('/sitemap.xml', async (req, res) => {
    try {
      const baseUrl = seoPrerenderService.resolveBaseUrl(req);
      let publishedList: any[] = [];
      try {
        publishedList = await editorialContentService.getPublicPublishedInsights(undefined, 100);
      } catch {}

      const coreUrls = [
        { path: '', changefreq: 'daily', priority: '1.0' },
        { path: '/insights', changefreq: 'daily', priority: '0.9' },
        { path: '/insights/domestic-market', changefreq: 'daily', priority: '0.8' },
        { path: '/insights/us-market', changefreq: 'daily', priority: '0.8' },
        { path: '/insights/economy', changefreq: 'daily', priority: '0.8' },
        { path: '/about', changefreq: 'monthly', priority: '0.5' },
        { path: '/privacy', changefreq: 'monthly', priority: '0.5' },
        { path: '/terms', changefreq: 'monthly', priority: '0.5' },
        { path: '/disclaimer', changefreq: 'monthly', priority: '0.5' },
        { path: '/contact', changefreq: 'monthly', priority: '0.5' },
      ];

      const xmlEntries = coreUrls.map(u => `  <url>
    <loc>${baseUrl}${u.path}</loc>
    <changefreq>${u.changefreq}</changefreq>
    <priority>${u.priority}</priority>
  </url>`).join('\n');

      const formatLastMod = (raw: any): string | null => {
        if (!raw) return null;
        // 1. Firestore Timestamp instance with toDate()
        if (typeof raw?.toDate === 'function') {
          try {
            const d = raw.toDate();
            if (d instanceof Date && !isNaN(d.getTime())) {
              return d.toISOString().split('T')[0];
            }
          } catch {}
        }
        // 2. Firestore Timestamp serialized object with _seconds or seconds
        if (typeof raw?.seconds === 'number' || typeof raw?._seconds === 'number') {
          const secs = raw.seconds ?? raw._seconds;
          const d = new Date(secs * 1000);
          if (!isNaN(d.getTime())) {
            return d.toISOString().split('T')[0];
          }
        }
        // 3. Date instance
        if (raw instanceof Date) {
          if (!isNaN(raw.getTime())) {
            return raw.toISOString().split('T')[0];
          }
        }
        // 4. Epoch timestamp in seconds or milliseconds
        if (typeof raw === 'number') {
          const ms = raw > 1e11 ? raw : raw * 1000;
          const d = new Date(ms);
          if (!isNaN(d.getTime())) {
            return d.toISOString().split('T')[0];
          }
        }
        // 5. ISO String or parseable date string
        if (typeof raw === 'string') {
          if (raw.includes('T')) {
            const part = raw.split('T')[0];
            if (/^\d{4}-\d{2}-\d{2}$/.test(part)) return part;
          }
          const d = new Date(raw);
          if (!isNaN(d.getTime())) {
            return d.toISOString().split('T')[0];
          }
        }
        return null;
      };

      const articleEntries = publishedList.map(a => {
        const lastMod = formatLastMod(a.updatedAt || a.createdAt || a.publishedAt);
        const lastModTag = lastMod ? `\n    <lastmod>${lastMod}</lastmod>` : '';
        return `  <url>
    <loc>${baseUrl}/insights/${a.id}</loc>${lastModTag}
    <changefreq>weekly</changefreq>
    <priority>0.7</priority>
  </url>`;
      }).join('\n');

      const sitemapXml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${xmlEntries}
${articleEntries}
</urlset>`;

      res.setHeader('Content-Type', 'application/xml; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=1800');
      res.send(sitemapXml);
    } catch (err: any) {
      res.status(500).send(`Error generating sitemap: ${err.message}`);
    }
  });

  // Serve static public assets (icons, etc.)
  app.use(express.static(path.join(__dirname, 'public')));

  // Fallback SVG placeholder for missing images (Clean dark mode card)
  const FALLBACK_IMAGE_SVG = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200" viewBox="0 0 320 200" fill="none">` +
    `<rect width="320" height="200" rx="12" fill="#131722" stroke="#2a2e39" stroke-width="1.5"/>` +
    `<path d="M160 70v35m0 20h.01" stroke="#94a3b8" stroke-width="3" stroke-linecap="round"/>` +
    `<text x="160" y="150" fill="#94a3b8" font-size="12" font-weight="500" text-anchor="middle" font-family="-apple-system, sans-serif">이미지를 찾을 수 없습니다</text>` +
    `</svg>`,
    'utf-8'
  );

  // Serve static uploaded media safely with directory existence fallback
  const uploadsDir = path.join(process.cwd(), 'public', 'uploads');
  if (!fs.existsSync(uploadsDir)) {
    fs.mkdirSync(uploadsDir, { recursive: true });
  }
  app.use('/uploads', express.static(uploadsDir));
  app.use('/upload', express.static(uploadsDir));

  // If uploaded file is missing from disk, return valid SVG image with 404
  app.use(['/uploads', '/upload'], (req, res) => {
    console.log(`[404] Resource not found: ${req.url}, Initiator: ${req.headers['referer'] || 'unknown'}`);
    res.status(404)
       .setHeader('Content-Type', 'image/svg+xml; charset=utf-8')
       .setHeader('Cache-Control', 'public, max-age=60')
       .send(FALLBACK_IMAGE_SVG);
  });

  // -------------------------------------------------------------
  // 1. Health & Readiness Monitoring Endpoints (Zero secrets exposed)
  // -------------------------------------------------------------
  // Liveness Check: Confirms the HTTP process is running and responding
  app.get('/health', (_req, res) => {
    const memory = process.memoryUsage();
    const meanLagMs = Number((eventLoopMonitor.mean / 1e6).toFixed(2));
    res.status(200).json({
      status: 'OK',
      timestamp: new Date().toISOString(),
      uptimeSeconds: Math.floor(process.uptime()),
      memoryUsageMB: Math.floor(memory.heapUsed / 1024 / 1024),
      heapTotalMB: Math.floor(memory.heapTotal / 1024 / 1024),
      rssMB: Math.floor(memory.rss / 1024 / 1024),
      eventLoopLagMs: Number.isFinite(meanLagMs) ? meanLagMs : 0,
      sseClients: clientTickStreams.size + clientOrderBookStreams.size,
      environment: process.env.NODE_ENV || 'development',
    });
  });

  // Readiness Check: Real probing of core dependencies (Firebase, Kiwoom, Market Data)
  app.get('/ready', async (_req, res) => {
    try {
      const fbStatus = await serverResilienceService.probeFirebaseHealth();
      const kwStatus = serverResilienceService.probeKiwoomHealth(kiwoomApiService);
      const isMarketHealthy = Date.now() - new Date(serverResilienceService.getLastMarketSuccessAt()).getTime() < 120000;

      const isOverallReady = fbStatus.status !== 'ERROR';
      const statusCode = isOverallReady ? 200 : 503;

      res.status(statusCode).json({
        status: isOverallReady ? 'READY' : 'DEGRADED',
        timestamp: new Date().toISOString(),
        uptimeSeconds: Math.floor(process.uptime()),
        components: {
          server: { status: 'OK', uptime: Math.floor(process.uptime()) },
          firebase: {
            status: fbStatus.status,
            message: fbStatus.message,
            verifiedAt: new Date().toISOString(),
          },
          kiwoom: {
            status: kwStatus.status,
            mode: kwStatus.mode,
            message: kwStatus.message,
            verifiedAt: new Date().toISOString(),
          },
          marketData: {
            status: isMarketHealthy ? 'HEALTHY' : 'DEGRADED',
            provider: DEFAULT_SOURCE === 'REAL' ? 'Kiwoom + KRX Feed' : 'Exchange Resilient Pipeline',
            lastSuccessAt: serverResilienceService.getLastMarketSuccessAt(),
          },
        },
        disasterRecovery: {
          activeCircuitBreakers: 0,
          recentErrorsCount: serverResilienceService.getRecentErrors().length,
        },
      });
    } catch (err: any) {
      res.status(503).json({
        status: 'NOT_READY',
        error: 'Readiness check failed during component verification',
        timestamp: new Date().toISOString(),
      });
    }
  });

  // -------------------------------------------------------------
  // Security Middlewares: Rate Limiting & Input Sanitization
  // -------------------------------------------------------------
  interface RateLimitRecord {
    count: number;
    resetAt: number;
  }
  const rateLimitMap = new Map<string, RateLimitRecord>();
  const MAX_RATE_LIMIT_ENTRIES = 5000;

  const rateLimitPruneInterval = setInterval(() => {
    const now = Date.now();
    for (const [key, rec] of rateLimitMap.entries()) {
      if (now > rec.resetAt) {
        rateLimitMap.delete(key);
      }
    }
    pruneServerCache();
  }, 60000);

  const createRateLimiter = (maxRequests: number, windowMs: number) => {
    return (req: express.Request, res: express.Response, next: express.NextFunction) => {
      const ip = (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.socket.remoteAddress || 'client';
      const key = `${req.path}:${ip}`;
      const now = Date.now();
      let record = rateLimitMap.get(key);

      if (!record || now > record.resetAt) {
        record = { count: 1, resetAt: now + windowMs };
        if (rateLimitMap.size >= MAX_RATE_LIMIT_ENTRIES) {
          const oldestKey = rateLimitMap.keys().next().value;
          if (oldestKey) rateLimitMap.delete(oldestKey);
        }
        rateLimitMap.set(key, record);
      } else {
        record.count++;
      }

      res.setHeader('X-RateLimit-Limit', maxRequests);
      res.setHeader('X-RateLimit-Remaining', Math.max(0, maxRequests - record.count));

      if (record.count > maxRequests) {
        console.log(`[RateLimiter] 429 triggered for: ${req.path}, IP: ${ip}`);
        const retryAfterSec = Math.ceil((record.resetAt - now) / 1000);
        res.setHeader('Retry-After', retryAfterSec);
        return res.status(429).json({
          error: '요청 빈도가 너무 높습니다 (Rate Limit Exceeded). 잠시 후 다시 시도해주세요.',
          retryAfterSeconds: retryAfterSec,
        });
      }
      next();
    };
  };

  const generalLimiter = createRateLimiter(500, 60 * 1000); // 500 requests per minute
  const aiLimiter = createRateLimiter(100, 60 * 1000);       // 100 requests per minute for AI

  // Apply general rate limit to all /api routes
  app.use('/api', generalLimiter);

  // Apply stricter rate limit to AI intensive endpoints
  app.use('/api/ai', aiLimiter);
  app.use('/api/market/monitoring/explain', aiLimiter);

  // Helper validation functions (permits stocks, tickers with dots/hyphens, indices ^IXIC, commodities CL=F, and crypto/forex pairs)
  const isValidStockSymbol = (symbol: string): boolean => {
    return typeof symbol === 'string' && /^[\^0-9A-Za-z.\-_:=/]{1,25}$/.test(symbol);
  };

  const sanitizeInputText = (input: any, maxLength = 300): string => {
    if (typeof input !== 'string') return '';
    return input.slice(0, maxLength).replace(/[<>{}]/g, '').trim();
  };

  // Helper to determine target data source for request (env or query override)
  const getRequestedSource = (req: express.Request): string => {
    const qSource = (req.query.source as string)?.toUpperCase();
    if (qSource === 'REAL' || qSource === 'MOCK' || qSource === 'KIWOOM') return qSource;
    return DEFAULT_SOURCE;
  };

  // -------------------------------------------------------------
  // Backend API Layer
  // -------------------------------------------------------------

  // 1-0. Real-time Stock Rankings (KOSPI & KOSDAQ, Gainers/Losers/Volume/Trading Value TOP 20)
  app.get('/api/stocks/ranking', async (req, res) => {
    try {
      const market = ((req.query.market as string)?.toUpperCase() || 'ALL') as MarketFilterType;
      const sort = ((req.query.sort as string)?.toLowerCase() || 'change_rise') as RankingSortType;

      const validMarkets: MarketFilterType[] = ['ALL', 'KOSPI', 'KOSDAQ'];
      const validSorts: RankingSortType[] = ['change_rise', 'change_fall', 'volume', 'trading_value'];

      const safeMarket = validMarkets.includes(market) ? market : 'ALL';
      const safeSort = validSorts.includes(sort) ? sort : 'change_rise';

      const ranking = await rankingApiService.getRankings(safeMarket, safeSort);
      res.setHeader('Cache-Control', 'public, max-age=15');
      res.setHeader('X-Data-Source', ranking.dataSource);
      res.json(ranking);
    } catch (err: any) {
      console.error('[Server] Ranking fetch error:', err.message);
      res.status(500).json({ error: '종목 순위를 조회하는 중 오류가 발생했습니다.', details: err.message });
    }
  });

  // 1. All Stocks
  app.get('/api/stocks', async (req, res) => {
    const source = getRequestedSource(req);
    const includeCandles = req.query.includeCandles === 'true';
    res.setHeader('Cache-Control', 'no-cache');

    if (source !== 'MOCK') {
      try {
        const { stocks, dataSource } = await fetchAllRealStocksWithSource();
        if (stocks && stocks.length > 0) {
          res.setHeader('X-Data-Source', dataSource);
          return res.json(includeCandles ? stocks : stocks.map(toCompactStockQuote));
        }
      } catch (err: any) {
        console.log('[Server] Error fetching real stocks, falling back:', err.message);
      }
    }

    // Fallback to mock data
    res.setHeader('X-Data-Source', 'mock');
    res.json(includeCandles ? mockServerStocks : mockServerStocks.map(toCompactStockQuote));
  });

  // 1-1. Kiwoom API Diagnostics & Live Test
  app.get('/api/kiwoom/test', async (req, res) => {
    try {
      const registeredIp = (req.query.registeredIp as string) || (req.query.ip as string) || undefined;
      const diag = await kiwoomApiService.runDiagnostics(registeredIp);
      res.json({
        service: 'Kiwoom Open API',
        timestamp: new Date().toISOString(),
        configured: kiwoomApiService.isConfigured(),
        config: kiwoomApiService.getConfig(),
        masterStockCount: kiwoomApiService.getMasterStockCounts(),
        wsConnected: kiwoomApiService.isWsConnected(),
        subscribedSymbols: kiwoomApiService.getSubscribedSymbols(),
        subscribedOrderBookSymbols: kiwoomApiService.getSubscribedOrderBookSymbols(),
        diagnostics: diag,
      });
    } catch (err: any) {
      res.status(500).json({
        error: '키움 API 진단 테스트 실패',
        message: err.message,
      });
    }
  });

  // 1-1-0-0. Kiwoom Quote Parsing & Field Mapping Validation Test
  app.get('/api/kiwoom/quote-test', async (req, res) => {
    try {
      const symbol = (req.query.symbol as string) || '005930';
      const isConfigured = kiwoomApiService.isConfigured();

      let liveResult: any = null;
      let liveError: string | null = null;

      if (isConfigured) {
        try {
          liveResult = await kiwoomApiService.fetchStockPrice(symbol);
        } catch (err: any) {
          liveError = err.message;
        }
      }

      // Built-in field parsing validation scenarios (verifying standard, comma, nested output, and weekend fallback)
      const testCases = [
        {
          scenario: '1. 표준 키움 단일 평면 객체 (ka10001)',
          raw: { stk_cd: '005930', stk_nm: '삼성전자', cur_prc: '70000', base_pric: '69500', pred_pre: '500', flu_rt: '0.72', pre_sig: '2', trde_qty: '12500000' },
          expectedPrice: 70000,
          expectedChange: 500,
          expectedChangePercent: 0.72,
        },
        {
          scenario: '2. 콤마(,) 포함 문자열 및 음수 하락 부호 (pre_sig: 5)',
          raw: { stk_cd: '000660', stk_nm: 'SK하이닉스', cur_prc: '175,000', base_pric: '180,000', pred_pre: '5,000', flu_rt: '2.78%', pre_sig: '5', trde_qty: '3,200,500' },
          expectedPrice: 175000,
          expectedChange: -5000,
          expectedChangePercent: -2.78,
        },
        {
          scenario: '3. 표준 중첩 output 구조 및 KIS 필드명 (stck_prpr, stck_clpr, prdy_vrss)',
          raw: { return_code: 0, output: { stk_cd: '005380', prdt_name: '현대차', stck_prpr: '240,500', stck_clpr: '238,000', prdy_vrss: '+2,500', prdy_ctrt: '+1.05', prdy_vrss_sign: '2', acml_vol: '850,000' } },
          expectedPrice: 240500,
          expectedChange: 2500,
          expectedChangePercent: 1.05,
        },
        {
          scenario: '4. 주말/장마감 시간대 체결가 0원 -> 최근 거래일 종가(base_pric) 정상 대체',
          raw: { stk_cd: '005930', stk_nm: '삼성전자', cur_prc: '0', base_pric: '70,000', pred_pre: '0', flu_rt: '0.00', pre_sig: '3', trde_qty: '0' },
          expectedPrice: 70000,
          expectedChange: 0,
          expectedChangePercent: 0,
        },
      ];

      const validationScenarios = testCases.map(tc => {
        const parsed = kiwoomApiService.parseKiwoomStockQuote(tc.raw.stk_cd || (tc.raw.output as any)?.stk_cd || '005930', tc.raw);
        return {
          scenario: tc.scenario,
          inputRaw: tc.raw,
          parsed,
          expectedPrice: tc.expectedPrice,
          passPrice: parsed.price === tc.expectedPrice,
          passChange: parsed.change === tc.expectedChange,
          passPercent: Math.abs((parsed.changePercent || 0) - tc.expectedChangePercent) < 0.05,
        };
      });

      res.json({
        symbol,
        liveQuery: {
          attempted: isConfigured,
          success: !!(liveResult && liveResult.price),
          result: liveResult,
          error: liveError,
        },
        parsingSelfValidation: {
          allPassed: validationScenarios.every(s => s.passPrice && s.passChange && s.passPercent),
          scenarios: validationScenarios,
        },
      });
    } catch (err: any) {
      res.status(500).json({ error: '시세 파싱 테스트 실행 실패', message: err.message });
    }
  });

  // 1-1-0. Update Kiwoom Credentials & Live Re-test
  app.post('/api/kiwoom/config', async (req, res) => {
    try {
      const { appKey, appSecret, isMock, registeredIp } = req.body || {};
      if (!appKey || !appSecret) {
        return res.status(400).json({ error: 'App Key와 App Secret을 모두 입력해 주세요.' });
      }

      // Update credentials and persist to .env
      kiwoomApiService.updateCredentials(String(appKey), String(appSecret), isMock === true);

      // Run live diagnostics (OAuth token + 삼성전자 005930 현재가 실시간 테스트)
      const diag = await kiwoomApiService.runDiagnostics(registeredIp);

      res.json({
        success: true,
        message: '키움 API 환경설정이 적용되었습니다.',
        configured: kiwoomApiService.isConfigured(),
        config: kiwoomApiService.getConfig(),
        diagnostics: diag,
      });
    } catch (err: any) {
      res.status(500).json({
        error: '키움 API 설정 저장 및 진단 실패',
        message: err.message,
      });
    }
  });

  // 1-1-0-1. Get Server Public IP for Kiwoom OpenAPI Portal IP registration
  app.get('/api/kiwoom/server-ip', async (_req, res) => {
    const serverIp = await kiwoomApiService.detectPublicServerIp(true);
    const isFixedIp = kiwoomApiService.isFixedIpServer();
    res.json({
      serverIp,
      isFixedIp,
      ipType: isFixedIp ? 'fixed_nat' : 'dynamic_cloud_run',
      verifiedAt: new Date().toISOString(),
      guide: '키움 REST API 홈페이지 > API 사용신청 화면에서 위 공인 IP를 등록해 주세요. (주의: Cloud Run 기본 환경은 Google Cloud 동적 IP 풀을 사용하므로, 인스턴스 재배포 시 IP가 변경될 수 있습니다)',
    });
  });

  // 1-1-0-2. Inject Access Token
  app.post('/api/kiwoom/token', (req, res) => {
    const { token } = req.body || {};
    if (token && typeof token === 'string') {
      kiwoomApiService.setAccessToken(token);
      return res.json({ success: true, message: '키움 액세스 토큰이 등록되었습니다.' });
    }
    res.status(400).json({ error: '유효한 token 문자열을 전달해 주세요.' });
  });

  // 1-1-1. Real-time Stock Execution Ticks (SSE Stream)
  // Relay Kiwoom WebSocket ticks to all active SSE browser clients
  kiwoomApiService.onTick((tick) => {
    if (clientTickStreams.size === 0) return;
    const payload = `data: ${JSON.stringify(tick)}\n\n`;
    for (const client of clientTickStreams) {
      try {
        client.write(payload);
      } catch {
        clientTickStreams.delete(client);
      }
    }
  });

  app.get('/api/stocks/ticks/stream', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    clientTickStreams.add(res);
    res.write(`data: ${JSON.stringify({ type: 'CONNECTED', ws: kiwoomApiService.isWsConnected() })}\n\n`);

    req.on('close', () => {
      clientTickStreams.delete(res);
    });
  });

  // 1-1-2. Real-time 10-Level Order Book (SSE Stream)
  // Relay Kiwoom WebSocket order book updates to all active SSE browser clients
  kiwoomApiService.onOrderBook((orderBook) => {
    if (clientOrderBookStreams.size === 0) return;
    const payload = `data: ${JSON.stringify({ ...orderBook, dataSource: 'kiwoom_ws', timestamp: new Date().toISOString() })}\n\n`;
    for (const client of clientOrderBookStreams) {
      try {
        client.write(payload);
      } catch {
        clientOrderBookStreams.delete(client);
      }
    }
  });

  app.get('/api/stocks/orderbook/stream', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    clientOrderBookStreams.add(res);
    res.write(`data: ${JSON.stringify({ type: 'CONNECTED', ws: kiwoomApiService.isWsConnected() })}\n\n`);

    req.on('close', () => {
      clientOrderBookStreams.delete(res);
    });
  });

  // Background Simulated Tick Broadcast & SSE keep-alive heartbeat (every 2.5s)
  let sseHeartbeatTick = 0;
  const sseBroadcastInterval = setInterval(() => {
    if (clientTickStreams.size === 0 && clientOrderBookStreams.size === 0) return;
    sseHeartbeatTick++;
    if (sseHeartbeatTick % 8 === 0) {
      for (const client of clientTickStreams) {
        try { client.write(': keep-alive\n\n'); } catch { clientTickStreams.delete(client); }
      }
      for (const client of clientOrderBookStreams) {
        try { client.write(': keep-alive\n\n'); } catch { clientOrderBookStreams.delete(client); }
      }
    }
    if (kiwoomApiService.isWsConnected()) return; // Kiwoom live websocket is active
    if (DEFAULT_SOURCE === 'REAL') return; // Never broadcast simulated ticks/orderbooks in REAL mode

    const subscribedList = Array.from(kiwoomApiService.getSubscribedSymbols());
    const targetSymbols = subscribedList.length > 0 ? subscribedList : ['005930', '000660'];
    const nowTime = new Date().toTimeString().slice(0, 8);

    targetSymbols.forEach(sym => {
      const stock = mockServerStocks.find(s => s.symbol === sym) || INITIAL_STOCKS.find(s => s.symbol === sym);
      if (!stock) return;

      const step = stock.price >= 100000 ? 500 : (stock.price >= 50000 ? 100 : 50);
      const delta = (Math.random() > 0.48 ? 1 : -1) * step;
      const newPrice = Math.max(100, stock.price + delta);
      const prevClose = stock.prevClose || (stock.price - stock.change);
      const newChange = newPrice - prevClose;
      const newPercent = Number(((newChange / prevClose) * 100).toFixed(2));
      stock.price = newPrice;
      stock.change = newChange;
      stock.changePercent = newPercent;
      stock.volume += Math.floor(Math.random() * 150) + 20;

      const tick = {
        symbol: stock.symbol,
        price: stock.price,
        change: stock.change,
        changePercent: stock.changePercent,
        volume: stock.volume,
        open: stock.openPrice,
        high: Math.max(stock.highPrice, newPrice),
        low: Math.min(stock.lowPrice, newPrice),
        time: nowTime,
        source: 'SIMULATED',
      };

      const tickPayload = `data: ${JSON.stringify(tick)}\n\n`;
      for (const client of clientTickStreams) {
        try {
          client.write(tickPayload);
        } catch {
          clientTickStreams.delete(client);
        }
      }

      const ob = generateOrderBook(stock);
      const obPayload = `data: ${JSON.stringify(ob)}\n\n`;
      for (const client of clientOrderBookStreams) {
        try {
          client.write(obPayload);
        } catch {
          clientOrderBookStreams.delete(client);
        }
      }
    });
  }, 2500);

  // 1-1-3. Subscribe / Unsubscribe Symbol for Execution Feeds
  app.post('/api/stocks/subscribe', (req, res) => {
    const { symbol } = req.body;
    if (symbol && isValidStockSymbol(symbol)) {
      kiwoomApiService.subscribeStock(symbol);
      res.json({ success: true, symbol, subscribed: true });
    } else {
      res.status(400).json({ error: '올바른 종목 코드가 아닙니다.' });
    }
  });

  app.post('/api/stocks/unsubscribe', (req, res) => {
    const { symbol } = req.body;
    if (symbol && isValidStockSymbol(symbol)) {
      kiwoomApiService.unsubscribeStock(symbol);
      res.json({ success: true, symbol, subscribed: false });
    } else {
      res.status(400).json({ error: '올바른 종목 코드가 아닙니다.' });
    }
  });

  // 1-1-4. Subscribe / Unsubscribe Symbol for Order Book Feeds
  app.post('/api/stocks/subscribe-orderbook', (req, res) => {
    const { symbol } = req.body;
    if (symbol && isValidStockSymbol(symbol)) {
      kiwoomApiService.subscribeOrderBook(symbol);
      res.json({ success: true, symbol, subscribed: true });
    } else {
      res.status(400).json({ error: '올바른 종목 코드가 아닙니다.' });
    }
  });

  app.post('/api/stocks/unsubscribe-orderbook', (req, res) => {
    const { symbol } = req.body;
    if (symbol && isValidStockSymbol(symbol)) {
      kiwoomApiService.unsubscribeOrderBook(symbol);
      res.json({ success: true, symbol, subscribed: false });
    } else {
      res.status(400).json({ error: '올바른 종목 코드가 아닙니다.' });
    }
  });

  // Short-TTL search response cache & in-flight deduplication
  const searchResponseCache = new Map<string, { data: any[]; timestamp: number }>();
  const inFlightSearchRequests = new Map<string, Promise<any[]>>();
  const SEARCH_CACHE_TTL_MS = 5000;

  // 1-2. Stock Search API (Must be declared before :symbol)
  app.get('/api/stocks/search', async (req, res) => {
    const query = sanitizeInputText(req.query.q as string, 50).trim();
    const market = sanitizeInputText(req.query.market as string, 10).toUpperCase();
    const limit = Math.min(parseInt(req.query.limit as string, 10) || 12, 50);

    if (!query) {
      return res.json([]);
    }

    const q = query.toLowerCase();
    const cacheKey = `${q}|${market || 'ALL'}|${limit}`;
    const cachedSearch = searchResponseCache.get(cacheKey);
    if (cachedSearch && Date.now() - cachedSearch.timestamp < SEARCH_CACHE_TTL_MS) {
      res.setHeader('X-Data-Source', 'combined');
      res.setHeader('X-Cache', 'HIT');
      res.setHeader('Cache-Control', 'no-cache');
      return res.json(cachedSearch.data);
    }

    try {
      let pending = inFlightSearchRequests.get(cacheKey);
      if (!pending) {
        pending = (async () => {
          // 0. Search Cryptocurrency Markets (Upbit & Binance Spot)
          let cryptoMatches: any[] = [];
          const shouldSearchCrypto = !market || market === 'ALL' || market === 'COIN';
          if (shouldSearchCrypto) {
            try {
              const cryptoSearchResults = await cryptoMasterService.search(query, { limit: Math.min(limit, 15) });
              cryptoMatches = await Promise.all(
                cryptoSearchResults.map(async c => {
                  let price = 0;
                  let change = 0;
                  let changePercent = 0;
                  try {
                    const quote = await cryptoMasterService.getLightQuote(c.symbol);
                    if (quote) {
                      price = quote.price;
                      change = quote.change;
                      changePercent = quote.changePercent;
                    }
                  } catch {}

                  return {
                    symbol: c.symbol,
                    name: c.name,
                    nameEn: c.nameEn,
                    market: 'COIN' as const,
                    exchange: c.exchange,
                    productType: 'SPOT' as const,
                    sector: `${c.exchange === 'UPBIT' ? '업비트' : '바이낸스'} ${c.quoteAsset} 마켓 (현물)`,
                    price,
                    change,
                    changePercent,
                    marketCap: 0,
                    currency: c.currency,
                    tradingPair: c.tradingPair,
                    baseCurrency: c.baseAsset,
                    quoteCurrency: c.quoteAsset,
                    warning: c.warning,
                    quoteAvailable: true,
                  };
                })
              );
            } catch (err: any) {
              console.warn('[ServerSearch] cryptoMasterService search error:', err.message);
            }
          }

          const fetchQuoteFast = async (sym: string) => {
            try {
              const timeout = new Promise<any>((resolve) => setTimeout(() => resolve({ stock: null }), 1200));
              const quoteRes = await Promise.race([fetchRealStockDataWithSource(sym), timeout]);
              return quoteRes?.stock || null;
            } catch {
              return null;
            }
          };

          // 1. Search US Stock Master & Global Markets
          let usMatches: any[] = [];
          if (!market || market === 'ALL' || market === 'US') {
            try {
              const usSearchResults = await usStockSearchService.search(query, limit);
              usMatches = await Promise.all(
                usSearchResults.map(async u => {
                  let price = 0;
                  let change = 0;
                  let changePercent = 0;
                  try {
                    const stock = await fetchQuoteFast(u.symbol);
                    if (stock) {
                      price = stock.price;
                      change = stock.change;
                      changePercent = stock.changePercent;
                    }
                  } catch {}

                  return {
                    symbol: u.symbol,
                    name: u.name,
                    nameEn: u.nameEn,
                    market: 'US' as const,
                    exchange: u.exchange,
                    productType: u.type,
                    sector: u.sector,
                    price,
                    change,
                    changePercent,
                    marketCap: 0,
                    currency: 'USD' as const,
                    quoteAvailable: true,
                  };
                })
              );
            } catch (err: any) {
              console.warn('[ServerSearch] usStockSearchService error:', err.message);
            }
          }

          // 2. Search Domestic Korean Stocks (KOSPI, KOSDAQ) including English names/aliases
          let domesticResults: any[] = [];
          const shouldSearchKR = !market || market === 'ALL' || market === 'KR' || market === 'KOSPI' || market === 'KOSDAQ';

          if (shouldSearchKR) {
            const masterStocks = kiwoomApiService.getMasterStocks();
            const baseStockList = masterStocks && masterStocks.length > 0
              ? masterStocks
              : TRACKED_STOCKS.map(t => ({
                  code: t.symbol,
                  name: t.name,
                  market: t.market,
                  sector: t.sector,
                  lastPrice: 0,
                  marketCap: 0,
                }));

            const matched = baseStockList.filter(s => {
              if (market && market !== 'ALL' && market !== 'KR' && s.market !== market) {
                return false;
              }
              const enMeta = getKrStockEnMeta(s.code);
              const matchesEn = Boolean(
                enMeta && (
                  enMeta.nameEn.toLowerCase().includes(q) ||
                  enMeta.aliases.some(a => a.includes(q))
                )
              );
              return (
                s.name.toLowerCase().includes(q) ||
                s.code.toLowerCase().includes(q) ||
                s.sector.toLowerCase().includes(q) ||
                matchHangulSearch(s.name, query) ||
                matchesEn
              );
            });

            const majorCodes = new Set([
              '005930', '000660', '373220', '207940', '005380', '000270', '068270',
              '005490', '105560', '035420', '051910', '035720', '028260', '196170',
              '247540', '086520', '006400', '012450', '003670', '066570', '001040'
            ]);

            matched.sort((a, b) => {
              if (a.code.toLowerCase() === q) return -1;
              if (b.code.toLowerCase() === q) return 1;
              if (a.name === query) return -1;
              if (b.name === query) return 1;
              const aEn = getKrStockEnMeta(a.code);
              const bEn = getKrStockEnMeta(b.code);
              const aEnExact = aEn && (aEn.nameEn.toLowerCase() === q || aEn.aliases.includes(q)) ? 1 : 0;
              const bEnExact = bEn && (bEn.nameEn.toLowerCase() === q || bEn.aliases.includes(q)) ? 1 : 0;
              if (aEnExact !== bEnExact) return bEnExact - aEnExact;
              if (a.code.toLowerCase().startsWith(q) && !b.code.toLowerCase().startsWith(q)) return -1;
              if (!a.code.toLowerCase().startsWith(q) && b.code.toLowerCase().startsWith(q)) return 1;
              if (a.name.startsWith(query) && !b.name.startsWith(query)) return -1;
              if (!a.name.startsWith(query) && b.name.startsWith(query)) return 1;
              const aMajor = majorCodes.has(a.code) ? 1 : 0;
              const bMajor = majorCodes.has(b.code) ? 1 : 0;
              if (aMajor !== bMajor) return bMajor - aMajor;
              return a.name.length - b.name.length;
            });

            domesticResults = await Promise.all(
              matched.slice(0, limit).map(async m => {
                let price = m.lastPrice || 0;
                let change = 0;
                let changePercent = 0;
                const enMeta = getKrStockEnMeta(m.code);
                try {
                  const stock = await fetchQuoteFast(m.code);
                  if (stock) {
                    price = stock.price;
                    change = stock.change;
                    changePercent = stock.changePercent;
                  }
                } catch {}
                return {
                  symbol: m.code,
                  name: m.name,
                  nameEn: enMeta?.nameEn,
                  market: m.market,
                  exchange: m.market,
                  productType: 'EQUITY' as const,
                  sector: m.sector,
                  price,
                  change,
                  changePercent,
                  marketCap: m.marketCap || 0,
                  currency: 'KRW' as const,
                  quoteAvailable: true,
                };
              })
            );
          }

          // 3. Market Indicators (exact/partial indicator keywords)
          const marketIndicators: any[] = [];
          const isIndicatorQuery = ['코스피', 'kospi', '코스닥', 'kosdaq', '환율', 'usd', 'krw', '원달러'].some(k => q.includes(k) || k.includes(q));
          if (isIndicatorQuery && (!market || market === 'ALL' || market === 'KR')) {
            try {
              if ('코스피'.includes(q) || 'kospi'.includes(q)) {
                const timeout = new Promise<any>(r => setTimeout(() => r(null), 1200));
                const indices = await Promise.race([indexApiService.getIndexDetail('KOSPI'), timeout]);
                if (indices) marketIndicators.push({ symbol: 'KOSPI', name: '코스피', nameEn: 'KOSPI', market: 'KOSPI', exchange: 'KRX', price: indices.value, change: indices.change, changePercent: indices.changePercent, currency: 'KRW', productType: 'INDEX' });
              }
              if ('코스닥'.includes(q) || 'kosdaq'.includes(q)) {
                const timeout = new Promise<any>(r => setTimeout(() => r(null), 1200));
                const kosdaq = await Promise.race([indexApiService.getIndexDetail('KOSDAQ'), timeout]);
                if (kosdaq) marketIndicators.push({ symbol: 'KOSDAQ', name: '코스닥', nameEn: 'KOSDAQ', market: 'KOSDAQ', exchange: 'KRX', price: kosdaq.value, change: kosdaq.change, changePercent: kosdaq.changePercent, currency: 'KRW', productType: 'INDEX' });
              }
              if ('환율'.includes(q) || 'usd'.includes(q) || '원달러'.includes(q)) {
                const timeout = new Promise<any>(r => setTimeout(() => r(null), 1200));
                const exchangeRate = await Promise.race([fetchRealExchangeRate(), timeout]);
                if (exchangeRate) marketIndicators.push({ symbol: 'USD/KRW', name: '원/달러 환율', nameEn: 'USD/KRW', market: 'KOSPI', exchange: 'FX', price: exchangeRate.rate, change: exchangeRate.change, changePercent: exchangeRate.changePercent, currency: 'KRW', productType: 'INDEX' });
              }
            } catch (err: any) {
              console.warn('[ServerSearch] Indicator search error:', err.message);
            }
          }

          let combined = [
            ...cryptoMatches,
            ...usMatches,
            ...domesticResults,
            ...marketIndicators.filter(m => m.name.toLowerCase().includes(q) || m.symbol.toLowerCase().includes(q)),
          ];

          combined.sort((a, b) => {
            const aExactSym = a.symbol.toLowerCase() === q || (a.baseCurrency && a.baseCurrency.toLowerCase() === q);
            const bExactSym = b.symbol.toLowerCase() === q || (b.baseCurrency && b.baseCurrency.toLowerCase() === q);
            if (aExactSym && !bExactSym) return -1;
            if (!aExactSym && bExactSym) return 1;

            const aExactName = a.name.toLowerCase() === q || a.name === query || (a.nameEn && a.nameEn.toLowerCase() === q);
            const bExactName = b.name.toLowerCase() === q || b.name === query || (b.nameEn && b.nameEn.toLowerCase() === q);
            if (aExactName && !bExactName) return -1;
            if (!aExactName && bExactName) return 1;

            return 0;
          });

          if (limit > 0) {
            combined = combined.slice(0, limit);
          }

          searchResponseCache.set(cacheKey, { data: combined, timestamp: Date.now() });
          if (searchResponseCache.size > 300) {
            const firstKey = searchResponseCache.keys().next().value;
            if (firstKey) searchResponseCache.delete(firstKey);
          }
          return combined;
        })().finally(() => {
          inFlightSearchRequests.delete(cacheKey);
        });
        inFlightSearchRequests.set(cacheKey, pending);
      }

      const combined = await pending;
      res.setHeader('X-Data-Source', 'combined');
      res.setHeader('X-Cache', 'MISS');
      res.setHeader('Cache-Control', 'no-cache');
      return res.json(combined);
    } catch (err: any) {
      console.error('[ServerSearch] Fatal search error:', err.message);
      return res.status(500).json({ error: '종목 검색 중 서버 오류가 발생했습니다.' });
    }
  });

  // 1-3. Batch Stock Quotes (Concurrent, Deduplicated, Compact by default)
  const resolveBatchQuotes = async (symbols: string[], includeCandles: boolean) => {
    const uniqueSymbols = Array.from(new Set(symbols)).slice(0, 50);
    const sources = new Set<string>();

    const results = await mapWithConcurrency(uniqueSymbols, 6, async (sym) => {
      if (cryptoMasterService.isCryptoSymbol(sym)) {
        try {
          const cryptoStock = await cryptoMasterService.getCryptoStockQuote(sym, { includeCandles });
          if (cryptoStock) {
            sources.add(cryptoStock.dataSource || 'crypto');
            return includeCandles ? cryptoStock : toCompactStockQuote(cryptoStock);
          }
        } catch (err: any) {
          console.warn(`[Server] Batch crypto quote error for ${sym}:`, err.message);
        }
      }

      try {
        const { stock, dataSource } = await fetchRealStockDataWithSource(sym);
        if (stock) {
          sources.add(dataSource);
          return includeCandles ? stock : toCompactStockQuote(stock);
        }
      } catch (err: any) {
        console.warn(`[Server] Batch quote error for ${sym}:`, err.message);
      }

      const fallback = DEFAULT_SOURCE !== 'REAL'
        ? (mockServerStocks.find(s => s.symbol === sym) || INITIAL_STOCKS.find(s => s.symbol === sym))
        : null;
      if (fallback) {
        sources.add('mock');
        return includeCandles ? fallback : toCompactStockQuote(fallback);
      }

      sources.add('unavailable');
      return {
        symbol: sym,
        name: sym + ' (시세 연결 실패)',
        price: 0,
        change: 0,
        changePercent: 0,
        volume: 0,
        status: 'error',
        dataSource: 'mock',
        isStale: true,
      };
    });

    const sourceHeader =
      sources.size === 0 ? 'unavailable' :
      sources.size === 1 ? Array.from(sources)[0] :
      sources.has('kiwoom') && !sources.has('yahoo') ? 'kiwoom' : 'combined';

    return { results, sourceHeader };
  };

  app.get('/api/stocks/quotes', async (req, res) => {
    const rawSymbols = (req.query.symbols as string || '')
      .split(',')
      .map(s => s.trim())
      .filter(isValidStockSymbol);
    if (rawSymbols.length === 0) {
      return res.json([]);
    }

    const includeCandles = req.query.includeCandles === 'true';
    const { results, sourceHeader } = await resolveBatchQuotes(rawSymbols, includeCandles);

    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('X-Data-Source', sourceHeader);
    res.json(results);
  });

  app.post('/api/stocks/quotes', async (req, res) => {
    const rawSymbols = Array.isArray(req.body?.symbols)
      ? (req.body.symbols as string[]).map(s => String(s).trim()).filter(isValidStockSymbol)
      : [];
    if (rawSymbols.length === 0) {
      return res.json([]);
    }

    const includeCandles = req.query.includeCandles === 'true' || req.body?.includeCandles === true;
    const { results, sourceHeader } = await resolveBatchQuotes(rawSymbols, includeCandles);

    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('X-Data-Source', sourceHeader);
    res.json(results);
  });

  // 2. Specific Stock Details
  app.get('/api/stocks/:symbol', async (req, res) => {
    const symbol = req.params.symbol;
    if (!isValidStockSymbol(symbol)) {
      return res.status(400).json({ error: '올바르지 않은 종목 코드 형식입니다.' });
    }
    const source = getRequestedSource(req);

    // Cryptocurrency routing (Upbit & Binance)
    if (cryptoMasterService.isCryptoSymbol(symbol)) {
      if (source !== 'MOCK') {
        try {
          const cryptoQuote = await cryptoMasterService.getCryptoStockQuote(symbol);
          if (cryptoQuote) {
            res.setHeader('X-Data-Source', cryptoQuote.dataSource || 'upbit');
            return res.json(cryptoQuote);
          }
        } catch (err: any) {
          console.warn(`[Server] Error fetching crypto quote for ${symbol}:`, err.message);
        }
      }
      if (DEFAULT_SOURCE === 'REAL') {
        res.setHeader('X-Data-Source', 'unavailable');
        return res.json({
          symbol: symbol,
          name: symbol + ' (시세 연결 실패)',
          market: 'COIN',
          price: 0,
          change: 0,
          changePercent: 0,
          volume: 0,
          status: 'error',
          dataSource: 'mock',
          isStale: true
        });
      }
    }

    if (source !== 'MOCK') {
      try {
        const { stock, dataSource } = await fetchRealStockDataWithSource(symbol);
        if (stock) {
          res.setHeader('X-Data-Source', dataSource);
          return res.json(stock);
        }
      } catch (err: any) {
        console.log(`[Server] Error fetching real stock ${symbol}:`, err.message);
      }
    }

    // Fallback to mock stock if not in REAL source mode
    if (DEFAULT_SOURCE !== 'REAL') {
      res.setHeader('X-Data-Source', 'mock');
      const mockStock = mockServerStocks.find(s => s.symbol === symbol);
      if (mockStock) {
        return res.json(mockStock);
      }
    } else {
      res.setHeader('X-Data-Source', 'unavailable');
      return res.json({
          symbol: symbol,
          name: symbol + ' (시세 연결 실패)',
          price: 0,
          change: 0,
          changePercent: 0,
          volume: 0,
          status: 'error',
          dataSource: 'mock',
          isStale: true
        });
    }

    res.status(404).json({ error: `종목 코드 ${symbol}을(를) 찾을 수 없습니다.` });
  });

  // 3-0. Stock Real-Time OHLCV Chart (Kiwoom + Unified Multi-period & Historical Date Navigation)
  app.get('/api/stocks/:symbol/chart', async (req, res) => {
    const symbol = req.params.symbol;
    if (!isValidStockSymbol(symbol)) {
      return res.status(400).json({ error: '올바르지 않은 종목 코드 형식입니다.' });
    }

    const period = sanitizeInputText(req.query.period as string, 10) || '1d';
    const rawCandleType = sanitizeInputText(req.query.candleType as string, 10).toLowerCase();
    const candleType: ChartCandleType | undefined =
      rawCandleType === 'minute' || rawCandleType === 'day' || rawCandleType === 'week' || rawCandleType === 'month'
        ? (rawCandleType as ChartCandleType)
        : undefined;
    const date = sanitizeInputText(req.query.date as string, 20);
    const startDate = sanitizeInputText(req.query.startDate as string, 20);
    const endDate = sanitizeInputText(req.query.endDate as string, 20);
    const isHistorical = Boolean(date || startDate || endDate);

    // Cryptocurrency chart routing (Upbit & Binance)
    if (cryptoMasterService.isCryptoSymbol(symbol)) {
      try {
        const candles = await cryptoMasterService.getCryptoCandles(symbol, period, {
          candleType,
          date,
          startDate,
          endDate,
        });
        const coin = cryptoMasterService.getBySymbol(symbol);
        const inferredCurrency =
          coin?.currency ||
          (symbol.toUpperCase().startsWith('KRW-') ? 'KRW' : symbol.toUpperCase().startsWith('BTC-') ? 'BTC' : 'USDT');
        const resolvedType: ChartCandleType =
          candleType ||
          (['1d', '1w', '1m', '5m', '15m', '30m', '1h'].includes(period.toLowerCase())
            ? 'minute'
            : ['3y', '5y', 'week'].includes(period.toLowerCase())
            ? 'week'
            : ['all', 'month'].includes(period.toLowerCase())
            ? 'month'
            : 'day');

        if (candles && candles.length > 0) {
          const lastCandle = candles[candles.length - 1];
          const selectedDate = (endDate || date || '').trim() || undefined;
          let selectedDateClose: number | undefined;
          if (selectedDate) {
            const matched = candles.filter(c => c.time.startsWith(selectedDate));
            selectedDateClose = matched.length > 0 ? matched[matched.length - 1].close : lastCandle.close;
          }

          const chartResponse: KiwoomChartResponse = {
            symbol,
            period,
            periodLabel: period,
            candleType: resolvedType,
            trId: 'CRYPTO_PUBLIC_API',
            supported: true,
            candles,
            currentPrice: lastCandle.close,
            lastCandleClose: lastCandle.close,
            selectedDateClose,
            selectedDate,
            isHistoricalView: isHistorical,
            isStale: false,
            source: coin?.exchange === 'BINANCE' ? 'binance' : 'upbit',
            cached: false,
            timestamp: Date.now(),
            currency: inferredCurrency as any,
          };
          res.setHeader('X-Data-Source', chartResponse.source);
          res.setHeader('X-Cache', 'MISS');
          return res.json(chartResponse);
        }

        if (isHistorical) {
          return res.json({
            symbol,
            period,
            periodLabel: period,
            candleType: resolvedType,
            trId: 'CRYPTO_PUBLIC_API',
            supported: true,
            candles: [],
            selectedDate: date || undefined,
            isHistoricalView: true,
            source: coin?.exchange === 'BINANCE' ? 'binance' : 'upbit',
            cached: false,
            timestamp: Date.now(),
            currency: inferredCurrency as any,
            error: null,
          });
        }
      } catch (err: any) {
        console.warn(`[Server] Crypto chart inquiry error for ${symbol}:`, err.message);
      }
      return res.status(502).json({
        symbol,
        period,
        supported: false,
        candles: [],
        source: 'upbit',
        cached: false,
        timestamp: Date.now(),
        error: '가상자산 차트 데이터를 가져올 수 없습니다.',
      });
    }

    try {
      const pLower = period.toLowerCase();
      const isMultiPeriod = [
        '1d', '1w', '1m', '1mo', '3m', '3mo', '6m', '6mo', 'ytd', '1y', '3y', '5y', 'all', 'week', 'month'
      ].includes(pLower);
      const isUS = isUSStockSymbol(symbol);
      const isExplicitKiwoomMinute = ['1m', '5m', '15m', '30m', '1h'].includes(pLower) && (!candleType || candleType === 'minute');

      // Use unified multi-period chart fetcher for historical view, multi-periods, explicit non-minute candleType, or US stocks
      if (isHistorical || isUS || (candleType && candleType !== 'minute') || (isMultiPeriod && !isExplicitKiwoomMinute)) {
        const chartData = await fetchUnifiedStockChart(symbol, { period, candleType, date, startDate, endDate });
        res.setHeader('X-Data-Source', chartData.source);
        res.setHeader('X-Cache', chartData.cached ? 'HIT' : 'MISS');
        return res.json(chartData);
      }

      // Minute / daily period for Korean stocks with Kiwoom Open API
      let currentPrice: number | undefined;
      let liveStockObj: any = null;
      try {
        const { stock: liveStock } = await fetchRealStockDataWithSource(symbol);
        if (liveStock && liveStock.price > 0) {
          currentPrice = liveStock.price;
          liveStockObj = liveStock;
        }
      } catch {}

      let chartData = await kiwoomApiService.fetchStockChart(symbol, period as any, currentPrice);
      if (chartData.candles && chartData.candles.length > 0) {
        chartData.candles = sanitizeAndValidateCandles(chartData.candles);
      }

      // Fallback to unified chart if Kiwoom returned 0 candles
      if (!chartData.candles || chartData.candles.length === 0) {
        chartData = await fetchUnifiedStockChart(symbol, { period, candleType, date, startDate, endDate });
      }

      chartData.currency = chartData.currency || 'KRW';
      chartData.candleType = chartData.candleType || (pLower === 'day' ? 'day' : 'minute');
      chartData.currentPrice = chartData.currentPrice || currentPrice || liveStockObj?.price;
      if (chartData.candles && chartData.candles.length > 0 && !chartData.lastCandleClose) {
        chartData.lastCandleClose = chartData.candles[chartData.candles.length - 1].close;
      }

      res.setHeader('X-Data-Source', chartData.source);
      res.setHeader('X-Cache', chartData.cached ? 'HIT' : 'MISS');
      res.setHeader('X-Kiwoom-TR', chartData.trId);
      return res.json(chartData);
    } catch (err: any) {
      console.error(`[Server] Chart inquiry error for ${symbol}:`, err.message);
      return res.status(500).json({
        symbol,
        period,
        supported: false,
        candles: [],
        source: 'yahoo',
        cached: false,
        timestamp: Date.now(),
        error: err.message || '차트 조회 중 오류가 발생했습니다.',
        serverIp: kiwoomApiService.getPublicServerIp(),
      });
    }
  });

  // 3. Stock Candles
  app.get('/api/stocks/:symbol/candles', async (req, res) => {
    const symbol = req.params.symbol;
    if (!isValidStockSymbol(symbol)) {
      return res.status(400).json({ error: '올바르지 않은 종목 코드 형식입니다.' });
    }
    const period = sanitizeInputText(req.query.period as string, 10) || 'day';
    const rawCandleType = sanitizeInputText(req.query.candleType as string, 10).toLowerCase();
    const candleType: ChartCandleType | undefined =
      rawCandleType === 'minute' || rawCandleType === 'day' || rawCandleType === 'week' || rawCandleType === 'month'
        ? (rawCandleType as ChartCandleType)
        : undefined;
    const date = sanitizeInputText(req.query.date as string, 20);

    try {
      if (cryptoMasterService.isCryptoSymbol(symbol)) {
        const candles = await cryptoMasterService.getCryptoCandles(symbol, period, { candleType, date });
        return res.json(sanitizeAndValidateCandles(candles));
      }

      const pLower = period.toLowerCase();
      const useUnified = isUSStockSymbol(symbol) || Boolean(date) || Boolean(candleType && candleType !== 'minute') || ['1d', '1w', '1mo', '3mo', '6mo', '1y', '3y', '5y', 'all', 'week', 'month'].includes(pLower);
      if (useUnified) {
        const unified = await fetchUnifiedStockChart(symbol, { period, candleType, date });
        res.setHeader('X-Data-Source', unified.source);
        res.setHeader('X-Cache', unified.cached ? 'HIT' : 'MISS');
        return res.json(unified.candles || []);
      }

      let currentPrice: number | undefined;
      try {
        const { stock: liveStock } = await fetchRealStockDataWithSource(symbol);
        if (liveStock && liveStock.price > 0) {
          currentPrice = liveStock.price;
        }
      } catch {}
      const chartResult = await kiwoomApiService.fetchStockChart(symbol, period, currentPrice);
      const cleanCandles = sanitizeAndValidateCandles(chartResult.candles || []);
      if (cleanCandles.length > 0) {
        res.setHeader('X-Data-Source', chartResult.source);
        res.setHeader('X-Cache', chartResult.cached ? 'HIT' : 'MISS');
        res.setHeader('X-Kiwoom-TR', chartResult.trId);
        return res.json(cleanCandles);
      }

      const fallbackUnified = await fetchUnifiedStockChart(symbol, { period, candleType, date });
      return res.json(fallbackUnified.candles || []);
    } catch (err) {}

    // Return empty array if real data is unavailable (never fabricate candles)
    res.json([]);
  });

  // 3-1. Stock 10-Level Order Book (호가창)
  app.get('/api/stocks/:symbol/orderbook', async (req, res) => {
    const symbol = req.params.symbol;
    if (!isValidStockSymbol(symbol)) {
      return res.status(400).json({ error: '올바르지 않은 종목 코드 형식입니다.' });
    }

    res.setHeader('Cache-Control', 'no-cache');

    // 0. Crypto Real Order Book (Upbit & Binance)
    if (cryptoMasterService.isCryptoSymbol(symbol)) {
      try {
        const coinBook = await cryptoMasterService.getOrderBook(symbol);
        if (coinBook) {
          return res.json(coinBook);
        }
      } catch (err: any) {
        console.warn(`[Server] Crypto getOrderBook failed for ${symbol}:`, err.message);
      }
    }

    // 1. Try Kiwoom API if configured
    if (kiwoomApiService.isConfigured()) {
      try {
        const kiwoomOrderBook = await kiwoomApiService.fetchOrderBook(symbol);
        if (kiwoomOrderBook && kiwoomOrderBook.asks?.length > 0) {
          return res.json({ ...kiwoomOrderBook, dataSource: 'kiwoom_rest' });
        }
      } catch (err: any) {
        console.warn(`[Server] Kiwoom fetchOrderBook fallback for ${symbol}:`, err.message);
      }
    }

    // 2. US Stock Order Book Notice (Foreign exchanges do not provide free L2 10-level order books)
    if (isUSStockSymbol(symbol)) {
      const usQuote = await fetchRealStockDataWithSource(symbol).catch(() => ({ stock: null }));
      return res.json({
        symbol,
        currentPrice: usQuote?.stock?.price || 0,
        asks: [],
        bids: [],
        totalAskVolume: 0,
        totalBidVolume: 0,
        timestamp: new Date().toISOString(),
        status: 'unavailable',
        message: '미국 주식 및 해외 거래소는 Level 2 실시간 호가창을 제공하지 않으며 현재 체결가 기준으로 거래됩니다.',
      });
    }

    // Zero-mock guard in REAL mode (avoid 404 console error while never returning fake depth)
    if (DEFAULT_SOURCE === 'REAL') {
      const krQuote = await fetchRealStockDataWithSource(symbol).catch(() => ({ stock: null }));
      return res.json({
        symbol,
        currentPrice: krQuote?.stock?.price || 0,
        asks: [],
        bids: [],
        totalAskVolume: 0,
        totalBidVolume: 0,
        timestamp: new Date().toISOString(),
        status: 'unavailable',
        dataSource: 'kiwoom_disconnected',
        message: '키움 Open API 실시간 호가 미연결 상태입니다. (고정 IP 등록 후 제공)',
      });
    }
    
    // Fallback to generated Order Book in TEST mode
    const mockStock = mockServerStocks.find(s => s.symbol === symbol) || INITIAL_STOCKS.find(s => s.symbol === symbol);
    res.json(generateOrderBook(mockStock || { symbol, price: 10000, change: 0, changePercent: 0 } as any));
  });

  // 3-1-B. Stock Investor Trading Flow (투자자별 매매동향 - Kiwoom ka10059)
  app.get('/api/stocks/:symbol/investor-flow', async (req, res) => {
    const symbol = req.params.symbol;
    if (!isValidStockSymbol(symbol)) {
      return res.status(400).json({ error: '올바르지 않은 종목 코드 형식입니다.' });
    }

    const rawUnit = sanitizeInputText(req.query.unit as string, 15).toLowerCase();
    const unit: 'amount' | 'quantity' | 'both' =
      rawUnit === 'amount' || rawUnit === 'quantity' ? rawUnit : 'both';
    const rawTradeType = sanitizeInputText(req.query.tradeType as string, 5);
    const tradeType: '0' | '1' | '2' =
      rawTradeType === '1' || rawTradeType === '2' ? rawTradeType : '0';
    const date = sanitizeInputText((req.query.date || req.query.dt) as string, 12) || undefined;

    try {
      const flow = await fetchStockInvestorFlow(symbol, { unit, date, tradeType });
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('X-Data-Source', flow.available ? 'kiwoom_ka10059' : 'unavailable');
      res.setHeader('X-Kiwoom-TR', 'ka10059');
      return res.json(flow);
    } catch (err: any) {
      console.error(`[Server] Investor flow error for ${symbol}:`, err.message);
      return res.status(500).json({
        symbol,
        trId: 'ka10059',
        available: false,
        investorDataAvailable: false,
        investorDataSource: '수급 데이터 미수신',
        investorUnit: '억원',
        investorQtyUnit: '주',
        baseDate: null,
        updateTime: null,
        tradeType,
        foreignNetBuy: null,
        instNetBuy: null,
        individualNetBuy: null,
        foreignNetBuyAmountMillion: null,
        instNetBuyAmountMillion: null,
        individualNetBuyAmountMillion: null,
        foreignNetBuyQty: null,
        instNetBuyQty: null,
        individualNetBuyQty: null,
        isDirectInvestorIndividual: false,
        rows: [],
        reason: err.message || '수급 데이터 조회 오류',
      });
    }
  });

  // 3-2. Stock Disclosures Analysis
  app.get('/api/disclosures/:symbol', async (req, res) => {
    const symbol = req.params.symbol;
    if (!isValidStockSymbol(symbol)) {
      return res.status(400).json({ error: '올바르지 않은 종목 코드 형식입니다.' });
    }
    try {
      const disclosures = await disclosureApiService.getDisclosures(symbol);
      res.json(disclosures);
    } catch (err: any) {
      console.error(`[Server] Disclosure fetch error for ${symbol}:`, err.message);
      res.status(500).json({ error: '공시 데이터를 조회하는 중 오류가 발생했습니다.' });
    }
  });

  // 3-3. Summarize Disclosure
  app.post('/api/disclosures/summarize', async (req, res) => {
    const { title, link } = req.body;
    try {
      const summary = await disclosureApiService.summarizeDisclosure(title, link);
      res.json({ summary });
    } catch (err: any) {
      console.error('[Server] Summarize error:', err.message);
      res.status(500).json({ error: '요약 중 오류가 발생했습니다.' });
    }
  });


  // 3-2. Stock News & Market News Endpoints (Real News API & Server Caching)
  // A. All Market News by Category ('all' | 'breaking' | 'kospi' | 'kosdaq' | 'economy' | 'market')
  app.get('/api/news', async (req, res) => {
    try {
      const category = sanitizeInputText(req.query.category as string, 20) || 'all';
      const page = parseInt(req.query.page as string, 10) || 1;
      const limit = parseInt(req.query.limit as string, 10) || 20;

      const data = await newsApiService.getMarketNews(category, page, limit);

      res.setHeader('X-Data-Source', data.source);
      res.setHeader('X-Cache', data.cached ? 'HIT' : 'MISS');
      res.json(data);
    } catch (err: any) {
      console.error('[Server] Market news error:', err.message);
      res.status(500).json({
        query: '',
        category: 'all',
        total: 0,
        page: 1,
        limit: 20,
        hasMore: false,
        items: [],
        source: 'google_rss',
        cached: false,
        timestamp: Date.now(),
        error: err.message || '뉴스 데이터를 불러오지 못했습니다.',
      });
    }
  });

  // B. Stock-Specific News by Symbol
  app.get('/api/news/stock/:symbol', async (req, res) => {
    const symbol = req.params.symbol;
    if (!isValidStockSymbol(symbol)) {
      return res.status(400).json({ error: '올바르지 않은 종목 코드 형식입니다.' });
    }

    try {
      const page = parseInt(req.query.page as string, 10) || 1;
      const limit = parseInt(req.query.limit as string, 10) || 10;

      const data = await newsApiService.getStockNews(symbol, page, limit);

      res.setHeader('X-Data-Source', data.source);
      res.setHeader('X-Cache', data.cached ? 'HIT' : 'MISS');
      res.json(data);
    } catch (err: any) {
      console.error(`[Server] Stock news error for ${symbol}:`, err.message);
      res.status(500).json({
        query: symbol,
        category: 'stock',
        total: 0,
        page: 1,
        limit: 10,
        hasMore: false,
        items: [],
        source: 'google_rss',
        cached: false,
        timestamp: Date.now(),
        error: err.message || '종목 뉴스를 불러오지 못했습니다.',
      });
    }
  });

  // Legacy Stock News alias (returns items array directly)
  app.get('/api/stocks/:symbol/news', async (req, res) => {
    const symbol = req.params.symbol;
    if (!isValidStockSymbol(symbol)) {
      return res.status(400).json({ error: '올바르지 않은 종목 코드 형식입니다.' });
    }

    try {
      const data = await newsApiService.getStockNews(symbol, 1, 15);
      res.setHeader('X-Data-Source', data.source);
      res.setHeader('X-Cache', data.cached ? 'HIT' : 'MISS');
      res.json(data.items);
    } catch (err: any) {
      res.status(500).json([]);
    }
  });

  // C. Keyword Search News
  app.get('/api/news/search', async (req, res) => {
    try {
      const query = sanitizeInputText(req.query.q as string, 50) || '';
      const page = parseInt(req.query.page as string, 10) || 1;
      const limit = parseInt(req.query.limit as string, 10) || 20;

      const data = await newsApiService.searchNews(query, page, limit);

      res.setHeader('X-Data-Source', data.source);
      res.setHeader('X-Cache', data.cached ? 'HIT' : 'MISS');
      res.json(data);
    } catch (err: any) {
      console.error('[Server] Search news error:', err.message);
      res.status(500).json({
        query: req.query.q || '',
        category: 'search',
        total: 0,
        page: 1,
        limit: 20,
        hasMore: false,
        items: [],
        source: 'google_rss',
        cached: false,
        timestamp: Date.now(),
        error: err.message || '검색 뉴스 데이터를 불러오지 못했습니다.',
      });
    }
  });

  // D. News API Engine Status
  app.get('/api/news/status', (_req, res) => {
    res.json(newsApiService.getStatus());
  });

  // 4. Market Indices (KOSPI & KOSDAQ)
  app.get('/api/indices', async (req, res) => {
    const source = getRequestedSource(req);
    res.setHeader('Cache-Control', 'no-cache');

    if (source !== 'MOCK') {
      try {
        const { indices, dataSource } = await fetchRealIndicesWithSource();
        if (indices && indices.length > 0) {
          res.setHeader('X-Data-Source', dataSource);
          return res.json(indices);
        }
      } catch (err: any) {
        console.log('[Server] Error fetching real indices, falling back:', err.message);
      }
    }

    res.setHeader('X-Data-Source', 'mock');
    res.json(mockServerIndices);
  });

  // 4-1. Single Market Index Detail (KOSPI or KOSDAQ)
  app.get('/api/indices/:symbol', async (req, res) => {
    try {
      const rawSymbol = String(req.params.symbol || '').toUpperCase();
      if (rawSymbol !== 'KOSPI' && rawSymbol !== 'KOSDAQ') {
        return res.status(400).json({ error: '유효한 지수 기호가 아닙니다. (KOSPI 또는 KOSDAQ)' });
      }
      const indexDetail = await indexApiService.getIndexDetail(rawSymbol);
      res.setHeader('Cache-Control', 'public, max-age=5');
      res.setHeader('X-Data-Source', indexDetail.dataSource || 'real');
      res.json(indexDetail);
    } catch (err: any) {
      console.error('[Server] Index detail fetch error:', err.message);
      res.status(500).json({ error: '지수 정보를 불러오지 못했습니다.', details: err.message });
    }
  });

  // 4-2. Market Index Historical & Intraday Chart (KOSPI or KOSDAQ)
  app.get('/api/indices/:symbol/chart', async (req, res) => {
    try {
      const rawSymbol = String(req.params.symbol || '').toUpperCase();
      if (rawSymbol !== 'KOSPI' && rawSymbol !== 'KOSDAQ') {
        return res.status(400).json({ error: '유효한 지수 기호가 아닙니다. (KOSPI 또는 KOSDAQ)' });
      }
      const period = (req.query.period as any) || '3mo';
      const chartData = await indexApiService.getIndexChart(rawSymbol, period);
      res.setHeader('Cache-Control', 'public, max-age=10');
      res.setHeader('X-Data-Source', chartData.dataSource || 'real');
      res.json(chartData);
    } catch (err: any) {
      console.error('[Server] Index chart fetch error:', err.message);
      res.status(500).json({ error: '지수 차트 데이터를 불러오지 못했습니다.', details: err.message });
    }
  });

  // 5. USD/KRW Exchange Rate
  app.get('/api/exchange-rate', async (req, res) => {
    const source = getRequestedSource(req);
    res.setHeader('X-Data-Source', source);

    if (source.toUpperCase() !== 'MOCK') {
      try {
        const realExchange = await fetchRealExchangeRate();
        if (realExchange) {
          return res.json(realExchange);
        }
      } catch (err: any) {
        return res.json({
          currency: 'USD/KRW',
          baseCurrency: 'USD',
          quoteCurrency: 'KRW',
          pair: 'USD/KRW',
          name: '원/달러 환율',
          rate: 0,
          change: 0,
          changePercent: 0,
          high: 0,
          low: 0,
          sparkline: [],
          status: 'error',
          isStale: true,
          lastUpdated: new Date().toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' }),
          timestamp: Date.now(),
          errorMessage: err?.message || '실시간 환율 조회에 실패했습니다.',
        });
      }
    }

    res.json(mockServerExchangeRate);
  });

  // 6. Pipeline & Source Status
  app.get('/api/market/pipeline-status', (req, res) => {
    res.json({
      status: 'active',
      activeSource: DEFAULT_SOURCE,
      pipeline: 'Browser -> Backend API -> Real Stock API -> Backend -> Browser',
      isProduction,
      serverTime: new Date().toISOString(),
      trackedStocksCount: TRACKED_STOCKS.length,
    });
  });

  // 6-1. Global Market Summary (US, Asia, Europe, Forex, Rates)
  app.get('/api/market/global-summary', async (req, res) => {
    try {
      const summary = await getGlobalMarketSummary();
      const category = req.query.category as string;
      res.setHeader('Cache-Control', 'public, max-age=15');
      res.setHeader('X-Data-Source', 'yahoo_global_adapter');

      if (category && (category in summary.groups)) {
        return res.json({
          category,
          items: summary.groups[category as keyof typeof summary.groups],
          fetchedAt: summary.fetchedAt,
          cached: summary.cached,
          providerInfo: summary.providerInfo,
        });
      }

      res.json(summary);
    } catch (err: any) {
      console.error('[Server] Global market summary fetch error:', err.message);
      res.status(500).json({
        error: '글로벌 시장 요약 데이터를 불러오지 못했습니다.',
        details: err.message,
      });
    }
  });

  // 6-1-1. Free Global Unified Financial Hub Endpoints
  app.get('/api/financial/hub', async (req, res) => {
    try {
      const force = req.query.force === 'true';
      const category = req.query.category as string;
      res.setHeader('Cache-Control', 'public, max-age=15');
      res.setHeader('X-Data-Source', 'free_unified_financial_hub');

      if (category) {
        const items = await unifiedFinancialHubService.getCategoryItems(category as any, force);
        return res.json({
          category,
          items,
          fetchedAt: new Date().toISOString(),
        });
      }

      const summary = await unifiedFinancialHubService.getFullSummary(force);
      res.json(summary);
    } catch (err: any) {
      console.error('[Server] Financial Hub error:', err.message);
      res.status(500).json({ error: '글로벌 금융 통합 데이터 조회 실패', message: err.message });
    }
  });

  app.get('/api/financial/providers', (_req, res) => {
    res.json({
      providers: unifiedFinancialHubService.getProvidersInfo(),
      policy: '100% 무료 공식 데이터 API 및 공개 데이터 라이선스 준수 (비용 0원 원칙)',
    });
  });

  // -------------------------------------------------------------
  // 6-2. Market Calendar & Advance Alert System Endpoints
  // -------------------------------------------------------------
  // Get all calendar events with filters (year, month, market, type, symbol)
  app.get('/api/calendar/events', (req, res) => {
    try {
      const year = req.query.year ? parseInt(req.query.year as string, 10) : undefined;
      const month = req.query.month ? parseInt(req.query.month as string, 10) : undefined;
      const market = req.query.market as any;
      const type = req.query.type as any;
      const symbol = req.query.symbol as string;

      const result = marketCalendarService.getEvents({ year, month, market, type, symbol });
      res.setHeader('Cache-Control', 'public, max-age=60');
      res.json(result);
    } catch (err: any) {
      console.error('[Server] Calendar events fetch error:', err.message);
      res.status(500).json({ error: '증시 캘린더 일정을 불러오지 못했습니다.', details: err.message });
    }
  });

  // Get calendar summary (today & this week highlights)
  app.get('/api/calendar/summary', (req, res) => {
    try {
      const summary = marketCalendarService.getSummary();
      res.setHeader('Cache-Control', 'public, max-age=60');
      res.json(summary);
    } catch (err: any) {
      console.error('[Server] Calendar summary fetch error:', err.message);
      res.status(500).json({ error: '캘린더 요약 정보를 불러오지 못했습니다.', details: err.message });
    }
  });

  // Get single calendar event by ID
  app.get('/api/calendar/events/:id', (req, res) => {
    const event = marketCalendarService.getEventById(req.params.id);
    if (!event) {
      return res.status(404).json({ error: '해당 캘린더 일정을 찾을 수 없습니다.' });
    }
    res.json(event);
  });

  // Get calendar alert settings for user
  app.get('/api/calendar/alerts/settings', (req, res) => {
    const uid = (req.query.uid as string) || 'default-user';
    const settings = calendarAlertService.getSettings(uid);
    res.json(settings);
  });

  // Save calendar alert settings for user
  app.post('/api/calendar/alerts/settings', (req, res) => {
    const uid = (req.body.uid as string) || 'default-user';
    const settings = req.body.settings || req.body;
    const updated = calendarAlertService.saveSettings(uid, settings);
    res.json({ success: true, settings: updated });
  });

  // Evaluate and check upcoming advance alerts for user
  app.post('/api/calendar/alerts/check', (req, res) => {
    const uid = (req.body.uid as string) || 'default-user';
    const watchlist = Array.isArray(req.body.watchlist) ? req.body.watchlist : [];
    const notifications = calendarAlertService.checkAdvanceAlerts(uid, watchlist);
    res.json({ notifications, count: notifications.length });
  });

  // -------------------------------------------------------------
  // 6-3. Market Heatmap System Endpoints (KR/US, 1D/1M/1Y returns)
  // -------------------------------------------------------------
  app.get('/api/market/heatmap', async (req, res) => {
    try {
      const market = (req.query.market as any) || 'ALL';
      const period = (req.query.period as any) || '1D';
      const limit = req.query.limit ? parseInt(req.query.limit as string) : undefined;
      const includeEtf = req.query.includeEtf === 'true';
      const result = await marketHeatmapService.getHeatmap(market, period, limit, includeEtf);
      res.setHeader('Cache-Control', 'public, max-age=30');
      res.json(result);
    } catch (err: any) {
      console.error('[Server] Heatmap fetch error:', err.message);
      res.status(500).json({ error: '시장 히트맵 데이터를 불러오지 못했습니다.', details: err.message });
    }
  });

  // -------------------------------------------------------------
  // 6-4. Chat Image Upload & File Safety Endpoints (Magic bytes & 5MB limit)
  // -------------------------------------------------------------
  app.post('/api/chat/upload', upload.single('image'), async (req, res) => {
    try {
      if (!req.file) {
        return res.status(400).json({ error: '업로드할 이미지 파일이 누락되었습니다.' });
      }

      const uploaderUid = (req.body.uid as string) || (req.headers['x-user-uid'] as string) || '';
      if (!uploaderUid || uploaderUid === 'anonymous') {
        return res.status(401).json({ error: '인증된 사용자만 이미지를 업로드할 수 있습니다.' });
      }

      const originalName = req.file.originalname || 'chat_image.png';
      const meta = await chatImageUploadService.saveImage(req.file.buffer, originalName, uploaderUid);

      return res.status(201).json({
        success: true,
        meta,
        url: meta.url,
      });
    } catch (err: any) {
      console.warn('[Server] Chat image upload failed:', err.message);
      return res.status(400).json({ error: err.message || '이미지 업로드 처리 실패' });
    }
  });

  // Delete chat image (only uploader or admin)
  app.delete('/api/chat/upload/:fileId', async (req, res) => {
    try {
      const fileId = req.params.fileId;
      const requesterUid = (req.query.uid as string) || (req.headers['x-user-uid'] as string) || '';
      const isAdmin = req.headers['x-user-role'] === 'admin' || req.query.role === 'admin';

      if (!requesterUid) {
        return res.status(401).json({ error: '인증 정보가 필요합니다.' });
      }

      const deleted = await chatImageUploadService.deleteImage(fileId, requesterUid, Boolean(isAdmin));
      if (!deleted) {
        return res.status(404).json({ error: '해당 이미지를 찾을 수 없습니다.' });
      }
      return res.json({ success: true });
    } catch (err: any) {
      return res.status(403).json({ error: err.message || '이미지 삭제 권한이 없습니다.' });
    }
  });

  // -------------------------------------------------------------
  // 7. Market Monitoring System Endpoints
  // -------------------------------------------------------------

  // Get detected events (filter by scope: 'MARKET' | 'STOCK')
  app.get('/api/market/monitoring/events', (req, res) => {
    const scope = req.query.scope as any;
    const limit = Number(req.query.limit) || 40;
    const events = getRecentAlertEvents(scope, limit);
    res.json(events);
  });

  // Get current monitoring configuration thresholds
  app.get('/api/market/monitoring/config', (req, res) => {
    res.json(getMonitoringConfig());
  });

  // Update monitoring configuration thresholds dynamically
  app.post('/api/market/monitoring/config', (req, res) => {
    const adminRole = req.headers['x-admin-role'] as string;
    if (isProduction && adminRole !== 'admin') {
      return res.status(403).json({ error: '관리자 권한(role: admin)이 필요합니다.' });
    }
    const updated = updateMonitoringConfig(req.body);
    res.json(updated);
  });

  // Explain detected market event using Gemini (AI explanation & summarization)
  app.post('/api/market/monitoring/explain/:id', async (req, res) => {
    try {
      const eventId = sanitizeInputText(req.params.id, 64);
      const uid = (req.headers['x-user-uid'] as string) || (req.query.uid as string);
      const adminRole = req.headers['x-admin-role'] as string;
      const isAdmin = adminRole === 'admin' || adminRole === 'superadmin';

      let userGenAI = null;
      if (uid && await userAiVaultService.hasConnection(uid)) {
        userGenAI = await userAiVaultService.getUserGenAIClient(uid);
      } else if (!isAdmin) {
        return res.status(403).json({
          error: 'AI_NOT_CONNECTED',
          message: '시장 이벤트 AI 해설 기능을 이용하려면 개인 Gemini AI 계정 연결이 필요합니다. 프로필 설정에서 개인 API 키를 등록해주세요.',
        });
      }

      const explanation = await explainMarketEventWithGemini(eventId, userGenAI, isAdmin);
      res.json({ id: eventId, explanation });
    } catch (err: any) {
      const status = err.message?.includes('AI_NOT_CONNECTED') ? 403 : 500;
      res.status(status).json({ error: err.message || '설명 생성 중 오류가 발생했습니다.' });
    }
  });

  // Simulate/Test a custom alert event for verification
  app.post('/api/market/monitoring/trigger-test', (req, res) => {
    const { type, scope, title, description, symbol, symbolName, market, metrics } = req.body;
    const evt = pushAlertEvent({
      type: type || 'PRICE_SURGE',
      scope: scope || 'STOCK',
      title: title || '테스트 급등 감지 이벤트',
      description: description || '모니터링 시스템 수동 트리거 테스트입니다.',
      symbol: symbol || '005930',
      symbolName: symbolName || '삼성전자',
      market: market || 'KOSPI',
      severity: 'warning',
      metrics: metrics || {
        currentValue: 6.2,
        threshold: 5.0,
        unit: '%',
        changePercent: 6.2,
      },
    });
    res.json(evt || { message: 'Cooldown in effect, event suppressed' });
  });

  // -------------------------------------------------------------
  // 8. User Stock Alerts & Notifications Endpoints
  // -------------------------------------------------------------

  // Get user-configured alert rules
  app.get('/api/user-alerts', (req, res) => {
    const uid = req.query.uid as string;
    res.json(getUserAlertRules(uid));
  });

  // Create new user-configured alert rule
  app.post('/api/user-alerts', (req, res) => {
    const { uid, symbol, symbolName, type, value, condition } = req.body;
    if (!symbol || !type || value === undefined) {
      return res.status(400).json({ error: '필수 필드(symbol, type, value)가 누락되었습니다.' });
    }
    const newRule = addUserAlertRule({
      uid: uid || 'demo-user-1',
      symbol,
      symbolName: symbolName || symbol,
      type,
      value: Number(value),
      condition: condition || (type === 'price_fall' ? 'below' : 'above'),
      enabled: true,
    });
    res.json(newRule);
  });

  // Update existing user alert rule
  app.put('/api/user-alerts/:id', (req, res) => {
    const updated = updateUserAlertRule(req.params.id, req.body);
    if (!updated) {
      return res.status(404).json({ error: '알림 규칙을 찾을 수 없습니다.' });
    }
    res.json(updated);
  });

  // Delete user alert rule
  app.delete('/api/user-alerts/:id', (req, res) => {
    const success = deleteUserAlertRule(req.params.id);
    res.json({ success });
  });

  // Get user notifications (with read/unread state)
  app.get('/api/notifications', (req, res) => {
    const uid = req.query.uid as string;
    res.json(getNotifications(uid));
  });

  // Create/Save notification (e.g. from calendar alert or system)
  app.post('/api/notifications', (req, res) => {
    const notif = req.body;
    if (notif && notif.title && notif.message) {
      const saved = addServerNotification(notif);
      return res.json(saved);
    }
    res.status(400).json({ error: '유효하지 않은 알림 페이로드입니다.' });
  });

  // Mark notification as read
  app.post('/api/notifications/:id/read', (req, res) => {
    const updated = markNotificationAsRead(req.params.id);
    if (!updated) {
      return res.status(404).json({ error: '알림을 찾을 수 없습니다.' });
    }
    res.json(updated);
  });

  // Mark all notifications as read
  app.post('/api/notifications/read-all', (req, res) => {
    const uid = req.body?.uid || (req.query.uid as string);
    const count = markAllNotificationsAsRead(uid);
    res.json({ success: true, count });
  });

  // Delete notification
  app.delete('/api/notifications/:id', (req, res) => {
    const success = deleteNotification(req.params.id);
    res.json({ success });
  });

  // Register active user watchlist for anomaly monitoring
  app.post('/api/user-alerts/watchlist', (req, res) => {
    const { uid, watchlist } = req.body;
    if (uid && Array.isArray(watchlist)) {
      setActiveUserWatchlist(uid, watchlist);
    }
    res.setHeader('X-Data-Source', 'kiwoom');
    res.json({ success: true, count: getActiveUserWatchlists().length });
  });

  // Clear cooldowns for testing
  app.post('/api/user-alerts/clear-cooldown', (_req, res) => {
    clearUserAlertCooldowns();
    res.json({ success: true, message: 'Cooldowns cleared' });
  });

  // Clear temporary test notifications feed
  app.post('/api/user-alerts/clear-notifications', (_req, res) => {
    clearServerNotifications();
    res.json({ success: true, message: 'Server notifications cleared' });
  });

  // Force trigger evaluation loop on demand using 100% REAL Kiwoom Data
  app.post('/api/user-alerts/check-now', async (req, res) => {
    const uid = req.body?.uid || (req.query.uid as string);
    const watchlist = req.body?.watchlist;
    const generated = await runRealKiwoomMarketEvaluation(uid, watchlist);
    res.setHeader('X-Data-Source', 'kiwoom');
    res.json({ checked: true, generatedCount: generated.length, generated, dataSource: 'kiwoom' });
  });

  // -------------------------------------------------------------
  // FCM Push & User Alert Preference Endpoints (Per-UID Isolated)
  // -------------------------------------------------------------
  const verifyOptionalUidOwnership = async (req: express.Request, targetUid: string): Promise<boolean> => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) return true;
    const token = authHeader.slice(7).trim();
    if (!token) return true;
    const decoded = await verifyFirebaseIdToken(token);
    if (!decoded) return false;
    return decoded.uid === targetUid;
  };

  // Register or refresh client FCM token for specific UID (Android Native & Web Push)
  app.post('/api/fcm/token', async (req, res) => {
    try {
      const { uid, token, device, platform, userAgent } = req.body;
      if (!uid || !token) {
        return res.status(400).json({ error: 'uid와 token이 필요합니다.' });
      }
      if (!(await verifyOptionalUidOwnership(req, uid))) {
        return res.status(403).json({ error: '본인 계정의 푸시 토큰만 등록할 수 있습니다.' });
      }
      const result = fcmServerService.registerToken({ uid, token, device, platform, userAgent });
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Invalidate tokens upon logout (prevents previous account push receipt)
  app.post('/api/fcm/token/invalidate', async (req, res) => {
    try {
      const { uid, token } = req.body;
      if (!uid) {
        return res.status(400).json({ error: 'uid가 필요합니다.' });
      }
      if (!(await verifyOptionalUidOwnership(req, uid))) {
        return res.status(403).json({ error: '본인 계정의 푸시 토큰만 해제할 수 있습니다.' });
      }
      const result = fcmServerService.invalidateToken(uid, token);
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Get user push settings (legacy toggle)
  app.get('/api/fcm/settings', (req, res) => {
    const uid = (req.query.uid as string) || 'default';
    res.json(fcmServerService.getUserSettings(uid));
  });

  // Update user push settings (Master toggle ON / OFF)
  app.post('/api/fcm/settings', async (req, res) => {
    const { uid, pushEnabled } = req.body;
    if (!uid || typeof pushEnabled !== 'boolean') {
      return res.status(400).json({ error: 'uid와 pushEnabled(boolean)이 필요합니다.' });
    }
    if (!(await verifyOptionalUidOwnership(req, uid))) {
      return res.status(403).json({ error: '본인 계정의 알림 설정만 변경할 수 있습니다.' });
    }
    const updated = fcmServerService.updateUserSettings(uid, pushEnabled);
    saveUserNotificationPreferences(uid, { masterEnabled: pushEnabled, browserPushEnabled: pushEnabled });
    res.json(updated);
  });

  // Get full per-user notification preferences (8 alert types, markets, custom %, DND)
  app.get('/api/fcm/preferences', (req, res) => {
    const uid = (req.query.uid as string) || 'default';
    res.json(getUserNotificationPreferences(uid));
  });

  // Save full per-user notification preferences (persisted across PM2 restarts)
  app.post('/api/fcm/preferences', async (req, res) => {
    try {
      const { uid, ...prefs } = req.body || {};
      if (!uid || typeof uid !== 'string') {
        return res.status(400).json({ error: 'uid가 필요합니다.' });
      }
      if (!(await verifyOptionalUidOwnership(req, uid))) {
        return res.status(403).json({ error: '본인 계정의 알림 설정만 저장할 수 있습니다.' });
      }
      const updated = saveUserNotificationPreferences(uid, prefs);
      res.json(updated);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Dispatch immediate test push to registered user devices
  app.post('/api/fcm/test-push', async (req, res) => {
    try {
      const { uid } = req.body;
      if (!uid) {
        return res.status(400).json({ error: 'uid가 필요합니다.' });
      }
      if (!(await verifyOptionalUidOwnership(req, uid))) {
        return res.status(403).json({ error: '본인 계정의 기기로만 테스트 푸시를 보낼 수 있습니다.' });
      }
      const result = await fcmServerService.sendTestPush(uid);
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // FCM & Alert Engine Diagnostics
  app.get('/api/fcm/stats', (_req, res) => {
    res.json({
      ...fcmServerService.getStats(),
      alertEngine: getAlertEngineDiagnostics(),
    });
  });

  // -------------------------------------------------------------
  // 8.5 User Personal AI Connection Vault Endpoints
  // -------------------------------------------------------------
  // Get connection status (masked, safe)
  app.get('/api/ai/connection/status', async (req, res) => {
    try {
      const uid = (req.headers['x-user-uid'] as string) || (req.query.uid as string);
      if (!uid) {
        return res.status(401).json({ error: '인증이 필요합니다 (UID 누락).' });
      }
      const status = await userAiVaultService.getConnectionStatus(uid);
      res.json(status);
    } catch (err: any) {
      console.warn('[UserAiVault] status error:', err?.message);
      res.json({
        connected: false,
        provider: 'gemini',
        model: 'gemini-3.8-flash',
        verified: false,
        officialBillingNotice: '개인 계정 기반 과금 체계가 적용됩니다.',
      });
    }
  });

  // Connect personal Gemini API key
  app.post('/api/ai/connection/connect', async (req, res) => {
    try {
      const uid = (req.headers['x-user-uid'] as string) || req.body?.uid;
      const { apiKey, model } = req.body;
      if (!uid) {
        return res.status(401).json({ error: '인증이 필요합니다 (UID 누락).' });
      }
      if (!apiKey || typeof apiKey !== 'string') {
        return res.status(400).json({ error: 'Gemini API 키를 입력해주세요.' });
      }

      const status = await userAiVaultService.connectUserGeminiKey(
        uid,
        apiKey,
        model || 'gemini-3.8-flash'
      );
      res.json({ success: true, status });
    } catch (err: any) {
      console.warn('[UserAiVault] Connection failed:', err.message);
      res.status(400).json({ error: err.message || 'API 키 검증 및 연결에 실패했습니다.' });
    }
  });

  // Disconnect personal Gemini API key
  app.post('/api/ai/connection/disconnect', async (req, res) => {
    const uid = (req.headers['x-user-uid'] as string) || req.body?.uid;
    if (!uid) {
      return res.status(401).json({ error: '인증이 필요합니다 (UID 누락).' });
    }
    const removed = await userAiVaultService.disconnectUser(uid);
    res.json({
      success: true,
      removed,
      status: await userAiVaultService.getConnectionStatus(uid),
    });
  });

  // -------------------------------------------------------------
  // 9. Gemini AI Stock Briefing & Dedicated Server Functions
  // -------------------------------------------------------------

  // Core AI Briefing Endpoint: Accepts user question and returns structured analysis
  app.post('/api/ai/stock-briefing', async (req, res) => {
    try {
      const { query, symbol } = req.body;
      const uid = (req.headers['x-user-uid'] as string) || req.body?.uid;

      if (!query || typeof query !== 'string') {
        return res.status(400).json({ error: '질문(query)을 입력해주세요.' });
      }

      if (!uid || !(await userAiVaultService.hasConnection(uid))) {
        return res.status(403).json({
          error: 'AI_NOT_CONNECTED',
          message: '개인 Gemini AI 계정이 연결되지 않았습니다. 운영자 공용 API는 비용 보호 정책에 따라 차단되며, 프로필 설정에서 본인의 Google AI Studio 키를 연결한 후 이용할 수 있습니다.',
        });
      }

      const userGenAI = await userAiVaultService.getUserGenAIClient(uid);
      const briefing = await generateAiStockBriefing(query, symbol, userGenAI);
      res.json(briefing);
    } catch (err: any) {
      console.error('[AiBriefing] Error generating briefing:', err);
      const status = err.message?.includes('AI_NOT_CONNECTED') ? 403 : 500;
      res.status(status).json({ 
        error: err?.message || 'AI 종목 브리핑 생성 중 오류가 발생했습니다.', 
        details: err?.message 
      });
    }
  });

  // Server Function 1: get_stock_quote
  app.get('/api/ai/stock-data/quote', (req, res) => {
    const symbol = (req.query.symbol as string) || '005930';
    const quote = get_stock_quote(symbol);
    if (!quote) return res.status(404).json({ error: '종목을 찾을 수 없습니다.' });
    res.json(quote);
  });

  // Server Function 2: get_stock_chart
  app.get('/api/ai/stock-data/chart', (req, res) => {
    const symbol = (req.query.symbol as string) || '005930';
    const period = (req.query.period as string) || '1M';
    res.json(get_stock_chart(symbol, period));
  });

  // Server Function 3: get_stock_news
  app.get('/api/ai/stock-data/news', (req, res) => {
    const symbol = (req.query.symbol as string) || '005930';
    res.json(get_stock_news(symbol));
  });

  // Server Function 4: get_market_status
  app.get('/api/ai/stock-data/market', (req, res) => {
    res.json(get_market_status());
  });

  // Server Function 5: get_related_posts
  app.get('/api/ai/stock-data/posts', (req, res) => {
    const symbol = (req.query.symbol as string) || '005930';
    res.json(get_related_posts(symbol));
  });

  // -------------------------------------------------------------
  // 10. AI Stock Data Natural Language Query & Server Functions
  // -------------------------------------------------------------

  // Core natural language query endpoint: calls server functions then generates factual AI response
  app.post('/api/ai/stock-query', async (req, res) => {
    try {
      const { query, watchlist } = req.body;
      const uid = (req.headers['x-user-uid'] as string) || req.body?.uid;

      if (!query || typeof query !== 'string') {
        return res.status(400).json({ error: '질문(query)을 입력해주세요.' });
      }

      if (!uid || !(await userAiVaultService.hasConnection(uid))) {
        return res.status(403).json({
          error: 'AI_NOT_CONNECTED',
          message: '개인 Gemini AI 계정이 연결되지 않았습니다. 운영자 공용 API는 비용 보호 정책에 따라 차단되며, 프로필 설정에서 본인의 Google AI Studio 키를 연결한 후 이용할 수 있습니다.',
        });
      }

      const userGenAI = await userAiVaultService.getUserGenAIClient(uid);
      const result = await processStockDataQuery(query, watchlist, userGenAI);
      res.json(result);
    } catch (err: any) {
      console.error('[AiStockQuery] Error executing query:', err);
      const status = err.message?.includes('AI_NOT_CONNECTED') ? 403 : 500;
      res.status(status).json({ 
        error: err?.message || '질의 처리 중 오류가 발생했습니다.', 
        details: err?.message 
      });
    }
  });

  // Query Server Function: get_stock_volume
  app.get('/api/ai/functions/stock-volume', (req, res) => {
    const symbol = (req.query.symbol as string) || '005930';
    res.json(get_stock_volume(symbol));
  });

  // Query Server Function: get_watchlist
  app.get('/api/ai/functions/watchlist', (req, res) => {
    const symbols = req.query.symbols ? (req.query.symbols as string).split(',') : undefined;
    res.json(get_watchlist(symbols));
  });

  // Query Server Function: get_market_summary
  app.get('/api/ai/functions/market-summary', (req, res) => {
    const market = req.query.market as string;
    res.json(get_market_summary(market));
  });

  // Query Server Function: get_top_gainers
  app.get('/api/ai/functions/top-gainers', (req, res) => {
    const limit = Number(req.query.limit) || 5;
    res.json(get_top_gainers(limit));
  });

  // Query Server Function: get_top_losers
  app.get('/api/ai/functions/top-losers', (req, res) => {
    const limit = Number(req.query.limit) || 5;
    res.json(get_top_losers(limit));
  });

  // Query Server Function: get_volume_spikes
  app.get('/api/ai/functions/volume-spikes', (req, res) => {
    const threshold = Number(req.query.threshold) || 140;
    res.json(get_volume_spikes(threshold));
  });

  // -------------------------------------------------------------
  // Real-time Chat & User Presence Engine (Authoritative Server State)
  // -------------------------------------------------------------
  interface ClientPresence {
    clientId: string;
    uid?: string;
    roomId: string;
    lastSeen: number;
  }
  const presenceClients = new Map<string, ClientPresence>();

  function pruneAndCalculatePresence() {
    const now = Date.now();
    for (const [id, c] of presenceClients.entries()) {
      if (now - c.lastSeen > 30000) {
        presenceClients.delete(id);
      }
    }
    const roomCounts: Record<string, number> = {
      all: 0,
      domestic: 0,
      kospi: 0,
      kosdaq: 0,
      surge: 0,
      watchlist: 0,
    };

    for (const c of presenceClients.values()) {
      const rid = c.roomId || 'all';
      roomCounts[rid] = (roomCounts[rid] || 0) + 1;
    }

    const authenticatedCount = Array.from(presenceClients.values()).filter(c => Boolean(c.uid)).length;
    const anonymousCount = Array.from(presenceClients.values()).filter(c => !c.uid).length;

    return {
      totalOnline: presenceClients.size,
      activeClientsCount: presenceClients.size,
      authenticatedOnline: authenticatedCount,
      anonymousOnline: anonymousCount,
      roomCounts,
    };
  }

  // Heartbeat endpoint for active presence
  app.post('/api/presence/heartbeat', (req, res) => {
    try {
      const { clientId, uid, roomId } = req.body;
      const cid = clientId || `guest-${req.ip}-${req.headers['user-agent']?.slice(0, 20)}`;
      presenceClients.set(cid, {
        clientId: cid,
        uid,
        roomId: roomId || 'all',
        lastSeen: Date.now(),
      });
      const data = pruneAndCalculatePresence();
      res.json(data);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Status endpoint for current presence
  // Status endpoint for current presence
  app.get('/api/presence/status', (_req, res) => {
    const data = pruneAndCalculatePresence();
    res.json(data);
  });

  // User Activity Verification
  app.post('/api/user/verify-activity', async (req, res) => {
    const { uid, activityType } = req.body || {};
    if (!uid || typeof uid !== 'string' || !activityType) {
      return res.status(400).json({ error: 'Missing parameters' });
    }
    if (activityType !== 'post' && activityType !== 'comment') {
      return res.status(400).json({ error: 'Invalid activityType' });
    }

    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.slice(7).trim();
      if (token) {
        const decoded = await verifyFirebaseIdToken(token);
        if (!decoded || decoded.uid !== uid) {
          return res.status(403).json({ error: 'Unauthorized activity verification' });
        }
      }
    }

    const result = await verifyAndAward(uid, activityType);
    res.json({ success: true, ...result });
  });

  // 10-B. Public Editorial Insights API (AdSense Content - Published Only)
  app.get('/api/insights/public', async (req, res) => {
    try {
      const category = req.query.category as any;
      const limit = parseInt(req.query.limit as string) || 30;
      const insights = await editorialContentService.getPublicPublishedInsights(category, limit);
      res.json(insights);
    } catch (err: any) {
      res.status(500).json({ error: '인사이트 조회 실패', details: err.message });
    }
  });

  app.get('/api/insights/public/:id', async (req, res) => {
    try {
      const insight = await editorialContentService.getPublicInsightById(req.params.id);
      if (!insight) {
        return res.status(404).json({ error: '게시된 인사이트를 찾을 수 없습니다.' });
      }
      res.json(insight);
    } catch (err: any) {
      res.status(500).json({ error: '인사이트 상세 조회 실패', details: err.message });
    }
  });

  // -------------------------------------------------------------
  // 11. Admin Dedicated API Router (Secured by Admin RBAC)
  // -------------------------------------------------------------
  app.use('/api/admin', createAdminRouter({ getPresence: pruneAndCalculatePresence }));

  // 12. Catch-all 404 for unmatched API routes
  app.all('/api/*', (req, res) => {
    res.status(404).json({
      error: '존재하지 않는 API 엔드포인트입니다.',
      path: req.path,
    });
  });

  // 13. Public SEO Prerendering Middleware for AdSense & Crawlers
  app.use(async (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return next();
    }
    if (
      req.path.startsWith('/api') ||
      req.path.startsWith('/assets') ||
      req.path.startsWith('/icons') ||
      req.path.startsWith('/@') ||
      req.path.startsWith('/src') ||
      req.path.startsWith('/node_modules') ||
      req.path.includes('.')
    ) {
      return next();
    }

    try {
      const handled = await seoPrerenderService.handlePrerender(req, res, isProduction);
      if (handled) return;
    } catch (err: any) {
      console.warn('[SEO] Prerender error:', err?.message || err);
    }
    next();
  });

  // -------------------------------------------------------------
  // Vite Frontend Middleware
  // -------------------------------------------------------------
  if (!isProduction) {
    const vite = await createViteServer({
      server: { 
        middlewareMode: true,
        hmr: false,
        ws: false,
        watch: null,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.join(__dirname, 'dist')));

    // Guard against static asset 404s returning index.html
    app.use(['/assets', '/icons'], (req, res) => {
      res.status(404).setHeader('Content-Type', 'text/plain; charset=utf-8').send(`Static asset not found: ${req.path}`);
    });

    // Guard missing files by extension
    app.use((req, res, next) => {
      const ext = path.extname(req.path).toLowerCase();
      if (['.js', '.css', '.map', '.woff', '.woff2', '.ttf', '.json'].includes(ext)) {
        return res.status(404).setHeader('Content-Type', 'text/plain; charset=utf-8').send(`Resource not found: ${req.path}`);
      }
      if (['.png', '.jpg', '.jpeg', '.gif', '.ico', '.svg'].includes(ext)) {
        return res.status(404).setHeader('Content-Type', 'image/svg+xml; charset=utf-8').send(FALLBACK_IMAGE_SVG);
      }
      next();
    });

    app.get('*', (req, res) => {
      res.sendFile(path.join(__dirname, 'dist', 'index.html'));
    });
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`[Byeongdol Investment] Full-stack Server listening on port ${PORT}`);
    console.log(`[Data Pipeline] Browser -> Backend API -> Stock API -> Backend -> Browser`);
    console.log(`[Source Mode] ${DEFAULT_SOURCE}`);

    // Preload & refresh Kiwoom stock master list from live API in background (Only on GCP Fixed IP server)
    if (kiwoomApiService.isFixedIpServer() && kiwoomApiService.isConfigured()) {
      kiwoomApiService.fetchStockMasterList(true).then(list => {
        console.log(`[Server] Live updated ${list.length} Kiwoom master stocks.`);
      }).catch(err => {
        console.warn('[Server] Master stocks preloading deferred:', err.message);
      });
    }
  });

  server.on('error', (err: any) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`[Server] Port ${PORT} already in use. Terminating stale process cleanly...`);
      process.exit(1);
    } else {
      console.error('[Server] Fatal HTTP server error:', err);
      process.exit(1);
    }
  });

  const handleTermination = async () => {
    console.log('[Server] Gracefully closing HTTP server and cleaning resources...');
    clearInterval(bgEvalInterval);
    clearInterval(sseBroadcastInterval);
    clearInterval(rateLimitPruneInterval);
    eventLoopMonitor.disable();

    for (const client of clientTickStreams) {
      try { client.end(); } catch {}
    }
    clientTickStreams.clear();

    for (const client of clientOrderBookStreams) {
      try { client.end(); } catch {}
    }
    clientOrderBookStreams.clear();

    kiwoomApiService.cleanup();
    flushAlertEngineStateSync();
    fcmServerService.flushToDiskSync();
    await flushLastValidStockCache();

    server.close(() => {
      console.log('[Server] Port 3000 released cleanly.');
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 1500).unref();
  };

  process.on('SIGTERM', handleTermination);
  process.on('SIGINT', handleTermination);
}


startServer();
