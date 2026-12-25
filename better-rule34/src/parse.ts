import { isPaginationKey } from './routes';
import type { CardData, FilterState } from './types';

export const DEFAULT_FILTER: FilterState = {
  minRating: 0,
  minViews: 0,
  hideWatched: false,
};

const VIEW_UNIT_MULTIPLIER: Record<string, number> = {
  K: 1_000,
  M: 1_000_000,
  B: 1_000_000_000,
};

/** Parses "116", "4.9K", "4,9K", "12 345", "105K", "1.2M". Returns null when no number is found. */
export function parseViews(viewStr: string): number | null {
  if (!viewStr) return null;
  const normalized = viewStr
    .trim()
    .replace(/(\d)[\s\u00a0]+(?=\d)/g, '$1')
    .replace(/(\d),(\d{1,2})(?=\s*[KkMmBb]\b)/g, '$1.$2')
    .replace(/,/g, '');
  const match = /(\d+(?:\.\d+)?|\.\d+)\s*([KkMmBb])?/.exec(normalized);
  if (!match) return null;
  const num = Number.parseFloat(match[1]);
  if (!Number.isFinite(num)) return null;
  const unit = match[2]?.toUpperCase();
  const multiplier = unit ? (VIEW_UNIT_MULTIPLIER[unit] ?? 1) : 1;
  return Math.round(num * multiplier);
}

/** Parses "100% (2)", "81% (666)", "89%" into a percent. Returns null when there is no percent. */
export function parseRatingPercent(ratingStr: string): number | null {
  const match = /(\d{1,3})\s*%/.exec(ratingStr ?? '');
  return match ? Math.min(100, Number.parseInt(match[1], 10)) : null;
}

const SITE_ORIGIN = 'https://rule34video.com/';
const ALLOWED_HOSTS = ['rule34video.com', 'rule34video.party', 'rule35video.com'];
/** The ad redirect the site serves from its own domain. */
const AD_PATH = '/v1/d.php';

export function isAllowedHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  const currentHost = typeof window !== 'undefined' ? window.location?.hostname?.toLowerCase() : '';
  const hosts = currentHost ? [...ALLOWED_HOSTS, currentHost] : ALLOWED_HOSTS;
  return hosts.some((allowed) => host === allowed || host.endsWith(`.${allowed}`));
}

/**
 * True when a card link leads off the site or to the ad redirect. Words in a video's slug
 * never count: titles like "juicy" or "traffic" are real videos.
 */
function isAdLink(href: string): boolean {
  if (!href || href.startsWith('#')) return false;
  try {
    const url = new URL(href, SITE_ORIGIN);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
    return !isAllowedHost(url.hostname) || url.pathname.includes(AD_PATH);
  } catch {
    return false;
  }
}

/** True for sponsored cards: spot thumbs, iframes, "AD" headers, and ad-network links. */
export function isAdCard(el: HTMLElement): boolean {
  if (el.classList.contains('spot-thumb') || el.closest('.spots')) return true;
  if (el.querySelector('iframe') || el.querySelector('template[data-r34c="ads"]')) return true;
  const header = el.querySelector('header');
  if (header && /^\s*(ad|ads|advert\w*|sponsor\w*)\s*$/i.test(header.textContent ?? ''))
    return true;
  return isAdLink(el.querySelector('a.th, a[href]')?.getAttribute('href') ?? '');
}

/** Extracts the numeric video id from a card href like "/video/12345/slug/". Returns '' when absent. */
export function videoIdFromHref(href: string): string {
  return /(?:video|videos)\/(\d+)/.exec(href || '')?.[1] ?? '';
}

/** The stable id of a card element, or '' when it has none. */
export function cardIdOf(el: HTMLElement): string {
  const href =
    el
      .querySelector<HTMLAnchorElement>('a.th, a[href*="/video/"], a[href*="/videos/"]')
      ?.getAttribute('href') || '';
  return el.dataset.videoCardId || videoIdFromHref(href);
}

/** Reads the id and the filterable numbers from a video card. Returns null for ads and unidentifiable cards. */
export function extractCardData(el: HTMLElement): CardData | null {
  if (isAdCard(el)) return null;
  const id = cardIdOf(el);
  if (!id) return null;

  const rating = el.querySelector('.video-card-meta__rating, .rating');
  const views =
    el.querySelector('.video-card-meta__views, .video-views-count, .video-views') ??
    el.querySelector('.views:not([class*="comment" i]), [data-views]');

  const ratingPercent =
    parseRatingPercent(rating?.textContent ?? '') ??
    parseRatingPercent(rating?.getAttribute('title') || rating?.getAttribute('aria-label') || '');

  const viewsCount =
    parseViews(views?.textContent?.trim() ?? '') ??
    parseViews(
      views?.getAttribute('data-views') ||
        views?.getAttribute('title') ||
        views?.getAttribute('aria-label') ||
        '',
    );

  return { id, ratingPercent, viewsCount };
}

/**
 * True when the card passes the filters. A value that could not be read never hides a
 * card, so a markup change on the site cannot blank the whole list.
 */
export function matchesClientFilter(card: CardData, filter: FilterState, watched = false): boolean {
  if (filter.hideWatched && watched) return false;
  if (filter.minRating > 0 && card.ratingPercent !== null && card.ratingPercent < filter.minRating)
    return false;
  if (filter.minViews > 0 && card.viewsCount !== null && card.viewsCount < filter.minViews)
    return false;
  return true;
}

/**
 * Resolves a relative pagination link against the current page, carrying over filter
 * query params (`post_date_from`, `duration_from`, `q`, ...). Pagination/offset keys
 * (`from*`, `page`, `p`) are never carried: a stale offset would fetch the wrong page.
 */
export function resolveNextPageUrl(currentUrlStr: string, nextRawHref: string): string {
  try {
    const trimmedHref = nextRawHref.trim();
    if (!trimmedHref || trimmedHref.startsWith('#') || trimmedHref.startsWith('javascript:'))
      return '';

    const current = new URL(currentUrlStr);
    const next = new URL(trimmedHref, current.href);

    const own = new Set(next.searchParams.keys());
    current.searchParams.forEach((val, key) => {
      if (!isPaginationKey(key) && !own.has(key)) next.searchParams.append(key, val);
    });
    return next.toString();
  } catch {
    return nextRawHref;
  }
}

interface KvsParameters {
  fromParam: number | null;
  sortBy: string | null;
}

/** Parses a KVS `data-parameters` string like 'q:x;sort_by:post_date;from_videos+from_albums:2'. */
export function parseKvsParameters(dataParams: string): KvsParameters {
  const raw: Record<string, string> = {};
  for (const part of (dataParams || '').split(';')) {
    const colon = part.indexOf(':');
    if (colon === -1) continue;
    const key = part.slice(0, colon).trim();
    if (key) raw[key] = part.slice(colon + 1).trim();
  }

  let fromParam: number | null = null;
  for (const key of Object.keys(raw)) {
    if (!/^from/i.test(key)) continue;
    const parsed = Number.parseInt(raw[key], 10);
    if (!Number.isNaN(parsed) && parsed > 0) {
      fromParam = parsed;
      break;
    }
  }
  return { fromParam, sortBy: raw['sort_by'] ? raw['sort_by'] : null };
}
