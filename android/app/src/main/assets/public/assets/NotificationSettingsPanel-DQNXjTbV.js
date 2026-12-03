import { r as __toESM } from "./rolldown-runtime-DC62tzP2.js";
import { n as require_jsx_runtime } from "./vendor-react-BwnZeIvw.js";
import { $t as ChartNoAxesColumn, A as Smartphone, C as Target, Et as Globe, F as ShieldCheck, Ht as Clock, K as Radio, V as Send, Vt as Coins, Xt as Check, _ as TrendingDown, et as Newspaper, g as TrendingUp, h as TriangleAlert, ln as Bell, r as Zap, rt as Moon, sn as Bookmark, tn as Calendar, un as BellOff, xn as require_react } from "./vendor-lucide-B_nuvk5f.js";
import { n as useApp } from "./AppContext-BH6vSJAb.js";
import { t as fcmPushService } from "./fcmPushService-CAnpzfp4.js";
import { o as DEFAULT_NOTIFICATION_SETTINGS, s as userNotificationSettingsService } from "./index-3tv7R1nh.js";
//#region src/components/alerts/NotificationSettingsPanel.tsx
var import_react = /* @__PURE__ */ __toESM(require_react(), 1);
var import_jsx_runtime = require_jsx_runtime();
var NotificationSettingsPanel = ({ onOpenTargetPriceTab }) => {
	const { user, isAuthenticated, setIsAuthModalOpen, showToast } = useApp();
	const [prefs, setPrefs] = (0, import_react.useState)(DEFAULT_NOTIFICATION_SETTINGS);
	const [pushStatus, setPushStatus] = (0, import_react.useState)(null);
	const [isLoading, setIsLoading] = (0, import_react.useState)(true);
	const [isSaving, setIsSaving] = (0, import_react.useState)(false);
	const [isRequestingPerm, setIsRequestingPerm] = (0, import_react.useState)(false);
	const [isSendingTest, setIsSendingTest] = (0, import_react.useState)(false);
	const [hasUnsavedChanges, setHasUnsavedChanges] = (0, import_react.useState)(false);
	const loadAll = (0, import_react.useCallback)(async () => {
		setIsLoading(true);
		try {
			const [loadedPrefs, status] = await Promise.all([userNotificationSettingsService.getSettings(user?.id), fcmPushService.getStatus(user?.id)]);
			setPrefs(loadedPrefs);
			setPushStatus(status);
			setHasUnsavedChanges(false);
		} catch (err) {
			console.warn("[NotificationSettingsPanel] Load error:", err);
		} finally {
			setIsLoading(false);
		}
	}, [user?.id]);
	(0, import_react.useEffect)(() => {
		loadAll();
	}, [loadAll]);
	const updatePref = (key, value) => {
		setPrefs((prev) => ({
			...prev,
			[key]: value
		}));
		setHasUnsavedChanges(true);
	};
	const updateMarket = (marketKey, checked) => {
		setPrefs((prev) => ({
			...prev,
			markets: {
				kr: prev.markets?.kr ?? true,
				us: prev.markets?.us ?? true,
				coin: prev.markets?.coin ?? true,
				[marketKey]: checked
			}
		}));
		setHasUnsavedChanges(true);
	};
	const handleSavePreferences = async () => {
		setIsSaving(true);
		try {
			const saved = await userNotificationSettingsService.saveSettings(prefs, user?.id);
			setPrefs(saved);
			setHasUnsavedChanges(false);
			showToast("알림 설정이 계정별로 안전하게 저장되었습니다.", "success");
		} catch {
			showToast("알림 설정 저장 중 오류가 발생했습니다.", "error");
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
			const targetEnable = !pushStatus?.enabled;
			const res = await fcmPushService.togglePushEnabled(user.id, targetEnable);
			if (res.success) {
				showToast(res.message, "success");
				updatePref("masterEnabled", targetEnable);
				updatePref("browserPushEnabled", targetEnable);
				await userNotificationSettingsService.saveSettings({
					...prefs,
					masterEnabled: targetEnable,
					browserPushEnabled: targetEnable
				}, user.id);
				setHasUnsavedChanges(false);
			} else showToast(res.message, "warning");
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
			showToast(res.message, res.success ? "success" : "warning");
		} finally {
			setIsSendingTest(false);
		}
	};
	const masterOn = prefs.masterEnabled !== false;
	const ToggleSwitch = ({ checked, onChange, disabled, label }) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
		type: "button",
		role: "switch",
		"aria-checked": checked,
		"aria-label": label,
		disabled,
		onClick: () => onChange(!checked),
		className: `relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer disabled:opacity-40 ${checked ? "bg-finance-accent" : "bg-slate-300 dark:bg-slate-700"}`,
		children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: `inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${checked ? "translate-x-6" : "translate-x-1"}` })
	});
	if (isLoading) return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
		className: "p-8 rounded-2xl bg-finance-card border border-finance-border flex items-center justify-center",
		children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "w-6 h-6 border-2 border-finance-accent/30 border-t-finance-accent rounded-full animate-spin" })
	});
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
		"data-testid": "notification-settings-panel",
		className: "space-y-4",
		children: [
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
				className: "p-4 sm:p-5 rounded-2xl bg-finance-card border border-finance-border space-y-4",
				children: [
					/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
						className: "flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-finance-border",
						children: [/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
							className: "flex items-start gap-3",
							children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
								className: `p-2.5 rounded-xl shrink-0 ${masterOn ? "bg-finance-accent/15 text-finance-accent" : "bg-finance-sub-bg text-finance-sub-text"}`,
								children: masterOn ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Bell, { className: "w-5 h-5" }) : /* @__PURE__ */ (0, import_jsx_runtime.jsx)(BellOff, { className: "w-5 h-5" })
							}), /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("h3", {
								className: "text-base font-black text-finance-text",
								children: "전체 알림 및 기기 푸시 설정"
							}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
								className: "text-xs text-finance-sub-text mt-0.5 leading-relaxed",
								children: "Android 앱(FCM) 및 웹·PWA 기기로 급등락, 목표가, 거래량, 관심뉴스, 경제지표 알림을 수신합니다."
							})] })]
						}), /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
							className: "flex items-center gap-3 self-end sm:self-center",
							children: [/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", {
								className: "text-xs font-bold text-finance-text",
								children: ["전체 알림 ", masterOn ? "ON" : "OFF"]
							}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)(ToggleSwitch, {
								checked: masterOn,
								onChange: (v) => updatePref("masterEnabled", v),
								label: "전체 알림 ON/OFF"
							})]
						})]
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
						className: "grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs",
						children: [
							/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
								className: "p-3 rounded-xl bg-finance-sub-bg/70 border border-finance-border",
								children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
									className: "text-[11px] text-finance-sub-text block",
									children: "기기 알림 권한"
								}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
									className: `font-bold text-xs mt-0.5 block ${pushStatus?.permission === "granted" ? "text-emerald-500" : pushStatus?.permission === "denied" ? "text-finance-up" : "text-amber-500"}`,
									children: pushStatus?.permission === "granted" ? "허용됨 (활성)" : pushStatus?.permission === "denied" ? "거부됨 (기기 설정에서 재허용 필요)" : pushStatus?.permission === "unsupported" ? "현재 환경 미지원" : "권한 요청 대기"
								})]
							}),
							/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
								className: "p-3 rounded-xl bg-finance-sub-bg/70 border border-finance-border",
								children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
									className: "text-[11px] text-finance-sub-text block",
									children: "실행 플랫폼 · 채널"
								}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
									className: "font-bold text-xs text-finance-text mt-0.5 block",
									children: pushStatus?.isNativeApp ? `Android 네이티브 (${pushStatus.androidChannelId})` : pushStatus?.platform === "android" ? "Android 모바일 웹" : pushStatus?.platform === "ios" ? `iOS ${pushStatus.isPwa ? "PWA" : "Safari"}` : "PC 웹 브라우저"
								})]
							}),
							/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
								className: "p-3 rounded-xl bg-finance-sub-bg/70 border border-finance-border",
								children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
									className: "text-[11px] text-finance-sub-text block",
									children: "계정 격리 상태"
								}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
									className: "font-bold text-xs text-finance-text mt-0.5 block truncate",
									children: isAuthenticated && user?.email ? `로그인 계정 전용 (${user.name})` : "비로그인 (로그인 시 기기 동기화)"
								})]
							})
						]
					}),
					pushStatus?.permission === "denied" && /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
						className: "p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-start gap-2.5 text-xs text-amber-700 dark:text-amber-300",
						children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)(TriangleAlert, { className: "w-4 h-4 shrink-0 mt-0.5" }), /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
							className: "space-y-0.5",
							children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
								className: "font-bold",
								children: "알림 권한이 거부되어 푸시 팝업만 비활성화 상태입니다."
							}), /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("p", {
								className: "text-[11px] opacity-90",
								children: [
									"권한이 없어도 시세·차트·캘린더·커뮤니티 등 모든 앱 기능은 정상 동작합니다. 다시 받으려면",
									" ",
									pushStatus.isNativeApp ? "Android [설정 > 앱 > 병돌 인베스트먼트 > 알림]" : "브라우저 주소창 왼쪽 설정 아이콘 > 알림 허용",
									"에서 변경해주세요."
								]
							})]
						})]
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
						className: "flex flex-wrap items-center gap-2",
						children: [
							/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("button", {
								type: "button",
								onClick: handleToggleDevicePush,
								disabled: isRequestingPerm,
								className: `px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer disabled:opacity-50 ${pushStatus?.enabled ? "bg-finance-up text-white" : "bg-finance-accent text-white"}`,
								children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Smartphone, { className: "w-3.5 h-3.5" }), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { children: isRequestingPerm ? "권한 확인 중..." : pushStatus?.enabled ? "기기 푸시 수신 중 (해제하기)" : "기기 푸시 권한 허용 및 등록" })]
							}),
							/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("button", {
								type: "button",
								onClick: handleSendTestPush,
								disabled: isSendingTest || !pushStatus?.enabled,
								className: "px-3.5 py-2 rounded-xl border border-finance-border bg-finance-sub-bg hover:bg-finance-card text-finance-text text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-40",
								children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Send, { className: "w-3.5 h-3.5" }), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { children: isSendingTest ? "발송 중..." : "테스트 푸시 발송" })]
							}),
							onOpenTargetPriceTab && /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("button", {
								type: "button",
								onClick: onOpenTargetPriceTab,
								className: "px-3.5 py-2 rounded-xl border border-finance-border bg-finance-sub-bg hover:bg-finance-card text-finance-text text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer",
								children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Target, { className: "w-3.5 h-3.5 text-amber-500" }), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { children: "종목별 목표가 관리" })]
							})
						]
					})
				]
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
				className: "p-4 sm:p-5 rounded-2xl bg-finance-card border border-finance-border space-y-3",
				children: [/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
					className: "flex items-center justify-between",
					children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("h4", {
						className: "text-sm font-black text-finance-text",
						children: "시장별 알림 수신 범위"
					}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
						className: "text-[11px] text-finance-sub-text",
						children: "선택한 시장의 종목만 알림 평가"
					})]
				}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
					className: "grid grid-cols-3 gap-2",
					children: [
						{
							key: "kr",
							label: "국내 증시",
							sub: "KOSPI·KOSDAQ (실시간)",
							icon: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(ChartNoAxesColumn, { className: "w-4 h-4 text-finance-up" })
						},
						{
							key: "us",
							label: "미국 증시",
							sub: "NYSE·NASDAQ (15분 지연)",
							icon: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Globe, { className: "w-4 h-4 text-finance-down" })
						},
						{
							key: "coin",
							label: "가상자산",
							sub: "Upbit KRW (실시간)",
							icon: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Coins, { className: "w-4 h-4 text-amber-500" })
						}
					].map((m) => {
						const active = prefs.markets?.[m.key] ?? true;
						return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("button", {
							type: "button",
							disabled: !masterOn,
							onClick: () => updateMarket(m.key, !active),
							className: `p-3 rounded-xl border text-left transition-all cursor-pointer disabled:opacity-40 ${active ? "bg-finance-accent/10 border-finance-accent text-finance-text" : "bg-finance-sub-bg/50 border-finance-border text-finance-sub-text"}`,
							children: [
								/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
									className: "flex items-center justify-between mb-1",
									children: [m.icon, /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
										className: `w-4 h-4 rounded-full flex items-center justify-center text-[10px] ${active ? "bg-finance-accent text-white" : "bg-finance-border text-transparent"}`,
										children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Check, { className: "w-3 h-3" })
									})]
								}),
								/* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
									className: "font-bold text-xs block",
									children: m.label
								}),
								/* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
									className: "text-[10px] text-finance-sub-text block mt-0.5 leading-tight",
									children: m.sub
								})
							]
						}, m.key);
					})
				})]
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
				className: "p-4 sm:p-5 rounded-2xl bg-finance-card border border-finance-border space-y-4",
				children: [/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
					className: "flex items-center justify-between",
					children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("h4", {
						className: "text-sm font-black text-finance-text",
						children: "세부 알림 종류 및 기준값 설정"
					}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
						className: "text-[11px] text-finance-sub-text",
						children: "기본 급등락 ±5% · 직접 지정 가능"
					})]
				}), /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
					className: "divide-y divide-finance-border",
					children: [
						/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
							className: "py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5",
							children: [/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
								className: "flex items-center gap-2.5",
								children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)(TrendingUp, { className: "w-4 h-4 text-finance-up shrink-0" }), /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
									className: "text-xs font-bold text-finance-text block",
									children: "급상승 알림 (전일 종가 대비)"
								}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
									className: "text-[11px] text-finance-sub-text",
									children: "전일 종가 대비 설정 상승률 이상 돌파 시 알림"
								})] })]
							}), /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
								className: "flex items-center gap-2.5 self-end sm:self-center",
								children: [/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
									className: "flex items-center gap-1 bg-finance-sub-bg border border-finance-border rounded-lg px-2 py-1",
									children: [
										/* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
											className: "text-xs font-bold text-finance-up",
											children: "+"
										}),
										/* @__PURE__ */ (0, import_jsx_runtime.jsx)("input", {
											type: "number",
											min: .5,
											max: 30,
											step: .5,
											disabled: !masterOn || !prefs.surgeGainEnabled,
											value: prefs.surgeGainThreshold,
											onChange: (e) => updatePref("surgeGainThreshold", Math.max(.5, Number(e.target.value) || 5)),
											"aria-label": "급상승 기준 퍼센트",
											className: "w-12 bg-transparent text-right font-mono font-bold text-xs text-finance-text focus:outline-none tabular-nums"
										}),
										/* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
											className: "text-[11px] text-finance-sub-text font-mono",
											children: "%"
										})
									]
								}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)(ToggleSwitch, {
									checked: prefs.surgeGainEnabled,
									onChange: (v) => updatePref("surgeGainEnabled", v),
									disabled: !masterOn,
									label: "급상승 알림"
								})]
							})]
						}),
						/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
							className: "py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5",
							children: [/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
								className: "flex items-center gap-2.5",
								children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)(TrendingDown, { className: "w-4 h-4 text-finance-down shrink-0" }), /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
									className: "text-xs font-bold text-finance-text block",
									children: "급락 알림 (전일 종가 대비)"
								}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
									className: "text-[11px] text-finance-sub-text",
									children: "전일 종가 대비 설정 하락률 이하 급락 시 알림"
								})] })]
							}), /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
								className: "flex items-center gap-2.5 self-end sm:self-center",
								children: [/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
									className: "flex items-center gap-1 bg-finance-sub-bg border border-finance-border rounded-lg px-2 py-1",
									children: [
										/* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
											className: "text-xs font-bold text-finance-down",
											children: "-"
										}),
										/* @__PURE__ */ (0, import_jsx_runtime.jsx)("input", {
											type: "number",
											min: .5,
											max: 30,
											step: .5,
											disabled: !masterOn || !prefs.surgeLossEnabled,
											value: Math.abs(prefs.surgeLossThreshold),
											onChange: (e) => updatePref("surgeLossThreshold", -Math.max(.5, Math.abs(Number(e.target.value) || 5))),
											"aria-label": "급락 기준 퍼센트",
											className: "w-12 bg-transparent text-right font-mono font-bold text-xs text-finance-text focus:outline-none tabular-nums"
										}),
										/* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
											className: "text-[11px] text-finance-sub-text font-mono",
											children: "%"
										})
									]
								}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)(ToggleSwitch, {
									checked: prefs.surgeLossEnabled,
									onChange: (v) => updatePref("surgeLossEnabled", v),
									disabled: !masterOn,
									label: "급락 알림"
								})]
							})]
						}),
						/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
							className: "py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5",
							children: [/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
								className: "flex items-center gap-2.5",
								children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Radio, { className: "w-4 h-4 text-purple-500 shrink-0" }), /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
									className: "text-xs font-bold text-finance-text block",
									children: "단기 급등락 알림 (5분 내 변동)"
								}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
									className: "text-[11px] text-finance-sub-text",
									children: "전일비와 별도로 최근 5분 내 단기 급변 감지"
								})] })]
							}), /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
								className: "flex items-center gap-2.5 self-end sm:self-center",
								children: [/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
									className: "flex items-center gap-1 bg-finance-sub-bg border border-finance-border rounded-lg px-2 py-1",
									children: [
										/* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
											className: "text-xs font-bold text-finance-sub-text",
											children: "±"
										}),
										/* @__PURE__ */ (0, import_jsx_runtime.jsx)("input", {
											type: "number",
											min: .5,
											max: 20,
											step: .5,
											disabled: !masterOn || prefs.shortTermSurgeEnabled === false,
											value: prefs.shortTermThreshold ?? 3,
											onChange: (e) => updatePref("shortTermThreshold", Math.max(.5, Number(e.target.value) || 3)),
											"aria-label": "단기 급등락 기준 퍼센트",
											className: "w-12 bg-transparent text-right font-mono font-bold text-xs text-finance-text focus:outline-none tabular-nums"
										}),
										/* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
											className: "text-[11px] text-finance-sub-text font-mono",
											children: "%"
										})
									]
								}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)(ToggleSwitch, {
									checked: prefs.shortTermSurgeEnabled !== false,
									onChange: (v) => updatePref("shortTermSurgeEnabled", v),
									disabled: !masterOn,
									label: "단기 급등락 알림"
								})]
							})]
						}),
						/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
							className: "py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5",
							children: [/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
								className: "flex items-center gap-2.5",
								children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Zap, { className: "w-4 h-4 text-amber-500 shrink-0" }), /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
									className: "text-xs font-bold text-finance-text block",
									children: "거래량 급증 알림"
								}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
									className: "text-[11px] text-finance-sub-text",
									children: "동일 시간대/20일 평균 거래량 대비 급증 감지"
								})] })]
							}), /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
								className: "flex items-center gap-2.5 self-end sm:self-center",
								children: [/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
									className: "flex items-center gap-1 bg-finance-sub-bg border border-finance-border rounded-lg px-2 py-1",
									children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("input", {
										type: "number",
										min: 120,
										max: 2e3,
										step: 50,
										disabled: !masterOn || !prefs.volumeSurgeEnabled,
										value: prefs.volumeSurgeThreshold,
										onChange: (e) => updatePref("volumeSurgeThreshold", Math.max(120, Number(e.target.value) || 200)),
										"aria-label": "거래량 급증 기준 퍼센트",
										className: "w-14 bg-transparent text-right font-mono font-bold text-xs text-finance-text focus:outline-none tabular-nums"
									}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
										className: "text-[11px] text-finance-sub-text font-mono",
										children: "%"
									})]
								}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)(ToggleSwitch, {
									checked: prefs.volumeSurgeEnabled,
									onChange: (v) => updatePref("volumeSurgeEnabled", v),
									disabled: !masterOn,
									label: "거래량 급증 알림"
								})]
							})]
						}),
						/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
							className: "py-3 flex items-center justify-between gap-3",
							children: [/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
								className: "flex items-center gap-2.5",
								children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Bookmark, { className: "w-4 h-4 text-amber-500 shrink-0" }), /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
									className: "text-xs font-bold text-finance-text block",
									children: "관심종목 주가 변동 알림"
								}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
									className: "text-[11px] text-finance-sub-text",
									children: "등록된 관심종목 자동 감시 및 변동 알림"
								})] })]
							}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)(ToggleSwitch, {
								checked: prefs.watchlistAlertEnabled !== false,
								onChange: (v) => updatePref("watchlistAlertEnabled", v),
								disabled: !masterOn,
								label: "관심종목 알림"
							})]
						}),
						/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
							className: "py-3 flex items-center justify-between gap-3",
							children: [/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
								className: "flex items-center gap-2.5",
								children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Target, { className: "w-4 h-4 text-emerald-500 shrink-0" }), /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
									className: "text-xs font-bold text-finance-text block",
									children: "목표가 상향·하향 돌파 알림"
								}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
									className: "text-[11px] text-finance-sub-text",
									children: "종목별 지정 목표가 도달 시 즉시 푸시"
								})] })]
							}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)(ToggleSwitch, {
								checked: prefs.targetPriceEnabled !== false,
								onChange: (v) => updatePref("targetPriceEnabled", v),
								disabled: !masterOn,
								label: "목표가 알림"
							})]
						}),
						/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
							className: "py-3 flex items-center justify-between gap-3",
							children: [/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
								className: "flex items-center gap-2.5",
								children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Newspaper, { className: "w-4 h-4 text-blue-500 shrink-0" }), /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
									className: "text-xs font-bold text-finance-text block",
									children: "관심종목 주요 뉴스 알림"
								}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
									className: "text-[11px] text-finance-sub-text",
									children: "관심종목 관련 경제·공시 속보 발생 시 알림"
								})] })]
							}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)(ToggleSwitch, {
								checked: prefs.newsAlertEnabled !== false,
								onChange: (v) => updatePref("newsAlertEnabled", v),
								disabled: !masterOn,
								label: "뉴스 알림"
							})]
						}),
						/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
							className: "py-3 flex items-center justify-between gap-3",
							children: [/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
								className: "flex items-center gap-2.5",
								children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Calendar, { className: "w-4 h-4 text-indigo-500 shrink-0" }), /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
									className: "text-xs font-bold text-finance-text block",
									children: "주요 경제지표 발표 알림"
								}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
									className: "text-[11px] text-finance-sub-text",
									children: "FOMC, CPI, 고용지표, 금통위 일정 사전·발표 알림"
								})] })]
							}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)(ToggleSwitch, {
								checked: prefs.economicAlertEnabled !== false,
								onChange: (v) => updatePref("economicAlertEnabled", v),
								disabled: !masterOn,
								label: "경제지표 알림"
							})]
						}),
						/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
							className: "py-3 flex items-center justify-between gap-3",
							children: [/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
								className: "flex items-center gap-2.5",
								children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Clock, { className: "w-4 h-4 text-teal-500 shrink-0" }), /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
									className: "text-xs font-bold text-finance-text block",
									children: "국내·미국 증시 개장 및 마감 알림"
								}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
									className: "text-[11px] text-finance-sub-text",
									children: "KRX(09:00/15:30) · 미국 정규장 개장/마감 안내"
								})] })]
							}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)(ToggleSwitch, {
								checked: prefs.marketOpenCloseEnabled !== false,
								onChange: (v) => updatePref("marketOpenCloseEnabled", v),
								disabled: !masterOn,
								label: "시장 개장 및 마감 알림"
							})]
						})
					]
				})]
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
				className: "p-4 sm:p-5 rounded-2xl bg-finance-card border border-finance-border space-y-4",
				children: [
					/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
						className: "flex items-center justify-between",
						children: [/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
							className: "flex items-center gap-2",
							children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Moon, { className: "w-4 h-4 text-indigo-400" }), /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("h4", {
								className: "text-sm font-black text-finance-text",
								children: "방해금지 시간 및 중복 방지"
							}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
								className: "text-[11px] text-finance-sub-text",
								children: "한국시간(KST) 기준 · 야간 시간대 설정 가능"
							})] })]
						}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)(ToggleSwitch, {
							checked: prefs.quietHoursEnabled,
							onChange: (v) => updatePref("quietHoursEnabled", v),
							disabled: !masterOn,
							label: "방해금지 시간 활성화"
						})]
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
						className: "grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs",
						children: [
							/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("label", {
								className: "block text-[11px] font-semibold text-finance-sub-text mb-1",
								children: "방해금지 시작"
							}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("input", {
								type: "time",
								disabled: !masterOn || !prefs.quietHoursEnabled,
								value: prefs.quietHoursStart,
								onChange: (e) => updatePref("quietHoursStart", e.target.value),
								className: "w-full px-3 py-2 rounded-xl bg-finance-sub-bg border border-finance-border font-mono font-bold text-finance-text disabled:opacity-40"
							})] }),
							/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("label", {
								className: "block text-[11px] font-semibold text-finance-sub-text mb-1",
								children: "방해금지 종료"
							}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("input", {
								type: "time",
								disabled: !masterOn || !prefs.quietHoursEnabled,
								value: prefs.quietHoursEnd,
								onChange: (e) => updatePref("quietHoursEnd", e.target.value),
								className: "w-full px-3 py-2 rounded-xl bg-finance-sub-bg border border-finance-border font-mono font-bold text-finance-text disabled:opacity-40"
							})] }),
							/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("label", {
								className: "block text-[11px] font-semibold text-finance-sub-text mb-1",
								children: "동일 조건 쿨다운"
							}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("select", {
								disabled: !masterOn,
								value: prefs.cooldownMinutes,
								onChange: (e) => updatePref("cooldownMinutes", Number(e.target.value)),
								className: "w-full px-3 py-2 rounded-xl bg-finance-sub-bg border border-finance-border font-mono font-bold text-finance-text disabled:opacity-40",
								children: [
									5,
									10,
									15,
									30,
									60
								].map((m) => /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("option", {
									value: m,
									children: [m, "분 (임계값 재돌파 포함)"]
								}, m))
							})] })
						]
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
						className: "pt-3 border-t border-finance-border flex flex-col sm:flex-row sm:items-center justify-between gap-2.5",
						children: [/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
							className: "flex items-center gap-1.5 text-[11px] text-finance-sub-text",
							children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)(ShieldCheck, { className: "w-4 h-4 text-emerald-500 shrink-0" }), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { children: "설정은 사용자 UID별로 격리되어 Firestore 및 알림 서버에 동기화됩니다." })]
						}), /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("button", {
							type: "button",
							onClick: handleSavePreferences,
							disabled: isSaving,
							className: `px-5 py-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer disabled:opacity-50 ${hasUnsavedChanges ? "bg-finance-accent text-white shadow-sm" : "bg-finance-sub-bg hover:bg-finance-accent hover:text-white text-finance-text border border-finance-border"}`,
							children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Check, { className: "w-4 h-4" }), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { children: isSaving ? "저장 중..." : hasUnsavedChanges ? "변경사항 저장하기" : "설정 저장됨" })]
						})]
					})
				]
			})
		]
	});
};
//#endregion
export { NotificationSettingsPanel as t };
