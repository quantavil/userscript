/**
 * Reel overlay: a full-screen, separately rendered vertical feed on top of
 * Reddit's page. Reddit's page stays underneath (hidden) as the data source.
 *
 * Scrolling rule (measured with real touch flicks in Chrome): any layout change
 * inside the scroll-snap track while a swipe is in flight makes the browser
 * re-snap to the old slide, so the swipe "doesn't count". Therefore:
 * - everything that updates live (seek bar, spinner, pulses, errors) lives in the
 *   fixed HUD layer above the track, never inside a slide;
 * - slide changes (moving the video, mounting neighbours) happen only after the
 *   scroll has settled.
 */

import { extractPost } from '../feed/extract';
import type { FeedSource } from '../feed/source';
import type { Post } from '../feed/types';
import { readVote, type VoteState, vote } from '../feed/vote';
import { isMobile, Player } from '../media/player';
import { readFlag, writeFlag } from '../store';
import { escapeHtml, formatTime } from '../utils';
import { ICONS } from './icons';
import css from './reel.css?inline';
import { buildSlide, isVideoKind, mountSlide, postUrl, type SlideRefs, setVoteUi, unmountSlide } from './slide';

const MOUNT_RADIUS = 1;
const LOAD_AHEAD = 5;
const TAP_MS = 260;
const SETTLE_MS = 120;
const CHROME_MS = 3000;
const HOLD_MS = 400;
/** A finger that moves this far is swiping, not holding. */
const HOLD_SLOP = 10;
const HINT_MS = 6000;
/** Phone on its side: videos go immersive (chrome hidden until a tap). */
const LANDSCAPE_MQ = '(orientation: landscape) and (pointer: coarse) and (max-height: 600px)';

/** What the score Reddit rendered already includes; outlives a reel that is closed and reopened. */
const baseVotes = new WeakMap<HTMLElement, VoteState>();

export interface ReelOptions {
  source: FeedSource;
  feedName: string;
  onClose: () => void;
  onOpenComments: (post: Post) => void;
}

export class Reel {
  private host: HTMLElement;
  private shadow: ShadowRoot;
  private el!: HTMLElement;
  private track!: HTMLElement;
  private hud!: HTMLElement;
  private seek!: HTMLElement;
  private seekFill!: HTMLElement;
  private seekBuffer!: HTMLElement;
  private timeEl!: HTMLElement;
  private errorEl!: HTMLElement;
  private toastEl!: HTMLElement;
  private soundBtn!: HTMLButtonElement;
  private endEl!: HTMLElement;
  private slides: SlideRefs[] = [];
  private slideIds = new Set<string>();
  private active = -1;
  private navigationTarget: number | null = null;
  private player = new Player();
  private cleanup: Array<() => void> = [];
  private tapTimer: ReturnType<typeof setTimeout> | null = null;
  private lastTap = 0;
  private settleTimer: ReturnType<typeof setTimeout> | null = null;
  private toastTimer: ReturnType<typeof setTimeout> | null = null;
  private chromeTimer: ReturnType<typeof setTimeout> | null = null;
  private landscape = typeof matchMedia === 'function' ? matchMedia(LANDSCAPE_MQ) : null;
  private votes = new Map<string, VoteState>();
  private voteChecks = new Map<string, ReturnType<typeof setTimeout>>();
  private autoBtn!: HTMLButtonElement;
  private hintTimer: ReturnType<typeof setTimeout> | null = null;
  private holdTimer: ReturnType<typeof setTimeout> | null = null;
  /** Speeding up right now; the click that ends the hold is not a tap. */
  private held = false;
  private autoAdvance = readFlag('autoadvance');
  private touching = false;
  private resumeOnShow = false;
  /** The captions button was just pressed, so a failure deserves a message. */
  private captionsAsked = false;
  private readerEl!: HTMLElement;
  private readerPost: Post | null = null;

  constructor(private opts: ReelOptions) {
    this.host = document.createElement('div');
    this.host.id = 'rr-reel-host';
    this.shadow = this.host.attachShadow({ mode: 'open' });
  }

  /** True while the reader sheet owns a history entry (closing the reel must pop it too). */
  get readerInHistory(): boolean {
    return !!this.readerPost && !!history.state?.rrReader;
  }

  /** The post on screen; null on the end slide. */
  get activePost(): Post | null {
    return this.opts.source.posts[this.active] || null;
  }

  /** Where to put the user back in Reddit's list. */
  get lastPost(): Post | null {
    const posts = this.opts.source.posts;
    return posts[Math.min(this.active, posts.length - 1)] || null;
  }

  open(startIndex: number): void {
    const style = document.createElement('style');
    style.textContent = css;
    this.el = document.createElement('div');
    this.el.className = 'reel';
    this.el.setAttribute('role', 'dialog');
    this.el.setAttribute('aria-modal', 'true');
    this.el.setAttribute('aria-label', 'Reddit reels');
    this.el.innerHTML = `
      <div class="track" tabindex="-1">
        <section class="slide end">
          <button type="button" data-action="retry"></button>
          <button type="button" class="to-top" data-action="top">Back to top</button>
        </section>
      </div>
      <div class="hud">
        <div class="spinner"></div>
        <div class="tap-play" aria-hidden="true">${ICONS.play}</div>
        <div class="unmute-hint">${ICONS.soundOff}<span>Tap for sound</span></div>
        <div class="error"></div>
        <div class="seek" role="slider" tabindex="0" aria-label="Seek" aria-valuemin="0" aria-valuemax="100"><div class="rail-line"><div class="buffer"></div><div class="fill"></div></div></div>
        <div class="time"></div>
        <div class="speed">2× speed</div>
        <div class="hint">
          <span>Swipe up for the next post</span>
          <span>Double tap to upvote</span>
          <span>Hold a video for 2× speed</span>
        </div>
      </div>
      <div class="top">
        <button type="button" class="icon-btn" data-action="close" aria-label="Close reels">${ICONS.close}</button>
        <span class="feed-name"></span>
        <div class="top-right">
          <button type="button" class="icon-btn" data-action="auto" aria-label="Auto-advance">${ICONS.auto}</button>
          <button type="button" class="icon-btn" data-action="sound" aria-label="Mute"></button>
        </div>
      </div>
      <div class="reader" role="dialog" aria-label="Post" inert>
        <div class="reader-bar">
          <span class="who"></span>
          <button type="button" class="icon-btn" data-action="reader-close" aria-label="Close post">${ICONS.close}</button>
        </div>
        <div class="reader-scroll"><h2></h2><div class="md"></div></div>
        <div class="reader-actions">
          <button type="button" data-action="reader-comments" class="primary">${ICONS.comments}<span>Comments</span></button>
        </div>
      </div>
      <div class="toast" role="status" aria-live="polite"></div>
    `;
    this.shadow.append(style, this.el);
    const q = <T extends HTMLElement>(sel: string) => this.el.querySelector(sel) as T;
    this.track = q('.track');
    this.endEl = q('[data-action="retry"]');
    this.hud = q('.hud');
    this.seek = q('.seek');
    this.seekFill = q('.seek .fill');
    this.seekBuffer = q('.seek .buffer');
    this.timeEl = q('.time');
    this.errorEl = q('.error');
    this.toastEl = q('.toast');
    this.soundBtn = q('[data-action="sound"]');
    this.autoBtn = q('[data-action="auto"]');
    this.readerEl = q('.reader');
    q('.feed-name').textContent = this.opts.feedName;
    document.documentElement.appendChild(this.host);

    this.appendSlides(this.opts.source.posts);
    this.cleanup.push(this.opts.source.onAdded((added) => this.appendSlides(added)));
    this.wireEvents();
    this.syncSound();
    this.syncAuto();

    const start = Math.max(0, Math.min(startIndex, this.slides.length - 1));
    this.track.scrollTop = start * this.track.clientHeight;
    this.activate(start);
    // Opened on the last post: the end button must not say "Tap" while it loads.
    this.syncEnd();
    if (!readFlag('hint-seen')) this.showHint();
    this.track.focus({ preventScroll: true });
  }

  close(): void {
    this.player.dispose();
    for (const fn of this.cleanup) fn();
    this.cleanup = [];
    if (this.settleTimer) clearTimeout(this.settleTimer);
    if (this.tapTimer) clearTimeout(this.tapTimer);
    if (this.toastTimer) clearTimeout(this.toastTimer);
    if (this.chromeTimer) clearTimeout(this.chromeTimer);
    if (this.hintTimer) clearTimeout(this.hintTimer);
    if (this.holdTimer) clearTimeout(this.holdTimer);
    for (const timer of this.voteChecks.values()) clearTimeout(timer);
    this.host.remove();
  }

  // ---------- slides ----------

  private appendSlides(posts: Post[]): void {
    // If the user is parked on the "Loading more" slide, keep them in place:
    // otherwise the browser would follow that slide down past the new ones.
    const wasOnEnd = this.active >= 0 && this.currentIndex() >= this.slides.length;
    const firstNew = this.slides.length;
    const end = this.endEl.parentElement;
    for (const post of posts) {
      if (this.slideIds.has(post.id)) continue;
      this.slideIds.add(post.id);
      const refs = buildSlide(post, this.slides.length);
      refs.root.inert = true; // Only the slide on screen takes focus and clicks.
      this.slides.push(refs);
      this.track.insertBefore(refs.root, end);
      const current = readVote(post);
      if (post.el && !baseVotes.has(post.el)) baseVotes.set(post.el, current);
      this.votes.set(post.id, current);
      this.paintVote(post, refs);
    }
    this.syncEnd();
    if (wasOnEnd && this.slides.length > firstNew) {
      this.track.scrollTop = firstNew * this.track.clientHeight;
      this.activate(firstNew);
    } else if (this.active >= 0 && this.active < firstNew) {
      this.mountAround(this.active);
    }
  }

  private syncEnd(): void {
    const { busy, failed, hasMore } = this.opts.source;
    this.endEl.textContent = busy
      ? 'Loading more…'
      : failed
        ? "Couldn't load more. Tap to retry"
        : hasMore
          ? 'Tap to load more'
          : "You're all caught up";
  }

  /** Slide index at the current scroll position (slides.length = the end slide). */
  private currentIndex(): number {
    return Math.round(this.track.scrollTop / Math.max(1, this.track.clientHeight));
  }

  private onScroll(): void {
    if (this.settleTimer) clearTimeout(this.settleTimer);
    this.settleTimer = setTimeout(() => this.settle(), SETTLE_MS);
  }

  /** Scroll came to rest: now (and only now) switch the active slide. */
  private settle(): void {
    if (this.settleTimer) clearTimeout(this.settleTimer);
    this.settleTimer = null;
    // A finger resting mid-swipe is not a settled scroll.
    if (this.touching) return;
    this.navigationTarget = null;
    const i = Math.min(this.currentIndex(), this.slides.length);
    if (i === this.active) return;
    if (i === this.slides.length) this.activateEnd();
    else this.activate(i);
  }

  private mountAround(center: number): void {
    this.slides.forEach((refs, i) => {
      const post = this.opts.source.posts[i];
      if (!post) return;
      if (Math.abs(i - center) <= MOUNT_RADIUS) mountSlide(refs, post, i === center, this.player.muted);
      else unmountSlide(refs);
    });
  }

  private deactivate(): void {
    this.endHold();
    const prev = this.slides[this.active];
    if (prev) {
      prev.root.classList.remove('active');
      prev.root.inert = true;
    }
  }

  /** The slide after the last post: nothing plays, and the next page is wanted. */
  private activateEnd(): void {
    this.deactivate();
    this.active = this.slides.length;
    this.player.stop();
    this.el.classList.remove('has-video', 'gif');
    this.setState({ loading: false, blocked: false, error: '' });
    this.mountAround(this.active);
    this.syncImmersive();
    this.loadMore();
  }

  private activate(i: number): void {
    const posts = this.opts.source.posts;
    const post = posts[i];
    if (!post) return;
    this.deactivate();
    this.active = i;
    const refs = this.slides[i];
    refs.root.classList.add('active');
    refs.root.inert = false;
    this.setState({ loading: false, blocked: false, error: '' });
    this.mountAround(i);
    // Fallback players are iframes we can't pause: they only live on the active slide.
    this.track.querySelectorAll('iframe.rg-fallback').forEach((f) => {
      if (!refs.root.contains(f)) f.remove();
    });

    if (post.kind === 'video' && post.el?.isConnected) {
      // Reddit fills in the direct mp4 (packaged-media-json) a while after render; re-read it.
      const fresh = extractPost(post.el);
      if (fresh?.video) post.video = fresh.video;
    }
    const video = isVideoKind(post);
    this.el.classList.toggle('has-video', video);
    this.el.classList.toggle('gif', !!post.video?.gif);
    this.updateSeek(true);
    if (video) {
      // Move the one shared <video> into this slide, then load it. The poster
      // stays underneath, so the slide isn't blank after the video moves on.
      refs.media.prepend(this.player.video);
      const cc = refs.root.querySelector<HTMLElement>('[data-action="captions"]');
      if (cc && !cc.classList.contains('unavailable')) this.paintCaptions(cc, this.player.captions);
      this.captionsAsked = false;
      this.setState({ loading: true });
      void this.player.load(post);
    } else {
      this.player.stop();
      const image = refs.media.querySelector<HTMLImageElement>('img.main');
      if (image?.complete && !image.naturalWidth && image.src) this.showError("Couldn't load this image.");
    }
    this.syncImmersive();
    this.player.preload(posts[i + 1]);

    // Keep the feed flowing.
    if (i >= posts.length - LOAD_AHEAD) this.loadMore();
  }

  private loadMore(force = false): void {
    const source = this.opts.source;
    if (!source.hasMore) {
      this.syncEnd();
      return;
    }
    const pending = source.loadMore(force);
    this.syncEnd();
    void pending.then(() => this.syncEnd());
  }

  private go(delta: number): void {
    const next = Math.max(0, Math.min(this.slides.length, (this.navigationTarget ?? this.active) + delta));
    this.navigationTarget = next;
    this.track.scrollTo({
      top: next * this.track.clientHeight,
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    });
  }

  // ---------- HUD state (outside the scroll track) ----------

  private setState(s: { loading?: boolean; blocked?: boolean; error?: string }): void {
    if (s.loading !== undefined) this.el.classList.toggle('loading', s.loading);
    if (s.blocked !== undefined) this.el.classList.toggle('blocked', s.blocked);
    if (s.error !== undefined) {
      this.errorEl.innerHTML = s.error;
      this.el.classList.toggle('errored', !!s.error);
    }
  }

  // ---------- events ----------

  private wireEvents(): void {
    this.el.addEventListener('click', (e) => this.onClick(e as MouseEvent));

    this.track.addEventListener('scroll', () => this.onScroll(), {
      passive: true,
    });
    this.track.addEventListener('scrollend', () => this.settle());
    this.track.addEventListener(
      'pointerdown',
      () => {
        this.navigationTarget = null;
      },
      { passive: true },
    );
    this.track.addEventListener(
      'wheel',
      () => {
        this.navigationTarget = null;
      },
      { passive: true },
    );
    const touch = (e: TouchEvent) => {
      this.touching = e.touches.length > 0;
      if (!this.touching) this.onScroll();
    };
    for (const type of ['touchstart', 'touchend', 'touchcancel'] as const) {
      this.track.addEventListener(type, touch, { passive: true });
    }

    // Don't keep playing behind another tab (Comments opens one).
    const onVisibility = () => {
      if (document.hidden) {
        this.resumeOnShow = !!this.activePost && !this.player.video.paused;
        if (this.resumeOnShow) this.player.pause();
      } else if (this.resumeOnShow) {
        this.resumeOnShow = false;
        this.player.play();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    this.cleanup.push(() => document.removeEventListener('visibilitychange', onVisibility));

    // Image errors don't bubble; only the slide on screen reports its own.
    this.track.addEventListener(
      'error',
      (e) => {
        const img = e.target as HTMLElement;
        if (img.matches?.('img.main') && this.slides[this.active]?.root.contains(img)) {
          this.showError("Couldn't load this image.");
        }
      },
      true,
    );
    this.wireHold();

    // Phone Back closes the reader sheet first.
    const onPop = () => {
      if (this.readerPost && !history.state?.rrReader) this.closeReader(true);
    };
    window.addEventListener('popstate', onPop);
    this.cleanup.push(() => window.removeEventListener('popstate', onPop));

    const onKey = (e: KeyboardEvent) => this.onKey(e);
    window.addEventListener('keydown', onKey, true);
    this.cleanup.push(() => window.removeEventListener('keydown', onKey, true));

    this.cleanup.push(
      this.player.on((ev) => {
        if (ev === 'ready') this.setState({ loading: false, blocked: false });
        if (ev === 'loading' && this.player.video.readyState < 3) this.setState({ loading: true });
        if (ev === 'blocked') this.setState({ loading: false, blocked: true });
        if (ev === 'error') this.onPlayerError();
        if (ev === 'muted' || ev === 'autoplay-muted') this.syncSound();
        if (ev === 'no-captions') this.onNoCaptions();
      }),
    );

    const v = this.player.video;
    v.addEventListener('play', () => this.el.classList.remove('paused'));
    v.addEventListener('pause', () => this.el.classList.add('paused'));
    v.addEventListener('ended', () => {
      if (this.autoAdvance && !this.readerPost && !document.hidden) this.go(1);
    });
    v.addEventListener('timeupdate', () => this.updateSeek());
    v.addEventListener('progress', () => this.updateSeek());
    v.addEventListener('loadedmetadata', () => {
      const refs = this.slides[this.active];
      if (refs && v.videoWidth && v.videoHeight) {
        refs.root.classList.toggle('portrait', v.videoHeight / v.videoWidth >= 1.5);
      }
    });
    this.wireSeek();

    // Rotation: show/hide the chrome, and keep the same slide in view (slide
    // height changes, so the old scrollTop would land between two slides).
    const onOrientation = () => this.syncImmersive();
    this.landscape?.addEventListener('change', onOrientation);
    this.cleanup.push(() => this.landscape?.removeEventListener('change', onOrientation));
    let resizeFrame = 0;
    const onResize = () => {
      cancelAnimationFrame(resizeFrame);
      resizeFrame = requestAnimationFrame(() => {
        if (this.navigationTarget !== null) {
          this.track.scrollTo({ top: this.navigationTarget * this.track.clientHeight, behavior: 'smooth' });
        } else if (this.active >= 0) this.track.scrollTop = this.active * this.track.clientHeight;
      });
    };
    window.addEventListener('resize', onResize);
    this.cleanup.push(() => {
      cancelAnimationFrame(resizeFrame);
      window.removeEventListener('resize', onResize);
    });
  }

  private onClick(e: MouseEvent): void {
    if (this.held) {
      this.held = false;
      return;
    }
    const target = e.composedPath()[0] as HTMLElement;
    const btn = target.closest?.('[data-action]') as HTMLElement | null;
    if (btn) {
      if (this.el.classList.contains('immersive')) this.showChrome();
      e.preventDefault();
      this.runAction(btn.dataset.action || '', btn);
      return;
    }
    const spoiler = target.closest?.('.spoiler');
    if (spoiler) {
      spoiler.classList.add('shown');
      return;
    }
    if (target.closest?.('.reader')) return;
    // Tapping a cut-off text post opens the reader.
    const card = target.closest?.('.card');
    if (card?.classList.contains('overflowing') && !target.closest('a')) {
      if (this.activePost) this.openReader(this.activePost);
      return;
    }
    if (target.closest?.('a, .seek, .gallery .count, .top')) return;
    if (target.closest?.('.title')) {
      target.closest('.title')?.classList.toggle('open');
      return;
    }
    if (!target.closest?.('.slide')) return;

    // Single tap = play/pause (or unmute), double tap = upvote.
    const now = Date.now();
    if (now - this.lastTap < TAP_MS) {
      this.lastTap = 0;
      if (this.tapTimer) clearTimeout(this.tapTimer);
      this.tapTimer = null;
      this.doubleTap();
      return;
    }
    this.lastTap = now;
    this.tapTimer = setTimeout(() => {
      this.tapTimer = null;
      this.singleTap();
    }, TAP_MS);
  }

  private singleTap(): void {
    const post = this.activePost;
    if (!post || !isVideoKind(post)) return;
    // Landscape: the first tap only brings the controls back (also when the
    // video failed: the close button and rail must stay reachable).
    if (this.el.classList.contains('immersive')) {
      const hidden = !this.el.classList.contains('chrome-on');
      this.showChrome();
      if (hidden) return;
    }
    if (this.el.classList.contains('errored')) return;
    this.setState({ blocked: false });
    const playing = this.player.toggle();
    this.pulse(playing ? ICONS.play : ICONS.pause);
  }

  private doubleTap(): void {
    const post = this.activePost;
    if (!post) return;
    if (this.votes.get(post.id) !== 1 && !this.doVote(post, 'up')) return;
    this.pulse(ICONS.heart, 'heart');
  }

  private showError(message: string): void {
    const post = this.activePost;
    if (!post) return;
    this.setState({
      error: `${message} <a href="${escapeHtml(postUrl(post))}" target="_blank" rel="noopener">Open on Reddit</a>`,
    });
  }

  private share(post: Post): void {
    const url = postUrl(post);
    if (navigator.share && isMobile()) {
      // Rejects when the sheet is dismissed: nothing to report.
      navigator.share({ title: post.title, url }).catch(() => {});
      return;
    }
    const copied = navigator.clipboard?.writeText(url) ?? Promise.reject(new Error('no clipboard'));
    copied.then(
      () => this.toast('Link copied'),
      () => this.toast("Couldn't copy the link"),
    );
  }

  private syncAuto(): void {
    this.autoBtn.classList.toggle('on', this.autoAdvance);
    this.autoBtn.setAttribute('aria-pressed', String(this.autoAdvance));
    // `ended` only fires when the video isn't looping.
    this.player.video.loop = !this.autoAdvance;
  }

  // ---------- first run ----------

  private showHint(): void {
    this.el.classList.add('hinting');
    const done = () => {
      if (!this.el.classList.contains('hinting')) return;
      this.el.classList.remove('hinting');
      writeFlag('hint-seen', true);
    };
    this.hintTimer = setTimeout(done, HINT_MS);
    for (const type of ['pointerdown', 'wheel', 'keydown']) {
      this.el.addEventListener(type, done, { once: true, passive: true });
    }
  }

  // ---------- hold for 2× ----------

  private wireHold(): void {
    let x = 0;
    let y = 0;
    this.track.addEventListener(
      'pointerdown',
      (e) => {
        this.held = false;
        const target = e.target as HTMLElement;
        const post = this.activePost;
        if (!post || !isVideoKind(post) || target.closest('button, a, .info')) return;
        x = e.clientX;
        y = e.clientY;
        this.holdTimer = setTimeout(() => {
          if (this.player.video.paused) return;
          this.held = true;
          this.player.video.playbackRate = 2;
          this.el.classList.add('speeding');
        }, HOLD_MS);
      },
      { passive: true },
    );
    this.track.addEventListener(
      'pointermove',
      (e) => {
        if (!this.held && Math.hypot(e.clientX - x, e.clientY - y) > HOLD_SLOP) this.endHold();
      },
      { passive: true },
    );
    for (const type of ['pointerup', 'pointercancel', 'pointerleave']) {
      this.track.addEventListener(type, () => this.endHold(), { passive: true });
    }
    // A long press would otherwise open the video's context menu.
    this.track.addEventListener('contextmenu', (e) => {
      if (this.activePost && isVideoKind(this.activePost) && !(e.target as HTMLElement).closest('a')) {
        e.preventDefault();
      }
    });
  }

  private endHold(): void {
    if (this.holdTimer) clearTimeout(this.holdTimer);
    this.holdTimer = null;
    this.player.video.playbackRate = 1;
    this.el.classList.remove('speeding');
  }

  private onNoCaptions(): void {
    const btn = this.slides[this.active]?.root.querySelector<HTMLElement>('[data-action="captions"]');
    if (!btn) return;
    this.paintCaptions(btn, false);
    // Dimmed, not removed: nothing may move inside the track.
    btn.classList.add('unavailable');
    btn.setAttribute('aria-disabled', 'true');
    if (this.captionsAsked) this.toast('No captions for this video');
  }

  private paintCaptions(btn: HTMLElement, on: boolean): void {
    btn.classList.toggle('on', on);
    btn.setAttribute('aria-pressed', String(on));
  }

  private runAction(action: string, btn: HTMLElement): void {
    const post = this.activePost;
    switch (action) {
      case 'close':
        this.opts.onClose();
        break;
      case 'retry':
        this.loadMore(true);
        break;
      case 'top':
        this.navigationTarget = null;
        this.track.scrollTop = 0;
        this.settle();
        break;
      case 'share':
        if (post) this.share(post);
        break;
      case 'auto':
        this.autoAdvance = !this.autoAdvance;
        writeFlag('autoadvance', this.autoAdvance);
        this.syncAuto();
        this.toast(this.autoAdvance ? 'Auto-advance on' : 'Auto-advance off');
        break;
      case 'sound':
        // While the browser forced mute, the button means "give me sound".
        this.player.setMuted(this.player.autoplayMuted ? false : !this.player.muted);
        this.syncSound();
        break;
      case 'up':
      case 'down':
        if (post) this.doVote(post, action);
        break;
      case 'comments':
        if (post) this.opts.onOpenComments(post);
        break;
      case 'read':
        if (post) this.openReader(post);
        break;
      case 'reader-close':
        this.closeReader(false);
        break;
      case 'reader-comments':
        if (this.readerPost) this.opts.onOpenComments(this.readerPost);
        break;
      case 'captions':
        if (btn.classList.contains('unavailable')) {
          this.toast('No captions for this video');
          break;
        }
        this.captionsAsked = true;
        this.paintCaptions(btn, this.player.toggleCaptions());
        break;
      case 'fit':
        this.el.classList.toggle('fill');
        this.toast(this.el.classList.contains('fill') ? 'Fill screen' : 'Fit to screen');
        break;
    }
  }

  private onKey(e: KeyboardEvent): void {
    const t = e.composedPath()[0] as HTMLElement;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
    // Ctrl+F, Cmd+C, Alt+Left… belong to the browser.
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key;
    // Space and Enter press whatever has focus.
    if ((k === ' ' || k === 'Enter') && t?.closest?.('button, a')) return;
    if (this.readerPost) {
      // The reader scrolls natively; only Esc is ours.
      if (k === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        this.closeReader(false);
      }
      return;
    }
    let handled = true;
    if (k === 'ArrowDown' || k === 'j' || k === 'J' || k === 'PageDown') this.go(1);
    else if (k === 'ArrowUp' || k === 'k' || k === 'K' || k === 'PageUp') this.go(-1);
    else if (k === ' ' || k === 'Spacebar') this.singleTap();
    else if (k === 'm' || k === 'M') this.runAction('sound', this.soundBtn);
    else if (k === 'f' || k === 'F') this.runAction('fit', this.soundBtn);
    else if (k === 'a' || k === 'A') this.runAction('auto', this.autoBtn);
    else if (k === 'c' || k === 'C') {
      const cc = this.slides[this.active]?.root.querySelector<HTMLElement>('[data-action="captions"]');
      if (cc) this.runAction('captions', cc);
    } else if (k === 'Escape') this.opts.onClose();
    else if (k === 'Enter' && this.activePost) this.openReader(this.activePost);
    else if (k === 'ArrowRight' || k === 'ArrowLeft') {
      const strip = this.slides[this.active]?.media.querySelector<HTMLElement>('.gallery');
      if (strip)
        strip.scrollBy({
          left: (k === 'ArrowRight' ? 1 : -1) * strip.clientWidth,
          behavior: 'smooth',
        });
      else if (this.activePost && isVideoKind(this.activePost)) {
        this.player.video.currentTime += k === 'ArrowRight' ? 5 : -5;
      }
    } else handled = false;
    if (handled) {
      e.preventDefault();
      e.stopPropagation();
    }
  }

  // ---------- landscape (immersive) ----------

  /** Videos in landscape hide everything but the picture; text/image slides keep their chrome. */
  private syncImmersive(): void {
    const post = this.activePost;
    // The RedGifs iframe swallows taps, so its chrome must stay up.
    const fallback = !!this.slides[this.active]?.media.querySelector('.rg-fallback');
    const on = !!this.landscape?.matches && !!post && isVideoKind(post) && !fallback;
    this.el.classList.toggle('immersive', on);
    if (!on) this.hideChrome();
  }

  /** Controls visible for a few seconds; any further tap or button press restarts the clock. */
  private showChrome(): void {
    this.el.classList.add('chrome-on');
    if (this.chromeTimer) clearTimeout(this.chromeTimer);
    this.chromeTimer = setTimeout(() => {
      this.chromeTimer = null;
      // Keep them up while paused or dragging the seek bar.
      if (this.player.video.paused || this.seek.classList.contains('dragging')) this.showChrome();
      else this.el.classList.remove('chrome-on');
    }, CHROME_MS);
  }

  private hideChrome(): void {
    if (this.chromeTimer) clearTimeout(this.chromeTimer);
    this.chromeTimer = null;
    this.el.classList.remove('chrome-on');
  }

  // ---------- reader sheet (outside the track) ----------

  private openReader(post: Post): void {
    if (post.kind !== 'text') return;
    this.readerPost = post;
    const r = this.readerEl;
    r.style.setProperty('--hue', this.slides[this.active]?.root.style.getPropertyValue('--hue') || '16');
    const who = r.querySelector('.who') as HTMLElement;
    who.innerHTML = `<b>${escapeHtml(post.subreddit)}</b>${post.author ? ` · u/${escapeHtml(post.author)}` : ''}`;
    (r.querySelector('.reader-scroll h2') as HTMLElement).textContent = post.title;
    const md = r.querySelector('.reader-scroll .md') as HTMLElement;
    // post.html comes from our allow-list sanitizer.
    if (post.html) md.innerHTML = post.html;
    else md.textContent = post.text || '';
    (r.querySelector('.reader-scroll') as HTMLElement).scrollTop = 0;
    r.classList.add('open');
    r.inert = false;
    this.setBackgroundInert(true);
    if (!history.state?.rrReader) history.pushState({ ...history.state, rrReader: true }, '');
    (r.querySelector('[data-action="reader-close"]') as HTMLElement).focus({
      preventScroll: true,
    });
  }

  /** The sheet is modal: keep focus from reaching the reel under it. */
  private setBackgroundInert(inert: boolean): void {
    for (const el of this.el.querySelectorAll<HTMLElement>(':scope > .track, :scope > .top, :scope > .hud')) {
      el.inert = inert;
    }
  }

  /** fromHistory: Back already popped the reader's entry. */
  private closeReader(fromHistory: boolean): void {
    if (!this.readerPost) return;
    this.readerPost = null;
    this.readerEl.classList.remove('open');
    this.readerEl.inert = true;
    this.setBackgroundInert(false);
    if (!fromHistory && history.state?.rrReader) history.back();
    this.track.focus({ preventScroll: true });
  }

  // ---------- voting ----------

  private doVote(post: Post, dir: 'up' | 'down'): boolean {
    if (!post.el?.isConnected) {
      this.toast('Open the post on Reddit to vote');
      return false;
    }
    // Logged-out Reddit renders a login button; its login dialog would open inside the hidden page.
    if (document.querySelector('#login-button, shreddit-app[microapp-pool="logged-out"]')) {
      this.toast('Log in to Reddit to vote');
      return false;
    }
    const before = this.votes.get(post.id) || 0;
    if (!vote(post, dir)) {
      this.toast('Voting is not available for this post');
      return false;
    }
    const wanted: VoteState = dir === 'up' ? 1 : -1;
    this.setVote(post, before === wanted ? 0 : wanted);
    // Trust Reddit's button state once it settles.
    clearTimeout(this.voteChecks.get(post.id));
    this.voteChecks.set(
      post.id,
      setTimeout(() => {
        if (post.el?.isConnected) this.setVote(post, readVote(post));
      }, 900),
    );
    return true;
  }

  private setVote(post: Post, state: VoteState): void {
    this.votes.set(post.id, state);
    const refs = this.slides[this.opts.source.posts.indexOf(post)];
    if (refs) this.paintVote(post, refs);
  }

  private paintVote(post: Post, refs: SlideRefs): void {
    const state = this.votes.get(post.id) || 0;
    const base = (post.el && baseVotes.get(post.el)) || 0;
    setVoteUi(refs, state, post.score + state - base);
  }

  // ---------- seek bar (HUD) ----------

  private wireSeek(): void {
    const seek = this.seek;
    const v = this.player.video;
    const seekTo = (clientX: number) => {
      const rect = seek.getBoundingClientRect();
      const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / Math.max(1, rect.width)));
      if (Number.isFinite(v.duration)) {
        v.currentTime = ratio * v.duration;
        this.timeEl.textContent = `${formatTime(v.currentTime)} / ${formatTime(v.duration)}`;
      }
      this.updateSeek();
    };
    seek.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      seek.setPointerCapture(e.pointerId);
      seek.classList.add('dragging');
      seekTo(e.clientX);
    });
    seek.addEventListener('pointermove', (e) => {
      if (seek.classList.contains('dragging')) seekTo(e.clientX);
    });
    const end = (e: PointerEvent) => {
      seek.classList.remove('dragging');
      try {
        seek.releasePointerCapture(e.pointerId);
      } catch {}
    };
    seek.addEventListener('pointerup', end);
    seek.addEventListener('pointercancel', end);
  }

  /** Transform-only updates: no layout work at 4 Hz. */
  private updateSeek(reset = false): void {
    const v = this.player.video;
    if (reset || !Number.isFinite(v.duration) || v.duration <= 0) {
      this.seekFill.style.transform = 'scaleX(0)';
      this.seekBuffer.style.transform = 'scaleX(0)';
      return;
    }
    this.seekFill.style.transform = `scaleX(${v.currentTime / v.duration})`;
    this.seek.setAttribute('aria-valuenow', String(Math.round((v.currentTime / v.duration) * 100)));
    this.seek.setAttribute('aria-valuetext', `${formatTime(v.currentTime)} of ${formatTime(v.duration)}`);
    try {
      if (v.buffered.length) {
        this.seekBuffer.style.transform = `scaleX(${v.buffered.end(v.buffered.length - 1) / v.duration})`;
      }
    } catch {}
  }

  // ---------- feedback ----------

  private syncSound(): void {
    const muted = this.player.muted || this.player.autoplayMuted;
    this.soundBtn.innerHTML = muted ? ICONS.soundOff : ICONS.soundOn;
    this.soundBtn.setAttribute('aria-label', muted ? 'Unmute' : 'Mute');
    this.el.classList.toggle('autoplay-muted', this.player.autoplayMuted && !this.player.muted);
  }

  private pulse(icon: string, cls = ''): void {
    const p = document.createElement('div');
    p.className = `pulse ${cls}`;
    p.innerHTML = icon;
    this.hud.appendChild(p);
    setTimeout(() => p.remove(), 650);
  }

  private toast(message: string): void {
    this.toastEl.textContent = message;
    this.toastEl.classList.add('show');
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => this.toastEl.classList.remove('show'), 1800);
  }

  private onPlayerError(): void {
    const post = this.activePost;
    const refs = this.slides[this.active];
    this.setState({ loading: false });
    if (!post || !refs) return;
    if (post.kind === 'redgifs' && post.redgifsId) {
      this.redgifsFallback(refs, post.redgifsId);
      return;
    }
    this.showError("Couldn't play this one.");
    if (isMobile()) this.toast('Swipe for the next one');
  }

  /** RedGifs API/media unreachable: use RedGifs' own player (Reddit's CSP allows its iframe). */
  private redgifsFallback(refs: SlideRefs, id: string): void {
    this.player.stop();
    this.el.classList.remove('has-video');
    if (refs.media.querySelector('iframe.rg-fallback')) return;
    const frame = document.createElement('iframe');
    frame.className = 'rg-fallback';
    frame.src = `https://www.redgifs.com/ifr/${encodeURIComponent(id)}`;
    frame.allow = 'autoplay; fullscreen';
    refs.root.classList.add('vertical-embed');
    refs.media.appendChild(frame);
    this.syncImmersive();
  }
}
