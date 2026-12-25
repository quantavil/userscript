import { videoIdFromHref } from './parse';

/**
 * Card links open in a new tab. A plain left-click is intercepted and opens the video in a
 * new tab. Middle-click and modifier clicks keep their native behavior.
 */

const VIDEO_LINK_SELECTOR = 'a[href*="/video/"], a[href*="/videos/"]';

function hardenAnchor(a: HTMLAnchorElement): void {
  if (a.target !== '_blank') a.target = '_blank';
  const rel = (a.getAttribute('rel') || '').toLowerCase();
  if (!rel.includes('noopener')) a.setAttribute('rel', (rel ? `${rel} ` : '') + 'noopener');
}

export function hardenAnchorsIn(root: ParentNode): void {
  for (const a of root.querySelectorAll<HTMLAnchorElement>(VIDEO_LINK_SELECTOR)) {
    if (videoIdFromHref(a.getAttribute('href') || '')) hardenAnchor(a);
  }
}

interface ClickModifiers {
  button: number;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}

/** Intercept only plain left-clicks. Other clicks already open tabs natively. */
export function shouldNewTabClick(e: ClickModifiers): boolean {
  return e.button === 0 && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey;
}

/** Controls inside a card link (MARK, the site's "2 versions") keep their own click. */
const CONTROLS = 'button, [role="button"], input, select, label';
let wired = false;

/** One delegated listener for the whole document. Repeat calls are no-ops. */
export function initNewTab(scope: ParentNode = document): void {
  hardenAnchorsIn(scope);
  if (wired) return;
  wired = true;
  document.addEventListener(
    'click',
    (e) => {
      const target = e.target instanceof Element ? e.target : null;
      if (!target || target.closest(CONTROLS)) return;
      const anchor = target.closest<HTMLAnchorElement>(VIDEO_LINK_SELECTOR);
      if (!anchor || !videoIdFromHref(anchor.getAttribute('href') || '')) return;
      hardenAnchor(anchor);
      if (!shouldNewTabClick(e)) return;
      e.preventDefault();
      e.stopPropagation();
      window.open(anchor.href, '_blank', 'noopener');
    },
    true,
  );
}
