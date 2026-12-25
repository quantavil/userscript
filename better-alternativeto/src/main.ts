/**
 * One idempotent `sync()` brings the page up to date. It only writes what is
 * missing or changed, so running it again on its own mutations is a no-op.
 */

import { closePanel, mountFilterBar, siteNav, type FilterBar } from "./filterbar";
import { failedRow, getApp, linkRow, pendingRow, pruneCache } from "./links";
import {
  EMPTY_FILTER,
  isFilterActive,
  matchesFilter,
  parseLikes,
  slugFromHref,
  type AppData,
  type CardData,
} from "./parse";
import { CSS } from "./styles";

interface CardState {
  slug: string;
  data: CardData;
  /** undefined: not fetched yet. null: the fetch failed. */
  app?: AppData | null;
  loading: boolean;
}

const states = new WeakMap<Element, CardState>();
let cards: HTMLElement[] = [];
let bar: FilterBar | null = null;
let url = location.href;
let path = location.pathname;

/* ------------------------------------------------------------- dark toggle */

const isDark = (): boolean => document.documentElement.dataset.theme === "dark";

function paintTheme(): void {
  const button = document.querySelector<HTMLButtonElement>(".bat-theme");
  if (!button) return;
  button.textContent = isDark() ? "☀" : "☾";
  button.title = isDark() ? "Switch to light mode" : "Switch to dark mode";
  button.setAttribute("aria-label", button.title);
}

function mountThemeButton(): void {
  const menuButton = document.querySelector<HTMLElement>('button[aria-label="Open page menu"]');
  if (!menuButton || document.querySelector(".bat-theme")) return;

  const button = document.createElement("button");
  button.type = "button";
  button.className = "bat-theme";
  button.addEventListener("click", () => {
    const next = isDark() ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem("theme", next);
    } catch {
      // Private mode — the theme still applies for this page view.
    }
  });

  (menuButton.parentElement ?? menuButton).before(button);
  paintTheme();
}

/* ------------------------------------------------------------------- cards */

/** Listing, search, category and home pages all share this block, but not the wrapper. */
function findCards(): HTMLElement[] {
  const found = new Set<HTMLElement>();
  for (const info of document.querySelectorAll('[data-testid="main-app-info"]')) {
    const card = info.closest<HTMLElement>('li[data-testid^="item-"], article');
    if (card) found.add(card);
  }
  return [...found];
}

const infoOf = (card: HTMLElement): HTMLElement =>
  card.querySelector<HTMLElement>('[data-testid="main-app-info"]') ?? card;

function readCard(el: HTMLElement): CardData {
  const text = [
    ...infoOf(el).children,
    ...el.querySelectorAll('[data-testid="platform-row"], [data-testid="lp-row"]'),
  ]
    // Our own chips must not make every card match "github" or "website".
    .filter((node) => !node.classList.contains("bat-links"))
    .map((node) => node.textContent)
    .join(" ");
  return {
    title: el.querySelector("h2")?.textContent?.trim() ?? "",
    description: text,
    likes: parseLikes(el.querySelector("#like-button-container")?.textContent),
  };
}

/** Draw the card's link row to match its state, replacing whatever is there. */
function paint(card: HTMLElement, state: CardState): void {
  card.querySelector(".bat-links")?.remove();
  let row: HTMLElement | null = null;
  if (state.loading) row = pendingRow();
  else if (state.app) row = linkRow(state.app);
  else if (state.app === null) row = failedRow(() => void load(card, true));
  if (row) infoOf(card).append(row);
}

async function load(card: HTMLElement, retry = false): Promise<void> {
  const state = states.get(card);
  if (!state || state.loading || (state.app !== undefined && !retry)) return;
  state.loading = true;
  paint(card, state);

  const app = await getApp(state.slug);
  // Paging reuses the node: by now it may be showing a different app.
  if (states.get(card) !== state) return;
  state.loading = false;
  state.app = app;
  state.data.links = app?.links;
  paint(card, state);
  applyFilter();
}

const observer = new IntersectionObserver(
  (entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      observer.unobserve(entry.target);
      void load(entry.target as HTMLElement);
    }
  },
  { rootMargin: "300px 0px" },
);

function scanCards(): void {
  cards = findCards().filter((card) => {
    const slug = slugFromHref(card.querySelector('a[href*="/software/"]')?.getAttribute("href"));
    if (!slug) return false;
    const state = states.get(card);
    if (state?.slug !== slug) {
      card.querySelector(".bat-links")?.remove();
      states.set(card, { slug, data: readCard(card), loading: false });
      observer.observe(card);
    } else if (!card.querySelector(".bat-links")) {
      paint(card, state); // a React re-render dropped our row
    }
    return true;
  });
}

/* ---------------------------------------------------------------- filtering */

/**
 * The site prints the total twice — a bare number for narrow screens and
 * "13533  apps" for wide ones — so reading the wrapper's textContent yields
 * "1353313533  apps". Pick the one leaf span that is a whole label instead.
 */
function siteCount(): string {
  for (const span of document.querySelectorAll('[data-testid="app-filter-bar-wrapper"] span')) {
    if (span.children.length) continue;
    const m = /^(\d[\d,]*(?:\s*\/\s*\d[\d,]*)*)(?:\s+apps?)?$/.exec(span.textContent?.trim() ?? "");
    if (m) return `${m[1].replace(/\d+/g, (n) => Number(n).toLocaleString("en-US"))} apps`;
  }
  return "";
}

function applyFilter(): void {
  const filter = bar?.filter ?? EMPTY_FILTER;
  let visible = 0;
  for (const card of cards) {
    const state = states.get(card);
    const show = !state || matchesFilter(state.data, filter);
    // An attribute, not a class: React owns className on these nodes and drops
    // anything added to it on its next render, so hidden cards came back.
    card.toggleAttribute("data-bat-hide", !show);
    if (show) visible++;
    // The link toggles need every card's links, not just the ones scrolled to.
    if (filter.needsSource || filter.needsOfficial) void load(card);
  }

  const filtering = isFilterActive(filter);
  bar?.setCount(filtering ? `${visible} of ${cards.length} on this page` : siteCount(), filtering);

  const note = document.querySelector(".bat-empty-note");
  if (!(bar && filtering && cards.length && !visible)) note?.remove();
  else if (!note) {
    const empty = document.createElement("div");
    empty.className = "bat-empty-note";
    empty.textContent =
      "No app on this page matches — try the Filters panel to search the whole site.";
    bar.element.after(empty);
  }
}

/* --------------------------------------------------------------------- sync */

function sync(): void {
  if (location.href !== url) {
    url = location.href;
    // A facet, sort or page change keeps the panel open; a new listing does not.
    if (location.pathname !== path) closePanel();
    path = location.pathname;
    bar?.refresh();
  }

  mountThemeButton();

  const nav = siteNav();
  if (!nav || !bar?.element.isConnected) {
    bar?.element.remove();
    bar = nav ? mountFilterBar(nav, applyFilter) : null;
  }
  document.documentElement.classList.toggle("bat-on", Boolean(bar));
  bar?.syncView();

  scanCards();
  applyFilter();
}

function start(): void {
  const style = document.createElement("style");
  style.textContent = CSS;
  (document.head ?? document.documentElement).append(style);
  pruneCache();

  // Throttled, not debounced: a page that never stops mutating must still sync.
  let scheduled = 0;
  const schedule = (): void => {
    scheduled ||= window.setTimeout(() => {
      scheduled = 0;
      sync();
    }, 150);
  };
  new MutationObserver(schedule).observe(document.documentElement, {
    childList: true,
    subtree: true,
  });
  // Keep the button in step if the site's own menu item changes the theme.
  new MutationObserver(paintTheme).observe(document.documentElement, {
    attributeFilter: ["data-theme"],
  });
  schedule();
}

start();
