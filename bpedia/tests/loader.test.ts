import { beforeEach, describe, expect, test } from "bun:test";
import { Cache } from "../src/cache";
import { BURST, createLoader, REFILL_MS } from "../src/loader";
import { profilePage } from "./helpers";
import { storage } from "./setup";

/** A loader over a fake clock: waiting advances it instantly. */
function harness(slugs: string[], respond: (slug: string, call: number) => Response) {
  const wanted = [...slugs];
  const calls: [slug: string, at: number][] = [];
  const results = new Map<string, boolean>();
  let time = 0;

  const loader = createLoader({
    next: () => wanted[0] ?? null,
    done: (slug, profile) => {
      wanted.splice(wanted.indexOf(slug), 1);
      results.set(slug, !!profile);
    },
    blocked: () => {},
    fetchPage: async (slug) => {
      calls.push([slug, time]);
      return respond(slug, calls.length);
    },
    wait: async (ms) => void (time += ms),
    now: () => time,
  });
  return { loader, calls, results };
}

const page = () => new Response(profilePage({ Age: "30 years old" }));

beforeEach(() => storage.clear());

describe("loader", () => {
  test("bursts, then spaces requests out", async () => {
    const slugs = Array.from({ length: BURST + 2 }, (_, i) => `p${i}`);
    const { loader, calls, results } = harness(slugs, page);
    await loader.wake();
    expect(results.size).toBe(slugs.length);
    expect(calls[BURST - 1][1]).toBe(0);
    expect(calls[BURST][1]).toBe(REFILL_MS);
    expect(calls[BURST + 1][1]).toBe(2 * REFILL_MS);
  });

  test("a new page load does not get a fresh burst", async () => {
    const slugs = Array.from({ length: BURST }, (_, i) => `p${i}`);
    await harness(slugs, page).loader.wake();
    const second = harness(["next"], page);
    await second.loader.wake();
    expect(second.calls[0][1]).toBe(REFILL_MS);
  });

  test("waits out Retry-After and then tries the same profile", async () => {
    const limited = () => new Response("", { status: 429, headers: { "retry-after": "434" } });
    const { loader, calls, results } = harness(["a"], (_, n) => (n === 1 ? limited() : page()));
    await loader.wake();
    expect(Cache.getBlockedUntil()).toBe(434_000);
    expect(calls.map(([slug]) => slug)).toEqual(["a", "a"]);
    expect(calls[1][1]).toBeGreaterThanOrEqual(434_000);
    expect(results.get("a")).toBe(true);
  });

  test("honours a block recorded by another tab", async () => {
    Cache.setBlockedUntil(5000);
    const { loader, calls } = harness(["a"], page);
    await loader.wake();
    expect(calls[0][1]).toBeGreaterThanOrEqual(5000);
  });

  test("gives up on a missing page without retrying", async () => {
    const { loader, calls, results } = harness(["gone"], () => new Response("", { status: 404 }));
    await loader.wake();
    expect(calls.length).toBe(1);
    expect(results.get("gone")).toBe(false);
  });

  test("retries network errors a few times", async () => {
    const warn = console.warn;
    console.warn = () => {};
    const { loader, calls, results } = harness(["a"], () => {
      throw new Error("offline");
    });
    await loader.wake();
    console.warn = warn;
    expect(calls.length).toBe(3);
    expect(results.get("a")).toBe(false);
  });
});
