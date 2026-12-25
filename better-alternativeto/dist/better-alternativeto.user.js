// ==UserScript==
// @name         Better AlternativeTo
// @namespace    https://github.com/quantavil/userscript/
// @version      1.2.0
// @author       quantavil
// @description  Website, GitHub and app-store links on every card (with last-push age), a pinned filter and sort bar, and a header dark-mode button for AlternativeTo.
// @license      GPL-3.0-or-later
// @downloadURL  https://raw.githubusercontent.com/quantavil/userscript/main/better-alternativeto/dist/better-alternativeto.user.js
// @updateURL    https://raw.githubusercontent.com/quantavil/userscript/main/better-alternativeto/dist/better-alternativeto.user.js
// @match        *://*.alternativeto.net/*
// @noframes
// ==/UserScript==

(function() {
	"use strict";
	var LINKS_KEY = "\"externalLinks\":";
	function readArray(text, from) {
		if (text[from] !== "[") return null;
		let depth = 0;
		let quoted = false;
		for (let i = from; i < text.length; i++) {
			const c = text[i];
			if (quoted) {
				if (c === "\\") i++;
				else if (c === "\"") quoted = false;
			} else if (c === "\"") quoted = true;
			else if (c === "[") depth++;
			else if (c === "]" && --depth === 0) return text.slice(from, i + 1);
		}
		return null;
	}
	function parseRepo(rsc) {
		const main = rsc.indexOf("\"mainItem\":{");
		if (main < 0) return void 0;
		const meta = /"itemMetaData":(\{[^{}]*\})/.exec(rsc.slice(main));
		if (!meta) return void 0;
		try {
			const raw = JSON.parse(meta[1]);
			const pushedAt = Date.parse(raw.ghPushedAt ?? "");
			if (!(pushedAt > 0)) return void 0;
			return {
				pushedAt,
				archived: raw.ghArchived === true
			};
		} catch {
			return;
		}
	}
	function parseAbout(rsc) {
		const at = rsc.indexOf(LINKS_KEY);
		const array = at < 0 ? null : readArray(rsc, at + 16);
		if (!array) return null;
		try {
			return {
				links: JSON.parse(array).filter((l) => Boolean(l?.name && l.type && /^https?:\/\//i.test(l.url ?? ""))),
				repo: parseRepo(rsc)
			};
		} catch {
			return null;
		}
	}
	function repoNote(repo, now) {
		if (repo.archived) return {
			text: "archived",
			stale: true
		};
		const days = Math.max(0, Math.floor((now - repo.pushedAt) / 864e5));
		let text = "today";
		if (days >= 365) text = `${Math.floor(days / 365)}y`;
		else if (days >= 30) text = `${Math.floor(days / 30)}mo`;
		else if (days >= 1) text = `${days}d`;
		return {
			text,
			stale: days >= 365
		};
	}
	function slugFromHref(href) {
		const m = /\/software\/([^/?#]+)/.exec(href ?? "");
		return m ? m[1] : null;
	}
	function parseLikes(text) {
		const m = /(\d[\d,]*)/.exec(text ?? "");
		return m ? Number(m[1].replace(/,/g, "")) : 0;
	}
	var EMPTY_FILTER = {
		query: "",
		minLikes: 0,
		maxLikes: NaN,
		needsSource: false,
		needsOfficial: false
	};
	function restoreFilter(raw) {
		try {
			const saved = JSON.parse(raw ?? "");
			return {
				query: typeof saved.query === "string" ? saved.query : "",
				minLikes: typeof saved.minLikes === "number" ? saved.minLikes : 0,
				maxLikes: typeof saved.maxLikes === "number" ? saved.maxLikes : NaN,
				needsSource: saved.needsSource === true,
				needsOfficial: saved.needsOfficial === true
			};
		} catch {
			return { ...EMPTY_FILTER };
		}
	}
	function isFilterActive(f) {
		return f.query !== "" || f.minLikes > 0 || !Number.isNaN(f.maxLikes) || f.needsSource || f.needsOfficial;
	}
	function matchesFilter(card, f) {
		if (f.query) {
			const hay = `${card.title} ${card.description}`.toLowerCase();
			for (const term of f.query.toLowerCase().split(/\s+/)) if (term.startsWith("-")) {
				if (term.length > 1 && hay.includes(term.slice(1))) return false;
			} else if (term && !hay.includes(term)) return false;
		}
		if (card.likes < f.minLikes) return false;
		if (!Number.isNaN(f.maxLikes) && card.likes > f.maxLikes) return false;
		if (f.needsSource || f.needsOfficial) {
			if (!card.links) return true;
			if (f.needsSource && !card.links.some((l) => l.type === "Source")) return false;
			if (f.needsOfficial && !card.links.some((l) => l.type === "Official")) return false;
		}
		return true;
	}
	var FACET_LABELS = {
		category: "Category",
		platform: "Platform",
		license: "License",
		"license-opensource": "Licensing",
		cost: "Cost",
		feature: "Feature",
		"feature-app-types": "App Type",
		"feature-properties": "Property",
		property: "Property",
		origin: "Origin",
		tag: "Tag",
		other: "Other",
		q: "Search"
	};
	var NOT_FACETS = new Set([
		"p",
		"page",
		"sort"
	]);
	function activeFacets(search) {
		const out = [];
		for (const [key, value] of new URLSearchParams(search)) {
			if (NOT_FACETS.has(key) || !value) continue;
			out.push({
				key,
				value,
				label: FACET_LABELS[key] ?? key
			});
		}
		return out;
	}
	function firstPage(url) {
		url.searchParams.delete("p");
		url.searchParams.delete("page");
		return url.toString();
	}
	function urlWithoutFacet(href, key, value) {
		const url = new URL(href);
		const kept = [...url.searchParams].filter(([k, v]) => !(k === key && v === value));
		url.search = new URLSearchParams(kept).toString();
		return firstPage(url);
	}
	function urlWithSort(href, sort) {
		const url = new URL(href);
		if (sort) url.searchParams.set("sort", sort);
		else url.searchParams.delete("sort");
		return firstPage(url);
	}
	var FILTER_KEY = "bat:filter";
	var COMPACT_KEY = "bat:compact";
	var SORTS = [
		["", "Rank"],
		["likes", "Likes"],
		["popular", "Popular"],
		["addeddate", "Added"],
		["views", "Views"]
	];
	function el(tag, props = {}, children = []) {
		const node = Object.assign(document.createElement(tag), props);
		node.append(...children);
		return node;
	}
	function readStore(store, key) {
		try {
			return window[store].getItem(key);
		} catch {
			return null;
		}
	}
	function writeStore(store, key, value) {
		try {
			window[store].setItem(key, value);
		} catch {}
	}
	function navigate(href) {
		const router = window.next?.router;
		const url = new URL(href);
		if (router?.push) router.push(url.pathname + url.search);
		else location.assign(href);
	}
	var panel = () => document.querySelector("[data-testid=\"app-filter-bar\"]");
	function siteNav() {
		return document.querySelector("[data-testid=\"app-filter-bar-wrapper\"]")?.closest("nav") ?? null;
	}
	var current = null;
	function setPanelOpen(open) {
		document.documentElement.classList.toggle("bat-panel-open", open);
		current?.button.setAttribute("aria-expanded", String(open));
	}
	function closePanel() {
		setPanelOpen(false);
	}
	var isOpen = () => document.documentElement.classList.contains("bat-panel-open");
	document.addEventListener("click", (event) => {
		if (!isOpen() || !current) return;
		const path = event.composedPath();
		const nav = siteNav();
		const outside = !path.includes(current.bar) && !(nav && path.includes(nav));
		const collapsed = path.some((n) => n instanceof Element && n.getAttribute("aria-label") === "Hide all filters");
		if (outside || collapsed) closePanel();
	});
	document.addEventListener("keydown", (event) => {
		if (event.key === "Escape") closePanel();
		if (event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey) return;
		const target = event.target;
		if (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
		if (!current?.bar.isConnected) return;
		event.preventDefault();
		current.search.focus({ preventScroll: true });
	});
	function measure() {
		const header = document.querySelector("header");
		const top = header && getComputedStyle(header).position === "sticky" ? header.offsetHeight : 0;
		document.documentElement.style.setProperty("--bat-top", `${top}px`);
	}
	window.addEventListener("resize", measure, { passive: true });
	function revealPanel(bar) {
		setPanelOpen(true);
		const target = panel();
		if (!target) return;
		const offset = (document.querySelector("header")?.offsetHeight ?? 0) + bar.offsetHeight + 10;
		const rect = target.getBoundingClientRect();
		if (rect.top < offset || rect.top > window.innerHeight) window.scrollBy({
			top: rect.top - offset,
			behavior: "smooth"
		});
	}
	function openPanel(bar) {
		if (panel()) {
			revealPanel(bar);
			return;
		}
		document.querySelector("[data-testid=\"popular-filters\"] button[aria-label=\"Show all filters\"]")?.click();
		let tries = 0;
		const timer = window.setInterval(() => {
			if (!panel() && ++tries <= 40) return;
			clearInterval(timer);
			if (panel()) revealPanel(bar);
		}, 50);
	}
	function mountFilterBar(nav, onChange) {
		const filter = restoreFilter(readStore("sessionStorage", FILTER_KEY));
		const search = el("input", {
			type: "search",
			className: "bat-search",
			placeholder: "Filter this page…  ( / )",
			title: "Words that must all appear; prefix a word with - to exclude it",
			ariaLabel: "Filter apps on this page"
		});
		const likes = (placeholder, label) => el("input", {
			type: "number",
			min: "0",
			placeholder,
			ariaLabel: label
		});
		const minLikes = likes("min", "Minimum likes");
		const maxLikes = likes("max", "Maximum likes");
		const toggle = (text) => el("button", {
			type: "button",
			className: "bat-toggle",
			textContent: text
		});
		const site = toggle("Has website");
		const source = toggle("Has source");
		const view = toggle("Compact");
		view.hidden = true;
		const sort = el("select", {
			className: "bat-sort",
			ariaLabel: "Sort apps"
		}, SORTS.map(([value, label]) => el("option", {
			value,
			textContent: `Sort: ${label}`
		})));
		const reset = el("button", {
			type: "button",
			className: "bat-reset",
			textContent: "Reset"
		});
		const filtersBtn = el("button", {
			type: "button",
			className: "bat-filters-btn",
			textContent: "Filters",
			title: "Show or hide the site’s filter panel"
		});
		filtersBtn.setAttribute("aria-expanded", String(isOpen()));
		const count = el("span", { className: "bat-count" });
		const chips = el("div", { className: "bat-chips" });
		const bar = el("div", { className: "bat-bar" }, [
			search,
			el("div", { className: "bat-tools" }, [
				el("span", { className: "bat-likes" }, [
					minLikes,
					el("span", { textContent: "–" }),
					maxLikes
				]),
				site,
				source,
				sort,
				view,
				reset
			]),
			filtersBtn,
			count,
			chips
		]);
		function paint() {
			search.value = filter.query;
			minLikes.value = filter.minLikes ? String(filter.minLikes) : "";
			maxLikes.value = Number.isNaN(filter.maxLikes) ? "" : String(filter.maxLikes);
			site.setAttribute("aria-pressed", String(filter.needsOfficial));
			source.setAttribute("aria-pressed", String(filter.needsSource));
		}
		function commit() {
			reset.hidden = !isFilterActive(filter);
			writeStore("sessionStorage", FILTER_KEY, JSON.stringify(filter));
			onChange();
		}
		let debounce = 0;
		search.addEventListener("input", () => {
			clearTimeout(debounce);
			debounce = window.setTimeout(() => {
				filter.query = search.value.trim();
				commit();
			}, 140);
		});
		const readLikes = () => {
			filter.minLikes = Number(minLikes.value) || 0;
			filter.maxLikes = maxLikes.value === "" ? NaN : Number(maxLikes.value);
			commit();
		};
		minLikes.addEventListener("input", readLikes);
		maxLikes.addEventListener("input", readLikes);
		const wire = (node, key) => {
			node.addEventListener("click", () => {
				filter[key] = !filter[key];
				paint();
				commit();
			});
		};
		wire(site, "needsOfficial");
		wire(source, "needsSource");
		reset.addEventListener("click", () => {
			clearTimeout(debounce);
			Object.assign(filter, EMPTY_FILTER);
			paint();
			commit();
		});
		sort.addEventListener("change", () => navigate(urlWithSort(location.href, sort.value)));
		filtersBtn.addEventListener("click", () => {
			if (isOpen() && panel()) closePanel();
			else openPanel(bar);
		});
		const siteViewButton = (name) => document.querySelector(`button[aria-label="${name} view"]`);
		let attempts = 0;
		function syncView() {
			const compact = siteViewButton("Compact");
			view.hidden = !compact;
			if (!compact) return;
			const wanted = readStore("localStorage", COMPACT_KEY) === "1";
			const pressed = compact.getAttribute("aria-pressed") === "true";
			view.setAttribute("aria-pressed", String(pressed));
			if (wanted && !pressed && attempts < 5) {
				attempts++;
				compact.click();
				window.setTimeout(syncView, 600);
			}
		}
		view.addEventListener("click", () => {
			const compact = view.getAttribute("aria-pressed") !== "true";
			writeStore("localStorage", COMPACT_KEY, compact ? "1" : "0");
			view.setAttribute("aria-pressed", String(compact));
			siteViewButton(compact ? "Compact" : "Expanded")?.click();
		});
		function refresh() {
			attempts = 0;
			sort.value = new URLSearchParams(location.search).get("sort") ?? "";
			chips.replaceChildren(...activeFacets(location.search).map((facet) => {
				const link = el("a", {
					className: "bat-facet",
					href: urlWithoutFacet(location.href, facet.key, facet.value),
					title: `Remove ${facet.label}: ${facet.value}`
				}, [el("b", { textContent: facet.label }), facet.value]);
				link.addEventListener("click", (event) => {
					if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
					event.preventDefault();
					navigate(link.href);
				});
				return link;
			}));
		}
		nav.before(bar);
		current = {
			bar,
			search,
			button: filtersBtn
		};
		paint();
		reset.hidden = !isFilterActive(filter);
		refresh();
		measure();
		return {
			element: bar,
			filter,
			refresh,
			syncView,
			setCount: (text, filtering) => {
				if (count.textContent !== text) count.textContent = text;
				count.toggleAttribute("data-filtering", filtering);
			}
		};
	}
	var CACHE_PREFIX = "bat:v2:";
	var OLD_PREFIX = "bat:links:";
	var CACHE_TTL_MS = 6048e5;
	var MAX_CONCURRENT = 4;
	function readCache(key) {
		try {
			const entry = JSON.parse(localStorage.getItem(key) ?? "");
			return Date.now() - entry.t <= CACHE_TTL_MS && Array.isArray(entry.d.links) ? entry.d : null;
		} catch {
			return null;
		}
	}
	function pruneCache() {
		try {
			for (const key of Object.keys(localStorage)) if (key.startsWith(OLD_PREFIX) || key.startsWith(CACHE_PREFIX) && !readCache(key)) localStorage.removeItem(key);
		} catch {}
	}
	var inflight = new Map();
	var queue = [];
	var running = 0;
	function pump() {
		while (running < MAX_CONCURRENT && queue.length) {
			running++;
			queue.shift()();
		}
	}
	async function fetchApp(slug) {
		try {
			const res = await fetch(`/software/${slug}/about/`, {
				headers: { RSC: "1" },
				signal: AbortSignal.timeout(2e4)
			});
			const data = res.ok ? parseAbout(await res.text()) : null;
			if (data) try {
				localStorage.setItem(CACHE_PREFIX + slug, JSON.stringify({
					t: Date.now(),
					d: data
				}));
			} catch {}
			return data;
		} catch {
			return null;
		}
	}
	function getApp(slug) {
		const cached = readCache(CACHE_PREFIX + slug);
		if (cached) return Promise.resolve(cached);
		let promise = inflight.get(slug);
		if (!promise) {
			promise = new Promise((resolve) => {
				queue.push(() => {
					fetchApp(slug).then((data) => {
						running--;
						inflight.delete(slug);
						resolve(data);
						pump();
					});
				});
			});
			inflight.set(slug, promise);
			pump();
		}
		return promise;
	}
	var TYPE_ORDER = [
		"Official",
		"Source",
		"Appstore",
		"Social"
	];
	function shortLabel(link) {
		if (link.type === "Official") return "Website";
		return link.name.replace(/\s*(App\s*)?Store\b/i, "").replace(/\s*Repository\b/i, "").replace(/\s*Platform\b/i, "").trim() || link.name;
	}
	function row(state = "") {
		const node = document.createElement("div");
		node.className = state ? `bat-links bat-links-${state}` : "bat-links";
		return node;
	}
	function button(text, onClick) {
		const node = document.createElement("button");
		node.type = "button";
		node.className = "bat-chip bat-chip-button";
		node.textContent = text;
		node.addEventListener("click", onClick);
		return node;
	}
	function chip(link, data) {
		const a = document.createElement("a");
		a.className = `bat-chip bat-chip-${link.type.toLowerCase()}`;
		a.href = link.url;
		a.target = "_blank";
		a.rel = "nofollow noopener noreferrer";
		a.title = `${link.name} — ${link.url}`;
		a.textContent = shortLabel(link);
		if (data.repo && link.type === "Source" && /\/\/(www\.)?github\.com\//i.test(link.url)) {
			const { text, stale } = repoNote(data.repo, Date.now());
			const note = document.createElement("span");
			note.className = stale ? "bat-note bat-note-stale" : "bat-note";
			note.textContent = text;
			a.append(note);
			const day = new Date(data.repo.pushedAt).toISOString().slice(0, 10);
			a.title += `\nLast push ${day}${data.repo.archived ? ", repository archived" : ""}`;
		}
		return a;
	}
	var pendingRow = () => row("pending");
	function failedRow(retry) {
		const node = row("failed");
		node.append(button("Links unavailable — retry", retry));
		return node;
	}
	function linkRow(data) {
		if (!data.links.length) {
			const node = row("empty");
			node.textContent = "No external links listed";
			return node;
		}
		const node = row();
		const sorted = data.links.toSorted((a, b) => TYPE_ORDER.indexOf(a.type) - TYPE_ORDER.indexOf(b.type));
		const social = sorted.filter((l) => l.type === "Social");
		const folded = social.length > 1 ? social : [];
		for (const link of sorted) if (!folded.includes(link)) node.append(chip(link, data));
		if (folded.length) {
			const more = button(`+${folded.length} social`, () => {
				more.replaceWith(...folded.map((link) => chip(link, data)));
			});
			more.title = folded.map((l) => l.name).join(", ");
			node.append(more);
		}
		return node;
	}
	var CSS = `
:root { --bat-top: 58px; }

/* ---------- links on cards ---------- */
.bat-links {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  align-items: center;
  margin-top: 6px;
  grid-column: 1 / -1;
}
.bat-links-empty {
  font-size: 0.78em;
  color: var(--meta, #888);
  font-style: italic;
}
.bat-links-pending {
  height: 20px;
  border-radius: 5px;
  width: 190px;
  background: var(--gray150, #eee);
  opacity: 0.6;
}
.bat-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 22px;
  padding: 0 9px;
  border-radius: 6px;
  font-size: 0.76em;
  font-weight: 500;
  line-height: 1;
  text-decoration: none !important;
  white-space: nowrap;
  border: 1px solid transparent;
  transition: filter 0.12s ease, transform 0.12s ease;
}
.bat-chip:hover { filter: brightness(1.12); transform: translateY(-1px); }
.bat-chip::before { font-size: 1.05em; line-height: 1; }
.bat-chip-official {
  background: var(--positiveGreenerLight, #e3f6ee);
  color: var(--positiveGreenerDark, #04724d) !important;
  border-color: color-mix(in srgb, var(--positiveGreener, #0a8) 35%, transparent);
}
.bat-chip-official::before { content: "\\1F310"; }
.bat-chip-source {
  background: var(--gray200, #22252b);
  color: var(--mainFg, #eee) !important;
  border-color: var(--gray300, #2c2f35);
}
.bat-chip-source::before { content: "\\276F"; font-weight: 700; }
.bat-chip-appstore {
  background: var(--brandLight3, #e7f2fb);
  color: var(--linkColor, #0b6fb8) !important;
}
.bat-chip-appstore::before { content: "\\2B07"; }
.bat-chip-social {
  background: transparent;
  color: var(--meta, #888) !important;
  border-color: var(--gray300, #ccc);
}
.bat-chip-social::before { content: "\\1F4AC"; }
.bat-chip-button {
  cursor: pointer;
  font-family: inherit;
  background: transparent;
  color: var(--meta, #888);
  border: 1px dashed var(--gray300, #ccc);
}
.bat-note { font-size: 0.9em; font-weight: 400; opacity: 0.7; }
.bat-note::before { content: "\\00B7  "; }
.bat-note-stale { opacity: 1; font-weight: 600; color: #d97706; }

/* ----------- pinned compact filter bar -----------
   Everything below is keyed off the site's own data-testid attributes rather
   than classes added from JS: React owns className on these nodes and wipes
   anything this script adds on its next re-render. */
html.bat-on:not(.bat-panel-open) nav:has(> [data-testid="app-filter-bar-wrapper"]),
html.bat-on nav:has(> [data-testid="app-filter-bar-wrapper"]):not(:has([data-testid="app-filter-bar"])) {
  display: none !important;
}
html.bat-on.bat-panel-open nav:has(> [data-testid="app-filter-bar-wrapper"]) {
  position: static !important;
  z-index: auto !important;
  margin-bottom: 12px;
}
html.bat-on [data-testid="app-filter-bar-wrapper"] { display: none !important; }

.bat-bar {
  position: sticky;
  top: var(--bat-top);
  z-index: 12;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  padding: 7px 14px;
  background: var(--mainBg, #fff);
  border: 1px solid var(--gray300, #d8dde3);
  border-radius: 12px;
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.07);
  margin: 8px 0 10px;
  font-size: 14px;
  color: var(--mainFg, #222);
}
.bat-tools { display: contents; }
.bat-bar [hidden] { display: none; }
.bat-bar input,
.bat-bar select,
.bat-bar button {
  font: inherit;
  color: inherit;
  background: var(--gray50, #f6f8fa);
  border: 1px solid var(--gray300, #d8dde3);
  border-radius: 8px;
  height: 30px;
  padding: 0 9px;
  box-sizing: border-box;
}
.bat-bar input:focus-visible,
.bat-bar select:focus-visible,
.bat-bar button:focus-visible { outline: 2px solid var(--linkColor, #0b6fb8); outline-offset: 1px; }
.bat-search { flex: 1 1 190px; min-width: 130px; }
.bat-likes { display: inline-flex; align-items: center; gap: 5px; white-space: nowrap; }
.bat-likes::before { content: "\\2665"; color: #e0245e; }
.bat-likes input { width: 62px; text-align: center; padding: 0 4px; }
.bat-likes span { color: var(--meta, #888); }

.bat-toggle { cursor: pointer; white-space: nowrap; }
.bat-bar .bat-sort { cursor: pointer; padding: 0 4px; }
/* Options don't inherit the theme on their own in every browser. */
.bat-sort option { background: var(--mainBg, #fff); color: var(--mainFg, #222); }
/* Fixed colours on purpose: --linkColor is a pale blue in dark mode, so white
   text on it was unreadable. This pair works against either theme. */
.bat-toggle[aria-pressed="true"] {
  background: #1665a8;
  border-color: #1665a8;
  color: #fff !important;
}
.bat-filters-btn { cursor: pointer; font-weight: 600; white-space: nowrap; }
.bat-filters-btn::after { content: " \\25BE"; }
html.bat-panel-open .bat-filters-btn::after { content: " \\25B4"; }
.bat-count { margin-left: auto; color: var(--meta, #888); white-space: nowrap; font-size: 0.9em; }
.bat-reset { cursor: pointer; }

.bat-chips { display: flex; flex-wrap: wrap; gap: 6px; width: 100%; }
.bat-chips:empty { display: none; }
.bat-facet {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 24px;
  padding: 0 6px 0 9px;
  border-radius: 7px;
  font-size: 0.8em;
  background: var(--brandLight3, #e7f2fb);
  color: var(--linkColor, #0b6fb8);
  text-decoration: none !important;
}
.bat-facet b { font-weight: 600; }
.bat-facet::after { content: "\\2715"; opacity: 0.6; font-size: 1.05em; }
.bat-facet:hover::after { opacity: 1; }

/* The site's own facet panel, hidden at rest and shown untouched when opened —
   no box, no cap, no scroller: its native multi-column layout is the one that
   reads well, and constraining it only ever made it worse. */
html.bat-on:not(.bat-panel-open) [data-testid="app-filter-bar"] { display: none !important; }

/* An attribute, not a class — React rewrites className on the cards. */
[data-bat-hide] { display: none !important; }
.bat-empty-note {
  padding: 26px 14px;
  text-align: center;
  color: var(--meta, #888);
}

/* ---------- dark mode button in the header ---------- */
.bat-theme {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  margin: 0 4px;
  cursor: pointer;
  border: 1px solid rgba(255, 255, 255, 0.35);
  border-radius: 8px;
  background: transparent;
  color: #fff;
  font-size: 15px;
  line-height: 1;
  padding: 0;
}
.bat-theme:hover { background: rgba(255, 255, 255, 0.16); }

/* Phones: two rows. The second scrolls sideways, so the pinned bar stays short. */
@media (max-width: 640px) {
  .bat-bar { gap: 6px; padding: 6px 8px; border-radius: 10px; }
  /* 16px or iOS zooms the whole page in when the field is focused. */
  .bat-bar input, .bat-bar select { font-size: 16px; }
  .bat-bar input, .bat-bar select, .bat-bar button { height: 34px; }
  .bat-search { flex: 1 1 0; min-width: 0; }
  .bat-tools {
    display: flex;
    order: 1;
    width: 100%;
    gap: 6px;
    overflow-x: auto;
    scrollbar-width: none;
  }
  .bat-tools > * { flex: none; }
  .bat-likes input { width: 58px; }
  .bat-count { order: 2; margin-left: 0; width: 100%; text-align: right; }
  .bat-count:not([data-filtering]) { display: none; }
  .bat-chips { order: 3; }
}
`;
	var states = new WeakMap();
	var cards = [];
	var bar = null;
	var url = location.href;
	var path = location.pathname;
	var isDark = () => document.documentElement.dataset.theme === "dark";
	function paintTheme() {
		const button = document.querySelector(".bat-theme");
		if (!button) return;
		button.textContent = isDark() ? "☀" : "☾";
		button.title = isDark() ? "Switch to light mode" : "Switch to dark mode";
		button.setAttribute("aria-label", button.title);
	}
	function mountThemeButton() {
		const menuButton = document.querySelector("button[aria-label=\"Open page menu\"]");
		if (!menuButton || document.querySelector(".bat-theme")) return;
		const button = document.createElement("button");
		button.type = "button";
		button.className = "bat-theme";
		button.addEventListener("click", () => {
			const next = isDark() ? "light" : "dark";
			document.documentElement.dataset.theme = next;
			try {
				localStorage.setItem("theme", next);
			} catch {}
		});
		(menuButton.parentElement ?? menuButton).before(button);
		paintTheme();
	}
	function findCards() {
		const found = new Set();
		for (const info of document.querySelectorAll("[data-testid=\"main-app-info\"]")) {
			const card = info.closest("li[data-testid^=\"item-\"], article");
			if (card) found.add(card);
		}
		return [...found];
	}
	var infoOf = (card) => card.querySelector("[data-testid=\"main-app-info\"]") ?? card;
	function readCard(el) {
		const text = [...infoOf(el).children, ...el.querySelectorAll("[data-testid=\"platform-row\"], [data-testid=\"lp-row\"]")].filter((node) => !node.classList.contains("bat-links")).map((node) => node.textContent).join(" ");
		return {
			title: el.querySelector("h2")?.textContent?.trim() ?? "",
			description: text,
			likes: parseLikes(el.querySelector("#like-button-container")?.textContent)
		};
	}
	function paint(card, state) {
		card.querySelector(".bat-links")?.remove();
		let row = null;
		if (state.loading) row = pendingRow();
		else if (state.app) row = linkRow(state.app);
		else if (state.app === null) row = failedRow(() => void load(card, true));
		if (row) infoOf(card).append(row);
	}
	async function load(card, retry = false) {
		const state = states.get(card);
		if (!state || state.loading || state.app !== void 0 && !retry) return;
		state.loading = true;
		paint(card, state);
		const app = await getApp(state.slug);
		if (states.get(card) !== state) return;
		state.loading = false;
		state.app = app;
		state.data.links = app?.links;
		paint(card, state);
		applyFilter();
	}
	var observer = new IntersectionObserver((entries) => {
		for (const entry of entries) {
			if (!entry.isIntersecting) continue;
			observer.unobserve(entry.target);
			load(entry.target);
		}
	}, { rootMargin: "300px 0px" });
	function scanCards() {
		cards = findCards().filter((card) => {
			const slug = slugFromHref(card.querySelector("a[href*=\"/software/\"]")?.getAttribute("href"));
			if (!slug) return false;
			const state = states.get(card);
			if (state?.slug !== slug) {
				card.querySelector(".bat-links")?.remove();
				states.set(card, {
					slug,
					data: readCard(card),
					loading: false
				});
				observer.observe(card);
			} else if (!card.querySelector(".bat-links")) paint(card, state);
			return true;
		});
	}
	function siteCount() {
		for (const span of document.querySelectorAll("[data-testid=\"app-filter-bar-wrapper\"] span")) {
			if (span.children.length) continue;
			const m = /^(\d[\d,]*(?:\s*\/\s*\d[\d,]*)*)(?:\s+apps?)?$/.exec(span.textContent?.trim() ?? "");
			if (m) return `${m[1].replace(/\d+/g, (n) => Number(n).toLocaleString("en-US"))} apps`;
		}
		return "";
	}
	function applyFilter() {
		const filter = bar?.filter ?? EMPTY_FILTER;
		let visible = 0;
		for (const card of cards) {
			const state = states.get(card);
			const show = !state || matchesFilter(state.data, filter);
			card.toggleAttribute("data-bat-hide", !show);
			if (show) visible++;
			if (filter.needsSource || filter.needsOfficial) load(card);
		}
		const filtering = isFilterActive(filter);
		bar?.setCount(filtering ? `${visible} of ${cards.length} on this page` : siteCount(), filtering);
		const note = document.querySelector(".bat-empty-note");
		if (!(bar && filtering && cards.length && !visible)) note?.remove();
		else if (!note) {
			const empty = document.createElement("div");
			empty.className = "bat-empty-note";
			empty.textContent = "No app on this page matches — try the Filters panel to search the whole site.";
			bar.element.after(empty);
		}
	}
	function sync() {
		if (location.href !== url) {
			url = location.href;
			if (location.pathname !== path) closePanel();
			path = location.pathname;
			bar?.refresh();
		}
		mountThemeButton();
		const nav = siteNav();
		if (!nav || !bar?.element.isConnected) {
			bar?.element.remove();
			bar = nav ? mountFilterBar(nav, applyFilter) : null;
		}
		document.documentElement.classList.toggle("bat-on", Boolean(bar));
		bar?.syncView();
		scanCards();
		applyFilter();
	}
	function start() {
		const style = document.createElement("style");
		style.textContent = CSS;
		(document.head ?? document.documentElement).append(style);
		pruneCache();
		let scheduled = 0;
		const schedule = () => {
			scheduled ||= window.setTimeout(() => {
				scheduled = 0;
				sync();
			}, 150);
		};
		new MutationObserver(schedule).observe(document.documentElement, {
			childList: true,
			subtree: true
		});
		new MutationObserver(paintTheme).observe(document.documentElement, { attributeFilter: ["data-theme"] });
		schedule();
	}
	start();
})();
