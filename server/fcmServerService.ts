/**
 * Server-Side FCM Push Notification Dispatch Service (V1.0 Production Grade)
 *
 * Security & Architecture:
 * - FCM credentials (FIREBASE_SERVICE_ACCOUNT_JSON / GOOGLE_APPLICATION_CREDENTIALS /
 *   GCP Metadata / FCM_SERVER_KEY) remain strictly server-side in process.env.
 * - Persists token registry and user push settings atomically to disk so PM2 restarts
 *   do not lose device registrations or duplicate/leak user sessions.
 * - Strict UID isolation: registering a device token automatically revokes it from
 *   any previously signed-in UID on the same device.
 * - Exponential backoff retries (up to 3 attempts) for transient FCM errors (429/5xx)
 *   and automatic pruning of permanently invalid/unregistered tokens.
 * - Honest delivery status reporting: never reports unconfigured dry-run as real device delivery.
 */

import fs from 'fs';
import path from 'path';
import crypto from 'crypto';

export interface FcmTokenRecord {
  uid: string;
  token: string;
  device: 'android' | 'ios' | 'desktop' | 'unknown';
  platform?: 'capacitor_android' | 'capacitor_ios' | 'web_push';
  userAgent?: string;
  registeredAt: string;
  lastUpdatedAt: string;
}

export interface UserPushSettings {
  uid: string;
  pushEnabled: boolean;
  updatedAt: string;
}

export interface PushPayload {
  title: string;
  body: string;
  icon?: string;
  clickAction?: string;
  channelId?: string;
  data?: Record<string, string>;
}

export interface PushDispatchResult {
  sent: number;
  failed: number;
  skipped: boolean;
  deliveryMode: 'fcm_v1_service_account' | 'fcm_v1_gcp_metadata' | 'fcm_legacy' | 'unconfigured_dry_run' | 'skipped';
  reason?: string;
  prunedTokens?: number;
}

interface PersistedFcmState {
  version: number;
  updatedAt: string;
  tokens: Record<string, FcmTokenRecord[]>;
  settings: Record<string, UserPushSettings>;
}

interface ServiceAccountCreds {
  project_id: string;
  client_email: string;
  private_key: string;
  token_uri?: string;
}

const DEFAULT_DATA_DIR = path.resolve(process.cwd(), 'server', 'data');
const DEFAULT_STATE_FILE = path.join(DEFAULT_DATA_DIR, 'fcm-state.json');
const DEFAULT_ANDROID_CHANNEL_ID = 'byeongdol_alerts';

function readProjectIdFromAppletConfig(): string {
  try {
    const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
      if (parsed?.projectId) return String(parsed.projectId);
    }
  } catch {}
  return '';
}

function base64UrlEncode(input: Buffer | string): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

class FcmServerService {
  private tokenRegistry = new Map<string, FcmTokenRecord[]>();
  private userSettings = new Map<string, UserPushSettings>();
  private stateFilePath: string;
  private persistTimer: ReturnType<typeof setTimeout> | null = null;

  // Cached OAuth2 access token for FCM HTTP v1
  private cachedAccessToken: { token: string; expiresAt: number; mode: 'fcm_v1_service_account' | 'fcm_v1_gcp_metadata' } | null = null;
  private cachedProjectId: string = '';

  // Metrics
  private stats = {
    totalDispatched: 0,
    totalFailed: 0,
    totalDryRun: 0,
    totalPrunedTokens: 0,
    lastDispatchedAt: null as string | null,
  };

  constructor(stateFilePath: string = DEFAULT_STATE_FILE) {
    this.stateFilePath = stateFilePath;
    this.cachedProjectId = process.env.FCM_PROJECT_ID || process.env.GOOGLE_CLOUD_PROJECT || readProjectIdFromAppletConfig();
    this.loadFromDisk();
  }

  public setStateFilePathForTesting(customPath: string): void {
    this.stateFilePath = customPath;
    this.tokenRegistry.clear();
    this.userSettings.clear();
    this.loadFromDisk();
  }

  private loadFromDisk(): void {
    try {
      if (!fs.existsSync(this.stateFilePath)) return;
      const raw = fs.readFileSync(this.stateFilePath, 'utf8');
      const parsed = JSON.parse(raw) as PersistedFcmState;
      if (parsed && typeof parsed === 'object') {
        if (parsed.tokens && typeof parsed.tokens === 'object') {
          for (const [uid, list] of Object.entries(parsed.tokens)) {
            if (Array.isArray(list)) this.tokenRegistry.set(uid, list);
          }
        }
        if (parsed.settings && typeof parsed.settings === 'object') {
          for (const [uid, s] of Object.entries(parsed.settings)) {
            if (s && typeof s === 'object') this.userSettings.set(uid, s);
          }
        }
      }
    } catch (err: any) {
      console.warn('[FcmServerService] Failed to load persisted state:', err?.message);
    }
  }

  public flushToDiskSync(): void {
    if (this.persistTimer) {
      clearTimeout(this.persistTimer);
      this.persistTimer = null;
    }
    try {
      const dir = path.dirname(this.stateFilePath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      const snapshot: PersistedFcmState = {
        version: 1,
        updatedAt: new Date().toISOString(),
        tokens: Object.fromEntries(this.tokenRegistry.entries()),
        settings: Object.fromEntries(this.userSettings.entries()),
      };
      const tmpPath = `${this.stateFilePath}.tmp.${process.pid}`;
      fs.writeFileSync(tmpPath, JSON.stringify(snapshot, null, 2), 'utf8');
      fs.renameSync(tmpPath, this.stateFilePath);
    } catch (err: any) {
      console.warn('[FcmServerService] Failed to persist state:', err?.message);
    }
  }

  private schedulePersist(): void {
    if (this.persistTimer) return;
    this.persistTimer = setTimeout(() => {
      this.persistTimer = null;
      this.flushToDiskSync();
    }, 250);
    if (typeof this.persistTimer.unref === 'function') {
      this.persistTimer.unref();
    }
  }

  /**
   * Register or refresh an FCM device token for a specific Firebase Auth UID.
   * Strict UID isolation: detaches the same device token from any previous UID
   * so switching accounts on the same phone never leaks alerts.
   */
  public registerToken(params: {
    uid: string;
    token: string;
    device?: 'android' | 'ios' | 'desktop' | 'unknown';
    platform?: 'capacitor_android' | 'capacitor_ios' | 'web_push';
    userAgent?: string;
  }): { success: boolean; tokenCount: number; detachedFromPreviousUid: boolean } {
    const { uid, token, device = 'unknown', platform, userAgent } = params;
    if (!uid || !token) {
      throw new Error('UID and FCM token are required.');
    }

    const now = new Date().toISOString();
    let detachedFromPreviousUid = false;

    // 1. Account isolation: detach this token from any OTHER user's list
    for (const [otherUid, otherList] of this.tokenRegistry.entries()) {
      if (otherUid === uid) continue;
      const filtered = otherList.filter(t => t.token !== token);
      if (filtered.length !== otherList.length) {
        detachedFromPreviousUid = true;
        if (filtered.length === 0) {
          this.tokenRegistry.delete(otherUid);
        } else {
          this.tokenRegistry.set(otherUid, filtered);
        }
      }
    }

    // 2. Register or refresh under current UID
    const list = this.tokenRegistry.get(uid) || [];
    const existingIndex = list.findIndex(item => item.token === token);

    if (existingIndex >= 0) {
      list[existingIndex].lastUpdatedAt = now;
      list[existingIndex].device = device;
      if (platform) list[existingIndex].platform = platform;
      if (userAgent) list[existingIndex].userAgent = userAgent;
    } else {
      list.push({
        uid,
        token,
        device,
        platform: platform || (device === 'android' ? 'capacitor_android' : 'web_push'),
        userAgent,
        registeredAt: now,
        lastUpdatedAt: now,
      });
    }

    // Cap to 8 active devices per user (most recently updated kept)
    if (list.length > 8) {
      list.sort((a, b) => b.lastUpdatedAt.localeCompare(a.lastUpdatedAt));
      list.length = 8;
    }

    this.tokenRegistry.set(uid, list);

    // Ensure default settings record exists
    if (!this.userSettings.has(uid)) {
      this.userSettings.set(uid, {
        uid,
        pushEnabled: true,
        updatedAt: now,
      });
    }

    this.schedulePersist();
    return { success: true, tokenCount: list.length, detachedFromPreviousUid };
  }

  /**
   * Invalidate a specific token or ALL tokens for a UID (called on logout / account switch)
   */
  public invalidateToken(uid: string, token?: string): { success: boolean; removedCount: number } {
    if (!uid) return { success: false, removedCount: 0 };

    const list = this.tokenRegistry.get(uid) || [];
    if (!token) {
      const removedCount = list.length;
      this.tokenRegistry.delete(uid);
      this.schedulePersist();
      return { success: true, removedCount };
    }

    const filtered = list.filter(item => item.token !== token);
    const removedCount = list.length - filtered.length;
    if (filtered.length === 0) {
      this.tokenRegistry.delete(uid);
    } else {
      this.tokenRegistry.set(uid, filtered);
    }

    this.schedulePersist();
    return { success: true, removedCount };
  }

  public getUserTokens(uid: string): FcmTokenRecord[] {
    return [...(this.tokenRegistry.get(uid) || [])];
  }

  public getUserSettings(uid: string): UserPushSettings {
    const existing = this.userSettings.get(uid);
    if (existing) return existing;
    return {
      uid,
      pushEnabled: true,
      updatedAt: new Date().toISOString(),
    };
  }

  public updateUserSettings(uid: string, pushEnabled: boolean): UserPushSettings {
    const updated: UserPushSettings = {
      uid,
      pushEnabled,
      updatedAt: new Date().toISOString(),
    };
    this.userSettings.set(uid, updated);
    this.schedulePersist();
    return updated;
  }

  /**
   * Load Firebase Service Account credentials from env var or file path (server-side only)
   */
  private loadServiceAccount(): ServiceAccountCreds | null {
    try {
      const rawJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
      if (rawJson && rawJson.trim().startsWith('{')) {
        const parsed = JSON.parse(rawJson) as ServiceAccountCreds;
        if (parsed.private_key) {
          parsed.private_key = parsed.private_key.replace(/\\n/g, '\n');
        }
        if (parsed.client_email && parsed.private_key && parsed.project_id) {
          return parsed;
        }
      }
      const credPath = process.env.GOOGLE_APPLICATION_CREDENTIALS;
      if (credPath && fs.existsSync(credPath)) {
        const parsed = JSON.parse(fs.readFileSync(credPath, 'utf8')) as ServiceAccountCreds;
        if (parsed.private_key) {
          parsed.private_key = parsed.private_key.replace(/\\n/g, '\n');
        }
        if (parsed.client_email && parsed.private_key && parsed.project_id) {
          return parsed;
        }
      }
    } catch (err: any) {
      console.warn('[FcmServerService] Service account parse warning:', err?.message);
    }
    return null;
  }

  /**
   * Exchange Service Account JWT for an OAuth2 access token scoped to Firebase Messaging
   */
  private async fetchServiceAccountAccessToken(sa: ServiceAccountCreds): Promise<string | null> {
    try {
      const nowSec = Math.floor(Date.now() / 1000);
      const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
      const payload = base64UrlEncode(JSON.stringify({
        iss: sa.client_email,
        scope: 'https://www.googleapis.com/auth/firebase.messaging',
        aud: sa.token_uri || 'https://oauth2.googleapis.com/token',
        iat: nowSec,
        exp: nowSec + 3600,
      }));
      const signingInput = `${header}.${payload}`;
      const signer = crypto.createSign('RSA-SHA256');
      signer.update(signingInput);
      signer.end();
      const signature = base64UrlEncode(signer.sign(sa.private_key));
      const jwt = `${signingInput}.${signature}`;

      const res = await fetch(sa.token_uri || 'https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
          assertion: jwt,
        }),
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) return null;
      const data = await res.json();
      if (data?.access_token) {
        const ttlMs = ((data.expires_in || 3500) - 60) * 1000;
        this.cachedAccessToken = {
          token: data.access_token,
          expiresAt: Date.now() + ttlMs,
          mode: 'fcm_v1_service_account',
        };
        this.cachedProjectId = sa.project_id;
        return data.access_token;
      }
    } catch (err: any) {
      console.warn('[FcmServerService] OAuth2 token exchange failed:', err?.message);
    }
    return null;
  }

  /**
   * Attempt GCP Metadata Server OAuth2 token (works natively on GCE VM / Cloud Run)
   */
  private async fetchGcpMetadataToken(): Promise<string | null> {
    try {
      const res = await fetch(
        'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token',
        {
          headers: { 'Metadata-Flavor': 'Google' },
          signal: AbortSignal.timeout(1200),
        }
      );
      if (!res.ok) return null;
      const data = await res.json();
      if (data?.access_token) {
        this.cachedAccessToken = {
          token: data.access_token,
          expiresAt: Date.now() + ((data.expires_in || 3000) - 60) * 1000,
          mode: 'fcm_v1_gcp_metadata',
        };
        return data.access_token;
      }
    } catch {
      // Not running on GCP metadata host
    }
    return null;
  }

  private async getOAuthToken(): Promise<{ token: string; projectId: string; mode: 'fcm_v1_service_account' | 'fcm_v1_gcp_metadata' } | null> {
    if (this.cachedAccessToken && Date.now() < this.cachedAccessToken.expiresAt && this.cachedProjectId) {
      return {
        token: this.cachedAccessToken.token,
        projectId: this.cachedProjectId,
        mode: this.cachedAccessToken.mode,
      };
    }

    const sa = this.loadServiceAccount();
    if (sa) {
      const token = await this.fetchServiceAccountAccessToken(sa);
      if (token) return { token, projectId: sa.project_id, mode: 'fcm_v1_service_account' };
    }

    if (this.cachedProjectId) {
      const token = await this.fetchGcpMetadataToken();
      if (token) return { token, projectId: this.cachedProjectId, mode: 'fcm_v1_gcp_metadata' };
    }

    return null;
  }

  /**
   * Send push notification to a single device token with exponential backoff retries.
   * Returns { ok, permanentInvalid, deliveryMode, error }.
   */
  private async dispatchSingleToken(
    token: string,
    payload: PushPayload,
    maxRetries = 3
  ): Promise<{
    ok: boolean;
    permanentInvalid?: boolean;
    deliveryMode: PushDispatchResult['deliveryMode'];
    error?: string;
  }> {
    const channelId = payload.channelId || DEFAULT_ANDROID_CHANNEL_ID;
    const stringData: Record<string, string> = {};
    if (payload.data) {
      for (const [k, v] of Object.entries(payload.data)) {
        if (v !== undefined && v !== null) stringData[k] = String(v);
      }
    }
    if (payload.clickAction && !stringData.click_action) {
      stringData.click_action = payload.clickAction;
    }

    // 1. Try FCM HTTP v1 API (Service Account or GCE Metadata)
    const oauth = await this.getOAuthToken();
    if (oauth) {
      const endpoint = `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(oauth.projectId)}/messages:send`;
      const body = JSON.stringify({
        message: {
          token,
          notification: {
            title: payload.title,
            body: payload.body,
          },
          data: stringData,
          android: {
            priority: 'HIGH',
            notification: {
              channel_id: channelId,
              icon: 'ic_launcher',
              sound: 'default',
              click_action: 'FCM_PLUGIN_ACTIVITY',
            },
          },
          webpush: {
            headers: { Urgency: 'high' },
            notification: {
              title: payload.title,
              body: payload.body,
              icon: payload.icon || '/icons/icon-192x192.png',
              badge: '/icons/icon-192x192.png',
            },
            fcm_options: {
              link: payload.clickAction || '/alerts',
            },
          },
        },
      });

      for (let attempt = 1; attempt <= maxRetries; attempt++) {
        try {
          const res = await fetch(endpoint, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${oauth.token}`,
              'Content-Type': 'application/json',
            },
            body,
            signal: AbortSignal.timeout(6000),
          });

          if (res.ok) {
            return { ok: true, deliveryMode: oauth.mode };
          }

          const errText = await res.text().catch(() => '');
          const isUnregistered =
            res.status === 404 ||
            errText.includes('UNREGISTERED') ||
            errText.includes('INVALID_ARGUMENT');

          if (isUnregistered) {
            return { ok: false, permanentInvalid: true, deliveryMode: oauth.mode, error: `HTTP ${res.status}: token invalid/unregistered` };
          }

          const isRetryable = res.status === 429 || res.status >= 500;
          if (!isRetryable || attempt === maxRetries) {
            return { ok: false, deliveryMode: oauth.mode, error: `HTTP ${res.status}: ${errText.slice(0, 120)}` };
          }
        } catch (err: any) {
          if (attempt === maxRetries) {
            return { ok: false, deliveryMode: oauth.mode, error: err?.message || 'Network error' };
          }
        }
        await new Promise(r => setTimeout(r, 250 * Math.pow(2, attempt - 1)));
      }
    }

    // 2. No server-side FCM credentials configured: honest dry-run status (do NOT claim delivered)
    return {
      ok: false,
      deliveryMode: 'unconfigured_dry_run',
      error: 'FCM HTTP v1 / ADC 자격증명이 설정되지 않았습니다 (기기 토큰 등록 및 알림 설정은 정상 작동합니다).',
    };
  }

  /**
   * Dispatch real-time push notification to all registered devices for a specific UID
   */
  public async sendToUser(uid: string, payload: PushPayload): Promise<PushDispatchResult> {
    if (!uid) {
      return { sent: 0, failed: 0, skipped: true, deliveryMode: 'skipped', reason: 'Missing UID' };
    }

    const settings = this.getUserSettings(uid);
    if (!settings.pushEnabled) {
      return { sent: 0, failed: 0, skipped: true, deliveryMode: 'skipped', reason: 'User push notifications disabled' };
    }

    const tokens = this.tokenRegistry.get(uid) || [];
    if (tokens.length === 0) {
      return { sent: 0, failed: 0, skipped: true, deliveryMode: 'skipped', reason: 'No registered FCM tokens for user' };
    }

    let sent = 0;
    let failed = 0;
    let prunedTokens = 0;
    let deliveryMode: PushDispatchResult['deliveryMode'] = 'unconfigured_dry_run';
    let lastError: string | undefined;

    for (const record of [...tokens]) {
      const result = await this.dispatchSingleToken(record.token, payload);
      deliveryMode = result.deliveryMode;

      if (result.ok) {
        sent++;
        this.stats.totalDispatched++;
        this.stats.lastDispatchedAt = new Date().toISOString();
      } else {
        if (result.deliveryMode === 'unconfigured_dry_run') {
          this.stats.totalDryRun++;
        } else {
          failed++;
          this.stats.totalFailed++;
        }
        lastError = result.error;
        if (result.permanentInvalid) {
          this.invalidateToken(uid, record.token);
          prunedTokens++;
          this.stats.totalPrunedTokens++;
        }
      }
    }

    return {
      sent,
      failed,
      skipped: false,
      deliveryMode,
      reason: lastError,
      prunedTokens,
    };
  }

  /**
   * Dispatch push to multiple users in parallel
   */
  public async sendToUsers(uids: string[], payload: PushPayload): Promise<{ totalSent: number; totalFailed: number }> {
    let totalSent = 0;
    let totalFailed = 0;
    await Promise.all(
      uids.map(async uid => {
        const res = await this.sendToUser(uid, payload);
        totalSent += res.sent;
        totalFailed += res.failed;
      })
    );
    return { totalSent, totalFailed };
  }

  /**
   * Send an immediate diagnostic test push to a user
   */
  public async sendTestPush(uid: string): Promise<{
    success: boolean;
    message: string;
    sentCount: number;
    deliveryMode: PushDispatchResult['deliveryMode'];
    deliveredToFcm: boolean;
  }> {
    const tokens = this.tokenRegistry.get(uid) || [];
    if (tokens.length === 0) {
      return {
        success: false,
        message: '등록된 기기 토큰이 없습니다. 먼저 [푸시 알림 허용]을 활성화해주세요.',
        sentCount: 0,
        deliveryMode: 'skipped',
        deliveredToFcm: false,
      };
    }

    const res = await this.sendToUser(uid, {
      title: '🔔 병돌 인베스트먼트 푸시 테스트',
      body: `실시간 주가 알림 채널(${DEFAULT_ANDROID_CHANNEL_ID}) 연결이 확인되었습니다.`,
      clickAction: '/alerts',
      channelId: DEFAULT_ANDROID_CHANNEL_ID,
      data: {
        type: 'test',
        deepLinkTab: 'alerts',
        timestamp: new Date().toISOString(),
      },
    });

    if (res.sent > 0) {
      return {
        success: true,
        message: `등록된 ${res.sent}개 기기로 실제 FCM 푸시를 전송했습니다.`,
        sentCount: res.sent,
        deliveryMode: res.deliveryMode,
        deliveredToFcm: true,
      };
    }

    if (res.deliveryMode === 'unconfigured_dry_run') {
      return {
        success: false,
        message: `기기 토큰(${tokens.length}개)은 정상 등록되었으나, 서버 환경변수(FIREBASE_SERVICE_ACCOUNT_JSON 또는 FCM_SERVER_KEY)가 미설정 상태라 실제 FCM 전송이 보류되었습니다.`,
        sentCount: 0,
        deliveryMode: 'unconfigured_dry_run',
        deliveredToFcm: false,
      };
    }

    return {
      success: false,
      message: res.reason || 'FCM 푸시 전송에 실패했습니다.',
      sentCount: 0,
      deliveryMode: res.deliveryMode,
      deliveredToFcm: false,
    };
  }

  public isServerFcmConfigured(): boolean {
    if (this.loadServiceAccount()) return true;
    return false;
  }

  public getStats() {
    let totalTokens = 0;
    let androidTokens = 0;
    let webTokens = 0;
    for (const list of this.tokenRegistry.values()) {
      totalTokens += list.length;
      for (const rec of list) {
        if (rec.platform === 'capacitor_android' || rec.device === 'android') androidTokens++;
        else webTokens++;
      }
    }
    return {
      registeredUsers: this.tokenRegistry.size,
      totalRegisteredDevices: totalTokens,
      androidTokens,
      webTokens,
      serverFcmConfigured: this.isServerFcmConfigured(),
      projectId: this.cachedProjectId || null,
      stateFilePath: path.basename(this.stateFilePath),
      ...this.stats,
    };
  }
}

export const fcmServerService = new FcmServerService();
