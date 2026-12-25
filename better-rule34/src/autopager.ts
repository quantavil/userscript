import { cleanAds } from './adcleaner';
import { h } from './dom';
import { cardIdOf, isAdCard, parseKvsParameters, resolveNextPageUrl } from './parse';
import { appendPageToPath, isPaginationKey, pageNumberFromPath, stripPageSegment } from './routes';

const FETCH_TIMEOUT_MS = 20_000;
/** Start loading the next page this many pixels before the end of the list. */
const LOAD_AHEAD_PX = 1200;

interface AutoPagerOptions {
  onNewCards: (elements: HTMLElement[]) => void;
}

/** True on catalog listing pages; false on watch/login/static/index pages. */
export function isListingPage(urlStr: string = window.location.href): boolean {
  try {
    const { pathname } = new URL(urlStr);
    if (/^\/video(\/|$)|^\/videos\/\d+(?:\/|$)/.test(pathname)) return false;
    if (/^\/albums?(\/|$)/.test(pathname)) return false;
    if (/^\/(tags|categories|models|channels|playlists|search)\/?$/.test(pathname)) return false;
    return !/^\/(login|signup|invite|premium|static|info|feedback|members|my|upload|support)(\/|$)/.test(
      pathname,
    );
  } catch {
    return true;
  }
}

const NON_VIDEO_CONTAINER_EXCLUSION =
  ':not([id^="list_categories_"]):not([id^="list_playlists_"]):not([id^="list_models_"]):not([id^="list_tags_"]):not([id^="list_albums_"])';

export function findVideosContainer(root: Document | Element = document): HTMLElement | null {
  return (
    root.querySelector<HTMLElement>(
      `[id*="list_videos"][id$="_items"].thumbs${NON_VIDEO_CONTAINER_EXCLUSION}`,
    ) ||
    root.querySelector<HTMLElement>(`.content_general .thumbs${NON_VIDEO_CONTAINER_EXCLUSION}`) ||
    root.querySelector<HTMLElement>(`.twocolumns .thumbs${NON_VIDEO_CONTAINER_EXCLUSION}`) ||
    root.querySelector<HTMLElement>(`.thumbs${NON_VIDEO_CONTAINER_EXCLUSION}`) ||
    root.querySelector<HTMLElement>('[id*="list_videos"][id$="_items"]')
  );
}

/**
 * Rule34Video runs $('body').wrapInner('<div style="position:relative;overflow:hidden">'),
 * which clips viewport scrolling and breaks IntersectionObserver.
 */
export function unclipBodyOverflow(): void {
  for (const w of document.querySelectorAll<HTMLElement>('body > div')) {
    if (w.style.overflow === 'hidden') w.style.overflow = 'visible';
  }
}

/** The active sort value from the site's filter chips or sort bar, or null for the site default. */
export function readActiveSort(root: Document | Element = document): string | null {
  const activeBtn = root.querySelector<HTMLElement>(
    '.filters-panel__section--sort .btn.active, .filters-panel .btn.active[data-parameters*="sort_by"]',
  );
  const match = /(?:^|;)sort_by:([^;]*)(?:;|$)/.exec(
    activeBtn?.getAttribute('data-parameters') || '',
  );
  if (match?.[1]) return match[1];
  const fsActive = root.querySelector<HTMLElement>('.fs-sortlinks .is-on[data-sort]');
  return fsActive?.getAttribute('data-sort') || null;
}

/** Builds the URL of page `nextPageNum`, keeping the listing base, query filters, and sort. */
export function computeNextPageUrl(
  currentUrlStr: string,
  nextPageNum: number,
  sortBy?: string | null,
): string | null {
  try {
    const url = new URL(currentUrlStr);

    if (sortBy !== undefined) {
      if (sortBy) url.searchParams.set('sort_by', sortBy);
      else url.searchParams.delete('sort_by');
    }

    // Search routes page with ?from_videos=N.
    if (url.pathname.includes('/search/')) {
      url.pathname = stripPageSegment(url.pathname);
      for (const k of Array.from(url.searchParams.keys())) {
        if (isPaginationKey(k) && k !== 'from_videos') url.searchParams.delete(k);
      }
      url.searchParams.set('from_videos', String(nextPageNum));
      return url.toString();
    }

    // Root, entity, and catalog routes page with a path segment.
    url.pathname = appendPageToPath(url.pathname, nextPageNum);
    for (const k of Array.from(url.searchParams.keys())) {
      if (isPaginationKey(k)) url.searchParams.delete(k);
    }
    return url.toString();
  } catch {
    return null;
  }
}

interface ParsedNextLinkResult {
  url: string | null;
  fromParam: number | null;
  sortBy: string | null;
}

/**
 * "Next page" from a native or fetched document. A real href wins; otherwise the KVS
 * `data-parameters` (async paging) supply the offset and sort. Returns nulls on the last page.
 */
export function parseNextLink(
  root: Document | Element,
  baseUrl: string,
  fallbackSortBy?: string | null,
): ParsedNextLinkResult {
  const none: ParsedNextLinkResult = { url: null, fromParam: null, sortBy: null };
  const nextLink = root.querySelector<HTMLAnchorElement>(
    '.fs-pager a[rel="next"]:not([aria-disabled="true"]), .pagination .item.pager.next a, .pagination .item.active + .item:not(.jump_to):not(.pager) a, .pagination a.next',
  );
  if (!nextLink) return none;

  const raw = nextLink.getAttribute('href') || '';
  if (raw && !raw.startsWith('#') && !raw.startsWith('javascript:')) {
    return { url: resolveNextPageUrl(baseUrl, raw) || null, fromParam: null, sortBy: null };
  }
  const parsed = parseKvsParameters(nextLink.getAttribute('data-parameters') || '');
  if (parsed.fromParam === null) return none;
  const sortBy = parsed.sortBy !== null ? parsed.sortBy : (fallbackSortBy ?? null);
  return {
    url: computeNextPageUrl(baseUrl, parsed.fromParam, sortBy),
    fromParam: parsed.fromParam,
    sortBy,
  };
}

/** Next page URL for `root`, or null when the listing has ended. */
function resolveNextUrl(root: Document | Element, baseUrl: string): string | null {
  const activeSort = readActiveSort(document);
  return parseNextLink(root, baseUrl, activeSort).url;
}

/** The page number a listing URL asks for, or null when it names none. */
function pageOf(urlStr: string): number | null {
  try {
    const url = new URL(urlStr, window.location.href);
    const query = url.searchParams.get('from_videos') ?? url.searchParams.get('from');
    const n = Number.parseInt(query ?? '', 10);
    return n > 0 ? n : pageNumberFromPath(url.pathname);
  } catch {
    return null;
  }
}

/** Page 2, 3, ... of a listing, appended below the first as you scroll. */
export class AutoPager {
  private container: HTMLElement | null = null;
  private statusContainer: HTMLElement | null = null;
  private sentinel: HTMLElement | null = null;
  private observer: IntersectionObserver | null = null;
  private nextUrl: string | null = null;
  /** Last page shown. Only used when the next URL names no page. */
  private lastPage = 1;
  private generation = 0;
  private activeFetch: AbortController | null = null;
  private isLoading = false;
  /** The last fetch failed. Nothing loads again until the retry button is pressed. */
  private failed = false;
  private scrollBound = false;
  private readonly seenCardIds = new Set<string>();
  private readonly onNewCards: (elements: HTMLElement[]) => void;

  private readonly maybeLoad = (): void => {
    if (this.isLoading || this.failed || !this.nextUrl || !this.sentinel) return;
    if (this.sentinel.getBoundingClientRect().top <= window.innerHeight + LOAD_AHEAD_PX)
      void this.loadNextPage();
  };

  constructor(options: AutoPagerOptions) {
    this.onNewCards = options.onNewCards;
  }

  init(): void {
    this.start();
    if (this.scrollBound || !this.container) return;
    this.scrollBound = true;
    let ticking = false;
    const onScroll = (): void => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        ticking = false;
        this.maybeLoad();
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
  }

  /** Loads the next page if the end of the list is near. Call after the list shrinks (filters). */
  nudge(): void {
    this.maybeLoad();
  }

  /** Starts over after the site swaps the list through AJAX (sort or native filter change). */
  reset(): void {
    this.generation++;
    this.activeFetch?.abort();
    this.activeFetch = null;
    for (const sep of document.querySelectorAll('.br34-page-sep')) sep.remove();
    this.start();
  }

  /** Reads the list on screen and gets ready to load the page after it. */
  private start(): void {
    unclipBodyOverflow();
    this.container = findVideosContainer();
    if (!this.container) return;
    this.indexExistingCards();
    this.lastPage = pageOf(window.location.href) ?? 1;
    this.isLoading = false;
    this.failed = false;
    this.nextUrl = resolveNextUrl(document, window.location.href);
    this.mountStatusElements();
    this.setupObserver();
  }

  private nextPageNumber(): number {
    return (this.nextUrl && pageOf(this.nextUrl)) || this.lastPage + 1;
  }

  private indexExistingCards(): void {
    this.seenCardIds.clear();
    for (const card of this.container?.querySelectorAll<HTMLElement>('.item.thumb') ?? []) {
      const id = cardIdOf(card);
      if (id) this.seenCardIds.add(id);
    }
  }

  private mountStatusElements(): void {
    if (!this.container) return;
    this.statusContainer ??= Object.assign(document.createElement('div'), {
      className: 'br34-autopager-container',
    });
    this.sentinel ??= Object.assign(document.createElement('div'), { className: 'br34-sentinel' });
    // Moving is a no-op when already in place, and re-attaches them if the site swapped the list.
    this.container.after(this.statusContainer);
    this.statusContainer.before(this.sentinel);
    this.updateStatusDisplay();
  }

  private setupObserver(): void {
    this.observer?.disconnect();
    if (typeof IntersectionObserver === 'undefined' || !this.sentinel) return;
    this.observer = new IntersectionObserver(this.maybeLoad, {
      rootMargin: `${LOAD_AHEAD_PX}px 0px`,
    });
    this.observer.observe(this.sentinel);
  }

  private updateStatusDisplay(): void {
    if (!this.statusContainer) return;
    this.statusContainer.replaceChildren(this.statusNode());
  }

  private statusNode(): HTMLElement {
    if (this.isLoading) {
      return h(
        'div',
        { class: 'br34-autopager-loading', role: 'status' },
        h('div', { class: 'br34-spinner' }),
        h('span', {}, `LOADING PAGE ${this.nextPageNumber()}…`),
      );
    }
    if (this.failed) {
      return h(
        'div',
        { class: 'br34-autopager-end br34-autopager-error', role: 'alert' },
        `COULD NOT LOAD PAGE ${this.nextPageNumber()} · `,
        this.loadButton('br34-retry', 'RETRY'),
      );
    }
    if (!this.nextUrl) {
      return h(
        'div',
        { class: 'br34-autopager-end' },
        `END OF LIST · ${this.seenCardIds.size} VIDEOS`,
      );
    }
    // Scrolling loads the next page on its own. The button covers a list too short to
    // scroll, which happens when the filters hide most of it.
    return this.loadButton('br34-more', `LOAD PAGE ${this.nextPageNumber()}`);
  }

  private loadButton(className: string, label: string): HTMLButtonElement {
    const button = h('button', { type: 'button', class: className }, label);
    button.addEventListener('click', () => void this.loadNextPage());
    return button;
  }

  /** Fetches a page and returns its not-yet-seen cards, prepared for display. */
  private async fetchCards(
    url: string,
    gen: number,
  ): Promise<{ doc: Document; cards: HTMLElement[]; finalUrl: string }> {
    const controller = new AbortController();
    this.activeFetch = controller;
    const timer = window.setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const response = await fetch(url, {
        credentials: 'include',
        signal: controller.signal,
        headers: { Accept: 'text/html,application/xhtml+xml' },
      });
      if (!response.ok) throw new Error(`HTTP ${response.status} fetching ${url}`);
      const doc = new DOMParser().parseFromString(await response.text(), 'text/html');
      const finalUrl = response.url || url;
      if (gen !== this.generation) return { doc, cards: [], finalUrl };
      cleanAds(doc);
      const scope = findVideosContainer(doc) ?? doc;
      const cards: HTMLElement[] = [];
      for (const card of scope.querySelectorAll<HTMLElement>('.item.thumb')) {
        if (isAdCard(card)) continue;
        const id = cardIdOf(card);
        if (!id || this.seenCardIds.has(id)) continue;
        this.seenCardIds.add(id);
        prepareCard(card);
        cards.push(card);
      }
      return { doc, cards, finalUrl };
    } finally {
      window.clearTimeout(timer);
      if (this.activeFetch === controller) this.activeFetch = null;
    }
  }

  async loadNextPage(): Promise<void> {
    if (this.isLoading || !this.nextUrl) return;
    this.container = findVideosContainer();
    if (!this.container) return;

    const gen = this.generation;
    const fetchUrl = this.nextUrl;
    const page = this.nextPageNumber();
    this.isLoading = true;
    this.failed = false;
    this.updateStatusDisplay();
    let added: HTMLElement[] = [];

    try {
      const { doc, cards, finalUrl } = await this.fetchCards(fetchUrl, gen);
      if (gen !== this.generation) return;
      this.lastPage = page;

      if (cards.length === 0) {
        // An empty or repeated page means the list is over. Without this, path paging
        // would keep counting past the last page forever.
        this.nextUrl = null;
      } else {
        const sep = h('div', { class: 'br34-page-sep' }, `[ PAGE ${page} ]`);
        this.container.append(sep, ...cards);
        this.nextUrl = resolveNextUrl(doc, finalUrl);
        added = cards;
      }
    } catch (err) {
      if (gen !== this.generation) return;
      this.failed = true;
      console.error('[Better Rule34] AutoPager error:', err);
    } finally {
      if (gen === this.generation) {
        this.isLoading = false;
        this.updateStatusDisplay();
        unclipBodyOverflow();
      }
    }
    // Last, once loading state and the next URL are settled: the callback may ask for more.
    if (added.length > 0) this.onNewCards(added);
  }
}

/** Ensures a fetched card's lazy thumbnail is materialized immediately. */
function prepareCard(card: HTMLElement): void {
  const img = card.querySelector<HTMLImageElement>('img');
  if (!img) return;
  const real =
    img.getAttribute('data-rd-src') ||
    img.getAttribute('data-webp') ||
    img.getAttribute('data-original') ||
    img.getAttribute('data-src');
  if (real) img.src = real;
  for (const attr of ['data-rd-src', 'data-original', 'data-webp', 'data-src'])
    img.removeAttribute(attr);
  img.classList.remove('lazy-load');
  img.loading = 'lazy';
}
