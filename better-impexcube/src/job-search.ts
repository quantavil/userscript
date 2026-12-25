import { highlight } from "./dom";
import { openWithHandoff, takeHandoff } from "./handoff";
import { type Job, nextPage, parseJobs, rankJobs } from "./job-search-data";

const searchPath = "/efrmJobDetails.aspx";
const copyPath = "/frmCopyEJobDetails.aspx";
const prefix = "better-impexcube:";
const fields = [
  ["a.JobNo", "Job number"],
  ["a.SBNo", "SB number"],
  ["b.ExporterName", "Exporter"],
  ["b.Consignee", "Consignee"],
] as const;
const jobPattern = /^[A-Za-z0-9/_-]{1,100}$/;

type Handoff = { action: "search" | "select" | "copy"; job: string };

function handoff(): boolean {
  const message = takeHandoff(prefix);
  if (message === null) return false;
  let data: Handoff;
  try {
    data = JSON.parse(message) as Handoff;
  } catch {
    return false;
  }
  if (typeof data.job !== "string" || !jobPattern.test(data.job)) return false;
  if (
    data.action === "copy" &&
    location.pathname.toLowerCase() === copyPath.toLowerCase()
  ) {
    const input = document.querySelector<HTMLInputElement>(
      "#ContentPlaceHolder1_txtJobNo",
    );
    if (input) {
      input.value = data.job;
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.focus();
    }
    return false;
  }
  if (location.pathname.toLowerCase() !== searchPath.toLowerCase())
    return false;
  if (data.action === "search") {
    const select = document.querySelector<HTMLSelectElement>(
      "#ContentPlaceHolder1_ddlsearch",
    );
    const input = document.querySelector<HTMLInputElement>(
      "#ContentPlaceHolder1_txtSearch",
    );
    const button = document.querySelector<HTMLInputElement>(
      "#ContentPlaceHolder1_btnSearch",
    );
    if (select && input && button && select.form) {
      select.value = "a.JobNo";
      input.value = data.job;
      window.name =
        prefix + JSON.stringify({ action: "select", job: data.job });
      select.form.requestSubmit(button);
      return true;
    }
  } else if (data.action === "select") {
    const row = Array.from(
      document.querySelectorAll<HTMLTableRowElement>(
        "#ContentPlaceHolder1_gvJobNo tr",
      ),
    ).find(
      (r) => r.querySelector(".jobnomenu")?.textContent?.trim() === data.job,
    );
    const link = row?.querySelector<HTMLAnchorElement>('a[href*="Select$"]');
    if (link) {
      link.click();
      return true;
    }
  }
  return false;
}

function openJob(job: string, action: "search" | "copy"): void {
  openWithHandoff(
    action === "copy" ? copyPath : searchPath,
    prefix + JSON.stringify({ action, job }),
  );
}

export async function searchJobs(
  query: string,
  signal: AbortSignal,
  pageLimit: number,
  progress?: (field: string, page: number) => void,
): Promise<{ jobs: Job[]; partial: boolean }> {
  const response = await fetch(searchPath, { signal });
  if (!response.ok) throw new Error("Search unavailable");
  const doc = new DOMParser().parseFromString(
    await response.text(),
    "text/html",
  );
  const form = doc.querySelector<HTMLFormElement>("form");
  if (!form || !doc.querySelector("#ContentPlaceHolder1_txtSearch"))
    throw new Error("Search session unavailable");
  const jobs = new Map<string, Job>();
  let partial = false;
  for (const [field, label] of fields) {
    let data = new FormData(form);
    data.set("ctl00$ContentPlaceHolder1$ddlsearch", field);
    data.set("ctl00$ContentPlaceHolder1$txtSearch", query);
    data.set("ctl00$ContentPlaceHolder1$btnSearch", "Search");
    for (let pageNumber = 1; pageNumber <= pageLimit; pageNumber++) {
      progress?.(label, pageNumber);
      const result = await fetch(searchPath, {
        method: "POST",
        // ASP.NET search forms hold no file fields, so every value is a string.
        body: new URLSearchParams([...data] as [string, string][]),
        signal,
      });
      if (!result.ok) throw new Error("Search unavailable");
      const page = new DOMParser().parseFromString(
        await result.text(),
        "text/html",
      );
      for (const job of parseJobs(page)) {
        const previous = jobs.get(job.job);
        jobs.set(job.job, {
          ...previous,
          ...job,
          consignee: job.consignee || previous?.consignee,
        });
      }
      const next = nextPage(page, pageNumber + 1);
      if (!next) break;
      if (pageNumber === pageLimit) {
        partial = true;
        break;
      }
      const nextForm = page.querySelector<HTMLFormElement>("form");
      if (!nextForm) throw new Error("Search session unavailable");
      data = new FormData(nextForm);
      data.set("__EVENTTARGET", next.target);
      data.set("__EVENTARGUMENT", next.argument);
    }
  }
  return { jobs: [...jobs.values()], partial };
}

export function installJobSearch(): void {
  if (handoff()) return;
  if (location.pathname.toLowerCase() !== searchPath.toLowerCase()) return;
  const native = document.querySelector<HTMLInputElement>(
    "#ContentPlaceHolder1_txtSearch",
  );
  const select = document.querySelector<HTMLSelectElement>(
    "#ContentPlaceHolder1_ddlsearch",
  );
  const button = document.querySelector<HTMLInputElement>(
    "#ContentPlaceHolder1_btnSearch",
  );
  const label = document.querySelector<HTMLElement>(
    "#ContentPlaceHolder1_lblSearch",
  );
  if (!native || !select || !button || !label || !native.parentElement) return;
  const box = document.createElement("div");
  box.className = "bic-job-search";
  const input = native;
  input.placeholder = "Search job, SB, exporter or consignee  ( / )";
  input.setAttribute("aria-label", "Search jobs");
  input.autocomplete = "off";
  input.style.width = "100%";
  const results = document.createElement("div");
  results.className = "bic-job-results";
  results.hidden = true;
  results.setAttribute("aria-live", "polite");
  input.before(box);
  box.append(input, results);
  // Start with the combined search on an untouched page. Preserve native
  // selections and query text returned after a normal postback.
  if (
    !input.value.trim() &&
    [...select.options].some((option) => option.value === "0")
  )
    select.value = "0";
  const combined = () => !select.value || select.value === "0";
  let timer: ReturnType<typeof setTimeout> | undefined;
  let controller: AbortController | undefined;
  let generation = 0;
  const message = (text: string) => {
    results.replaceChildren();
    const p = document.createElement("div");
    p.className = "bic-job-message";
    p.textContent = text;
    results.append(p);
    results.hidden = false;
  };
  const runSearch = (query: string, current: number, pageLimit: number) => {
    controller?.abort();
    controller = new AbortController();
    const signal = controller.signal;
    message("Searching…");
    const progress = (field: string, page: number) => {
      if (current === generation) message(`Searching ${field}, page ${page}…`);
    };
    void (async () => {
      let result = await searchJobs(query, signal, pageLimit, progress);
      let suggestions = false;
      // The server performs substring search. A short prefix can supply candidates
      // for typo-tolerant matching when the full query returns nothing.
      if (!result.jobs.length && query.length >= 4) {
        result = await searchJobs(
          query.slice(0, 3),
          signal,
          pageLimit,
          progress,
        );
        suggestions = true;
      }
      if (current !== generation) return;
      const jobs = rankJobs(result.jobs, query, suggestions);
      results.replaceChildren();
      if (!jobs.length) {
        message(
          result.partial
            ? "No matches in the pages checked."
            : "No matching jobs found.",
        );
        if (!result.partial) return;
      }
      if (suggestions && jobs.length) {
        const note = document.createElement("div");
        note.className = "bic-job-message";
        note.textContent = "No exact matches. Possible close matches:";
        results.append(note);
      }
      for (const job of jobs) {
        const row = document.createElement("div");
        row.className = "bic-job-result";
        const info = document.createElement("div");
        const title = document.createElement("strong");
        highlight(title, job.job, query);
        const details = document.createElement("small");
        const summary = [
          job.exporter,
          job.consignee ? `Consignee: ${job.consignee}` : "",
          job.sb && `SB ${job.sb}`,
        ]
          .filter(Boolean)
          .join(" · ");
        highlight(details, summary, query);
        info.append(title, details);
        const open = document.createElement("button");
        open.type = "button";
        open.className = "bic-job-open";
        open.textContent = "Open";
        info.addEventListener("click", () => open.click());
        open.addEventListener("click", () => openJob(job.job, "search"));
        const copy = document.createElement("button");
        copy.type = "button";
        copy.textContent = "Copy job";
        copy.addEventListener("click", () => openJob(job.job, "copy"));
        row.append(info, open, copy);
        results.append(row);
      }
      if (result.partial) {
        const note = document.createElement("div");
        note.className = "bic-job-message";
        note.textContent = `Showing up to ${pageLimit} pages per field. `;
        if (pageLimit < 12) {
          const load = document.createElement("button");
          load.type = "button";
          load.textContent = "Load more";
          load.addEventListener("click", () => {
            load.disabled = true;
            const nextGen = ++generation;
            runSearch(query, nextGen, pageLimit + 3);
          });
          note.append(load);
        } else note.append("Refine your search for more results.");
        results.append(note);
      }
      if (jobs.length) {
        const hint = document.createElement("div");
        hint.className = "bic-job-hint";
        hint.textContent = "↑↓ move · Enter open · Esc close";
        results.append(hint);
      }
      results.hidden = false;
    })().catch((error: unknown) => {
      if (
        current === generation &&
        !(error instanceof DOMException && error.name === "AbortError")
      )
        message("Search failed. Check your session and try again.");
    });
  };
  const queueSearch = (immediate = false) => {
    clearTimeout(timer);
    controller?.abort();
    const current = ++generation;
    const query = input.value.trim();
    if (!combined() || query.length < 2) {
      results.hidden = true;
      return;
    }
    if (immediate) runSearch(query, current, 3);
    else timer = setTimeout(() => runSearch(query, current, 3), 500);
  };
  input.addEventListener("input", () => queueSearch());
  select.addEventListener("change", () => queueSearch());
  button.addEventListener("click", (event) => {
    if (combined()) {
      event.preventDefault();
      queueSearch(true);
    }
  });
  // Arrow keys move real focus between result buttons, so Enter and Tab stay native.
  box.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && event.target !== input) {
      input.focus();
      results.hidden = true;
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    if (results.hidden) return;
    const buttons = [
      ...results.querySelectorAll<HTMLButtonElement>(".bic-job-open"),
    ];
    if (!buttons.length) return;
    event.preventDefault();
    const row = (event.target as Element).closest(".bic-job-result");
    const current = buttons.findIndex((b) => row?.contains(b));
    const next = current + (event.key === "ArrowDown" ? 1 : -1);
    if (next < 0) input.focus();
    else buttons[Math.min(next, buttons.length - 1)]?.focus();
  });
  document.addEventListener("keydown", (event) => {
    const target = event.target as Element | null;
    if (
      event.key !== "/" ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey ||
      target?.closest?.("input, textarea, select, [contenteditable]")
    )
      return;
    event.preventDefault();
    input.focus();
    input.select();
  });
  input.addEventListener("keydown", (event) => {
    if (event.key === "Escape") results.hidden = true;
    if (event.key === "Enter" && combined()) {
      event.preventDefault();
      queueSearch(true);
    }
  });
  input.addEventListener("focus", () => {
    if (
      combined() &&
      input.value.trim().length >= 2 &&
      results.childNodes.length
    )
      results.hidden = false;
  });
  document.addEventListener("pointerdown", (event) => {
    if (!box.contains(event.target as Node)) results.hidden = true;
  });
}
