/** The pinned bar: page filters, sort, view, and the disclosure for the site's facet panel. */

import {
  EMPTY_FILTER,
  activeFacets,
  isFilterActive,
  restoreFilter,
  urlWithSort,
  urlWithoutFacet,
  type FilterState,
} from "./parse";

export interface FilterBar {
  element: HTMLElement;
  /** Live: read it after `onChange`. */
  filter: FilterState;
  setCount(text: string, filtering: boolean): void;
  /** Re-read the URL after a client-side navigation. */
  refresh(): void;
  /** Keep the view button and the remembered compact view in step with the site. */
  syncView(): void;
}

const FILTER_KEY = "bat:filter";
const COMPACT_KEY = "bat:compact";

const SORTS: Array<[value: string, label: string]> = [
  ["", "Rank"],
  ["likes", "Likes"],
  ["popular", "Popular"],
  ["addeddate", "Added"],
  ["views", "Views"],
];

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> = {},
  children: Array<Node | string> = [],
): HTMLElementTagNameMap[K] {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

function readStore(store: "localStorage" | "sessionStorage", key: string): string | null {
  try {
    return window[store].getItem(key);
  } catch {
    return null;
  }
}

function writeStore(store: "localStorage" | "sessionStorage", key: string, value: string): void {
  try {
    window[store].setItem(key, value);
  } catch {
    // Private mode — the setting just won't survive the next page.
  }
}

/** The site's own router, so a sort or facet change doesn't reload the page. */
function navigate(href: string): void {
  const router = (window as { next?: { router?: { push?: (to: string) => void } } }).next?.router;
  const url = new URL(href);
  if (router?.push) router.push(url.pathname + url.search);
  else location.assign(href);
}

/* ----------------------------------------------------- the site's facet panel */

const panel = (): HTMLElement | null => document.querySelector('[data-testid="app-filter-bar"]');

export function siteNav(): HTMLElement | null {
  return (
    document.querySelector('[data-testid="app-filter-bar-wrapper"]')?.closest<HTMLElement>("nav") ??
    null
  );
}

/* The bar can be remounted, so the page-wide listeners are registered once and
   always act on whichever bar is current. */
let current: { bar: HTMLElement; search: HTMLInputElement; button: HTMLButtonElement } | null =
  null;

function setPanelOpen(open: boolean): void {
  document.documentElement.classList.toggle("bat-panel-open", open);
  current?.button.setAttribute("aria-expanded", String(open));
}

export function closePanel(): void {
  setPanelOpen(false);
}

const isOpen = (): boolean => document.documentElement.classList.contains("bat-panel-open");

document.addEventListener("click", (event) => {
  if (!isOpen() || !current) return;
  // composedPath, not contains(): React can replace the clicked node before we run.
  const path = event.composedPath();
  const nav = siteNav();
  const outside = !path.includes(current.bar) && !(nav && path.includes(nav));
  const collapsed = path.some(
    (n) => n instanceof Element && n.getAttribute("aria-label") === "Hide all filters",
  );
  if (outside || collapsed) closePanel();
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") closePanel();
  if (event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey) return;
  const target = event.target as HTMLElement;
  if (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
  if (!current?.bar.isConnected) return;
  event.preventDefault();
  current.search.focus({ preventScroll: true });
});

/** Pin the bar just under the site header, when that header is sticky at all. */
function measure(): void {
  const header = document.querySelector<HTMLElement>("header");
  const top = header && getComputedStyle(header).position === "sticky" ? header.offsetHeight : 0;
  document.documentElement.style.setProperty("--bat-top", `${top}px`);
}
window.addEventListener("resize", measure, { passive: true });

/**
 * The panel opens in normal flow beneath the bar, which may be far above the
 * current scroll position. The bar itself can't be used to find that spot — it is
 * sticky, so its rect reports where it is stuck. Scroll the panel into view, then
 * back off far enough to clear the site header and the pinned bar.
 */
function revealPanel(bar: HTMLElement): void {
  setPanelOpen(true);
  const target = panel();
  if (!target) return;
  const top = document.querySelector<HTMLElement>("header")?.offsetHeight ?? 0;
  const offset = top + bar.offsetHeight + 10;
  const rect = target.getBoundingClientRect();
  if (rect.top < offset || rect.top > window.innerHeight) {
    window.scrollBy({ top: rect.top - offset, behavior: "smooth" });
  }
}

/**
 * The site only mounts its panel once expanded, so the first open goes through its
 * own chevron. It is never collapsed again — hiding it is pure CSS from then on.
 */
function openPanel(bar: HTMLElement): void {
  if (panel()) {
    revealPanel(bar);
    return;
  }
  document
    .querySelector<HTMLElement>(
      '[data-testid="popular-filters"] button[aria-label="Show all filters"]',
    )
    ?.click();
  let tries = 0;
  const timer = window.setInterval(() => {
    if (!panel() && ++tries <= 40) return;
    clearInterval(timer);
    if (panel()) revealPanel(bar);
  }, 50);
}

/* ------------------------------------------------------------------- the bar */

export function mountFilterBar(nav: HTMLElement, onChange: () => void): FilterBar {
  const filter = restoreFilter(readStore("sessionStorage", FILTER_KEY));

  const search = el("input", {
    type: "search",
    className: "bat-search",
    placeholder: "Filter this page…  ( / )",
    title: "Words that must all appear; prefix a word with - to exclude it",
    ariaLabel: "Filter apps on this page",
  });
  const likes = (placeholder: string, label: string): HTMLInputElement =>
    el("input", { type: "number", min: "0", placeholder, ariaLabel: label });
  const minLikes = likes("min", "Minimum likes");
  const maxLikes = likes("max", "Maximum likes");

  const toggle = (text: string): HTMLButtonElement =>
    el("button", { type: "button", className: "bat-toggle", textContent: text });
  const site = toggle("Has website");
  const source = toggle("Has source");
  const view = toggle("Compact");
  view.hidden = true;

  const sort = el(
    "select",
    { className: "bat-sort", ariaLabel: "Sort apps" },
    SORTS.map(([value, label]) => el("option", { value, textContent: `Sort: ${label}` })),
  );
  const reset = el("button", { type: "button", className: "bat-reset", textContent: "Reset" });
  const filtersBtn = el("button", {
    type: "button",
    className: "bat-filters-btn",
    textContent: "Filters",
    title: "Show or hide the site’s filter panel",
  });
  filtersBtn.setAttribute("aria-expanded", String(isOpen()));
  const count = el("span", { className: "bat-count" });
  const chips = el("div", { className: "bat-chips" });

  const bar = el("div", { className: "bat-bar" }, [
    search,
    el("div", { className: "bat-tools" }, [
      el("span", { className: "bat-likes" }, [
        minLikes,
        el("span", { textContent: "–" }),
        maxLikes,
      ]),
      site,
      source,
      sort,
      view,
      reset,
    ]),
    filtersBtn,
    count,
    chips,
  ]);

  /** Put the controls in step with `filter`. */
  function paint(): void {
    search.value = filter.query;
    minLikes.value = filter.minLikes ? String(filter.minLikes) : "";
    maxLikes.value = Number.isNaN(filter.maxLikes) ? "" : String(filter.maxLikes);
    site.setAttribute("aria-pressed", String(filter.needsOfficial));
    source.setAttribute("aria-pressed", String(filter.needsSource));
  }

  function commit(): void {
    reset.hidden = !isFilterActive(filter);
    writeStore("sessionStorage", FILTER_KEY, JSON.stringify(filter));
    onChange();
  }

  let debounce = 0;
  search.addEventListener("input", () => {
    clearTimeout(debounce);
    debounce = window.setTimeout(() => {
      filter.query = search.value.trim();
      commit();
    }, 140);
  });

  const readLikes = (): void => {
    filter.minLikes = Number(minLikes.value) || 0;
    filter.maxLikes = maxLikes.value === "" ? NaN : Number(maxLikes.value);
    commit();
  };
  minLikes.addEventListener("input", readLikes);
  maxLikes.addEventListener("input", readLikes);

  const wire = (node: HTMLButtonElement, key: "needsSource" | "needsOfficial"): void => {
    node.addEventListener("click", () => {
      filter[key] = !filter[key];
      paint();
      commit();
    });
  };
  wire(site, "needsOfficial");
  wire(source, "needsSource");

  reset.addEventListener("click", () => {
    clearTimeout(debounce);
    Object.assign(filter, EMPTY_FILTER);
    paint();
    commit();
  });

  sort.addEventListener("change", () => navigate(urlWithSort(location.href, sort.value)));

  filtersBtn.addEventListener("click", () => {
    if (isOpen() && panel()) closePanel();
    else openPanel(bar);
  });

  /* Compact view. The site has the control but hides it with its toolbar, and
     forgets the choice on every page. */
  const siteViewButton = (name: "Compact" | "Expanded"): HTMLElement | null =>
    document.querySelector(`button[aria-label="${name} view"]`);
  let attempts = 0;

  function syncView(): void {
    const compact = siteViewButton("Compact");
    view.hidden = !compact;
    if (!compact) return;
    const wanted = readStore("localStorage", COMPACT_KEY) === "1";
    const pressed = compact.getAttribute("aria-pressed") === "true";
    view.setAttribute("aria-pressed", String(pressed));
    // The button ignores clicks until React has hydrated it, hence the retries.
    if (wanted && !pressed && attempts < 5) {
      attempts++;
      compact.click();
      window.setTimeout(syncView, 600);
    }
  }

  view.addEventListener("click", () => {
    const compact = view.getAttribute("aria-pressed") !== "true";
    writeStore("localStorage", COMPACT_KEY, compact ? "1" : "0");
    view.setAttribute("aria-pressed", String(compact));
    siteViewButton(compact ? "Compact" : "Expanded")?.click();
  });

  function refresh(): void {
    attempts = 0;
    sort.value = new URLSearchParams(location.search).get("sort") ?? "";
    chips.replaceChildren(
      ...activeFacets(location.search).map((facet) => {
        const link = el(
          "a",
          {
            className: "bat-facet",
            href: urlWithoutFacet(location.href, facet.key, facet.value),
            title: `Remove ${facet.label}: ${facet.value}`,
          },
          [el("b", { textContent: facet.label }), facet.value],
        );
        link.addEventListener("click", (event) => {
          if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
          event.preventDefault();
          navigate(link.href);
        });
        return link;
      }),
    );
  }

  nav.before(bar);
  current = { bar, search, button: filtersBtn };
  paint();
  reset.hidden = !isFilterActive(filter);
  refresh();
  measure();

  return {
    element: bar,
    filter,
    refresh,
    syncView,
    setCount: (text, filtering) => {
      // Writing unchanged text would still be a mutation and re-trigger the observer.
      if (count.textContent !== text) count.textContent = text;
      count.toggleAttribute("data-filtering", filtering);
    },
  };
}
