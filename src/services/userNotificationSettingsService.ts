/**
 * User Notification Settings Service (Firestore + Server Engine Sync, Strict UID Isolation)
 *
 * Persists all 8 alert categories, market filters (KR/US/COIN), custom surge/drop %,
 * cooldown, sound, and DND quiet hours per Firebase Auth UID in Firestore
 * (`userNotificationSettings/{uid}`) and synchronizes to the backend alert engine
 * (`/api/fcm/preferences`).
 */

import { db, auth } from './firebase';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { UserNotificationSettings } from '../types';
import { getApiUrl as apiUrl } from '../utils/api';

export const DEFAULT_NOTIFICATION_SETTINGS: UserNotificationSettings = {
  uid: '',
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
  updatedAt: new Date().toISOString(),
};

const LOCAL_STORAGE_PREFIX = 'byeongdol_user_notification_settings_';

class UserNotificationSettingsService {
  private getStorageKey(uid: string): string {
    return `${LOCAL_STORAGE_PREFIX}${uid || 'guest'}`;
  }

  private mergeWithDefaults(uid: string, raw?: Partial<UserNotificationSettings> | null): UserNotificationSettings {
    return {
      ...DEFAULT_NOTIFICATION_SETTINGS,
      ...(raw || {}),
      uid: uid || 'guest',
      markets: {
        kr: raw?.markets?.kr ?? true,
        us: raw?.markets?.us ?? true,
        coin: raw?.markets?.coin ?? true,
      },
      updatedAt: raw?.updatedAt || new Date().toISOString(),
    };
  }

  /**
   * Load user settings strictly scoped to UID (Firestore -> Server -> UID-scoped localStorage)
   */
  async getSettings(uid?: string): Promise<UserNotificationSettings> {
    const targetUid = uid || auth.currentUser?.uid || 'guest';

    // 1. If signed in, load from Firestore (strict UID document)
    if (targetUid && targetUid !== 'guest') {
      try {
        const ref = doc(db, 'userNotificationSettings', targetUid);
        const snap = await getDoc(ref);
        if (snap.exists()) {
          const merged = this.mergeWithDefaults(targetUid, snap.data() as Partial<UserNotificationSettings>);
          this.saveToLocal(targetUid, merged);
          // Sync silently to server alert engine so server always has latest Firestore prefs
          this.syncToServer(targetUid, merged).catch(() => {});
          return merged;
        }
      } catch (err) {
        console.warn('[UserNotificationSettingsService] Firestore load fallback:', err);
      }

      // 2. Fallback to backend server preferences if Firestore doc not yet created
      try {
        const res = await fetch(apiUrl(`/api/fcm/preferences?uid=${encodeURIComponent(targetUid)}`));
        if (res.ok) {
          const serverData = await res.json();
          const merged = this.mergeWithDefaults(targetUid, serverData);
          this.saveToLocal(targetUid, merged);
          return merged;
        }
      } catch {}
    }

    // 3. UID-scoped LocalStorage fallback (never leaks across different UIDs)
    const local = this.loadFromLocal(targetUid);
    if (local) {
      return this.mergeWithDefaults(targetUid, local);
    }

    return this.mergeWithDefaults(targetUid, null);
  }

  /**
   * Save user settings to Firestore, backend alert engine, and UID-scoped localStorage
   */
  async saveSettings(
    settings: Partial<UserNotificationSettings>,
    uid?: string
  ): Promise<UserNotificationSettings> {
    const targetUid = uid || auth.currentUser?.uid || settings.uid || 'guest';
    const now = new Date().toISOString();

    const current = await this.getSettings(targetUid);
    const updated = this.mergeWithDefaults(targetUid, {
      ...current,
      ...settings,
      markets: {
        ...(current.markets || { kr: true, us: true, coin: true }),
        ...(settings.markets || {}),
      },
      uid: targetUid,
      updatedAt: now,
    });

    // 1. Save immediately to UID-scoped localStorage
    this.saveToLocal(targetUid, updated);

    // 2. Save to Firestore if signed in
    if (targetUid && targetUid !== 'guest' && auth.currentUser?.uid === targetUid) {
      try {
        const ref = doc(db, 'userNotificationSettings', targetUid);
        await setDoc(ref, updated, { merge: true });
      } catch (err) {
        console.warn('[UserNotificationSettingsService] Firestore save warning:', err);
      }
    }

    // 3. Sync to backend server alert engine (persisted across PM2 restarts)
    if (targetUid && targetUid !== 'guest') {
      await this.syncToServer(targetUid, updated).catch(err => {
        console.warn('[UserNotificationSettingsService] Server sync warning:', err);
      });
    }

    return updated;
  }

  private async syncToServer(uid: string, settings: UserNotificationSettings): Promise<void> {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    try {
      const idToken = await auth.currentUser?.getIdToken?.();
      if (idToken) headers['Authorization'] = `Bearer ${idToken}`;
    } catch {}

    await fetch(apiUrl('/api/fcm/preferences'), {
      method: 'POST',
      headers,
      body: JSON.stringify({ ...settings, uid }),
    });
  }

  private saveToLocal(uid: string, settings: UserNotificationSettings): void {
    if (typeof window === 'undefined') return;
    try {
      localStorage.setItem(this.getStorageKey(uid), JSON.stringify(settings));
    } catch {}
  }

  private loadFromLocal(uid: string): Partial<UserNotificationSettings> | null {
    if (typeof window === 'undefined') return null;
    try {
      const raw = localStorage.getItem(this.getStorageKey(uid));
      if (raw) return JSON.parse(raw);
    } catch {}
    return null;
  }
}

export const userNotificationSettingsService = new UserNotificationSettingsService();
