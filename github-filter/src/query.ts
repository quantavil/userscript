import {
  CHOICE_FIELDS,
  DATE_FIELDS,
  isSearchPath,
  MAX_OPERATORS,
  NUMBER_FIELDS,
  PARAM,
  SEARCH_TYPE,
  SORTS,
  TEXT_FIELDS
} from './config';

export interface NumberRange {
  /** 0 means "no lower bound". */
  min: number;
  /** 0 means "no upper bound". */
  max: number;
}

export interface DateRange {
  /** `YYYY-MM-DD`, or empty for unbounded. */
  from: string;
  to: string;
  /** “Last N days”: overrides `from`, so a saved preset stays relative to today. */
  days?: number;
}

export interface FormState {
  /** Free text that must all appear. */
  and: string;
  /** Free text, any of which may appear (compiled to an `OR` group). */
  or: string;
  /** Words whose results are hidden locally after the search runs. */
  hide: string;
  sort: string;
  owner: string;
  lang: string;
  topic: string;
  license: string;
  archived: string;
  fork: string;
  stars: NumberRange;
  forks: NumberRange;
  created: DateRange;
  pushed: DateRange;
}

export const emptyState = (): FormState => ({
  and: '',
  or: '',
  hide: '',
  sort: '',
  owner: '',
  lang: '',
  topic: '',
  license: '',
  archived: '',
  fork: '',
  stars: { min: 0, max: 0 },
  forks: { min: 0, max: 0 },
  created: { from: '', to: '' },
  pushed: { from: '', to: '' }
});

/**
 * Split input on commas or whitespace, keeping quoted phrases and whole
 * qualifiers (`in:name,description`, `language:"Jupyter Notebook"`) intact.
 */
export const tokenize = (input: string): string[] =>
  input.match(/-?(?:[\w-]+:(?:"[^"]*"|\S+)|"[^"]*"|[^\s,]+)/g) ?? [];

/** Values of one field. Language names contain spaces, so only commas separate them. */
export const fieldValues = (field: keyof FormState, value: string): string[] =>
  field === 'lang'
    ? value.split(',').map(item => item.trim()).filter(Boolean)
    : tokenize(value);

export const unquote = (value: string): string => value.replace(/"/g, '');

const isQualifier = (token: string) => /^-?[\w-]+:/.test(token);
const isOperator = (token: string) => token === 'AND' || token === 'OR' || token === 'NOT';

/** The “any of” words, ignoring any `OR` the user typed between them. */
const anyOfWords = (state: FormState) => tokenize(state.or).filter(token => token !== 'OR');

const splitNegation = (token: string) =>
  token.startsWith('-') ? ([token.slice(1), '-'] as const) : ([token, ''] as const);

/* -------------------------------- compiling ------------------------------- */

/** Compiles numeric range to GitHub filter: `500..1000`, `>=500`, `<=1000`, or null. */
function numberRange(range: NumberRange): string | null {
  if (range.min > 0 && range.max > 0) {
    const min = Math.min(range.min, range.max);
    const max = Math.max(range.min, range.max);
    return `${min}..${max}`;
  }
  if (range.min > 0) return `>=${range.min}`;
  if (range.max > 0) return `<=${range.max}`;
  return null;
}

/** Turns “last N days” into a concrete lower bound. */
export const resolveDate = (range: DateRange): DateRange =>
  range.days ? { ...range, from: shiftDays(todayLocal(), -range.days) } : range;

/** GitHub date bounds are whole days, inclusive on both ends. */
function dateRange(range: DateRange): string | null {
  const { from, to } = resolveDate(range);
  if (from && to) {
    if (from === to) return from;
    return from < to ? `${from}..${to}` : `${to}..${from}`;
  }
  if (from) return `>=${from}`;
  if (to) return `<=${to}`;
  return null;
}

export interface QueryPart {
  text: string;
  fieldId: keyof FormState;
  token?: string;
}

/** Discrete query parts for rendering removable chips and assembling the search string. */
export function queryParts(state: FormState): QueryPart[] {
  const parts: QueryPart[] = tokenize(state.and).map(token => ({ text: token, fieldId: 'and', token }));

  // No parentheses: repository search does not support grouping and returns wrong results.
  const anyOf = anyOfWords(state);
  if (anyOf.length) parts.push({ text: anyOf.join(' OR '), fieldId: 'or' });

  for (const field of TEXT_FIELDS) {
    for (const token of fieldValues(field.id, state[field.id])) {
      const [bare, negate] = splitNegation(token);
      if (!bare) continue;
      const value = /\s/.test(bare) && !bare.startsWith('"') ? `"${bare}"` : bare;
      parts.push({ text: `${negate}${field.qualifier}:${value}`, fieldId: field.id, token });
    }
  }

  for (const field of CHOICE_FIELDS) {
    if (state[field.id]) parts.push({ text: `${field.qualifier}:${state[field.id]}`, fieldId: field.id });
  }

  for (const id of NUMBER_FIELDS) {
    const value = numberRange(state[id]);
    if (value) parts.push({ text: `${id}:${value}`, fieldId: id });
  }

  for (const id of DATE_FIELDS) {
    const value = dateRange(state[id]);
    if (value) parts.push({ text: `${id}:${value}`, fieldId: id });
  }

  return parts;
}

export const buildQuery = (state: FormState): string => queryParts(state).map(part => part.text).join(' ');

/** Combinations GitHub silently answers wrongly. */
export function queryWarnings(state: FormState): string[] {
  const warnings: string[] = [];
  const hasRequiredWord = tokenize(state.and).some(
    token => !isQualifier(token) && !isOperator(token) && !token.startsWith('-')
  );
  if (hasRequiredWord && anyOfWords(state).length > 1) {
    warnings.push('GitHub ignores “Any of” words when “All of” words are set. Use one of the two.');
  }
  if (tokenize(buildQuery(state)).filter(isOperator).length > MAX_OPERATORS) {
    warnings.push(`GitHub allows ${MAX_OPERATORS} AND/OR/NOT operators; this search would return nothing.`);
  }
  return warnings;
}

export function buildUrl(state: FormState): string {
  const url = new URL('https://github.com/search');
  const query = buildQuery(state);
  if (query) url.searchParams.set('q', query);
  url.searchParams.set('type', SEARCH_TYPE);
  if (state.sort) {
    url.searchParams.set('s', state.sort);
    url.searchParams.set('o', 'desc');
  }
  if (state.hide.trim()) url.searchParams.set(PARAM.hide, state.hide.trim());
  return url.toString();
}

/** Removes a specific part from the form state (for 1-click chip removal). */
export function removeQueryPart(state: FormState, part: QueryPart): FormState {
  const id = part.fieldId;
  const next = { ...state };
  if (id === 'stars' || id === 'forks') next[id] = { min: 0, max: 0 };
  else if (id === 'created' || id === 'pushed') next[id] = { from: '', to: '' };
  else if (part.token) {
    next[id] = fieldValues(id, state[id])
      .filter(token => token !== part.token)
      .join(id === 'and' ? ' ' : ', ');
  } else next[id] = '';
  return next;
}

/** Filters in effect. The “all of” words are the search itself, so they do not count. */
export function countActiveFilters(state: FormState): number {
  const texts = [state.or, state.hide, state.sort, state.archived, state.fork, ...TEXT_FIELDS.map(f => state[f.id])];
  return [
    ...texts.map(value => Boolean(value.trim())),
    ...NUMBER_FIELDS.map(id => state[id].min > 0 || state[id].max > 0),
    ...DATE_FIELDS.map(id => Boolean(state[id].days || state[id].from || state[id].to))
  ].filter(Boolean).length;
}

export const isEmptyState = (state: FormState): boolean => !state.and.trim() && countActiveFilters(state) === 0;

/* -------------------------------- parsing --------------------------------- */

const NUMBER = /^(>=|<=|>|<)?(\d+)(?:\.\.(\d+))?$/;
const DATE = /^(>=|<=|>|<)?(\d{4}-\d{2}-\d{2})(?:\.\.(\d{4}-\d{2}-\d{2}))?$/;

/**
 * A bare number reads as "at least", matching a single left thumb;
 * strict operators are converted so parsed values round-trip exactly.
 */
function parseNumberRange(value: string): NumberRange | null {
  const match = value.match(NUMBER);
  if (!match) return null;
  const [, operator = '', lower = '', upper] = match;
  if (upper) return { min: Number(lower), max: Number(upper) };
  const count = Number(lower);
  if (operator === '>') return { min: count + 1, max: 0 };
  if (operator === '<') return { min: 0, max: Math.max(count - 1, 0) };
  if (operator === '<=') return { min: 0, max: count };
  return { min: count, max: 0 };
}

export function shiftDays(date: string, days: number): string {
  const parsed = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return date;
  parsed.setUTCDate(parsed.getUTCDate() + days);
  return parsed.toISOString().slice(0, 10);
}

/** Today in the user's local calendar, not UTC, so “past 7 days” matches their clock. */
export function todayLocal(now = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** Rejects impossible dates such as 2024-02-31 that the regex alone would accept. */
const isCalendarDate = (value: string): boolean => {
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
};

function parseDateRange(value: string): DateRange | null {
  const match = value.match(DATE);
  if (!match) return null;
  const [, operator = '', lower = '', upper] = match;
  if (!isCalendarDate(lower)) return null;
  if (upper && !isCalendarDate(upper)) return null;
  if (upper) return { from: lower, to: upper };
  if (operator === '>') return { from: shiftDays(lower, 1), to: '' };
  if (operator === '<') return { from: '', to: shiftDays(lower, -1) };
  if (operator === '<=') return { from: '', to: lower };
  return { from: lower, to: '' };
}

/** Only the sort values the panel can render are kept from a URL or preset. */
export const normalizeSort = (value: unknown): string =>
  typeof value === 'string' && SORTS.some(sort => sort.value === value) ? value : '';

/** Pulls the first `a OR b OR c` run of plain words out of the terms. */
function takeAnyOf(terms: string[]): { anyOf: string[]; rest: string[] } {
  const start = terms.indexOf('OR') - 1;
  let end = start;
  while (start >= 0 && terms[end + 1] === 'OR' && end + 2 < terms.length) end += 2;
  const anyOf = start >= 0 ? terms.slice(start, end + 1).filter((_, i) => i % 2 === 0) : [];
  // `language:a OR language:b` cannot be expressed by the panel; leave it untouched.
  if (anyOf.length < 2 || anyOf.some(isQualifier)) return { anyOf: [], rest: terms };
  return { anyOf, rest: [...terms.slice(0, start), ...terms.slice(end + 1)] };
}

/** Moves one recognised qualifier into `state`; false leaves the term as free text. */
function readTerm(state: FormState, term: string): boolean {
  const [, negate = '', key = '', raw = ''] = term.match(/^(-?)([\w-]+):(.+)$/) ?? [];
  const name = key.toLowerCase();

  const textField = TEXT_FIELDS.find(f => f.qualifier === name || (f.aliases as readonly string[]).includes(name));
  if (textField) {
    const values = /^".*"$/.test(raw) ? [unquote(raw)] : tokenize(raw);
    state[textField.id] = [state[textField.id], ...values.map(value => `${negate}${value}`)]
      .filter(Boolean)
      .join(', ');
    return true;
  }
  if (negate) return false;

  const choice = CHOICE_FIELDS.find(f => f.qualifier === name);
  if (choice) {
    if (!choice.options.some(option => option.value === raw)) return false;
    state[choice.id] = raw;
    return true;
  }

  const numberId = NUMBER_FIELDS.find(id => id === name);
  if (numberId) {
    const range = parseNumberRange(raw);
    if (range) state[numberId] = range;
    return Boolean(range);
  }

  const dateId = DATE_FIELDS.find(id => id === name);
  if (!dateId) return false;
  const range = parseDateRange(raw);
  if (range) state[dateId] = range;
  return Boolean(range);
}

function stateFromQuery(query: string, sort = '', hide = ''): FormState {
  const state = emptyState();
  state.sort = normalizeSort(sort);
  state.hide = hide;

  // Older versions wrote `(a OR b)`; unwrap it so those URLs still load.
  const ungrouped = query.replace(/\(([^()]*\sOR\s[^()]*)\)/g, ' $1 ');
  const { anyOf, rest } = takeAnyOf(tokenize(ungrouped));
  state.or = anyOf.join(', ');
  state.and = rest.filter(term => !readTerm(state, term)).join(' ');
  return state;
}

export const parseUrl = (search: string): FormState => {
  const params = new URLSearchParams(search);
  return stateFromQuery(params.get('q') ?? '', params.get('s') ?? '', params.get(PARAM.hide) ?? '');
};

/** What the panel should start with on the page the user is looking at. */
export function stateForPage(pathname: string, search: string, profile = ''): FormState {
  if (isSearchPath(pathname)) return parseUrl(search);
  const state = emptyState();
  const topic = pathname.match(/^\/topics\/([^/]+)/)?.[1];
  if (topic) state.topic = decodeURIComponent(topic);
  // The profile meta tag can outlive a soft navigation, so it must match the path.
  else if (profile && pathname.split('/')[1]?.toLowerCase() === profile.toLowerCase()) state.owner = profile;
  return state;
}

/* ------------------------------- normalising ------------------------------ */

/** Translates the `q` record of v9 presets back into qualifier syntax. */
function legacyQuery(q: unknown): string {
  if (!q || typeof q !== 'object') return '';
  const source = q as Record<string, unknown>;
  const terms: string[] = [];
  const fields = [
    ...TEXT_FIELDS.map(f => [f.id, f.qualifier] as const),
    ...[...NUMBER_FIELDS, ...DATE_FIELDS, 'repo'].map(id => [id, id] as const)
  ];

  for (const [id, qualifier] of fields) {
    const value = source[id];
    if (typeof value !== 'string') continue;
    for (const token of tokenize(value)) {
      const [bare, negate] = splitNegation(token);
      if (!bare) continue;
      const numeric = (id === 'stars' || id === 'forks') && /^\d+$/.test(bare) ? `>=${bare}` : bare;
      terms.push(`${negate}${qualifier}:${numeric}`);
    }
  }

  return terms.join(' ');
}

const isNumberRange = (value: unknown): value is NumberRange =>
  typeof value === 'object' &&
  value !== null &&
  Number.isFinite((value as NumberRange).min) &&
  Number.isFinite((value as NumberRange).max);

const isDateRange = (value: unknown): value is DateRange =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as DateRange).from === 'string' &&
  typeof (value as DateRange).to === 'string';

/** Coerces a stored preset of any version into a complete state. */
export function normalizeState(raw: unknown): FormState {
  if (!raw || typeof raw !== 'object') return emptyState();
  const input = raw as Record<string, unknown>;
  const text = (key: string) => (typeof input[key] === 'string' ? (input[key] as string) : '');

  const state = stateFromQuery(legacyQuery(input.q), text('sort'), text('hide'));
  // v11 had a repo field; it survives as a `repo:` term.
  const repos = tokenize(text('repo')).map(repo => `repo:${repo}`);
  state.and = [text('and'), state.and, ...repos].filter(Boolean).join(' ');
  state.or = text('or') || state.or;

  for (const { id } of [...TEXT_FIELDS, ...CHOICE_FIELDS]) {
    if (typeof input[id] === 'string') state[id] = input[id] as string;
  }
  for (const id of NUMBER_FIELDS) {
    if (isNumberRange(input[id])) state[id] = input[id] as NumberRange;
  }
  for (const id of DATE_FIELDS) {
    if (isDateRange(input[id])) state[id] = input[id] as DateRange;
  }

  return state;
}

/* --------------------------------- sliders -------------------------------- */

/** Maps numeric value to continuous 0..1 ratio on a logarithmic track. */
export function valToRatio(val: number, max: number, end: 'min' | 'max'): number {
  if (val <= 0) return end === 'min' ? 0 : 1;
  if (val <= 1) return 0.02;
  if (val >= max) return 1;
  const logMax = Math.log10(max);
  const logVal = Math.log10(val);
  return 0.02 + 0.98 * (logVal / logMax);
}

function quantizeVal(raw: number, max: number): number {
  if (raw <= 1.5) return 1;
  if (raw < 10) return Math.round(raw);
  if (raw < 50) return Math.round(raw / 5) * 5;
  if (raw < 200) return Math.round(raw / 10) * 10;
  if (raw < 1000) return Math.round(raw / 50) * 50;
  if (raw < 5000) return Math.round(raw / 250) * 250;
  if (raw < 20000) return Math.round(raw / 1000) * 1000;
  const rounded = Math.round(raw / 5000) * 5000;
  return Math.min(rounded, max);
}

/** Maps continuous 0..1 ratio on track to clean, naturally rounded value. */
export function ratioToVal(ratio: number, max: number, end: 'min' | 'max'): number {
  if (end === 'min' && ratio <= 0.015) return 0;
  if (end === 'max' && ratio >= 0.985) return 0;
  if (ratio <= 0.025) return 1;
  if (ratio >= 0.975 && end === 'min') return max;
  const logMax = Math.log10(max);
  const norm = Math.max(0, Math.min(1, (ratio - 0.02) / 0.98));
  const raw = 10 ** (norm * logMax);
  return quantizeVal(raw, max);
}

/**
 * One keyboard step for a range thumb. Values follow the same natural
 * quantization as dragging, and the result always moves so holding an arrow
 * key cannot wedge at 1 (the log scale compresses the bottom of the track).
 */
export function stepValue(
  value: number,
  max: number,
  end: 'min' | 'max',
  direction: 1 | -1
): number {
  if (end === 'min') {
    if (direction > 0) {
      if (value <= 0) return 1;
      if (value >= max) return max;
      return Math.min(max, Math.max(value + 1, quantizeVal(value * 1.25, max)));
    }
    if (value <= 1) return 0;
    return Math.max(1, Math.min(value - 1, quantizeVal(value / 1.25, max)));
  }

  // A max thumb at 0 is unbounded and sits at the far right of the track.
  if (direction > 0) {
    if (value <= 0) return 0;
    if (value >= max) return 0;
    return Math.min(max, Math.max(value + 1, quantizeVal(value * 1.25, max)));
  }
  if (value <= 0) return max;
  if (value <= 1) return 1;
  return Math.max(1, Math.min(value - 1, quantizeVal(value / 1.25, max)));
}

/* --------------------------------- hide ----------------------------------- */

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export const hideWords = (input: string): string[] =>
  tokenize(input)
    .map(word => word.replace(/^-?"|"$/g, '').trim())
    .filter(Boolean);

export function buildHideMatcher(input: string): RegExp | null {
  const words = hideWords(input);
  if (!words.length) return null;
  const alt = words.sort((a, b) => b.length - a.length).map(escapeRe).join('|');
  return new RegExp(`(?<![\\p{L}\\p{N}])(?:${alt})(?![\\p{L}\\p{N}])`, 'iu');
}
