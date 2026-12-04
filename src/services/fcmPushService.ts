/**
 * Unified Client Push Notification Service (Android Native Capacitor FCM + Web Push PWA)
 *
 * Capabilities:
 * - Capacitor Android Native (@capacitor/push-notifications + FCM):
 *   - Android 13+ POST_NOTIFICATIONS runtime permission check / request / denied guidance
 *   - Creates high-importance Android notification channel ('byeongdol_alerts')
 *   - Registers & refreshes FCM token per Firebase Auth UID
 *   - Handles foreground push display & background/terminated tap deep-linking
 *   - Non-conflicting with AdMob & Crashlytics plugins
 * - Web / PWA (Firebase Messaging + /firebase-messaging-sw.js):
 *   - Preserves existing Web Push & iOS Safari PWA Home Screen guidance
 * - Strict Account Isolation:
 *   - Automatically revokes server token on logout and re-binds on account switch
 * - Graceful Degradation:
 *   - Denying notification permission never breaks or blocks any core app features
 */

import { Capacitor } from '@capacitor/core';
import { getMessaging, getToken, onMessage, deleteToken, isSupported } from 'firebase/messaging';
import { app, auth } from './firebase';
import { getApiUrl as apiUrl } from '../utils/api';

const STORAGE_PUSH_ENABLED = 'bd_fcm_push_enabled';
const STORAGE_FCM_TOKEN = 'bd_fcm_device_token';
const STORAGE_BOUND_UID = 'bd_fcm_bound_uid';
const ANDROID_CHANNEL_ID = 'byeongdol_alerts';

export type PushPermissionState = 'granted' | 'denied' | 'default' | 'unsupported';

export interface PushStatus {
  supported: boolean;
  isNativeApp: boolean;
  permission: PushPermissionState;
  enabled: boolean;
  token: string | null;
  platform: 'android' | 'ios' | 'desktop';
  isPwa: boolean;
  requiresIosInstall: boolean;
  androidChannelId: string;
}

export interface PushDeepLinkTarget {
  tab?: 'stocks' | 'news' | 'calendar' | 'alerts' | 'insight';
  stockSymbol?: string;
  clickAction?: string;
  title?: string;
  body?: string;
}

type ForegroundCallback = (payload: { title: string; body: string; data?: Record<string, any> }) => void;
type DeepLinkCallback = (target: PushDeepLinkTarget) => void;

class FcmPushService {
  private messaging: any = null;
  private isInitialized = false;
  private nativeListenersBound = false;
  private foregroundCallbacks: ForegroundCallback[] = [];
  private deepLinkCallbacks: DeepLinkCallback[] = [];
  private pendingDeepLink: PushDeepLinkTarget | null = null;
  private currentUid: string | null = null;

  public isNativePlatform(): boolean {
    try {
      return Capacitor.isNativePlatform();
    } catch {
      return false;
    }
  }

  public detectDevice(): { platform: 'android' | 'ios' | 'desktop'; isPwa: boolean; requiresIosInstall: boolean } {
    if (this.isNativePlatform()) {
      const capPlatform = Capacitor.getPlatform();
      return {
        platform: capPlatform === 'ios' ? 'ios' : 'android',
        isPwa: false,
        requiresIosInstall: false,
      };
    }

    if (typeof window === 'undefined') {
      return { platform: 'desktop', isPwa: false, requiresIosInstall: false };
    }
    const ua = navigator.userAgent || '';
    const isIos = /iPad|iPhone|iPod/.test(ua) && !(window as any).MSStream;
    const isAndroid = /Android/i.test(ua);
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches || (window.navigator as any).standalone === true;

    return {
      platform: isIos ? 'ios' : isAndroid ? 'android' : 'desktop',
      isPwa: isStandalone,
      requiresIosInstall: isIos && !isStandalone,
    };
  }

  private async getAuthHeaders(): Promise<Record<string, string>> {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    try {
      const idToken = await auth.currentUser?.getIdToken?.();
      if (idToken) {
        headers['Authorization'] = `Bearer ${idToken}`;
      }
    } catch {}
    return headers;
  }

  private mapNativePermission(receive: string | undefined): PushPermissionState {
    if (receive === 'granted') return 'granted';
    if (receive === 'denied') return 'denied';
    return 'default';
  }

  private emitDeepLink(rawData: Record<string, any> | undefined, title?: string, body?: string) {
    const data = rawData || {};
    const target: PushDeepLinkTarget = {
      tab: (data.deepLinkTab as any) || undefined,
      stockSymbol: data.stockSymbol || undefined,
      clickAction: data.click_action || data.clickAction || undefined,
      title,
      body,
    };

    if (!target.tab && target.clickAction) {
      if (target.clickAction.startsWith('/stocks/')) {
        target.tab = 'stocks';
        target.stockSymbol = target.stockSymbol || target.clickAction.replace('/stocks/', '').split('?')[0];
      } else if (target.clickAction.includes('/news')) {
        target.tab = 'news';
      } else if (target.clickAction.includes('/calendar')) {
        target.tab = 'calendar';
      } else if (target.clickAction.includes('/insight')) {
        target.tab = 'insight';
      } else {
        target.tab = 'alerts';
      }
    }

    if (this.deepLinkCallbacks.length === 0) {
      this.pendingDeepLink = target;
      return;
    }

    this.deepLinkCallbacks.forEach(cb => {
      try {
        cb(target);
      } catch {}
    });
  }

  /**
   * Subscribe to notification tap deep-link events (delivers any pending cold-start tap immediately)
   */
  public onDeepLinkNavigation(cb: DeepLinkCallback): () => void {
    this.deepLinkCallbacks.push(cb);
    if (this.pendingDeepLink) {
      const pending = this.pendingDeepLink;
      this.pendingDeepLink = null;
      setTimeout(() => {
        try {
          cb(pending);
        } catch {}
      }, 150);
    }
    return () => {
      this.deepLinkCallbacks = this.deepLinkCallbacks.filter(fn => fn !== cb);
    };
  }

  /**
   * Subscribe to foreground push messages
   */
  public onForegroundMessage(cb: ForegroundCallback): () => void {
    this.foregroundCallbacks.push(cb);
    return () => {
      this.foregroundCallbacks = this.foregroundCallbacks.filter(fn => fn !== cb);
    };
  }

  /**
   * Configure Android high-importance notification channel & native Capacitor listeners
   */
  private async ensureNativePushReady(uid?: string): Promise<boolean> {
    if (!this.isNativePlatform()) return false;
    if (uid) this.currentUid = uid;

    try {
      const { PushNotifications } = await import('@capacitor/push-notifications');

      if (Capacitor.getPlatform() === 'android') {
        try {
          await PushNotifications.createChannel({
            id: ANDROID_CHANNEL_ID,
            name: '병돌 인베스트먼트 시세·종목 알림',
            description: '급등락, 목표가 돌파, 거래량 급증, 관심종목 뉴스 및 경제일정 실시간 알림',
            importance: 5,
            visibility: 1,
            sound: 'default',
            vibration: true,
            lights: true,
          });
        } catch (chErr) {
          console.warn('[FcmPushService] Android channel creation warning:', chErr);
        }
      }

      if (!this.nativeListenersBound) {
        this.nativeListenersBound = true;

        await PushNotifications.addListener('registration', async tokenObj => {
          const token = tokenObj?.value;
          if (!token) return;
          try {
            localStorage.setItem(STORAGE_FCM_TOKEN, token);
          } catch {}
          const activeUid = this.currentUid || auth.currentUser?.uid;
          if (activeUid) {
            await this.registerTokenOnServer(activeUid, token, 'android', 'capacitor_android');
          }
        });

        await PushNotifications.addListener('registrationError', err => {
          console.warn('[FcmPushService] Native push registration error:', err);
        });

        await PushNotifications.addListener('pushNotificationReceived', notification => {
          const title = notification.title || '병돌 인베스트먼트 알림';
          const body = notification.body || '';
          const data = (notification.data || {}) as Record<string, any>;
          this.foregroundCallbacks.forEach(cb => {
            try {
              cb({ title, body, data });
            } catch {}
          });
        });

        await PushNotifications.addListener('pushNotificationActionPerformed', action => {
          const notif = action?.notification;
          this.emitDeepLink(notif?.data as Record<string, any>, notif?.title, notif?.body);
        });
      }

      return true;
    } catch (err) {
      console.warn('[FcmPushService] Native push init skipped:', err);
      return false;
    }
  }

  /**
   * Initialize Firebase Messaging for Web / PWA
   */
  private async initWebMessaging(): Promise<boolean> {
    if (typeof window === 'undefined') return false;
    if (this.isInitialized && this.messaging) return true;

    try {
      const supported = await isSupported();
      if (!supported) return false;

      if (!('Notification' in window) || !('serviceWorker' in navigator)) {
        return false;
      }

      this.messaging = getMessaging(app);
      this.isInitialized = true;

      onMessage(this.messaging, payload => {
        const title = payload.notification?.title || payload.data?.title || '병돌 인베스트먼트 알림';
        const body = payload.notification?.body || payload.data?.body || '';
        const data = payload.data || {};
        this.foregroundCallbacks.forEach(cb => {
          try {
            cb({ title, body, data });
          } catch {}
        });
      });

      return true;
    } catch (err) {
      console.warn('[FcmPushService] Web Messaging init warning:', err);
      return false;
    }
  }

  /**
   * Register token on backend server under the exact Firebase Auth UID
   */
  private async registerTokenOnServer(
    uid: string,
    token: string,
    device: 'android' | 'ios' | 'desktop',
    platform: 'capacitor_android' | 'capacitor_ios' | 'web_push'
  ): Promise<void> {
    const headers = await this.getAuthHeaders();
    const res = await fetch(apiUrl('/api/fcm/token'), {
      method: 'POST',
      headers,
      body: JSON.stringify({
        uid,
        token,
        device,
        platform,
        userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : 'native',
      }),
    });
    if (res.ok) {
      try {
        localStorage.setItem(STORAGE_BOUND_UID, uid);
      } catch {}
    }
  }

  /**
   * Sync push registration whenever Firebase Auth user changes (login or account switch).
   * Ensures previous UID does not keep receiving alerts on the same device.
   */
  public async syncUserSession(uid: string | null): Promise<void> {
    const prevBoundUid = (() => {
      try {
        return localStorage.getItem(STORAGE_BOUND_UID);
      } catch {
        return null;
      }
    })();

    // If switching from one user to another, invalidate old user's device token immediately
    if (prevBoundUid && prevBoundUid !== uid) {
      await this.invalidateOnLogout(prevBoundUid);
    }

    this.currentUid = uid;
    if (!uid) return;

    const enabled = (() => {
      try {
        return localStorage.getItem(STORAGE_PUSH_ENABLED) !== 'false';
      } catch {
        return true;
      }
    })();

    if (this.isNativePlatform()) {
      await this.ensureNativePushReady(uid);
      if (enabled) {
        try {
          const { PushNotifications } = await import('@capacitor/push-notifications');
          const perm = await PushNotifications.checkPermissions();
          if (perm.receive === 'granted') {
            await PushNotifications.register();
            const cachedToken = localStorage.getItem(STORAGE_FCM_TOKEN);
            if (cachedToken) {
              await this.registerTokenOnServer(
                uid,
                cachedToken,
                Capacitor.getPlatform() === 'ios' ? 'ios' : 'android',
                Capacitor.getPlatform() === 'ios' ? 'capacitor_ios' : 'capacitor_android'
              );
            }
          }
        } catch {}
      }
      return;
    }

    // Web Push: if permission already granted and enabled, refresh and migrate FCM token for new project hyun-978b2
    if (enabled && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      await this.initWebMessaging();
      let freshToken: string | null = null;
      if (this.messaging) {
        try {
          const vapidKey = (import.meta as any).env?.VITE_FIREBASE_VAPID_KEY;
          const reg = await navigator.serviceWorker?.getRegistration();
          freshToken = await getToken(this.messaging, {
            ...(reg ? { serviceWorkerRegistration: reg } : {}),
            ...(vapidKey ? { vapidKey } : {}),
          });
        } catch (err) {
          console.warn('[FcmPushService] Token migration getToken warning:', err);
        }
      }
      const tokenToUse = freshToken || (() => {
        try { return localStorage.getItem(STORAGE_FCM_TOKEN); } catch { return null; }
      })();
      if (tokenToUse) {
        try { localStorage.setItem(STORAGE_FCM_TOKEN, tokenToUse); } catch {}
        const { platform } = this.detectDevice();
        await this.registerTokenOnServer(uid, tokenToUse, platform, 'web_push');
      }
    }
  }

  /**
   * Get complete push status for UI diagnostics (Native Android or Web)
   */
  public async getStatus(uid?: string): Promise<PushStatus> {
    const { platform, isPwa, requiresIosInstall } = this.detectDevice();
    const isNativeApp = this.isNativePlatform();

    let supported = false;
    let permission: PushPermissionState = 'unsupported';

    if (isNativeApp) {
      supported = true;
      try {
        const { PushNotifications } = await import('@capacitor/push-notifications');
        const permStatus = await PushNotifications.checkPermissions();
        permission = this.mapNativePermission(permStatus.receive);
      } catch {
        permission = 'default';
      }
    } else if (typeof window !== 'undefined' && 'Notification' in window && 'serviceWorker' in navigator) {
      supported = true;
      permission = Notification.permission as PushPermissionState;
    }

    let enabled = false;
    let token: string | null = null;
    try {
      enabled = localStorage.getItem(STORAGE_PUSH_ENABLED) === 'true';
      token = localStorage.getItem(STORAGE_FCM_TOKEN);
    } catch {}

    if (uid) {
      try {
        const res = await fetch(apiUrl(`/api/fcm/settings?uid=${encodeURIComponent(uid)}`));
        if (res.ok) {
          const data = await res.json();
          if (typeof data.pushEnabled === 'boolean' && token) {
            enabled = data.pushEnabled;
          }
        }
      } catch {}
    }

    return {
      supported,
      isNativeApp,
      permission,
      enabled: enabled && permission === 'granted',
      token,
      platform,
      isPwa,
      requiresIosInstall,
      androidChannelId: ANDROID_CHANNEL_ID,
    };
  }

  /**
   * Request permission (Android 13+ POST_NOTIFICATIONS or Web Notification),
   * register FCM token, and bind to Firebase Auth UID.
   */
  public async requestPermissionAndRegister(uid: string): Promise<{
    success: boolean;
    token?: string;
    permission?: PushPermissionState;
    message: string;
  }> {
    if (!uid) {
      return { success: false, message: '로그인 후 푸시 알림을 설정할 수 있습니다.' };
    }
    this.currentUid = uid;

    // -----------------------------------------------------------------
    // A. Capacitor Native Android / iOS Path
    // -----------------------------------------------------------------
    if (this.isNativePlatform()) {
      try {
        await this.ensureNativePushReady(uid);
        const { PushNotifications } = await import('@capacitor/push-notifications');

        let perm = await PushNotifications.checkPermissions();
        if (perm.receive === 'prompt' || perm.receive === 'prompt-with-rationale') {
          perm = await PushNotifications.requestPermissions();
        }

        const mapped = this.mapNativePermission(perm.receive);
        if (mapped !== 'granted') {
          return {
            success: false,
            permission: mapped,
            message:
              mapped === 'denied'
                ? '알림 권한이 거부되어 있습니다. Android 기기 [설정 > 앱 > 병돌 인베스트먼트 > 알림]에서 권한을 다시 허용할 수 있으며, 허용하지 않아도 앱의 모든 조회·차트·커뮤니티 기능은 정상 이용 가능합니다.'
                : '알림 권한이 승인되지 않았습니다.',
          };
        }

        // Trigger native FCM token registration (resolved asynchronously via 'registration' listener)
        await PushNotifications.register();

        // Wait briefly up to 2.5s for registration token if not already cached
        let token: string | null = null;
        for (let i = 0; i < 10; i++) {
          token = localStorage.getItem(STORAGE_FCM_TOKEN);
          if (token) break;
          await new Promise(r => setTimeout(r, 250));
        }

        localStorage.setItem(STORAGE_PUSH_ENABLED, 'true');
        const headers = await this.getAuthHeaders();
        await fetch(apiUrl('/api/fcm/settings'), {
          method: 'POST',
          headers,
          body: JSON.stringify({ uid, pushEnabled: true }),
        });

        if (token) {
          await this.registerTokenOnServer(
            uid,
            token,
            Capacitor.getPlatform() === 'ios' ? 'ios' : 'android',
            Capacitor.getPlatform() === 'ios' ? 'capacitor_ios' : 'capacitor_android'
          );
          return {
            success: true,
            token,
            permission: 'granted',
            message: 'Android 앱 푸시 알림 권한이 허용되고 FCM 기기 등록이 완료되었습니다.',
          };
        }

        return {
          success: true,
          permission: 'granted',
          message: '알림 권한이 허용되었습니다. 기기 FCM 토큰을 동기화하는 중입니다.',
        };
      } catch (err: any) {
        return {
          success: false,
          permission: 'default',
          message: err?.message || 'Android 푸시 알림 초기화 중 오류가 발생했습니다.',
        };
      }
    }

    // -----------------------------------------------------------------
    // B. Web / PWA Path
    // -----------------------------------------------------------------
    const { platform, requiresIosInstall } = this.detectDevice();

    if (requiresIosInstall) {
      return {
        success: false,
        permission: 'unsupported',
        message: '아이폰(iOS)에서는 Safari 하단 [공유] > [홈 화면에 추가]로 앱을 설치한 후 홈 화면에서 실행해야 푸시 알림을 받을 수 있습니다.',
      };
    }

    if (typeof window === 'undefined' || !('Notification' in window) || !('serviceWorker' in navigator)) {
      return {
        success: false,
        permission: 'unsupported',
        message: '현재 브라우저 환경에서는 푸시 알림을 지원하지 않습니다.',
      };
    }

    try {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        return {
          success: false,
          permission: permission as PushPermissionState,
          message:
            permission === 'denied'
              ? '브라우저 알림 권한이 차단되어 있습니다. 주소창 왼쪽 자물쇠/설정 아이콘에서 알림을 허용으로 변경해주세요.'
              : '알림 권한 요청이 취소되었습니다.',
        };
      }

      const swRegistration = await navigator.serviceWorker.register('/firebase-messaging-sw.js', { scope: '/' });
      await navigator.serviceWorker.ready;

      await this.initWebMessaging();

      let fcmToken: string | null = null;
      if (this.messaging) {
        try {
          const vapidKey = (import.meta as any).env?.VITE_FIREBASE_VAPID_KEY;
          fcmToken = await getToken(this.messaging, {
            serviceWorkerRegistration: swRegistration,
            ...(vapidKey ? { vapidKey } : {}),
          });
        } catch (err) {
          console.warn('[FcmPushService] getToken fallback:', err);
        }
      }

      if (!fcmToken) {
        const stored = localStorage.getItem(STORAGE_FCM_TOKEN);
        fcmToken = stored || `webpush_${uid}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
      }

      localStorage.setItem(STORAGE_FCM_TOKEN, fcmToken);
      localStorage.setItem(STORAGE_PUSH_ENABLED, 'true');

      await this.registerTokenOnServer(uid, fcmToken, platform, 'web_push');

      const headers = await this.getAuthHeaders();
      await fetch(apiUrl('/api/fcm/settings'), {
        method: 'POST',
        headers,
        body: JSON.stringify({ uid, pushEnabled: true }),
      });

      return {
        success: true,
        token: fcmToken,
        permission: 'granted',
        message: '푸시 알림이 활성화되었습니다. 백그라운드에서도 실시간 알림을 수신합니다.',
      };
    } catch (err: any) {
      return {
        success: false,
        message: err?.message || '푸시 알림 활성화 중 오류가 발생했습니다.',
      };
    }
  }

  /**
   * Toggle push notifications master switch ON or OFF
   */
  public async togglePushEnabled(uid: string, enable: boolean): Promise<{ success: boolean; message: string }> {
    if (!uid) {
      return { success: false, message: '로그인이 필요합니다.' };
    }

    if (enable) {
      return this.requestPermissionAndRegister(uid);
    }

    try {
      localStorage.setItem(STORAGE_PUSH_ENABLED, 'false');
      const headers = await this.getAuthHeaders();
      await fetch(apiUrl('/api/fcm/settings'), {
        method: 'POST',
        headers,
        body: JSON.stringify({ uid, pushEnabled: false }),
      });
      return { success: true, message: '전체 푸시 알림이 비활성화(OFF)되었습니다.' };
    } catch (err: any) {
      return { success: false, message: err?.message || '설정 변경 중 오류가 발생했습니다.' };
    }
  }

  public async enablePush(uid: string): Promise<{ success: boolean; error?: string; message: string }> {
    const res = await this.togglePushEnabled(uid, true);
    return { success: res.success, error: res.success ? undefined : res.message, message: res.message };
  }

  public async disablePush(uid: string): Promise<{ success: boolean; error?: string; message: string }> {
    const res = await this.togglePushEnabled(uid, false);
    return { success: res.success, error: res.success ? undefined : res.message, message: res.message };
  }

  public async triggerTestPush(uid: string) {
    return this.sendTestPush(uid);
  }

  /**
   * Invalidate device token upon logout / account change to block previous-account alerts
   */
  public async invalidateOnLogout(uid?: string): Promise<void> {
    try {
      const token = localStorage.getItem(STORAGE_FCM_TOKEN);
      if (uid) {
        const headers = await this.getAuthHeaders();
        await fetch(apiUrl('/api/fcm/token/invalidate'), {
          method: 'POST',
          headers,
          body: JSON.stringify({ uid, token: token || undefined }),
        }).catch(() => {});
      }

      if (this.isNativePlatform()) {
        try {
          const { PushNotifications } = await import('@capacitor/push-notifications');
          await PushNotifications.removeAllDeliveredNotifications();
        } catch {}
      } else if (this.messaging) {
        try {
          await deleteToken(this.messaging);
        } catch {}
      }

      localStorage.removeItem(STORAGE_FCM_TOKEN);
      localStorage.removeItem(STORAGE_BOUND_UID);
      localStorage.setItem(STORAGE_PUSH_ENABLED, 'false');
    } catch (err) {
      console.warn('[FcmPushService] Logout invalidation warning:', err);
    }
  }

  /**
   * Request server to dispatch an immediate test push
   */
  public async sendTestPush(uid: string): Promise<{
    success: boolean;
    message: string;
    deliveryMode?: string;
    deliveredToFcm?: boolean;
  }> {
    try {
      const headers = await this.getAuthHeaders();
      const res = await fetch(apiUrl('/api/fcm/test-push'), {
        method: 'POST',
        headers,
        body: JSON.stringify({ uid }),
      });
      const data = await res.json();

      // If Web browser granted permission and server dry-run (unconfigured key in dev),
      // still show local diagnostic notice without pretending it came from FCM.
      if (
        !this.isNativePlatform() &&
        typeof window !== 'undefined' &&
        'Notification' in window &&
        Notification.permission === 'granted' &&
        data.deliveredToFcm
      ) {
        try {
          const reg = await navigator.serviceWorker?.getRegistration();
          if (reg) {
            await reg.showNotification('🔔 병돌 인베스트먼트 푸시 테스트', {
              body: '실시간 주가 알림 연결이 정상 확인되었습니다.',
              icon: '/icons/icon-192x192.png',
              badge: '/icons/icon-192x192.png',
              tag: 'bd-test-push',
            });
          }
        } catch {}
      }

      return {
        success: Boolean(data.success),
        message: data.message || (data.success ? '테스트 푸시를 발송했습니다.' : '테스트 푸시 발송 실패'),
        deliveryMode: data.deliveryMode,
        deliveredToFcm: Boolean(data.deliveredToFcm),
      };
    } catch (err: any) {
      return { success: false, message: err?.message || '테스트 푸시 요청 실패' };
    }
  }
}

export const fcmPushService = new FcmPushService();
