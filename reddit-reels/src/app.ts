/**
 * App lifecycle: FAB on feed routes → reel overlay; Back button closes it;
 * comments open Reddit's post page in a new tab, so the reel never moves.
 */

import { isReelRoute, watchRoute } from './core/route';
import { FeedSource } from './feed/source';
import type { Post } from './feed/types';
import { startDeclutter } from './page/declutter';
import { Reel } from './reel/reel';
import { postUrl } from './reel/slide';
import { createFab, flashFab } from './ui/fab';

const PAGE_CSS = `
html.rr-open { overflow: hidden !important; }
html.rr-open body, html.rr-open #rr-fab-host { display: none !important; }
`;

let reel: Reel | null = null;
let source: FeedSource | null = null;
let fab: HTMLElement | null = null;
let savedRestoration: ScrollRestoration = 'auto';
let savedScrollY = 0;

function feedName(path: string): string {
  const p = path.replace(/\/+$/, '');
  const sub = p.match(/^\/r\/([^/]+)/);
  if (sub) return `r/${sub[1]}`;
  const multi = p.match(/^\/(?:user|u)\/[^/]+\/m\/([^/]+)/);
  if (multi) return `m/${multi[1]}`;
  const user = p.match(/^\/(?:user|u)\/([^/]+)/);
  if (user) return `u/${user[1]}`;
  return 'Home';
}

/** The post the user was looking at in Reddit's list. */
function nearestPostIndex(posts: Post[]): number {
  const mid = window.innerHeight / 2;
  let best = 0;
  let bestDist = Infinity;
  posts.forEach((p, i) => {
    if (!p.el?.isConnected) return;
    const r = p.el.getBoundingClientRect();
    if (r.height === 0) return;
    const d = Math.abs(r.top + r.height / 2 - mid);
    if (d < bestDist) {
      bestDist = d;
      best = i;
    }
  });
  return best;
}

function pausePageMedia(): void {
  const walk = (root: ParentNode) => {
    root.querySelectorAll('video').forEach((v) => {
      try {
        v.pause();
      } catch {}
    });
    root.querySelectorAll('*').forEach((el) => {
      if ((el as HTMLElement).shadowRoot) walk((el as HTMLElement).shadowRoot as ShadowRoot);
    });
  };
  walk(document);
}

function openReel(): void {
  if (reel) return;
  // A fresh source each time: the posts in Reddit's page are the truth, and a
  // sort or filter change reuses the pathname.
  const feed = new FeedSource();
  feed.scan();
  if (!feed.posts.length) {
    flashFab(fab, 'No posts here yet');
    return;
  }
  feed.observe();
  source = feed;

  const start = nearestPostIndex(feed.posts);
  savedScrollY = window.scrollY;

  pausePageMedia();
  // We put the list back ourselves on close; the browser's restore would fight it.
  savedRestoration = history.scrollRestoration;
  history.scrollRestoration = 'manual';
  document.documentElement.classList.add('rr-open');
  history.pushState({ ...history.state, rrReel: true, rrReader: false }, '');
  reel = new Reel({
    source: feed,
    feedName: feedName(location.pathname),
    onClose: () => closeReel('button'),
    onOpenComments: openComments,
  });
  reel.open(start);
}

/** back: our entry is already popped. navigate: Reddit moved on; leave its page alone. */
function closeReel(reason: 'button' | 'back' | 'navigate'): void {
  if (!reel) return;
  const last = reel.lastPost;
  const entries = reel.readerInHistory ? 2 : 1;
  reel.close();
  reel = null;
  source?.dispose();
  source = null;
  document.documentElement.classList.remove('rr-open');
  if (reason === 'navigate') {
    history.scrollRestoration = savedRestoration;
    return;
  }
  if (reason === 'button' && history.state?.rrReel) history.go(-entries);
  // Land on the post you were watching in Reddit's list (after Back settles).
  const land = () => {
    if (reel) return;
    if (last?.el?.isConnected) last.el.scrollIntoView({ block: 'center' });
    else window.scrollTo(0, savedScrollY);
  };
  land();
  requestAnimationFrame(land);
  setTimeout(() => {
    land();
    if (!reel) history.scrollRestoration = savedRestoration;
  }, 120);
  fab?.shadowRoot?.querySelector('button')?.focus({ preventScroll: true });
}

/**
 * Comments always open in a new tab (phones too): the reel keeps its place and
 * playback state, and nothing has to be restored when you come back.
 */
function openComments(post: Post): void {
  window.open(postUrl(post), '_blank', 'noopener');
}

function syncFab(): void {
  const show = isReelRoute(location.pathname);
  if (show && !fab) {
    fab = createFab(() => openReel());
    document.documentElement.appendChild(fab);
  } else if (!show && fab) {
    fab.remove();
    fab = null;
  }
}

export function init(): void {
  if (window.top !== window.self) return;
  const style = document.createElement('style');
  style.textContent = PAGE_CSS;
  (document.head || document.documentElement).appendChild(style);
  startDeclutter();

  syncFab();
  watchRoute(() => {
    // Reddit navigated (sub link, post, sort tab): the reel belongs to the old feed.
    closeReel('navigate');
    syncFab();
  });
  window.addEventListener('popstate', () => {
    if (!history.state?.rrReel) closeReel('back');
  });
}
