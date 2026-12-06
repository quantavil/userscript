import { MVC_CONFIG } from "../config";
import type { StateStore } from "../core/StateStore";
// src/gestures/PressDetector.ts
import type { EventBus } from "../events/EventBus";
import {
	isPointInRect,
	isPointOnUI,
	shouldBlockGestures,
	vibrate,
} from "../utils";

export class PressDetector {
	public inLongPressGesture = false;
	private suppressClickUntil = 0;
	private activePointerId: number | undefined;
	private boostedVideo: HTMLVideoElement | null = null;

	constructor(
		private readonly eventBus: EventBus,
		private readonly store: StateStore,
	) {
		// Listen to requests to cancel the booster
		this.eventBus.on("gesture:cancel-speed-boost", () => {
			this.cancelLongPressSpeedBoost();
		});
		this.eventBus.on("video:active-changed", () => {
			this.cancelLongPressSpeedBoost();
		});
	}

	public init() {
		this.attachLongPressListeners();
	}

	public cancelLongPressSpeedBoost() {
		if (this.store.timers.longPressSpeed) {
			clearTimeout(this.store.timers.longPressSpeed);
			this.store.timers.longPressSpeed = undefined;
		}
		if (this.inLongPressGesture) {
			const restoreRate = this.store.savedPlaybackRate ?? 1.0;
			if (this.boostedVideo && this.boostedVideo === this.store.activeVideo) {
				this.eventBus.emit("video:rate-change-requested", {
					rate: restoreRate,
					saveToSettings: false,
				});
			} else if (this.boostedVideo) {
				this.boostedVideo.playbackRate = restoreRate;
			}
			this.eventBus.emit("ui:gesture-overlay", null);
			this.inLongPressGesture = false;
		}
		this.store.gestureCoordinator.release("speed_boost");
		this.store.savedPlaybackRate = undefined;
		this.activePointerId = undefined;
		this.boostedVideo = null;
	}

	private attachLongPressListeners() {
		let startX = 0;
		let startY = 0;

		window.addEventListener(
			"pointerdown",
			(e) => {
				if (e.isPrimary === false) return;
				if (this.inLongPressGesture || this.store.timers.longPressSpeed) {
					this.cancelLongPressSpeedBoost();
				}
				const video = this.store.activeVideo;
				if (!video || !this.store.canStartTouchGesture(e)) return;
				const targetEl = e.target as Element | null;
				if (
					targetEl?.closest?.(
						"button, input, select, textarea, a, [role='button'], [role='slider']",
					)
				) {
					return;
				}

				const isTopFrame = !window.top || window.top === window;
				if (
					isTopFrame &&
					(e.clientX < MVC_CONFIG.EDGE_TOUCH_PROTECTION_PADDING ||
						(typeof window.innerWidth === "number" &&
							e.clientX >
								window.innerWidth - MVC_CONFIG.EDGE_TOUCH_PROTECTION_PADDING))
				) {
					return;
				}

				if (!isPointInRect(e.clientX, e.clientY, video)) return;

				this.cancelLongPressSpeedBoost();
				this.activePointerId = e.pointerId;
				startX = e.clientX;
				startY = e.clientY;

				this.store.timers.longPressSpeed = setTimeout(() => {
					this.store.timers.longPressSpeed = undefined;
					if (this.store.abortController.signal.aborted) return;
					if (
						!this.store.settings.gesturesEnabled ||
						this.store.isScreenLocked ||
						shouldBlockGestures() ||
						this.store.activeVideo !== video ||
						!video.isConnected ||
						(typeof document !== "undefined" &&
							document.visibilityState === "hidden")
					) {
						return;
					}
					if (this.store.gestureCoordinator.acquire("speed_boost")) {
						this.inLongPressGesture = true;
						this.boostedVideo = video;
						this.store.savedPlaybackRate = video.playbackRate;
						this.eventBus.emit("video:rate-change-requested", {
							rate: MVC_CONFIG.GESTURE_SPEED_BOOST,
							saveToSettings: false,
						});
						this.eventBus.emit("ui:gesture-overlay", {
							text: `${MVC_CONFIG.GESTURE_SPEED_BOOST}x`,
						});
						vibrate(MVC_CONFIG.LONG_PRESS_VIBRATE_MS);
					}
				}, MVC_CONFIG.LONG_PRESS_DURATION_MS);
			},
			{ capture: true, signal: this.store.abortController.signal },
		);

		window.addEventListener(
			"pointermove",
			(e) => {
				if (
					e.pointerType !== "touch" ||
					!this.store.timers.longPressSpeed ||
					this.inLongPressGesture
				)
					return;
				if (
					this.activePointerId !== undefined &&
					e.pointerId !== undefined &&
					e.pointerId !== this.activePointerId
				)
					return;
				const dx = e.clientX - startX;
				const dy = e.clientY - startY;
				if (
					Math.abs(dx) > MVC_CONFIG.LONG_PRESS_MOVE_TOLERANCE ||
					Math.abs(dy) > MVC_CONFIG.LONG_PRESS_MOVE_TOLERANCE
				) {
					this.cancelLongPressSpeedBoost();
				}
			},
			{
				capture: true,
				passive: true,
				signal: this.store.abortController.signal,
			},
		);

		window.addEventListener(
			"pointerup",
			(e) => {
				if (e.pointerType !== "touch") return;
				if (
					this.activePointerId !== undefined &&
					e.pointerId !== undefined &&
					e.pointerId !== this.activePointerId
				)
					return;
				if (this.inLongPressGesture) {
					if (!isPointOnUI(e.target)) {
						if (e.cancelable) e.preventDefault();
						e.stopPropagation();
						e.stopImmediatePropagation?.();
						this.suppressClickUntil =
							Date.now() + MVC_CONFIG.SWIPE_SUPPRESS_CLICK_DELAY;
					}
					this.cancelLongPressSpeedBoost();
				} else {
					if (this.store.timers.longPressSpeed) {
						clearTimeout(this.store.timers.longPressSpeed);
						this.store.timers.longPressSpeed = undefined;
					}
					this.activePointerId = undefined;
				}
			},
			{ capture: true, signal: this.store.abortController.signal },
		);

		const suppressMouseAfterBoost = (e: Event) => {
			if (Date.now() < this.suppressClickUntil && !isPointOnUI(e.target)) {
				if (e.cancelable) e.preventDefault();
				e.stopPropagation();
				e.stopImmediatePropagation?.();
			}
		};

		["click", "mousedown", "mouseup"].forEach((ev) => {
			window.addEventListener(ev, suppressMouseAfterBoost, {
				capture: true,
				signal: this.store.abortController.signal,
			});
		});

		window.addEventListener(
			"pointercancel",
			(e) => {
				if (e.pointerType !== "touch") return;
				if (
					this.activePointerId !== undefined &&
					e.pointerId !== undefined &&
					e.pointerId !== this.activePointerId
				)
					return;
				this.cancelLongPressSpeedBoost();
			},
			{ capture: true, signal: this.store.abortController.signal },
		);

		const onTouchEndFallback = (e: TouchEvent) => {
			if (
				e.touches.length === 0 &&
				(this.inLongPressGesture || this.store.timers.longPressSpeed)
			) {
				this.cancelLongPressSpeedBoost();
			}
		};
		window.addEventListener("touchend", onTouchEndFallback, {
			capture: true,
			passive: true,
			signal: this.store.abortController.signal,
		});
		window.addEventListener("touchcancel", onTouchEndFallback, {
			capture: true,
			passive: true,
			signal: this.store.abortController.signal,
		});

		window.addEventListener(
			"pagehide",
			() => this.cancelLongPressSpeedBoost(),
			{ signal: this.store.abortController.signal },
		);

		window.addEventListener(
			"blur",
			() => this.cancelLongPressSpeedBoost(),
			{ signal: this.store.abortController.signal },
		);

		if (typeof document !== "undefined" && document.addEventListener) {
			document.addEventListener(
				"visibilitychange",
				() => {
					if (document.visibilityState === "hidden") {
						this.cancelLongPressSpeedBoost();
					}
				},
				{ signal: this.store.abortController.signal },
			);
		}

		window.addEventListener(
			"contextmenu",
			(e) => {
				if (
					this.store.settings.gesturesEnabled &&
					(this.store.timers.longPressSpeed || this.inLongPressGesture)
				) {
					e.preventDefault();
					e.stopPropagation();
				}
			},
			{ capture: true, signal: this.store.abortController.signal },
		);
	}
}
