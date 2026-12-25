import { ageFrom } from "./parser";
import { SORTS, type Filters, type Profile, type Sort, type TagKey } from "./types";

/** Slider limits. A slider left at its limit does not restrict that side. */
export const AGE = [18, 70] as const;
export const HEIGHT = [130, 220] as const;

export const TAG_GROUPS: Record<TagKey, string> = {
  countries: "Nationality",
  ethnicities: "Ethnicity",
  cupSizes: "Cup size",
  hairColors: "Hair color",
  eyeColors: "Eye color",
  performances: "Performs (all selected)",
};
export const TAG_KEYS = Object.keys(TAG_GROUPS) as TagKey[];

export const DEFAULT_FILTERS: Filters = {
  searchQuery: "",
  sort: "site",
  professionFilter: "all",
  boobs: "all",
  minAge: AGE[0],
  maxAge: AGE[1],
  minHeight: HEIGHT[0],
  maxHeight: HEIGHT[1],
  minRating: 0,
  minFavorites: 0,
  countries: [],
  ethnicities: [],
  cupSizes: [],
  hairColors: [],
  eyeColors: [],
  performances: [],
};

export function normalizeFilters(input: unknown): Filters {
  const out: Filters = { ...DEFAULT_FILTERS };
  if (!input || typeof input !== "object") return out;
  const raw = input as Record<string, unknown>;

  const num = (key: "minAge" | "maxAge" | "minHeight" | "maxHeight" | "minRating") => {
    const value = raw[key];
    if (typeof value === "number" && Number.isFinite(value)) out[key] = value;
  };
  (["minAge", "maxAge", "minHeight", "maxHeight", "minRating"] as const).forEach(num);
  if (typeof raw.minFavorites === "number" && raw.minFavorites > 0)
    out.minFavorites = Math.floor(raw.minFavorites);
  if (typeof raw.searchQuery === "string") out.searchQuery = raw.searchQuery;
  if (typeof raw.sort === "string" && Object.hasOwn(SORTS, raw.sort)) out.sort = raw.sort as Sort;
  if (raw.boobs === "natural" || raw.boobs === "implants") out.boobs = raw.boobs;
  if (raw.professionFilter === "pornstar" || raw.professionFilter === "non-pornstar")
    out.professionFilter = raw.professionFilter;
  for (const key of TAG_KEYS) {
    const value = raw[key];
    if (Array.isArray(value)) out[key] = value.filter((x): x is string => typeof x === "string");
  }
  return out;
}

export function activeCount(f: Filters): number {
  return [
    f.searchQuery.trim(),
    f.professionFilter !== "all",
    f.boobs !== "all",
    f.minAge > AGE[0] || f.maxAge < AGE[1],
    f.minHeight > HEIGHT[0] || f.maxHeight < HEIGHT[1],
    f.minRating > 0,
    f.minFavorites > 0,
    ...TAG_KEYS.map((key) => f[key].length),
  ].filter(Boolean).length;
}

/** What a list card tells us on its own, plus its profile once fetched. */
export interface Subject {
  name: string;
  cardRating: number | null;
  profile: Profile | null;
}

/** Whether the current filters or sort cannot be decided from the card alone. */
export function needsProfile(f: Filters, cardRating: number | null): boolean {
  const usesRating = f.minRating > 0 || f.sort === "rating";
  const rest = activeCount({ ...f, searchQuery: "", minRating: 0 }) > 0;
  return (
    rest || !["site", "name", "rating"].includes(f.sort) || (usesRating && cardRating === null)
  );
}

const ratingOf = (s: Subject): number | null => s.profile?.rating ?? s.cardRating;

export function ageOf(p: Profile, now = Date.now()): number | null {
  return p.born ? ageFrom(p.born, now) : p.age;
}

const isPornstar = (p: Profile) =>
  p.professions.some((job) => /porn|adult\s*(film|movie|actress|star)/i.test(job));

function inRange(value: number | null, min: number, max: number, [lo, hi]: readonly number[]) {
  if (min <= lo && max >= hi) return true;
  return value !== null && (min <= lo || value >= min) && (max >= hi || value <= max);
}

const oneOf = (selected: string[], value: string | null) =>
  !selected.length || (value !== null && selected.includes(value));

/** Unknown values fail any filter that asks about them. */
export function matches(s: Subject, f: Filters, now = Date.now()): boolean {
  if (!s.name.toLowerCase().includes(f.searchQuery.trim().toLowerCase())) return false;
  const rating = ratingOf(s);
  if (f.minRating > 0 && (rating === null || rating < f.minRating)) return false;

  const p = s.profile;
  if (!p) return !needsProfile({ ...f, sort: "site", minRating: 0 }, rating);

  return (
    (f.professionFilter === "all" || isPornstar(p) === (f.professionFilter === "pornstar")) &&
    (f.boobs === "all" || p.boobs === (f.boobs === "natural" ? "Natural" : "Implants")) &&
    inRange(ageOf(p, now), f.minAge, f.maxAge, AGE) &&
    inRange(p.heightCm, f.minHeight, f.maxHeight, HEIGHT) &&
    (!f.minFavorites || (p.favorites ?? 0) >= f.minFavorites) &&
    oneOf(f.countries, p.country) &&
    oneOf(f.ethnicities, p.ethnicity) &&
    oneOf(f.cupSizes, p.cup) &&
    oneOf(f.hairColors, p.hair) &&
    oneOf(f.eyeColors, p.eyes) &&
    f.performances.every((act) => p.acts.includes(act))
  );
}

function sortValue(s: Subject, sort: Sort, now: number): number | null {
  switch (sort) {
    case "rating":
      return ratingOf(s) === null ? null : -ratingOf(s)!;
    case "favorites":
      return s.profile?.favorites == null ? null : -s.profile.favorites;
    case "youngest":
    case "oldest": {
      const age = s.profile && ageOf(s.profile, now);
      return age == null ? null : sort === "youngest" ? age : -age;
    }
    case "tallest":
    case "shortest": {
      const height = s.profile?.heightCm;
      return height == null ? null : sort === "shortest" ? height : -height;
    }
    default:
      return null;
  }
}

/** Orders subjects for the chosen sort. Unknown values go last. Ties keep site order. */
export function compare(a: Subject, b: Subject, sort: Sort, now = Date.now()): number {
  if (sort === "name") return a.name.localeCompare(b.name);
  const x = sortValue(a, sort, now);
  const y = sortValue(b, sort, now);
  if (x === null || y === null) return Number(x === null) - Number(y === null);
  return x - y;
}

export function tagValues(p: Profile, key: TagKey): string[] {
  if (key === "performances") return p.acts;
  const value = {
    countries: p.country,
    ethnicities: p.ethnicity,
    cupSizes: p.cup,
    hairColors: p.hair,
    eyeColors: p.eyes,
  }[key];
  return value ? [value] : [];
}

const regions = new Intl.DisplayNames(["en"], { type: "region" });

export function tagLabel(key: TagKey, value: string): string {
  if (key !== "countries" || !/^[A-Z]{2}$/.test(value)) return value;
  return regions.of(value) ?? value;
}

// Cups sort by letter, then length, with AA below A.
const cupRank = (cup: string) =>
  cup.charCodeAt(0) * 10 + (cup.startsWith("A") ? -cup.length : cup.length);

export function sortTags(key: TagKey, values: string[]): string[] {
  return values.sort((a, b) =>
    key === "cupSizes" ? cupRank(a) - cupRank(b) : tagLabel(key, a).localeCompare(tagLabel(key, b)),
  );
}
