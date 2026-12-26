/** Small helpers shared by the page scripts and the extension. */
export const abortError = () => new DOMException('Aborted', 'AbortError');
export const isAbort = (e: unknown): boolean => e instanceof DOMException && e.name === 'AbortError';

/** Resolves a page URL against `location.href`, returning null if malformed. */
export function parseUrl(raw: string): URL | null {
  try {
    return new URL(raw, location.href);
  } catch {
    return null;
  }
}

export function toBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
