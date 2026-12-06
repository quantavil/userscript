import { MVC_CONFIG } from "../config";
import type { EventBus } from "../events/EventBus";
import { GestureCoordinator } from "../gestures/GestureCoordinator";
import { MVC_THEMES } from "../ui/styles/css";
import { clamp, isPointOnUI, shouldBlockGestures } from "../utils";

export interface Settings {
	skipSeconds: number;
	defaultSpeed: number;
	lastRate: number;
	theme: string;
	transform: { ratio: string; zoom: number; rot: number };
	gesturesEnabled: boolean;
	scrollCompatibility: boolean;
	rememberPlayback: boolean;
	progressBarEnabled: boolean;
	minimalSpeedFab: boolean;
	leftHandMode: boolean;
	[key: string]: any;
}

export interface VideoMetadata {
	transform?: { ratio: string; zoom: number; rot: number };
	videoId?: string;
	videoIdSrc?: string;
	lastSrc?: string;
	lastRate?: number;
	lastPositionSave?: number;
	originalTransform?: string;
	originalObjectFit?: string;
	rateOverrideCount?: number;
}

export class StateStore {
	// Shared state
	public activeVideo: HTMLVideoElement | null = null;
	public visibleVideos = new Map<HTMLVideoElement, boolean>();
	public isTicking = false;
	public savedPlaybackRate?: number;
	public lastRealUserEvent = 0;
	public isInitialized = false;

	public readonly gestureCoordinator = new GestureCoordinator();

	get isPinching(): boolean {
		return this.gestureCoordinator.isActive("pinch");
	}
	get isSwipeSeeking(): boolean {
		return this.gestureCoordinator.isActive("swipe_seek");
	}
	get isVolumeControlling(): boolean {
		return this.gestureCoordinator.isActive("volume_control");
	}
	get isDoubleTapping(): boolean {
		return this.gestureCoordinator.isActive("double_tap");
	}
	get isBrightnessControlling(): boolean {
		return this.gestureCoordinator.isActive("brightness_control");
	}

	/**
	 * Shared preconditions for starting a stationary touch gesture
	 * (tap / long-press) on the active video. Portrait non-fullscreen always
	 * blocks these gestures; scrollCompatibility only relaxes swipes.
	 */
	public canStartTouchGesture(e: PointerEvent): boolean {
		return (
			this.settings.gesturesEnabled &&
			!this.isScreenLocked &&
			!shouldBlockGestures() &&
			e.pointerType === "touch" &&
			!!this.activeVideo?.isConnected &&
			!this.gestureCoordinator.isPointerGestureActive() &&
			!isPointOnUI(e.target)
		);
	}

	public brightness = 1.0;
	public isScreenLocked = false;
	get isLocked(): boolean {
		return this.isScreenLocked;
	}
	set isLocked(val: boolean) {
		this.isScreenLocked = val;
	}
	public positions: Record<string, number> = {};

	// Internal rate fighting states
	get _rateOverrideCount(): number {
		if (!this.activeVideo) return 0;
		return this.getVideoMetadata(this.activeVideo).rateOverrideCount || 0;
	}
	set _rateOverrideCount(value: number) {
		if (!this.activeVideo) return;
		this.updateVideoMetadata(this.activeVideo, { rateOverrideCount: value });
	}

	public settings!: Settings;
	public timers: Record<string, any> = {};
	public readonly abortController = new AbortController();
	private readonly dirtySettings = new Set<string>();

	private readonly videoMetadata = new WeakMap<
		HTMLVideoElement,
		VideoMetadata
	>();

	public getVideoMetadata(video: HTMLVideoElement): VideoMetadata {
		let meta = this.videoMetadata.get(video);
		if (!meta) {
			meta = {};
			this.videoMetadata.set(video, meta);
		}
		return meta;
	}

	public updateVideoMetadata(
		video: HTMLVideoElement,
		updates: Partial<VideoMetadata>,
	) {
		const meta = this.getVideoMetadata(video);
		Object.assign(meta, updates);
	}

	constructor(public readonly eventBus: EventBus) {
		// Clean up legacy storage keys from prior versions
		try {
			localStorage.removeItem("mvc_preloadEnhanced");
			localStorage.removeItem("mvc_volumeBoostEnabled");
			if (typeof GM_deleteValue !== "undefined") {
				GM_deleteValue("mvc_preloadEnhanced");
				GM_deleteValue("mvc_volumeBoostEnabled");
			}
		} catch {}

		this.loadSettings();

		["beforeunload", "pagehide"].forEach((ev) =>
			window.addEventListener(
				ev,
				() => {
					if (this.activeVideo) {
						this.saveVideoPosition(this.activeVideo);
					}
					this.flushSettings(true);
				},
				{ capture: true, signal: this.abortController.signal },
			),
		);
	}

	private storageGet(key: string, fallback: any): any {
		try {
			if (typeof GM_getValue !== "undefined") {
				const v = GM_getValue(key);
				return v === undefined || v === null ? fallback : v;
			}
			const v = localStorage.getItem(key);
			if (v === null) return fallback;
			const parsed = JSON.parse(v);
			return parsed === undefined || parsed === null ? fallback : parsed;
		} catch (e) {
			return fallback;
		}
	}

	private storageSet(key: string, val: any): void {
		try {
			if (typeof GM_setValue !== "undefined") {
				GM_setValue(key, val);
			} else {
				localStorage.setItem(key, JSON.stringify(val));
			}
		} catch {}
	}

	public setActiveVideo(v: HTMLVideoElement | null) {
		if (this.activeVideo === v) return;
		this.activeVideo = v;
		this.eventBus.emit("video:active-changed", v);
	}

	private getStorageKey(key: string): string {
		return `mvc_${key}`;
	}

	private getDomainSpeedKey(): string {
		let domain = "";
		if (typeof window !== "undefined" && window.location) {
			if (window.location.hostname) {
				domain = window.location.hostname;
			} else if (window.location.href) {
				try {
					domain = new URL(window.location.href).hostname;
				} catch {}
			}
		}
		return domain ? `mvc_lastRate_${domain}` : "mvc_lastRate";
	}

	public clearDomainSpeed(): void {
		const key = this.getDomainSpeedKey();
		try {
			if (typeof GM_deleteValue !== "undefined") {
				GM_deleteValue(key);
				GM_deleteValue("mvc_lastRate");
			}
			localStorage.removeItem(key);
			localStorage.removeItem("mvc_lastRate");
		} catch {}
	}

	public clearAllVideoPositions(): void {
		this.positions = {};
		try {
			if (typeof GM_deleteValue !== "undefined") {
				GM_deleteValue(this.getStorageKey("positions"));
			}
			localStorage.removeItem(this.getStorageKey("positions"));
		} catch {}
	}

	private readNumberSetting(
		key: string,
		fallback: number,
		min: number,
		max: number,
	): number {
		const raw = this.storageGet(this.getStorageKey(key), fallback);
		if (typeof raw !== "number" || !Number.isFinite(raw)) return fallback;
		return clamp(raw, min, max);
	}

	private readBoolSetting(key: string, fallback: boolean): boolean {
		const raw = this.storageGet(this.getStorageKey(key), fallback);
		return typeof raw === "boolean" ? raw : fallback;
	}

	// ── Settings persistence ────────────────────────────────────────────────
	public loadSettings() {
		let savedRate = this.storageGet(this.getDomainSpeedKey(), null);
		if (savedRate === null) {
			savedRate = this.storageGet(
				this.getStorageKey("lastRate"),
				MVC_CONFIG.SPEED_DEFAULT,
			);
		}
		if (typeof savedRate !== "number" || !Number.isFinite(savedRate)) {
			savedRate = MVC_CONFIG.SPEED_DEFAULT;
		} else {
			savedRate = clamp(savedRate, MVC_CONFIG.SPEED_MIN, MVC_CONFIG.SPEED_MAX);
		}

		const rawTheme = this.storageGet(this.getStorageKey("theme"), "contrast");
		// "halo" was removed (replaced by ember/abyss/volt) — migrate survivors.
		const migratedTheme = rawTheme === "halo" ? "ember" : rawTheme;
		const theme =
			typeof migratedTheme === "string" &&
			(MVC_THEMES as readonly string[]).includes(migratedTheme)
				? migratedTheme
				: "contrast";

		this.settings = {
			skipSeconds: this.readNumberSetting(
				"skipSeconds",
				MVC_CONFIG.SKIP_DEFAULT,
				MVC_CONFIG.SKIP_MIN,
				MVC_CONFIG.SKIP_MAX,
			),
			defaultSpeed: this.readNumberSetting(
				"defaultSpeed",
				MVC_CONFIG.SPEED_DEFAULT,
				MVC_CONFIG.SPEED_MIN,
				MVC_CONFIG.SPEED_MAX,
			),
			lastRate: savedRate,
			theme,
			transform: { ratio: "fit", zoom: 1, rot: 0 },
			gesturesEnabled: this.readBoolSetting("gesturesEnabled", true),
			scrollCompatibility: this.readBoolSetting("scrollCompatibility", true),
			rememberPlayback: this.readBoolSetting("rememberPlayback", true),
			progressBarEnabled: this.readBoolSetting("progressBarEnabled", false),
			minimalSpeedFab: this.readBoolSetting("minimalSpeedFab", false),
			leftHandMode: this.readBoolSetting("leftHandMode", false),
		};
	}

	public saveSetting(key: string, val: any) {
		this.settings[key] = val;
		if (key === "lastRate") {
			this._rateOverrideCount = 0;
		}
		this.eventBus.emit("settings:changed", { key, val });

		if (key === "transform") {
			if (this.activeVideo) {
				this.updateVideoMetadata(this.activeVideo, { transform: val });
			}
			return; // Do not persist transform in localStorage
		}

		this.dirtySettings.add(key);
		clearTimeout(this.timers[`save_${key}`]);
		this.timers[`save_${key}`] = setTimeout(() => {
			delete this.timers[`save_${key}`];
			this.dirtySettings.delete(key);
			const storageKey =
				key === "lastRate" ? this.getDomainSpeedKey() : this.getStorageKey(key);
			this.storageSet(storageKey, val);
		}, MVC_CONFIG.STORAGE_DEBOUNCE_MS) as any;
	}

	public flushSettings(onlyDirty = false) {
		if (!this.settings) return;
		const keys = onlyDirty
			? Array.from(this.dirtySettings)
			: Object.keys(this.settings);
		for (const key of keys) {
			if (key === "transform") continue; // Do not persist transform in localStorage
			clearTimeout(this.timers[`save_${key}`]);
			delete this.timers[`save_${key}`];
			this.dirtySettings.delete(key);
			const storageKey =
				key === "lastRate" ? this.getDomainSpeedKey() : this.getStorageKey(key);
			this.storageSet(storageKey, this.settings[key]);
		}
	}

	private readPositionsMap(): Record<string, number> {
		const raw = this.storageGet(this.getStorageKey("positions"), {});
		return raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
	}

	public getVideoPosition(video: HTMLVideoElement): number {
		if (!this.settings.rememberPlayback) return 0;
		try {
			const positions = this.readPositionsMap();
			const id = this.getVideoId(video);
			// Backward compatibility: read both prefixed and legacy non-prefixed keys
			const time = positions[`_${id}`] ?? positions[id];
			if (typeof time === "number" && Number.isFinite(time) && time > 0) {
				if (
					video.duration &&
					time >= video.duration - MVC_CONFIG.POSITION_SAVE_END_BUFFER
				)
					return 0;
				return time;
			}
		} catch {}
		return 0;
	}

	public saveVideoPosition(video: HTMLVideoElement) {
		if (!this.settings.rememberPlayback) return;
		const time = video.currentTime;
		if (
			time === undefined ||
			!Number.isFinite(time) ||
			time < MVC_CONFIG.POSITION_SAVE_MIN_TIME
		)
			return;
		try {
			const key = this.getStorageKey("positions");
			const positions = this.readPositionsMap();
			const id = this.getVideoId(video);
			const storageId = `_${id}`;

			// Clean up legacy non-prefixed and prefixed keys to avoid duplicates
			delete positions[id];
			delete positions[storageId];

			if (
				video.duration &&
				time >= video.duration - MVC_CONFIG.POSITION_SAVE_END_BUFFER
			) {
				// Already deleted
			} else {
				positions[storageId] = time;
			}

			const keys = Object.keys(positions);
			if (keys.length > MVC_CONFIG.MAX_POSITION_HISTORY) {
				delete positions[keys[0]];
			}

			this.storageSet(key, positions);
		} catch {}
	}

	private getVideoId(v: HTMLVideoElement): string {
		const meta = this.getVideoMetadata(v);
		const src = v.currentSrc || v.src || "";

		if (meta.videoId && meta.videoIdSrc === src) {
			return meta.videoId;
		}

		let id: string;
		if (src && !src.startsWith("blob:") && !src.startsWith("data:")) {
			id = cleanUrl(src);
		} else {
			const url = cleanUrl(window.location.href);
			const path = getVideoDomPath(v);
			const cleanPath = path.startsWith("#") ? path.substring(1) : path;
			if (!cleanPath) {
				id = url;
			} else {
				const delimiter = url.endsWith("#") ? "" : "#";
				id = url + delimiter + cleanPath;
			}
		}

		try {
			this.updateVideoMetadata(v, { videoId: id, videoIdSrc: src });
		} catch {}

		return id;
	}
}

function cleanUrl(urlStr: string): string {
	try {
		const url = new URL(urlStr);
		const toRemove = [
			"t",
			"time",
			"start",
			"position",
			"seek",
			"v-acctoken",
			"rnd",
			"token",
			"expires",
			"sig",
			"signature",
			"hmac",
			"auth",
			"key",
			"expire",
			"wsabg",
			"wsiphost",
			"_",
			"hash",
		];
		const toDelete: string[] = [];
		url.searchParams.forEach((_, p) => {
			const lower = p.toLowerCase();
			if (
				toRemove.includes(lower) ||
				lower.startsWith("sig") ||
				lower.startsWith("auth") ||
				lower.startsWith("token")
			) {
				toDelete.push(p);
			}
		});
		toDelete.forEach((p) => url.searchParams.delete(p));

		let hash = url.hash;
		if (hash) {
			const qIdx = hash.indexOf("?");
			let route = qIdx !== -1 ? hash.slice(0, qIdx) : hash;
			let query = qIdx !== -1 ? hash.slice(qIdx + 1) : "";

			// Normalize ampersand parameters in hash if there is no question mark
			// (e.g. #t=10&autoplay=1 or #/route&t=10).
			if (!query && hash.includes("&") && hash.includes("=")) {
				const body = hash.slice(1);
				if (!body.includes("/")) {
					route = "";
					query = body;
				} else {
					const firstAmp = hash.indexOf("&");
					route = hash.slice(0, firstAmp);
					query = hash.slice(firstAmp + 1);
				}
			}

			// Only treat the route portion as a query string if it doesn't contain path slashes
			const isRouteQuery = route.includes("=") && !route.includes("/");
			const params = new URLSearchParams(
				query || (isRouteQuery ? route.substring(1) : ""),
			);
			const hashToDelete: string[] = [];
			params.forEach((_, p) => {
				const lower = p.toLowerCase();
				if (
					toRemove.includes(lower) ||
					lower.startsWith("sig") ||
					lower.startsWith("auth") ||
					lower.startsWith("token")
				) {
					hashToDelete.push(p);
				}
			});
			hashToDelete.forEach((p) => params.delete(p));
			const newQuery = params.toString();

			if (query) {
				if (route) {
					url.hash = newQuery ? `${route}?${newQuery}` : route;
				} else {
					url.hash = newQuery ? `#${newQuery}` : "";
				}
			} else if (isRouteQuery) {
				url.hash = newQuery ? `#${newQuery}` : "";
			} else {
				url.hash = route;
			}
		}
		return url.toString();
	} catch (e) {
		return urlStr;
	}
}

function getVideoDomPath(v: HTMLVideoElement): string {
	if (typeof v.id === "string" && v.id) return `#${v.id}`;
	if (typeof v.tagName !== "string") {
		return "video-mock";
	}

	const path: string[] = [];
	let current: HTMLElement | null = v;
	const docBody = typeof document !== "undefined" ? document.body : null;
	while (current && current !== docBody) {
		if (typeof current.tagName !== "string") break;
		let segment = current.tagName.toLowerCase();
		if (typeof current.id === "string" && current.id) {
			segment += `#${current.id}`;
			path.unshift(segment);
			break;
		} else {
			const className = current.className;
			if (typeof className === "string" && className.trim()) {
				const firstClass = className.trim().split(/\s+/)[0];
				if (firstClass && !firstClass.startsWith("mvc-")) {
					segment += `.${firstClass}`;
				}
			}
			let index = 0;
			try {
				let sibling = current.previousElementSibling;
				while (sibling) {
					if (sibling.tagName === current.tagName) {
						index++;
					}
					sibling = sibling.previousElementSibling;
				}
			} catch {}
			segment += `[${index}]`;
		}
		path.unshift(segment);

		// Traverse through shadow root to host if parentElement is null
		const parentNode = current.parentNode;
		const parent =
			current.parentElement ||
			(parentNode && (parentNode as any).host
				? (parentNode as any).host
				: null);
		current = parent as HTMLElement | null;
	}
	return path.join(">");
}
