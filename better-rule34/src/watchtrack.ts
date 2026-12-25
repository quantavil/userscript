import { h } from './dom';
import { isAllowedHost } from './parse';
import { isWatched, markWatched, onWatchChange, toggleWatched } from './watchstore';

/** Share of the video that must play before it counts as watched. */
const WATCH_THRESHOLD = 0.85;
/** Larger jumps in playback time are seeks, not watching. */
const MAX_JUMP_SECONDS = 2;
const CHECK_PATH = 'M9 16.2 4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4L9 16.2z';

export function watchIdFromPath(pathname: string): string | null {
  const match = /^\/videos?\/(\d{1,12})(?:\/|$)/.exec(pathname);
  return match ? match[1] : null;
}

interface CoverageTracker {
  /** Feed the playback position. Returns true once, when the threshold is first reached. */
  update(time: number, playing: boolean): boolean;
  /** Forget the last position (after pause or seek) so resumed play is not read as a jump. */
  reset(): void;
  readonly covered: number;
}

/** Counts distinct whole seconds of contiguous playback. Seeks and paused time do not count. */
export function createCoverageTracker(
  duration: number,
  threshold = WATCH_THRESHOLD,
  maxJump = MAX_JUMP_SECONDS,
): CoverageTracker {
  const seen = new Set<number>();
  let last: number | null = null;
  let reached = false;
  return {
    get covered(): number {
      return seen.size;
    },
    reset(): void {
      last = null;
    },
    update(time: number, playing: boolean): boolean {
      if (!playing || !Number.isFinite(time) || !(duration > 0)) {
        last = null;
        return false;
      }
      if (last !== null && time >= last && time - last <= maxJump) {
        for (let s = Math.floor(last); s <= Math.floor(time); s++) seen.add(s);
      } else {
        seen.add(Math.floor(time));
      }
      last = time;
      if (!reached && Math.min(seen.size, duration) / duration >= threshold) {
        reached = true;
        return true;
      }
      return false;
    },
  };
}

/**
 * True for the page's own player. Card previews and ad players do not count. The site's
 * video files live under /get_file/; a player may also use a blob or its own host.
 */
function isMainVideo(v: HTMLVideoElement): boolean {
  if (v.closest('.item.thumb')) return false;
  const src = v.currentSrc || v.src || v.querySelector('source')?.src || '';
  if (src.includes('/get_file/')) return true;
  if (!v.closest('#kt_player, .player, .video-player')) return false;
  if (!/^https?:/i.test(src)) return true;
  try {
    return isAllowedHost(new URL(src).hostname);
  } catch {
    return false;
  }
}

let attached = false;

/** Watches the page's player and marks the video watched at 85% of playback. */
export function attachWatchTracker(): void {
  const id = watchIdFromPath(window.location.pathname);
  if (!id || attached) return;
  attached = true;

  let video: HTMLVideoElement | null = null;
  let tracker: CoverageTracker | null = null;
  let duration = 0;

  const onTime = (e: Event): void => {
    const v = e.target;
    if (!(v instanceof HTMLVideoElement) || !isMainVideo(v)) return;
    const d = v.duration;
    if (!Number.isFinite(d) || d <= 0) return;
    // A new player or a new length (an ad before the video) starts the count over.
    if (!tracker || v !== video || Math.abs(d - duration) >= 1) {
      video = v;
      duration = d;
      tracker = createCoverageTracker(d);
    }
    const playing = !v.paused && !v.seeking && !v.ended;
    // A manual mark stays manual.
    if (tracker.update(v.currentTime, playing) && !isWatched(id)) markWatched(id, false);
  };
  const onBreak = (e: Event): void => {
    if (e.target === video) tracker?.reset();
  };
  // Media events do not bubble, so capture them. This also covers a player created later.
  document.addEventListener('timeupdate', onTime, true);
  document.addEventListener('pause', onBreak, true);
  document.addEventListener('seeking', onBreak, true);
}

function paintToggle(button: HTMLButtonElement): void {
  const on = isWatched(button.dataset.id ?? '');
  button.classList.toggle('is-on', on);
  button.setAttribute('aria-pressed', String(on));
  button.title = on ? 'Mark as unwatched' : 'Mark as watched';
  const label = button.querySelector('.vp-btn__label');
  if (label) label.textContent = on ? 'Watched' : 'Mark watched';
}

function checkIcon(): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('class', 'vp-ico');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', CHECK_PATH);
  svg.append(path);
  return svg;
}

function floatingHost(): HTMLElement {
  let dock = document.querySelector<HTMLElement>('.br34-dock');
  if (!dock) {
    dock = h('div', { class: 'br34-dock' });
    (document.body || document.documentElement).append(dock);
  }
  return dock;
}

let toggleSubscribed = false;

/**
 * "Mark watched" on a video page, in the action row next to Download and Share.
 * Falls back to a floating button when the page has no action row.
 */
export function mountWatchToggle(): void {
  const id = watchIdFromPath(window.location.pathname);
  if (!id) return;
  let button = document.querySelector<HTMLButtonElement>('.br34-watch-btn');
  if (!button) {
    button = h(
      'button',
      { type: 'button', class: 'vp-btn br34-watch-btn', 'data-id': id },
      checkIcon(),
      h('span', { class: 'vp-btn__label' }),
    );
    button.addEventListener('click', () => toggleWatched(id));
  }
  if (!button.isConnected) {
    const row = document.querySelector<HTMLElement>('.vp-actions') ?? floatingHost();
    row.insertBefore(button, row.querySelector(':scope > [data-sheet="more"]'));
  }
  paintToggle(button);
  if (!toggleSubscribed) {
    toggleSubscribed = true;
    onWatchChange(() => {
      for (const b of document.querySelectorAll<HTMLButtonElement>('.br34-watch-btn'))
        paintToggle(b);
    });
  }
}
