import type { Profile } from "./types";

const MONTHS = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
];

export function ageFrom(born: string, now: number): number {
  const [year, month, day] = born.split("-").map(Number);
  const today = new Date(now);
  const hadBirthday =
    today.getMonth() + 1 > month || (today.getMonth() + 1 === month && today.getDate() >= day);
  return today.getFullYear() - year - (hadBirthday ? 0 : 1);
}

function parseBorn(text: string): string | null {
  const m = text.match(/(\d{1,2})(?:st|nd|rd|th)\s+of\s+([A-Za-z]+)\s+(\d{4})/);
  if (!m) return null;
  const month = MONTHS.indexOf(m[2].toLowerCase()) + 1;
  if (!month) return null;
  return `${m[3]}-${String(month).padStart(2, "0")}-${m[1].padStart(2, "0")}`;
}

const firstNumber = (text: string | null | undefined): number | null => {
  const m = text?.replace(/,/g, "").match(/\d+(?:\.\d+)?/);
  return m ? Number(m[0]) : null;
};

const list = (text: string): string[] =>
  text
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);

/** True for block and interstitial pages served in place of a profile. */
export function isBlockPage(html: string): boolean {
  return /<title>[^<]*(Just a moment|Access denied|Attention Required)/i.test(html);
}

/** Reads a performer page. Returns null when the document is not one. */
export function parseProfile(doc: Document, now = Date.now()): Profile | null {
  const items = doc.querySelectorAll(".info-item");
  if (!items.length && !doc.querySelector("#babename")) return null;

  const profile: Profile = {
    v: 2,
    scrapedAt: now,
    born: null,
    age: null,
    country: null,
    ethnicity: null,
    professions: [],
    hair: null,
    eyes: null,
    heightCm: null,
    cup: null,
    boobs: null,
    acts: [],
    rating: firstNumber(doc.querySelector(".rating-global strong")?.textContent),
    favorites: firstNumber(doc.querySelector(".rating-fav > div")?.textContent),
  };
  const acts = new Set<string>();
  let born: string | null = null;

  for (const item of items) {
    const label = item.querySelector(".label")?.textContent?.trim().replace(/:$/, "").toLowerCase();
    const valueEl = item.querySelector(".value");
    const value = valueEl?.textContent?.replace(/\s+/g, " ").trim();
    if (!label || !valueEl || !value) continue;

    switch (label) {
      case "age":
        profile.age = firstNumber(value);
        break;
      case "born":
        born = parseBorn(value);
        break;
      case "nationality":
        profile.country =
          valueEl
            .querySelector(".fi")
            ?.className.match(/\bfi-([a-z]{2})\b/)?.[1]
            .toUpperCase() ?? null;
        break;
      case "ethnicity":
        profile.ethnicity = value;
        break;
      case "professions":
        profile.professions = list(value.replace(/\((former|active)\)/gi, "").toLowerCase());
        break;
      case "hair color":
        profile.hair = value;
        break;
      case "eye color":
        profile.eyes = value;
        break;
      case "height": {
        const cm = value.match(/(\d+)\s*cm/i);
        const feet = value.match(/(\d+)'\s*(\d+)/);
        if (cm) profile.heightCm = Number(cm[1]);
        else if (feet)
          profile.heightCm = Math.round((Number(feet[1]) * 12 + Number(feet[2])) * 2.54);
        break;
      }
      case "bra/cup size":
        profile.cup = value.match(/^\s*(?:\d+\s*)?([A-Za-z]{1,4})\b/)?.[1].toUpperCase() ?? null;
        break;
      case "boobs":
        if (/real|natural/i.test(value)) profile.boobs = "Natural";
        else if (/implant|fake|augmented|enhanced/i.test(value)) profile.boobs = "Implants";
        break;
      case "solo":
      case "girl/girl":
      case "boy/girl":
      case "special":
        for (const act of list(value)) acts.add(act);
        break;
    }
  }

  profile.acts = [...acts];
  // The printed age stops at death, so only trust the birth date when both agree.
  if (born && (profile.age === null || profile.age === ageFrom(born, now))) profile.born = born;
  return profile;
}
