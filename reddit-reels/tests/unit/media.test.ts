import { afterEach, describe, expect, it } from 'bun:test';
import { pickMp4 } from '../../src/media/player';
import {
  cancelRedgifsExcept,
  clearRedgifsCache,
  getRedgifs,
  pickRedgifsUrl,
  redgifsBlobUrl,
} from '../../src/media/redgifs';

const rendition = (w: number, h: number) => ({ url: `https://packaged-media.redd.it/x/pb/m2-res_${h}p.mp4`, w, h });
const source = {
  mp4: [rendition(1080, 1920), rendition(720, 1280), rendition(480, 854)],
  hls: '',
  poster: '',
  captions: '',
  width: 1080,
  height: 1920,
};

describe('source selection', () => {
  it('desktop takes the best mp4, phones the best up to 720p on the short side', () => {
    expect(pickMp4(source, false)).toContain('1920p');
    expect(pickMp4(source, true)).toContain('1280p');
    const landscape = { ...source, mp4: [rendition(1920, 1080), rendition(1280, 720), rendition(854, 480)] };
    expect(pickMp4(landscape, true)).toContain('720p');
    expect(pickMp4({ ...source, mp4: [] }, true)).toBe('');
  });

  it('RedGifs: phones and long clips use the -mobile rendition', () => {
    const info = { hd: 'hd.mp4', sd: 'sd.mp4', poster: '', duration: 10 };
    expect(pickRedgifsUrl(info, true)).toBe('sd.mp4');
    expect(pickRedgifsUrl(info, false)).toBe('hd.mp4');
    expect(pickRedgifsUrl({ ...info, duration: 60 }, false)).toBe('sd.mp4');
  });
});

describe('RedGifs API through GM_xmlhttpRequest (outside Reddit CSP)', () => {
  afterEach(() => {
    delete (globalThis as any).GM_xmlhttpRequest;
  });

  it('gets a token, retries with a new one on 401 WrongSender, and reads urls', async () => {
    const seen: string[] = [];
    let gifCalls = 0;
    (globalThis as any).sessionStorage = { getItem: () => null, setItem: () => {} };
    (globalThis as any).GM_xmlhttpRequest = (d: any) => {
      seen.push(`${d.url} ${d.headers?.Authorization || ''}`);
      queueMicrotask(() => {
        if (d.url.endsWith('/auth/temporary')) d.onload({ status: 200, response: { token: `tok${seen.length}` } });
        else if (++gifCalls === 1) d.onload({ status: 401, response: { error: { code: 'WrongSender' } } });
        else
          d.onload({
            status: 200,
            response: {
              gif: { urls: { hd: 'H.mp4', sd: 'S.mp4', poster: 'P.jpg' }, hasAudio: true, width: 720, height: 1280 },
            },
          });
      });
    };
    const info = await getRedgifs('retrytest');
    expect(info).toEqual({ hd: 'H.mp4', sd: 'S.mp4', poster: 'P.jpg', duration: 0 });
    expect(seen.filter((s) => s.includes('/auth/temporary')).length).toBe(2);
    expect(seen.every((s) => !s.includes('/gifs/') || s.includes('Bearer tok'))).toBe(true);
    delete (globalThis as any).sessionStorage;
  });
});

describe('captions', () => {
  it('stays off when disabled while the captions request is pending', async () => {
    const { installDom, uninstallDom } = await import('./setup-dom');
    const { Player } = await import('../../src/media/player');
    installDom();
    const originalFetch = globalThis.fetch;
    let resolveFetch!: (response: Response) => void;
    globalThis.fetch = (() =>
      new Promise<Response>((resolve) => {
        resolveFetch = resolve;
      })) as unknown as typeof fetch;
    try {
      const player = new Player();
      (player as any).captionsUrl = 'https://v.redd.it/captions.vtt';
      player.toggleCaptions();
      player.toggleCaptions();
      resolveFetch(new Response('WEBVTT\n', { status: 200 }));
      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(player.video.querySelector('track')).toBeNull();
      player.dispose();
    } finally {
      globalThis.fetch = originalFetch;
      uninstallDom();
    }
  });
});

describe('captions beside the track hls.js adds', () => {
  it('attaches its own, removes only its own, and reports a refused file', async () => {
    const { installDom, uninstallDom } = await import('./setup-dom');
    const { Player } = await import('../../src/media/player');
    installDom();
    const originalFetch = globalThis.fetch;
    let status = 200;
    globalThis.fetch = (async () => new Response('WEBVTT\n', { status })) as unknown as typeof fetch;
    try {
      const player = new Player();
      const events: string[] = [];
      player.on((event) => events.push(event));
      player.video.appendChild(document.createElement('track'));
      (player as any).captionsUrl = 'https://v.redd.it/captions.vtt';
      player.toggleCaptions();
      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(player.video.querySelectorAll('track').length).toBe(2);
      player.toggleCaptions();
      expect(player.video.querySelectorAll('track').length).toBe(1);
      status = 403;
      (player as any).captionsRequest = null;
      player.toggleCaptions();
      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(events).toContain('no-captions');
      player.dispose();
    } finally {
      globalThis.fetch = originalFetch;
      uninstallDom();
    }
  });
});

describe('captions in the HLS stream', () => {
  it('switches them in hls.js instead of adding a second track', async () => {
    const { installDom, uninstallDom } = await import('./setup-dom');
    const { Player } = await import('../../src/media/player');
    installDom();
    try {
      const player = new Player();
      const hls = { subtitleDisplay: false, subtitleTrack: -1, destroy() {} };
      Object.assign(player as any, { hls, hlsSubtitles: true, captionsUrl: 'https://v.redd.it/captions.vtt' });
      player.toggleCaptions();
      expect(hls).toMatchObject({ subtitleDisplay: true, subtitleTrack: 0 });
      expect(player.video.querySelector('track')).toBeNull();
      player.toggleCaptions();
      expect(hls.subtitleDisplay).toBe(false);
      player.dispose();
    } finally {
      uninstallDom();
    }
  });
});

describe('playback lifecycle', () => {
  it('ignores an autoplay rejection after playback has stopped', async () => {
    const { installDom, uninstallDom } = await import('./setup-dom');
    const { Player } = await import('../../src/media/player');
    installDom();
    try {
      const player = new Player();
      let rejectPlay!: (error: Error) => void;
      player.video.play = () =>
        new Promise<void>((_, reject) => {
          rejectPlay = reject;
        });
      const events: string[] = [];
      player.on((event) => events.push(event));
      player.play();
      player.stop();
      const error = new Error('blocked');
      error.name = 'NotAllowedError';
      rejectPlay(error);
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(events).not.toContain('autoplay-muted');
      expect(events).not.toContain('blocked');
    } finally {
      uninstallDom();
    }
  });
});

describe('RedGifs downloads', () => {
  afterEach(() => {
    delete (globalThis as any).GM_xmlhttpRequest;
  });

  it('cancels unfinished downloads for slides already swiped past', async () => {
    const aborted: string[] = [];
    (globalThis as any).GM_xmlhttpRequest = (d: any) => ({ abort: () => aborted.push(d.url) });
    const old = redgifsBlobUrl('https://media.redgifs.com/Old.mp4', 'old');
    const kept = redgifsBlobUrl('https://media.redgifs.com/Next.mp4', 'next');
    cancelRedgifsExcept(['next']);
    await expect(old).rejects.toThrow('aborted');
    expect(aborted).toEqual(['https://media.redgifs.com/Old.mp4']);
    clearRedgifsCache();
    await expect(kept).rejects.toThrow('aborted');
  });
});

describe('RedGifs preload', () => {
  afterEach(() => {
    delete (globalThis as any).GM_xmlhttpRequest;
  });

  it('fetches the next file only after the one on screen has arrived', async () => {
    const { installDom, uninstallDom } = await import('./setup-dom');
    const { Player } = await import('../../src/media/player');
    installDom();
    const media: string[] = [];
    let finishCurrent!: () => void;
    (globalThis as any).GM_xmlhttpRequest = (d: any) => {
      const id = d.url.match(/(onscreen|upnext)/)?.[1];
      if (d.responseType === 'blob') {
        media.push(id!);
        const done = () => d.onload({ status: 200, response: new Blob(['v'], { type: 'video/mp4' }) });
        if (id === 'onscreen') finishCurrent = done;
      } else {
        queueMicrotask(() => {
          if (!id) d.onload({ status: 200, response: { token: 'tok' } });
          else d.onload({ status: 200, response: { gif: { urls: { sd: `https://media.redgifs.com/${id}.mp4` } } } });
        });
      }
      return { abort() {} };
    };
    const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
    try {
      const player = new Player();
      const post = (id: string) => ({ id, kind: 'redgifs', redgifsId: id }) as any;
      void player.load(post('onscreen'));
      player.preload(post('upnext'));
      await settle();
      expect(media).toEqual(['onscreen']);
      finishCurrent();
      await settle();
      expect(media).toEqual(['onscreen', 'upnext']);
      player.dispose();
    } finally {
      uninstallDom();
    }
  });
});
