/**
 * Shared route helpers for Rule34Video (KVS CMS) listing URLs.
 *
 * Single source of truth for entity/catalog route shapes so autopager and
 * list-key logic cannot drift apart. All functions are pure and unit-tested.
 */

const ENTITY_SEGMENTS = [
  'tags',
  'categories',
  'models',
  'channels',
  'playlists',
  'search',
] as const;
const NON_LISTING_SEGMENTS = new Set<string>([...ENTITY_SEGMENTS, 'video', 'videos']);
const ENTITY_PATH_RE = new RegExp(
  `^(\\/(?:${ENTITY_SEGMENTS.join('|')})\\/[^/]+)(?:\\/(\\d+))?\\/?$`,
);
const CATALOG_PATH_RE = /^(\/[^/]+)(?:\/(\d+))?\/?$/;
const WATCH_PATH_RE = /^\/videos?\/\d+(?:\/|$)/;

function parsePositiveInt(raw: string | undefined): number | null {
  if (!raw) return null;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function parseListingPath(pathname: string): { base: string; page: number | null } | null {
  if (!pathname || pathname === '/' || WATCH_PATH_RE.test(pathname)) return null;

  const entityMatch = ENTITY_PATH_RE.exec(pathname);
  if (entityMatch) {
    return { base: entityMatch[1], page: parsePositiveInt(entityMatch[2]) };
  }

  const catalogMatch = CATALOG_PATH_RE.exec(pathname);
  if (catalogMatch && !NON_LISTING_SEGMENTS.has(catalogMatch[1].slice(1))) {
    return { base: catalogMatch[1], page: parsePositiveInt(catalogMatch[2]) };
  }

  return null;
}

/**
 * True for pagination/offset query keys (`from`, `from_videos`,
 * `from_videos from_albums` (space-decoded `+`), `from_albums`, `page`, `p`).
 * Filter keys such as `post_date_from` or `duration_from` do NOT match —
 * they never start with `from`.
 */
export function isPaginationKey(key: string): boolean {
  return /^from/i.test(key) || /^page$/i.test(key) || /^p$/i.test(key);
}

/**
 * Strips a trailing numeric page segment from a listing pathname.
 * `/tags/futa/2/` -> `/tags/futa/`, `/latest-updates/32/` -> `/latest-updates/`.
 * Paths without a page segment (`/tags/5568/`, `/latest-updates/`) pass through.
 * Root normalizes to `/`.
 */
export function stripPageSegment(pathname: string): string {
  if (!pathname || pathname === '/') return '/';
  const parsed = parseListingPath(pathname);
  return parsed ? `${parsed.base}/` : pathname;
}

/**
 * Extracts a trailing numeric page segment from entity/catalog pathnames.
 * Returns null when the path carries no page number (page 1 or query paging).
 */
export function pageNumberFromPath(pathname: string): number | null {
  return parseListingPath(pathname)?.page ?? null;
}

/**
 * Builds a listing pathname for page `n`, preserving the listing base.
 * Root (`/` or ``) normalizes to `/latest-updates/` — the homepage catalog
 * does not support sort/page params directly.
 */
export function appendPageToPath(pathname: string, pageNum: number): string {
  if (!pathname || pathname === '/') return `/latest-updates/${pageNum}/`;
  const parsed = parseListingPath(pathname);
  if (parsed) return `${parsed.base}/${pageNum}/`;
  if (/\/\d+\/?$/.test(pathname)) return pathname.replace(/\/\d+\/?$/, `/${pageNum}/`);
  return pathname.endsWith('/') ? `${pathname}${pageNum}/` : `${pathname}/${pageNum}/`;
}
