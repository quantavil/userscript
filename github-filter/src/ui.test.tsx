import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";
import { HOST_ID, OPEN_ATTR } from "./config";
import { type AppControl, mountApp } from "./ui";

let app: AppControl;
let root: ShadowRoot;

const tick = () => new Promise(resolve => setTimeout(resolve, 20));
const $ = <T extends HTMLElement = HTMLElement>(selector: string) => root.querySelector<T>(selector)!;
const byText = (selector: string, text: string) =>
  [...root.querySelectorAll<HTMLButtonElement>(selector)].find(el => el.textContent?.trim() === text)!;
const type = async (selector: string, value: string) => {
  const input = $<HTMLInputElement>(selector);
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true }));
  await tick();
};
const query = () => [...root.querySelectorAll(".ghf-tape-chip")].map(chip => chip.textContent);

beforeAll(() => {
  (window as any).happyDOM.setURL("https://github.com/topics/cli");
  app = mountApp();
  root = document.getElementById(HOST_ID)!.shadowRoot!;
});

afterAll(() => document.getElementById(HOST_ID)?.remove());

describe("app", () => {
  it("is available outside search pages, outside <body>", () => {
    expect(document.getElementById(HOST_ID)!.parentElement).toBe(document.documentElement);
    expect($(".ghf-fab")).toBeTruthy();
  });

  it("opens from the button, prefilled from the page", async () => {
    $(".ghf-fab").click();
    await tick();

    expect($<HTMLDialogElement>("dialog").open).toBe(true);
    expect(document.documentElement.hasAttribute(OPEN_ATTR)).toBe(true);
    expect(query()).toEqual(["topic:cli"]);
  });

  it("builds the query from fields and chips", async () => {
    await type("#ghf-owner", "sindresorhus");
    byText(".ghf-chip", "Rust").click();
    await tick();

    expect(query()).toEqual(["user:sindresorhus", "language:Rust", "topic:cli"]);
  });

  it("saves, loads and deletes a preset", async () => {
    await type('input[aria-label="Preset name"]', "mine");
    byText(".ghf-btn", "Save").click();
    await tick();
    byText(".ghf-btn", "Reset").click();
    await tick();
    expect(query()).toEqual([]);

    $('[aria-label="Load preset mine"]').click();
    await tick();
    expect(query()).toEqual(["user:sindresorhus", "language:Rust", "topic:cli"]);

    $('[aria-label="Delete preset mine"]').click();
    await tick();
    $('[aria-label="Confirm delete preset mine"]').click();
    await tick();
    expect(root.querySelector('[aria-label="Load preset mine"]')).toBeNull();
  });

  it("keeps unsent edits when reopened on the same page", async () => {
    app.toggle();
    await tick();
    expect(document.documentElement.hasAttribute(OPEN_ATTR)).toBe(false);
    app.toggle();
    await tick();
    expect(query()).toContain("user:sindresorhus");
    app.toggle();
  });

  it("keeps keystrokes away from GitHub's hotkeys", () => {
    let leaked = 0;
    const listener = () => leaked++;
    document.addEventListener("keydown", listener);
    $("#ghf-owner").dispatchEvent(new KeyboardEvent("keydown", { key: "s", bubbles: true, composed: true }));
    document.removeEventListener("keydown", listener);

    expect(leaked).toBe(0);
  });

  it("can hide the floating button", async () => {
    app.toggleButton();
    await tick();
    expect(root.querySelector(".ghf-fab")).toBeNull();
    app.toggleButton();
    await tick();
    expect(root.querySelector(".ghf-fab")).toBeTruthy();
  });
});
