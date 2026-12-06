import { MVC_CONFIG } from "../config";
import type { StateStore } from "../core/StateStore";
import type { EventBus } from "../events/EventBus";
import {
	clamp,
	clampTime,
	formatDelta,
	formatDuration,
	isPointInRect,
	isPointOnUI,
	shouldBlockGestures,
	vibrate,
} from "../utils";

export class SwipeDetector {
	private isPinching = false;
	private initialDistance = 0;
	private initialZoom = 1;
	private suppressClickUntil = 0;
	private cancelActiveSingleTouch: (() => void) | null = null;

	constructor(
		private readonly eventBus: EventBus,
		private readonly store: StateStore,
	) {}

	public init() {
		this.attachSwipeListeners();
	}

	private attachSwipeListeners() {
		window.addEventListener(
			"touchstart",
			(e) => {
				if (!this.store.settings.gesturesEnabled) return;
				if (this.store.isScreenLocked) return;

				// Handle multi-touch (Pinch to Zoom)
				if (e.touches.length === 2) {
					if (shouldBlockGestures() && this.store.settings.scrollCompatibility)
						return;

					const t1 = e.touches[0];
					const t2 = e.touches[1];

					if (isPointOnUI(t1.target) || isPointOnUI(t2.target)) return;
					if (!this.store.activeVideo?.isConnected) return;
					if (
						!isPointInRect(t1.clientX, t1.clientY, this.store.activeVideo) ||
						!isPointInRect(t2.clientX, t2.clientY, this.store.activeVideo)
					)
						return;

					// Abort any active single-touch swipe cleanly before acquiring pinch
					this.cancelActiveSingleTouch?.();

					// Request to cancel speed boost
					this.eventBus.emit("gesture:cancel-speed-boost", undefined);

					if (this.store.gestureCoordinator.acquire("pinch")) {
						this.isPinching = true;
						this.initialDistance = Math.hypot(
							t2.clientX - t1.clientX,
							t2.clientY - t1.clientY,
						);
						this.initialZoom = this.store.settings.transform.zoom;
					}

					if (e.cancelable) e.preventDefault();
					return;
				}

				if (e.touches.length !== 1) return;

				this.cancelActiveSingleTouch?.();

				const touch = e.touches[0];
				const isTopFrame = !window.top || window.top === window;

				if (
					isTopFrame &&
					(touch.clientX < MVC_CONFIG.EDGE_TOUCH_PROTECTION_PADDING ||
						(typeof window.innerWidth === "number" &&
							touch.clientX >
								window.innerWidth - MVC_CONFIG.EDGE_TOUCH_PROTECTION_PADDING))
				) {
					return;
				}

				if (isPointOnUI(touch.target)) return;
				const video = this.store.activeVideo;
				if (!video?.isConnected) return;
				if (!isPointInRect(touch.clientX, touch.clientY, video)) return;
				if (this.store.gestureCoordinator.hasActiveGesture()) return;

				const touchId = touch.identifier;
				const startX = touch.clientX;
				const startY = touch.clientY;
				const initialTime = video.currentTime;
				const startVolume = video.muted ? 0 : video.volume;
				const startBrightness = this.store.brightness;

				// Which horizontal half did the touch start on?
				const vr = video.getBoundingClientRect();
				const startSide = startX < vr.left + vr.width / 2 ? "left" : "right";

				type GestureMode = "undecided" | "seek" | "volume" | "brightness";
				let mode: GestureMode = "undecided";
				let newTime = initialTime;

				let onTouchMove: (ev: TouchEvent) => void;
				let onTouchEnd: (ev?: TouchEvent) => void;
				let onTouchCancel: (ev?: TouchEvent) => void;

				const finishTouch = (commitSeek: boolean, ev?: TouchEvent) => {
					const hadGesture = mode !== "undecided";
					if (hadGesture) {
						if (ev?.cancelable) {
							ev.preventDefault();
						}
						ev?.stopPropagation?.();
						ev?.stopImmediatePropagation?.();
						this.suppressClickUntil =
							Date.now() + MVC_CONFIG.SWIPE_SUPPRESS_CLICK_DELAY;
					}

					if (mode === "seek") {
						if (commitSeek && newTime !== initialTime) {
							video.currentTime = newTime;
						}
						this.store.gestureCoordinator.release("swipe_seek");
						this.eventBus.emit("ui:gesture-overlay", null);
					}
					if (mode === "volume") {
						this.store.gestureCoordinator.release("volume_control");
					}
					if (mode === "brightness") {
						this.store.gestureCoordinator.release("brightness_control");
					}
					mode = "undecided";
					newTime = initialTime;
					if (this.cancelActiveSingleTouch === abortTouch) {
						this.cancelActiveSingleTouch = null;
					}
					window.removeEventListener("touchmove", onTouchMove as any, true);
					window.removeEventListener("touchend", onTouchEnd as any, true);
					window.removeEventListener("touchcancel", onTouchCancel as any, true);
				};

				const abortTouch = () => finishTouch(false);
				this.cancelActiveSingleTouch = abortTouch;

				onTouchMove = (ev: TouchEvent) => {
					if (this.store.savedPlaybackRate !== undefined || this.isPinching)
						return;
					if (
						!this.store.settings.gesturesEnabled ||
						this.store.isScreenLocked ||
						this.store.activeVideo !== video ||
						!video.isConnected
					) {
						finishTouch(false);
						return;
					}
					const touchMove =
						touchId !== undefined
							? Array.from(ev.touches).find((t) => t.identifier === touchId)
							: ev.touches[0];
					if (!touchMove) return;

					const dx = touchMove.clientX - startX;
					const dy = touchMove.clientY - startY;
					const absDx = Math.abs(dx);
					const absDy = Math.abs(dy);

					// ── Commit to a gesture once threshold is crossed ──────────
					if (mode === "undecided") {
						const overThreshold =
							absDx > MVC_CONFIG.GESTURE_MOVE_THRESHOLD ||
							absDy > MVC_CONFIG.GESTURE_MOVE_THRESHOLD;
						if (!overThreshold) return;

						const needsScrollComp =
							this.store.settings.scrollCompatibility && shouldBlockGestures();

						const isLeftHand = !!this.store.settings.leftHandMode;
						const volumeSide = isLeftHand ? "left" : "right";
						const brightnessSide = isLeftHand ? "right" : "left";

						if (absDx > absDy * 1.5) {
							// Horizontal dominant → seek
							if (!this.store.gestureCoordinator.acquire("swipe_seek")) {
								finishTouch(false);
								return;
							}
							mode = "seek";
						} else if (absDy > absDx * 1.5 && startSide === volumeSide) {
							if (needsScrollComp) {
								this.eventBus.emit("gesture:cancel-speed-boost", undefined);
								finishTouch(false);
								return;
							}
							// Vertical dominant on volume side → volume
							if (!this.store.gestureCoordinator.acquire("volume_control")) {
								finishTouch(false);
								return;
							}
							mode = "volume";
						} else if (absDy > absDx * 1.5 && startSide === brightnessSide) {
							if (needsScrollComp) {
								this.eventBus.emit("gesture:cancel-speed-boost", undefined);
								finishTouch(false);
								return;
							}
							// Vertical dominant on brightness side → brightness
							if (
								!this.store.gestureCoordinator.acquire("brightness_control")
							) {
								finishTouch(false);
								return;
							}
							mode = "brightness";
						} else {
							// Ambiguous — cancel
							finishTouch(false);
							return;
						}

						// Emit event to cancel any active long press speed boost since we committed to a swipe gesture
						this.eventBus.emit("gesture:cancel-speed-boost", undefined);
					}

					if (ev.cancelable) {
						ev.preventDefault();
					}
					ev.stopPropagation?.();
					ev.stopImmediatePropagation?.();

					// ── Seek ───────────────────────────────────────────────────
					if (mode === "seek") {
						let timeChange = dx * MVC_CONFIG.GESTURE_SEEK_SENSITIVITY;
						if (
							Math.abs(timeChange) < MVC_CONFIG.GESTURE_SEEK_DEADZONE ||
							Number.isNaN(video.duration) ||
							video.duration === 0
						) {
							timeChange = 0;
						} else {
							timeChange =
								timeChange -
								Math.sign(timeChange) * MVC_CONFIG.GESTURE_SEEK_DEADZONE;
						}
						if (timeChange === 0) {
							newTime = initialTime;
							this.eventBus.emit("ui:gesture-overlay", null);
						} else {
							newTime = clampTime(initialTime + timeChange, video.duration);
							this.eventBus.emit("ui:gesture-overlay", {
								text: formatDuration(newTime),
								subText: formatDelta(timeChange),
							});
						}
					}

					// ── Volume ─────────────────────────────────────────────────
					if (mode === "volume") {
						// Swipe UP (dy negative) → increase; DOWN → decrease
						const sensitivity =
							1 /
							Math.max(vr.height * MVC_CONFIG.GESTURE_VERTICAL_SENSITIVITY, 1);
						const newVolume = clamp(startVolume - dy * sensitivity, 0, 1.0);
						video.muted = newVolume === 0;
						video.volume = newVolume;
						this.eventBus.emit("ui:volume-changed", { volume: newVolume });
					}

					// ── Brightness ─────────────────────────────────────────────
					if (mode === "brightness") {
						// Swipe UP (dy negative) → increase; DOWN → decrease
						const sensitivity =
							1 /
							Math.max(vr.height * MVC_CONFIG.GESTURE_VERTICAL_SENSITIVITY, 1);
						const newBrightness = clamp(
							startBrightness - dy * sensitivity,
							0.1,
							1.0,
						);
						this.store.brightness = newBrightness;
						this.eventBus.emit("ui:brightness-changed", {
							brightness: newBrightness,
						});
					}
				};

				const matchesActiveTouch = (ev?: TouchEvent) => {
					if (touchId === undefined || !ev?.changedTouches?.length) return true;
					return Array.from(ev.changedTouches).some(
						(t) => t.identifier === touchId,
					);
				};

				onTouchEnd = (ev?: TouchEvent) => {
					if (!matchesActiveTouch(ev)) return;
					finishTouch(true, ev);
				};

				onTouchCancel = (ev?: TouchEvent) => {
					if (!matchesActiveTouch(ev)) return;
					finishTouch(false, ev);
				};

				window.addEventListener("touchmove", onTouchMove as any, {
					passive: false,
					capture: true,
					signal: this.store.abortController.signal,
				});
				window.addEventListener("touchend", onTouchEnd as any, {
					passive: false,
					capture: true,
					signal: this.store.abortController.signal,
				});
				window.addEventListener("touchcancel", onTouchCancel as any, {
					passive: false,
					capture: true,
					signal: this.store.abortController.signal,
				});
			},
			{
				passive: false,
				capture: true,
				signal: this.store.abortController.signal,
			},
		);

		window.addEventListener(
			"touchmove",
			(e) => {
				if (!this.store.settings.gesturesEnabled) return;
				if (this.store.isScreenLocked) return;

				if (this.isPinching && e.touches.length === 2) {
					const t1 = e.touches[0];
					const t2 = e.touches[1];

					const currentDistance = Math.hypot(
						t2.clientX - t1.clientX,
						t2.clientY - t1.clientY,
					);
					const scaleFactor =
						this.initialDistance > 0
							? currentDistance / this.initialDistance
							: 1;
					const newZoom = clamp(this.initialZoom * scaleFactor, 0.5, 3.0);

					this.store.settings.transform.zoom = newZoom;
					this.eventBus.emit("video:transform-need-update", undefined);

					this.eventBus.emit("ui:gesture-overlay", {
						text: `${Math.round(newZoom * 100)}%`,
					});

					if (e.cancelable) e.preventDefault();
				}
			},
			{
				passive: false,
				capture: true,
				signal: this.store.abortController.signal,
			},
		);

		const onTouchEndOrCancel = (ev?: TouchEvent) => {
			if (this.isPinching) {
				if (ev?.cancelable) {
					ev.preventDefault();
				}
				ev?.stopPropagation?.();
				ev?.stopImmediatePropagation?.();
				this.suppressClickUntil =
					Date.now() + MVC_CONFIG.SWIPE_SUPPRESS_CLICK_DELAY;
				this.isPinching = false;
				this.store.gestureCoordinator.release("pinch");
				this.eventBus.emit("ui:gesture-overlay", null);

				// Snap zoom to closest snap point if within threshold
				const snapPoints = MVC_CONFIG.PINCH_SNAP_POINTS;
				const threshold = MVC_CONFIG.PINCH_SNAP_THRESHOLD;
				const currentZoom = this.store.settings.transform.zoom;
				let bestPoint = currentZoom;
				let bestDist = Infinity;

				for (const p of snapPoints) {
					const dist = Math.abs(currentZoom - p);
					if (dist <= threshold && dist < bestDist) {
						bestDist = dist;
						bestPoint = p;
					}
				}

				if (bestDist <= threshold) {
					this.store.settings.transform.zoom = bestPoint;
					this.eventBus.emit("video:transform-need-update", undefined);
					vibrate(15); // Haptic feedback on snap
				}
			}
		};

		window.addEventListener("touchend", onTouchEndOrCancel, {
			passive: false,
			capture: true,
			signal: this.store.abortController.signal,
		});
		window.addEventListener("touchcancel", onTouchEndOrCancel, {
			passive: false,
			capture: true,
			signal: this.store.abortController.signal,
		});

		window.addEventListener(
			"pointermove",
			(e) => {
				if (
					e.pointerType === "touch" &&
					(this.isPinching ||
						this.store.gestureCoordinator.isPointerGestureActive())
				) {
					if (e.cancelable) e.preventDefault();
					e.stopPropagation();
					e.stopImmediatePropagation?.();
				}
			},
			{ capture: true, signal: this.store.abortController.signal },
		);

		window.addEventListener(
			"pointerup",
			(e) => {
				if (
					e.pointerType === "touch" &&
					!isPointOnUI(e.target) &&
					(this.isPinching ||
						this.store.gestureCoordinator.isPointerGestureActive() ||
						Date.now() < this.suppressClickUntil)
				) {
					if (e.cancelable) e.preventDefault();
					e.stopPropagation();
					e.stopImmediatePropagation?.();
				}
			},
			{ capture: true, signal: this.store.abortController.signal },
		);

		const suppressSyntheticMouse = (e: MouseEvent) => {
			if (
				!isPointOnUI(e.target) &&
				(this.isPinching ||
					this.store.gestureCoordinator.isPointerGestureActive() ||
					Date.now() < this.suppressClickUntil)
			) {
				if (e.cancelable) e.preventDefault();
				e.stopPropagation();
				e.stopImmediatePropagation?.();
			}
		};

		window.addEventListener("click", suppressSyntheticMouse, {
			capture: true,
			signal: this.store.abortController.signal,
		});
		window.addEventListener("mousedown", suppressSyntheticMouse, {
			capture: true,
			signal: this.store.abortController.signal,
		});
		window.addEventListener("mouseup", suppressSyntheticMouse, {
			capture: true,
			signal: this.store.abortController.signal,
		});
	}
}
