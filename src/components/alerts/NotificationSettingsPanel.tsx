/**
 * Comprehensive User Notification Settings Panel (P2)
 *
 * Accessible from:
 * - 전체 (MobileDrawer) -> 설정 · 알림 설정
 * - 내 프로필 & 설정 (ProfileView) -> 알림 설정 탭
 * - 알림 센터 (AlertsView) -> 푸시·알림 설정 탭
 *
 * Covers all P2 controls:
 * - Master ON/OFF & Native Android 13+ / Web Push permission status & re-enable guide
 * - 8 Alert categories (Surge, Drop, Short-Term, Watchlist, Target Price, Volume Surge, News, Economic Indicators, Market Open/Close)
 * - Market Filters (국내 KR / 미국 US / 가상자산 COIN)
 * - Custom surge/drop % & volume surge % inputs (default ±5%, 200%)
 * - DND quiet hours (KST) & cooldown minutes
 * - Firestore (`userNotificationSettings/{uid}`) + Backend Alert Engine sync with strict UID isolation
 */

import React, { useState, useEffect, useCallback } from 'react';
import {
  Bell,
  BellOff,
  Smartphone,
  TrendingUp,
  TrendingDown,
  Zap,
  Target,
  Newspaper,
  Calendar,
  Clock,
  Moon,
  ShieldCheck,
  Send,
  Check,
  AlertTriangle,
  Globe,
  Coins,
  BarChart2,
  Bookmark,
  Radio,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { UserNotificationSettings } from '../../types';
import {
  userNotificationSettingsService,
  DEFAULT_NOTIFICATION_SETTINGS,
} from '../../services/userNotificationSettingsService';
import { fcmPushService, PushStatus } from '../../services/fcmPushService';

interface NotificationSettingsPanelProps {
  onOpenTargetPriceTab?: () => void;
}

export const NotificationSettingsPanel: React.FC<NotificationSettingsPanelProps> = ({
  onOpenTargetPriceTab,
}) => {
  const { user, isAuthenticated, setIsAuthModalOpen, showToast } = useApp();

  const [prefs, setPrefs] = useState<UserNotificationSettings>(DEFAULT_NOTIFICATION_SETTINGS);
  const [pushStatus, setPushStatus] = useState<PushStatus | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [isRequestingPerm, setIsRequestingPerm] = useState<boolean>(false);
  const [isSendingTest, setIsSendingTest] = useState<boolean>(false);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState<boolean>(false);

  const loadAll = useCallback(async () => {
    setIsLoading(true);
    try {
      const [loadedPrefs, status] = await Promise.all([
        userNotificationSettingsService.getSettings(user?.id),
        fcmPushService.getStatus(user?.id),
      ]);
      setPrefs(loadedPrefs);
      setPushStatus(status);
      setHasUnsavedChanges(false);
    } catch (err) {
      console.warn('[NotificationSettingsPanel] Load error:', err);
    } finally {
      setIsLoading(false);
    }
  }, [user?.id]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const updatePref = <K extends keyof UserNotificationSettings>(
    key: K,
    value: UserNotificationSettings[K]
  ) => {
    setPrefs(prev => ({ ...prev, [key]: value }));
    setHasUnsavedChanges(true);
  };

  const updateMarket = (marketKey: 'kr' | 'us' | 'coin', checked: boolean) => {
    setPrefs(prev => ({
      ...prev,
      markets: {
        kr: prev.markets?.kr ?? true,
        us: prev.markets?.us ?? true,
        coin: prev.markets?.coin ?? true,
        [marketKey]: checked,
      },
    }));
    setHasUnsavedChanges(true);
  };

  const handleSavePreferences = async () => {
    setIsSaving(true);
    try {
      const saved = await userNotificationSettingsService.saveSettings(prefs, user?.id);
      setPrefs(saved);
      setHasUnsavedChanges(false);
      showToast('알림 설정이 계정별로 안전하게 저장되었습니다.', 'success');
    } catch {
      showToast('알림 설정 저장 중 오류가 발생했습니다.', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleDevicePush = async () => {
    if (!user?.id) {
      setIsAuthModalOpen(true);
      return;
    }
    setIsRequestingPerm(true);
    try {
      const targetEnable = !(pushStatus?.enabled);
      const res = await fcmPushService.togglePushEnabled(user.id, targetEnable);
      if (res.success) {
        showToast(res.message, 'success');
        updatePref('masterEnabled', targetEnable);
        updatePref('browserPushEnabled', targetEnable);
        await userNotificationSettingsService.saveSettings(
          { ...prefs, masterEnabled: targetEnable, browserPushEnabled: targetEnable },
          user.id
        );
        setHasUnsavedChanges(false);
      } else {
        showToast(res.message, 'warning');
      }
      const nextStatus = await fcmPushService.getStatus(user.id);
      setPushStatus(nextStatus);
    } finally {
      setIsRequestingPerm(false);
    }
  };

  const handleSendTestPush = async () => {
    if (!user?.id) {
      setIsAuthModalOpen(true);
      return;
    }
    setIsSendingTest(true);
    try {
      const res = await fcmPushService.sendTestPush(user.id);
      showToast(res.message, res.success ? 'success' : 'warning');
    } finally {
      setIsSendingTest(false);
    }
  };

  const masterOn = prefs.masterEnabled !== false;

  const ToggleSwitch = ({
    checked,
    onChange,
    disabled,
    label,
  }: {
    checked: boolean;
    onChange: (next: boolean) => void;
    disabled?: boolean;
    label: string;
  }) => (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer disabled:opacity-40 ${
        checked ? 'bg-finance-accent' : 'bg-slate-300 dark:bg-slate-700'
      }`}
    >
      <span
        className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${
          checked ? 'translate-x-6' : 'translate-x-1'
        }`}
      />
    </button>
  );

  if (isLoading) {
    return (
      <div className="p-8 rounded-2xl bg-finance-card border border-finance-border flex items-center justify-center">
        <div className="w-6 h-6 border-2 border-finance-accent/30 border-t-finance-accent rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <div data-testid="notification-settings-panel" className="space-y-4">
      {/* 1. Master Switch & Device Push Permission Status */}
      <div className="p-4 sm:p-5 rounded-2xl bg-finance-card border border-finance-border space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-finance-border">
          <div className="flex items-start gap-3">
            <div
              className={`p-2.5 rounded-xl shrink-0 ${
                masterOn
                  ? 'bg-finance-accent/15 text-finance-accent'
                  : 'bg-finance-sub-bg text-finance-sub-text'
              }`}
            >
              {masterOn ? <Bell className="w-5 h-5" /> : <BellOff className="w-5 h-5" />}
            </div>
            <div>
              <h3 className="text-base font-black text-finance-text">
                전체 알림 및 기기 푸시 설정
              </h3>
              <p className="text-xs text-finance-sub-text mt-0.5 leading-relaxed">
                Android 앱(FCM) 및 웹·PWA 기기로 급등락, 목표가, 거래량, 관심뉴스, 경제지표 알림을 수신합니다.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 self-end sm:self-center">
            <span className="text-xs font-bold text-finance-text">
              전체 알림 {masterOn ? 'ON' : 'OFF'}
            </span>
            <ToggleSwitch
              checked={masterOn}
              onChange={v => updatePref('masterEnabled', v)}
              label="전체 알림 ON/OFF"
            />
          </div>
        </div>

        {/* Permission & Token Diagnostics Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
          <div className="p-3 rounded-xl bg-finance-sub-bg/70 border border-finance-border">
            <span className="text-[11px] text-finance-sub-text block">기기 알림 권한</span>
            <span
              className={`font-bold text-xs mt-0.5 block ${
                pushStatus?.permission === 'granted'
                  ? 'text-emerald-500'
                  : pushStatus?.permission === 'denied'
                  ? 'text-finance-up'
                  : 'text-amber-500'
              }`}
            >
              {pushStatus?.permission === 'granted'
                ? '허용됨 (활성)'
                : pushStatus?.permission === 'denied'
                ? '거부됨 (기기 설정에서 재허용 필요)'
                : pushStatus?.permission === 'unsupported'
                ? '현재 환경 미지원'
                : '권한 요청 대기'}
            </span>
          </div>

          <div className="p-3 rounded-xl bg-finance-sub-bg/70 border border-finance-border">
            <span className="text-[11px] text-finance-sub-text block">실행 플랫폼 · 채널</span>
            <span className="font-bold text-xs text-finance-text mt-0.5 block">
              {pushStatus?.isNativeApp
                ? `Android 네이티브 (${pushStatus.androidChannelId})`
                : pushStatus?.platform === 'android'
                ? 'Android 모바일 웹'
                : pushStatus?.platform === 'ios'
                ? `iOS ${pushStatus.isPwa ? 'PWA' : 'Safari'}`
                : 'PC 웹 브라우저'}
            </span>
          </div>

          <div className="p-3 rounded-xl bg-finance-sub-bg/70 border border-finance-border">
            <span className="text-[11px] text-finance-sub-text block">계정 격리 상태</span>
            <span className="font-bold text-xs text-finance-text mt-0.5 block truncate">
              {isAuthenticated && user?.email
                ? `로그인 계정 전용 (${user.name})`
                : '비로그인 (로그인 시 기기 동기화)'}
            </span>
          </div>
        </div>

        {/* Permission Denied Graceful Notice */}
        {pushStatus?.permission === 'denied' && (
          <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-start gap-2.5 text-xs text-amber-700 dark:text-amber-300">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <p className="font-bold">알림 권한이 거부되어 푸시 팝업만 비활성화 상태입니다.</p>
              <p className="text-[11px] opacity-90">
                권한이 없어도 시세·차트·캘린더·커뮤니티 등 모든 앱 기능은 정상 동작합니다. 다시 받으려면{' '}
                {pushStatus.isNativeApp
                  ? 'Android [설정 > 앱 > 병돌 인베스트먼트 > 알림]'
                  : '브라우저 주소창 왼쪽 설정 아이콘 > 알림 허용'}
                에서 변경해주세요.
              </p>
            </div>
          </div>
        )}

        {/* Action Row: Enable/Disable Push + Test Push */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleToggleDevicePush}
            disabled={isRequestingPerm}
            className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer disabled:opacity-50 ${
              pushStatus?.enabled
                ? 'bg-finance-up text-white'
                : 'bg-finance-accent text-white'
            }`}
          >
            <Smartphone className="w-3.5 h-3.5" />
            <span>
              {isRequestingPerm
                ? '권한 확인 중...'
                : pushStatus?.enabled
                ? '기기 푸시 수신 중 (해제하기)'
                : '기기 푸시 권한 허용 및 등록'}
            </span>
          </button>

          <button
            type="button"
            onClick={handleSendTestPush}
            disabled={isSendingTest || !pushStatus?.enabled}
            className="px-3.5 py-2 rounded-xl border border-finance-border bg-finance-sub-bg hover:bg-finance-card text-finance-text text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-40"
          >
            <Send className="w-3.5 h-3.5" />
            <span>{isSendingTest ? '발송 중...' : '테스트 푸시 발송'}</span>
          </button>

          {onOpenTargetPriceTab && (
            <button
              type="button"
              onClick={onOpenTargetPriceTab}
              className="px-3.5 py-2 rounded-xl border border-finance-border bg-finance-sub-bg hover:bg-finance-card text-finance-text text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Target className="w-3.5 h-3.5 text-amber-500" />
              <span>종목별 목표가 관리</span>
            </button>
          )}
        </div>
      </div>

      {/* 2. Market Scope Selection (국내 / 미국 / 가상자산) */}
      <div className="p-4 sm:p-5 rounded-2xl bg-finance-card border border-finance-border space-y-3">
        <div className="flex items-center justify-between">
          <h4 className="text-sm font-black text-finance-text">시장별 알림 수신 범위</h4>
          <span className="text-[11px] text-finance-sub-text">선택한 시장의 종목만 알림 평가</span>
        </div>
        <div className="grid grid-cols-3 gap-2">
          {[
            { key: 'kr' as const, label: '국내 증시', sub: 'KOSPI·KOSDAQ (실시간)', icon: <BarChart2 className="w-4 h-4 text-finance-up" /> },
            { key: 'us' as const, label: '미국 증시', sub: 'NYSE·NASDAQ (15분 지연)', icon: <Globe className="w-4 h-4 text-finance-down" /> },
            { key: 'coin' as const, label: '가상자산', sub: 'Upbit KRW (실시간)', icon: <Coins className="w-4 h-4 text-amber-500" /> },
          ].map(m => {
            const active = prefs.markets?.[m.key] ?? true;
            return (
              <button
                key={m.key}
                type="button"
                disabled={!masterOn}
                onClick={() => updateMarket(m.key, !active)}
                className={`p-3 rounded-xl border text-left transition-all cursor-pointer disabled:opacity-40 ${
                  active
                    ? 'bg-finance-accent/10 border-finance-accent text-finance-text'
                    : 'bg-finance-sub-bg/50 border-finance-border text-finance-sub-text'
                }`}
              >
                <div className="flex items-center justify-between mb-1">
                  {m.icon}
                  <span
                    className={`w-4 h-4 rounded-full flex items-center justify-center text-[10px] ${
                      active ? 'bg-finance-accent text-white' : 'bg-finance-border text-transparent'
                    }`}
                  >
                    <Check className="w-3 h-3" />
                  </span>
                </div>
                <span className="font-bold text-xs block">{m.label}</span>
                <span className="text-[10px] text-finance-sub-text block mt-0.5 leading-tight">{m.sub}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 3. Granular Alert Categories & Direct Threshold Inputs */}
      <div className="p-4 sm:p-5 rounded-2xl bg-finance-card border border-finance-border space-y-4">
        <div className="flex items-center justify-between">
          <h4 className="text-sm font-black text-finance-text">세부 알림 종류 및 기준값 설정</h4>
          <span className="text-[11px] text-finance-sub-text">기본 급등락 ±5% · 직접 지정 가능</span>
        </div>

        <div className="divide-y divide-finance-border">
          {/* Surge Gain */}
          <div className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5">
              <TrendingUp className="w-4 h-4 text-finance-up shrink-0" />
              <div>
                <span className="text-xs font-bold text-finance-text block">급상승 알림 (전일 종가 대비)</span>
                <span className="text-[11px] text-finance-sub-text">전일 종가 대비 설정 상승률 이상 돌파 시 알림</span>
              </div>
            </div>
            <div className="flex items-center gap-2.5 self-end sm:self-center">
              <div className="flex items-center gap-1 bg-finance-sub-bg border border-finance-border rounded-lg px-2 py-1">
                <span className="text-xs font-bold text-finance-up">+</span>
                <input
                  type="number"
                  min={0.5}
                  max={30}
                  step={0.5}
                  disabled={!masterOn || !prefs.surgeGainEnabled}
                  value={prefs.surgeGainThreshold}
                  onChange={e => updatePref('surgeGainThreshold', Math.max(0.5, Number(e.target.value) || 5))}
                  aria-label="급상승 기준 퍼센트"
                  className="w-12 bg-transparent text-right font-mono font-bold text-xs text-finance-text focus:outline-none tabular-nums"
                />
                <span className="text-[11px] text-finance-sub-text font-mono">%</span>
              </div>
              <ToggleSwitch
                checked={prefs.surgeGainEnabled}
                onChange={v => updatePref('surgeGainEnabled', v)}
                disabled={!masterOn}
                label="급상승 알림"
              />
            </div>
          </div>

          {/* Surge Loss */}
          <div className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5">
              <TrendingDown className="w-4 h-4 text-finance-down shrink-0" />
              <div>
                <span className="text-xs font-bold text-finance-text block">급락 알림 (전일 종가 대비)</span>
                <span className="text-[11px] text-finance-sub-text">전일 종가 대비 설정 하락률 이하 급락 시 알림</span>
              </div>
            </div>
            <div className="flex items-center gap-2.5 self-end sm:self-center">
              <div className="flex items-center gap-1 bg-finance-sub-bg border border-finance-border rounded-lg px-2 py-1">
                <span className="text-xs font-bold text-finance-down">-</span>
                <input
                  type="number"
                  min={0.5}
                  max={30}
                  step={0.5}
                  disabled={!masterOn || !prefs.surgeLossEnabled}
                  value={Math.abs(prefs.surgeLossThreshold)}
                  onChange={e => updatePref('surgeLossThreshold', -Math.max(0.5, Math.abs(Number(e.target.value) || 5)))}
                  aria-label="급락 기준 퍼센트"
                  className="w-12 bg-transparent text-right font-mono font-bold text-xs text-finance-text focus:outline-none tabular-nums"
                />
                <span className="text-[11px] text-finance-sub-text font-mono">%</span>
              </div>
              <ToggleSwitch
                checked={prefs.surgeLossEnabled}
                onChange={v => updatePref('surgeLossEnabled', v)}
                disabled={!masterOn}
                label="급락 알림"
              />
            </div>
          </div>

          {/* Short-term 5-min Surge/Drop */}
          <div className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5">
              <Radio className="w-4 h-4 text-purple-500 shrink-0" />
              <div>
                <span className="text-xs font-bold text-finance-text block">단기 급등락 알림 (5분 내 변동)</span>
                <span className="text-[11px] text-finance-sub-text">전일비와 별도로 최근 5분 내 단기 급변 감지</span>
              </div>
            </div>
            <div className="flex items-center gap-2.5 self-end sm:self-center">
              <div className="flex items-center gap-1 bg-finance-sub-bg border border-finance-border rounded-lg px-2 py-1">
                <span className="text-xs font-bold text-finance-sub-text">±</span>
                <input
                  type="number"
                  min={0.5}
                  max={20}
                  step={0.5}
                  disabled={!masterOn || prefs.shortTermSurgeEnabled === false}
                  value={prefs.shortTermThreshold ?? 3.0}
                  onChange={e => updatePref('shortTermThreshold', Math.max(0.5, Number(e.target.value) || 3))}
                  aria-label="단기 급등락 기준 퍼센트"
                  className="w-12 bg-transparent text-right font-mono font-bold text-xs text-finance-text focus:outline-none tabular-nums"
                />
                <span className="text-[11px] text-finance-sub-text font-mono">%</span>
              </div>
              <ToggleSwitch
                checked={prefs.shortTermSurgeEnabled !== false}
                onChange={v => updatePref('shortTermSurgeEnabled', v)}
                disabled={!masterOn}
                label="단기 급등락 알림"
              />
            </div>
          </div>

          {/* Volume Surge */}
          <div className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5">
              <Zap className="w-4 h-4 text-amber-500 shrink-0" />
              <div>
                <span className="text-xs font-bold text-finance-text block">거래량 급증 알림</span>
                <span className="text-[11px] text-finance-sub-text">동일 시간대/20일 평균 거래량 대비 급증 감지</span>
              </div>
            </div>
            <div className="flex items-center gap-2.5 self-end sm:self-center">
              <div className="flex items-center gap-1 bg-finance-sub-bg border border-finance-border rounded-lg px-2 py-1">
                <input
                  type="number"
                  min={120}
                  max={2000}
                  step={50}
                  disabled={!masterOn || !prefs.volumeSurgeEnabled}
                  value={prefs.volumeSurgeThreshold}
                  onChange={e => updatePref('volumeSurgeThreshold', Math.max(120, Number(e.target.value) || 200))}
                  aria-label="거래량 급증 기준 퍼센트"
                  className="w-14 bg-transparent text-right font-mono font-bold text-xs text-finance-text focus:outline-none tabular-nums"
                />
                <span className="text-[11px] text-finance-sub-text font-mono">%</span>
              </div>
              <ToggleSwitch
                checked={prefs.volumeSurgeEnabled}
                onChange={v => updatePref('volumeSurgeEnabled', v)}
                disabled={!masterOn}
                label="거래량 급증 알림"
              />
            </div>
          </div>

          {/* Watchlist Price Change */}
          <div className="py-3 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Bookmark className="w-4 h-4 text-amber-500 shrink-0" />
              <div>
                <span className="text-xs font-bold text-finance-text block">관심종목 주가 변동 알림</span>
                <span className="text-[11px] text-finance-sub-text">등록된 관심종목 자동 감시 및 변동 알림</span>
              </div>
            </div>
            <ToggleSwitch
              checked={prefs.watchlistAlertEnabled !== false}
              onChange={v => updatePref('watchlistAlertEnabled', v)}
              disabled={!masterOn}
              label="관심종목 알림"
            />
          </div>

          {/* Target Price */}
          <div className="py-3 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Target className="w-4 h-4 text-emerald-500 shrink-0" />
              <div>
                <span className="text-xs font-bold text-finance-text block">목표가 상향·하향 돌파 알림</span>
                <span className="text-[11px] text-finance-sub-text">종목별 지정 목표가 도달 시 즉시 푸시</span>
              </div>
            </div>
            <ToggleSwitch
              checked={prefs.targetPriceEnabled !== false}
              onChange={v => updatePref('targetPriceEnabled', v)}
              disabled={!masterOn}
              label="목표가 알림"
            />
          </div>

          {/* Watchlist News */}
          <div className="py-3 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Newspaper className="w-4 h-4 text-blue-500 shrink-0" />
              <div>
                <span className="text-xs font-bold text-finance-text block">관심종목 주요 뉴스 알림</span>
                <span className="text-[11px] text-finance-sub-text">관심종목 관련 경제·공시 속보 발생 시 알림</span>
              </div>
            </div>
            <ToggleSwitch
              checked={prefs.newsAlertEnabled !== false}
              onChange={v => updatePref('newsAlertEnabled', v)}
              disabled={!masterOn}
              label="뉴스 알림"
            />
          </div>

          {/* Economic Indicators */}
          <div className="py-3 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Calendar className="w-4 h-4 text-indigo-500 shrink-0" />
              <div>
                <span className="text-xs font-bold text-finance-text block">주요 경제지표 발표 알림</span>
                <span className="text-[11px] text-finance-sub-text">FOMC, CPI, 고용지표, 금통위 일정 사전·발표 알림</span>
              </div>
            </div>
            <ToggleSwitch
              checked={prefs.economicAlertEnabled !== false}
              onChange={v => updatePref('economicAlertEnabled', v)}
              disabled={!masterOn}
              label="경제지표 알림"
            />
          </div>

          {/* Market Open & Close */}
          <div className="py-3 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Clock className="w-4 h-4 text-teal-500 shrink-0" />
              <div>
                <span className="text-xs font-bold text-finance-text block">국내·미국 증시 개장 및 마감 알림</span>
                <span className="text-[11px] text-finance-sub-text">KRX(09:00/15:30) · 미국 정규장 개장/마감 안내</span>
              </div>
            </div>
            <ToggleSwitch
              checked={prefs.marketOpenCloseEnabled !== false}
              onChange={v => updatePref('marketOpenCloseEnabled', v)}
              disabled={!masterOn}
              label="시장 개장 및 마감 알림"
            />
          </div>
        </div>
      </div>

      {/* 4. DND Quiet Hours & Cooldown */}
      <div className="p-4 sm:p-5 rounded-2xl bg-finance-card border border-finance-border space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Moon className="w-4 h-4 text-indigo-400" />
            <div>
              <h4 className="text-sm font-black text-finance-text">방해금지 시간 및 중복 방지</h4>
              <span className="text-[11px] text-finance-sub-text">한국시간(KST) 기준 · 야간 시간대 설정 가능</span>
            </div>
          </div>
          <ToggleSwitch
            checked={prefs.quietHoursEnabled}
            onChange={v => updatePref('quietHoursEnabled', v)}
            disabled={!masterOn}
            label="방해금지 시간 활성화"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div>
            <label className="block text-[11px] font-semibold text-finance-sub-text mb-1">방해금지 시작</label>
            <input
              type="time"
              disabled={!masterOn || !prefs.quietHoursEnabled}
              value={prefs.quietHoursStart}
              onChange={e => updatePref('quietHoursStart', e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-finance-sub-bg border border-finance-border font-mono font-bold text-finance-text disabled:opacity-40"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-finance-sub-text mb-1">방해금지 종료</label>
            <input
              type="time"
              disabled={!masterOn || !prefs.quietHoursEnabled}
              value={prefs.quietHoursEnd}
              onChange={e => updatePref('quietHoursEnd', e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-finance-sub-bg border border-finance-border font-mono font-bold text-finance-text disabled:opacity-40"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-finance-sub-text mb-1">동일 조건 쿨다운</label>
            <select
              disabled={!masterOn}
              value={prefs.cooldownMinutes}
              onChange={e => updatePref('cooldownMinutes', Number(e.target.value))}
              className="w-full px-3 py-2 rounded-xl bg-finance-sub-bg border border-finance-border font-mono font-bold text-finance-text disabled:opacity-40"
            >
              {[5, 10, 15, 30, 60].map(m => (
                <option key={m} value={m}>
                  {m}분 (임계값 재돌파 포함)
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Save Bar */}
        <div className="pt-3 border-t border-finance-border flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-center gap-1.5 text-[11px] text-finance-sub-text">
            <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
            <span>설정은 사용자 UID별로 격리되어 Firestore 및 알림 서버에 동기화됩니다.</span>
          </div>
          <button
            type="button"
            onClick={handleSavePreferences}
            disabled={isSaving}
            className={`px-5 py-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer disabled:opacity-50 ${
              hasUnsavedChanges
                ? 'bg-finance-accent text-white shadow-sm'
                : 'bg-finance-sub-bg hover:bg-finance-accent hover:text-white text-finance-text border border-finance-border'
            }`}
          >
            <Check className="w-4 h-4" />
            <span>{isSaving ? '저장 중...' : hasUnsavedChanges ? '변경사항 저장하기' : '설정 저장됨'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
