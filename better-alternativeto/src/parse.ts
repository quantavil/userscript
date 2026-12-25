/** Pure helpers — no DOM, no network. Unit-tested in tests/parse.test.ts. */

export type LinkType = "Official" | "Social" | "Appstore" | "Source";

export interface AppLink {
  name: string;
  url: string;
  type: LinkType;
}

export interface RepoInfo {
  /** Last push, epoch ms, as AlternativeTo last recorded it. */
  pushedAt: number;
  archived: boolean;
}

export interface AppData {
  links: AppLink[];
  repo?: RepoInfo;
}

const LINKS_KEY = '"externalLinks":';

/** The JSON array starting at `from`. Strings are skipped, so a `]` in a URL doesn't end it. */
function readArray(text: string, from: number): string | null {
  if (text[from] !== "[") return null;
  let depth = 0;
  let quoted = false;
  for (let i = from; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === "\\") i++;
      else if (c === '"') quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === "[") depth++;
    else if (c === "]" && --depth === 0) return text.slice(from, i + 1);
  }
  return null;
}

function parseRepo(rsc: string): RepoInfo | undefined {
  // The payload also describes related apps; only what follows `mainItem` is this one.
  const main = rsc.indexOf('"mainItem":{');
  if (main < 0) return undefined;
  const meta = /"itemMetaData":(\{[^{}]*\})/.exec(rsc.slice(main));
  if (!meta) return undefined;
  try {
    const raw = JSON.parse(meta[1]) as { ghPushedAt?: string; ghArchived?: boolean };
    const pushedAt = Date.parse(raw.ghPushedAt ?? "");
    // Apps without a repo carry year 1 as a placeholder.
    if (!(pushedAt > 0)) return undefined;
    return { pushedAt, archived: raw.ghArchived === true };
  } catch {
    return undefined;
  }
}

/**
 * AlternativeTo is a Next.js app-router site. Requesting an app page with the
 * `RSC: 1` header returns the flight payload (~110KB instead of ~430KB of HTML)
 * which carries `"externalLinks":[{name,url,type}]` verbatim.
 *
 * `null` means this is not an app payload (error or challenge page), which must
 * not be mistaken for — or cached as — an app with no links.
 */
export function parseAbout(rsc: string): AppData | null {
  const at = rsc.indexOf(LINKS_KEY);
  const array = at < 0 ? null : readArray(rsc, at + LINKS_KEY.length);
  if (!array) return null;
  try {
    const raw = JSON.parse(array) as Array<Partial<AppLink> | null>;
    const links = raw.filter((l): l is AppLink =>
      Boolean(l?.name && l.type && /^https?:\/\//i.test(l.url ?? "")),
    );
    return { links, repo: parseRepo(rsc) };
  } catch {
    return null;
  }
}

/** A short "how alive is it" tag for the GitHub chip. */
export function repoNote(repo: RepoInfo, now: number): { text: string; stale: boolean } {
  if (repo.archived) return { text: "archived", stale: true };
  const days = Math.max(0, Math.floor((now - repo.pushedAt) / 86_400_000));
  let text = "today";
  if (days >= 365) text = `${Math.floor(days / 365)}y`;
  else if (days >= 30) text = `${Math.floor(days / 30)}mo`;
  else if (days >= 1) text = `${days}d`;
  return { text, stale: days >= 365 };
}

/** `/software/sencho/about/` -> `sencho` */
export function slugFromHref(href: string | null | undefined): string | null {
  const m = /\/software\/([^/?#]+)/.exec(href ?? "");
  return m ? m[1] : null;
}

/** `"486 likes"` -> 486. Anything unparseable is 0 so cards never vanish silently. */
export function parseLikes(text: string | null | undefined): number {
  const m = /(\d[\d,]*)/.exec(text ?? "");
  return m ? Number(m[1].replace(/,/g, "")) : 0;
}

export interface CardData {
  title: string;
  description: string;
  likes: number;
  /** undefined while the app's links are not (or could not be) fetched. */
  links?: AppLink[];
}

export interface FilterState {
  query: string;
  minLikes: number;
  /** NaN means "no upper bound". */
  maxLikes: number;
  needsSource: boolean;
  needsOfficial: boolean;
}

export const EMPTY_FILTER: FilterState = {
  query: "",
  minLikes: 0,
  maxLikes: NaN,
  needsSource: false,
  needsOfficial: false,
};

/** A stored filter, with anything missing or mistyped falling back to empty. */
export function restoreFilter(raw: string | null): FilterState {
  try {
    const saved = JSON.parse(raw ?? "") as Partial<Record<keyof FilterState, unknown>>;
    return {
      query: typeof saved.query === "string" ? saved.query : "",
      minLikes: typeof saved.minLikes === "number" ? saved.minLikes : 0,
      // JSON has no NaN — an absent upper bound round-trips as null.
      maxLikes: typeof saved.maxLikes === "number" ? saved.maxLikes : NaN,
      needsSource: saved.needsSource === true,
      needsOfficial: saved.needsOfficial === true,
    };
  } catch {
    return { ...EMPTY_FILTER };
  }
}

export function isFilterActive(f: FilterState): boolean {
  return (
    f.query !== "" ||
    f.minLikes > 0 ||
    !Number.isNaN(f.maxLikes) ||
    f.needsSource ||
    f.needsOfficial
  );
}

export function matchesFilter(card: CardData, f: FilterState): boolean {
  if (f.query) {
    const hay = `${card.title} ${card.description}`.toLowerCase();
    // Every term must appear, so "ai docker" narrows; "-term" excludes.
    for (const term of f.query.toLowerCase().split(/\s+/)) {
      if (term.startsWith("-")) {
        if (term.length > 1 && hay.includes(term.slice(1))) return false;
      } else if (term && !hay.includes(term)) return false;
    }
  }
  if (card.likes < f.minLikes) return false;
  if (!Number.isNaN(f.maxLikes) && card.likes > f.maxLikes) return false;

  if (f.needsSource || f.needsOfficial) {
    // Links not fetched yet: keep the card visible rather than flashing it away.
    if (!card.links) return true;
    if (f.needsSource && !card.links.some((l) => l.type === "Source")) return false;
    if (f.needsOfficial && !card.links.some((l) => l.type === "Official")) return false;
  }
  return true;
}

/**
 * Chips for the facets currently in the URL. `category` is the page's identity
 * on /browse/all/ so it is listed too — removing it widens the browse.
 */
const FACET_LABELS: Record<string, string> = {
  category: "Category",
  platform: "Platform",
  license: "License",
  "license-opensource": "Licensing",
  cost: "Cost",
  feature: "Feature",
  "feature-app-types": "App Type",
  "feature-properties": "Property",
  property: "Property",
  origin: "Origin",
  tag: "Tag",
  other: "Other",
  q: "Search",
};

/** Not filters: pagination, and the sort order, which has its own control. */
const NOT_FACETS = new Set(["p", "page", "sort"]);

export interface Facet {
  key: string;
  value: string;
  label: string;
}

export function activeFacets(search: string): Facet[] {
  const out: Facet[] = [];
  for (const [key, value] of new URLSearchParams(search)) {
    if (NOT_FACETS.has(key) || !value) continue;
    out.push({ key, value, label: FACET_LABELS[key] ?? key });
  }
  return out;
}

/** Changing what is listed goes back to page 1, so you don't land past the end. */
function firstPage(url: URL): string {
  url.searchParams.delete("p");
  url.searchParams.delete("page");
  return url.toString();
}

/** URL with one facet dropped. */
export function urlWithoutFacet(href: string, key: string, value: string): string {
  const url = new URL(href);
  const kept = [...url.searchParams].filter(([k, v]) => !(k === key && v === value));
  url.search = new URLSearchParams(kept).toString();
  return firstPage(url);
}

/** URL sorted by `sort`; an empty value is the site's default ranking. */
export function urlWithSort(href: string, sort: string): string {
  const url = new URL(href);
  if (sort) url.searchParams.set("sort", sort);
  else url.searchParams.delete("sort");
  return firstPage(url);
}
