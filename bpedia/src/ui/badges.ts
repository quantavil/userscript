import { ageOf } from "../filters";
import type { BadgeSettings, Profile } from "../types";

function badge(kind: string, text: string, title: string): HTMLSpanElement {
  const span = document.createElement("span");
  span.className = `bp-badge bp-badge-${kind}`;
  span.textContent = text;
  span.title = title;
  return span;
}

/** Overlays stats on a card. Redraws only when the profile has been refreshed. */
export function renderBadges(card: HTMLElement, profile: Profile): void {
  const stamp = String(profile.scrapedAt);
  const current = card.querySelector<HTMLElement>(":scope > .bp-badges");
  if (current?.dataset.stamp === stamp) return;
  current?.remove();

  const row = document.createElement("div");
  row.className = "bp-badges";
  row.dataset.stamp = stamp;

  const age = ageOf(profile);
  if (age !== null) row.append(badge("age", `${age}y`, "Age"));

  const boobs = profile.boobs === "Natural" ? "Nat" : profile.boobs ? "Imp" : "";
  const body = [profile.cup, boobs].filter(Boolean).join(" · ");
  if (body) row.append(badge("body", body, profile.boobs ?? "Cup size"));

  if (profile.country) row.append(badge("country", profile.country, "Nationality"));
  card.append(row);
}

export function applyBadgeSettings(settings: BadgeSettings): void {
  const root = document.documentElement.classList;
  root.toggle("bp-hide-age", !settings.showAge);
  root.toggle("bp-hide-body", !settings.showCupBoobs);
  root.toggle("bp-hide-country", !settings.showCountry);
}
