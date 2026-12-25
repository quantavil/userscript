export const NAME = 'GitHub Filter';

export const STORE = {
  presets: 'ghf:presets',
  button: 'ghf:button'
} as const;

export const PARAM = {
  hide: 'ghf_hide'
} as const;

export const HOST_ID = 'ghf-root';
/** Set on hidden result rows. An attribute survives React rewriting `className`. */
export const HIDDEN_ATTR = 'data-ghf-hidden';
/** Set on <html> while the panel is open, to stop the page scrolling behind it. */
export const OPEN_ATTR = 'data-ghf-open';

export const RESULTS_LIST = '[data-testid="results-list"]';
export const NAV_EVENTS = ['turbo:render', 'turbo:load', 'popstate', 'pageshow'] as const;

export const SEARCH_TYPE = 'repositories';

/** GitHub occasionally renders `/search/`; treat both as the results page. */
export const isSearchPath = (pathname: string): boolean => pathname.replace(/\/+$/, '') === '/search';

/** GitHub rejects (returns nothing for) queries with more AND/OR/NOT operators than this. */
export const MAX_OPERATORS = 5;

export const SORTS = [
  { value: '', label: 'Best match' },
  { value: 'stars', label: 'Most stars' },
  { value: 'forks', label: 'Most forks' },
  { value: 'updated', label: 'Recently updated' }
] as const;

export const KEYWORDS = [
  { id: 'and', label: 'All of these words', placeholder: 'e.g. rust async engine' },
  { id: 'or', label: 'Any of these words', placeholder: 'e.g. react, vue, svelte' },
  { id: 'hide', label: 'Hide results containing', placeholder: 'e.g. spam, tutorial, bot' }
] as const;

export const POPULAR_LANGUAGES = [
  'TypeScript',
  'Python',
  'Rust',
  'Go',
  'Zig',
  'Swift',
  'Kotlin',
  'Dart',
  'C++',
  'C'
] as const;

export const STAR_PRESETS = [1, 10, 100, 1000, 10000] as const;
export const FORK_PRESETS = [1, 10, 100, 1000] as const;
export const DATE_PRESETS = [
  { label: '7d', days: 7 },
  { label: '30d', days: 30 },
  { label: '1y', days: 365 }
] as const;

export const STARS_MAX = 100000;
export const FORKS_MAX = 25000;

export const LICENSES = ['mit', 'apache-2.0', 'gpl-3.0', 'agpl-3.0', 'bsd-3-clause', 'mpl-2.0', 'unlicense'];

/** Qualifiers typed as text, in the order they are written into the query. */
export const TEXT_FIELDS = [
  { id: 'owner', qualifier: 'user', aliases: ['org', 'owner'], label: 'Owner or organisation', placeholder: 'e.g. sindresorhus' },
  { id: 'lang', qualifier: 'language', aliases: ['lang'], label: 'Language', placeholder: 'e.g. python, -html' },
  { id: 'topic', qualifier: 'topic', aliases: [], label: 'Topic', placeholder: 'e.g. cli, self-hosted' },
  { id: 'license', qualifier: 'license', aliases: [], label: 'License', placeholder: 'e.g. mit' }
] as const;

/** Qualifiers with a fixed set of values, shown as selects. */
export const CHOICE_FIELDS = [
  {
    id: 'archived',
    qualifier: 'archived',
    label: 'Archived',
    options: [
      { value: '', label: 'Include' },
      { value: 'false', label: 'Exclude' },
      { value: 'true', label: 'Only archived' }
    ]
  },
  {
    id: 'fork',
    qualifier: 'fork',
    label: 'Forked repos',
    options: [
      { value: '', label: 'Exclude' },
      { value: 'true', label: 'Include' },
      { value: 'only', label: 'Only forks' }
    ]
  }
] as const;

export const NUMBER_FIELDS = ['stars', 'forks'] as const;
export const DATE_FIELDS = ['created', 'pushed'] as const;
