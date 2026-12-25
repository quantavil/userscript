/** Fetching, caching and drawing an app's external links. */

import { parseAbout, repoNote, type AppData, type AppLink, type LinkType } from "./parse";

const CACHE_PREFIX = "bat:v2:";
/** 1.1.0 entries: no repo info, and failed pages cached as "no links". */
const OLD_PREFIX = "bat:links:";
const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_CONCURRENT = 4;

interface CacheEntry {
  t: number;
  d: AppData;
}

function readCache(key: string): AppData | null {
  try {
    const entry = JSON.parse(localStorage.getItem(key) ?? "") as CacheEntry;
    return Date.now() - entry.t <= CACHE_TTL_MS && Array.isArray(entry.d.links) ? entry.d : null;
  } catch {
    return null;
  }
}

/** The cache shares the site's own storage quota, so dead entries are swept out. */
export function pruneCache(): void {
  try {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith(OLD_PREFIX) || (key.startsWith(CACHE_PREFIX) && !readCache(key))) {
        localStorage.removeItem(key);
      }
    }
  } catch {
    // Storage blocked — nothing to sweep.
  }
}

const inflight = new Map<string, Promise<AppData | null>>();
const queue: Array<() => void> = [];
let running = 0;

function pump(): void {
  while (running < MAX_CONCURRENT && queue.length) {
    running++;
    queue.shift()!();
  }
}

async function fetchApp(slug: string): Promise<AppData | null> {
  try {
    const res = await fetch(`/software/${slug}/about/`, {
      headers: { RSC: "1" },
      signal: AbortSignal.timeout(20_000),
    });
    const data = res.ok ? parseAbout(await res.text()) : null;
    if (data) {
      try {
        localStorage.setItem(CACHE_PREFIX + slug, JSON.stringify({ t: Date.now(), d: data }));
      } catch {
        // Quota full or storage blocked — the fetch still worked, just not cached.
      }
    }
    return data;
  } catch {
    return null;
  }
}

/** Cached, deduplicated, concurrency-capped. Never rejects — `null` means it failed. */
export function getApp(slug: string): Promise<AppData | null> {
  const cached = readCache(CACHE_PREFIX + slug);
  if (cached) return Promise.resolve(cached);

  let promise = inflight.get(slug);
  if (!promise) {
    promise = new Promise((resolve) => {
      queue.push(() => {
        void fetchApp(slug).then((data) => {
          running--;
          inflight.delete(slug);
          resolve(data);
          pump();
        });
      });
    });
    inflight.set(slug, promise);
    pump();
  }
  return promise;
}

const TYPE_ORDER: LinkType[] = ["Official", "Source", "Appstore", "Social"];

/** "iPhone App Store" -> "iPhone", "Official Website" -> "Website". Chips stay narrow. */
function shortLabel(link: AppLink): string {
  if (link.type === "Official") return "Website";
  return (
    link.name
      .replace(/\s*(App\s*)?Store\b/i, "")
      .replace(/\s*Repository\b/i, "")
      .replace(/\s*Platform\b/i, "")
      .trim() || link.name
  );
}

function row(state = ""): HTMLElement {
  const node = document.createElement("div");
  node.className = state ? `bat-links bat-links-${state}` : "bat-links";
  return node;
}

function button(text: string, onClick: () => void): HTMLButtonElement {
  const node = document.createElement("button");
  node.type = "button";
  node.className = "bat-chip bat-chip-button";
  node.textContent = text;
  node.addEventListener("click", onClick);
  return node;
}

function chip(link: AppLink, data: AppData): HTMLAnchorElement {
  const a = document.createElement("a");
  a.className = `bat-chip bat-chip-${link.type.toLowerCase()}`;
  a.href = link.url;
  a.target = "_blank";
  a.rel = "nofollow noopener noreferrer";
  a.title = `${link.name} — ${link.url}`;
  a.textContent = shortLabel(link);

  if (data.repo && link.type === "Source" && /\/\/(www\.)?github\.com\//i.test(link.url)) {
    const { text, stale } = repoNote(data.repo, Date.now());
    const note = document.createElement("span");
    note.className = stale ? "bat-note bat-note-stale" : "bat-note";
    note.textContent = text;
    a.append(note);
    const day = new Date(data.repo.pushedAt).toISOString().slice(0, 10);
    a.title += `\nLast push ${day}${data.repo.archived ? ", repository archived" : ""}`;
  }
  return a;
}

export const pendingRow = (): HTMLElement => row("pending");

export function failedRow(retry: () => void): HTMLElement {
  const node = row("failed");
  node.append(button("Links unavailable — retry", retry));
  return node;
}

export function linkRow(data: AppData): HTMLElement {
  if (!data.links.length) {
    const node = row("empty");
    node.textContent = "No external links listed";
    return node;
  }

  const node = row();
  const sorted = data.links.toSorted(
    (a, b) => TYPE_ORDER.indexOf(a.type) - TYPE_ORDER.indexOf(b.type),
  );
  // A popular app has seven or more social accounts, which buried the useful links.
  const social = sorted.filter((l) => l.type === "Social");
  const folded = social.length > 1 ? social : [];
  for (const link of sorted) {
    if (!folded.includes(link)) node.append(chip(link, data));
  }
  if (folded.length) {
    const more = button(`+${folded.length} social`, () => {
      more.replaceWith(...folded.map((link) => chip(link, data)));
    });
    more.title = folded.map((l) => l.name).join(", ");
    node.append(more);
  }
  return node;
}
