import { describe, expect, it } from 'bun:test';
import { JSDOM } from 'jsdom';
import { parseNextLink } from '../src/autopager';
import {
  DEFAULT_FILTER,
  extractCardData,
  isAdCard,
  matchesClientFilter,
  parseKvsParameters,
  parseRatingPercent,
  parseViews,
  resolveNextPageUrl,
} from '../src/parse';
import type { CardData } from '../src/types';

function domEl(html: string): HTMLElement {
  const dom = new JSDOM(`<!doctype html><html><body>${html}</body></html>`, {
    url: 'https://rule34video.com/latest-updates/',
  });
  return dom.window.document.body.firstElementChild as HTMLElement;
}

describe('parsers', () => {
  it('parses views (including spaces, comma decimals, and units) and ratings', () => {
    expect(parseViews('4.9K')).toBe(4900);
    expect(parseViews('4,9K')).toBe(4900);
    expect(parseViews('1,25M')).toBe(1250000);
    expect(parseViews('1.5M')).toBe(1500000);
    expect(parseViews('1,234')).toBe(1234);
    expect(parseViews('12 345')).toBe(12345);
    expect(parseViews('12\u00a0345')).toBe(12345);
    expect(parseViews('950 views')).toBe(950);
    expect(parseViews('0')).toBe(0);
    expect(parseViews('')).toBeNull();
    expect(parseViews('n/a')).toBeNull();
    expect(parseRatingPercent('81% (666)')).toBe(81);
    expect(parseRatingPercent('100%')).toBe(100);
    expect(parseRatingPercent('')).toBeNull();
    expect(parseRatingPercent('no votes')).toBeNull();
  });

  it('extracts card data across legacy and BEM card meta markup', () => {
    const bemCard = domEl(`
      <div class="item thumb" data-video-card-id="101">
        <a class="th" href="/video/101/bem-clip/">
          <div class="video-card-meta">
            <span class="video-card-meta__rating">92%</span>
            <span class="video-card-meta__views">12 345</span>
          </div>
        </a>
      </div>
    `);
    expect(extractCardData(bemCard)).toEqual({ id: '101', ratingPercent: 92, viewsCount: 12345 });

    const commentBeforeViewsCard = domEl(`
      <div class="item thumb">
        <a class="th" href="/videos/202/legacy-clip/">
          <div class="thumb_info">
            <span class="views video-comments-count">99</span>
            <span class="rating">84% (10)</span>
            <span class="video-views-count">4,9K</span>
          </div>
        </a>
      </div>
    `);
    expect(extractCardData(commentBeforeViewsCard)).toEqual({
      id: '202',
      ratingPercent: 84,
      viewsCount: 4900,
    });

    const attrFallbackCard = domEl(`
      <div class="item thumb" data-video-card-id="303">
        <a class="th" href="/video/303/attr-clip/">
          <div class="video-card-meta">
            <span class="video-card-meta__rating" aria-label="77% rating"></span>
            <span class="video-card-meta__views" data-views="25K"></span>
          </div>
        </a>
      </div>
    `);
    expect(extractCardData(attrFallbackCard)).toEqual({
      id: '303',
      ratingPercent: 77,
      viewsCount: 25000,
    });
  });

  it('reads the page offset but never mistakes a date filter for one', () => {
    expect(parseKvsParameters('sort_by:video_viewed;from:2')).toEqual({
      fromParam: 2,
      sortBy: 'video_viewed',
    });
    expect(parseKvsParameters('q:x;from_videos+from_albums:33')).toEqual({
      fromParam: 33,
      sortBy: null,
    });
    expect(parseKvsParameters('post_date_from:2026-01-01;sort_by:post_date')).toEqual({
      fromParam: null,
      sortBy: 'post_date',
    });
    expect(parseKvsParameters('')).toEqual({ fromParam: null, sortBy: null });
  });

  it('preserves query parameters on next page URL resolution', () => {
    const current = 'https://rule34video.com/latest-updates/?post_date_from=2026-01-01';
    expect(resolveNextPageUrl(current, '/latest-updates/2/')).toBe(
      'https://rule34video.com/latest-updates/2/?post_date_from=2026-01-01',
    );
  });

  it('parses next link from DOM or data-parameters with various from prefixes and preserves sort_by', () => {
    const el1 = {
      querySelector: () => ({
        getAttribute: (attr: string) =>
          attr === 'data-parameters'
            ? 'q:overwatch;sort_by:;from_videos+from_albums:33'
            : '#search',
      }),
    } as unknown as Element;
    expect(parseNextLink(el1, 'https://rule34video.com/search/overwatch/')).toEqual({
      url: 'https://rule34video.com/search/overwatch/?from_videos=33',
      fromParam: 33,
      sortBy: null,
    });

    const elSort = {
      querySelector: () => ({
        getAttribute: (attr: string) =>
          attr === 'data-parameters'
            ? 'q:overwatch;sort_by:post_date;from_videos+from_albums:2'
            : '#search',
      }),
    } as unknown as Element;
    expect(parseNextLink(elSort, 'https://rule34video.com/search/overwatch/')).toEqual({
      url: 'https://rule34video.com/search/overwatch/?sort_by=post_date&from_videos=2',
      fromParam: 2,
      sortBy: 'post_date',
    });

    const elTag = {
      querySelector: () => ({
        getAttribute: (attr: string) =>
          attr === 'data-parameters' ? 'sort_by:video_viewed;from:2' : '#videos',
      }),
    } as unknown as Element;
    expect(parseNextLink(elTag, 'https://rule34video.com/tags/overwatch/')).toEqual({
      url: 'https://rule34video.com/tags/overwatch/2/?sort_by=video_viewed',
      fromParam: 2,
      sortBy: 'video_viewed',
    });

    const el2 = {
      querySelector: () => ({
        getAttribute: (attr: string) => (attr === 'href' ? '/latest-updates/33/' : null),
      }),
    } as unknown as Element;
    expect(parseNextLink(el2, 'https://rule34video.com/latest-updates/32/')).toEqual({
      url: 'https://rule34video.com/latest-updates/33/',
      fromParam: null,
      sortBy: null,
    });

    const elPager = domEl(
      '<nav class="fs-ui fs-pager"><a href="/most-popular/2/?post_date_from=3" rel="next">Next ›</a></nav>',
    );
    expect(
      parseNextLink(elPager, 'https://rule34video.com/most-popular/?post_date_from=3'),
    ).toEqual({
      url: 'https://rule34video.com/most-popular/2/?post_date_from=3',
      fromParam: null,
      sortBy: null,
    });

    const elLastPage = domEl(`
      <div>
        <div class="fs-ui fs-pager"><span class="is-off" aria-disabled="true">Next ›</span></div>
        <div class="pagination">
          <div class="item active"><a href="#videos" data-parameters="sort_by:post_date;from:02">02</a></div>
          <div class="item jump_to"><input type="number"><a href="#videos" data-parameters="sort_by:post_date;from:3">OK</a></div>
        </div>
      </div>
    `);
    expect(parseNextLink(elLastPage, 'https://rule34video.com/models/jackerman/2/')).toEqual({
      url: null,
      fromParam: null,
      sortBy: null,
    });
  });
});

describe('matchesClientFilter', () => {
  const card: CardData = { id: '1', ratingPercent: 95, viewsCount: 5000 };

  it('applies the rating and views minimums', () => {
    expect(matchesClientFilter(card, DEFAULT_FILTER)).toBe(true);
    expect(matchesClientFilter(card, { ...DEFAULT_FILTER, minRating: 98 })).toBe(false);
    expect(matchesClientFilter(card, { ...DEFAULT_FILTER, minViews: 10000 })).toBe(false);
    expect(matchesClientFilter(card, { ...DEFAULT_FILTER, minViews: 5000 })).toBe(true);
    expect(matchesClientFilter(card, { minViews: 1000, minRating: 90, hideWatched: false })).toBe(
      true,
    );
  });

  it('never hides a card whose rating or views could not be read', () => {
    const unreadable: CardData = { id: '2', ratingPercent: null, viewsCount: null };
    expect(
      matchesClientFilter(unreadable, { minRating: 90, minViews: 50000, hideWatched: false }),
    ).toBe(true);
  });
});

describe('isAdCard', () => {
  interface MockElOptions {
    classes?: string[];
    closestSpots?: boolean;
    iframe?: boolean;
    headerText?: string;
    href?: string;
    dataset?: Record<string, string>;
  }

  function makeMockCard(opts: MockElOptions): HTMLElement {
    return {
      classList: {
        contains: (c: string) => opts.classes?.includes(c) ?? false,
      },
      closest: (sel: string) =>
        sel === '.spots' && opts.closestSpots ? ({} as HTMLElement) : null,
      querySelector: (sel: string) => {
        if (sel === 'iframe') return opts.iframe ? ({} as HTMLIFrameElement) : null;
        if (sel === 'header')
          return opts.headerText !== undefined
            ? ({ textContent: opts.headerText } as HTMLElement)
            : null;
        if (sel.startsWith('a')) {
          return opts.href !== undefined
            ? ({
                getAttribute: (attr: string) => (attr === 'href' ? opts.href : null),
              } as unknown as HTMLAnchorElement)
            : null;
        }
        return null;
      },
      dataset: opts.dataset ?? {},
    } as unknown as HTMLElement;
  }

  it('detects sponsored/ad cards', () => {
    expect(isAdCard(makeMockCard({ classes: ['spot-thumb'] }))).toBe(true);
    expect(isAdCard(makeMockCard({ closestSpots: true }))).toBe(true);
    expect(isAdCard(makeMockCard({ headerText: 'AD' }))).toBe(true);
    expect(isAdCard(makeMockCard({ headerText: 'SPONSOR' }))).toBe(true);
    expect(isAdCard(makeMockCard({ iframe: true }))).toBe(true);
    expect(isAdCard(makeMockCard({ href: 'https://engine.sadbaguette.com/click' }))).toBe(true);
    expect(isAdCard(makeMockCard({ href: '/v1/d.php?z=123' }))).toBe(true);
    expect(isAdCard(makeMockCard({ href: 'https://s.ku34bh9la09.com/traffic' }))).toBe(true);
    expect(isAdCard(makeMockCard({ href: 'https://external-adnetwork.com/click' }))).toBe(true);
    expect(
      isAdCard(
        domEl(
          '<div class="item thumb video_6"><template data-r34c="ads"><header>AD</header><a class="th" href="https://s.ku34bh9la09.com/v1/d.php"></a></template></div>',
        ),
      ),
    ).toBe(true);
  });

  it('never falsely flags legitimate non-video, mirror-host, or album cards as ads', () => {
    expect(isAdCard(makeMockCard({ href: '/album/123/my-album/' }))).toBe(false);
    expect(isAdCard(makeMockCard({ href: 'https://rule34video.com/album/123/my-album/' }))).toBe(
      false,
    );
    expect(isAdCard(makeMockCard({ href: '/playlist/456/best-clips/' }))).toBe(false);
    expect(
      isAdCard(makeMockCard({ dataset: { videoCardId: '123' }, href: '/video/123/clip/' })),
    ).toBe(false);
    expect(isAdCard(makeMockCard({ href: '/video/123/clip/' }))).toBe(false);
    expect(isAdCard(makeMockCard({ href: 'https://rule34video.com/video/123/clip/' }))).toBe(false);
    expect(isAdCard(makeMockCard({ href: 'https://rule35video.com/video/123/clip/' }))).toBe(false);
  });
});
