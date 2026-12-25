import { render } from "preact";
import { filterDbk, lookupDbk, type Scheme } from "./dbk-data";
import { highlight, uid, watchDom } from "./dom";
import { anchor } from "./float";

declare const GM_xmlhttpRequest: (options: {
  method: string;
  url: string;
  headers: Record<string, string>;
  data: string;
  timeout: number;
  onload: (response: { status: number; responseText: string }) => void;
  onerror: () => void;
  ontimeout: () => void;
}) => void;
declare const unsafeWindow: Window & {
  $find?: (id: string) => { dispose(): void } | null;
};

const cache = new Map<string, { rows: Scheme[]; expires: number }>();
const attached = new Map<HTMLInputElement, () => void>();
const dbkSelector = 'input[id$="tbProduct_TabPanel1_txtDBKSchNo"]';
const ritcSelector = 'input[id$="tbProduct_TabPanel1_txtRitccode"]';

function post(url: string, body: string): Promise<unknown> {
  return new Promise((resolve, reject) =>
    GM_xmlhttpRequest({
      method: "POST",
      url,
      data: body,
      timeout: 15000,
      headers: { "Content-Type": "application/json; charset=utf-8" },
      onload: (response) => {
        try {
          if (response.status < 200 || response.status >= 300)
            throw new Error("Request failed");
          resolve(JSON.parse(response.responseText));
        } catch (error) {
          reject(error);
        }
      },
      onerror: () => reject(new Error("Network error")),
      ontimeout: () => reject(new Error("Request timed out")),
    }),
  );
}

function attach(input: HTMLInputElement) {
  if (attached.has(input)) return;

  const host = document.createElement("div");
  host.className = "bic-dbk-popup";
  host.hidden = true;
  host.id = uid("bic-dbk");
  document.body.append(host);
  input.setAttribute("aria-autocomplete", "list");
  input.setAttribute("aria-controls", host.id);
  input.setAttribute("aria-expanded", "false");
  let rows: Scheme[] = [];
  let active = -1;
  let currentRitc = "";
  let state = "";
  let request = 0;
  let cleanup: (() => void) | undefined;
  let nativeDisposed = false;
  let selecting = false;
  // A field that already holds a code lists every scheme until the user types.
  let typed = false;
  const query = () => (typed ? input.value.trim() : "");
  const shown = () => filterDbk(rows, query());
  const marked = (text: string) => (element: Element | null) => {
    if (element) highlight(element, text, query());
  };
  let blurTimer: ReturnType<typeof setTimeout> | undefined;
  const getRitc = () =>
    document.querySelector<HTMLInputElement>(ritcSelector)?.value.trim() ?? "";

  function close() {
    clearTimeout(blurTimer);
    blurTimer = undefined;
    host.hidden = true;
    input.setAttribute("aria-expanded", "false");
    input.removeAttribute("aria-activedescendant");
    cleanup?.();
    cleanup = undefined;
  }
  function select(row: Scheme) {
    if (input.disabled || input.readOnly || getRitc() !== currentRitc)
      return close();
    input.value = row.code;
    close();
    selecting = true;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
    selecting = false;
  }
  function draw() {
    if (host.hidden) return;
    const visible = shown();
    if (active >= visible.length) active = visible.length - 1;
    render(
      <div class="bic-dbk-list" role="listbox" aria-label="DBK schemes">
        {state ? (
          <div class="bic-dbk-message" role="status">
            {state}
          </div>
        ) : visible.length === 0 ? (
          <div class="bic-dbk-message" role="status">
            No matching DBK schemes
          </div>
        ) : (
          [
            <div class="bic-dbk-head" key="head" role="presentation">
              <span>
                {visible.length} scheme{visible.length === 1 ? "" : "s"} · RITC{" "}
                {currentRitc}
              </span>
              <span>↑↓ Enter</span>
            </div>,
            ...visible.map((row, index) => (
              <div
                id={`${host.id}-${index}`}
                key={row.code}
                role="option"
                tabIndex={-1}
                aria-selected={active === index}
                aria-current={row.code === input.value.trim() || undefined}
                class={`bic-dbk-option ${active === index ? "is-active" : ""}`}
                onMouseDown={(event) => {
                  event.preventDefault();
                  select(row);
                }}
              >
                <span class="bic-dbk-code" ref={marked(row.code)} />
                <span
                  class="bic-dbk-description"
                  ref={marked(row.description)}
                />
                <span class="bic-dbk-rate">
                  {row.rate ? `${row.rate}%` : ""}
                </span>
              </div>
            )),
          ]
        )}
      </div>,
      host,
    );
    if (active >= 0 && visible[active])
      input.setAttribute("aria-activedescendant", `${host.id}-${active}`);
    else input.removeAttribute("aria-activedescendant");
  }
  async function refresh() {
    const ritc = getRitc();
    const serial = ++request;
    currentRitc = ritc;
    active = -1;
    rows = [];
    if (!/^\d{8}$/.test(ritc)) {
      state = "Enter an 8-digit RITC number first";
      draw();
      return;
    }
    const saved = cache.get(ritc);
    if (saved && saved.expires > Date.now()) {
      rows = saved.rows;
      state = "";
      draw();
      return;
    }
    state = "Loading DBK schemes…";
    draw();
    try {
      const found = await lookupDbk(ritc, post);
      if (serial !== request || getRitc() !== ritc || !input.isConnected)
        return;
      cache.set(ritc, { rows: found, expires: Date.now() + 5 * 60_000 });
      rows = found;
      state = found.length ? "" : "No DBK schemes found for this RITC";
    } catch {
      if (serial !== request || getRitc() !== ritc) return;
      state = "Could not load DBK schemes. Reopen to retry.";
    }
    draw();
  }
  function open() {
    if (input.disabled || input.readOnly) return;
    if (host.hidden) typed = false;
    clearTimeout(blurTimer);
    blurTimer = undefined;
    if (!nativeDisposed) {
      const id = input.id.replace(/txtDBKSchNo$/, "AutoCompleteExtender3");
      const behavior = unsafeWindow.$find?.(id);
      if (behavior) {
        behavior.dispose();
        nativeDisposed = true;
      }
    }
    host.hidden = false;
    input.setAttribute("aria-expanded", "true");
    cleanup ??= anchor(input, host, (width) => Math.max(width, 330));
    void refresh();
  }
  input.addEventListener("focus", open);
  input.addEventListener("input", () => {
    if (selecting) return;
    const closed = host.hidden;
    if (closed) open();
    typed = true;
    if (closed) draw();
    else if (getRitc() !== currentRitc) void refresh();
    else {
      active = -1;
      draw();
    }
  });
  input.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      close();
      return;
    }
    if (event.key === "ArrowDown" && host.hidden) {
      event.preventDefault();
      open();
      return;
    }
    if (host.hidden) return;
    const visible = shown();
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      event.stopImmediatePropagation();
      active = Math.max(
        0,
        Math.min(
          visible.length - 1,
          active + (event.key === "ArrowDown" ? 1 : -1),
        ),
      );
      draw();
      host.querySelector(".is-active")?.scrollIntoView({ block: "nearest" });
    } else if (event.key === "Enter" && active >= 0 && visible[active]) {
      event.preventDefault();
      event.stopImmediatePropagation();
      select(visible[active]);
    } else if (event.key === "Tab") close();
  });
  input.addEventListener("blur", () => {
    blurTimer = setTimeout(close, 120);
  });
  const outside = (event: Event) => {
    if (event.target !== input && !host.contains(event.target as Node)) close();
  };
  const ritcChanged = (event: Event) => {
    if (
      event.target instanceof Element &&
      event.target.matches(ritcSelector) &&
      !host.hidden
    )
      void refresh();
  };
  document.addEventListener("pointerdown", outside);
  document.addEventListener("input", ritcChanged);
  document.addEventListener("change", ritcChanged);
  attached.set(input, () => {
    clearTimeout(blurTimer);
    request++;
    close();
    render(null, host);
    host.remove();
    document.removeEventListener("pointerdown", outside);
    document.removeEventListener("input", ritcChanged);
    document.removeEventListener("change", ritcChanged);
  });
}

export function installDbk() {
  watchDom(dbkSelector, () => {
    for (const [input, dispose] of attached) {
      if (!input.isConnected) {
        dispose();
        attached.delete(input);
      }
    }
    document.querySelectorAll<HTMLInputElement>(dbkSelector).forEach(attach);
  });
}
