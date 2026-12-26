/**
 * One shared <video> for the whole reel.
 *
 * The element is moved into whichever slide is active. Reusing a single
 * element means: exactly one audio stream can exist (no bleed by construction),
 * and once the user's first tap has played it, mobile browsers (iOS included)
 * keep allowing it to play with sound for later slides.
 */

import Hls from 'hls.js';
import type { Post, VideoSource } from '../feed/types';
import { readFlag, writeFlag } from '../store';
import { cancelRedgifsExcept, clearRedgifsCache, getRedgifs, pickRedgifsUrl, redgifsBlobUrl } from './redgifs';

export type PlayerEvent = 'muted' | 'autoplay-muted' | 'blocked' | 'error' | 'loading' | 'ready' | 'no-captions';

export function isMobile(): boolean {
  try {
    return matchMedia('(pointer: coarse)').matches || window.innerWidth < 760;
  } catch {
    return false;
  }
}

/** Packaged mp4 list is sorted best-first; phones take the best rendition up to 720p. */
export function pickMp4(source: VideoSource, mobile: boolean): string {
  const best = source.mp4[0];
  if (!best) return '';
  if (!mobile) return best.url;
  // "720p" is the short side; renditions of unknown size count as fitting.
  return (source.mp4.find((m) => Math.min(m.w, m.h) <= 720) || source.mp4[source.mp4.length - 1]).url;
}

type Candidate = { type: 'mp4' | 'hls'; url: string };

export class Player {
  readonly video: HTMLVideoElement;
  private preloader: HTMLVideoElement;
  private hls: Hls | null = null;
  private generation = 0;
  private captionsUrl = '';
  private captionsBlob = '';
  private captionsRequest: Promise<string> | null = null;
  /** The HLS manifest carries its own subtitles; null until it is read. */
  private hlsSubtitles: boolean | null = null;
  private _muted = readFlag('muted');
  private _captions = false;
  private listeners = new Set<(e: PlayerEvent) => void>();
  private current: Post | null = null;
  private queue: Candidate[] = [];
  /** The RedGifs file for the slide on screen, while it may still be downloading. */
  private downloading: Promise<unknown> | null = null;

  constructor() {
    this.video = document.createElement('video');
    this.video.className = 'rr-video';
    this.video.playsInline = true;
    this.video.setAttribute('playsinline', '');
    this.video.setAttribute('webkit-playsinline', '');
    this.video.loop = true;
    this.video.preload = 'auto';
    this.video.disableRemotePlayback = true;
    this.video.addEventListener('waiting', () => this.emit('loading'));
    this.video.addEventListener('playing', () => this.emit('ready'));
    this.video.addEventListener('error', () => {
      // Only element-level failures (bad/expired mp4, unsupported type); hls.js reports its own.
      if (this.current && !this.hls && this.video.getAttribute('src')) this.nextSource(this.generation);
    });
    this.video.addEventListener('volumechange', () => {
      // A system/native control changed it: adopt as the preference.
      if (this.video.muted !== this._muted && !this.autoplayMuted) {
        this._muted = this.video.muted;
        writeFlag('muted', this._muted);
        this.emit('muted');
      }
    });

    this.preloader = document.createElement('video');
    this.preloader.muted = true;
    this.preloader.preload = 'auto';
    this.preloader.playsInline = true;
  }

  /** True while the browser forced mute because audible autoplay was blocked. */
  autoplayMuted = false;

  get muted(): boolean {
    return this._muted;
  }

  get captions(): boolean {
    return this._captions;
  }

  on(cb: (e: PlayerEvent) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  private emit(e: PlayerEvent): void {
    this.listeners.forEach((cb) => {
      try {
        cb(e);
      } catch {}
    });
  }

  private resetSource(): void {
    if (this.hls) {
      this.hls.destroy();
      this.hls = null;
    }
    for (const t of this.video.querySelectorAll('track')) t.remove();
    if (this.captionsBlob) {
      URL.revokeObjectURL(this.captionsBlob);
      this.captionsBlob = '';
    }
    this.captionsUrl = '';
    this.captionsRequest = null;
    this.video.removeAttribute('src');
    this.video.removeAttribute('poster');
    try {
      this.video.load();
    } catch {}
  }

  /** Candidate sources for a Reddit video, best first: progressive mp4, then HLS. */
  private sourcesFor(v: VideoSource): Candidate[] {
    const list: Candidate[] = [];
    const mp4 = pickMp4(v, isMobile());
    if (mp4) list.push({ type: 'mp4', url: mp4 });
    if (v.hls) list.push({ type: 'hls', url: v.hls });
    return list;
  }

  /**
   * HLS: hls.js whenever MediaSource works. Measured on Chrome 154: it answers
   * "maybe" for native HLS yet fails Reddit's CMAF streams (MEDIA_ERR_SRC_NOT_SUPPORTED),
   * so native HLS is only the last resort (iOS without MSE).
   */
  private attachHls(url: string, gen: number): void {
    if (Hls.isSupported()) {
      const hls = new Hls({ capLevelToPlayerSize: true, maxBufferLength: 15, startLevel: -1 });
      this.hls = hls;
      this.hlsSubtitles = null;
      // hls.js shows manifest subtitles by default: the captions switch decides.
      hls.subtitleDisplay = this._captions;
      hls.on(Hls.Events.MANIFEST_PARSED, (_e, data) => {
        if (gen !== this.generation || this.hls !== hls) return;
        this.hlsSubtitles = !!data.subtitleTracks?.length;
        if (this.hlsSubtitles) this.removeTrack();
        if (this._captions) void this.applyCaptions(gen);
      });
      let recovered = false;
      hls.on(Hls.Events.ERROR, (_e, data) => {
        if (!data.fatal || gen !== this.generation || this.hls !== hls) return;
        // One recovery attempt: an unplayable codec would otherwise loop forever.
        if (data.type === Hls.ErrorTypes.MEDIA_ERROR && !recovered) {
          recovered = true;
          hls.recoverMediaError();
          this.play();
          return;
        }
        this.nextSource(gen);
      });
      hls.loadSource(url);
      hls.attachMedia(this.video);
    } else if (this.video.canPlayType('application/vnd.apple.mpegurl')) {
      this.video.src = url;
    } else {
      this.nextSource(gen);
    }
  }

  /** Try the next candidate source; report an error when none is left. */
  private nextSource(gen: number): void {
    if (gen !== this.generation) return;
    const next = this.queue.shift();
    if (!next) {
      this.emit('error');
      return;
    }
    if (this.hls) {
      this.hls.destroy();
      this.hls = null;
    }
    if (next.type === 'mp4') this.video.src = next.url;
    else this.attachHls(next.url, gen);
    this.play();
  }

  /** Load a post's video into the shared element and start it. */
  async load(post: Post): Promise<void> {
    const gen = ++this.generation;
    this.current = post;
    this.downloading = null;
    if (this.autoplayMuted) {
      this.autoplayMuted = false;
      this.emit('muted');
    }
    this.resetSource();
    this.emit('loading');

    try {
      if (post.kind === 'video' && post.video) {
        const v = post.video;
        if (v.poster) this.video.poster = v.poster;
        if (v.captions) this.captionsUrl = v.captions;
        this.queue = this.sourcesFor(v);
        this.nextSource(gen);
        if (this._captions) void this.applyCaptions(gen);
      } else if (post.kind === 'redgifs' && post.redgifsId) {
        const id = post.redgifsId;
        const file = getRedgifs(id).then((info) => {
          if (gen !== this.generation) return '';
          if (info.poster) this.video.poster = info.poster;
          return redgifsBlobUrl(pickRedgifsUrl(info, isMobile()), id);
        });
        this.downloading = file.catch(() => {});
        const blob = await file;
        if (gen !== this.generation) return;
        this.queue = [];
        this.video.src = blob;
        this.play();
      }
    } catch {
      if (gen === this.generation) this.emit('error');
    }
  }

  /** Warm the cache for the next slide (muted, never audible) and drop stale downloads. */
  preload(post: Post | undefined): void {
    cancelRedgifsExcept([this.current?.redgifsId, post?.redgifsId]);
    if (!this.downloading) {
      this.warm(post);
      return;
    }
    // The one on screen downloads first: a second whole file would slow it down.
    // The next one's details are small, so ask for them right away.
    if (post?.kind === 'redgifs' && post.redgifsId) getRedgifs(post.redgifsId).catch(() => {});
    const gen = this.generation;
    void this.downloading.then(() => {
      if (gen === this.generation) this.warm(post);
    });
  }

  private warm(post: Post | undefined): void {
    if (post?.kind === 'video' && post.video) {
      const mp4 = pickMp4(post.video, isMobile());
      if (mp4 && this.preloader.src !== mp4) {
        this.preloader.src = mp4;
        try {
          this.preloader.load();
        } catch {}
      }
    } else if (post?.kind === 'redgifs' && post.redgifsId) {
      const id = post.redgifsId;
      const gen = this.generation;
      getRedgifs(id)
        .then((info) => (gen === this.generation ? redgifsBlobUrl(pickRedgifsUrl(info, isMobile()), id) : ''))
        .catch(() => {});
    }
  }

  play(): void {
    const v = this.video;
    const gen = this.generation;
    v.muted = this._muted;
    const p = v.play();
    p?.catch?.((err: Error) => {
      if (gen !== this.generation || err?.name !== 'NotAllowedError') return;
      if (!v.muted) {
        // Audible autoplay blocked (no gesture yet): play muted, next tap unmutes.
        this.autoplayMuted = true;
        v.muted = true;
        this.emit('autoplay-muted');
        v.play().catch(() => {
          if (gen === this.generation) this.emit('blocked');
        });
      } else {
        // All autoplay blocked (e.g. iOS Low Power Mode, strict browser setting): wait for a tap.
        this.emit('blocked');
      }
    });
  }

  pause(): void {
    this.video.pause();
  }

  /** Tap: unmute if the browser forced mute, otherwise play/pause. Returns playing state. */
  toggle(): boolean {
    if (this.autoplayMuted && !this._muted) {
      this.autoplayMuted = false;
      this.video.muted = false;
      if (this.video.paused) this.play();
      this.emit('muted');
      return true;
    }
    if (this.video.paused) {
      this.play();
      return true;
    }
    this.video.pause();
    return false;
  }

  setMuted(muted: boolean): void {
    this._muted = muted;
    this.autoplayMuted = false;
    writeFlag('muted', muted);
    this.video.muted = muted;
    if (!muted && this.video.paused && this.video.src) this.play();
    this.emit('muted');
  }

  toggleCaptions(): boolean {
    this._captions = !this._captions;
    if (this._captions) void this.applyCaptions(this.generation);
    else this.removeTrack();
    if (this.hls) this.hls.subtitleDisplay = this._captions;
    return this._captions;
  }

  private removeTrack(): void {
    this.video.querySelector('track[data-rr]')?.remove();
  }

  /**
   * HLS streams that list subtitles are switched in hls.js. Otherwise Reddit's
   * caption file is fetched (v.redd.it allows CORS) and attached as a blob track.
   */
  private async applyCaptions(gen: number): Promise<void> {
    if (this.hls && this.hlsSubtitles !== false) {
      // Still reading the manifest: MANIFEST_PARSED calls back.
      if (!this.hlsSubtitles) return;
      this.hls.subtitleDisplay = true;
      if (this.hls.subtitleTrack < 0) this.hls.subtitleTrack = 0;
      return;
    }
    if (!this.captionsUrl || this.video.querySelector('track[data-rr]')) return;
    try {
      this.captionsRequest ??= fetch(this.captionsUrl, { credentials: 'omit' }).then(async (res) => {
        if (!res.ok) throw new Error(`captions ${res.status}`);
        return res.text();
      });
      const text = await this.captionsRequest;
      if (gen !== this.generation || !this._captions || this.video.querySelector('track[data-rr]')) return;
      this.captionsBlob ||= URL.createObjectURL(new Blob([text], { type: 'text/vtt' }));
      const track = document.createElement('track');
      track.dataset.rr = '';
      track.kind = 'subtitles';
      track.srclang = 'en';
      track.default = true;
      track.src = this.captionsBlob;
      this.video.appendChild(track);
      track.track.mode = 'showing';
    } catch {
      if (gen !== this.generation) return;
      // Reddit often lists a caption file that answers 403.
      this.captionsRequest = null;
      this.emit('no-captions');
    }
  }

  /** Reel closed: also stop the preloader's download. */
  dispose(): void {
    this.stop();
    clearRedgifsCache();
    this.preloader.removeAttribute('src');
    try {
      this.preloader.load();
    } catch {}
  }

  /** Detach everything (non-video slide). */
  stop(): void {
    this.generation++;
    this.current = null;
    this.downloading = null;
    this.queue = [];
    this.video.pause();
    this.resetSource();
    this.video.remove();
  }
}
