import { describe, expect, test } from "bun:test";
import { Cache, normalizeProfile } from "../src/cache";
import { DEFAULT_FILTERS } from "../src/filters";
import { ageFrom, isBlockPage, parseProfile } from "../src/parser";
import { profile, profilePage } from "./helpers";

const NOW = Date.parse("2026-12-26T12:00:00");
const parse = (html: string) =>
  parseProfile(new DOMParser().parseFromString(html, "text/html") as unknown as Document, NOW);

const FULL = {
  Age: "48 years old",
  Born: "Monday <a href='/birthdays/18-09'>18th of September</a> <a href='/born-in-the-year/1978'>1978</a>",
  Nationality: '<span class="fi fi-us"></span> (American)',
  Ethnicity: "Caucasian",
  Professions: "Adult Model, Camgirl (former), MILF Porn Star",
  "Hair color": "Brown",
  "Eye color": "Brown",
  Height: "5'2\" (or 157 cm)",
  "Bra/cup size": '34D <a href="#">show conversions</a><span> - UK: 34D</span>',
  Boobs: "Fake/Enhanced",
  Solo: "Masturbation, Dildo",
  "Girl/girl": "Kissing, Dildo",
  Special: "Squirting",
};

describe("parseProfile", () => {
  test("reads a performer page", () => {
    expect(parse(profilePage(FULL))).toEqual({
      v: 2,
      scrapedAt: NOW,
      born: "1978-09-18",
      age: 48,
      country: "US",
      ethnicity: "Caucasian",
      professions: ["adult model", "camgirl", "milf porn star"],
      hair: "Brown",
      eyes: "Brown",
      heightCm: 157,
      cup: "D",
      boobs: "Implants",
      acts: ["Masturbation", "Dildo", "Kissing", "Squirting"],
      rating: 8.8,
      favorites: 2484,
    });
  });

  test("ignores a birth date that disagrees with the printed age", () => {
    expect(parse(profilePage({ ...FULL, Age: "36 years old" }))?.born).toBeNull();
  });

  test("keeps a performer page with no biography", () => {
    expect(parse('<h1 id="babename">Someone</h1>')?.age).toBeNull();
  });

  test("returns null for anything else", () => {
    expect(parse("<title>Access denied</title><h1>Error 1015</h1>")).toBeNull();
  });
});

test("ageFrom turns over on the birthday", () => {
  expect(ageFrom("2000-12-27", NOW)).toBe(25);
  expect(ageFrom("2000-12-26", NOW)).toBe(26);
});

test("isBlockPage spots Cloudflare pages", () => {
  expect(isBlockPage("<title>Access denied | www.babepedia.com used Cloudflare</title>")).toBe(
    true,
  );
  expect(isBlockPage("<title>Just a moment...</title>")).toBe(true);
  expect(isBlockPage("<title>Kendra Lust - Babepedia</title>")).toBe(false);
});

test("converts entries cached by 2.x and rejects junk", () => {
  const old = {
    scrapedAt: 5,
    personal: { age: 20, countryCode: "DE", ethnicity: "Caucasian", professions: ["model"] },
    body: { hairColor: "Red", cup: "B", boobs: "Unknown", heightCm: 165 },
    performances: { solo: ["Kissing"], girlGirl: ["Kissing"], boyGirl: [] },
    rating: { score: 7, favorites: 3 },
  };
  expect(normalizeProfile(old)).toMatchObject({
    v: 2,
    age: 20,
    country: "DE",
    hair: "Red",
    boobs: null,
    acts: ["Kissing"],
    favorites: 3,
  });
  expect(normalizeProfile({ name: "junk" })).toBeNull();
});

test("clearing the cache keeps settings", () => {
  Cache.set("Someone", profile());
  Cache.setFilters({ ...DEFAULT_FILTERS, sort: "name", searchQuery: "abc" });
  Cache.clearProfiles();
  Cache.load();
  expect(Cache.size()).toBe(0);
  expect(Cache.getFilters()).toEqual({ ...DEFAULT_FILTERS, sort: "name" });
});

describe("backup", () => {
  test("round-trips, keeping the newer copy of a profile", () => {
    Cache.clearProfiles();
    Cache.set("Kept", profile({ scrapedAt: 200, age: 40 }));
    Cache.set("Updated", profile({ scrapedAt: 100 }));
    const backup = JSON.parse(Cache.exportData());
    backup.profiles.Kept = profile({ scrapedAt: 100, age: 20 });
    backup.profiles.Updated = profile({ scrapedAt: 300, age: 55 });
    backup.profiles.Added = profile();

    expect(Cache.importData(JSON.stringify(backup))).toBe(2);
    expect(Cache.get("Kept")?.age).toBe(40);
    expect(Cache.get("Updated")?.age).toBe(55);
    expect(Cache.get("Added")).not.toBeNull();
  });

  test("reads a 2.x backup and skips broken entries", () => {
    Cache.clearProfiles();
    const old = {
      version: "2.3.0",
      settings: { filter_settings: { minAge: 25 }, badge_settings: { showAge: false } },
      profiles: {
        Old: { scrapedAt: 1, personal: { age: 22 }, body: {}, performances: {} },
        "bad/slug": profile(),
        Junk: { name: "junk" },
        Odd: { ...profile(), professions: "model", heightCm: "tall" },
      },
    };
    expect(Cache.importData(JSON.stringify(old))).toBe(2);
    expect(Cache.get("Old")?.age).toBe(22);
    expect(Cache.get("Odd")).toMatchObject({ professions: [], heightCm: null });
    expect(Cache.getFilters().minAge).toBe(25);
    expect(Cache.getBadges().showAge).toBe(false);
  });

  test("refuses a file that is not a backup", () => {
    expect(() => Cache.importData("{}")).toThrow();
    expect(() => Cache.importData("not json")).toThrow();
  });
});
