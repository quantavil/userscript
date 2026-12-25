import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { emptyState } from "./query";
import { getPresets, removePreset, savePreset } from "./storage";

const store = "ghf:presets";

beforeEach(() => {
  localStorage.clear();
});

describe("preset storage", () => {
  it("returns an empty list when the stored value is not an array", () => {
    localStorage.setItem(store, JSON.stringify({ nope: true }));
    expect(getPresets()).toEqual([]);
  });

  it("drops malformed entries but keeps valid presets", () => {
    localStorage.setItem(
      store,
      JSON.stringify([
        null,
        { id: "p1", name: "Valid", state: { ...emptyState(), and: "rust" } },
        { id: "", name: "No id" },
        { id: "p2" },
      ]),
    );
    const presets = getPresets();
    expect(presets).toHaveLength(1);
    expect(presets[0]!.name).toBe("Valid");
    expect(presets[0]!.state.and).toBe("rust");
  });

  it("adds and removes presets", () => {
    const afterAdd = savePreset("Rust", { ...emptyState(), lang: "rust" });
    expect(afterAdd).toHaveLength(1);
    expect(getPresets()[0]!.name).toBe("Rust");

    const afterRemove = removePreset(afterAdd[0]!.id);
    expect(afterRemove).toEqual([]);
    expect(getPresets()).toEqual([]);
  });

  it("overwrites a preset saved under the same name", () => {
    savePreset("Rust", { ...emptyState(), lang: "rust" });
    const presets = savePreset("rust", { ...emptyState(), lang: "go" });

    expect(presets).toHaveLength(1);
    expect(presets[0]!.state.lang).toBe("go");
  });
});

describe("GM storage", () => {
  const gm = new Map<string, unknown>();
  beforeEach(() => {
    gm.clear();
    vi.stubGlobal("GM_getValue", (key: string) => gm.get(key));
    vi.stubGlobal("GM_setValue", (key: string, value: unknown) => gm.set(key, value));
  });
  afterEach(() => vi.unstubAllGlobals());

  it("picks up localStorage presets, then keeps them in GM storage", () => {
    localStorage.setItem(store, JSON.stringify([{ id: "p1", name: "Old", state: emptyState() }]));
    expect(getPresets()).toHaveLength(1);

    savePreset("New", emptyState());
    expect(gm.get(store)).toHaveLength(2);
    removePreset("p1");
    localStorage.clear();
    expect(getPresets().map(p => p.name)).toEqual(["New"]);
  });
});
