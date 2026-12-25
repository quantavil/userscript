import type { Profile } from "../src/types";

export const profile = (patch: Partial<Profile> = {}): Profile => ({
  v: 2,
  scrapedAt: Date.now(),
  born: null,
  age: 30,
  country: "US",
  ethnicity: "Caucasian",
  professions: ["porn star"],
  hair: "Brown",
  eyes: "Blue",
  heightCm: 170,
  cup: "D",
  boobs: "Natural",
  acts: ["Kissing", "Oral"],
  rating: 8.5,
  favorites: 100,
  ...patch,
});

/** Trimmed from a live profile page. */
export const profilePage = (items: Record<string, string>) => `
  <h1 id="babename">Test Performer</h1>
  <div class="rating-box rating-global"><strong>⭐ 8.8<small>/10</small></strong><small>1,083 votes</small></div>
  <div class="rating-box rating-fav"><div>2,484</div><small>Times Favorited</small></div>
  <div id="personal-info-block"><div class="info-grid">
    ${Object.entries(items)
      .map(
        ([label, value]) =>
          `<div class="info-item"><span class="label">${label}:</span> <span class="value">${value}</span></div>`,
      )
      .join("")}
  </div></div>`;
