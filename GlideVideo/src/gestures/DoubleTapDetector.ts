import { MVC_CONFIG } from "../config";
import type { StateStore } from "../core/StateStore";
// src/gestures/DoubleTapDetector.ts
import type { EventBus } from "../events/EventBus";
import { isPointOnUI, vibrate } from "../utils";

export class DoubleTapDetector {
	private lastTapTime = 0;
	private lastTapX = 0;
	private lastTapY = 0;
	private lastTapSide: "left" | "right" | null = null;
	private tapCount = 0;
	private suppressTapUntil = 0;

	constructor(
		private readonly eventBus: EventBus,
		private readonly store: StateStore,
	) {}

	public init() {
		this.attachListeners();
	}

	private attachListeners() {
		window.addEventListener(
			"pointerdown",
			(e) => {
				if (e.isPrimary === false) return;
				const video = this.store.activeVideo;
				if (!video || !this.store.canStartTouchGesture(e)) return;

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

				// Check if touch is on active video with top/bottom safety margin (12% of height, max 48px)
				const r = video.getBoundingClientRect();
				const margin = Math.min(r.height * 0.12, 48);
				if (
					e.clientX < r.left ||
					e.clientX > r.right ||
					e.clientY < r.top + margin ||
					e.clientY > r.bottom - margin
				)
					return;

				const now = Date.now();
				const x = e.clientX;
				const y = e.clientY;
				const isLeft = x < r.left + r.width / 2;
				const side: "left" | "right" = isLeft ? "left" : "right";

				const timeDiff = now - this.lastTapTime;
				const distDiff = Math.hypot(x - this.lastTapX, y - this.lastTapY);

				const isDoubleTap =
					timeDiff < MVC_CONFIG.DOUBLE_TAP_DELAY &&
					distDiff < MVC_CONFIG.DOUBLE_TAP_MAX_DISTANCE &&
					side === this.lastTapSide;

				if (isDoubleTap) {
					if (!this.store.gestureCoordinator.acquire("double_tap")) {
						return;
					}

					// Intercept event to block site double-tap handlers (e.g. fullscreen)
					e.preventDefault();
					e.stopPropagation();

					clearTimeout(this.store.timers.doubleTapClear);
					this.store.timers.doubleTapClear = setTimeout(() => {
						this.store.gestureCoordinator.release("double_tap");
					}, MVC_CONFIG.DOUBLE_TAP_LOCK_RELEASE_MS);

					// Cancel pending single-click
					if (this.store.timers.videoClick) {
						clearTimeout(this.store.timers.videoClick);
						this.store.timers.videoClick = undefined;
					}

					// Increment tap count / accumulation
					this.tapCount++;
					const skipSeconds = this.store.settings.skipSeconds || 10;
					const accumulated = (this.tapCount - 1) * skipSeconds;

					// Trigger skip
					const dir = side === "left" ? -1 : 1;
					this.eventBus.emit("video:skip-requested", {
						dir,
						customSeconds: skipSeconds,
					});

					// Visual & haptic feedback
					vibrate(15);
					this.eventBus.emit("video:double-tap-skipped", {
						side,
						x,
						y,
						seconds: accumulated,
					});

					// Reset accumulation timer
					clearTimeout(this.store.timers.doubleTapAccumulation);
					this.store.timers.doubleTapAccumulation = setTimeout(() => {
						this.tapCount = 0;
					}, MVC_CONFIG.DOUBLE_TAP_RESET_DELAY);
				} else {
					// It's the first tap
					this.tapCount = 1;
					clearTimeout(this.store.timers.doubleTapAccumulation);
				}

				this.lastTapTime = now;
				this.lastTapX = x;
				this.lastTapY = y;
				this.lastTapSide = side;
			},
			{ capture: true, signal: this.store.abortController.signal },
		);

		const isSuppressingTap = (e: Event) =>
			!isPointOnUI(e.target) &&
			(this.store.isDoubleTapping || Date.now() < this.suppressTapUntil);

		// Intercept pointerup, touchend, and click events for the second tap
		window.addEventListener(
			"pointerup",
			(e) => {
				if (e.pointerType === "touch" && isSuppressingTap(e)) {
					e.preventDefault();
					e.stopPropagation();
					e.stopImmediatePropagation?.();
					if (this.store.isDoubleTapping) {
						this.suppressTapUntil =
							Date.now() + MVC_CONFIG.DOUBLE_TAP_LOCK_RELEASE_MS;
						clearTimeout(this.store.timers.doubleTapClear);
						this.store.gestureCoordinator.release("double_tap");
					}
				}
			},
			{ capture: true, signal: this.store.abortController.signal },
		);

		window.addEventListener(
			"pointercancel",
			(e) => {
				if (e.pointerType === "touch" && this.store.isDoubleTapping) {
					clearTimeout(this.store.timers.doubleTapClear);
					this.store.gestureCoordinator.release("double_tap");
				}
			},
			{ capture: true, signal: this.store.abortController.signal },
		);

		window.addEventListener(
			"touchend",
			(e) => {
				if (isSuppressingTap(e)) {
					e.preventDefault();
					e.stopPropagation();
					e.stopImmediatePropagation?.();
				}
			},
			{ capture: true, signal: this.store.abortController.signal },
		);

		window.addEventListener(
			"click",
			(e) => {
				if (e.isTrusted && isSuppressingTap(e)) {
					e.preventDefault();
					e.stopPropagation();
					e.stopImmediatePropagation?.();
				}
			},
			{ capture: true, signal: this.store.abortController.signal },
		);

		window.addEventListener(
			"dblclick",
			(e) => {
				if (isSuppressingTap(e)) {
					e.preventDefault();
					e.stopPropagation();
					e.stopImmediatePropagation?.();
				}
			},
			{ capture: true, signal: this.store.abortController.signal },
		);
	}
}
