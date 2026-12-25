import { GM_deleteValue, GM_getValue, GM_listValues, GM_setValue } from "$";
import { normalizeFilters } from "./filters";
import type { BadgeSettings, Filters, Profile } from "./types";

const PREFIX = "bprof_";
const FILTERS_KEY = "filter_settings";
const BADGES_KEY = "badge_settings";
const BLOCKED_KEY = "blocked_until";
const BUDGET_KEY = "request_budget";
const STALE_AFTER_MS = 90 * 24 * 60 * 60 * 1000;

export interface Budget {
  tokens: number;
  at: number;
}

const profiles = new Map<string, Profile>();

const read = (key: string): unknown => {
  try {
    return JSON.parse(GM_getValue<string>(key, "null"));
  } catch {
    return null;
  }
};
const write = (key: string, value: unknown) => GM_setValue(key, JSON.stringify(value));

const text = (value: unknown) => (typeof value === "string" && value ? value : null);
const number = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) ? value : null;
const texts = (value: unknown) =>
  Array.isArray(value) ? value.filter((x): x is string => typeof x === "string") : [];

/**
 * Cleans a stored or imported entry, converting the shape used before 3.0.
 * Returns null for anything that is not a profile.
 */
export function normalizeProfile(input: any): Profile | null {
  let raw = input;
  if (raw?.v !== 2) {
    const { personal, body, performances, rating } = raw ?? {};
    if (!personal || !body || !performances) return null;
    raw = {
      scrapedAt: raw.scrapedAt,
      age: personal.age,
      country: personal.countryCode,
      ethnicity: personal.ethnicity,
      professions: personal.professions,
      hair: body.hairColor,
      eyes: body.eyeColor,
      heightCm: body.heightCm,
      cup: body.cup,
      boobs: body.boobs,
      acts: [
        ...new Set([
          ...texts(performances.solo),
          ...texts(performances.girlGirl),
          ...texts(performances.boyGirl),
        ]),
      ],
      rating: rating?.score,
      favorites: rating?.favorites,
    };
  }
  const born = text(raw.born);
  return {
    v: 2,
    scrapedAt: number(raw.scrapedAt) ?? 0,
    born: born && /^\d{4}-\d{2}-\d{2}$/.test(born) ? born : null,
    age: number(raw.age),
    country: text(raw.country),
    ethnicity: text(raw.ethnicity),
    professions: texts(raw.professions),
    hair: text(raw.hair),
    eyes: text(raw.eyes),
    heightCm: number(raw.heightCm),
    cup: text(raw.cup),
    boobs: raw.boobs === "Natural" || raw.boobs === "Implants" ? raw.boobs : null,
    acts: texts(raw.acts),
    rating: number(raw.rating),
    favorites: number(raw.favorites),
  };
}

export const Cache = {
  load(): void {
    profiles.clear();
    for (const key of GM_listValues()) {
      if (!key.startsWith(PREFIX)) continue;
      const profile = normalizeProfile(read(key));
      if (profile) profiles.set(key.slice(PREFIX.length), profile);
    }
  },

  get: (slug: string): Profile | null => profiles.get(slug) ?? null,

  set(slug: string, profile: Profile): void {
    profiles.set(slug, profile);
    write(PREFIX + slug, profile);
  },

  isStale: (profile: Profile): boolean => Date.now() - profile.scrapedAt > STALE_AFTER_MS,

  size: (): number => profiles.size,

  clearProfiles(): void {
    profiles.clear();
    for (const key of GM_listValues()) if (key.startsWith(PREFIX)) GM_deleteValue(key);
  },

  /** A backup of profiles and settings, in the same layout 2.x wrote. */
  exportData: (): string =>
    JSON.stringify({
      version: 3,
      exportedAt: Date.now(),
      settings: { [FILTERS_KEY]: Cache.getFilters(), [BADGES_KEY]: Cache.getBadges() },
      profiles: Object.fromEntries(profiles),
    }),

  /**
   * Merges a backup, keeping whichever copy of a profile is newer, and returns
   * how many profiles it added or updated. Throws if the text is not a backup.
   */
  importData(json: string): number {
    const data = JSON.parse(json);
    if (!data?.profiles || typeof data.profiles !== "object") throw new Error("Not a backup");

    let count = 0;
    for (const [slug, raw] of Object.entries(data.profiles)) {
      const profile = normalizeProfile(raw);
      const mine = profiles.get(slug);
      if (!profile || !/^[^/?#]+$/.test(slug)) continue;
      if (mine && mine.scrapedAt >= profile.scrapedAt) continue;
      Cache.set(slug, profile);
      count++;
    }

    const filters = data.settings?.[FILTERS_KEY];
    if (filters) Cache.setFilters(normalizeFilters(filters));
    const badges = data.settings?.[BADGES_KEY];
    if (badges) Cache.setBadges({ ...Cache.getBadges(), ...badges });
    return count;
  },

  getFilters: (): Filters => normalizeFilters(read(FILTERS_KEY)),
  // A remembered search would silently empty the next list page.
  setFilters: (filters: Filters) => write(FILTERS_KEY, { ...filters, searchQuery: "" }),

  getBadges(): BadgeSettings {
    const stored = read(BADGES_KEY) as Partial<BadgeSettings> | null;
    return { showAge: true, showCupBoobs: true, showCountry: true, ...stored };
  },
  setBadges: (badges: BadgeSettings) => write(BADGES_KEY, badges),

  /** Shared across tabs, so a block seen in one stops requests in all. */
  getBlockedUntil: (): number => Number(read(BLOCKED_KEY)) || 0,
  setBlockedUntil: (until: number) => write(BLOCKED_KEY, until),

  /** Request allowance left, kept so that page loads and tabs share it. */
  getBudget: () => read(BUDGET_KEY) as Budget | null,
  setBudget: (budget: Budget) => write(BUDGET_KEY, budget),
};
