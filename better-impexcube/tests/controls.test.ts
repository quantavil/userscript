import { expect, test } from "bun:test";
import { Window } from "happy-dom";

const pause = () => new Promise((resolve) => setTimeout(resolve, 80));

test("dropdown keyboard selection fires one change and respects disabled options", async () => {
  const window = new Window({ url: "https://export.impexcube.in/" });
  window.document.body.innerHTML =
    '<span id="port-label">Destination port</span><select id="port" aria-labelledby="port-label"><option value="a">Alpha</option><option value="b">Beta</option><option value="c" disabled>Blocked</option></select>';
  const select = window.document.querySelector("select")!;
  let changes = 0;
  select.onchange = () => {
    changes++;
  };
  Object.assign(globalThis, {
    window,
    document: window.document,
    Element: window.Element,
    HTMLElement: window.HTMLElement,
    Node: window.Node,
    MutationObserver: window.MutationObserver,
    Event: window.Event,
    getComputedStyle: window.getComputedStyle.bind(window),
  });
  const { installDropdowns } = await import("../src/dropdown");
  installDropdowns();
  await pause();
  const trigger =
    window.document.querySelector<HTMLButtonElement>(".bd-trigger")!;
  expect(trigger.parentElement?.contains(select)).toBe(true);
  expect(trigger.title).toBe("Alpha");
  expect(trigger.getAttribute("aria-label")).toBe("Destination port: Alpha");
  window.document.querySelector<HTMLButtonElement>(".bd-trigger")!.click();
  await pause();
  const search = window.document.querySelector<HTMLInputElement>(".bd-search")!;
  search.value = "Beta";
  search.dispatchEvent(new window.Event("input", { bubbles: true }));
  await pause();
  search.dispatchEvent(
    new window.KeyboardEvent("keydown", {
      key: "Enter",
      bubbles: true,
      cancelable: true,
    }),
  );
  expect(select.value).toBe("b");
  expect(trigger.title).toBe("Beta");
  expect(trigger.getAttribute("aria-label")).toBe("Destination port: Beta");
  expect(changes).toBe(1);
  window.document.querySelector<HTMLButtonElement>(".bd-trigger")!.click();
  expect(
    window.document.querySelector(".bd-highlighted span")?.textContent,
  ).toBe("Beta");
  search.value = "Blocked";
  search.dispatchEvent(new window.Event("input", { bubbles: true }));
  await pause();
  search.dispatchEvent(
    new window.KeyboardEvent("keydown", {
      key: "Enter",
      bubbles: true,
      cancelable: true,
    }),
  );
  expect(select.value).toBe("b");
  select.disabled = true;
  await pause();
  expect(
    window.document.querySelector<HTMLButtonElement>(".bd-trigger")!.disabled,
  ).toBe(true);
  await window.happyDOM.abort();
});

test("date controls preserve readonly and month navigation does not skip February", async () => {
  const window = new Window({ url: "https://export.impexcube.in/" });
  window.document.body.innerHTML =
    '<input id="readonlyDate" readonly value="31/01/2024"><input id="invoiceDate" maxlength="10" value="31/01/2024">';
  Object.assign(window, { GM_addStyle: () => {} });
  Object.assign(globalThis, {
    window,
    document: window.document,
    Element: window.Element,
    HTMLElement: window.HTMLElement,
    Node: window.Node,
    MutationObserver: window.MutationObserver,
    Event: window.Event,
    getComputedStyle: window.getComputedStyle.bind(window),
  });
  const nativeInput =
    window.document.querySelector<HTMLInputElement>("#invoiceDate")!;
  let observed = "";
  let changed = "";
  nativeInput.onchange = () => {
    changed = nativeInput.value;
  };
  nativeInput.onblur = () => {
    observed = nativeInput.value;
  };
  const { installDates } = await import("../src/dates");
  installDates();
  await pause();
  const readonly =
    window.document.querySelector<HTMLInputElement>("#readonlyDate")!;
  expect(readonly.readOnly).toBe(true);
  const input =
    window.document.querySelector<HTMLInputElement>("#invoiceDate")!;
  input.value = "18 dec 2024";
  input.dispatchEvent(new window.Event("change", { bubbles: true }));
  expect(changed).toBe("18/12/2024");
  input.dispatchEvent(new window.FocusEvent("blur"));
  expect(observed).toBe("18/12/2024");
  input.value = "31/01/2024";
  input
    .parentElement!.querySelector<HTMLButtonElement>(".impex-date-btn")!
    .click();
  expect(
    [...window.document.querySelectorAll(".impex-quick-btn")].map(
      (button) => button.textContent,
    ),
  ).toEqual(["Today", "Yesterday"]);
  window.document
    .querySelector<HTMLButtonElement>('[data-action="next-month"]')!
    .click();
  expect(window.document.querySelector(".impex-cal-title")!.textContent).toBe(
    "Feb 2024",
  );
  await window.happyDOM.abort();
});

test("dropdown keyboard arrow navigation and focus forwarding", async () => {
  const window = new Window({ url: "https://export.impexcube.in/" });
  window.document.body.innerHTML =
    '<select id="unit"><option value="PCS">Pieces</option><option value="BOX">Boxes</option></select>';
  Object.assign(globalThis, {
    window,
    document: window.document,
    Element: window.Element,
    HTMLElement: window.HTMLElement,
    Node: window.Node,
    MutationObserver: window.MutationObserver,
    Event: window.Event,
    getComputedStyle: window.getComputedStyle.bind(window),
  });
  const { installDropdowns } = await import("../src/dropdown");
  installDropdowns();
  await pause();
  const trigger =
    window.document.querySelector<HTMLButtonElement>(".bd-trigger")!;
  const select = window.document.querySelector<HTMLSelectElement>("#unit")!;
  select.focus();
  expect(window.document.activeElement).toBe(trigger);
  trigger.dispatchEvent(
    new window.KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }),
  );
  await pause();
  const popup = window.document.querySelector<HTMLDivElement>(".bd-dropdown")!;
  expect(popup.hidden).toBe(false);
  const search = window.document.querySelector<HTMLInputElement>(".bd-search")!;
  search.dispatchEvent(
    new window.KeyboardEvent("keydown", { key: "Tab", bubbles: true }),
  );
  expect(popup.hidden).toBe(true);
  expect(window.document.activeElement).toBe(trigger);
  await window.happyDOM.abort();
});

test("date parser handles invalid relative dates and clears error on empty blur", async () => {
  const window = new Window({ url: "https://export.impexcube.in/" });
  window.document.body.innerHTML = '<input id="testDate" value="31/01/2024">';
  Object.assign(window, { GM_addStyle: () => {} });
  Object.assign(globalThis, {
    window,
    document: window.document,
    Element: window.Element,
    HTMLElement: window.HTMLElement,
    Node: window.Node,
    MutationObserver: window.MutationObserver,
    Event: window.Event,
    getComputedStyle: window.getComputedStyle.bind(window),
  });
  const { installDates } = await import("../src/dates");
  installDates();
  await pause();
  const input = window.document.querySelector<HTMLInputElement>("#testDate")!;
  input.value = "+999999999";
  input.dispatchEvent(new window.Event("change", { bubbles: true }));
  expect(input.classList.contains("invalid")).toBe(true);
  input.value = "";
  input.dispatchEvent(new window.FocusEvent("blur"));
  expect(input.classList.contains("invalid")).toBe(false);
  await window.happyDOM.abort();
});

test("theme stylesheets include Job Copy and MainDiv rules", async () => {
  const { file } = await import("bun");
  const siteCss = await file(
    new URL("../src/site-style.css", import.meta.url).pathname,
  ).text();
  const formCss = await file(
    new URL("../src/form-style.css", import.meta.url).pathname,
  ).text();
  expect(siteCss).toContain("#MainDiv");
  expect(siteCss).toContain("--bic-success-bg");
  expect(siteCss).toContain("#ContentPlaceHolder1_lblMessage");
  expect(formCss).toContain("#ContentPlaceHolder1_lblIName");
  expect(formCss).toContain("#ContentPlaceHolder1_btnViewJob");
  expect(formCss).toContain(".grid_scroll-2");
});
