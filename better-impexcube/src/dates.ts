import { icon, watchDom } from "./dom";
import { anchor } from "./float";

const months = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];
const format = (date: Date) =>
  `${String(date.getDate()).padStart(2, "0")}/${String(date.getMonth() + 1).padStart(2, "0")}/${date.getFullYear()}`;

function parse(value: string): Date | null {
  const text = value.trim().toLowerCase();
  if (text === "today" || /^[+-]\d+$/.test(text)) {
    const result = new Date();
    result.setHours(0, 0, 0, 0);
    if (text !== "today") {
      const delta = Number(text);
      if (Math.abs(delta) > 36500) return null;
      result.setDate(result.getDate() + delta);
    }
    const y = result.getFullYear();
    return y >= 1900 && y <= 2100 && !Number.isNaN(result.getTime())
      ? result
      : null;
  }
  let day: number, month: number, year: number;
  const compact = text.match(/^(\d{2})(\d{2})(\d{4})$/);
  const numeric = text.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{2}|\d{4})$/);
  const named = text.match(
    /^(\d{1,2})[\s./-]*([a-z]+)(?:[\s,./-]+(\d{2}|\d{4}))?$/,
  );
  const iso = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  const parts = compact || numeric;
  if (parts) {
    day = Number(parts[1]);
    month = Number(parts[2]) - 1;
    year = Number(parts[3]);
  } else if (named) {
    day = Number(named[1]);
    month = months.findIndex((m) => named[2]?.startsWith(m.toLowerCase()));
    if (month < 0) return null;
    year = named[3] ? Number(named[3]) : new Date().getFullYear();
  } else if (iso) {
    year = Number(iso[1]);
    month = Number(iso[2]) - 1;
    day = Number(iso[3]);
  } else return null;
  if (year < 100) year += year < 50 ? 2000 : 1900;
  const result = new Date(year, month, day);
  return year >= 1900 &&
    year <= 2100 &&
    result.getFullYear() === year &&
    result.getMonth() === month &&
    result.getDate() === day
    ? result
    : null;
}

function setInvalid(input: HTMLInputElement, invalid: boolean): void {
  input.classList.toggle("invalid", invalid);
  if (invalid) input.setAttribute("aria-invalid", "true");
  else input.removeAttribute("aria-invalid");
}

export function installDates(): void {
  const popup = document.createElement("div");
  popup.className = "impex-calendar-popup";
  popup.hidden = true;
  document.body.append(popup);
  let active: HTMLInputElement | null = null;
  let cleanup: (() => void) | undefined;
  const close = () => {
    popup.hidden = true;
    active = null;
    cleanup?.();
    cleanup = undefined;
  };
  const setDate = (date: Date) => {
    if (!active || active.disabled || active.readOnly) return;
    const input = active;
    input.value = format(date);
    setInvalid(input, false);
    close();
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  };
  const render = (view: Date) => {
    const year = view.getFullYear(),
      month = view.getMonth();
    popup.replaceChildren();
    const header = document.createElement("div");
    header.className = "impex-cal-header";
    for (const [label, action, delta] of [
      ["«", "prev-year", -12],
      ["‹", "prev-month", -1],
      ["›", "next-month", 1],
      ["»", "next-year", 12],
    ] as const) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "impex-cal-nav";
      button.dataset.action = action;
      button.textContent = label;
      button.setAttribute("aria-label", action.replace("-", " "));
      button.addEventListener("click", () =>
        render(new Date(year, month + delta, 1)),
      );
      if (action === "next-month") {
        const title = document.createElement("span");
        title.className = "impex-cal-title";
        title.textContent = `${months[month]} ${year}`;
        header.append(title);
      }
      header.append(button);
    }
    const grid = document.createElement("div");
    grid.className = "impex-cal-grid";
    for (const day of ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"]) {
      const label = document.createElement("span");
      label.textContent = day;
      grid.append(label);
    }
    const first = new Date(year, month, 1).getDay();
    const count =
      Math.ceil((first + new Date(year, month + 1, 0).getDate()) / 7) * 7;
    const selectedFormatted = active?.value
      ? format(parse(active.value) ?? new Date(1900, 0, 1))
      : "";
    for (let i = 0; i < count; i++) {
      const date = new Date(year, month, i - first + 1),
        button = document.createElement("button");
      button.type = "button";
      button.className = "impex-cal-day";
      button.textContent = String(date.getDate());
      button.dataset.date = format(date);
      button.setAttribute("aria-label", format(date));
      if (date.getMonth() !== month) button.classList.add("other-month");
      if (format(date) === format(new Date())) button.classList.add("today");
      if (active && format(date) === selectedFormatted)
        button.classList.add("selected");
      button.addEventListener("click", () => setDate(date));
      grid.append(button);
    }
    const shortcuts = document.createElement("div");
    shortcuts.className = "impex-quick-btns";
    for (const [label, delta] of [
      ["Today", 0],
      ["Yesterday", -1],
    ] as const) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "impex-quick-btn";
      button.textContent = label;
      button.addEventListener("click", () => {
        const date = new Date();
        date.setDate(date.getDate() + delta);
        setDate(date);
      });
      shortcuts.append(button);
    }
    popup.append(header, grid, shortcuts);
  };
  const show = (input: HTMLInputElement, button: HTMLButtonElement) => {
    if (input.disabled || input.readOnly) return;
    if (active === input && !popup.hidden) {
      close();
      return;
    }
    close();
    active = input;
    popup.hidden = false;
    render(parse(input.value) ?? new Date());
    cleanup = anchor(button, popup);
  };
  const outside = (event: Event) => {
    const target = event.target as Node;
    if (
      active &&
      !popup.contains(target) &&
      target !== active &&
      !(target instanceof Element && target.closest(".impex-date-btn"))
    )
      close();
  };
  document.addEventListener("pointerdown", outside);
  document.addEventListener("focusin", outside);
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") close();
  });
  const controls = new WeakSet<HTMLInputElement>();
  const scan = () => {
    document.querySelectorAll<HTMLInputElement>("input").forEach((input) => {
      if (controls.has(input) || !["text", "date"].includes(input.type)) return;
      if (
        !/date/i.test(`${input.id} ${input.name} ${input.placeholder}`) &&
        !input.classList.contains("hasDatepicker") &&
        !input.getAttribute("onblur")?.includes("IsValidDate")
      )
        return;
      if (input.type === "date") return;
      controls.add(input);
      input.classList.add("impex-date-input");
      input.removeAttribute("maxlength");
      if (!input.title)
        input.title =
          "DD/MM/YYYY. Also accepts “18 dec”, “today” or “-1”; ↑ ↓ change the day.";
      const wrapper = document.createElement("span");
      wrapper.className = "impex-date-wrapper";
      input.before(wrapper);
      wrapper.append(input);
      const button = document.createElement("button");
      button.type = "button";
      button.className = "impex-date-btn";
      button.append(
        icon(
          "M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM3 10h18M8 3v4M16 3v4",
        ),
      );
      button.setAttribute("aria-label", "Open calendar");
      wrapper.append(button);
      const sync = () => {
        button.disabled = input.disabled || input.readOnly;
        if (button.disabled && active === input) close();
      };
      new MutationObserver(sync).observe(input, {
        attributes: true,
        attributeFilter: ["disabled", "readonly"],
      });
      sync();
      button.addEventListener("click", () => show(input, button));
      const keyFilter = input.getAttribute("onkeypress") ?? "";
      if (/\b(?:isNumberDateKey|EnterDate)\s*\(/i.test(keyFilter)) {
        input.addEventListener(
          "keypress",
          (event) => {
            if (/^[a-z+ -]$/i.test(event.key)) event.stopImmediatePropagation();
          },
          true,
        );
      }
      const normalize = () => {
        if (!input.value.trim()) {
          setInvalid(input, false);
          return;
        }
        if (input.readOnly || input.disabled) return;
        const date = parse(input.value);
        if (date) {
          input.value = format(date);
          setInvalid(input, false);
        } else setInvalid(input, true);
      };
      input.addEventListener("change", normalize, true);
      input.addEventListener("blur", normalize, true);
      input.addEventListener("keydown", (event) => {
        if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
        if (input.disabled || input.readOnly) return;
        const date = parse(input.value) ?? new Date();
        date.setDate(date.getDate() + (event.key === "ArrowUp" ? 1 : -1));
        input.value = format(date);
        input.dispatchEvent(new Event("input", { bubbles: true }));
        input.dispatchEvent(new Event("change", { bubbles: true }));
        event.preventDefault();
      });
    });
    if (active && !active.isConnected) close();
  };
  watchDom("input", scan);
}
