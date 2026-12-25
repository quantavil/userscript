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

/** Why every preview is currently held, if it is. */
export type PauseReason = 'hidden' | 'saveData' | 'autoplay' | 'watching';

export interface PreviewPoolOptions {
  maxActive: number;
  dwellMs?: number;
  hoverProbeMs?: number;
  rule?: SiteRule | null;
  diagnostics: Diagnostics;
  isTouch?: boolean;
  hoverProbeEnabled?: boolean;
  saveData?: () => boolean;
  isHidden?: () => boolean;
  createVideo?: () => HTMLVideoElement;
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
  wasPlaying: boolean;
  hydratedLazy: boolean;
}

interface ActiveSlot {
  source: PreviewSource;
  /** Identifies the clip for failure bookkeeping, so a recycled card starts clean. */
  key: unknown;
  video: HTMLVideoElement | null;
  owned: boolean;
  addedClasses: string[];
  savedProps: SavedVideoProps | null;
  cleanup: () => void;
}

const MIN_RATIO = 0.5;
const DEFAULT_DWELL_MS = 160;
const DEFAULT_HOVER_PROBE_MS = 600;
const MAX_PROBES = 3;
const HOVER_PLAY_DELAYS_MS = [120, 600, 1500] as const;
const MAX_ATTEMPTS = 2;
const RETRY_DELAY_MS = 1500;
const HOST_VIDEO_CEILING = 32;
const MEDIA_STATE_EVENTS = ['play', 'pause', 'ended', 'volumechange'] as const;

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
  const win = card.ownerDocument.defaultView ?? window;
  const dispatch = (el: HTMLElement, type: string, bubbles: boolean): void => {
    const Ctor = (type.startsWith('pointer') && win.PointerEvent) || win.MouseEvent;
    el.dispatchEvent(new Ctor(type, { bubbles, cancelable: true }));
  };
  const bubbling = entering
    ? ['pointerover', 'mouseover', 'mousemove']
    : ['pointerout', 'mouseout'];
  const direct = entering ? ['pointerenter', 'mouseenter'] : ['pointerleave', 'mouseleave'];

  for (const type of bubbling) dispatch(media ?? wrap, type, true);
  for (const el of new Set([media ?? wrap, wrap, card])) {
    for (const type of direct) dispatch(el, type, false);
  }
}

/** Mutes (and starts) whatever `<video>` the host injected into `card` on hover. */
function playHostVideos(card: HTMLElement): void {
  for (const video of card.querySelectorAll('video')) {
    if (video.controls || video.dataset.upOwned === '1') continue;
    video.muted = true;
    video.playsInline = true;
    if (video.paused) Promise.resolve(video.play()).catch(() => {});
  }
}

function clipKey(source: PreviewSource): unknown {
  if (source.kind === 'url') return source.url;
  if (source.kind === 'existing') return source.lazyUrl || source.video.currentSrc || source.video;
  return source.card;
}

/** False when a playing slot no longer matches what the card holds now. */
function isSameClip(playing: PreviewSource, next: PreviewSource): boolean {
  if (playing.kind === 'hover') return true;
  if (playing.kind === 'url') return next.kind === 'url' && next.url === playing.url;
  return next.kind === 'existing' && next.video === playing.video;
}

function matchesCspBlockedUri(sourceUrl: string, blockedUri: string): boolean {
  if (!sourceUrl.startsWith(blockedUri)) return false;
  if (blockedUri.endsWith('/')) return true;
  const next = sourceUrl[blockedUri.length];
  return next === undefined || next === '/' || next === '?' || next === '#';
}

export class PreviewPool {
  private maxActive: number;
  private readonly dwellMs: number;
  private readonly hoverProbeMs: number;
  private readonly rule: SiteRule | null;
  private readonly diag: Diagnostics;
  private readonly isTouch: boolean;
  private hoverProbeEnabled: boolean;
  private readonly saveData: () => boolean;
  private readonly isHidden: () => boolean;
  private readonly createVideo: () => HTMLVideoElement;

  private readonly io: IntersectionObserver | null;
  private readonly tracked = new Map<HTMLElement, TrackedCard>();
  private readonly cardToWrap = new WeakMap<HTMLElement, HTMLElement>();
  private sourceCache = new WeakMap<HTMLElement, PreviewSource>();
  private readonly slots = new Map<HTMLElement, ActiveSlot>();
  private readonly attempts = new Map<unknown, number>();
  private readonly blocked = new Set<unknown>();
  private readonly retryTimers = new Map<HTMLElement, number>();
  private dwellTimer: number | null = null;
  private endProbe: (() => void) | null = null;
  private probed = new WeakSet<HTMLElement>();
  private failedProbes = 0;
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

  /** A video starting, stopping or unmuting elsewhere may begin or end "watching". */
  private readonly onMediaState = (e: Event): void => {
    const target = e.target as HTMLVideoElement | null;
    if (target?.tagName === 'VIDEO' && target.dataset.upOwned !== '1') this.scheduleReconcile();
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
        this.blocked.add(slot.key);
        this.stop(wrap);
      }
    }
  };

  constructor(options: PreviewPoolOptions) {
    this.maxActive = Math.max(1, options.maxActive);
    this.dwellMs = options.dwellMs ?? DEFAULT_DWELL_MS;
    this.hoverProbeMs = options.hoverProbeMs ?? DEFAULT_HOVER_PROBE_MS;
    this.rule = options.rule ?? null;
    this.diag = options.diagnostics;
    this.isTouch = Boolean(options.isTouch);
    this.hoverProbeEnabled = options.hoverProbeEnabled !== false;
    this.saveData = options.saveData ?? defaultSaveData;
    this.isHidden = options.isHidden ?? (() => typeof document !== 'undefined' && document.hidden);
    this.createVideo = options.createVideo ?? defaultCreateVideo;

    this.io =
      typeof IntersectionObserver === 'undefined'
        ? null
        : new IntersectionObserver(
            (entries) => {
              for (const entry of entries) {
                const t = this.tracked.get(entry.target as HTMLElement);
                if (!t) continue;
                t.ratio = entry.intersectionRatio;
                if (t.ratio < MIN_RATIO) {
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
      for (const type of MEDIA_STATE_EVENTS) {
        document.addEventListener(type, this.onMediaState, true);
      }
    }
  }

  observe(card: HTMLElement): void {
    if (this.destroyed || !this.io) return;
    const known = this.cardToWrap.get(card);
    if (known) {
      // Frameworks re-render a card's inside while keeping the card node.
      if (known.isConnected && card.contains(known)) return;
      this.unobserve(card);
    }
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
    this.stop(wrap);
    this.clearRetryTimer(wrap);
    this.setDiagState(wrap, null);
    this.tracked.delete(wrap);
  }

  setMaxActive(next: number): void {
    this.maxActive = Math.max(1, next);
    this.reconcile();
  }

  setHoverProbeEnabled(enabled: boolean): void {
    if (enabled === this.hoverProbeEnabled) return;
    this.hoverProbeEnabled = enabled;
    if (enabled) {
      this.resetHoverDiscovery();
    } else {
      this.cancelProbe();
      this.hoverState = 'unsupported';
    }
    this.reconcile();
  }

  getHoverDiscoveryState(): HoverDiscoveryState {
    return this.hoverState;
  }

  /** Forgets the cached clip of every tracked card containing `node`. */
  invalidate(node: Node): void {
    for (let el: Node | null = node; el; el = el.parentNode) {
      if (this.cardToWrap.has(el as HTMLElement)) this.sourceCache.delete(el as HTMLElement);
    }
  }

  resetHoverDiscovery(): void {
    this.cancelProbe();
    this.hoverState = 'idle';
    this.failedProbes = 0;
    this.probed = new WeakSet();
    this.sourceCache = new WeakMap();
  }

  getTrackedCards(): HTMLElement[] {
    return Array.from(this.tracked.values(), (t) => t.card);
  }

  getActiveCount(): number {
    return this.slots.size;
  }

  getPauseReason(): PauseReason | null {
    if (this.isHidden()) return 'hidden';
    if (this.saveData()) return 'saveData';
    if (this.autoplayLocked) return 'autoplay';
    return this.isUserWatching() ? 'watching' : null;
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

    const pause = this.getPauseReason();
    if (pause) {
      if (pause === 'saveData') this.diag.record('saveDataSkip');
      this.stopAll();
      return;
    }

    const candidates: RankedItem<HTMLElement>[] = [];
    const sources = new Map<HTMLElement, PreviewSource>();
    let probeCandidate: TrackedCard | null = null;

    for (const [wrap, t] of this.tracked) {
      if (t.ratio < MIN_RATIO) {
        this.setDiagState(wrap, null);
        continue;
      }
      let source = this.getCachedSource(t.card);
      if (!source && this.hoverState === 'supported') source = { kind: 'hover', card: t.card };

      if (!source) {
        if (!this.probed.has(t.card) && (!probeCandidate || t.ratio > probeCandidate.ratio)) {
          probeCandidate = t;
        }
        if (this.hoverState !== 'probing' && !this.slots.has(wrap) && t.lastDiag !== 'NO-URL') {
          this.diag.record('noUrl');
          this.setDiagState(wrap, 'NO-URL');
        }
        continue;
      }

      const key = clipKey(source);
      if (this.blocked.has(key) || (this.attempts.get(key) ?? 0) >= MAX_ATTEMPTS) continue;
      // Virtual lists reuse nodes: replace a player whose card now holds another clip.
      const slot = this.slots.get(wrap);
      if (slot && !isSameClip(slot.source, source)) this.stop(wrap);
      sources.set(wrap, source);
      candidates.push({ item: wrap, ratio: t.ratio });
    }

    if (
      candidates.length === 0 &&
      probeCandidate &&
      this.hoverProbeEnabled &&
      this.hoverState === 'idle'
    ) {
      this.probeHoverSupport(probeCandidate.wrap, probeCandidate.card);
    }

    const wanted = new Set(pickTop(candidates, this.maxActive, MIN_RATIO, this.slots));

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
    this.cancelProbe();
    for (const t of Array.from(this.tracked.values())) this.unobserve(t.card);
    this.io?.disconnect();
    this.attempts.clear();
    this.blocked.clear();
    this.removeGestureListeners();
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.onVisibility);
      document.removeEventListener('securitypolicyviolation', this.onCspViolation as EventListener);
      for (const type of MEDIA_STATE_EVENTS) {
        document.removeEventListener(type, this.onMediaState, true);
      }
    }
  }

  /** A video with sound playing outside the preview cards: the user is watching it. */
  private isUserWatching(): boolean {
    if (typeof document === 'undefined') return false;
    for (const video of document.querySelectorAll('video')) {
      if (video.dataset.upOwned === '1' || video.paused || video.ended) continue;
      if (video.muted || video.volume === 0) continue;
      if (!Array.from(this.tracked.values()).some((t) => t.card.contains(video))) return true;
    }
    return false;
  }

  private extract(card: HTMLElement): PreviewSource | null {
    const baseUrl = typeof window !== 'undefined' ? window.location.href : undefined;
    return extractPreviewFromCard(card, baseUrl, this.rule, this.isTouch);
  }

  private setDiagState(wrap: HTMLElement, label: CardDiagLabel | null): void {
    const t = this.tracked.get(wrap);
    if (t) t.lastDiag = label;
    this.diag.markWrap(wrap, label);
  }

  private getCachedSource(card: HTMLElement): PreviewSource | null {
    const cached = this.sourceCache.get(card);
    // A hover-injected video can be removed by the host at any time.
    if (cached && (cached.kind !== 'existing' || cached.video.isConnected)) return cached;
    const source = this.extract(card);
    if (source) this.sourceCache.set(card, source);
    return source;
  }

  private probeHoverSupport(wrap: HTMLElement, card: HTMLElement): void {
    this.hoverState = 'probing';
    this.probed.add(card);
    const media = primaryMediaInCard(card);
    fireHoverEvents(card, wrap, media, true);

    const timer = window.setTimeout(() => {
      if (this.destroyed) return;
      const found = this.extract(card);
      this.cancelProbe();
      this.sourceCache.delete(card);
      if (found) {
        this.hoverState = 'supported';
      } else {
        // One ad or placeholder card must not decide for the whole page.
        this.failedProbes += 1;
        this.hoverState = this.failedProbes >= MAX_PROBES ? 'unsupported' : 'idle';
      }
      this.reconcile();
    }, this.hoverProbeMs);

    this.endProbe = () => {
      window.clearTimeout(timer);
      fireHoverEvents(card, wrap, media, false);
    };
  }

  private cancelProbe(): void {
    const end = this.endProbe;
    this.endProbe = null;
    end?.();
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
      this.startHover(wrap, source);
      return;
    }

    const key = clipKey(source);
    const addedClasses: string[] = [];
    let video: HTMLVideoElement;
    let savedProps: SavedVideoProps | null = null;

    if (source.kind === 'existing') {
      video = source.video;
      const needsHydrate = Boolean(
        source.lazyUrl && !video.hasAttribute('src') && !video.currentSrc,
      );
      savedProps = {
        muted: video.muted,
        defaultMuted: video.defaultMuted,
        loop: video.loop,
        playsInline: video.playsInline,
        wasPlaying: !needsHydrate && (video.autoplay || !video.paused),
        hydratedLazy: needsHydrate,
      };
      video.muted = true;
      video.defaultMuted = true;
      video.loop = true;
      video.playsInline = true;
      if (needsHydrate && source.lazyUrl) video.src = source.lazyUrl;
    } else {
      video = this.createVideo();
      if (typeof getComputedStyle === 'function') {
        const style = getComputedStyle(wrap);
        if (style.position === 'static') addedClasses.push('up-wrap-pos');
        if (style.display === 'inline') addedClasses.push('up-wrap-block');
      }
      wrap.classList.add(...addedClasses);
      video.src = source.url;
      // Right after the thumbnail, so duration and HD badges stay on top.
      let anchor = primaryMediaInCard(this.tracked.get(wrap)?.card || wrap);
      if (anchor?.parentElement?.tagName === 'PICTURE') anchor = anchor.parentElement;
      if (anchor && anchor.parentElement === wrap) {
        anchor.after(video);
      } else {
        wrap.append(video);
      }
    }

    const onPlaying = (): void => {
      if (this.slots.get(wrap) !== slot) return;
      this.attempts.delete(key);
      wrap.classList.add('up-playing');
      if (!slot.owned) video.classList.add('up-existing-playing');
      this.diag.record('playing');
      this.setDiagState(wrap, 'OK');
    };

    const onError = (): void => {
      if (!video.getAttribute('src') && !video.currentSrc) return;
      const code = video.error?.code;
      this.handleFailure(wrap, slot, `MediaError code=${code ?? 'unknown'}`, code === 4);
    };

    const slot: ActiveSlot = {
      source,
      key,
      video,
      owned: source.kind === 'url',
      addedClasses,
      savedProps,
      cleanup: () => {
        video.removeEventListener('playing', onPlaying);
        video.removeEventListener('error', onError);
      },
    };
    this.slots.set(wrap, slot);

    video.addEventListener('playing', onPlaying);
    video.addEventListener('error', onError);
    // A host video that is already playing will not fire `playing` again.
    if (!video.paused && video.readyState > 2) onPlaying();

    Promise.resolve(video.play()).catch((err: unknown) => {
      if (this.slots.get(wrap) !== slot) return;
      const name = (err as DOMException | undefined)?.name;
      if (name === 'AbortError') return;
      if (name === 'NotAllowedError') {
        this.handleAutoplayBlocked(wrap, slot);
        return;
      }
      const detail = name ? `play() ${name}` : 'play() failed';
      this.handleFailure(wrap, slot, detail, name === 'NotSupportedError');
    });
  }

  private startHover(wrap: HTMLElement, source: Extract<PreviewSource, { kind: 'hover' }>): void {
    const { card } = source;
    const media = primaryMediaInCard(card);
    fireHoverEvents(card, wrap, media, true);
    // Hosts inject their player after anything from a tick to a second or so.
    const timers = HOVER_PLAY_DELAYS_MS.map((ms) =>
      window.setTimeout(() => playHostVideos(card), ms),
    );
    this.slots.set(wrap, {
      source,
      key: clipKey(source),
      video: null,
      owned: false,
      addedClasses: [],
      savedProps: null,
      cleanup: () => {
        for (const timer of timers) window.clearTimeout(timer);
        fireHoverEvents(card, wrap, media, false);
      },
    });
    this.setDiagState(wrap, 'HOVER');
    this.diag.record('playing');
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
    detail: string,
    permanent: boolean,
  ): void {
    if (this.slots.get(wrap) !== slot) return;
    this.diag.record('mediaErr', detail);
    this.setDiagState(wrap, 'ERR');
    const card = this.tracked.get(wrap)?.card;
    if (card) this.sourceCache.delete(card);
    this.stop(wrap);

    if (permanent) {
      this.blocked.add(slot.key);
      return;
    }
    const tries = (this.attempts.get(slot.key) ?? 0) + 1;
    this.attempts.set(slot.key, tries);
    if (tries >= MAX_ATTEMPTS) return;

    this.clearRetryTimer(wrap);
    this.retryTimers.set(
      wrap,
      window.setTimeout(() => {
        this.retryTimers.delete(wrap);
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
    wrap.classList.remove(...slot.addedClasses);

    const video = slot.video;
    if (!video) return;
    video.pause();

    if (slot.owned) {
      video.removeAttribute('src');
      video.load();
      video.remove();
      return;
    }
    video.classList.remove('up-existing-playing');
    const saved = slot.savedProps;
    if (!saved) return;
    video.muted = saved.muted;
    video.defaultMuted = saved.defaultMuted;
    video.loop = saved.loop;
    video.playsInline = saved.playsInline;
    if (saved.hydratedLazy) {
      video.removeAttribute('src');
      video.load();
    } else if (saved.wasPlaying) {
      Promise.resolve(video.play()).catch(() => {});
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
}
