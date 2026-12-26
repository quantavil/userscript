/**
 * Feed source: the posts Reddit rendered, plus more pages fetched through the
 * same HTML endpoint Reddit's own feed uses (`faceplate-partial[slot=load-after]`,
 * e.g. /svc/shreddit/community-more-posts/...?after=). Fetched posts are inserted
 * into Reddit's real feed, so they are live elements (native voting works) and
 * Reddit's own pagination continues from the same cursor.
 */

import { extractPost } from './extract';
import type { Post } from './types';

const LOAD_AFTER = 'faceplate-partial[slot="load-after"]';

export function findLoadAfter(root: ParentNode): Element | null {
  const slotted = root.querySelector(LOAD_AFTER);
  if (slotted) return slotted;
  for (const p of Array.from(root.querySelectorAll('faceplate-partial'))) {
    const src = p.getAttribute('src') || '';
    if (/[?&]after=/.test(src) && /more-posts|\/feeds\//.test(src)) return p;
  }
  return null;
}

const FETCH_TIMEOUT_MS = 15_000;
/** Pages of only ads or repeats to skip through in one load. */
const MAX_EMPTY_PAGES = 3;
const RETRY_AFTER_MS = 5_000;

export class FeedSource {
  readonly posts: Post[] = [];
  /** The last page request failed; `loadMore(true)` retries at once. */
  failed = false;
  private failedAt = 0;
  private byId = new Map<string, Post>();
  private loading: Promise<number> | null = null;
  private disposed = false;
  private exhausted = false;
  private observer: MutationObserver | null = null;
  private scanTimer: ReturnType<typeof setTimeout> | null = null;
  private listeners = new Set<(added: Post[]) => void>();

  onAdded(cb: (added: Post[]) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  /** Pick up every post currently in Reddit's page (feed order). */
  scan(): Post[] {
    const added: Post[] = [];
    document.querySelectorAll<HTMLElement>('shreddit-post').forEach((el) => {
      if (el.closest('shreddit-ad-post') || el.hasAttribute('promoted')) return;
      const known = this.byId.get(el.id);
      if (known) {
        // Reddit may re-render a post; keep the live element for voting.
        if (known.el !== el) known.el = el;
        return;
      }
      const post = extractPost(el);
      if (!post) return;
      this.byId.set(post.id, post);
      this.posts.push(post);
      added.push(post);
    });
    if (added.length) for (const cb of this.listeners) cb(added);
    return added;
  }

  get hasMore(): boolean {
    return !this.exhausted && !!findLoadAfter(document);
  }

  get busy(): boolean {
    return !!this.loading;
  }

  /** Fetch the next page; resolves to the number of new posts. */
  loadMore(force = false): Promise<number> {
    if (this.loading) return this.loading;
    if (this.failed && !force && Date.now() - this.failedAt < RETRY_AFTER_MS) return Promise.resolve(0);
    this.failed = false;
    this.loading = this.fetchPages().finally(() => {
      this.loading = null;
    });
    return this.loading;
  }

  private async fetchPages(): Promise<number> {
    let added = 0;
    for (let i = 0; i < MAX_EMPTY_PAGES && !added && !this.disposed && this.hasMore; i++) {
      added = await this.fetchNext();
      if (this.failed) break;
    }
    return added;
  }

  private async fetchNext(): Promise<number> {
    const partial = findLoadAfter(document);
    const src = partial?.getAttribute('src');
    if (!partial || !src) return 0;

    let html = '';
    try {
      const res = await fetch(new URL(src, location.origin).toString(), {
        credentials: 'include',
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
      if (!res.ok) throw new Error(`feed ${res.status}`);
      html = await res.text();
    } catch {
      this.failed = true;
      this.failedAt = Date.now();
      return 0;
    }
    if (this.disposed) return 0;
    if (!partial.isConnected) return this.scan().length; // Reddit loaded it meanwhile

    const doc = new DOMParser().parseFromString(html, 'text/html');
    const blocks = new Set<Element>();
    doc.querySelectorAll('shreddit-post').forEach((p) => {
      if (!p.closest('shreddit-ad-post')) blocks.add(p.closest('article') || p);
    });
    const next = findLoadAfter(doc);

    for (const block of blocks) partial.before(document.importNode(block, true));
    if (next) partial.before(document.importNode(next, true));
    partial.remove();
    if (!next) this.exhausted = true;
    return this.scan().length;
  }

  /** Follow posts Reddit adds by itself (its own infinite scroll, re-renders). */
  observe(): void {
    if (this.observer) return;
    this.observer = new MutationObserver(() => {
      if (this.scanTimer) return;
      this.scanTimer = setTimeout(() => {
        this.scanTimer = null;
        this.scan();
      }, 200);
    });
    // The feed is all that matters; watching the whole body rescans on every unrelated change.
    const feed = document.querySelector('shreddit-feed') || document.body;
    this.observer.observe(feed, { childList: true, subtree: true });
  }

  /** The reel closed: stop watching and ignore any page still in flight. */
  dispose(): void {
    this.disposed = true;
    this.observer?.disconnect();
    this.observer = null;
    if (this.scanTimer) clearTimeout(this.scanTimer);
    this.scanTimer = null;
    this.listeners.clear();
  }
}
