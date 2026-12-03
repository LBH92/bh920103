/**
 * Global 20-Indicator Rolling Market Ticker (Responsive: Mobile 26px + Desktop 28px)
 *
 * Exact 20-Indicator Sequence:
 * 1. 코스피  2. 코스닥  3. 원/달러  4. 나스닥  5. 다우존스  6. S&P 500
 * 7. 니케이225  8. 항셍  9. 상해종합  10. DAX  11. FTSE 100
 * 12. 엔화  13. 유로  14. 위안화  15. 미국 10년물  16. 한국 10년물
 * 17. 금  18. WTI  19. BTC  20. ETH
 *
 * Features:
 * - Left: Fixed current date/time (YYYY.MM.DD HH:mm KST) + desktop market status badge.
 * - Right: Seamless infinite right-to-left loop via requestAnimationFrame (zero loop jump/cut,
 *   never resets scroll offset on real-time quote refreshes).
 * - Interactive: Hover/touch pause, horizontal drag/swipe scrubbing, click/tap detail navigation.
 * - Accessibility: Respects prefers-reduced-motion (disables auto-scroll, keeps manual drag/scroll).
 * - Data Integrity: Never fabricates mock numbers; shows explicit '미수신' if feed unavailable.
 */

import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { useApp } from '../../context/AppContext';
import { validateExchangeRate } from '../../utils/currency';
import { globalMarketClient } from '../../services/globalMarketClient';
import { GlobalMarketItem, GlobalMarketSummaryResponse } from '../../types';
import { getKRXMarketStatus } from '../../utils/marketHours';

export interface RollingTickerEntry {
  id: string;
  label: string;
  valueText: string;
  changePercent: number | null;
  isRealtime: boolean;
  delayLabel: string;
  unavailable: boolean;
  target:
    | { kind: 'index'; symbol: 'KOSPI' | 'KOSDAQ' }
    | { kind: 'stock'; symbol: string }
    | { kind: 'tab'; tab: 'insight' };
}

function formatKstDateTime(date: Date = new Date()): string {
  const kst = new Date(date.getTime() + 9 * 60 * 60 * 1000);
  const yyyy = kst.getUTCFullYear();
  const mm = String(kst.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(kst.getUTCDate()).padStart(2, '0');
  const hh = String(kst.getUTCHours()).padStart(2, '0');
  const min = String(kst.getUTCMinutes()).padStart(2, '0');
  return `${yyyy}.${mm}.${dd} ${hh}:${min}`;
}

function formatNumericValue(value: number, decimals = 2, prefix = '', suffix = ''): string {
  const formatted = value.toLocaleString(undefined, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return `${prefix}${formatted}${suffix}`;
}

function findGlobalItem(
  list: GlobalMarketItem[] | undefined,
  matcher: (item: GlobalMarketItem) => boolean
): GlobalMarketItem | undefined {
  if (!Array.isArray(list)) return undefined;
  return list.find(matcher);
}

export const MobileRollingTicker: React.FC = () => {
  const { indices, exchangeRate, stocks, navigateToIndex, navigateToStock, setActiveTab } = useApp();
  const [globalSummary, setGlobalSummary] = useState<GlobalMarketSummaryResponse | null>(null);
  const [currentDateTime, setCurrentDateTime] = useState<string>(() => formatKstDateTime());
  const [marketStatusLabel, setMarketStatusLabel] = useState<string>(() => getKRXMarketStatus().statusLabel);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState<boolean>(false);

  // Refs for zero-re-render seamless rAF marquee + drag/swipe scrubbing
  const trackRef = useRef<HTMLDivElement>(null);
  const firstHalfRef = useRef<HTMLDivElement>(null);
  const offsetRef = useRef<number>(0);
  const halfWidthRef = useRef<number>(0);
  const isPausedRef = useRef<boolean>(false);
  const isDraggingRef = useRef<boolean>(false);
  const dragStartXRef = useRef<number>(0);
  const dragStartOffsetRef = useRef<number>(0);
  const didDragMoveRef = useRef<boolean>(false);
  const [isUserInteracting, setIsUserInteracting] = useState<boolean>(false);

  // Fetch global summary periodically (shared server-cached endpoint)
  useEffect(() => {
    let mounted = true;
    const loadSummary = () => {
      globalMarketClient
        .getSummary()
        .then(res => {
          if (mounted) setGlobalSummary(res);
        })
        .catch(() => {});
    };
    loadSummary();
    const summaryTimer = setInterval(loadSummary, 30000);

    const clockTimer = setInterval(() => {
      setCurrentDateTime(formatKstDateTime());
      setMarketStatusLabel(getKRXMarketStatus().statusLabel);
    }, 10000);

    return () => {
      mounted = false;
      clearInterval(summaryTimer);
      clearInterval(clockTimer);
    };
  }, []);

  // Respect prefers-reduced-motion
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setPrefersReducedMotion(mq.matches);
    const handler = (e: MediaQueryListEvent) => setPrefersReducedMotion(e.matches);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);

  // Build exact 20-indicator array in required order (never fabricate mock values)
  const tickerItems: RollingTickerEntry[] = useMemo(() => {
    const groups = globalSummary?.groups;
    const usGroup = groups?.us;
    const asiaGroup = groups?.asia;
    const europeGroup = groups?.europe;
    const forexGroup = groups?.forex;
    const ratesGroup = groups?.rates;
    const commodityGroup = groups?.commodity;
    const cryptoGroup = groups?.crypto;

    const kospi = indices.find(i => i.symbol === 'KOSPI');
    const kosdaq = indices.find(i => i.symbol === 'KOSDAQ');
    const fxCheck = validateExchangeRate(exchangeRate);

    const mapGlobal = (
      id: string,
      label: string,
      item: GlobalMarketItem | undefined,
      opts: { decimals?: number; prefix?: string; suffix?: string } = {},
      target: RollingTickerEntry['target'] = { kind: 'tab', tab: 'insight' }
    ): RollingTickerEntry => {
      const valid = item && item.status === 'ok' && typeof item.value === 'number' && isFinite(item.value) && item.value > 0;
      if (!valid) {
        return {
          id,
          label,
          valueText: '미수신',
          changePercent: null,
          isRealtime: false,
          delayLabel: '미수신',
          unavailable: true,
          target,
        };
      }
      return {
        id,
        label,
        valueText: formatNumericValue(item.value, opts.decimals ?? 2, opts.prefix || '', opts.suffix || ''),
        changePercent: typeof item.changePercent === 'number' && isFinite(item.changePercent) ? item.changePercent : 0,
        isRealtime: Boolean(item.isRealtime),
        delayLabel: item.delayLabel || (item.isRealtime ? '실시간' : '지연'),
        unavailable: false,
        target,
      };
    };

    const usdkrwGlobal = findGlobalItem(forexGroup, i => i.id === 'usdkrw' || i.symbol === 'USD/KRW');
    const usdkrwEntry: RollingTickerEntry =
      fxCheck.valid && fxCheck.rate
        ? {
            id: 'usdkrw',
            label: '원/달러',
            valueText: formatNumericValue(fxCheck.rate, 2, '', '원'),
            changePercent: typeof exchangeRate?.changePercent === 'number' ? exchangeRate.changePercent : (usdkrwGlobal?.changePercent ?? 0),
            isRealtime: !exchangeRate?.isStale,
            delayLabel: exchangeRate?.isStale ? '지연' : '실시간',
            unavailable: false,
            target: { kind: 'tab', tab: 'insight' },
          }
        : mapGlobal('usdkrw', '원/달러', usdkrwGlobal, { decimals: 2, suffix: '원' });

    const btcStock = stocks.find(s => s.symbol === 'KRW-BTC' || s.symbol === 'BTC');
    const ethStock = stocks.find(s => s.symbol === 'KRW-ETH' || s.symbol === 'ETH');
    const btcGlobal = findGlobalItem(cryptoGroup, i => i.id === 'crypto_btc' || i.symbol === 'BTC');
    const ethGlobal = findGlobalItem(cryptoGroup, i => i.id === 'crypto_eth' || i.symbol === 'ETH');

    const mapCrypto = (
      id: string,
      label: string,
      symbol: string,
      globalItem: GlobalMarketItem | undefined,
      stockItem: typeof btcStock
    ): RollingTickerEntry => {
      if (globalItem && globalItem.status === 'ok' && globalItem.value > 0) {
        return {
          id,
          label,
          valueText: formatNumericValue(globalItem.value, 0, '₩'),
          changePercent: globalItem.changePercent,
          isRealtime: true,
          delayLabel: '실시간',
          unavailable: false,
          target: { kind: 'stock', symbol },
        };
      }
      if (stockItem && stockItem.price > 0) {
        return {
          id,
          label,
          valueText: formatNumericValue(stockItem.price, 0, '₩'),
          changePercent: stockItem.changePercent,
          isRealtime: true,
          delayLabel: '실시간',
          unavailable: false,
          target: { kind: 'stock', symbol: stockItem.symbol },
        };
      }
      return {
        id,
        label,
        valueText: '미수신',
        changePercent: null,
        isRealtime: false,
        delayLabel: '미수신',
        unavailable: true,
        target: { kind: 'stock', symbol },
      };
    };

    const items: RollingTickerEntry[] = [
      // 1. 코스피
      kospi && kospi.value > 0
        ? {
            id: 'kospi',
            label: '코스피',
            valueText: formatNumericValue(kospi.value, 2),
            changePercent: kospi.changePercent,
            isRealtime: true,
            delayLabel: '실시간',
            unavailable: false,
            target: { kind: 'index', symbol: 'KOSPI' },
          }
        : {
            id: 'kospi',
            label: '코스피',
            valueText: '미수신',
            changePercent: null,
            isRealtime: false,
            delayLabel: '미수신',
            unavailable: true,
            target: { kind: 'index', symbol: 'KOSPI' },
          },
      // 2. 코스닥
      kosdaq && kosdaq.value > 0
        ? {
            id: 'kosdaq',
            label: '코스닥',
            valueText: formatNumericValue(kosdaq.value, 2),
            changePercent: kosdaq.changePercent,
            isRealtime: true,
            delayLabel: '실시간',
            unavailable: false,
            target: { kind: 'index', symbol: 'KOSDAQ' },
          }
        : {
            id: 'kosdaq',
            label: '코스닥',
            valueText: '미수신',
            changePercent: null,
            isRealtime: false,
            delayLabel: '미수신',
            unavailable: true,
            target: { kind: 'index', symbol: 'KOSDAQ' },
          },
      // 3. 원/달러
      usdkrwEntry,
      // 4. 나스닥
      mapGlobal('nasdaq', '나스닥', findGlobalItem(usGroup, i => i.id === 'nasdaq' || i.symbol === '^IXIC')),
      // 5. 다우존스
      mapGlobal('dow', '다우존스', findGlobalItem(usGroup, i => i.id === 'dow' || i.symbol === '^DJI')),
      // 6. S&P 500
      mapGlobal('sp500', 'S&P 500', findGlobalItem(usGroup, i => i.id === 'sp500' || i.symbol === '^GSPC')),
      // 7. 니케이225
      mapGlobal('nikkei225', '니케이225', findGlobalItem(asiaGroup, i => i.id === 'nikkei225' || i.symbol === '^N225')),
      // 8. 항셍
      mapGlobal('hangseng', '항셍', findGlobalItem(asiaGroup, i => i.id === 'hangseng' || i.symbol === '^HSI')),
      // 9. 상해종합
      mapGlobal('shanghai', '상해종합', findGlobalItem(asiaGroup, i => i.id === 'shanghai' || i.symbol === '000001.SS')),
      // 10. DAX
      mapGlobal('dax', 'DAX', findGlobalItem(europeGroup, i => i.id === 'dax' || i.symbol === '^GDAXI')),
      // 11. FTSE 100
      mapGlobal('ftse100', 'FTSE 100', findGlobalItem(europeGroup, i => i.id === 'ftse100' || i.symbol === '^FTSE')),
      // 12. 엔화 (100엔)
      mapGlobal('jpykrw', '엔화', findGlobalItem(forexGroup, i => i.id === 'jpykrw' || i.symbol === '100JPY/KRW'), { decimals: 2, suffix: '원' }),
      // 13. 유로
      mapGlobal('eurkrw', '유로', findGlobalItem(forexGroup, i => i.id === 'eurkrw' || i.symbol === 'EUR/KRW'), { decimals: 2, suffix: '원' }),
      // 14. 위안화
      mapGlobal('cnykrw', '위안화', findGlobalItem(forexGroup, i => i.id === 'cnykrw' || i.symbol === 'CNY/KRW'), { decimals: 2, suffix: '원' }),
      // 15. 미국 10년물
      mapGlobal('us10y', '미국 10년물', findGlobalItem(ratesGroup, i => i.id === 'us10y' || i.symbol === '^TNX'), { decimals: 2, suffix: '%' }),
      // 16. 한국 10년물
      mapGlobal('kr10y', '한국 10년물', findGlobalItem(ratesGroup, i => i.id === 'kr10y' || i.symbol === 'KR-10Y'), { decimals: 2, suffix: '%' }),
      // 17. 금
      mapGlobal('gold', '금', findGlobalItem(commodityGroup, i => i.id === 'commodity_gold' || i.symbol === 'GOLD'), { decimals: 1, prefix: '$' }),
      // 18. WTI
      mapGlobal('wti', 'WTI', findGlobalItem(commodityGroup, i => i.id === 'commodity_wti_crude' || i.symbol === 'WTI'), { decimals: 2, prefix: '$' }),
      // 19. BTC
      mapCrypto('btc', 'BTC', 'KRW-BTC', btcGlobal, btcStock),
      // 20. ETH
      mapCrypto('eth', 'ETH', 'KRW-ETH', ethGlobal, ethStock),
    ];

    return items;
  }, [indices, exchangeRate, stocks, globalSummary]);

  // Measure half-track width cleanly whenever items or viewport resize
  const measureHalfWidth = useCallback(() => {
    if (firstHalfRef.current) {
      const w = firstHalfRef.current.getBoundingClientRect().width;
      if (w > 0) halfWidthRef.current = w;
    }
  }, []);

  useEffect(() => {
    measureHalfWidth();
    if (typeof ResizeObserver !== 'undefined' && firstHalfRef.current) {
      const ro = new ResizeObserver(measureHalfWidth);
      ro.observe(firstHalfRef.current);
      return () => ro.disconnect();
    }
  }, [tickerItems, measureHalfWidth]);

  // Seamless rAF right-to-left scrolling loop (42px/sec)
  useEffect(() => {
    if (prefersReducedMotion) return;
    let rafId = 0;
    let lastTs = performance.now();
    const SPEED_PX_PER_SEC = 42;

    const tick = (now: number) => {
      const dt = Math.min((now - lastTs) / 1000, 0.1);
      lastTs = now;

      const halfW = halfWidthRef.current;
      if (halfW > 0 && trackRef.current) {
        if (!isPausedRef.current && !isDraggingRef.current) {
          offsetRef.current += SPEED_PX_PER_SEC * dt;
        }
        // Seamless modulo wrap (works cleanly for both forward scroll and backward drag)
        offsetRef.current = ((offsetRef.current % halfW) + halfW) % halfW;
        trackRef.current.style.transform = `translate3d(${-offsetRef.current.toFixed(2)}px, 0, 0)`;
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [prefersReducedMotion]);

  // Pointer drag / swipe handlers for manual horizontal exploration
  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    isDraggingRef.current = true;
    isPausedRef.current = true;
    setIsUserInteracting(true);
    dragStartXRef.current = e.clientX;
    dragStartOffsetRef.current = offsetRef.current;
    didDragMoveRef.current = false;
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingRef.current) return;
    const dx = e.clientX - dragStartXRef.current;
    if (Math.abs(dx) > 6) {
      didDragMoveRef.current = true;
    }
    const halfW = halfWidthRef.current;
    if (halfW > 0 && trackRef.current) {
      const next = ((dragStartOffsetRef.current - dx) % halfW + halfW) % halfW;
      offsetRef.current = next;
      trackRef.current.style.transform = `translate3d(${-next.toFixed(2)}px, 0, 0)`;
    }
  };

  const handlePointerUpOrCancel = () => {
    if (!isDraggingRef.current) return;
    isDraggingRef.current = false;
    setTimeout(() => {
      isPausedRef.current = false;
      setIsUserInteracting(false);
    }, 120);
  };

  const handleItemClick = (item: RollingTickerEntry) => {
    if (didDragMoveRef.current) {
      didDragMoveRef.current = false;
      return;
    }
    if (item.target.kind === 'index') {
      navigateToIndex(item.target.symbol);
    } else if (item.target.kind === 'stock') {
      navigateToStock(item.target.symbol);
    } else {
      setActiveTab('insight');
    }
  };

  const renderTickerItem = (item: RollingTickerEntry, keySuffix: string) => {
    const isUp = (item.changePercent ?? 0) > 0;
    const isDown = (item.changePercent ?? 0) < 0;
    const colorClass = item.unavailable
      ? 'text-finance-sub-text'
      : isUp
      ? 'text-finance-up'
      : isDown
      ? 'text-finance-down'
      : 'text-finance-sub-text';

    return (
      <button
        key={`${item.id}-${keySuffix}`}
        type="button"
        onClick={() => handleItemClick(item)}
        title={`${item.label} (${item.delayLabel}) — 클릭하여 상세 보기`}
        data-ticker-id={item.id}
        className="inline-flex items-center gap-1.5 px-2.5 h-full shrink-0 hover:bg-finance-card/70 transition-colors cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-finance-accent"
      >
        <span className="font-bold text-finance-text whitespace-nowrap">{item.label}</span>
        <span className="text-finance-border select-none" aria-hidden="true">|</span>
        <span className="font-semibold text-finance-text tabular-nums whitespace-nowrap">{item.valueText}</span>
        {!item.unavailable && item.changePercent !== null && (
          <>
            <span className="text-finance-border select-none" aria-hidden="true">|</span>
            <span className={`font-bold tabular-nums whitespace-nowrap ${colorClass}`}>
              {isUp ? '+' : ''}
              {item.changePercent.toFixed(2)}%
            </span>
          </>
        )}
        <span
          className={`text-[9px] font-sans font-semibold leading-none ${
            item.unavailable
              ? 'text-finance-sub-text/70'
              : item.isRealtime
              ? 'text-emerald-500'
              : 'text-finance-sub-text/70'
          }`}
        >
          {item.unavailable ? '' : item.isRealtime ? '●' : '지연'}
        </span>
      </button>
    );
  };

  return (
    <div
      data-testid="global-rolling-ticker"
      className="h-[26px] sm:h-[28px] w-full bg-finance-sub-bg/95 border-b border-finance-border overflow-hidden relative flex items-center select-none text-[10.5px] sm:text-[11.5px] font-mono"
    >
      {/* Fixed Left: Date/Time (+ Desktop Market Session Status) */}
      <div className="shrink-0 h-full px-2 sm:px-3 bg-finance-card border-r border-finance-border text-finance-sub-text font-bold z-10 flex items-center gap-2 tracking-tight whitespace-nowrap">
        <span className="hidden lg:inline text-[11px] font-sans font-semibold text-finance-text">
          {marketStatusLabel}
        </span>
        <span className="hidden lg:inline text-finance-border" aria-hidden="true">|</span>
        <time dateTime={currentDateTime} className="tabular-nums text-finance-sub-text">
          {currentDateTime}
        </time>
      </div>

      {/* Right: Seamless Infinite Rolling 20-Indicator Track */}
      <div
        className={`flex-1 h-full overflow-hidden relative flex items-center ${
          prefersReducedMotion ? 'overflow-x-auto no-scrollbar' : 'touch-pan-y'
        } ${isUserInteracting ? 'cursor-grabbing' : 'cursor-grab'}`}
        onMouseEnter={() => {
          isPausedRef.current = true;
        }}
        onMouseLeave={() => {
          if (!isDraggingRef.current) isPausedRef.current = false;
        }}
        onFocus={() => {
          isPausedRef.current = true;
        }}
        onBlur={() => {
          isPausedRef.current = false;
        }}
        onPointerDown={prefersReducedMotion ? undefined : handlePointerDown}
        onPointerMove={prefersReducedMotion ? undefined : handlePointerMove}
        onPointerUp={prefersReducedMotion ? undefined : handlePointerUpOrCancel}
        onPointerCancel={prefersReducedMotion ? undefined : handlePointerUpOrCancel}
        aria-label="글로벌 주요 시장 20개 지표 실시간 롤링 티커"
      >
        <div
          ref={trackRef}
          className="flex items-center h-full whitespace-nowrap will-change-transform"
        >
          {/* Copy A */}
          <div ref={firstHalfRef} className="flex items-center h-full shrink-0 divide-x divide-finance-border/40">
            {tickerItems.map(item => renderTickerItem(item, 'a'))}
          </div>
          {/* Copy B for seamless infinite loop (hidden when reduced-motion is enabled) */}
          {!prefersReducedMotion && (
            <div className="flex items-center h-full shrink-0 divide-x divide-finance-border/40" aria-hidden="true">
              {tickerItems.map(item => renderTickerItem(item, 'b'))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
