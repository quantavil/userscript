import { beforeEach, describe, expect, it } from 'bun:test';
import { JSDOM } from 'jsdom';
import { Diagnostics } from '../src/diagnostics';
import { pickTop, PreviewPool } from '../src/pool';

type IoCallback = (entries: IntersectionObserverEntry[]) => void;

class MockIntersectionObserver {
  static instances: MockIntersectionObserver[] = [];
  readonly observed = new Set<Element>();
  private readonly cb: IoCallback;

  constructor(cb: IoCallback) {
    this.cb = cb;
    MockIntersectionObserver.instances.push(this);
  }

  observe(el: Element): void {
    this.observed.add(el);
  }

  unobserve(el: Element): void {
    this.observed.delete(el);
  }

  disconnect(): void {
    this.observed.clear();
  }

  trigger(entries: Array<{ target: Element; intersectionRatio: number }>): void {
    this.cb(
      entries.map((e) => ({
        target: e.target,
        intersectionRatio: e.intersectionRatio,
        isIntersecting: e.intersectionRatio > 0,
      })) as unknown as IntersectionObserverEntry[],
    );
  }
}

interface FakeVideoControls {
  video: HTMLVideoElement;
  playCalls: number;
  pauseCalls: number;
  loadCalls: number;
  rejectWith?: string;
}

function makeFakeVideo(doc: Document): FakeVideoControls {
  const video = doc.createElement('video');
  video.className = 'up-video';
  video.dataset.upOwned = '1';
  const ctrl: FakeVideoControls = {
    video,
    playCalls: 0,
    pauseCalls: 0,
    loadCalls: 0,
  };
  Object.defineProperty(video, 'play', {
    configurable: true,
    value: () => {
      ctrl.playCalls += 1;
      if (ctrl.rejectWith) {
        const err = new Error(ctrl.rejectWith);
        err.name = ctrl.rejectWith;
        return Promise.reject(err);
      }
      return Promise.resolve();
    },
  });
  Object.defineProperty(video, 'pause', {
    configurable: true,
    value: () => {
      ctrl.pauseCalls += 1;
    },
  });
  Object.defineProperty(video, 'load', {
    configurable: true,
    value: () => {
      ctrl.loadCalls += 1;
    },
  });
  return ctrl;
}

describe('pickTop', () => {
  it('ranks by ratio descending, adds hysteresis for active slots, and enforces max cap', () => {
    const items = [
      { item: 'a', ratio: 0.4 },
      { item: 'b', ratio: 0.9 },
      { item: 'c', ratio: 0.85 },
      { item: 'd', ratio: 1.0 },
    ];
    expect(pickTop(items, 2, 0.5)).toEqual(['d', 'b']);
    expect(pickTop(items, 2, 0.5, new Set(['c']))).toEqual(['d', 'c']);
  });
});

describe('PreviewPool', () => {
  let doc: Document;
  let dom: JSDOM;
  let fakes: FakeVideoControls[];

  beforeEach(() => {
    MockIntersectionObserver.instances = [];
    dom = new JSDOM(
      `<!doctype html><html><body>
        <div id="grid">
          <div class="card" data-preview="https://cdn.site.com/1.mp4"><a class="wrap"><img src="1.jpg"></a></div>
          <div class="card" data-preview="https://cdn.site.com/2.mp4"><a class="wrap"><img src="2.jpg"></a></div>
          <div class="card" data-preview="https://cdn.site.com/3.mp4"><a class="wrap"><img src="3.jpg"></a></div>
          <div class="card" data-preview="https://cdn.site.com/4.mp4"><a class="wrap"><img src="4.jpg"></a></div>
        </div>
      </body></html>`,
      { url: 'https://site.com/' },
    );
    doc = dom.window.document;
    Object.defineProperty(doc, 'hidden', { configurable: true, value: false });
    globalThis.window = dom.window as unknown as Window & typeof globalThis;
    globalThis.document = doc;
    globalThis.HTMLElement = dom.window.HTMLElement;
    globalThis.HTMLVideoElement = dom.window.HTMLVideoElement;
    globalThis.HTMLImageElement = dom.window.HTMLImageElement;
    globalThis.IntersectionObserver =
      MockIntersectionObserver as unknown as typeof IntersectionObserver;
    globalThis.getComputedStyle = dom.window.getComputedStyle;
    fakes = [];
  });

  it('caps active players cleanly, creates fresh videos, and releases decoders on stop', () => {
    const diag = new Diagnostics();
    const pool = new PreviewPool({
      maxActive: 2,
      dwellMs: 0,
      diagnostics: diag,
      createVideo: () => {
        const f = makeFakeVideo(doc);
        fakes.push(f);
        return f.video;
      },
    });

    const cards = Array.from(doc.querySelectorAll<HTMLElement>('.card'));
    for (const c of cards) pool.observe(c);
    const io = MockIntersectionObserver.instances[0];
    const wraps = cards.map((c) => c.querySelector<HTMLElement>('.wrap')!);

    io.trigger([
      { target: wraps[0], intersectionRatio: 0.6 },
      { target: wraps[1], intersectionRatio: 0.9 },
      { target: wraps[2], intersectionRatio: 0.8 },
    ]);

    expect(pool.getActiveCount()).toBe(2);
    expect(fakes).toHaveLength(2);
    expect(wraps[1].querySelector('video')?.src).toBe('https://cdn.site.com/2.mp4');
    expect(wraps[2].querySelector('video')?.src).toBe('https://cdn.site.com/3.mp4');
    expect(wraps[0].querySelector('video')).toBeNull();

    wraps[1].querySelector('video')!.dispatchEvent(new window.Event('playing'));
    expect(wraps[1].classList.contains('up-playing')).toBe(true);
    expect(wraps[1].dataset.upDiag).toBe('OK');
    expect(diag.getCounts().playing).toBe(1);

    io.trigger([
      { target: wraps[1], intersectionRatio: 0 },
      { target: wraps[3], intersectionRatio: 0.95 },
    ]);
    expect(fakes).toHaveLength(3);
    expect(wraps[1].querySelector('video')).toBeNull();
    expect(wraps[1].dataset.upDiag).toBeUndefined();
    expect(wraps[3].querySelector('video')?.src).toBe('https://cdn.site.com/4.mp4');
    expect(fakes[0].pauseCalls).toBeGreaterThan(0);
    expect(fakes[0].loadCalls).toBeGreaterThan(0);

    pool.destroy();
    expect(pool.getActiveCount()).toBe(0);
    expect(doc.querySelectorAll('video')).toHaveLength(0);
  });

  it('does not block previews when 40 paused preload=none host videos exist in the DOM', () => {
    const grid = doc.getElementById('grid')!;
    for (let i = 0; i < 40; i++) {
      const hv = doc.createElement('video');
      Object.defineProperty(hv, 'paused', { value: true });
      Object.defineProperty(hv, 'readyState', { value: 0 });
      grid.append(hv);
    }
    const diag = new Diagnostics();
    const pool = new PreviewPool({
      maxActive: 2,
      dwellMs: 0,
      diagnostics: diag,
      createVideo: () => makeFakeVideo(doc).video,
    });
    const cards = Array.from(doc.querySelectorAll<HTMLElement>('.card'));
    for (const c of cards) pool.observe(c);
    const wraps = cards.map((c) => c.querySelector<HTMLElement>('.wrap')!);
    MockIntersectionObserver.instances[0].trigger([
      { target: wraps[0], intersectionRatio: 1 },
      { target: wraps[1], intersectionRatio: 1 },
    ]);
    expect(pool.getActiveCount()).toBe(2);
    pool.destroy();
  });

  it('handles effectiveDirective media-src violations and ignores empty blockedURI', () => {
    const diag = new Diagnostics();
    const pool = new PreviewPool({
      maxActive: 2,
      dwellMs: 0,
      diagnostics: diag,
      createVideo: () => makeFakeVideo(doc).video,
    });
    const cards = Array.from(doc.querySelectorAll<HTMLElement>('.card'));
    for (const c of cards) pool.observe(c);
    const wraps = cards.map((c) => c.querySelector<HTMLElement>('.wrap')!);
    MockIntersectionObserver.instances[0].trigger([
      { target: wraps[0], intersectionRatio: 1 },
      { target: wraps[1], intersectionRatio: 1 },
    ]);
    expect(pool.getActiveCount()).toBe(2);

    const emptyEvent = new window.Event('securitypolicyviolation') as SecurityPolicyViolationEvent;
    Object.assign(emptyEvent, {
      violatedDirective: 'default-src',
      effectiveDirective: 'media-src',
      blockedURI: '',
    });
    doc.dispatchEvent(emptyEvent);
    expect(pool.getActiveCount()).toBe(2);

    const targetEvent = new window.Event('securitypolicyviolation') as SecurityPolicyViolationEvent;
    Object.assign(targetEvent, {
      violatedDirective: 'default-src',
      effectiveDirective: 'media-src',
      blockedURI: 'https://cdn.site.com/1.mp4',
    });
    doc.dispatchEvent(targetEvent);
    expect(pool.getActiveCount()).toBe(1);
    expect(wraps[0].dataset.upDiag).toBe('CSP');
    pool.destroy();
  });

  it('skips playback when saveData is enabled and recovers when disabled', () => {
    let saveData = true;
    const diag = new Diagnostics();
    const pool = new PreviewPool({
      maxActive: 3,
      dwellMs: 0,
      diagnostics: diag,
      saveData: () => saveData,
      createVideo: () => {
        const f = makeFakeVideo(doc);
        fakes.push(f);
        return f.video;
      },
    });

    const card = doc.querySelector<HTMLElement>('.card')!;
    const wrap = card.querySelector<HTMLElement>('.wrap')!;
    pool.observe(card);
    MockIntersectionObserver.instances[0].trigger([{ target: wrap, intersectionRatio: 1 }]);

    expect(pool.getActiveCount()).toBe(0);
    expect(diag.getCounts().saveDataSkip).toBe(1);

    saveData = false;
    pool.reconcile();
    expect(pool.getActiveCount()).toBe(1);
    pool.destroy();
  });

  it('pauses on NotAllowedError until user gesture unlocks playback and builds debug report', async () => {
    const diag = new Diagnostics();
    let shouldReject = true;
    const pool = new PreviewPool({
      maxActive: 1,
      dwellMs: 0,
      diagnostics: diag,
      createVideo: () => {
        const f = makeFakeVideo(doc);
        if (shouldReject) f.rejectWith = 'NotAllowedError';
        fakes.push(f);
        return f.video;
      },
    });

    const card = doc.querySelector<HTMLElement>('.card')!;
    const wrap = card.querySelector<HTMLElement>('.wrap')!;
    pool.observe(card);
    MockIntersectionObserver.instances[0].trigger([{ target: wrap, intersectionRatio: 1 }]);

    await Promise.resolve();
    await Promise.resolve();
    expect(diag.getCounts().autoplay).toBe(1);
    expect(pool.getActiveCount()).toBe(0);

    pool.reconcile();
    expect(fakes).toHaveLength(1);

    shouldReject = false;
    doc.dispatchEvent(new window.Event('pointerdown'));
    expect(fakes).toHaveLength(2);
    expect(pool.getActiveCount()).toBe(1);

    const report = diag.buildReport({
      host: 'site.com',
      mode: 'static',
      enabled: true,
      autoEnableAll: false,
      hoverProbe: true,
      saveData: false,
      cap: 3,
      trackedCards: 1,
      activePlayers: 1,
      sampleDataKeys: ['data-preview'],
    });
    expect(report).toContain('host: site.com');
    expect(report).toContain('autoplay: Autoplay blocked');
    pool.destroy();
  });

  it('restores existing/lazy video props cleanly and evicts detached wrappers', () => {
    const card = doc.createElement('div');
    card.className = 'card';
    const wrap = doc.createElement('a');
    wrap.className = 'inline-wrap';
    const existing = makeFakeVideo(doc).video;
    delete existing.dataset.upOwned;
    existing.muted = false;
    existing.loop = false;
    existing.dataset.src = 'https://cdn.site.com/lazy-existing.mp4';
    wrap.append(existing);
    card.append(wrap);
    doc.getElementById('grid')!.append(card);

    const diag = new Diagnostics();
    const pool = new PreviewPool({
      maxActive: 2,
      dwellMs: 0,
      diagnostics: diag,
    });
    pool.observe(card);
    const io = MockIntersectionObserver.instances[0];
    io.trigger([{ target: wrap, intersectionRatio: 0.9 }]);
    expect(pool.getActiveCount()).toBe(1);
    expect(existing.getAttribute('src')).toBe('https://cdn.site.com/lazy-existing.mp4');
    expect(existing.muted).toBe(true);

    existing.dispatchEvent(new window.Event('playing'));
    expect(existing.classList.contains('up-existing-playing')).toBe(true);

    io.trigger([{ target: wrap, intersectionRatio: 0 }]);
    expect(existing.classList.contains('up-existing-playing')).toBe(false);
    expect(existing.muted).toBe(false);
    expect(existing.loop).toBe(false);
    expect(existing.getAttribute('src')).toBeNull();
    expect(doc.contains(existing)).toBe(true);

    // Detached wrapper inside stable card is evicted on reconcile
    wrap.remove();
    pool.reconcile();
    expect(pool.getTrackedCards()).not.toContain(card);
    pool.destroy();
  });

  it('auto-discovers hover-injected previews via adaptive probe', async () => {
    dom.reconfigure({ url: 'https://hover-tube.test/videos' });
    doc.body.innerHTML = `
      <main>
        <div class="card"><a class="wrap" href="/1"><img src="1.jpg"></a></div>
        <div class="card"><a class="wrap" href="/2"><img src="2.jpg"></a></div>
      </main>
    `;
    const cards = Array.from(doc.querySelectorAll<HTMLElement>('.card'));
    for (const card of cards) {
      const wrap = card.querySelector<HTMLElement>('.wrap')!;
      wrap.addEventListener('mouseenter', () => {
        const v = makeFakeVideo(doc).video;
        delete v.dataset.upOwned;
        v.className = 'hover-vid';
        v.src = 'https://hover-tube.test/clip.mp4';
        wrap.append(v);
      });
      wrap.addEventListener('mouseleave', () => {
        wrap.querySelector('.hover-vid')?.remove();
      });
    }

    const diag = new Diagnostics();
    const pool = new PreviewPool({
      maxActive: 2,
      dwellMs: 0,
      hoverProbeMs: 25,
      diagnostics: diag,
    });
    for (const c of cards) pool.observe(c);
    const wraps = cards.map((c) => c.querySelector<HTMLElement>('.wrap')!);
    MockIntersectionObserver.instances[0].trigger([
      { target: wraps[0], intersectionRatio: 1 },
      { target: wraps[1], intersectionRatio: 0.9 },
    ]);

    expect(pool.getHoverDiscoveryState()).toBe('probing');
    await new Promise((r) => setTimeout(r, 45));
    expect(pool.getHoverDiscoveryState()).toBe('supported');
    expect(pool.getActiveCount()).toBe(2);
    expect(wraps[0].dataset.upDiag).toBe('HOVER');
    expect(wraps[0].querySelector('.hover-vid')).not.toBeNull();

    pool.destroy();
    expect(wraps[0].querySelector('.hover-vid')).toBeNull();
  });

  const playable = (options: { hoverProbeMs?: number } = {}) =>
    new PreviewPool({
      maxActive: 2,
      dwellMs: 0,
      diagnostics: new Diagnostics(),
      createVideo: () => makeFakeVideo(doc).video,
      ...options,
    });

  const show = (pool: PreviewPool, card: HTMLElement): HTMLElement => {
    const wrap = card.querySelector<HTMLElement>('.wrap')!;
    pool.observe(card);
    MockIntersectionObserver.instances[0].trigger([{ target: wrap, intersectionRatio: 1 }]);
    return wrap;
  };

  it('replaces the player when a recycled card swaps its clip', () => {
    const pool = playable();
    const card = doc.querySelector<HTMLElement>('.card')!;
    const wrap = show(pool, card);

    card.dataset.preview = 'https://cdn.site.com/recycled.mp4';
    pool.invalidate(card);
    pool.reconcile();

    const videos = wrap.querySelectorAll('video');
    expect(videos).toHaveLength(1);
    expect(videos[0].src).toBe('https://cdn.site.com/recycled.mp4');
    pool.destroy();
  });

  it('re-tracks a card whose thumbnail was re-rendered', () => {
    const pool = playable();
    const card = doc.querySelector<HTMLElement>('.card')!;
    show(pool, card);

    card.innerHTML = '<a class="wrap"><img src="new.jpg"></a>';
    const wrap = show(pool, card);

    expect(pool.getTrackedCards()).toEqual([card]);
    expect(wrap.querySelector('video')).not.toBeNull();
    pool.destroy();
  });

  it('yields to a video with sound outside the cards, then resumes', () => {
    const pool = playable();
    show(pool, doc.querySelector<HTMLElement>('.card')!);
    const main = doc.createElement('video');
    let paused = false;
    Object.defineProperty(main, 'paused', { get: () => paused });
    doc.body.append(main);

    main.dispatchEvent(new window.Event('play'));
    expect(pool.getPauseReason()).toBe('watching');
    expect(pool.getActiveCount()).toBe(0);

    paused = true;
    main.dispatchEvent(new window.Event('pause'));
    expect(pool.getActiveCount()).toBe(1);
    pool.destroy();
  });

  it('resumes a host video it found playing, instead of leaving it paused', () => {
    const card = doc.querySelector<HTMLElement>('.card')!;
    const host = makeFakeVideo(doc);
    delete host.video.dataset.upOwned;
    host.video.autoplay = true;
    host.video.muted = true;
    host.video.src = 'https://cdn.site.com/own.mp4';
    card.querySelector('.wrap')!.append(host.video);
    const pool = playable();
    show(pool, card);
    const before = host.playCalls;

    pool.destroy();
    expect(host.playCalls).toBe(before + 1);
  });

  it('tries further cards before deciding a page has no hover previews', async () => {
    doc.body.innerHTML = [1, 2]
      .map((i) => `<div class="card"><a class="wrap" href="/${i}"><img src="${i}.jpg"></a></div>`)
      .join('');
    const [ad, real] = Array.from(doc.querySelectorAll<HTMLElement>('.card'));
    real.querySelector('.wrap')!.addEventListener('mouseenter', () => {
      real.dataset.preview = 'https://cdn.site.com/late.mp4';
    });
    const pool = playable({ hoverProbeMs: 10 });
    pool.observe(ad);
    pool.observe(real);
    MockIntersectionObserver.instances[0].trigger([
      { target: ad.querySelector('.wrap')!, intersectionRatio: 1 },
      { target: real.querySelector('.wrap')!, intersectionRatio: 0.9 },
    ]);

    await new Promise((r) => setTimeout(r, 40));
    expect(pool.getHoverDiscoveryState()).toBe('supported');
    pool.destroy();
  });
});
