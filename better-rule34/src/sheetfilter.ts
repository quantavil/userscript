import { h } from './dom';
import { DEFAULT_FILTER } from './parse';
import type { FilterState } from './types';

const STORAGE_KEY = 'better_rule34_console_v2';
const DUR_PRESET_ATTR = 'data-br34-dur';
const DUR_MIN_MINUTES = '1';
const DUR_MAX_MINUTES = '60';

export const RATING_PRESETS = [0, 50, 60, 70, 75, 80, 85, 90, 95] as const;
export const VIEWS_PRESETS = [
  0, 1_000, 5_000, 10_000, 25_000, 50_000, 75_000, 100_000, 250_000, 500_000,
] as const;

export function ratingLabel(min: number): string {
  return min > 0 ? `${min}%+` : 'Any';
}

export function viewsLabel(min: number): string {
  if (min <= 0) return 'Any';
  if (min >= 1_000_000) return `${min / 1_000_000}M+`;
  return `${min / 1_000}K+`;
}

/** The preset closest to `value`, so values saved by older builds snap instead of resetting. */
export function nearestPreset(value: number, presets: readonly number[]): number {
  let best = presets[0];
  for (const p of presets) if (Math.abs(p - value) < Math.abs(best - value)) best = p;
  return best;
}

function finiteOr(v: unknown, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

/** Reads the saved choices. Anything unreadable means "Any" and watched videos shown. */
export function loadFilter(raw: string | null): FilterState {
  let saved: { minRating?: unknown; minViews?: unknown; hideWatched?: unknown } = {};
  try {
    saved = (raw ? JSON.parse(raw) : null) ?? {};
  } catch {
    saved = {};
  }
  return {
    minRating: nearestPreset(finiteOr(saved.minRating, 0), RATING_PRESETS),
    minViews: nearestPreset(finiteOr(saved.minViews, 0), VIEWS_PRESETS),
    hideWatched: saved.hideWatched === true,
  };
}

type Kind = 'rating' | 'views' | 'watched';

const WATCHED_PRESETS = [0, 1] as const;

function watchedLabel(hide: number): string {
  return hide ? 'Hide' : 'Show';
}

/** One titled row of pills, built with the site's own sheet classes. */
function section(
  kind: Kind,
  title: string,
  ariaLabel: string,
  presets: readonly number[],
  label: (value: number) => string,
): HTMLDivElement {
  const pills = presets.map((value) =>
    h(
      'button',
      {
        type: 'button',
        class: 'fs-opt radio',
        'aria-pressed': 'false',
        'data-br34-kind': kind,
        'data-br34-value': String(value),
      },
      label(value),
    ),
  );
  return h(
    'div',
    { class: 'fs-sec' },
    h(
      'div',
      { class: 'fs-sec__h' },
      h('h3', {}, title),
      h('span', { class: 'fs-right fs-hint', 'data-out': kind }),
    ),
    h('div', { class: 'fs-opts', role: 'group', 'aria-label': ariaLabel }, ...pills),
  );
}

function readStorage(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

/**
 * Min rating, min views and watched videos, as rows of pills inside the site's ALL FILTERS
 * sheet. They use the site's own pill classes, so they look like Date and Duration.
 * Filtering runs in the browser on the cards already loaded.
 */
export class SheetFilter {
  /** One per sheet: the site keeps a desktop drawer and a phone sheet side by side. */
  private readonly roots = new Set<HTMLElement>();
  private shown = '';
  private readonly chipText = h('span');
  /** Sits above the list while a filter is on, so hidden videos are never a mystery. */
  private readonly chip: HTMLElement;
  private filter: FilterState;

  constructor(private readonly onChange: (filter: FilterState) => void) {
    this.filter = loadFilter(readStorage());
    const clear = h('button', { type: 'button', class: 'br34-clear' }, 'CLEAR');
    clear.addEventListener('click', () => this.reset());
    this.chip = h('div', { class: 'br34-chip', role: 'status' }, this.chipText, clear);
    this.paint();
  }

  getFilter(): FilterState {
    return { ...this.filter };
  }

  /** Puts the controls at the end of a sheet body. Safe to call again after the site re-renders. */
  mount(body: HTMLElement): void {
    const existing = body.querySelector<HTMLElement>(':scope > .br34-root');
    const root = existing ?? this.build();
    if (body.lastElementChild !== root) body.append(root);
    if (existing) return;
    for (const old of this.roots) if (!old.isConnected) this.roots.delete(old);
    this.roots.add(root);
    this.paint();
  }

  private build(): HTMLElement {
    const root = h(
      'div',
      { class: 'br34-root' },
      section('rating', 'Min rating', 'Minimum rating', RATING_PRESETS, ratingLabel),
      section('views', 'Min views', 'Minimum views', VIEWS_PRESETS, viewsLabel),
      section('watched', 'Watched', 'Watched videos', WATCHED_PRESETS, watchedLabel),
      h('p', { class: 'fs-hint br34-count' }),
    );
    root.addEventListener('click', this.onPillClick);
    return root;
  }

  /** Clear all, from the sheet or from the bar above the list. */
  reset(): void {
    this.filter = { ...DEFAULT_FILTER };
    this.commit();
  }

  /** Updates the sheet's count line and the bar above `list`. */
  setCount(visible: number, total: number, list: HTMLElement | null): void {
    this.shown = `${visible} of ${total} loaded videos shown`;
    this.paintCount();
    const { minRating, minViews, hideWatched } = this.filter;
    const active = [
      minRating > 0 ? `${ratingLabel(minRating)} rating` : '',
      minViews > 0 ? `${viewsLabel(minViews)} views` : '',
      hideWatched ? 'watched hidden' : '',
    ].filter(Boolean);
    if (!list || active.length === 0) {
      this.chip.remove();
      return;
    }
    const text = `FILTERS: ${active.join(' · ')} · ${visible} of ${total} shown`;
    if (this.chipText.textContent !== text) this.chipText.textContent = text;
    if (this.chip.nextElementSibling !== list) list.before(this.chip);
  }

  private readonly onPillClick = (e: Event): void => {
    const pillEl =
      e.target instanceof Element ? e.target.closest<HTMLButtonElement>('[data-br34-kind]') : null;
    if (!pillEl) return;
    // The pills reuse the site's classes. Stop the event here so the site's own handlers ignore them.
    e.stopPropagation();
    const value = Number(pillEl.dataset.br34Value);
    if (!Number.isFinite(value)) return;
    const kind = pillEl.dataset.br34Kind;
    if (kind === 'rating') this.filter.minRating = value;
    else if (kind === 'views') this.filter.minViews = value;
    else this.filter.hideWatched = value === 1;
    this.commit();
  };

  private commit(): void {
    this.paint();
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.filter));
    } catch {
      // Private mode or full storage: the choice lasts until the page closes.
    }
    this.onChange({ ...this.filter });
  }

  private paintCount(): void {
    for (const root of this.roots) {
      const count = root.querySelector<HTMLElement>('.br34-count')!;
      if (count.textContent !== this.shown) count.textContent = this.shown;
    }
  }

  private paint(): void {
    const { minRating, minViews, hideWatched } = this.filter;
    const current = { rating: minRating, views: minViews, watched: Number(hideWatched) };
    const labels = {
      rating: ratingLabel(minRating),
      views: viewsLabel(minViews),
      watched: watchedLabel(current.watched),
    };
    for (const root of this.roots) {
      for (const btn of root.querySelectorAll<HTMLButtonElement>('[data-br34-kind]')) {
        const on = Number(btn.dataset.br34Value) === current[btn.dataset.br34Kind as Kind];
        btn.classList.toggle('is-on', on);
        btn.setAttribute('aria-pressed', String(on));
      }
      for (const out of root.querySelectorAll<HTMLElement>('[data-out]'))
        out.textContent = labels[out.dataset.out as Kind];
    }
    this.paintCount();
  }
}

/**
 * Types into a custom duration input. The input is looked up each time, from the sheet
 * that holds the body, because the site rebuilds the body when a duration pill is clicked.
 */
function typeDuration(sheet: ParentNode, field: 'dmin' | 'dmax', value: string): void {
  const input = sheet.querySelector<HTMLInputElement>(`[data-sec="dur"] [data-field="${field}"]`);
  if (!input) return;
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

/**
 * Adds a "1–60 min" quick preset into the site's Duration section inside ALL FILTERS.
 * Uses the site's native custom duration inputs (`dmin`/`dmax`) so server filtering applies.
 */
export function mountDurationPreset(body: HTMLElement): void {
  const durSec = body.querySelector<HTMLElement>('[data-sec="dur"]');
  const opts = durSec?.querySelector<HTMLElement>('.fs-opts');
  if (!durSec || !opts) return;

  let btn = opts.querySelector<HTMLButtonElement>(`[${DUR_PRESET_ATTR}="1-60"]`);
  if (!btn) {
    btn = h(
      'button',
      { type: 'button', class: 'fs-opt radio', [DUR_PRESET_ATTR]: '1-60', 'aria-pressed': 'false' },
      '1–60 min',
    );
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const sheet = body.parentElement ?? document;
      durSec.querySelector<HTMLButtonElement>('[data-set="dur|custom"]')?.click();
      typeDuration(sheet, 'dmin', DUR_MIN_MINUTES);
      typeDuration(sheet, 'dmax', DUR_MAX_MINUTES);
    });
    const customBtn = opts.querySelector('[data-set="dur|custom"]');
    opts.insertBefore(btn, customBtn);
  }

  const dmin = durSec.querySelector<HTMLInputElement>('[data-field="dmin"]')?.value.trim();
  const dmax = durSec.querySelector<HTMLInputElement>('[data-field="dmax"]')?.value.trim();
  const active = dmin === DUR_MIN_MINUTES && dmax === DUR_MAX_MINUTES;
  btn.classList.toggle('is-on', active);
  btn.setAttribute('aria-pressed', String(active));
}
