export interface Profile {
  v: 2;
  scrapedAt: number;
  /** yyyy-mm-dd, kept only when it agrees with the printed age. */
  born: string | null;
  age: number | null;
  /** ISO 3166-1 alpha-2, from the flag on the profile page. */
  country: string | null;
  ethnicity: string | null;
  professions: string[];
  hair: string | null;
  eyes: string | null;
  heightCm: number | null;
  cup: string | null;
  boobs: "Natural" | "Implants" | null;
  acts: string[];
  rating: number | null;
  favorites: number | null;
}

export const SORTS = {
  site: "Site order",
  rating: "Highest rated",
  favorites: "Most favorited",
  youngest: "Youngest first",
  oldest: "Oldest first",
  tallest: "Tallest first",
  shortest: "Shortest first",
  name: "Name A–Z",
} as const;

export type Sort = keyof typeof SORTS;

export interface Filters {
  searchQuery: string;
  sort: Sort;
  professionFilter: "all" | "pornstar" | "non-pornstar";
  boobs: "all" | "natural" | "implants";
  minAge: number;
  maxAge: number;
  minHeight: number;
  maxHeight: number;
  minRating: number;
  minFavorites: number;
  countries: string[];
  ethnicities: string[];
  cupSizes: string[];
  hairColors: string[];
  eyeColors: string[];
  performances: string[];
}

export type TagKey =
  | "countries"
  | "ethnicities"
  | "cupSizes"
  | "hairColors"
  | "eyeColors"
  | "performances";

export interface BadgeSettings {
  showAge: boolean;
  showCupBoobs: boolean;
  showCountry: boolean;
}
