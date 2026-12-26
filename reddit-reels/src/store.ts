/** Small persisted flags: the userscript manager's storage, with localStorage as fallback. */

const PREFIX = '@reddit-reels/';

export function readFlag(name: string): boolean {
  const key = PREFIX + name;
  try {
    if (typeof GM_getValue === 'function') {
      const v = GM_getValue<string | null>(key, null);
      if (v !== null) return v === '1';
    }
  } catch {}
  try {
    return localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

export function writeFlag(name: string, on: boolean): void {
  const key = PREFIX + name;
  const value = on ? '1' : '0';
  try {
    if (typeof GM_setValue === 'function') GM_setValue(key, value);
  } catch {}
  try {
    localStorage.setItem(key, value);
  } catch {}
}
