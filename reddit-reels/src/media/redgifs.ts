/**
 * RedGifs without the RedGifs iframe.
 *
 * Measured on live reddit.com:
 * - Reddit's CSP has no redgifs host in connect-src or media-src, so the page
 *   itself can neither call api.redgifs.com nor stream media.redgifs.com.
 * - media.redgifs.com answers 403 when the Referer is reddit.com (hotlink guard).
 * So requests go through the userscript manager (GM_xmlhttpRequest: outside the
 * page CSP, no Reddit Referer) and the video plays from a blob: URL, which the
 * CSP allows. Plain fetch is the fallback (tests, managers without the grant).
 */

interface Res {
  status: number;
  json: () => Promise<any>;
  blob: () => Promise<Blob>;
}

/** GM_xmlhttpRequest when available, fetch otherwise. */
function request(
  url: string,
  opts: { headers?: Record<string, string>; as: 'json' | 'blob'; signal?: AbortSignal },
): Promise<Res> {
  if (typeof GM_xmlhttpRequest === 'function') {
    return new Promise((resolve, reject) => {
      const handle = GM_xmlhttpRequest({
        method: 'GET',
        url,
        headers: opts.headers,
        responseType: opts.as,
        anonymous: true,
        timeout: 60000,
        onload: (r: any) =>
          resolve({
            status: r.status,
            json: async () =>
              typeof r.response === 'object' && r.response ? r.response : JSON.parse(r.responseText || 'null'),
            blob: async () => r.response as Blob,
          }),
        onerror: () => reject(new Error('network')),
        ontimeout: () => reject(new Error('timeout')),
        onabort: () => reject(new Error('aborted')),
      });
      opts.signal?.addEventListener('abort', () => {
        handle?.abort?.();
        reject(new Error('aborted'));
      });
    });
  }
  return fetch(url, {
    headers: opts.headers,
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    mode: 'cors',
    signal: opts.signal,
  }).then((r) => ({ status: r.status, json: () => r.json(), blob: () => r.blob() }));
}

export interface RedgifsInfo {
  hd: string;
  sd: string;
  poster: string;
  /** Seconds; 0 when the API does not say. */
  duration: number;
}

const API = 'https://api.redgifs.com/v2';
const TOKEN_KEY = '@reddit-reels/redgifs-token';
const BLOB_CACHE_SIZE = 4;
/** HD runs up to ~1 MB per second of video, and all of it downloads before playback. */
const HD_MAX_SECONDS = 15;

let token: { value: string; exp: number } | null = null;
let tokenRequest: Promise<string> | null = null;
const infoCache = new Map<string, Promise<RedgifsInfo>>();

interface Download {
  url: Promise<string>;
  owner: string;
  done: boolean;
  abort: AbortController;
}
const blobCache = new Map<string, Download>();

function readStoredToken(): void {
  if (token) return;
  try {
    const raw = sessionStorage.getItem(TOKEN_KEY);
    if (raw) {
      const t = JSON.parse(raw);
      if (t && typeof t.value === 'string' && t.exp > Date.now()) token = t;
    }
  } catch {}
}

function tokenExpiry(jwt: string): number {
  try {
    const payload = JSON.parse(atob(jwt.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    if (typeof payload.exp === 'number') return payload.exp * 1000 - 60_000;
  } catch {}
  return Date.now() + 60 * 60 * 1000;
}

async function getToken(force = false): Promise<string> {
  if (!force) {
    readStoredToken();
    if (token && token.exp > Date.now()) return token.value;
  }
  if (tokenRequest) return tokenRequest;
  tokenRequest = (async () => {
    const res = await request(`${API}/auth/temporary`, { as: 'json' });
    if (res.status !== 200) throw new Error(`redgifs token ${res.status}`);
    const value = (await res.json())?.token;
    if (typeof value !== 'string') throw new Error('redgifs token missing');
    token = { value, exp: tokenExpiry(value) };
    try {
      sessionStorage.setItem(TOKEN_KEY, JSON.stringify(token));
    } catch {}
    return value;
  })().finally(() => {
    tokenRequest = null;
  });
  return tokenRequest;
}

async function requestGif(id: string, attempt = 0): Promise<RedgifsInfo> {
  const auth = await getToken(attempt > 0);
  const res = await request(`${API}/gifs/${encodeURIComponent(id)}`, {
    as: 'json',
    headers: { Authorization: `Bearer ${auth}` },
  });
  // Tokens are bound to the requesting device; a stale/foreign one gets 401.
  if ((res.status === 401 || res.status === 403) && attempt < 2) return requestGif(id, attempt + 1);
  if (res.status !== 200) throw new Error(`redgifs gif ${res.status}`);
  const gif = (await res.json())?.gif;
  if (!gif?.urls) throw new Error('redgifs gif missing');
  return {
    hd: gif.urls.hd || gif.urls.sd || '',
    sd: gif.urls.sd || gif.urls.hd || '',
    poster: gif.urls.poster || gif.urls.thumbnail || '',
    duration: Number(gif.duration) || 0,
  };
}

export function getRedgifs(id: string): Promise<RedgifsInfo> {
  let p = infoCache.get(id);
  if (!p) {
    p = requestGif(id);
    p.catch(() => infoCache.delete(id));
    infoCache.set(id, p);
  }
  return p;
}

function drop(key: string): void {
  const d = blobCache.get(key);
  if (!d) return;
  blobCache.delete(key);
  if (!d.done) d.abort.abort();
  d.url.then((b) => URL.revokeObjectURL(b)).catch(() => {});
}

/**
 * Download a media.redgifs.com file without a Reddit Referer and return a blob:
 * URL (LRU cached). `owner` is the gif id, used to cancel downloads for slides
 * the user has already swiped past.
 */
export function redgifsBlobUrl(url: string, owner = ''): Promise<string> {
  const cached = blobCache.get(url);
  if (cached) {
    blobCache.delete(url);
    blobCache.set(url, cached);
    return cached.url;
  }
  const abort = new AbortController();
  const entry: Download = { owner, abort, done: false, url: Promise.resolve('') };
  entry.url = (async () => {
    const res = await request(url, { as: 'blob', signal: abort.signal });
    if (res.status !== 200) throw new Error(`redgifs media ${res.status}`);
    const blob = await res.blob();
    // Some managers hand back an untyped blob; <video> wants video/mp4.
    const typed = blob.type ? blob : new Blob([blob], { type: 'video/mp4' });
    entry.done = true;
    return URL.createObjectURL(typed);
  })();
  entry.url.catch(() => {
    if (blobCache.get(url) === entry) blobCache.delete(url);
  });
  blobCache.set(url, entry);
  while (blobCache.size > BLOB_CACHE_SIZE) drop(blobCache.keys().next().value as string);
  return entry.url;
}

/** Cancel unfinished downloads for every gif not in `keep` (they compete with the one on screen). */
export function cancelRedgifsExcept(keep: Array<string | undefined>): void {
  for (const [url, d] of blobCache) if (!d.done && !keep.includes(d.owner)) drop(url);
}

/** Reel closed: stop downloads and free every cached video. */
export function clearRedgifsCache(): void {
  for (const url of blobCache.keys()) drop(url);
}

/** Phones, and long clips anywhere, get the much lighter "-mobile" rendition. */
export function pickRedgifsUrl(info: RedgifsInfo, mobile: boolean): string {
  return mobile || info.duration > HD_MAX_SECONDS ? info.sd || info.hd : info.hd || info.sd;
}
