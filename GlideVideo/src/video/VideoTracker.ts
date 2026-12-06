import { MVC_CONFIG } from "../config";
import type { StateStore } from "../core/StateStore";
// src/video/VideoTracker.ts
import type { EventBus } from "../events/EventBus";
import { debounce, findAllVideos, isPlaying } from "../utils";
import { getVideoAdapter, type VideoAdapter } from "./VideoAdapter";

/**
 * Media events don't bubble, so they can't be caught by a listener on an
 * ancestor — but they do capture. Each of these changes something a reject
 * filter in evaluateActive() depends on.
 */
const REEVALUATE_ON = [
	"play",
	"loadedmetadata",
	"volumechange",
	"loadstart",
	"emptied",
];

export class VideoTracker {
	public intersectionObserver?: IntersectionObserver;
	public mutationObserver?: MutationObserver;
	public resizeObserver?: ResizeObserver;
	public shadowObservers = new Map<ShadowRoot, MutationObserver>();
	private hostToShadows = new WeakMap<Element, Set<ShadowRoot>>();
	private originalAttachShadow?: typeof Element.prototype.attachShadow;
	private patchedAttachShadow?: typeof Element.prototype.attachShadow;
	private initialEvalTimer?: ReturnType<typeof setTimeout>;
	private walkTimer?: ReturnType<typeof setTimeout>;
	private readonly adapter: VideoAdapter = getVideoAdapter();
	private readonly onMediaEvent = () => this.debouncedEvaluate();

	public debouncedEvaluate: (() => void) & { cancel?: () => void };

	constructor(
		private readonly eventBus: EventBus,
		private readonly store: StateStore,
	) {
		this.debouncedEvaluate = debounce(
			this.evaluateActive.bind(this),
			MVC_CONFIG.MUTATION_DEBOUNCE_MS,
			MVC_CONFIG.MUTATION_DEBOUNCE_MAX_MS,
		);
	}

	public init() {
		this.setupObservers();
		this.initialEvalTimer = setTimeout(() => {
			this.initialEvalTimer = undefined;
			if (!this.store.abortController?.signal?.aborted) {
				this.evaluateActive();
			}
		}, MVC_CONFIG.INITIAL_EVAL_DELAY);
	}

	/**
	 * Every video we watch goes through here, so the IntersectionObserver, the
	 * ResizeObserver and the media listeners can never drift apart.
	 *
	 * The ResizeObserver is the important one: a video that is 0x0 or too small
	 * when evaluateActive() first runs gets rejected, but IntersectionObserver
	 * has already reported it as intersecting — so it never fires again and the
	 * video is never reconsidered once the player sizes it. That is the "have to
	 * refresh the page" bug.
	 */
	/**
	 * Tracks every video handed to watchVideo(), not just the ones that became
	 * visible — destroy() used to walk `visibleVideos` and so left listeners on
	 * every video that was watched but never intersected.
	 */
	private readonly watched = new Set<HTMLVideoElement>();

	public watchVideo(v: HTMLVideoElement) {
		this.intersectionObserver?.observe(v);
		this.resizeObserver?.observe(v);
		REEVALUATE_ON.forEach((ev) =>
			v.addEventListener(ev, this.onMediaEvent, { passive: true }),
		);
		this.watched.add(v);
	}

	public unwatchVideo(v: HTMLVideoElement) {
		this.intersectionObserver?.unobserve(v);
		this.resizeObserver?.unobserve(v);
		REEVALUATE_ON.forEach((ev) => v.removeEventListener(ev, this.onMediaEvent));
		this.watched.delete(v);
	}

	public destroy() {
		if (this.initialEvalTimer !== undefined) {
			clearTimeout(this.initialEvalTimer);
			this.initialEvalTimer = undefined;
		}
		if (this.walkTimer !== undefined) {
			clearTimeout(this.walkTimer);
			this.walkTimer = undefined;
		}
		this.pendingAddedElements = [];
		this.isWalkScheduled = false;
		this.debouncedEvaluate.cancel?.();
		if (this.intersectionObserver) this.intersectionObserver.disconnect();
		if (this.mutationObserver) this.mutationObserver.disconnect();
		if (this.resizeObserver) this.resizeObserver.disconnect();
		this.shadowObservers.forEach((obs) => obs.disconnect());
		this.shadowObservers.clear();
		// Nothing after this point may be skipped — a throw here would leave the
		// attachShadow patch installed.
		this.watched.forEach((v) => {
			if (typeof v?.removeEventListener !== "function") return;
			REEVALUATE_ON.forEach((ev) => v.removeEventListener(ev, this.onMediaEvent));
		});
		this.watched.clear();
		if (
			this.originalAttachShadow &&
			Element.prototype.attachShadow === this.patchedAttachShadow
		) {
			Element.prototype.attachShadow = this.originalAttachShadow;
		}
		this.originalAttachShadow = undefined;
		this.patchedAttachShadow = undefined;
	}

	private getEligibleMetrics(
		v: HTMLVideoElement,
	): { area: number; rect: DOMRect } | null {
		if (getComputedStyle(v).visibility === "hidden") return null;
		if (this.adapter.shouldIgnoreVideo(v)) return null;

		const r = v.getBoundingClientRect();
		// Active GlideVideo rotation/zoom-out transforms can shrink getBoundingClientRect()
		// below thresholds; use layout box size as a floor for the active transformed video.
		let width = r.width;
		let height = r.height;
		if (v === this.store.activeVideo) {
			const t = this.store.settings?.transform;
			if (t && (t.zoom < 1 || (t.rot || 0) % 180 !== 0)) {
				width = Math.max(width, v.clientWidth || 0);
				height = Math.max(height, v.clientHeight || 0);
			}
		}

		const area = width * height;
		if (
			area < MVC_CONFIG.MIN_VIDEO_AREA ||
			height < MVC_CONFIG.MIN_VIDEO_HEIGHT
		) {
			return null;
		}

		if (
			v.closest?.("a") &&
			(width < MVC_CONFIG.LINKED_VIDEO_MIN_WIDTH ||
				height < MVC_CONFIG.LINKED_VIDEO_MIN_HEIGHT)
		) {
			return null;
		}

		if (height < MVC_CONFIG.SMALL_MUTED_VIDEO_HEIGHT && v.muted) {
			return null;
		}

		return { area, rect: r };
	}

	// ── Active-video selection ──────────────────────────────────────────────
	public evaluateActive() {
		if (this.store.abortController?.signal?.aborted) return;

		if (
			this.store.activeVideo &&
			isPlaying(this.store.activeVideo) &&
			this.store.activeVideo.isConnected &&
			this.store.visibleVideos.has(this.store.activeVideo)
		) {
			const metrics = this.getEligibleMetrics(this.store.activeVideo);
			if (metrics) {
				const { rect: r } = metrics;
				if (
					r.bottom > 0 &&
					r.top < window.innerHeight &&
					(r.right === undefined || r.right > 0) &&
					(r.left === undefined || r.left < window.innerWidth)
				) {
					return;
				}
			}
		}

		let best: HTMLVideoElement | null = null;
		let bestScore = -1;
		const viewArea = window.innerWidth * window.innerHeight;

		for (const v of this.store.visibleVideos.keys()) {
			if (!v.isConnected) {
				this.store.visibleVideos.delete(v);
				continue;
			}
			const metrics = this.getEligibleMetrics(v);
			if (!metrics) continue;

			const score = metrics.area + (isPlaying(v) ? viewArea * 2 : 0);
			if (score > bestScore) {
				best = v;
				bestScore = score;
			}
		}

		if (this.store.activeVideo !== best) {
			this.eventBus.emit("control:visibility-requested", { visible: false });
			this.store.setActiveVideo(best);
		}
	}

	// ── Observers ───────────────────────────────────────────────────────────
	public setupObservers() {
		this.intersectionObserver = new IntersectionObserver(
			(e) => this.handleIntersection(e),
			{ threshold: 0.05 },
		);
		// A video growing into eligibility fires no IntersectionObserver entry
		this.resizeObserver = new ResizeObserver(() => this.debouncedEvaluate());
		findAllVideos(document).forEach((v) => this.watchVideo(v));
		// Watch videos inside pre-init (including closed) shadow roots
		for (const shadowRoot of this.shadowObservers.keys()) {
			findAllVideos(shadowRoot).forEach((v) => this.watchVideo(v));
		}

		this.mutationObserver = new MutationObserver((m) => this.handleMutation(m));
		const root = document.body || document.documentElement;
		this.mutationObserver.observe(root, {
			childList: true,
			subtree: true,
			attributes: true,
			attributeFilter: ["style", "class", "hidden"],
		});

		this.observeShadowRoots(document);
	}

	public handleIntersection(entries: IntersectionObserverEntry[]) {
		let needsReevaluation = false;
		entries.forEach((entry) => {
			const target = entry.target as HTMLVideoElement;
			if (entry.isIntersecting) {
				if (!this.store.visibleVideos.has(target)) {
					this.store.visibleVideos.set(target, true);
					needsReevaluation = true;
				}
			} else {
				if (this.store.visibleVideos.has(target)) {
					this.store.visibleVideos.delete(target);
					if (target === this.store.activeVideo) {
						if (this.store.activeVideo !== null) {
							this.eventBus.emit("control:visibility-requested", {
								visible: false,
							});
							this.store.setActiveVideo(null);
						}
					}
					needsReevaluation = true;
				}
			}
		});
		if (needsReevaluation) this.debouncedEvaluate();
	}

	private pendingAddedElements: HTMLElement[] = [];
	private isWalkScheduled = false;

	public handleMutation(mutations: MutationRecord[]) {
		if (this.store.abortController?.signal?.aborted) return;

		let activeVideoRemoved = false;
		let removedNodesPresent = false;
		let attributeChanged = false;

		// Collect videos and elements re-added in the same mutation batch so DOM
		// reparenting (including closed shadow-root hosts) does not tear down activeVideo.
		const readdedVideos = new Set<HTMLVideoElement>();
		const readdedElements = new Set<HTMLElement>();
		mutations.forEach((mutation) => {
			if (mutation.type !== "attributes" && mutation.addedNodes.length) {
				mutation.addedNodes.forEach((node) => {
					if (node.nodeType === 1) {
						const el = node as HTMLElement;
						this.pendingAddedElements.push(el);
						if (el.isConnected !== false) {
							readdedElements.add(el);
							findAllVideos(el).forEach((v) => readdedVideos.add(v));
							this.collectTrackedShadowVideos(el, readdedVideos, readdedElements);
						}
					}
				});
			}
		});

		mutations.forEach((mutation) => {
			if (mutation.type === "attributes") {
				const target = mutation.target as HTMLElement;
				if (
					target.tagName === "VIDEO" ||
					target.querySelector?.("video") ||
					this.hostToShadows.has(target) ||
					(this.store.activeVideo && target.contains?.(this.store.activeVideo))
				) {
					attributeChanged = true;
				}
				return;
			}

			if (mutation.removedNodes.length) {
				mutation.removedNodes.forEach((node) => {
					if (node.nodeType === 1) {
						const el = node as HTMLElement;
						const videos = findAllVideos(el);
						const closedShadowVideos = this.cleanupShadowObserversFor(
							el,
							readdedElements,
						);
						const allRemoved =
							closedShadowVideos.length > 0
								? [...videos, ...closedShadowVideos]
								: videos;
						if (allRemoved.length) {
							allRemoved.forEach((v) => {
								if (readdedVideos.has(v)) return;
								removedNodesPresent = true;
								this.unwatchVideo(v);
								this.store.visibleVideos.delete(v);
								if (v === this.store.activeVideo) activeVideoRemoved = true;
							});
						}
					}
				});
			}
		});

		if (activeVideoRemoved) {
			this.store.setActiveVideo(null);
		}

		if (
			removedNodesPresent ||
			attributeChanged ||
			(this.store.activeVideo && !this.store.activeVideo.isConnected)
		) {
			this.debouncedEvaluate();
		}

		if (this.pendingAddedElements.length > 0 && !this.isWalkScheduled) {
			this.isWalkScheduled = true;
			// setTimeout rather than requestAnimationFrame: rAF is paused in
			// hidden tabs, which would stall discovery of videos added while
			// the page is backgrounded
			this.walkTimer = setTimeout(() => {
				this.walkTimer = undefined;
				this.isWalkScheduled = false;
				if (this.store.abortController?.signal?.aborted) {
					this.pendingAddedElements = [];
					return;
				}
				const elements = this.pendingAddedElements;
				this.pendingAddedElements = [];
				let videoAdded = false;

				for (let i = 0; i < elements.length; i++) {
					const el = elements[i];
					if (el.isConnected === false) continue;
					const videos = findAllVideos(el);
					if (videos.length > 0) {
						videos.forEach((v) => {
							this.watchVideo(v);
							videoAdded = true;
						});
					}
					this.observeShadowRoots(el);
				}

				if (videoAdded) {
					this.debouncedEvaluate();
				}
			}, 0);
		}
	}

	// ── Shadow DOM Observers ────────────────────────────────────────────────
	public observeShadowRoots(root: Node | ShadowRoot) {
		const walk = (node: Node) => {
			if (!node) return;
			if (node.nodeType === 1) {
				const el = node as HTMLElement;
				if (el.shadowRoot) {
					this.trackShadowHost(el, el.shadowRoot);
					this.setupShadowRootObserver(el.shadowRoot);
					walk(el.shadowRoot);
				}
			}
			const children = (node as any).childNodes;
			if (children) {
				for (let i = 0; i < children.length; i++) {
					walk(children[i]);
				}
			}
		};
		walk(root);
	}

	private trackShadowHost(host: Element, shadowRoot: ShadowRoot) {
		let set = this.hostToShadows.get(host);
		if (!set) {
			set = new Set();
			this.hostToShadows.set(host, set);
		}
		set.add(shadowRoot);
	}

	public setupShadowRootObserver(shadowRoot: ShadowRoot) {
		const host = (shadowRoot as any).host as Element | undefined;
		if (host) {
			this.trackShadowHost(host, shadowRoot);
		}
		if (this.shadowObservers.has(shadowRoot)) {
			if (this.store.isInitialized) {
				findAllVideos(shadowRoot).forEach((v) => this.watchVideo(v));
			}
			return;
		}
		const observer = new MutationObserver((m) => {
			if (this.store.abortController?.signal?.aborted) return;
			if (!this.store.isInitialized) {
				if (shadowRoot.querySelector("video")) {
					this.eventBus.emit("controller:init-requested", undefined);
				} else {
					for (let i = 0; i < m.length; i++) {
						const mutation = m[i];
						for (let j = 0; j < mutation.addedNodes.length; j++) {
							const node = mutation.addedNodes[j];
							if (node.nodeType === Node.ELEMENT_NODE) {
								const el = node as HTMLElement;
								if (el.tagName === "VIDEO" || el.querySelector?.("video")) {
									this.eventBus.emit("controller:init-requested", undefined);
									return;
								}
								this.observeShadowRoots(el);
							}
						}
					}
				}
			} else {
				this.handleMutation(m);
			}
		});
		observer.observe(shadowRoot, {
			childList: true,
			subtree: true,
			attributes: true,
			attributeFilter: ["style", "class", "hidden"],
		});
		this.shadowObservers.set(shadowRoot, observer);

		if (this.store.isInitialized) {
			findAllVideos(shadowRoot).forEach((v) => this.watchVideo(v));
			this.observeShadowRoots(shadowRoot);
		} else {
			if (findAllVideos(shadowRoot).length > 0) {
				this.eventBus.emit("controller:init-requested", undefined);
			} else {
				this.observeShadowRoots(shadowRoot);
			}
		}
	}

	public patchAttachShadow() {
		const proto = Element.prototype;
		if (proto.attachShadow && (proto.attachShadow as any).__mvc_patched) return;

		this.originalAttachShadow = proto.attachShadow;
		const originalAttachShadow = this.originalAttachShadow;
		const newAttachShadow = function (this: Element, init: ShadowRootInit) {
			const shadowRoot = originalAttachShadow.call(this, init);
			if (init) {
				setTimeout(() => {
					const instance = window.__MVC_INSTANCE;
					if (
						instance?.videoTracker &&
						!instance.store?.abortController?.signal?.aborted
					) {
						instance.videoTracker.trackShadowHost(this, shadowRoot);
						instance.videoTracker.setupShadowRootObserver(shadowRoot);
					}
				}, 0);
			}
			return shadowRoot;
		};
		(newAttachShadow as any).__mvc_patched = true;
		this.patchedAttachShadow = newAttachShadow;
		(proto as { attachShadow: any }).attachShadow = newAttachShadow;
	}

	private collectTrackedShadowVideos(
		element: HTMLElement,
		videos: Set<HTMLVideoElement>,
		elements: Set<HTMLElement>,
	) {
		const walk = (node: Node) => {
			if (node.nodeType === 1) {
				const el = node as HTMLElement;
				elements.add(el);
				const trackedRoots = this.hostToShadows.get(el);
				if (trackedRoots) {
					for (const root of trackedRoots) {
						findAllVideos(root).forEach((v) => videos.add(v));
						walk(root);
					}
				}
			}
			const children = (node as any).childNodes;
			if (children) {
				for (let i = 0; i < children.length; i++) {
					walk(children[i]);
				}
			}
		};
		walk(element);
	}

	private cleanupShadowObserversFor(
		element: HTMLElement,
		readdedElements?: Set<HTMLElement>,
	): HTMLVideoElement[] {
		const collectedVideos: HTMLVideoElement[] = [];
		const detachShadowRoot = (shadowRoot: ShadowRoot) => {
			const observer = this.shadowObservers.get(shadowRoot);
			if (observer) {
				observer.disconnect();
				this.shadowObservers.delete(shadowRoot);
			}
			collectedVideos.push(...findAllVideos(shadowRoot));
			walk(shadowRoot);
		};
		const walk = (node: Node) => {
			if (node.nodeType === 1) {
				const el = node as HTMLElement;
				if (readdedElements?.has(el)) return;
				const handledRoots = new Set<ShadowRoot>();
				if (el.shadowRoot) {
					handledRoots.add(el.shadowRoot);
					detachShadowRoot(el.shadowRoot);
				}
				const trackedRoots = this.hostToShadows.get(el);
				if (trackedRoots) {
					for (const root of trackedRoots) {
						if (!handledRoots.has(root)) {
							detachShadowRoot(root);
						}
					}
					this.hostToShadows.delete(el);
				}
			}
			const children = (node as any).childNodes;
			if (children) {
				for (let i = 0; i < children.length; i++) {
					walk(children[i]);
				}
			}
		};
		walk(element);
		return collectedVideos;
	}
}
