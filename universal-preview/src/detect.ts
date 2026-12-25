import type { PreviewSource, SiteRule } from './types';

const HIGH_CONFIDENCE_ATTRS: readonly string[] = [
  'data-previewvideo',
  'data-preview-video',
  'data-preview-url',
  'data-preview',
  'data-mediabook',
  'data-trailer',
  'data-hover-video',
  'data-thumb-video',
  'data-video-url',
  'data-video-src',
  'data-video',
  'data-webm',
  'data-mp4',
  'data-clip',
  'preview',
  'mediabook',
  'vsrc',
];

const FALLBACK_ATTRS: readonly string[] = [
  'data-src',
  'data-lazy-src',
  'onmouseover',
  'onmouseenter',
];

export const OBSERVED_ATTR_FILTER: string[] = Array.from(
  new Set([...HIGH_CONFIDENCE_ATTRS, 'src', 'data-src', 'data-lazy-src']),
);

const SKIP_ATTRS: ReadonlySet<string> = new Set(['href', 'src', 'style', 'class']);

const HIGH_CONF_KEY_RE = /preview|mediabook|trailer|clip|webm|mp4|video|hover|vsrc/i;
const VIDEO_EXT_RE = /\.(?:mp4|webm|m4v|mov|ogv)$/i;
const VIDEO_EXT_HINT_RE = /\.(?:mp4|webm|m4v|mov|ogv)/i;
const REJECT_EXT_RE =
  /\.(?:jpe?g|png|webp|gif|avif|svg|bmp|css|m?js|html?|php|aspx?|m3u8|mpd|json|xml|ico|woff2?|ttf)$/i;
const EXTENSIONLESS_MEDIA_HINT_RE =
  /(?:preview|mediabook|trailer|mp4|webm|clip|stream|thumb|video|media|cdn)/i;
const PAGE_PATH_REJECT_RE =
  /\/(?:watch|view|embed|video\.php|profile|user|channel|search|tag|category|playlist)\b/i;
const EMBEDDED_VIDEO_URL_RE =
  /(?:https?:\/\/|\/\/|\/)[^\s"'<>\\),\]}]+?\.(?:mp4|webm|m4v|mov|ogv)(?:\?[^\s"'<>\\),\]}]*)?(?:#[^\s"'<>\\),\]}]*)?/gi;
// Whole words only: "silicon" is not an icon, and video titles in `alt` often say "channel".
const AVATAR_CLASS_RE =
  /(?:^|[^a-z])(?:avatar|icon|logo|badge|emoji|author|channel|profile|verified|userpic)(?:[^a-z]|$)/i;
const AVATAR_SRC_RE = /avatar|userpic|emoji|(?:^|[^a-z])(?:icon|logo|badge)s?(?:[^a-z]|$)/i;

const MIN_GROUP_SIZE = 2;
const MIN_SHARED_SIG_CARDS = 3;

export type DetectionMode = 'rule' | 'static' | 'structural' | 'none';

export interface FindGridResult {
  cards: HTMLElement[];
  mode: DetectionMode;
}

const CODEC_SCORE: Record<string, number> = (() => {
  const scores: Record<string, number> = { mp4: 3, webm: 3, m4v: 2, ogv: 1, mov: 1 };
  if (typeof document === 'undefined') return scores;
  const v = document.createElement('video');
  if (typeof v.canPlayType !== 'function') return scores;
  const check = (mime: string): number => {
    const res = v.canPlayType(mime);
    return res === 'probably' ? 4 : res === 'maybe' ? 2 : 0;
  };
  scores.mp4 = check('video/mp4; codecs="avc1.42E01E"') || check('video/mp4') || 2;
  scores.webm = check('video/webm; codecs="vp9"') || check('video/webm') || 2;
  scores.m4v = check('video/mp4') || 2;
  scores.ogv = check('video/ogg') || 1;
  scores.mov = check('video/quicktime') || 1;
  return scores;
})();

function unescapeUrlText(raw: string): string {
  return raw.replaceAll('\\/', '/').replace(/\\u002f/gi, '/');
}

function resolveVideoUrl(
  raw: string,
  baseUrl = 'https://example.com/',
  allowExtensionless = false,
  cardHrefs: ReadonlySet<string> | null = null,
): string | null {
  const trimmed = raw.trim();
  if (
    !trimmed ||
    /[\s"'{}<>`\\]/.test(trimmed) ||
    /^(?:javascript|data|mailto|tel):/i.test(trimmed)
  ) {
    return null;
  }
  try {
    const parsed = new URL(trimmed, baseUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    const href = parsed.href;
    if (cardHrefs?.has(href)) return null;
    const path = parsed.pathname;
    if (REJECT_EXT_RE.test(path)) return null;
    if (VIDEO_EXT_RE.test(path)) return href;
    if (
      allowExtensionless &&
      trimmed.includes('/') &&
      EXTENSIONLESS_MEDIA_HINT_RE.test(path + parsed.search) &&
      !PAGE_PATH_REJECT_RE.test(path)
    ) {
      return href;
    }
    return null;
  } catch {
    return null;
  }
}

function extractVideoUrlsFromValue(
  raw: string,
  baseUrl = 'https://example.com/',
  allowExtensionless = false,
  cardHrefs: ReadonlySet<string> | null = null,
): string[] {
  // Cheap reject: most data-* values are ids, numbers and labels, not URLs.
  if (!VIDEO_EXT_HINT_RE.test(raw) && !(allowExtensionless && raw.includes('/'))) return [];
  const out: string[] = [];
  const direct = resolveVideoUrl(raw, baseUrl, allowExtensionless, cardHrefs);
  if (direct) {
    out.push(direct);
    return out;
  }

  const unescaped = unescapeUrlText(raw);
  EMBEDDED_VIDEO_URL_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = EMBEDDED_VIDEO_URL_RE.exec(unescaped)) !== null) {
    const candidate = resolveVideoUrl(match[0], baseUrl, false, cardHrefs);
    if (candidate && !out.includes(candidate)) {
      out.push(candidate);
    }
  }
  return out;
}

/**
 * Extracts the highest-priority playable video URL from a direct URL, JSON blob
 * (with `\/` or `\u002F` escapes), or inline handler string.
 */
export function extractVideoUrlFromValue(
  raw: string,
  baseUrl = 'https://example.com/',
  isTouch = false,
): string | null {
  return pickBestVideoUrl(extractVideoUrlsFromValue(raw, baseUrl, false, null), isTouch);
}

function scoreVideoUrl(url: string, isTouch: boolean): number {
  let score = 0;
  const extMatch = url.split(/[?#]/)[0].match(/\.([a-z0-9]+)$/i);
  const ext = extMatch ? extMatch[1].toLowerCase() : '';
  score += (CODEC_SCORE[ext] ?? 1) * 10;
  if (/preview|mediabook|thumb|trailer|clip/i.test(url)) score += 6;
  if (/(?:240|360|480)p|(?<![a-z])(?:small|low|sd)(?![a-z])/i.test(url)) score += isTouch ? 6 : 2;
  if (/(?:1080|2160|4k|uhd)p?|(?<![a-z])(?:full|original|download)(?![a-z])/i.test(url)) {
    score -= isTouch ? 8 : 3;
  }
  return score;
}

function pickBestVideoUrl(urls: readonly string[], isTouch: boolean): string | null {
  if (urls.length === 0) return null;
  if (urls.length === 1) return urls[0];
  let best = urls[0];
  let bestScore = scoreVideoUrl(best, isTouch);
  for (let i = 1; i < urls.length; i++) {
    const score = scoreVideoUrl(urls[i], isTouch);
    if (score > bestScore) {
      best = urls[i];
      bestScore = score;
    }
  }
  return best;
}

function isMainPlayerVideo(video: HTMLVideoElement): boolean {
  if (video.controls) return true;
  const rect = video.getBoundingClientRect?.();
  if (
    rect &&
    typeof window !== 'undefined' &&
    rect.width > window.innerWidth * 0.65 &&
    rect.height > 260
  ) {
    return true;
  }
  return false;
}

function getVideoDirectOrLazySource(
  video: HTMLVideoElement,
  baseUrl: string,
): { ready: boolean; lazyUrl: string | null } | null {
  if (video.currentSrc || video.getAttribute('src')) return { ready: true, lazyUrl: null };
  if (video.querySelector('source[src]') !== null) return { ready: true, lazyUrl: null };

  for (const attr of ['data-src', 'data-lazy-src', 'data-video-src']) {
    const raw = video.getAttribute(attr);
    if (!raw) continue;
    const url = extractVideoUrlsFromValue(raw, baseUrl, true)[0];
    if (url) return { ready: false, lazyUrl: url };
  }
  for (const srcEl of video.querySelectorAll('source[data-src], source[data-lazy-src]')) {
    const raw = srcEl.getAttribute('data-src') || srcEl.getAttribute('data-lazy-src');
    if (!raw) continue;
    const url = extractVideoUrlsFromValue(raw, baseUrl, true)[0];
    if (url) return { ready: false, lazyUrl: url };
  }
  return null;
}

function existingVideoInCard(
  card: HTMLElement,
  baseUrl: string,
): { video: HTMLVideoElement; lazyUrl: string | null } | null {
  const videos =
    card instanceof HTMLVideoElement ? [card] : Array.from(card.querySelectorAll('video'));
  for (const video of videos) {
    if (video.dataset.upOwned === '1' || isMainPlayerVideo(video)) continue;
    const info = getVideoDirectOrLazySource(video, baseUrl);
    if (info) return { video, lazyUrl: info.lazyUrl };
  }
  return null;
}

function collectCardHrefs(card: HTMLElement, baseUrl: string): Set<string> {
  const hrefs = new Set<string>();
  const links = card.tagName === 'A' ? [card] : Array.from(card.querySelectorAll('a[href]'));
  for (const link of links) {
    const raw = link.getAttribute('href');
    if (!raw) continue;
    try {
      hrefs.add(new URL(raw, baseUrl).href);
    } catch {
      // Ignore invalid hrefs.
    }
  }
  return hrefs;
}

/**
 * Reports every clip URL carried by `el`'s attributes, `preferred` names first.
 * `hinted` is true when the attribute name itself suggests a preview clip.
 */
function scanAttributes(
  el: Element,
  baseUrl: string,
  cardHrefs: ReadonlySet<string> | null,
  preferred: readonly string[],
  found: (url: string, hinted: boolean) => void,
): void {
  const names = new Set([
    ...preferred.filter((name) => el.hasAttribute(name)),
    ...Array.from(el.attributes, (attr) => attr.name),
  ]);
  for (const name of names) {
    const value = el.getAttribute(name);
    if (!value || name.startsWith('data-up-') || SKIP_ATTRS.has(name)) continue;
    const listed = preferred.includes(name);
    const hinted = listed || HIGH_CONF_KEY_RE.test(name);
    if (!hinted && !FALLBACK_ATTRS.includes(name) && !name.startsWith('data-')) continue;
    const extensionless = listed || (hinted && !name.startsWith('onmouse'));
    for (const url of extractVideoUrlsFromValue(value, baseUrl, extensionless, cardHrefs)) {
      found(url, hinted);
    }
  }
}

/**
 * Extracts a preview clip URL (scored by codec & quality) or existing/lazy `<video>`
 * inside `card` across explicit rule attributes, high-confidence attributes, inline handlers,
 * and fallback data keys.
 */
export function extractPreviewFromCard(
  card: HTMLElement,
  baseUrl = typeof window !== 'undefined' ? window.location.href : 'https://example.com/',
  rule: SiteRule | null = null,
  isTouch = false,
): PreviewSource | null {
  const existing = existingVideoInCard(card, baseUrl);
  if (existing) {
    return { kind: 'existing', video: existing.video, lazyUrl: existing.lazyUrl };
  }

  const cardHrefs = collectCardHrefs(card, baseUrl);
  const preferred = rule?.previewAttrs ?? HIGH_CONFIDENCE_ATTRS;
  const high = new Set<string>();
  const low = new Set<string>();

  for (const el of [card, ...Array.from(card.querySelectorAll('*'))]) {
    if (!(el instanceof HTMLElement) || el.dataset.upOwned === '1') continue;
    scanAttributes(el, baseUrl, cardHrefs, preferred, (url, hinted) => {
      (hinted ? high : low).add(url);
    });
  }

  const best = pickBestVideoUrl(Array.from(high.size ? high : low), isTouch);
  return best ? { kind: 'url', url: best } : null;
}

function isLikelyAvatarOrIcon(el: HTMLElement, rect?: DOMRect): boolean {
  const cls = typeof el.className === 'string' ? el.className : '';
  if (AVATAR_CLASS_RE.test(cls) || AVATAR_SRC_RE.test(el.getAttribute('src') ?? '')) return true;
  if (rect && rect.width > 0 && rect.height > 0 && rect.width <= 68 && rect.height <= 68) {
    const ratio = rect.width / rect.height;
    if (ratio >= 0.8 && ratio <= 1.25) return true;
  }
  const attrW = Number(el.getAttribute('width')) || 0;
  const attrH = Number(el.getAttribute('height')) || 0;
  if (attrW > 0 && attrH > 0 && attrW <= 68 && attrH <= 68) {
    const ratio = attrW / attrH;
    if (ratio >= 0.8 && ratio <= 1.25) return true;
  }
  return false;
}

function mediaAreaScore(el: HTMLElement): number {
  const rect = el.getBoundingClientRect?.();
  const avatarPenalty = isLikelyAvatarOrIcon(el, rect) ? 0.01 : 1;
  if (rect && rect.width > 0 && rect.height > 0) {
    const ratio = rect.width / rect.height;
    const videoShapeBonus =
      (ratio >= 1.2 && ratio <= 2.3) || (ratio >= 0.45 && ratio <= 0.7) ? 1.3 : 1;
    return rect.width * rect.height * avatarPenalty * videoShapeBonus;
  }
  const w = Number(el.getAttribute('width')) || 0;
  const h = Number(el.getAttribute('height')) || 0;
  if (w > 0 && h > 0) return w * h * avatarPenalty;
  // Unloaded main thumbnail outranks a tiny loaded avatar.
  return (el.tagName === 'VIDEO' ? 50_000 : 40_000) * avatarPenalty;
}

/** Finds the largest non-avatar `<img>` or host `<video>` inside `card`. */
export function primaryMediaInCard(card: HTMLElement): HTMLElement | null {
  const media = Array.from(card.querySelectorAll<HTMLElement>('img, video')).filter(
    (m) => m.dataset.upOwned !== '1',
  );
  if (media.length === 0) return null;
  let best = media[0];
  let bestScore = mediaAreaScore(best);
  for (let i = 1; i < media.length; i++) {
    const score = mediaAreaScore(media[i]);
    if (score > bestScore) {
      best = media[i];
      bestScore = score;
    }
  }
  return best;
}

/**
 * Chooses the tightest visual thumbnail box inside `card` around its primary
 * image/video (avoiding `<picture>` and card titles) via bounding-box hugging.
 */
export function findPreviewWrap(card: HTMLElement, rule: SiteRule | null = null): HTMLElement {
  if (rule?.wrapSelector) {
    for (const sel of rule.wrapSelector.split(',')) {
      const trimmed = sel.trim();
      if (!trimmed) continue;
      try {
        if (card.matches(trimmed)) return card;
        const hit = card.querySelector<HTMLElement>(trimmed);
        if (hit) return hit;
      } catch {
        // Ignore invalid override selector and fall back to general detection.
      }
    }
  }

  const media = primaryMediaInCard(card);
  if (!media) return card;

  const mediaRect = media.getBoundingClientRect?.();
  const hasMediaBox = Boolean(mediaRect && mediaRect.width > 40 && mediaRect.height > 40);
  let bestWrap: HTMLElement | null = null;
  let cur: HTMLElement | null = media.parentElement;

  while (cur && cur !== card) {
    const tag = cur.tagName;
    if (tag !== 'PICTURE' && (tag === 'A' || tag === 'DIV' || tag === 'FIGURE' || tag === 'SPAN')) {
      const hasHeading = cur.querySelector('h1, h2, h3, h4, h5, h6, p') !== null;
      if (!hasHeading) {
        if (hasMediaBox && mediaRect) {
          const curRect = cur.getBoundingClientRect?.();
          const fitsMedia = Boolean(
            curRect &&
            curRect.width > 0 &&
            curRect.height > 0 &&
            curRect.width <= mediaRect.width * 1.15 &&
            curRect.height <= mediaRect.height * 1.15,
          );
          if (fitsMedia) {
            bestWrap = cur;
          } else if (bestWrap) {
            break;
          }
        } else {
          const textLen = (cur.textContent || '').trim().length;
          if (textLen <= 24) {
            bestWrap = cur;
            break;
          }
        }
      }
    }
    cur = cur.parentElement;
  }

  if (bestWrap) return bestWrap;
  const fallbackBox =
    media.parentElement?.tagName === 'PICTURE'
      ? media.parentElement.parentElement
      : media.closest<HTMLElement>('a, div, figure');
  if (fallbackBox && fallbackBox.tagName !== 'PICTURE' && card.contains(fallbackBox)) {
    return fallbackBox;
  }
  return card;
}

function removeNestedCards(cards: HTMLElement[]): HTMLElement[] {
  const set = new Set(cards);
  return cards.filter((card) => {
    let p = card.parentElement;
    while (p) {
      if (set.has(p)) return false;
      p = p.parentElement;
    }
    return true;
  });
}

function inIgnoredChrome(el: HTMLElement): boolean {
  const chrome = el.closest('header, nav, footer');
  // A <header>/<footer> inside a card belongs to that card, not to the page.
  return chrome !== null && chrome.closest('article, li') === null;
}

function looksLikeMediaCard(el: HTMLElement): boolean {
  if (el.tagName === 'VIDEO') return true;
  return (
    el.querySelector('img, video') !== null ||
    el.tagName === 'A' ||
    el.querySelector('a[href]') !== null
  );
}

function elementSignature(el: HTMLElement): string {
  const firstClass = Array.from(el.classList).find((c) => !c.startsWith('up-'));
  return firstClass ? `${el.tagName}.${firstClass}` : el.tagName;
}

function isPreviewDataEl(el: Element, baseUrl: string): boolean {
  if (!(el instanceof HTMLElement) || el.dataset.upOwned === '1') return false;
  if (el.tagName === 'VIDEO') {
    return (
      !isMainPlayerVideo(el as HTMLVideoElement) &&
      getVideoDirectOrLazySource(el as HTMLVideoElement, baseUrl) !== null
    );
  }
  let has = false;
  scanAttributes(el, baseUrl, null, HIGH_CONFIDENCE_ATTRS, () => {
    has = true;
  });
  return has;
}

/** Thumbnail-shaped `<img>` inside `<a href>`, repeated at least three times. */
function findStructuralCards(root: ParentNode): HTMLElement[] {
  const thumbImgs: HTMLImageElement[] = [];
  const imgCount = new WeakMap<HTMLElement, number>();
  for (const img of Array.from(root.querySelectorAll<HTMLImageElement>('img'))) {
    if (inIgnoredChrome(img)) continue;
    const rect = img.getBoundingClientRect?.();
    if (isLikelyAvatarOrIcon(img, rect)) continue;
    if (rect && rect.width > 0 && (rect.width < 110 || rect.height < 65)) continue;
    const attrW = Number(img.getAttribute('width')) || 0;
    const attrH = Number(img.getAttribute('height')) || 0;
    if (attrW > 0 && attrH > 0 && (attrW < 110 || attrH < 65)) continue;
    if (!img.closest('a[href]')) continue;
    thumbImgs.push(img);
    let p: HTMLElement | null = img;
    while (p && p.tagName !== 'BODY' && p.tagName !== 'HTML') {
      imgCount.set(p, (imgCount.get(p) ?? 0) + 1);
      p = p.parentElement;
    }
  }

  const structuralBuckets = new Map<string, HTMLElement[]>();
  for (const img of thumbImgs) {
    let cur = img.parentElement;
    while (cur && cur.tagName !== 'BODY' && cur.tagName !== 'HTML') {
      if (imgCount.get(cur) !== 1) break;
      const sig = elementSignature(cur);
      let list = structuralBuckets.get(sig);
      if (!list) {
        list = [];
        structuralBuckets.set(sig, list);
      }
      if (!list.includes(cur)) list.push(cur);
      cur = cur.parentElement;
    }
  }

  const structuralCandidates: HTMLElement[] = [];
  for (const list of structuralBuckets.values()) {
    if (list.length >= MIN_SHARED_SIG_CARDS) {
      structuralCandidates.push(...list);
    }
  }
  return structuralCandidates;
}

/**
 * Finds repeating grid cards in O(N) using bottom-up `WeakMap` ancestor counting:
 * first via explicit rule override, then static preview-bearing cards (`>= 2` siblings or `>= 3`
 * signature matches), and finally a structural `<img>`-inside-`<a[href]>` fallback for
 * hover-injected grids. `includeStructural` adds that pass to static hits too, for hover
 * sites where only the already-hovered cards carry a `<video>`.
 */
export function findGridCards(
  root: ParentNode,
  baseUrl = typeof window !== 'undefined' ? window.location.href : 'https://example.com/',
  rule: SiteRule | null = null,
  includeStructural = false,
): FindGridResult {
  if (rule?.cardSelector) {
    try {
      const matched = removeNestedCards(
        Array.from(root.querySelectorAll<HTMLElement>(rule.cardSelector)),
      );
      if (matched.length > 0) return { cards: matched, mode: 'rule' };
    } catch {
      // Fall back to general grid detection on invalid override selector.
    }
  }

  // Pass 1: Find all preview-bearing nodes and count descendants per ancestor in O(N).
  const previewNodes: HTMLElement[] = [];
  const previewCount = new WeakMap<HTMLElement, number>();
  for (const node of Array.from(root.querySelectorAll<HTMLElement>('*'))) {
    if (inIgnoredChrome(node) || !isPreviewDataEl(node, baseUrl)) continue;
    previewNodes.push(node);
    let p: HTMLElement | null = node;
    while (p && p.tagName !== 'BODY' && p.tagName !== 'HTML') {
      previewCount.set(p, (previewCount.get(p) ?? 0) + 1);
      p = p.parentElement;
    }
  }

  // Pass 2: Group single-scope media cards in O(N).
  let staticCards: HTMLElement[] = [];
  if (previewNodes.length > 0) {
    const candidates = new Set<HTMLElement>();
    const sigBuckets = new Map<string, HTMLElement[]>();
    const parentTagCounts = new Map<HTMLElement, Map<string, HTMLElement[]>>();

    for (const node of previewNodes) {
      let cur: HTMLElement | null = node;
      while (cur && cur.tagName !== 'BODY' && cur.tagName !== 'HTML') {
        if (previewCount.get(cur) !== 1) break;
        if (looksLikeMediaCard(cur)) {
          const sig = elementSignature(cur);
          let sigList = sigBuckets.get(sig);
          if (!sigList) {
            sigList = [];
            sigBuckets.set(sig, sigList);
          }
          if (!sigList.includes(cur)) sigList.push(cur);

          const parent = cur.parentElement;
          if (parent && parent.tagName !== 'BODY' && parent.tagName !== 'HTML') {
            let tagMap = parentTagCounts.get(parent);
            if (!tagMap) {
              tagMap = new Map();
              parentTagCounts.set(parent, tagMap);
            }
            let group = tagMap.get(cur.tagName);
            if (!group) {
              group = [];
              tagMap.set(cur.tagName, group);
            }
            if (!group.includes(cur)) group.push(cur);
          }
        }
        cur = cur.parentElement;
      }
    }

    for (const tagMap of parentTagCounts.values()) {
      for (const group of tagMap.values()) {
        if (group.length >= MIN_GROUP_SIZE) {
          for (const el of group) candidates.add(el);
        }
      }
    }
    for (const list of sigBuckets.values()) {
      if (list.length >= MIN_SHARED_SIG_CARDS) {
        for (const el of list) candidates.add(el);
      }
    }

    staticCards = removeNestedCards(Array.from(candidates));
  }
  if (staticCards.length > 0 && !includeStructural) return { cards: staticCards, mode: 'static' };

  // Pass 3: Structural fallback for hover-injected grids with no static preview URLs.
  const cards = removeNestedCards(
    Array.from(new Set([...staticCards, ...findStructuralCards(root)])),
  );
  const mode = staticCards.length > 0 ? 'static' : cards.length > 0 ? 'structural' : 'none';
  return { cards, mode };
}

/** Collects up to 12 sample `data-*` key names from cards for debug reports. */
export function sampleCardDataKeys(cards: readonly HTMLElement[]): string[] {
  const keys = new Set<string>();
  for (const card of cards.slice(0, 2)) {
    for (const el of [card, ...Array.from(card.querySelectorAll('*'))]) {
      if (!(el instanceof HTMLElement)) continue;
      for (const k of Object.keys(el.dataset)) {
        if (!k.startsWith('up')) keys.add(`data-${k}`);
      }
    }
  }
  return Array.from(keys).slice(0, 12);
}
