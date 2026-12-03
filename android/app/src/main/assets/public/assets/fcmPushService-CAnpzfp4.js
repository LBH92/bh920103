const __vite__mapDeps=(i,m=__vite__mapDeps,d=(m.f||(m.f=["assets/esm-BuuZdqGO.js","assets/dist-DItgYJMn.js"])))=>i.map(i=>d[i]);
import { n as __exportAll } from "./rolldown-runtime-DC62tzP2.js";
import { a as onMessage, i as isWindowSupported, n as getMessagingInWindow, r as getToken, t as deleteToken } from "./vendor-firebase-Dm4AYEor.js";
import { n as app, r as auth } from "./firebase-fxPuKVc_.js";
import { t as Capacitor } from "./dist-DItgYJMn.js";
import { t as __vitePreload } from "./preload-helper-CWTytNQo.js";
//#region src/utils/api.ts
/**
* Returns full API URL for a given path.
* In native Capacitor container or when VITE_API_BASE_URL is set,
* prepends the HTTPS backend base URL.
*/
var getApiUrl = (path) => {
	if (typeof window !== "undefined" && Capacitor?.isNativePlatform?.()) return `${"https://ais-dev-kocqdv6eyo4m676x7o5jyl-674682744139.asia-east1.run.app".replace(/\/+$/, "")}${path.startsWith("/") ? path : `/${path}`}`;
	return path;
};
/**
* Installs fetch interceptor for native mobile containers (Android APK / iOS)
* to automatically route relative '/api/' calls to the production backend.
* In web / iframe preview environments, this is safely skipped to avoid touching read-only window properties.
*/
/**
* Safe fetch wrapper that validates content-type before parsing JSON.
*/
var safeFetchJson = async (input, init) => {
	const response = await fetch(input, init);
	if (!response.ok) {
		const errorBody = await response.text().catch(() => "");
		throw new Error(`API Error: ${response.status} for ${input} - ${errorBody.substring(0, 100)}`);
	}
	const contentType = response.headers.get("content-type");
	if (!contentType || !contentType.includes("application/json")) {
		const body = await response.text().catch(() => "");
		console.error(`[API] Expected JSON for ${input} but got ${contentType} (Status: ${response.status}): ${body.substring(0, 100)}`);
		throw new Error(`API Error: Expected JSON response for ${input} but received ${contentType} (Status: ${response.status})`);
	}
	return await response.json();
};
var setupApiInterceptor = () => {
	if (typeof window === "undefined") return;
	try {
		if (!Capacitor?.isNativePlatform?.()) return;
	} catch {
		return;
	}
	try {
		const originalFetch = window.fetch.bind(window);
		const customFetch = async (input, init) => {
			const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
			const isSearchApi = url.includes("/api/stocks/search");
			if (isSearchApi) console.log(`[Diagnostic] Outgoing Search Request: ${url}`, init);
			const response = await (async () => {
				if (typeof input === "string" && input.startsWith("/api/")) return originalFetch(getApiUrl(input), init);
				if (input instanceof URL && input.pathname.startsWith("/api/")) return originalFetch(getApiUrl(input.pathname + input.search), init);
				return originalFetch(input, init);
			})();
			if (isSearchApi) response.clone().json().then((data) => {
				console.log(`[Diagnostic] Incoming Search Response: ${url}`, {
					status: response.status,
					data
				});
			}).catch((err) => {
				console.log(`[Diagnostic] Incoming Search Response Parse Error: ${url}`, {
					status: response.status,
					err
				});
			});
			return response;
		};
		try {
			window.fetch = customFetch;
		} catch {
			try {
				Object.defineProperty(window, "fetch", {
					value: customFetch,
					writable: true,
					configurable: true
				});
			} catch {}
		}
	} catch (err) {
		console.warn("[api] Failed to setup native API interceptor:", err);
	}
};
//#endregion
//#region src/services/fcmPushService.ts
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
var fcmPushService_exports = /* @__PURE__ */ __exportAll({ fcmPushService: () => fcmPushService });
var STORAGE_PUSH_ENABLED = "bd_fcm_push_enabled";
var STORAGE_FCM_TOKEN = "bd_fcm_device_token";
var STORAGE_BOUND_UID = "bd_fcm_bound_uid";
var ANDROID_CHANNEL_ID = "byeongdol_alerts";
var FcmPushService = class {
	constructor() {
		this.messaging = null;
		this.isInitialized = false;
		this.nativeListenersBound = false;
		this.foregroundCallbacks = [];
		this.deepLinkCallbacks = [];
		this.pendingDeepLink = null;
		this.currentUid = null;
	}
	isNativePlatform() {
		try {
			return Capacitor.isNativePlatform();
		} catch {
			return false;
		}
	}
	detectDevice() {
		if (this.isNativePlatform()) return {
			platform: Capacitor.getPlatform() === "ios" ? "ios" : "android",
			isPwa: false,
			requiresIosInstall: false
		};
		if (typeof window === "undefined") return {
			platform: "desktop",
			isPwa: false,
			requiresIosInstall: false
		};
		const ua = navigator.userAgent || "";
		const isIos = /iPad|iPhone|iPod/.test(ua) && !window.MSStream;
		const isAndroid = /Android/i.test(ua);
		const isStandalone = window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
		return {
			platform: isIos ? "ios" : isAndroid ? "android" : "desktop",
			isPwa: isStandalone,
			requiresIosInstall: isIos && !isStandalone
		};
	}
	async getAuthHeaders() {
		const headers = { "Content-Type": "application/json" };
		try {
			const idToken = await auth.currentUser?.getIdToken?.();
			if (idToken) headers["Authorization"] = `Bearer ${idToken}`;
		} catch {}
		return headers;
	}
	mapNativePermission(receive) {
		if (receive === "granted") return "granted";
		if (receive === "denied") return "denied";
		return "default";
	}
	emitDeepLink(rawData, title, body) {
		const data = rawData || {};
		const target = {
			tab: data.deepLinkTab || void 0,
			stockSymbol: data.stockSymbol || void 0,
			clickAction: data.click_action || data.clickAction || void 0,
			title,
			body
		};
		if (!target.tab && target.clickAction) {
			if (target.clickAction.startsWith("/stocks/")) {
				target.tab = "stocks";
				target.stockSymbol = target.stockSymbol || target.clickAction.replace("/stocks/", "").split("?")[0];
			} else if (target.clickAction.includes("/news")) target.tab = "news";
			else if (target.clickAction.includes("/calendar")) target.tab = "calendar";
			else if (target.clickAction.includes("/insight")) target.tab = "insight";
			else target.tab = "alerts";
		}
		if (this.deepLinkCallbacks.length === 0) {
			this.pendingDeepLink = target;
			return;
		}
		this.deepLinkCallbacks.forEach((cb) => {
			try {
				cb(target);
			} catch {}
		});
	}
	/**
	* Subscribe to notification tap deep-link events (delivers any pending cold-start tap immediately)
	*/
	onDeepLinkNavigation(cb) {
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
			this.deepLinkCallbacks = this.deepLinkCallbacks.filter((fn) => fn !== cb);
		};
	}
	/**
	* Subscribe to foreground push messages
	*/
	onForegroundMessage(cb) {
		this.foregroundCallbacks.push(cb);
		return () => {
			this.foregroundCallbacks = this.foregroundCallbacks.filter((fn) => fn !== cb);
		};
	}
	/**
	* Configure Android high-importance notification channel & native Capacitor listeners
	*/
	async ensureNativePushReady(uid) {
		if (!this.isNativePlatform()) return false;
		if (uid) this.currentUid = uid;
		try {
			const { PushNotifications } = await __vitePreload(async () => {
				const { PushNotifications } = await import("./esm-BuuZdqGO.js");
				return { PushNotifications };
			}, __vite__mapDeps([0,1]));
			if (Capacitor.getPlatform() === "android") try {
				await PushNotifications.createChannel({
					id: ANDROID_CHANNEL_ID,
					name: "병돌 인베스트먼트 시세·종목 알림",
					description: "급등락, 목표가 돌파, 거래량 급증, 관심종목 뉴스 및 경제일정 실시간 알림",
					importance: 5,
					visibility: 1,
					sound: "default",
					vibration: true,
					lights: true
				});
			} catch (chErr) {
				console.warn("[FcmPushService] Android channel creation warning:", chErr);
			}
			if (!this.nativeListenersBound) {
				this.nativeListenersBound = true;
				await PushNotifications.addListener("registration", async (tokenObj) => {
					const token = tokenObj?.value;
					if (!token) return;
					try {
						localStorage.setItem(STORAGE_FCM_TOKEN, token);
					} catch {}
					const activeUid = this.currentUid || auth.currentUser?.uid;
					if (activeUid) await this.registerTokenOnServer(activeUid, token, "android", "capacitor_android");
				});
				await PushNotifications.addListener("registrationError", (err) => {
					console.warn("[FcmPushService] Native push registration error:", err);
				});
				await PushNotifications.addListener("pushNotificationReceived", (notification) => {
					const title = notification.title || "병돌 인베스트먼트 알림";
					const body = notification.body || "";
					const data = notification.data || {};
					this.foregroundCallbacks.forEach((cb) => {
						try {
							cb({
								title,
								body,
								data
							});
						} catch {}
					});
				});
				await PushNotifications.addListener("pushNotificationActionPerformed", (action) => {
					const notif = action?.notification;
					this.emitDeepLink(notif?.data, notif?.title, notif?.body);
				});
			}
			return true;
		} catch (err) {
			console.warn("[FcmPushService] Native push init skipped:", err);
			return false;
		}
	}
	/**
	* Initialize Firebase Messaging for Web / PWA
	*/
	async initWebMessaging() {
		if (typeof window === "undefined") return false;
		if (this.isInitialized && this.messaging) return true;
		try {
			if (!await isWindowSupported()) return false;
			if (!("Notification" in window) || !("serviceWorker" in navigator)) return false;
			this.messaging = getMessagingInWindow(app);
			this.isInitialized = true;
			onMessage(this.messaging, (payload) => {
				const title = payload.notification?.title || payload.data?.title || "병돌 인베스트먼트 알림";
				const body = payload.notification?.body || payload.data?.body || "";
				const data = payload.data || {};
				this.foregroundCallbacks.forEach((cb) => {
					try {
						cb({
							title,
							body,
							data
						});
					} catch {}
				});
			});
			return true;
		} catch (err) {
			console.warn("[FcmPushService] Web Messaging init warning:", err);
			return false;
		}
	}
	/**
	* Register token on backend server under the exact Firebase Auth UID
	*/
	async registerTokenOnServer(uid, token, device, platform) {
		const headers = await this.getAuthHeaders();
		if ((await fetch(getApiUrl("/api/fcm/token"), {
			method: "POST",
			headers,
			body: JSON.stringify({
				uid,
				token,
				device,
				platform,
				userAgent: typeof navigator !== "undefined" ? navigator.userAgent : "native"
			})
		})).ok) try {
			localStorage.setItem(STORAGE_BOUND_UID, uid);
		} catch {}
	}
	/**
	* Sync push registration whenever Firebase Auth user changes (login or account switch).
	* Ensures previous UID does not keep receiving alerts on the same device.
	*/
	async syncUserSession(uid) {
		const prevBoundUid = (() => {
			try {
				return localStorage.getItem(STORAGE_BOUND_UID);
			} catch {
				return null;
			}
		})();
		if (prevBoundUid && prevBoundUid !== uid) await this.invalidateOnLogout(prevBoundUid);
		this.currentUid = uid;
		if (!uid) return;
		const enabled = (() => {
			try {
				return localStorage.getItem(STORAGE_PUSH_ENABLED) !== "false";
			} catch {
				return true;
			}
		})();
		if (this.isNativePlatform()) {
			await this.ensureNativePushReady(uid);
			if (enabled) try {
				const { PushNotifications } = await __vitePreload(async () => {
					const { PushNotifications } = await import("./esm-BuuZdqGO.js");
					return { PushNotifications };
				}, __vite__mapDeps([0,1]));
				if ((await PushNotifications.checkPermissions()).receive === "granted") {
					await PushNotifications.register();
					const cachedToken = localStorage.getItem(STORAGE_FCM_TOKEN);
					if (cachedToken) await this.registerTokenOnServer(uid, cachedToken, Capacitor.getPlatform() === "ios" ? "ios" : "android", Capacitor.getPlatform() === "ios" ? "capacitor_ios" : "capacitor_android");
				}
			} catch {}
			return;
		}
		if (enabled && typeof Notification !== "undefined" && Notification.permission === "granted") {
			await this.initWebMessaging();
			const cachedToken = (() => {
				try {
					return localStorage.getItem(STORAGE_FCM_TOKEN);
				} catch {
					return null;
				}
			})();
			if (cachedToken) {
				const { platform } = this.detectDevice();
				await this.registerTokenOnServer(uid, cachedToken, platform, "web_push");
			}
		}
	}
	/**
	* Get complete push status for UI diagnostics (Native Android or Web)
	*/
	async getStatus(uid) {
		const { platform, isPwa, requiresIosInstall } = this.detectDevice();
		const isNativeApp = this.isNativePlatform();
		let supported = false;
		let permission = "unsupported";
		if (isNativeApp) {
			supported = true;
			try {
				const { PushNotifications } = await __vitePreload(async () => {
					const { PushNotifications } = await import("./esm-BuuZdqGO.js");
					return { PushNotifications };
				}, __vite__mapDeps([0,1]));
				const permStatus = await PushNotifications.checkPermissions();
				permission = this.mapNativePermission(permStatus.receive);
			} catch {
				permission = "default";
			}
		} else if (typeof window !== "undefined" && "Notification" in window && "serviceWorker" in navigator) {
			supported = true;
			permission = Notification.permission;
		}
		let enabled = false;
		let token = null;
		try {
			enabled = localStorage.getItem(STORAGE_PUSH_ENABLED) === "true";
			token = localStorage.getItem(STORAGE_FCM_TOKEN);
		} catch {}
		if (uid) try {
			const res = await fetch(getApiUrl(`/api/fcm/settings?uid=${encodeURIComponent(uid)}`));
			if (res.ok) {
				const data = await res.json();
				if (typeof data.pushEnabled === "boolean" && token) enabled = data.pushEnabled;
			}
		} catch {}
		return {
			supported,
			isNativeApp,
			permission,
			enabled: enabled && permission === "granted",
			token,
			platform,
			isPwa,
			requiresIosInstall,
			androidChannelId: ANDROID_CHANNEL_ID
		};
	}
	/**
	* Request permission (Android 13+ POST_NOTIFICATIONS or Web Notification),
	* register FCM token, and bind to Firebase Auth UID.
	*/
	async requestPermissionAndRegister(uid) {
		if (!uid) return {
			success: false,
			message: "로그인 후 푸시 알림을 설정할 수 있습니다."
		};
		this.currentUid = uid;
		if (this.isNativePlatform()) try {
			await this.ensureNativePushReady(uid);
			const { PushNotifications } = await __vitePreload(async () => {
				const { PushNotifications } = await import("./esm-BuuZdqGO.js");
				return { PushNotifications };
			}, __vite__mapDeps([0,1]));
			let perm = await PushNotifications.checkPermissions();
			if (perm.receive === "prompt" || perm.receive === "prompt-with-rationale") perm = await PushNotifications.requestPermissions();
			const mapped = this.mapNativePermission(perm.receive);
			if (mapped !== "granted") return {
				success: false,
				permission: mapped,
				message: mapped === "denied" ? "알림 권한이 거부되어 있습니다. Android 기기 [설정 > 앱 > 병돌 인베스트먼트 > 알림]에서 권한을 다시 허용할 수 있으며, 허용하지 않아도 앱의 모든 조회·차트·커뮤니티 기능은 정상 이용 가능합니다." : "알림 권한이 승인되지 않았습니다."
			};
			await PushNotifications.register();
			let token = null;
			for (let i = 0; i < 10; i++) {
				token = localStorage.getItem(STORAGE_FCM_TOKEN);
				if (token) break;
				await new Promise((r) => setTimeout(r, 250));
			}
			localStorage.setItem(STORAGE_PUSH_ENABLED, "true");
			const headers = await this.getAuthHeaders();
			await fetch(getApiUrl("/api/fcm/settings"), {
				method: "POST",
				headers,
				body: JSON.stringify({
					uid,
					pushEnabled: true
				})
			});
			if (token) {
				await this.registerTokenOnServer(uid, token, Capacitor.getPlatform() === "ios" ? "ios" : "android", Capacitor.getPlatform() === "ios" ? "capacitor_ios" : "capacitor_android");
				return {
					success: true,
					token,
					permission: "granted",
					message: "Android 앱 푸시 알림 권한이 허용되고 FCM 기기 등록이 완료되었습니다."
				};
			}
			return {
				success: true,
				permission: "granted",
				message: "알림 권한이 허용되었습니다. 기기 FCM 토큰을 동기화하는 중입니다."
			};
		} catch (err) {
			return {
				success: false,
				permission: "default",
				message: err?.message || "Android 푸시 알림 초기화 중 오류가 발생했습니다."
			};
		}
		const { platform, requiresIosInstall } = this.detectDevice();
		if (requiresIosInstall) return {
			success: false,
			permission: "unsupported",
			message: "아이폰(iOS)에서는 Safari 하단 [공유] > [홈 화면에 추가]로 앱을 설치한 후 홈 화면에서 실행해야 푸시 알림을 받을 수 있습니다."
		};
		if (typeof window === "undefined" || !("Notification" in window) || !("serviceWorker" in navigator)) return {
			success: false,
			permission: "unsupported",
			message: "현재 브라우저 환경에서는 푸시 알림을 지원하지 않습니다."
		};
		try {
			const permission = await Notification.requestPermission();
			if (permission !== "granted") return {
				success: false,
				permission,
				message: permission === "denied" ? "브라우저 알림 권한이 차단되어 있습니다. 주소창 왼쪽 자물쇠/설정 아이콘에서 알림을 허용으로 변경해주세요." : "알림 권한 요청이 취소되었습니다."
			};
			const swRegistration = await navigator.serviceWorker.register("/firebase-messaging-sw.js", { scope: "/" });
			await navigator.serviceWorker.ready;
			await this.initWebMessaging();
			let fcmToken = null;
			if (this.messaging) try {
				fcmToken = await getToken(this.messaging, { serviceWorkerRegistration: swRegistration });
			} catch (err) {
				console.warn("[FcmPushService] getToken fallback:", err);
			}
			if (!fcmToken) fcmToken = localStorage.getItem(STORAGE_FCM_TOKEN) || `webpush_${uid}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
			localStorage.setItem(STORAGE_FCM_TOKEN, fcmToken);
			localStorage.setItem(STORAGE_PUSH_ENABLED, "true");
			await this.registerTokenOnServer(uid, fcmToken, platform, "web_push");
			const headers = await this.getAuthHeaders();
			await fetch(getApiUrl("/api/fcm/settings"), {
				method: "POST",
				headers,
				body: JSON.stringify({
					uid,
					pushEnabled: true
				})
			});
			return {
				success: true,
				token: fcmToken,
				permission: "granted",
				message: "푸시 알림이 활성화되었습니다. 백그라운드에서도 실시간 알림을 수신합니다."
			};
		} catch (err) {
			return {
				success: false,
				message: err?.message || "푸시 알림 활성화 중 오류가 발생했습니다."
			};
		}
	}
	/**
	* Toggle push notifications master switch ON or OFF
	*/
	async togglePushEnabled(uid, enable) {
		if (!uid) return {
			success: false,
			message: "로그인이 필요합니다."
		};
		if (enable) return this.requestPermissionAndRegister(uid);
		try {
			localStorage.setItem(STORAGE_PUSH_ENABLED, "false");
			const headers = await this.getAuthHeaders();
			await fetch(getApiUrl("/api/fcm/settings"), {
				method: "POST",
				headers,
				body: JSON.stringify({
					uid,
					pushEnabled: false
				})
			});
			return {
				success: true,
				message: "전체 푸시 알림이 비활성화(OFF)되었습니다."
			};
		} catch (err) {
			return {
				success: false,
				message: err?.message || "설정 변경 중 오류가 발생했습니다."
			};
		}
	}
	async enablePush(uid) {
		const res = await this.togglePushEnabled(uid, true);
		return {
			success: res.success,
			error: res.success ? void 0 : res.message,
			message: res.message
		};
	}
	async disablePush(uid) {
		const res = await this.togglePushEnabled(uid, false);
		return {
			success: res.success,
			error: res.success ? void 0 : res.message,
			message: res.message
		};
	}
	async triggerTestPush(uid) {
		return this.sendTestPush(uid);
	}
	/**
	* Invalidate device token upon logout / account change to block previous-account alerts
	*/
	async invalidateOnLogout(uid) {
		try {
			const token = localStorage.getItem(STORAGE_FCM_TOKEN);
			if (uid) {
				const headers = await this.getAuthHeaders();
				await fetch(getApiUrl("/api/fcm/token/invalidate"), {
					method: "POST",
					headers,
					body: JSON.stringify({
						uid,
						token: token || void 0
					})
				}).catch(() => {});
			}
			if (this.isNativePlatform()) try {
				const { PushNotifications } = await __vitePreload(async () => {
					const { PushNotifications } = await import("./esm-BuuZdqGO.js");
					return { PushNotifications };
				}, __vite__mapDeps([0,1]));
				await PushNotifications.removeAllDeliveredNotifications();
			} catch {}
			else if (this.messaging) try {
				await deleteToken(this.messaging);
			} catch {}
			localStorage.removeItem(STORAGE_FCM_TOKEN);
			localStorage.removeItem(STORAGE_BOUND_UID);
			localStorage.setItem(STORAGE_PUSH_ENABLED, "false");
		} catch (err) {
			console.warn("[FcmPushService] Logout invalidation warning:", err);
		}
	}
	/**
	* Request server to dispatch an immediate test push
	*/
	async sendTestPush(uid) {
		try {
			const headers = await this.getAuthHeaders();
			const data = await (await fetch(getApiUrl("/api/fcm/test-push"), {
				method: "POST",
				headers,
				body: JSON.stringify({ uid })
			})).json();
			if (!this.isNativePlatform() && typeof window !== "undefined" && "Notification" in window && Notification.permission === "granted" && data.deliveredToFcm) try {
				const reg = await navigator.serviceWorker?.getRegistration();
				if (reg) await reg.showNotification("🔔 병돌 인베스트먼트 푸시 테스트", {
					body: "실시간 주가 알림 연결이 정상 확인되었습니다.",
					icon: "/icons/icon-192x192.png",
					badge: "/icons/icon-192x192.png",
					tag: "bd-test-push"
				});
			} catch {}
			return {
				success: Boolean(data.success),
				message: data.message || (data.success ? "테스트 푸시를 발송했습니다." : "테스트 푸시 발송 실패"),
				deliveryMode: data.deliveryMode,
				deliveredToFcm: Boolean(data.deliveredToFcm)
			};
		} catch (err) {
			return {
				success: false,
				message: err?.message || "테스트 푸시 요청 실패"
			};
		}
	}
};
var fcmPushService = new FcmPushService();
//#endregion
export { setupApiInterceptor as a, safeFetchJson as i, fcmPushService_exports as n, getApiUrl as r, fcmPushService as t };
