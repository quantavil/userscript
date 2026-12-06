// src/core/Controller.ts
import { EventBus } from "../events/EventBus";
import { DoubleTapDetector } from "../gestures/DoubleTapDetector";
import { PressDetector } from "../gestures/PressDetector";
import { SwipeDetector } from "../gestures/SwipeDetector";
import { injectStyles } from "../ui/styles/css";
import { UIManager } from "../ui/UIManager";
import { findAllVideos } from "../utils";
import { VideoTracker } from "../video/VideoTracker";
import { VideoTransform } from "../video/VideoTransform";
import { StateStore } from "./StateStore";

export class Controller {
	public readonly eventBus: EventBus;
	public readonly store: StateStore;
	public readonly ui: UIManager;
	public readonly videoTracker: VideoTracker;
	public readonly videoTransform: VideoTransform;
	public readonly swipeDetector: SwipeDetector;
	public readonly pressDetector: PressDetector;
	public readonly doubleTapDetector: DoubleTapDetector;
	private lightObserver?: MutationObserver;

	constructor() {
		if (window.__MVC_INSTANCE) {
			window.__MVC_INSTANCE.destroy();
		}
		window.__MVC_INSTANCE = this;

		this.eventBus = new EventBus();
		this.store = new StateStore(this.eventBus);

		this.ui = new UIManager(this.eventBus, this.store);
		this.videoTracker = new VideoTracker(this.eventBus, this.store);
		this.videoTransform = new VideoTransform(
			this.eventBus,
			this.store,
			this.ui,
		);
		this.swipeDetector = new SwipeDetector(this.eventBus, this.store);
		this.pressDetector = new PressDetector(this.eventBus, this.store);
		this.doubleTapDetector = new DoubleTapDetector(this.eventBus, this.store);

		// Shadow-root observers discover videos before init; they signal here
		this.eventBus.on("controller:init-requested", () => this.init());

		if (document.readyState === "loading") {
			document.addEventListener("DOMContentLoaded", () => this.safeInit(), {
				once: true,
				signal: this.store.abortController.signal,
			});
		} else {
			this.safeInit();
		}
	}

	public safeInit() {
		if (this.store.abortController.signal.aborted) return;
		if (!document.body) {
			clearTimeout(this.store.timers.safeInit);
			this.store.timers.safeInit = setTimeout(() => {
				delete this.store.timers.safeInit;
				this.safeInit();
			}, 50);
			return;
		}

		this.videoTracker.patchAttachShadow();

		if (findAllVideos(document).length > 0) {
			this.init();
			return;
		}

		this.videoTracker.observeShadowRoots(document);

		this.lightObserver = new MutationObserver((mutations) => {
			if (this.store.abortController.signal.aborted) return;
			const hasVideo =
				document.querySelector("video") ||
				Array.from(this.videoTracker.shadowObservers.keys()).some((root) =>
					root.querySelector("video"),
				);
			if (hasVideo) {
				this.init();
				return;
			}
			for (let i = 0; i < mutations.length; i++) {
				const mutation = mutations[i];
				for (let j = 0; j < mutation.addedNodes.length; j++) {
					const node = mutation.addedNodes[j];
					if (node.nodeType === Node.ELEMENT_NODE) {
						this.videoTracker.observeShadowRoots(node as HTMLElement);
					}
				}
			}
		});

		this.lightObserver.observe(document.documentElement, {
			childList: true,
			subtree: true,
		});
	}

	public init() {
		if (this.store.abortController.signal.aborted) return;
		if (this.store.isInitialized) return;
		this.store.isInitialized = true;

		if (this.lightObserver) {
			this.lightObserver.disconnect();
			this.lightObserver = undefined;
		}

		injectStyles();
		this.ui.init();

		this.swipeDetector.init();
		this.pressDetector.init();
		this.doubleTapDetector.init();
		this.videoTracker.init();
	}

	public destroy() {
		this.store.abortController.abort();
		this.pressDetector.cancelLongPressSpeedBoost();
		this.store.flushSettings(true);

		if (this.lightObserver) {
			this.lightObserver.disconnect();
			this.lightObserver = undefined;
		}
		// Every overlay lives outside `wrap`, so each has to be removed by hand —
		// one missed entry leaks a node into the page on re-injection.
		for (const el of [
			this.ui.wrap,
			this.ui.backdrop,
			this.ui.toast,
			this.ui.gestureOverlay,
			this.ui.volumeBar,
			this.ui.brightnessOverlay,
			this.ui.brightnessBar,
			this.ui.doubleTapContainer,
			this.ui.frameEl,
			this.ui.lockShield,
			this.ui.settingsSheet?.dom,
		]) {
			el?.parentElement?.classList?.remove?.("mvc-modal-open");
			el?.remove();
		}
		this.ui.progressBar?.destroy();
		this.ui.stepper?.destroy();

		this.videoTracker.destroy();
		this.videoTransform.destroy();
		this.ui.destroy?.();

		document.getElementById?.("mvc-styles")?.remove?.();
		document.documentElement?.removeAttribute?.("data-mvc-theme");
		document.documentElement?.removeAttribute?.("data-mvc-left-hand");
		document.body?.classList?.remove?.("mvc-modal-open");

		if (window.__MVC_INSTANCE === this) {
			window.__MVC_INSTANCE = undefined;
		}

		for (const k of Object.keys(this.store.timers)) {
			clearTimeout(this.store.timers[k]);
			clearInterval(this.store.timers[k]);
			delete this.store.timers[k];
		}
	}
}
