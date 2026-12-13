/**
 * Userscript-isolated persistence (`GM_getValue` / `GM_setValue`), falling back to `localStorage`
 * only in environments without Tampermonkey/Violentmonkey storage grants (such as unit tests).
 * Migrates any pre-existing page `localStorage` entry once and removes it so the host page
 * cannot inspect userscript keys.
 */

type GmGetValueFn = (key: string, defaultValue?: unknown) => unknown;
type GmSetValueFn = (key: string, value: unknown) => void;

function resolveGmGetValue(): GmGetValueFn | null {
  if (typeof GM_getValue === 'function') return GM_getValue as GmGetValueFn;
  if (typeof globalThis !== 'undefined') {
    const candidate = (globalThis as { GM_getValue?: unknown }).GM_getValue;
    if (typeof candidate === 'function') return candidate as GmGetValueFn;
  }
  return null;
}

function resolveGmSetValue(): GmSetValueFn | null {
  if (typeof GM_setValue === 'function') return GM_setValue as GmSetValueFn;
  if (typeof globalThis !== 'undefined') {
    const candidate = (globalThis as { GM_setValue?: unknown }).GM_setValue;
    if (typeof candidate === 'function') return candidate as GmSetValueFn;
  }
  return null;
}

function readLocalStorage(key: string): string | null {
  try {
    if (typeof localStorage === 'undefined' || typeof localStorage.getItem !== 'function') return null;
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeLocalStorage(key: string, value: string): boolean {
  try {
    if (typeof localStorage === 'undefined' || typeof localStorage.setItem !== 'function') return false;
    localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

/**
 * GM storage is used only as a getter/setter pair. A setter-only environment would
 * otherwise write values no reader can see (while scrubbing the readable local key),
 * and a getter-only one would read a store writes never reach.
 */
function resolveGmPair(): { getValue: GmGetValueFn; setValue: GmSetValueFn } | null {
  const getValue = resolveGmGetValue();
  const setValue = resolveGmSetValue();
  return getValue && setValue ? { getValue, setValue } : null;
}

function scrubLocalStorage(key: string): void {
  try {
    if (typeof localStorage !== 'undefined' && typeof localStorage.removeItem === 'function') {
      localStorage.removeItem(key);
    }
  } catch {
    // Host pages can block or trap storage access; scrubbing is best-effort.
  }
}

export function readPersistentValue(key: string): string | null {
  const gm = resolveGmPair();
  if (gm) {
    const { getValue: gmGet, setValue: gmSet } = gm;
    try {
      const gmValue = gmGet(key, null);
      if (typeof gmValue === 'string') {
        scrubLocalStorage(key);
        return gmValue;
      }
      if (gmValue !== null && gmValue !== undefined) {
        scrubLocalStorage(key);
        return String(gmValue);
      }
    } catch {
      // Fall through to legacy check if GM storage throws.
    }
    const legacy = readLocalStorage(key);
    if (legacy !== null && gmSet) {
      try {
        gmSet(key, legacy);
        scrubLocalStorage(key);
      } catch {
        // Keep returning migrated value even if GM write fails.
      }
    }
    return legacy;
  }
  return readLocalStorage(key);
}

export function writePersistentValue(key: string, value: string): void {
  const gm = resolveGmPair();
  if (gm) {
    // A failed GM write propagates instead of falling back to localStorage: the next
    // GM read would prefer the stale GM value and scrub the newer local one, silently
    // reverting the preference. Callers (Settings.save) log the failure; a later save retries.
    gm.setValue(key, value);
    scrubLocalStorage(key);
    return;
  }
  if (!writeLocalStorage(key, value)) {
    throw new Error(`Failed to persist preference "${key}"`);
  }
}
