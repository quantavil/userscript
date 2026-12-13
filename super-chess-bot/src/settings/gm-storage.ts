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

function writeLocalStorage(key: string, value: string): void {
  if (typeof localStorage === 'undefined' || typeof localStorage.setItem !== 'function') return;
  localStorage.setItem(key, value);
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
  const gmGet = resolveGmGetValue();
  const gmSet = resolveGmSetValue();
  if (gmGet) {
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
  const gmSet = resolveGmSetValue();
  if (gmSet) {
    try {
      gmSet(key, value);
      scrubLocalStorage(key);
      return;
    } catch {
      // Fall back to localStorage only if GM storage write fails.
    }
  }
  writeLocalStorage(key, value);
}
