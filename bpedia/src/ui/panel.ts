import {
  activeCount,
  AGE,
  DEFAULT_FILTERS,
  HEIGHT,
  sortTags,
  TAG_GROUPS,
  TAG_KEYS,
  tagLabel,
} from "../filters";
import { SORTS, type BadgeSettings, type Filters, type Sort, type TagKey } from "../types";
import css from "./panel.css?inline";

export interface PanelView {
  shown: number;
  total: number;
  /** Cards the filters cannot judge until their profile has been fetched. */
  unchecked: number;
  blockedUntil: number;
  tags: Record<TagKey, Map<string, number>>;
  cached: number;
}

export interface PanelOptions {
  filters: Filters;
  badges: BadgeSettings;
  /** `save` is false while a slider or text box is still being edited. */
  onFilters: (filters: Filters, save: boolean) => void;
  onBadges: (badges: BadgeSettings) => void;
  onClearCache: () => void;
  onExport: () => string;
  /** Throws when the file is not a backup. */
  onImport: (json: string) => void;
}

type Attrs = Record<string, string | number | boolean>;

function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Attrs = {},
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) {
    if (value === true) el.setAttribute(name, "");
    else if (value !== false) el.setAttribute(name, String(value));
  }
  el.append(...children);
  return el;
}

function filterIcon(): SVGSVGElement {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(ns, "path");
  path.setAttribute("d", "M10 18h4v-2h-4v2zM3 6v2h18V6H3zm3 7h12v-2H6v2z");
  svg.append(path);
  return svg;
}

const feet = (cm: number) => {
  const inches = Math.round(cm / 2.54);
  return `${Math.floor(inches / 12)}'${inches % 12}"`;
};

const RANGES = [
  {
    title: "Age",
    min: "minAge",
    max: "maxAge",
    limits: AGE,
    format: (lo: number, hi: number) => `${lo} – ${hi >= AGE[1] ? `${hi}+` : hi}`,
  },
  {
    title: "Height",
    min: "minHeight",
    max: "maxHeight",
    limits: HEIGHT,
    format: (lo: number, hi: number) =>
      `${lo} cm (${feet(lo)}) – ${hi >= HEIGHT[1] ? `${hi}+` : hi} cm (${feet(hi)})`,
  },
] as const;

/** Controls where "f" is text or a choice, not a shortcut. */
const TYPING = 'textarea, select, input:not([type="checkbox"], [type="radio"], [type="range"])';

const countdown = (ms: number) => {
  const seconds = Math.ceil(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
};

export function createPanel(options: PanelOptions) {
  const state: Filters = structuredClone(options.filters);
  const badges = { ...options.badges };
  const syncers: (() => void)[] = [];
  let view: PanelView | null = null;
  let timer: ReturnType<typeof setInterval> | undefined;

  const emit = (save: boolean) => {
    for (const sync of syncers) sync();
    options.onFilters(structuredClone(state), save);
  };

  // Search
  const search = h("input", {
    type: "search",
    placeholder: "Search name or alias",
    "aria-label": "Search name or alias",
  });
  search.addEventListener("input", () => {
    state.searchQuery = search.value;
    emit(false);
  });
  search.addEventListener("change", () => emit(true));
  syncers.push(() => {
    if (search.value !== state.searchQuery) search.value = state.searchQuery;
  });

  // Sort
  const sort = h(
    "select",
    {},
    ...Object.entries(SORTS).map(([value, label]) => h("option", { value }, label)),
  );
  sort.addEventListener("change", () => {
    state.sort = sort.value as Sort;
    emit(true);
  });
  syncers.push(() => (sort.value = state.sort));

  // Single choice
  function segmented<K extends "professionFilter" | "boobs">(
    title: string,
    key: K,
    choices: [Filters[K], string][],
  ) {
    const row = h("div", { class: "segmented" });
    for (const [value, label] of choices) {
      const radio = h("input", { type: "radio", name: key, value });
      radio.addEventListener("change", () => {
        state[key] = value;
        emit(true);
      });
      syncers.push(() => (radio.checked = state[key] === value));
      row.append(h("label", {}, radio, h("span", {}, label)));
    }
    return h("fieldset", {}, h("legend", {}, title), row);
  }

  // Ranges
  function range({ title, min, max, limits, format }: (typeof RANGES)[number]) {
    const output = h("output");
    const slider = (key: typeof min | typeof max, label: string) => {
      const input = h("input", {
        type: "range",
        min: limits[0],
        max: limits[1],
        "aria-label": `${label} ${title.toLowerCase()}`,
      });
      input.addEventListener("input", () => {
        state[key] = Number(input.value);
        // Dragging one end past the other pushes it along.
        if (state[min] > state[max]) state[key === min ? max : min] = state[key];
        emit(false);
      });
      input.addEventListener("change", () => emit(true));
      syncers.push(() => (input.value = String(state[key])));
      return input;
    };
    syncers.push(() => (output.textContent = format(state[min], state[max])));
    return h(
      "div",
      { class: "group" },
      h("div", { class: "label" }, title, output),
      h("div", { class: "pair" }, slider(min, "Minimum"), slider(max, "Maximum")),
    );
  }

  const ratingOutput = h("output");
  const rating = h("input", {
    type: "range",
    min: 0,
    max: 10,
    step: 0.1,
    "aria-label": "Minimum rating",
  });
  rating.addEventListener("input", () => {
    state.minRating = Number(rating.value);
    emit(false);
  });
  rating.addEventListener("change", () => emit(true));
  syncers.push(() => {
    rating.value = String(state.minRating);
    ratingOutput.textContent = state.minRating ? `${state.minRating.toFixed(1)}+` : "Any";
  });

  const favorites = h("input", { type: "number", min: 0, step: 100, placeholder: "Any" });
  favorites.addEventListener("input", () => {
    state.minFavorites = Math.max(0, Math.floor(Number(favorites.value) || 0));
    emit(false);
  });
  favorites.addEventListener("change", () => emit(true));
  syncers.push(() => {
    if (Number(favorites.value) !== state.minFavorites)
      favorites.value = state.minFavorites ? String(state.minFavorites) : "";
  });

  // Multiple choice, filled from the profiles on this page
  const groups = TAG_KEYS.map((key) => {
    const chosen = h("em");
    const box = h("div", { class: "chips" });
    const details = h(
      "details",
      { hidden: true, open: state[key].length > 0 },
      h("summary", {}, TAG_GROUPS[key], chosen),
      box,
    );
    const buttons = new Map<string, HTMLButtonElement>();

    const chip = (value: string) => {
      const button = h("button", { type: "button" }, tagLabel(key, value), h("small"));
      button.addEventListener("click", () => {
        state[key] = state[key].includes(value)
          ? state[key].filter((v) => v !== value)
          : [...state[key], value];
        emit(true);
      });
      buttons.set(value, button);
      return button;
    };

    const render = () => {
      const counts = view?.tags[key] ?? new Map<string, number>();
      const values = sortTags(key, [...new Set([...counts.keys(), ...state[key]])]);
      details.hidden = !values.length;
      chosen.textContent = state[key].length ? String(state[key].length) : "";
      values.forEach((value, i) => {
        const button = buttons.get(value) ?? chip(value);
        button.setAttribute("aria-pressed", String(state[key].includes(value)));
        button.lastChild!.textContent = String(counts.get(value) ?? 0);
        // Moving a button drops its focus, so only move ones that are out of place.
        if (box.children[i] !== button) box.insertBefore(button, box.children[i] ?? null);
      });
    };
    syncers.push(render);
    return { details, render };
  });

  // Settings
  const toggles = (
    [
      ["showAge", "Age badge"],
      ["showCupBoobs", "Cup and breast badge"],
      ["showCountry", "Nationality badge"],
    ] as const
  ).map(([key, label]) => {
    const box = h("input", { type: "checkbox" });
    box.checked = badges[key];
    box.addEventListener("change", () => {
      badges[key] = box.checked;
      options.onBadges({ ...badges });
    });
    return h("label", { class: "check" }, box, label);
  });

  const clear = h("button", { type: "button", class: "text-button" }, "Clear cached profiles");
  clear.addEventListener("click", () => {
    if (confirm("Clear cached profiles? They have to be fetched again, slowly."))
      options.onClearCache();
  });
  const cacheNote = h("p", { class: "hint" });

  const exportButton = h("button", { type: "button", class: "text-button" }, "Export backup");
  exportButton.addEventListener("click", () => {
    const url = URL.createObjectURL(new Blob([options.onExport()], { type: "application/json" }));
    h("a", { href: url, download: "bpedia-filter-backup.json" }).click();
    // Revoking at once can cancel the download in some browsers.
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  });
  const file = h("input", { type: "file", accept: ".json,application/json", hidden: true });
  file.addEventListener("change", async () => {
    const json = await file.files?.[0]?.text();
    file.value = "";
    if (json === undefined) return;
    try {
      options.onImport(json);
    } catch {
      alert("That file is not a Babepedia Filter backup.");
    }
  });
  const importButton = h("button", { type: "button", class: "text-button" }, "Import backup");
  importButton.addEventListener("click", () => file.click());

  // Shell
  const summary = h("p", { "aria-live": "polite" });
  const reset = h("button", { type: "button", class: "text-button" }, "Reset");
  reset.addEventListener("click", () => {
    Object.assign(state, structuredClone(DEFAULT_FILTERS));
    emit(true);
  });
  const close = h("button", { type: "button", class: "close", "aria-label": "Close filters" }, "×");
  const notice = h("p", { class: "notice", role: "status", hidden: true });

  const dialog = h(
    "dialog",
    { "aria-label": "Filters", tabindex: -1 },
    h("header", {}, h("div", {}, h("h2", {}, "Filters"), summary), reset, close),
    h(
      "div",
      { class: "body" },
      notice,
      search,
      h("label", { class: "stack" }, h("span", { class: "label" }, "Sort"), sort),
      segmented("Performer", "professionFilter", [
        ["all", "All"],
        ["pornstar", "Porn star"],
        ["non-pornstar", "Not porn"],
      ]),
      segmented("Breasts", "boobs", [
        ["all", "All"],
        ["natural", "Natural"],
        ["implants", "Implants"],
      ]),
      ...RANGES.map(range),
      h("div", { class: "group" }, h("div", { class: "label" }, "Rating", ratingOutput), rating),
      h("label", { class: "stack" }, h("span", { class: "label" }, "Minimum favorites"), favorites),
      ...groups.map((group) => group.details),
      h(
        "details",
        {},
        h("summary", {}, "Settings"),
        h(
          "div",
          { class: "settings" },
          ...toggles,
          h("div", { class: "pair" }, exportButton, importButton, file),
          clear,
          cacheNote,
        ),
      ),
    ),
  );

  const count = h("b");
  const fab = h(
    "button",
    { type: "button", class: "fab", title: "Filters (F)", "aria-label": "Filters" },
    filterIcon(),
    count,
  );
  const pill = h("span", { class: "pill", hidden: true });

  const toggle = () => {
    if (dialog.open) return dialog.close();
    dialog.showModal();
    // Focus the panel itself, so no control is ringed and no phone keyboard opens.
    dialog.focus();
  };
  fab.addEventListener("click", toggle);
  close.addEventListener("click", () => dialog.close());
  // A click on the backdrop lands on the dialog itself, outside its box.
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog && event.clientX < dialog.getBoundingClientRect().left)
      dialog.close();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key.toLowerCase() !== "f" || event.ctrlKey || event.metaKey || event.altKey) return;
    const target = event.composedPath()[0] as HTMLElement;
    if (target.isContentEditable || target.matches(TYPING)) return;
    event.preventDefault();
    toggle();
  });

  const host = h("div", { id: "bp-root" });
  const style = h("style", {}, css);
  host.attachShadow({ mode: "open" }).append(style, h("div", { class: "dock" }, pill, fab), dialog);
  document.body.append(host);

  // Follow the site's lightswitch.
  const syncTheme = () =>
    host.toggleAttribute("data-dark", document.body.classList.contains("lightsoff"));
  new MutationObserver(syncTheme).observe(document.body, { attributeFilter: ["class"] });
  syncTheme();

  function renderStatus(): void {
    if (!view) return;
    const pause = view.blockedUntil - Date.now();
    const waiting = view.unchecked;
    const paused = pause > 0 ? `Babepedia rate limit. Resuming in ${countdown(pause)}.` : "";
    const checking = waiting ? `${waiting} not checked yet.` : "";

    notice.textContent = [paused, checking].filter(Boolean).join(" ");
    notice.hidden = !notice.textContent;
    pill.textContent = paused
      ? `Paused ${countdown(pause)}`
      : waiting
        ? `Checking ${waiting}…`
        : "";
    pill.hidden = !pill.textContent;

    if (pause > 0) timer ??= setInterval(renderStatus, 1000);
    else {
      clearInterval(timer);
      timer = undefined;
    }
  }

  for (const sync of syncers) sync();

  return {
    update(next: PanelView): void {
      view = next;
      const active = activeCount(state);
      count.textContent = String(active);
      count.hidden = !active;
      reset.hidden = !active && state.sort === "site";
      summary.textContent = active
        ? `Showing ${next.shown} of ${next.total}`
        : `${next.total} performers`;
      cacheNote.textContent = `${next.cached} saved on this device.`;
      for (const group of groups) group.render();
      renderStatus();
    },
  };
}
