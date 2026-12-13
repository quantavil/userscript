import { extractPreviewFromCard, findPreviewWrap, primaryMediaInCard } from './detect';
import type { Diagnostics } from './diagnostics';
import type { CardDiagLabel, PreviewSource, SiteRule } from './types';

interface RankedItem<T> {
  item: T;
  ratio: number;
}

/**
 * Ranks visible items at or above `minRatio` by combining intersection ratio,
 * viewport-center proximity, and an active-slot hysteresis bonus.
 */
export function pickTop<T>(
  items: ReadonlyArray<RankedItem<T>>,
  max: number,
  minRatio: number,
  activeSlots?: ReadonlyMap<T, unknown> | ReadonlySet<T>,
): T[] {
  const vh = typeof window !== 'undefined' ? window.innerHeight || 800 : 800;
  const centerY = vh / 2;
  return items
    .filter((c) => c.ratio >= minRatio)
    .map((c) => {
      const maybeEl = c.item as { getBoundingClientRect?: () => DOMRect } | null;
      const rect = maybeEl?.getBoundingClientRect?.();
      const dist =
        rect && rect.height > 0 ? Math.abs(rect.top + rect.height / 2 - centerY) / vh : 0;
      const sticky = activeSlots?.has(c.item) ? 12 : 0;
      return { item: c.item, score: c.ratio * 100 - dist * 25 + sticky };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, Math.max(0, max))
    .map((c) => c.item);
}

export type HoverDiscoveryState = 'idle' | 'probing' | 'supported' | 'unsupported';

export interface PreviewPoolOptions {
  maxActive: number;
  minRatio?: number;
  dwellMs?: number;
  hoverProbeMs?: number;
  rule?: SiteRule | null;
  diagnostics: Diagnostics;
  isTouch?: boolean;
  hoverProbeEnabled?: boolean;
  saveData?: () => boolean;
  isHidden?: () => boolean;
  createVideo?: () => HTMLVideoElement;
  baseUrl?: string;
}

interface TrackedCard {
  card: HTMLElement;
  wrap: HTMLElement;
  ratio: number;
  lastDiag: CardDiagLabel | null;
}

interface SavedVideoProps {
  muted: boolean;
  defaultMuted: boolean;
  loop: boolean;
  playsInline: boolean;
  hadSrc: boolean;
  hydratedLazy: boolean;
}

interface ActiveSlot {
  source: PreviewSource;
  video: HTMLVideoElement | null;
  owned: boolean;
  addedPositioned: boolean;
  addedBlock: boolean;
  savedProps: SavedVideoProps | null;
  hoverTimer?: number;
  cleanup: () => void;
}

const DEFAULT_MIN_RATIO = 0.5;
const DEFAULT_DWELL_MS = 160;
const DEFAULT_HOVER_PROBE_MS = 400;
const MAX_ATTEMPTS = 2;
const RETRY_DELAY_MS = 1500;
const HOST_VIDEO_CEILING = 32;

function defaultSaveData(): boolean {
  if (typeof navigator === 'undefined') return false;
  return (
    (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true
  );
}

function defaultCreateVideo(): HTMLVideoElement {
  const video = document.createElement('video');
  video.className = 'up-video';
  video.dataset.upOwned = '1';
  video.muted = true;
  video.defaultMuted = true;
  video.loop = true;
  video.playsInline = true;
  video.preload = 'metadata';
  video.disablePictureInPicture = true;
  video.disableRemotePlayback = true;
  video.setAttribute('x-webkit-airplay', 'deny');
  video.setAttribute('aria-hidden', 'true');
  return video;
}

function fireHoverEvents(
  card: HTMLElement,
  wrap: HTMLElement,
  media: HTMLElement | null,
  entering: boolean,
): void {
  const bubbleTarget = media ?? wrap;
  const enterTargets = Array.from(new Set([media, wrap, card].filter(Boolean) as HTMLElement[]));
  const bubbleTypes = entering
    ? ['pointerover', 'mouseover', 'mousemove']
    : ['pointerout', 'mouseout'];
  const directTypes = entering ? ['pointerenter', 'mouseenter'] : ['pointerleave', 'mouseleave'];

  const dispatch = (el: HTMLElement, type: string, bubbles: boolean): void => {
    const win = el.ownerDocument?.defaultView ?? (typeof window !== 'undefined' ? window : null);
    const PointerCtor =
      win?.PointerEvent ?? (typeof PointerEvent === 'function' ? PointerEvent : null);
    const MouseCtor = win?.MouseEvent ?? (typeof MouseEvent === 'function' ? MouseEvent : null);
    const EventCtor = win?.Event ?? Event;
    try {
      const Evt =
        type.startsWith('pointer') && PointerCtor ? PointerCtor : (MouseCtor ?? EventCtor);
      el.dispatchEvent(new Evt(type, { bubbles, cancelable: true }));
    } catch {
      try {
        el.dispatchEvent(new EventCtor(type, { bubbles, cancelable: true }));
      } catch {
        // Ignore unsupported synthetic hover event.
      }
    }
  };

  for (const type of bubbleTypes) dispatch(bubbleTarget, type, true);
  for (const el of enterTargets) {
    for (const type of directTypes) dispatch(el, type, false);
  }
}

function matchesCspBlockedUri(sourceUrl: string, blockedUri: string): boolean {
  if (!sourceUrl.startsWith(blockedUri)) return false;
  if (blockedUri.endsWith('/')) return true;
  const next = sourceUrl[blockedUri.length];
  return next === undefined || next === '/' || next === '?' || next === '#';
}

export class PreviewPool {
  private maxActive: number;
  private readonly minRatio: number;
  private readonly dwellMs: number;
  private readonly hoverProbeMs: number;
  private readonly rule: SiteRule | null;
  private readonly diag: Diagnostics;
  private readonly isTouch: boolean;
  private hoverProbeEnabled: boolean;
  private readonly saveData: () => boolean;
  private readonly isHidden: () => boolean;
  private readonly createVideo: () => HTMLVideoElement;
  private readonly explicitBaseUrl: string | undefined;

  private readonly io: IntersectionObserver | null;
  private readonly tracked = new Map<HTMLElement, TrackedCard>();
  private readonly cardToWrap = new WeakMap<HTMLElement, HTMLElement>();
  private sourceCache = new WeakMap<HTMLElement, PreviewSource>();
  private readonly slots = new Map<HTMLElement, ActiveSlot>();
  private readonly attempts = new Map<HTMLElement, number>();
  private readonly blocked = new Set<HTMLElement>();
  private readonly retryTimers = new Map<HTMLElement, number>();
  private dwellTimer: number | null = null;
  private probeTimer: number | null = null;
  private destroyed = false;
  private autoplayLocked = false;
  private hoverState: HoverDiscoveryState = 'idle';

  private readonly onVisibility = (): void => {
    if (this.isHidden()) {
      this.stopAll();
    } else {
      this.scheduleReconcile();
    }
  };

  private readonly removeGestureListeners = (): void => {
    if (typeof document === 'undefined') return;
    document.removeEventListener('pointerdown', this.onUserGesture, true);
    document.removeEventListener('keydown', this.onUserGesture, true);
  };

  private readonly onUserGesture = (): void => {
    this.autoplayLocked = false;
    this.removeGestureListeners();
    this.scheduleReconcile();
  };

  private readonly onCspViolation = (e: SecurityPolicyViolationEvent): void => {
    const directive = e.effectiveDirective || e.violatedDirective || '';
    if (!directive.startsWith('media-src')) return;
    const blockedUri = e.blockedURI || '';
    if (!blockedUri || blockedUri === 'inline' || blockedUri === 'eval') return;

    for (const [wrap, slot] of Array.from(this.slots)) {
      if (slot.source.kind === 'url' && matchesCspBlockedUri(slot.source.url, blockedUri)) {
        this.diag.record('csp', `${directive} blocked ${slot.source.url}`);
        this.setDiagState(wrap, 'CSP');
        this.blocked.add(wrap);
        this.stop(wrap);
      }
    }
  };

  constructor(options: PreviewPoolOptions) {
    this.maxActive = Math.max(1, options.maxActive);
    this.minRatio = options.minRatio ?? DEFAULT_MIN_RATIO;
    this.dwellMs = options.dwellMs ?? DEFAULT_DWELL_MS;
    this.hoverProbeMs = options.hoverProbeMs ?? DEFAULT_HOVER_PROBE_MS;
    this.rule = options.rule ?? null;
    this.diag = options.diagnostics;
    this.isTouch = Boolean(options.isTouch);
    this.hoverProbeEnabled = options.hoverProbeEnabled !== false;
    this.saveData = options.saveData ?? defaultSaveData;
    this.isHidden = options.isHidden ?? (() => typeof document !== 'undefined' && document.hidden);
    this.createVideo = options.createVideo ?? defaultCreateVideo;
    this.explicitBaseUrl = options.baseUrl;

    this.io =
      typeof IntersectionObserver === 'undefined'
        ? null
        : new IntersectionObserver(
            (entries) => {
              for (const entry of entries) {
                const t = this.tracked.get(entry.target as HTMLElement);
                if (!t) continue;
                t.ratio = entry.intersectionRatio;
                if (t.ratio < this.minRatio) {
                  this.clearRetryTimer(t.wrap);
                  if (this.slots.has(t.wrap)) this.stop(t.wrap);
                  this.setDiagState(t.wrap, null);
                }
              }
              this.scheduleReconcile();
            },
            { threshold: [0, 0.25, 0.5, 0.75, 1] },
          );

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.onVisibility);
      document.addEventListener('securitypolicyviolation', this.onCspViolation as EventListener);
    }
  }

  observe(card: HTMLElement): void {
    if (this.destroyed || !this.io || this.cardToWrap.has(card)) return;
    const wrap = findPreviewWrap(card, this.rule);
    if (this.tracked.has(wrap)) return;
    this.cardToWrap.set(card, wrap);
    this.tracked.set(wrap, { card, wrap, ratio: 0, lastDiag: null });
    this.diag.record('matched');
    this.io.observe(wrap);
  }

  unobserve(card: HTMLElement): void {
    const wrap = this.cardToWrap.get(card);
    if (!wrap) return;
    this.cardToWrap.delete(card);
    this.sourceCache.delete(card);
    this.io?.unobserve(wrap);
    this.forget(wrap);
    this.tracked.delete(wrap);
  }

  setMaxActive(next: number): void {
    this.maxActive = Math.max(1, next);
    this.reconcile();
  }

  setHoverProbeEnabled(enabled: boolean): void {
    this.hoverProbeEnabled = Boolean(enabled);
    if (!enabled) {
      this.clearProbeTimer();
      this.hoverState = 'unsupported';
    } else if (this.hoverState === 'unsupported') {
      this.hoverState = 'idle';
    }
    this.reconcile();
  }

  getHoverDiscoveryState(): HoverDiscoveryState {
    return this.hoverState;
  }

  invalidateCache(card?: HTMLElement): void {
    if (card) this.sourceCache.delete(card);
    else this.sourceCache = new WeakMap();
  }

  resetHoverDiscovery(): void {
    this.clearProbeTimer();
    this.hoverState = 'idle';
    this.invalidateCache();
  }

  getTrackedCards(): HTMLElement[] {
    return Array.from(this.tracked.values(), (t) => t.card);
  }

  getActiveCount(): number {
    return this.slots.size;
  }

  /** Re-evaluates visible cards immediately (e.g. after settings or DOM updates). */
  reconcile(): void {
    if (this.destroyed) return;
    this.clearDwellTimer();

    for (const t of Array.from(this.tracked.values())) {
      if (!t.card.isConnected || !t.wrap.isConnected) {
        this.unobserve(t.card);
      }
    }

    if (this.isHidden() || this.saveData() || this.autoplayLocked) {
      if (this.saveData()) this.diag.record('saveDataSkip');
      this.stopAll();
      return;
    }

    const candidates: RankedItem<HTMLElement>[] = [];
    const sources = new Map<HTMLElement, PreviewSource>();
    let probeCandidate: { wrap: HTMLElement; card: HTMLElement; ratio: number } | null = null;

    for (const [wrap, t] of this.tracked) {
      if (t.ratio < this.minRatio) {
        this.setDiagState(wrap, null);
        continue;
      }
      if (this.blocked.has(wrap)) continue;
      if ((this.attempts.get(wrap) ?? 0) >= MAX_ATTEMPTS) continue;

      const source = this.getCachedSource(t.card);
      if (source) {
        sources.set(wrap, source);
        candidates.push({ item: wrap, ratio: t.ratio });
      } else if (this.hoverState === 'supported') {
        sources.set(wrap, { kind: 'hover', card: t.card });
        candidates.push({ item: wrap, ratio: t.ratio });
      } else {
        if (!probeCandidate || t.ratio > probeCandidate.ratio) {
          probeCandidate = { wrap, card: t.card, ratio: t.ratio };
        }
        if (this.hoverState !== 'probing' && t.lastDiag !== 'NO-URL') {
          this.diag.record('noUrl');
          this.setDiagState(wrap, 'NO-URL');
        }
      }
    }

    if (
      candidates.length === 0 &&
      probeCandidate &&
      this.hoverProbeEnabled &&
      this.hoverState === 'idle'
    ) {
      this.probeHoverSupport(probeCandidate.wrap, probeCandidate.card);
    }

    const wanted = new Set(pickTop(candidates, this.maxActive, this.minRatio, this.slots));

    for (const c of candidates) {
      if (!wanted.has(c.item) && this.tracked.get(c.item)?.lastDiag !== 'CAP') {
        this.diag.record('capSkip');
        this.setDiagState(c.item, 'CAP');
      }
    }

    for (const wrap of Array.from(this.slots.keys())) {
      if (!wanted.has(wrap)) this.stop(wrap);
    }

    let ownedHeadroom = this.computeOwnedHeadroom();
    for (const wrap of wanted) {
      if (this.slots.has(wrap) || this.retryTimers.has(wrap)) continue;
      const source = sources.get(wrap);
      if (!source) continue;
      if (source.kind === 'url') {
        if (ownedHeadroom <= 0) continue;
        ownedHeadroom -= 1;
      }
      this.start(wrap, source);
    }
  }

  destroy(): void {
    this.destroyed = true;
    this.clearDwellTimer();
    this.clearProbeTimer();
    for (const wrap of [...this.slots.keys(), ...this.retryTimers.keys()]) {
      this.forget(wrap);
    }
    for (const wrap of this.tracked.keys()) this.io?.unobserve(wrap);
    this.io?.disconnect();
    this.tracked.clear();
    this.attempts.clear();
    this.blocked.clear();
    this.removeGestureListeners();
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.onVisibility);
      document.removeEventListener('securitypolicyviolation', this.onCspViolation as EventListener);
    }
  }

  private getBaseUrl(): string {
    if (this.explicitBaseUrl) return this.explicitBaseUrl;
    return typeof window !== 'undefined' ? window.location.href : 'https://example.com/';
  }

  private setDiagState(wrap: HTMLElement, label: CardDiagLabel | null): void {
    const t = this.tracked.get(wrap);
    if (t) t.lastDiag = label;
    this.diag.markWrap(wrap, label);
  }

  private getCachedSource(card: HTMLElement): PreviewSource | null {
    if (this.sourceCache.has(card)) return this.sourceCache.get(card) ?? null;
    const src = extractPreviewFromCard(card, this.getBaseUrl(), this.rule, this.isTouch);
    if (src) this.sourceCache.set(card, src);
    return src;
  }

  private probeHoverSupport(wrap: HTMLElement, card: HTMLElement): void {
    if (!this.hoverProbeEnabled || this.hoverState !== 'idle') return;
    this.hoverState = 'probing';
    const media = primaryMediaInCard(card);
    fireHoverEvents(card, wrap, media, true);

    this.probeTimer = window.setTimeout(() => {
      this.probeTimer = null;
      if (this.destroyed) return;
      const found = extractPreviewFromCard(card, this.getBaseUrl(), this.rule, this.isTouch);
      fireHoverEvents(card, wrap, media, false);
      // Do not keep a reference to a hover-injected element that the host may remove on mouseleave.
      this.sourceCache.delete(card);
      this.hoverState = found ? 'supported' : 'unsupported';
      this.reconcile();
    }, this.hoverProbeMs);
  }

  private scheduleReconcile(): void {
    if (this.destroyed) return;
    if (this.dwellMs <= 0) {
      this.reconcile();
      return;
    }
    this.clearDwellTimer();
    this.dwellTimer = window.setTimeout(() => {
      this.dwellTimer = null;
      this.reconcile();
    }, this.dwellMs);
  }

  private clearDwellTimer(): void {
    if (this.dwellTimer !== null) {
      window.clearTimeout(this.dwellTimer);
      this.dwellTimer = null;
    }
  }

  private clearProbeTimer(): void {
    if (this.probeTimer !== null) {
      window.clearTimeout(this.probeTimer);
      this.probeTimer = null;
    }
  }

  private computeOwnedHeadroom(): number {
    if (typeof document === 'undefined') return this.maxActive;
    // Only count non-owned videos that are actually active/loaded (ignore paused preload="none" stubs).
    let activeHostVideos = 0;
    for (const v of document.querySelectorAll<HTMLVideoElement>('video:not([data-up-owned="1"])')) {
      if (!v.paused || v.readyState > 0) activeHostVideos += 1;
    }
    const ownedCount = document.querySelectorAll('video[data-up-owned="1"]').length;
    return Math.max(0, HOST_VIDEO_CEILING - activeHostVideos - ownedCount);
  }

  private start(wrap: HTMLElement, source: PreviewSource): void {
    if (source.kind === 'hover') {
      const media = primaryMediaInCard(source.card);
      fireHoverEvents(source.card, wrap, media, true);
      const hoverTimer = window.setTimeout(() => {
        if (this.slots.get(wrap) !== slot) return;
        const found = extractPreviewFromCard(
          source.card,
          this.getBaseUrl(),
          this.rule,
          this.isTouch,
        );
        if (found?.kind === 'existing' && found.video.paused) {
          found.video.muted = true;
          found.video.playsInline = true;
          Promise.resolve(found.video.play()).catch(() => {});
        }
      }, 120);
      const slot: ActiveSlot = {
        source,
        video: null,
        owned: false,
        addedPositioned: false,
        addedBlock: false,
        savedProps: null,
        hoverTimer,
        cleanup: () => {
          if (slot.hoverTimer !== undefined) window.clearTimeout(slot.hoverTimer);
          fireHoverEvents(source.card, wrap, media, false);
        },
      };
      this.slots.set(wrap, slot);
      this.setDiagState(wrap, 'HOVER');
      this.diag.record('playing');
      return;
    }

    let video: HTMLVideoElement;
    let owned = false;
    let addedPositioned = false;
    let addedBlock = false;
    let savedProps: SavedVideoProps | null = null;

    if (source.kind === 'existing') {
      video = source.video;
      const hadSrc = video.hasAttribute('src');
      const needsHydrate = Boolean(source.lazyUrl && !hadSrc && !video.currentSrc);
      savedProps = {
        muted: video.muted,
        defaultMuted: video.defaultMuted,
        loop: video.loop,
        playsInline: video.playsInline,
        hadSrc,
        hydratedLazy: needsHydrate,
      };
      video.muted = true;
      video.defaultMuted = true;
      video.loop = true;
      video.playsInline = true;
      if (needsHydrate && source.lazyUrl) {
        video.src = source.lazyUrl;
      }
    } else {
      video = this.createVideo();
      owned = true;
      if (typeof getComputedStyle === 'function') {
        const style = getComputedStyle(wrap);
        if (style.position === 'static') {
          wrap.classList.add('up-wrap-pos');
          addedPositioned = true;
        }
        if (style.display === 'inline') {
          wrap.classList.add('up-wrap-block');
          addedBlock = true;
        }
      }
      video.src = source.url;
      const media = primaryMediaInCard(this.tracked.get(wrap)?.card || wrap);
      if (media && media.parentElement === wrap) {
        media.after(video);
      } else if (
        media?.parentElement?.tagName === 'PICTURE' &&
        media.parentElement.parentElement === wrap
      ) {
        media.parentElement.after(video);
      } else {
        wrap.append(video);
      }
    }

    const onPlaying = (): void => {
      if (this.slots.get(wrap) !== slot) return;
      this.attempts.delete(wrap);
      wrap.classList.add('up-playing');
      if (!slot.owned) video.classList.add('up-existing-playing');
      this.diag.record('playing');
      this.setDiagState(wrap, 'OK');
    };

    const onError = (): void => {
      if (this.slots.get(wrap) !== slot) return;
      if (!video.getAttribute('src') && !video.currentSrc) return;
      const code = video.error?.code;
      const permanent = code === 4;
      this.handleFailure(wrap, slot, 'mediaErr', `MediaError code=${code ?? 'unknown'}`, permanent);
    };

    const slot: ActiveSlot = {
      source,
      video,
      owned,
      addedPositioned,
      addedBlock,
      savedProps,
      cleanup: () => {
        video.removeEventListener('playing', onPlaying);
        video.removeEventListener('error', onError);
      },
    };
    this.slots.set(wrap, slot);

    video.addEventListener('playing', onPlaying);
    video.addEventListener('error', onError);

    Promise.resolve(video.play()).catch((err: unknown) => {
      if (this.slots.get(wrap) !== slot) return;
      const name = (err as DOMException | undefined)?.name;
      if (name === 'AbortError') return;
      if (name === 'NotAllowedError') {
        this.handleAutoplayBlocked(wrap, slot);
        return;
      }
      this.handleFailure(wrap, slot, 'mediaErr', name ? `play() ${name}` : 'play() failed', false);
    });
  }

  private handleAutoplayBlocked(wrap: HTMLElement, slot: ActiveSlot): void {
    if (this.slots.get(wrap) !== slot) return;
    this.diag.record('autoplay', 'Autoplay blocked until user gesture');
    this.setDiagState(wrap, 'AUTOPLAY');
    this.stop(wrap);
    if (!this.autoplayLocked && typeof document !== 'undefined') {
      this.autoplayLocked = true;
      document.addEventListener('pointerdown', this.onUserGesture, { once: true, capture: true });
      document.addEventListener('keydown', this.onUserGesture, { once: true, capture: true });
    }
  }

  private handleFailure(
    wrap: HTMLElement,
    slot: ActiveSlot,
    reason: 'autoplay' | 'mediaErr',
    detail: string,
    permanent: boolean,
  ): void {
    if (this.slots.get(wrap) !== slot) return;
    this.diag.record(reason, detail);
    this.setDiagState(wrap, reason === 'autoplay' ? 'AUTOPLAY' : 'ERR');
    const card = this.tracked.get(wrap)?.card;
    if (card) this.sourceCache.delete(card);
    this.stop(wrap);

    if (permanent) {
      this.blocked.add(wrap);
      return;
    }
    const tries = (this.attempts.get(wrap) ?? 0) + 1;
    this.attempts.set(wrap, tries);
    if (tries >= MAX_ATTEMPTS) return;

    this.clearRetryTimer(wrap);
    this.retryTimers.set(
      wrap,
      window.setTimeout(() => {
        this.retryTimers.delete(wrap);
        const tracked = this.tracked.get(wrap);
        if (!tracked || tracked.ratio < this.minRatio) return;
        this.reconcile();
      }, RETRY_DELAY_MS * tries),
    );
  }

  private stop(wrap: HTMLElement): void {
    wrap.classList.remove('up-playing');
    const slot = this.slots.get(wrap);
    if (!slot) return;
    this.slots.delete(wrap);
    slot.cleanup();
    if (slot.addedPositioned) wrap.classList.remove('up-wrap-pos');
    if (slot.addedBlock) wrap.classList.remove('up-wrap-block');

    const video = slot.video;
    if (!video) return;

    if (slot.owned) {
      video.pause();
      video.removeAttribute('src');
      video.load();
      video.remove();
    } else {
      video.classList.remove('up-existing-playing');
      video.pause();
      if (slot.savedProps) {
        video.muted = slot.savedProps.muted;
        video.defaultMuted = slot.savedProps.defaultMuted;
        video.loop = slot.savedProps.loop;
        video.playsInline = slot.savedProps.playsInline;
        if (slot.savedProps.hydratedLazy && !slot.savedProps.hadSrc) {
          video.removeAttribute('src');
          video.load();
        }
      }
    }
  }

  private stopAll(): void {
    for (const wrap of Array.from(this.slots.keys())) this.stop(wrap);
  }

  private clearRetryTimer(wrap: HTMLElement): void {
    const timer = this.retryTimers.get(wrap);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      this.retryTimers.delete(wrap);
    }
  }

  private forget(wrap: HTMLElement): void {
    this.stop(wrap);
    this.clearRetryTimer(wrap);
    this.attempts.delete(wrap);
    this.setDiagState(wrap, null);
  }
}
