import { beforeEach, expect, test } from "bun:test";
import { renderBadges } from "../src/ui/badges";
import { profile } from "./helpers";

let card: HTMLElement;

beforeEach(() => {
  card = document.createElement("div") as unknown as HTMLElement;
  card.innerHTML = '<a href="/babe/X"><img><span class="thumbtext">X</span></a>';
});

const text = (selector: string) => card.querySelector(selector)?.textContent;

test("puts the strip inside the link, between photo and caption", () => {
  renderBadges(card, profile({ boobs: "Implants" }), "site", true);
  expect(card.querySelector("a > .bp-frame + .thumbtext")).not.toBeNull();
  expect(card.querySelector(".bp-frame > img + .bp-strip")).not.toBeNull();
  expect(text(".bp-body")).toBe("DIMP");
  expect(card.querySelector<HTMLElement>(".bp-country")?.title).toBe("United States");
});

test("shows the value being sorted by, and only one strip", () => {
  const p = profile({ heightCm: 170, favorites: 6600, rating: 9.01 });
  renderBadges(card, p, "tallest", true);
  expect(text(".bp-sorted")).toBe("170 cm");
  renderBadges(card, p, "favorites", true);
  expect(text(".bp-sorted")).toBe("♥ 6.6K");
  renderBadges(card, p, "youngest", true);
  expect(text(".bp-sorted")).toBe("30y");
  expect(card.querySelectorAll(".bp-frame").length).toBe(1);
  expect(card.querySelectorAll(".bp-strip").length).toBe(1);
});

test("adds a rating only when the card does not print one", () => {
  renderBadges(card, profile(), "rating", true);
  expect(card.querySelector(".bp-sorted")).toBeNull();
  renderBadges(card, profile({ scrapedAt: 1 }), "rating", false);
  expect(text(".bp-sorted")).toBe("★ 8.5");
});
