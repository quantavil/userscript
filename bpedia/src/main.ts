import { Cache } from "./cache";
import { compare, DEFAULT_FILTERS, matches, needsProfile, TAG_KEYS, tagValues } from "./filters";
import { createLoader } from "./loader";
import { parseProfile } from "./parser";
import "./style.css";
import type { Filters } from "./types";
import { applyBadgeSettings, renderBadges } from "./ui/badges";
import { createPanel, type PanelView } from "./ui/panel";

interface Card {
  el: HTMLElement;
  slug: string;
  name: string;
  cardRating: number | null;
}

const slugOf = (href: string) => href.match(/\/babe\/([^/?#]+)/)?.[1] ?? null;

const cards: Card[] = [];
const known = new WeakSet<Element>();
const onScreen = new Set<Element>();
const failed = new Set<string>();
let layout = "";
let filters: Filters;

function readCard(el: HTMLElement): Card | null {
  const link = el.querySelector<HTMLAnchorElement>('a[href*="/babe/"]');
  const slug = link && slugOf(link.getAttribute("href") ?? "");
  if (!link || !slug) return null;
  // Search results list aliases in the title ("Name / Alias / …").
  const name = link.title.includes(" / ")
    ? link.title
    : link.querySelector("img")?.alt || slug.replace(/_/g, " ");
  const rating = el.textContent?.match(/(\d+(?:\.\d+)?)\/10/);
  return { el, slug, name, cardRating: rating ? Number(rating[1]) : null };
}

/** Picks up cards not seen before and returns how many there were. */
function scan(watch: IntersectionObserver): number {
  let added = 0;
  for (const el of document.querySelectorAll<HTMLElement>(".thumbshot:not(.menuthumb)")) {
    if (known.has(el)) continue;
    const card = readCard(el);
    if (!card) continue;
    known.add(el);
    cards.push(card);
    watch.observe(el);
    added++;
  }
  return added;
}

const subject = (card: Card) => ({
  name: card.name,
  cardRating: card.cardRating,
  profile: Cache.get(card.slug),
});

const missing = (card: Card) => !failed.has(card.slug) && !Cache.get(card.slug);

/** Cards on screen first, then whatever the filters need, then old entries. */
function nextSlug(): string | null {
  const visible = cards.filter((card) => onScreen.has(card.el));
  const wanted =
    visible.find(missing) ??
    // No point fetching a card its own name or rating already rules out.
    cards.find(
      (card) =>
        missing(card) &&
        needsProfile(filters, card.cardRating) &&
        matches(subject(card), {
          ...DEFAULT_FILTERS,
          searchQuery: filters.searchQuery,
          minRating: card.cardRating === null ? 0 : filters.minRating,
        }),
    ) ??
    visible.find((card) => {
      const profile = Cache.get(card.slug);
      return !failed.has(card.slug) && profile && Cache.isStale(profile);
    });
  return wanted?.slug ?? null;
}

function apply(): PanelView {
  const tags = Object.fromEntries(TAG_KEYS.map((key) => [key, new Map()])) as PanelView["tags"];
  const subjects = cards.map((card) => ({ card, ...subject(card) }));
  let shown = 0;
  let unchecked = 0;

  for (const item of subjects) {
    const { card, profile } = item;
    if (profile) {
      renderBadges(card.el, profile, filters.sort, card.cardRating !== null);
      for (const key of TAG_KEYS)
        for (const value of tagValues(profile, key))
          tags[key].set(value, (tags[key].get(value) ?? 0) + 1);
    } else if (!failed.has(card.slug) && needsProfile(filters, card.cardRating)) {
      unchecked++;
    }
    const visible = matches(item, filters);
    card.el.classList.toggle("bp-hidden", !visible);
    if (visible) shown++;
  }

  // CSS order sorts without moving the site's nodes, but only in grid and flex
  // lists; block lists (search results) become flex rows while a sort is on.
  for (const { el } of cards) {
    const list = el.parentElement!;
    if (filters.sort === "site") list.classList.remove("bp-sorting");
    else if (getComputedStyle(list).display === "block") list.classList.add("bp-sorting");
  }
  if (filters.sort === "site") {
    for (const { el } of cards) el.style.order = "";
  } else {
    subjects
      .sort((a, b) => compare(a, b, filters.sort))
      .forEach(({ card }, i) => (card.el.style.order = String(i + 1)));
  }

  // The site loads images on scroll, and filtering or sorting moves cards without one.
  const arranged = cards
    .map(({ el }) => el.classList.contains("bp-hidden") + el.style.order)
    .join();
  if (arranged !== layout) {
    layout = arranged;
    window.dispatchEvent(new Event("scroll"));
  }

  return {
    shown,
    total: cards.length,
    unchecked,
    blockedUntil: Cache.getBlockedUntil(),
    tags,
    cached: Cache.size(),
  };
}

function main(): void {
  Cache.load();

  // A profile the user is reading is a free cache entry.
  if (/^\/babe\/[^/]+\/?$/.test(location.pathname)) {
    const slug = slugOf(location.pathname);
    const profile = parseProfile(document);
    if (slug && profile) Cache.set(slug, profile);
    return;
  }

  filters = Cache.getFilters();
  let panel: ReturnType<typeof createPanel> | null = null;
  let frame = 0;

  const refresh = () => {
    frame ||= requestAnimationFrame(() => {
      frame = 0;
      panel?.update(apply());
    });
  };

  const loader = createLoader({
    next: nextSlug,
    done: (slug, profile) => {
      if (profile) Cache.set(slug, profile);
      else failed.add(slug);
      refresh();
    },
    blocked: refresh,
  });

  const watch = new IntersectionObserver(
    (entries) => {
      for (const { target, isIntersecting } of entries) {
        if (isIntersecting) onScreen.add(target);
        else onScreen.delete(target);
      }
      void loader.wake();
    },
    { rootMargin: "400px" },
  );

  const start = () => {
    if (!scan(watch)) return;
    panel ??= createPanel({
      filters,
      badges: Cache.getBadges(),
      onFilters: (next, save) => {
        filters = next;
        if (save) Cache.setFilters(next);
        refresh();
        void loader.wake();
      },
      onBadges: (badges) => {
        Cache.setBadges(badges);
        applyBadgeSettings(badges);
      },
      onExport: Cache.exportData,
      onImport: (json) => {
        const count = Cache.importData(json);
        alert(`Imported ${count} new or newer profiles. The page will reload.`);
        location.reload();
      },
      onClearCache: () => {
        Cache.clearProfiles();
        location.reload();
      },
    });
    applyBadgeSettings(Cache.getBadges());
    panel.update(apply());
    void loader.wake();
  };

  start();
  // Autopagers append more cards later.
  new MutationObserver((mutations) => {
    const added = mutations.some((m) =>
      [...m.addedNodes].some(
        (node) =>
          node instanceof Element &&
          (node.matches(".thumbshot") || node.querySelector(".thumbshot")),
      ),
    );
    if (added) start();
  }).observe(document.getElementById("content") ?? document.body, {
    childList: true,
    subtree: true,
  });
}

main();
