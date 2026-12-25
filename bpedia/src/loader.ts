import { Cache } from "./cache";
import { isBlockPage, parseProfile } from "./parser";
import type { Profile } from "./types";

/**
 * Babepedia rate-limits an IP that asks for pages too quickly and then refuses
 * it for minutes, the user's own browsing included. So: one request at a time,
 * a small burst for the first screen, then a steady trickle.
 */
export const BURST = 8;
export const REFILL_MS = 2000;
const BLOCK_MS = 10 * 60_000;
const BUSY_MS = 60_000;
const ATTEMPTS = 3;

export interface LoaderOptions {
  /** The slug to fetch now, or null when nothing is wanted. */
  next: () => string | null;
  done: (slug: string, profile: Profile | null) => void;
  /** Called when the site starts refusing requests. */
  blocked: () => void;
  fetchPage?: (slug: string) => Promise<Response>;
  wait?: (ms: number) => Promise<unknown>;
  now?: () => number;
}

export function createLoader({
  next,
  done,
  blocked,
  fetchPage = (slug) => fetch(`/babe/${slug}`, { signal: AbortSignal.timeout(30_000) }),
  wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  now = Date.now,
}: LoaderOptions) {
  const failures = new Map<string, number>();
  let running = false;

  async function takeToken(): Promise<void> {
    for (;;) {
      const budget = Cache.getBudget() ?? { tokens: BURST, at: now() };
      const elapsed = Math.max(0, now() - budget.at);
      const tokens = Math.min(BURST, budget.tokens + elapsed / REFILL_MS);
      if (tokens >= 1) return Cache.setBudget({ tokens: tokens - 1, at: now() });
      await wait(Math.ceil((1 - tokens) * REFILL_MS));
    }
  }

  async function load(slug: string): Promise<void> {
    try {
      const response = await fetchPage(slug);
      const html = await response.text();
      if ([403, 429, 503].includes(response.status) || isBlockPage(html)) {
        const retryAfter = Number(response.headers.get("retry-after")) * 1000;
        const fallback = response.status === 503 ? BUSY_MS : BLOCK_MS;
        const until = now() + (retryAfter > 0 ? retryAfter : fallback);
        Cache.setBlockedUntil(until);
        // Start again from an empty allowance rather than another burst.
        Cache.setBudget({ tokens: 0, at: until });
        blocked();
        return;
      }
      const doc = response.ok ? new DOMParser().parseFromString(html, "text/html") : null;
      done(slug, doc && parseProfile(doc, now()));
    } catch (error) {
      const failed = (failures.get(slug) ?? 0) + 1;
      failures.set(slug, failed);
      console.warn(`[bpedia] Could not load ${slug}:`, error);
      if (failed >= ATTEMPTS) done(slug, null);
      else await wait(REFILL_MS * failed);
    }
  }

  return {
    /** Starts working if idle. Safe to call as often as needed. */
    async wake(): Promise<void> {
      if (running) return;
      running = true;
      try {
        while (next()) {
          const pause = Cache.getBlockedUntil() - now();
          if (pause > 0) {
            blocked();
            await wait(pause);
            continue;
          }
          await takeToken();
          // Scrolling or a filter change may have moved the target while waiting.
          const slug = next();
          if (slug) await load(slug);
        }
      } finally {
        running = false;
      }
    },
  };
}
