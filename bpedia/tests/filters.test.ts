import { describe, expect, test } from "bun:test";
import {
  activeCount,
  compare,
  DEFAULT_FILTERS,
  matches,
  needsProfile,
  normalizeFilters,
  sortTags,
  tagLabel,
  type Subject,
} from "../src/filters";
import type { Filters } from "../src/types";
import { profile } from "./helpers";

const f = (patch: Partial<Filters>): Filters => ({ ...DEFAULT_FILTERS, ...patch });
const subject = (patch: Partial<Subject> = {}): Subject => ({
  name: "Venus / Angelica",
  cardRating: null,
  profile: profile(),
  ...patch,
});

describe("matches", () => {
  test("search covers aliases", () => {
    expect(matches(subject(), f({ searchQuery: " angel" }))).toBe(true);
    expect(matches(subject(), f({ searchQuery: "kendra" }))).toBe(false);
  });

  test("a slider at its limit leaves that side open", () => {
    const old = subject({ profile: profile({ age: 76, heightCm: null }) });
    expect(matches(old, f({}))).toBe(true);
    expect(matches(old, f({ minAge: 40 }))).toBe(true);
    expect(matches(old, f({ maxAge: 60 }))).toBe(false);
    expect(matches(old, f({ minHeight: 160 }))).toBe(false);
  });

  test("tags match any value, acts require all", () => {
    expect(matches(subject(), f({ countries: ["DE", "US"] }))).toBe(true);
    expect(matches(subject(), f({ performances: ["Kissing", "Anal"] }))).toBe(false);
  });

  test("an unfetched card is judged by name and card rating only", () => {
    const pending = subject({ profile: null, cardRating: 9 });
    expect(matches(pending, f({ minRating: 8 }))).toBe(true);
    expect(matches(pending, f({ minRating: 9.5 }))).toBe(false);
    expect(matches(pending, f({ boobs: "natural" }))).toBe(false);
    expect(matches(pending, f({ sort: "tallest" }))).toBe(true);
  });
});

test("needsProfile is false when the card answers on its own", () => {
  expect(needsProfile(f({ searchQuery: "a", sort: "name" }), null)).toBe(false);
  expect(needsProfile(f({ minRating: 8 }), 9)).toBe(false);
  expect(needsProfile(f({ minRating: 8 }), null)).toBe(true);
  expect(needsProfile(f({ sort: "tallest" }), 9)).toBe(true);
  expect(needsProfile(f({ hairColors: ["Red"] }), 9)).toBe(true);
});

test("compare puts unknown values last", () => {
  const short = subject({ name: "b", profile: profile({ heightCm: 150 }) });
  const tall = subject({ name: "c", profile: profile({ heightCm: 180 }) });
  const unknown = subject({ name: "a", profile: null });
  const order = (sort: Filters["sort"]) =>
    [unknown, short, tall].sort((a, b) => compare(a, b, sort)).map((s) => s.name);
  expect(order("tallest")).toEqual(["c", "b", "a"]);
  expect(order("shortest")).toEqual(["b", "c", "a"]);
  expect(order("name")).toEqual(["a", "b", "c"]);
});

test("normalizeFilters drops bad saved values", () => {
  expect(normalizeFilters(null)).toEqual(DEFAULT_FILTERS);
  const out = normalizeFilters({
    minAge: 25,
    maxAge: "x",
    sort: "toString",
    ethnicities: ["Asian", 3],
    minFavorites: -2,
  });
  expect(out).toEqual(f({ minAge: 25, ethnicities: ["Asian"] }));
  expect(activeCount(out)).toBe(2);
});

test("cup sizes and nationalities read naturally", () => {
  expect(sortTags("cupSizes", ["DD", "A", "E", "D", "AA"])).toEqual(["AA", "A", "D", "DD", "E"]);
  expect(tagLabel("countries", "DE")).toBe("Germany");
});
