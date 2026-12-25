import { mock } from "bun:test";
import { Window } from "happy-dom";

const window = new Window({ url: "https://www.babepedia.com" });
Object.assign(globalThis, {
  window,
  document: window.document,
  DOMParser: window.DOMParser,
});

export const storage = new Map<string, unknown>();

void mock.module("$", () => ({
  GM_getValue: (key: string, fallback?: unknown) => storage.get(key) ?? fallback,
  GM_setValue: (key: string, value: unknown) => void storage.set(key, value),
  GM_deleteValue: (key: string) => void storage.delete(key),
  GM_listValues: () => [...storage.keys()],
}));
