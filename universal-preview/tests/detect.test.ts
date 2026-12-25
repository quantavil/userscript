import { beforeEach, describe, expect, it } from 'bun:test';
import { JSDOM } from 'jsdom';
import {
  extractPreviewFromCard,
  extractVideoUrlFromValue,
  findGridCards,
  findPreviewWrap,
  sampleCardDataKeys,
} from '../src/detect';
import { findSiteRule, SITE_RULES } from '../src/rules';

function setDom(html: string): Document {
  const dom = new JSDOM(html, { url: 'https://example.com/' });
  globalThis.window = dom.window as unknown as Window & typeof globalThis;
  globalThis.document = dom.window.document;
  globalThis.HTMLElement = dom.window.HTMLElement;
  globalThis.HTMLVideoElement = dom.window.HTMLVideoElement;
  globalThis.HTMLImageElement = dom.window.HTMLImageElement;
  return dom.window.document;
}

describe('extractVideoUrlFromValue', () => {
  it('accepts direct video formats with query params and relative paths', () => {
    expect(extractVideoUrlFromValue('https://cdn.site.com/clip.mp4?t=1')).not.toBeNull();
    expect(extractVideoUrlFromValue('/previews/123.webm')).not.toBeNull();
    expect(extractVideoUrlFromValue('https://cdn.site.com/a.m4v#t=2')).not.toBeNull();
  });

  it('rejects images, manifests, and unsafe schemes', () => {
    for (const raw of [
      'https://cdn.site.com/thumb.jpg',
      'https://cdn.site.com/sprite.webp',
      'https://cdn.site.com/master.m3u8',
      'javascript:alert(1)',
      'data:video/mp4;base64,AAAA',
    ]) {
      expect(extractVideoUrlFromValue(raw)).toBeNull();
    }
  });
});

describe('extractPreviewFromCard', () => {
  beforeEach(() => {
    setDom('<!doctype html><html><body></body></html>');
  });

  it('extracts data-preview mp4 URL and locates thumbnail wrapper generically', () => {
    const doc = setDom(`
      <div class="item_cont" data-preview="https://cdn.site.com/v/123.mp4">
        <a class="item_img" href="/watch/123"><img src="thumb.jpg"></a>
      </div>
    `);
    const card = doc.querySelector<HTMLElement>('.item_cont')!;
    expect(extractPreviewFromCard(card, 'https://example.com/')).toEqual({
      kind: 'url',
      url: 'https://cdn.site.com/v/123.mp4',
    });
    expect(findPreviewWrap(card).className).toBe('item_img');
  });

  it('extracts data-previewvideo and skips sprite images', () => {
    const doc = setDom(`
      <div class="thumb-list__item">
        <a class="video-thumb__image-container" data-sprite="https://cdn.site.com/s.jpg" data-previewvideo="https://cdn.site.com/p.mp4">
          <img src="poster.jpg">
        </a>
      </div>
    `);
    const card = doc.querySelector<HTMLElement>('.thumb-list__item')!;
    expect(extractPreviewFromCard(card, 'https://example.com/')).toEqual({
      kind: 'url',
      url: 'https://cdn.site.com/p.mp4',
    });
  });

  it('extracts data-mediabook when it is webm/mp4 and ignores jpg sprite', () => {
    const doc = setDom(`
      <li class="card">
        <div class="phimage" data-mediabook="https://cdn.site.com/m.webm">
          <img src="p.jpg">
        </div>
      </li>
      <li class="card">
        <div class="phimage" data-mediabook="https://cdn.site.com/sprite.jpg">
          <img src="p2.jpg">
        </div>
      </li>
    `);
    const cards = doc.querySelectorAll<HTMLElement>('.card');
    expect(extractPreviewFromCard(cards[0], 'https://example.com/')).toEqual({
      kind: 'url',
      url: 'https://cdn.site.com/m.webm',
    });
    expect(extractPreviewFromCard(cards[1], 'https://example.com/')).toBeNull();
  });

  it('supports non-data preview attributes, inline handlers, and extensionless CDN hints', () => {
    const doc = setDom(`
      <div class="card" mediabook="https://cdn.site.com/stream/preview?id=9">
        <a href="https://example.com/watch/9"><img src="t.jpg"></a>
      </div>
      <div class="card2" onmouseover="playPreview('https://cdn.site.com/hover.mp4,https://cdn.site.com/other.mp4')">
        <a href="/watch/10"><img src="t2.jpg"></a>
      </div>
      <div class="card3" data-preview="https://example.com/watch/11">
        <a href="https://example.com/watch/11"><img src="t3.jpg"></a>
      </div>
    `);
    expect(
      extractPreviewFromCard(doc.querySelector<HTMLElement>('.card')!, 'https://example.com/'),
    ).toEqual({
      kind: 'url',
      url: 'https://cdn.site.com/stream/preview?id=9',
    });
    expect(
      extractPreviewFromCard(doc.querySelector<HTMLElement>('.card2')!, 'https://example.com/'),
    ).toEqual({
      kind: 'url',
      url: 'https://cdn.site.com/hover.mp4',
    });
    expect(
      extractPreviewFromCard(doc.querySelector<HTMLElement>('.card3')!, 'https://example.com/'),
    ).toBeNull();
  });

  it('does not treat bare tokens in hinted attributes as clip URLs', () => {
    const doc = setDom(`
      <div class="card" data-hover-class="video-hover" data-video-id="video123">
        <a href="/v/1"><img src="t.jpg"></a>
      </div>
    `);
    const card = doc.querySelector<HTMLElement>('.card')!;
    expect(extractPreviewFromCard(card, 'https://example.com/')).toBeNull();
  });

  it('ignores lazy img data-src thumbnails, skips main player controls, and hydrates lazy videos', () => {
    const doc = setDom(`
      <div class="card">
        <img data-src="https://site.com/lazy.jpg" src="placeholder.png">
        <video controls src="https://site.com/main.mp4"></video>
        <video muted><source data-src="https://site.com/clip.mp4"></video>
      </div>
    `);
    const card = doc.querySelector<HTMLElement>('.card')!;
    const res = extractPreviewFromCard(card, 'https://site.com/');
    expect(res?.kind).toBe('existing');
    if (res?.kind === 'existing') {
      expect(res.video.controls).toBe(false);
      expect(res.lazyUrl).toBe('https://site.com/clip.mp4');
    }
  });

  it('extracts JSON-escaped (\\/ and \\u002F) video URLs cleanly across delimiters', () => {
    const doc = setDom(`
      <div class="card" data-config='{"poster":"https:\\/\\/cdn.site.com\\/t.jpg","preview":"https:\\u002F\\u002Fcdn.site.com\\u002Fp_360p.mp4?k=1","full":"https:\\/\\/cdn.site.com\\/full_1080p.mp4"}'>
        <a href="/v/1"><img src="t.jpg"></a>
      </div>
    `);
    const card = doc.querySelector<HTMLElement>('.card')!;
    expect(
      extractVideoUrlFromValue('["https:\\/\\/a.com\\/1.webm","https:\\/\\/a.com\\/2.mp4"]'),
    ).toBe('https://a.com/1.webm');
    expect(extractPreviewFromCard(card, 'https://example.com/', null, true)).toEqual({
      kind: 'url',
      url: 'https://cdn.site.com/p_360p.mp4?k=1',
    });
  });

  it('picks unloaded thumbnail over loaded small avatar and never wraps inside <picture>', () => {
    const doc = setDom(`
      <div class="card">
        <a class="card-link" href="/v/1">
          <div class="thumb-box"><picture><img class="poster" src="poster.jpg"></picture></div>
          <h3>Video Title</h3>
          <div class="author"><img width="32" height="32" src="av.jpg"></div>
        </a>
      </div>
    `);
    const card = doc.querySelector<HTMLElement>('.card')!;
    const av = doc.querySelector<HTMLElement>('img[width="32"]')!;
    av.getBoundingClientRect = () =>
      ({ width: 32, height: 32, top: 0, left: 0, right: 32, bottom: 32 }) as DOMRect;
    expect(findPreviewWrap(card).className).toBe('thumb-box');
  });
});

describe('findGridCards', () => {
  it('detects repeating sibling grids (>= 2), masonry columns, and ignores hero singletons', () => {
    const doc = setDom(`
      <header>
        <div class="hero"><video src="https://site.com/hero.mp4"></video></div>
      </header>
      <main>
        <div class="masonry">
          <div class="col1">
            <article class="card" data-clip="/v/1.mp4"><a href="/1"><img src="1.jpg"></a></article>
          </div>
          <div class="col2">
            <article class="card" data-clip="/v/2.mp4"><a href="/2"><img src="2.jpg"></a></article>
            <article class="card" data-clip="/v/3.mp4"><a href="/3"><img src="3.jpg"></a></article>
          </div>
        </div>
      </main>
    `);
    const result = findGridCards(doc.body, 'https://site.com/');
    expect(result.mode).toBe('static');
    expect(result.cards).toHaveLength(3);
    expect(result.cards.every((c) => c.tagName === 'ARTICLE')).toBe(true);
    expect(sampleCardDataKeys(result.cards)).toEqual(['data-clip']);
  });

  it('detects small 2-card search grids', () => {
    const doc = setDom(`
      <main>
        <div class="results">
          <div class="item" data-preview="/a.mp4"><a href="/a"><img src="a.jpg"></a></div>
          <div class="item" data-preview="/b.mp4"><a href="/b"><img src="b.jpg"></a></div>
        </div>
      </main>
    `);
    const result = findGridCards(doc.body, 'https://site.com/');
    expect(result.cards).toHaveLength(2);
    expect(result.mode).toBe('static');
  });

  it('falls back to structural detection for hover-injected grids without static URLs', () => {
    const doc = setDom(`
      <main>
        <ul class="grid">
          <li class="video-card"><a href="/v/1"><img src="1.jpg"></a></li>
          <li class="video-card"><a href="/v/2"><img src="2.jpg"></a></li>
          <li class="video-card"><a href="/v/3"><img src="3.jpg"></a></li>
        </ul>
      </main>
    `);
    const result = findGridCards(doc.body, 'https://site.com/');
    expect(result.mode).toBe('structural');
    expect(result.cards).toHaveLength(3);
    expect(result.cards.every((c) => c.classList.contains('video-card'))).toBe(true);
  });

  it('keeps cards whose thumbnail sits in an in-card <header> and whose alt names a channel', () => {
    const doc = setDom(`
      <header><a href="/"><img src="brand.jpg"></a></header>
      <main>
        <article class="card"><header><a href="/1"><img src="1.jpg" alt="Channel tour"></a></header></article>
        <article class="card"><header><a href="/2"><img src="silicon.jpg"></a></header></article>
        <article class="card"><header><a href="/3"><img src="3.jpg" class="lazyload"></a></header></article>
      </main>
    `);
    const result = findGridCards(doc.body, 'https://site.com/');
    expect(result.cards).toHaveLength(3);
  });

  it('can union structural cards with static hits for hover sites', () => {
    const doc = setDom(`
      <main><ul>
        <li class="v"><a href="/1"><img src="1.jpg"><video src="/c.mp4"></video></a></li>
        <li class="v"><a href="/2"><img src="2.jpg"><video src="/c.mp4"></video></a></li>
        <li class="v"><a href="/3"><img src="3.jpg"></a></li>
      </ul></main>
    `);
    expect(findGridCards(doc.body, 'https://site.com/').cards).toHaveLength(2);
    expect(findGridCards(doc.body, 'https://site.com/', null, true).cards).toHaveLength(3);
  });

  it('keeps SITE_RULES empty by default while supporting explicit override rules if passed', () => {
    expect(SITE_RULES).toEqual([]);
    expect(findSiteRule('tube.example')).toBeNull();
    expect(findSiteRule('video-grid.example')).toBeNull();

    const doc = setDom(`
      <div class="custom-card" data-custom="/clip.mp4">
        <div class="custom-wrap"><img src="thumb.jpg"></div>
      </div>
    `);
    const rule = {
      id: 'test-rule',
      hostPattern: /example\.com/,
      cardSelector: '.custom-card',
      wrapSelector: '.custom-wrap',
      previewAttrs: ['data-custom'],
    };
    const result = findGridCards(doc.body, 'https://example.com/', rule);
    expect(result.mode).toBe('rule');
    expect(result.cards).toHaveLength(1);
    expect(findPreviewWrap(result.cards[0], rule).className).toBe('custom-wrap');
    expect(extractPreviewFromCard(result.cards[0], 'https://example.com/', rule)).toEqual({
      kind: 'url',
      url: 'https://example.com/clip.mp4',
    });
  });
});
