import { ageOf, tagLabel } from "../filters";
import type { BadgeSettings, Profile, Sort } from "../types";

const compact = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });

function part(kind: string, title: string, ...children: (Node | string)[]): HTMLSpanElement {
  const span = document.createElement("span");
  span.className = `bp-${kind}`;
  span.title = title;
  span.append(...children);
  return span;
}

/** The number a sort is ordering by, when the strip does not already show it. */
function sortedBy(profile: Profile, sort: Sort, ratingPrinted: boolean): HTMLSpanElement | null {
  const { heightCm, favorites, rating } = profile;
  if ((sort === "tallest" || sort === "shortest") && heightCm !== null)
    return part("sorted", "Height", `${heightCm} cm`);
  if (sort === "favorites" && favorites !== null)
    return part("sorted", `${favorites} favorites`, `♥ ${compact.format(favorites)}`);
  if (sort === "rating" && rating !== null && !ratingPrinted)
    return part("sorted", "Rating out of 10", `★ ${rating.toFixed(1)}`);
  return null;
}

/** Cup size, plus a word for natural or implants when the profile says. */
function body({ cup, boobs }: Profile): HTMLSpanElement | null {
  if (!cup && !boobs) return null;
  const title = [boobs, cup && `cup ${cup}`].filter(Boolean).join(", ");
  const el = part("body", title, cup ?? "");
  if (boobs) {
    const word = boobs === "Natural" ? "nat" : "imp";
    el.append(part(word, title, word.toUpperCase()));
  }
  return el;
}

/** Wraps the card's photo once, so the strip can be pinned to the photo's own box. */
function photoFrame(card: HTMLElement): HTMLElement | null {
  const existing = card.querySelector<HTMLElement>(".bp-frame");
  if (existing) return existing;
  const photo = card.querySelector('a[href*="/babe/"] > img');
  if (!photo) return null;
  const frame = document.createElement("span");
  frame.className = "bp-frame";
  photo.replaceWith(frame);
  frame.append(photo);
  return frame;
}

/**
 * Lays a strip of stats along the bottom of a card's photo. It sits inside the
 * card's link, so clicking it still opens the profile. Redraws only when the
 * profile or the sort changes.
 */
export function renderBadges(
  card: HTMLElement,
  profile: Profile,
  sort: Sort,
  ratingPrinted: boolean,
): void {
  const frame = photoFrame(card);
  const stamp = `${profile.scrapedAt}:${sort}`;
  if (!frame || frame.dataset.stamp === stamp) return;
  frame.dataset.stamp = stamp;
  frame.querySelector(".bp-strip")?.remove();

  const strip = document.createElement("span");
  strip.className = "bp-strip";

  const age = ageOf(profile);
  if (age !== null) {
    const el = part("age", "Age", `${age}y`);
    el.classList.toggle("bp-sorted", sort === "youngest" || sort === "oldest");
    strip.append(el);
  }
  const cup = body(profile);
  if (cup) strip.append(cup);

  const metric = sortedBy(profile, sort, ratingPrinted);
  if (metric) strip.append(metric);
  if (profile.country)
    strip.append(part("country", tagLabel("countries", profile.country), profile.country));

  frame.append(strip);
}

export function applyBadgeSettings(settings: BadgeSettings): void {
  const root = document.documentElement.classList;
  root.toggle("bp-hide-age", !settings.showAge);
  root.toggle("bp-hide-body", !settings.showCupBoobs);
  root.toggle("bp-hide-country", !settings.showCountry);
}
