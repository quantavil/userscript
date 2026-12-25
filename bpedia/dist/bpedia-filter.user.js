// ==UserScript==
// @name         Babepedia Advanced Filter & Badges
// @namespace    quantavil/bpedia
// @version      3.1.0
// @author       quantavil
// @description  Filter, sort and badge performers on Babepedia list pages without tripping the site's rate limit.
// @license      GPL-3.0-or-later
// @match        https://www.babepedia.com/*
// @match        https://babepedia.com/*
// @grant        GM_addStyle
// @grant        GM_deleteValue
// @grant        GM_getValue
// @grant        GM_listValues
// @grant        GM_setValue
// @run-at       document-end
// ==/UserScript==

(function() {
	"use strict";
	var s = new Set();
	var _css = async (t) => {
		if (s.has(t)) return;
		s.add(t);
		((c) => {
			if (typeof GM_addStyle === "function") GM_addStyle(c);
			else (document.head || document.documentElement).appendChild(document.createElement("style")).append(c);
		})(t);
	};
	var _GM_deleteValue = (() => typeof GM_deleteValue != "undefined" ? GM_deleteValue : void 0)();
	var _GM_getValue = (() => typeof GM_getValue != "undefined" ? GM_getValue : void 0)();
	var _GM_listValues = (() => typeof GM_listValues != "undefined" ? GM_listValues : void 0)();
	var _GM_setValue = (() => typeof GM_setValue != "undefined" ? GM_setValue : void 0)();
	var MONTHS = [
		"january",
		"february",
		"march",
		"april",
		"may",
		"june",
		"july",
		"august",
		"september",
		"october",
		"november",
		"december"
	];
	function ageFrom(born, now) {
		const [year, month, day] = born.split("-").map(Number);
		const today = new Date(now);
		const hadBirthday = today.getMonth() + 1 > month || today.getMonth() + 1 === month && today.getDate() >= day;
		return today.getFullYear() - year - (hadBirthday ? 0 : 1);
	}
	function parseBorn(text) {
		const m = text.match(/(\d{1,2})(?:st|nd|rd|th)\s+of\s+([A-Za-z]+)\s+(\d{4})/);
		if (!m) return null;
		const month = MONTHS.indexOf(m[2].toLowerCase()) + 1;
		if (!month) return null;
		return `${m[3]}-${String(month).padStart(2, "0")}-${m[1].padStart(2, "0")}`;
	}
	var firstNumber = (text) => {
		const m = text?.replace(/,/g, "").match(/\d+(?:\.\d+)?/);
		return m ? Number(m[0]) : null;
	};
	var list = (text) => text.split(",").map((part) => part.trim()).filter(Boolean);
	function isBlockPage(html) {
		return /<title>[^<]*(Just a moment|Access denied|Attention Required)/i.test(html);
	}
	function parseProfile(doc, now = Date.now()) {
		const items = doc.querySelectorAll(".info-item");
		if (!items.length && !doc.querySelector("#babename")) return null;
		const profile = {
			v: 2,
			scrapedAt: now,
			born: null,
			age: null,
			country: null,
			ethnicity: null,
			professions: [],
			hair: null,
			eyes: null,
			heightCm: null,
			cup: null,
			boobs: null,
			acts: [],
			rating: firstNumber(doc.querySelector(".rating-global strong")?.textContent),
			favorites: firstNumber(doc.querySelector(".rating-fav > div")?.textContent)
		};
		const acts = new Set();
		let born = null;
		for (const item of items) {
			const label = item.querySelector(".label")?.textContent?.trim().replace(/:$/, "").toLowerCase();
			const valueEl = item.querySelector(".value");
			const value = valueEl?.textContent?.replace(/\s+/g, " ").trim();
			if (!label || !valueEl || !value) continue;
			switch (label) {
				case "age":
					profile.age = firstNumber(value);
					break;
				case "born":
					born = parseBorn(value);
					break;
				case "nationality":
					profile.country = valueEl.querySelector(".fi")?.className.match(/\bfi-([a-z]{2})\b/)?.[1].toUpperCase() ?? null;
					break;
				case "ethnicity":
					profile.ethnicity = value;
					break;
				case "professions":
					profile.professions = list(value.replace(/\((former|active)\)/gi, "").toLowerCase());
					break;
				case "hair color":
					profile.hair = value;
					break;
				case "eye color":
					profile.eyes = value;
					break;
				case "height": {
					const cm = value.match(/(\d+)\s*cm/i);
					const feet = value.match(/(\d+)'\s*(\d+)/);
					if (cm) profile.heightCm = Number(cm[1]);
					else if (feet) profile.heightCm = Math.round((Number(feet[1]) * 12 + Number(feet[2])) * 2.54);
					break;
				}
				case "bra/cup size":
					profile.cup = value.match(/^\s*(?:\d+\s*)?([A-Za-z]{1,4})\b/)?.[1].toUpperCase() ?? null;
					break;
				case "boobs":
					if (/real|natural/i.test(value)) profile.boobs = "Natural";
					else if (/implant|fake|augmented|enhanced/i.test(value)) profile.boobs = "Implants";
					break;
				case "solo":
				case "girl/girl":
				case "boy/girl":
				case "special": for (const act of list(value)) acts.add(act);
			}
		}
		profile.acts = [...acts];
		if (born && (profile.age === null || profile.age === ageFrom(born, now))) profile.born = born;
		return profile;
	}
	var SORTS = {
		site: "Site order",
		rating: "Highest rated",
		favorites: "Most favorited",
		youngest: "Youngest first",
		oldest: "Oldest first",
		tallest: "Tallest first",
		shortest: "Shortest first",
		name: "Name A–Z"
	};
	var AGE = [18, 70];
	var HEIGHT = [130, 220];
	var TAG_GROUPS = {
		countries: "Nationality",
		ethnicities: "Ethnicity",
		cupSizes: "Cup size",
		hairColors: "Hair color",
		eyeColors: "Eye color",
		performances: "Performs (all selected)"
	};
	var TAG_KEYS = Object.keys(TAG_GROUPS);
	var DEFAULT_FILTERS = {
		searchQuery: "",
		sort: "site",
		professionFilter: "all",
		boobs: "all",
		minAge: AGE[0],
		maxAge: AGE[1],
		minHeight: HEIGHT[0],
		maxHeight: HEIGHT[1],
		minRating: 0,
		minFavorites: 0,
		countries: [],
		ethnicities: [],
		cupSizes: [],
		hairColors: [],
		eyeColors: [],
		performances: []
	};
	function normalizeFilters(input) {
		const out = { ...DEFAULT_FILTERS };
		if (!input || typeof input !== "object") return out;
		const raw = input;
		const num = (key) => {
			const value = raw[key];
			if (typeof value === "number" && Number.isFinite(value)) out[key] = value;
		};
		[
			"minAge",
			"maxAge",
			"minHeight",
			"maxHeight",
			"minRating"
		].forEach(num);
		if (typeof raw.minFavorites === "number" && raw.minFavorites > 0) out.minFavorites = Math.floor(raw.minFavorites);
		if (typeof raw.searchQuery === "string") out.searchQuery = raw.searchQuery;
		if (typeof raw.sort === "string" && Object.hasOwn(SORTS, raw.sort)) out.sort = raw.sort;
		if (raw.boobs === "natural" || raw.boobs === "implants") out.boobs = raw.boobs;
		if (raw.professionFilter === "pornstar" || raw.professionFilter === "non-pornstar") out.professionFilter = raw.professionFilter;
		for (const key of TAG_KEYS) {
			const value = raw[key];
			if (Array.isArray(value)) out[key] = value.filter((x) => typeof x === "string");
		}
		return out;
	}
	function activeCount(f) {
		return [
			f.searchQuery.trim(),
			f.professionFilter !== "all",
			f.boobs !== "all",
			f.minAge > AGE[0] || f.maxAge < AGE[1],
			f.minHeight > HEIGHT[0] || f.maxHeight < HEIGHT[1],
			f.minRating > 0,
			f.minFavorites > 0,
			...TAG_KEYS.map((key) => f[key].length)
		].filter(Boolean).length;
	}
	function needsProfile(f, cardRating) {
		const usesRating = f.minRating > 0 || f.sort === "rating";
		return activeCount({
			...f,
			searchQuery: "",
			minRating: 0
		}) > 0 || ![
			"site",
			"name",
			"rating"
		].includes(f.sort) || usesRating && cardRating === null;
	}
	var ratingOf = (s) => s.profile?.rating ?? s.cardRating;
	function ageOf(p, now = Date.now()) {
		return p.born ? ageFrom(p.born, now) : p.age;
	}
	var isPornstar = (p) => p.professions.some((job) => /porn|adult\s*(film|movie|actress|star)/i.test(job));
	function inRange(value, min, max, [lo, hi]) {
		if (min <= lo && max >= hi) return true;
		return value !== null && (min <= lo || value >= min) && (max >= hi || value <= max);
	}
	var oneOf = (selected, value) => !selected.length || value !== null && selected.includes(value);
	function matches(s, f, now = Date.now()) {
		if (!s.name.toLowerCase().includes(f.searchQuery.trim().toLowerCase())) return false;
		const rating = ratingOf(s);
		if (f.minRating > 0 && (rating === null || rating < f.minRating)) return false;
		const p = s.profile;
		if (!p) return !needsProfile({
			...f,
			sort: "site",
			minRating: 0
		}, rating);
		return (f.professionFilter === "all" || isPornstar(p) === (f.professionFilter === "pornstar")) && (f.boobs === "all" || p.boobs === (f.boobs === "natural" ? "Natural" : "Implants")) && inRange(ageOf(p, now), f.minAge, f.maxAge, AGE) && inRange(p.heightCm, f.minHeight, f.maxHeight, HEIGHT) && (!f.minFavorites || (p.favorites ?? 0) >= f.minFavorites) && oneOf(f.countries, p.country) && oneOf(f.ethnicities, p.ethnicity) && oneOf(f.cupSizes, p.cup) && oneOf(f.hairColors, p.hair) && oneOf(f.eyeColors, p.eyes) && f.performances.every((act) => p.acts.includes(act));
	}
	function sortValue(s, sort, now) {
		switch (sort) {
			case "rating": return ratingOf(s) === null ? null : -ratingOf(s);
			case "favorites": return s.profile?.favorites == null ? null : -s.profile.favorites;
			case "youngest":
			case "oldest": {
				const age = s.profile && ageOf(s.profile, now);
				return age == null ? null : sort === "youngest" ? age : -age;
			}
			case "tallest":
			case "shortest": {
				const height = s.profile?.heightCm;
				return height == null ? null : sort === "shortest" ? height : -height;
			}
			default: return null;
		}
	}
	function compare(a, b, sort, now = Date.now()) {
		if (sort === "name") return a.name.localeCompare(b.name);
		const x = sortValue(a, sort, now);
		const y = sortValue(b, sort, now);
		if (x === null || y === null) return Number(x === null) - Number(y === null);
		return x - y;
	}
	function tagValues(p, key) {
		if (key === "performances") return p.acts;
		const value = {
			countries: p.country,
			ethnicities: p.ethnicity,
			cupSizes: p.cup,
			hairColors: p.hair,
			eyeColors: p.eyes
		}[key];
		return value ? [value] : [];
	}
	var regions = new Intl.DisplayNames(["en"], { type: "region" });
	function tagLabel(key, value) {
		if (key !== "countries" || !/^[A-Z]{2}$/.test(value)) return value;
		return regions.of(value) ?? value;
	}
	var cupRank = (cup) => cup.charCodeAt(0) * 10 + (cup.startsWith("A") ? -cup.length : cup.length);
	function sortTags(key, values) {
		return values.sort((a, b) => key === "cupSizes" ? cupRank(a) - cupRank(b) : tagLabel(key, a).localeCompare(tagLabel(key, b)));
	}
	var PREFIX = "bprof_";
	var FILTERS_KEY = "filter_settings";
	var BADGES_KEY = "badge_settings";
	var BLOCKED_KEY = "blocked_until";
	var BUDGET_KEY = "request_budget";
	var STALE_AFTER_MS = 7776e6;
	var profiles = new Map();
	var read = (key) => {
		try {
			return JSON.parse(_GM_getValue(key, "null"));
		} catch {
			return null;
		}
	};
	var write = (key, value) => _GM_setValue(key, JSON.stringify(value));
	var text = (value) => typeof value === "string" && value ? value : null;
	var number = (value) => typeof value === "number" && Number.isFinite(value) ? value : null;
	var texts = (value) => Array.isArray(value) ? value.filter((x) => typeof x === "string") : [];
	function normalizeProfile(input) {
		let raw = input;
		if (raw?.v !== 2) {
			const { personal, body, performances, rating } = raw ?? {};
			if (!personal || !body || !performances) return null;
			raw = {
				scrapedAt: raw.scrapedAt,
				age: personal.age,
				country: personal.countryCode,
				ethnicity: personal.ethnicity,
				professions: personal.professions,
				hair: body.hairColor,
				eyes: body.eyeColor,
				heightCm: body.heightCm,
				cup: body.cup,
				boobs: body.boobs,
				acts: [...new Set([
					...texts(performances.solo),
					...texts(performances.girlGirl),
					...texts(performances.boyGirl)
				])],
				rating: rating?.score,
				favorites: rating?.favorites
			};
		}
		const born = text(raw.born);
		return {
			v: 2,
			scrapedAt: number(raw.scrapedAt) ?? 0,
			born: born && /^\d{4}-\d{2}-\d{2}$/.test(born) ? born : null,
			age: number(raw.age),
			country: text(raw.country),
			ethnicity: text(raw.ethnicity),
			professions: texts(raw.professions),
			hair: text(raw.hair),
			eyes: text(raw.eyes),
			heightCm: number(raw.heightCm),
			cup: text(raw.cup),
			boobs: raw.boobs === "Natural" || raw.boobs === "Implants" ? raw.boobs : null,
			acts: texts(raw.acts),
			rating: number(raw.rating),
			favorites: number(raw.favorites)
		};
	}
	var Cache = {
		load() {
			profiles.clear();
			for (const key of _GM_listValues()) {
				if (!key.startsWith(PREFIX)) continue;
				const profile = normalizeProfile(read(key));
				if (profile) profiles.set(key.slice(6), profile);
			}
		},
		get: (slug) => profiles.get(slug) ?? null,
		set(slug, profile) {
			profiles.set(slug, profile);
			write(PREFIX + slug, profile);
		},
		isStale: (profile) => Date.now() - profile.scrapedAt > STALE_AFTER_MS,
		size: () => profiles.size,
		clearProfiles() {
			profiles.clear();
			for (const key of _GM_listValues()) if (key.startsWith(PREFIX)) _GM_deleteValue(key);
		},
		exportData: () => JSON.stringify({
			version: 3,
			exportedAt: Date.now(),
			settings: {
				[FILTERS_KEY]: Cache.getFilters(),
				[BADGES_KEY]: Cache.getBadges()
			},
			profiles: Object.fromEntries(profiles)
		}),
		importData(json) {
			const data = JSON.parse(json);
			if (!data?.profiles || typeof data.profiles !== "object") throw new Error("Not a backup");
			let count = 0;
			for (const [slug, raw] of Object.entries(data.profiles)) {
				const profile = normalizeProfile(raw);
				const mine = profiles.get(slug);
				if (!profile || !/^[^/?#]+$/.test(slug)) continue;
				if (mine && mine.scrapedAt >= profile.scrapedAt) continue;
				Cache.set(slug, profile);
				count++;
			}
			const filters = data.settings?.[FILTERS_KEY];
			if (filters) Cache.setFilters(normalizeFilters(filters));
			const badges = data.settings?.[BADGES_KEY];
			if (badges) Cache.setBadges({
				...Cache.getBadges(),
				...badges
			});
			return count;
		},
		getFilters: () => normalizeFilters(read(FILTERS_KEY)),
		setFilters: (filters) => write(FILTERS_KEY, {
			...filters,
			searchQuery: ""
		}),
		getBadges() {
			return {
				showAge: true,
				showCupBoobs: true,
				showCountry: true,
				...read(BADGES_KEY)
			};
		},
		setBadges: (badges) => write(BADGES_KEY, badges),
		getBlockedUntil: () => Number(read(BLOCKED_KEY)) || 0,
		setBlockedUntil: (until) => write(BLOCKED_KEY, until),
		getBudget: () => read(BUDGET_KEY),
		setBudget: (budget) => write(BUDGET_KEY, budget)
	};
	var REFILL_MS = 2e3;
	var BLOCK_MS = 6e5;
	var BUSY_MS = 6e4;
	var ATTEMPTS = 3;
	function createLoader({ next, done, blocked, fetchPage = (slug) => fetch(`/babe/${slug}`, { signal: AbortSignal.timeout(3e4) }), wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)), now = Date.now }) {
		const failures = new Map();
		let running = false;
		async function takeToken() {
			for (;;) {
				const budget = Cache.getBudget() ?? {
					tokens: 8,
					at: now()
				};
				const elapsed = Math.max(0, now() - budget.at);
				const tokens = Math.min(8, budget.tokens + elapsed / REFILL_MS);
				if (tokens >= 1) return Cache.setBudget({
					tokens: tokens - 1,
					at: now()
				});
				await wait(Math.ceil((1 - tokens) * REFILL_MS));
			}
		}
		async function load(slug) {
			try {
				const response = await fetchPage(slug);
				const html = await response.text();
				if ([
					403,
					429,
					503
				].includes(response.status) || isBlockPage(html)) {
					const retryAfter = Number(response.headers.get("retry-after")) * 1e3;
					const fallback = response.status === 503 ? BUSY_MS : BLOCK_MS;
					const until = now() + (retryAfter > 0 ? retryAfter : fallback);
					Cache.setBlockedUntil(until);
					Cache.setBudget({
						tokens: 0,
						at: until
					});
					blocked();
					return;
				}
				const doc = response.ok ? new DOMParser().parseFromString(html, "text/html") : null;
				done(slug, doc && parseProfile(doc, now()));
			} catch (error) {
				const failed = (failures.get(slug) ?? 0) + 1;
				failures.set(slug, failed);
				console.warn(`[bpedia] Could not load ${slug}:`, error);
				if (failed >= ATTEMPTS) done(slug, null);
				else await wait(REFILL_MS * failed);
			}
		}
		return { async wake() {
			if (running) return;
			running = true;
			try {
				while (next()) {
					const pause = Cache.getBlockedUntil() - now();
					if (pause > 0) {
						blocked();
						await wait(pause);
						continue;
					}
					await takeToken();
					const slug = next();
					if (slug) await load(slug);
				}
			} finally {
				running = false;
			}
		} };
	}
	_css(".thumbshot{position:relative}.thumbshot.bp-hidden{display:none!important}.bp-sorting{flex-wrap:wrap;align-items:flex-start;display:flex!important}.bp-frame{max-width:100%;line-height:0;display:inline-block;position:relative}.bp-strip{z-index:15;color:#fff;text-align:left;text-shadow:0 1px 2px #000;white-space:nowrap;background:linear-gradient(#0000,#000000d9);flex-wrap:wrap;align-items:center;gap:2px 7px;padding:16px 6px 5px;font:700 11px/16px system-ui,sans-serif;display:flex;position:absolute;inset:auto 0 0}.bp-nat,.bp-imp{margin-left:3px;font-size:10px}.bp-nat{color:#5eead4}.bp-imp{color:#1c1a19;text-shadow:none;background:#fbbf24;border-radius:3px;padding:1px 4px}.bp-sorted{color:#1c1a19;text-shadow:none;background:#fff;border-radius:3px;padding:0 4px}.bp-country{margin-left:auto}.thumbshotsmall .bp-strip{gap:1px 5px;padding:12px 4px 3px;font-size:10px}.bp-hide-age .bp-age,.bp-hide-body .bp-body,.bp-hide-country .bp-country{display:none}");
	var compact = new Intl.NumberFormat("en", {
		notation: "compact",
		maximumFractionDigits: 1
	});
	function part(kind, title, ...children) {
		const span = document.createElement("span");
		span.className = `bp-${kind}`;
		span.title = title;
		span.append(...children);
		return span;
	}
	function sortedBy(profile, sort, ratingPrinted) {
		const { heightCm, favorites, rating } = profile;
		if ((sort === "tallest" || sort === "shortest") && heightCm !== null) return part("sorted", "Height", `${heightCm} cm`);
		if (sort === "favorites" && favorites !== null) return part("sorted", `${favorites} favorites`, `♥ ${compact.format(favorites)}`);
		if (sort === "rating" && rating !== null && !ratingPrinted) return part("sorted", "Rating out of 10", `★ ${rating.toFixed(1)}`);
		return null;
	}
	function body({ cup, boobs }) {
		if (!cup && !boobs) return null;
		const title = [boobs, cup && `cup ${cup}`].filter(Boolean).join(", ");
		const el = part("body", title, cup ?? "");
		if (boobs) {
			const word = boobs === "Natural" ? "nat" : "imp";
			el.append(part(word, title, word.toUpperCase()));
		}
		return el;
	}
	function photoFrame(card) {
		const existing = card.querySelector(".bp-frame");
		if (existing) return existing;
		const photo = card.querySelector("a[href*=\"/babe/\"] > img");
		if (!photo) return null;
		const frame = document.createElement("span");
		frame.className = "bp-frame";
		photo.replaceWith(frame);
		frame.append(photo);
		return frame;
	}
	function renderBadges(card, profile, sort, ratingPrinted) {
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
		if (profile.country) strip.append(part("country", tagLabel("countries", profile.country), profile.country));
		frame.append(strip);
	}
	function applyBadgeSettings(settings) {
		const root = document.documentElement.classList;
		root.toggle("bp-hide-age", !settings.showAge);
		root.toggle("bp-hide-body", !settings.showCupBoobs);
		root.toggle("bp-hide-country", !settings.showCountry);
	}
	var panel_default = ":host{--bg:#fdf6f0;--field:#fff;--text:#272727;--muted:#6b5d53;--line:#e6d3c3;--accent:#a84e08;--on-accent:#fff;--lightningcss-light:initial;--lightningcss-dark: ;color-scheme:light}:host([data-dark]){--bg:#1c1a19;--field:#282523;--text:#e8e4e0;--muted:#aaa099;--line:#3d3834;--accent:#ff973c;--on-accent:#1c1a19;--lightningcss-light: ;--lightningcss-dark:initial;color-scheme:dark}*{box-sizing:border-box;letter-spacing:normal;text-transform:none;margin:0;padding:0;font:13px/1.4 system-ui,sans-serif}[hidden]{display:none!important}button,input,select{color:var(--text)}button,select,summary{cursor:pointer}:focus-visible{outline:2px solid var(--accent);outline-offset:1px}.dock{z-index:2147483000;align-items:center;gap:8px;display:flex;position:fixed;bottom:68px;right:16px}.fab{border:1px solid var(--line);background:var(--bg);border-radius:50%;place-items:center;width:50px;height:50px;display:grid;position:relative;box-shadow:0 4px 16px #00000040}.fab svg{fill:currentColor;width:24px;height:24px}.fab b{background:var(--accent);min-width:19px;height:19px;color:var(--on-accent);text-align:center;border-radius:10px;font-size:11px;font-weight:700;line-height:19px;position:absolute;top:-3px;right:-3px}.pill{border:1px solid var(--line);background:var(--bg);color:var(--text);font-variant-numeric:tabular-nums;border-radius:20px;padding:6px 12px;box-shadow:0 4px 16px #0003}dialog{border:0;border-left:1px solid var(--line);background:var(--bg);width:min(360px,100%);max-width:100%;height:100%;max-height:100%;color:var(--text);position:fixed;inset:0 0 0 auto;overflow:hidden}dialog:focus-visible{outline:none}dialog[open]{flex-direction:column;display:flex}dialog::backdrop{background:#00000040}header{border-bottom:1px solid var(--line);align-items:center;gap:8px;padding:12px 16px;display:flex}header div{flex:1}h2{font-size:16px;font-weight:700}header p,.hint{color:var(--muted);font-size:12px}.body{overscroll-behavior:contain;flex-direction:column;flex:1;gap:14px;padding:14px 16px 32px;display:flex;overflow-y:auto}.body>*{flex-shrink:0}.notice{border:1px solid var(--accent);font-variant-numeric:tabular-nums;border-radius:6px;padding:8px 10px}input[type=search],input[type=number],select{border:1px solid var(--line);background:var(--field);border-radius:6px;width:100%;min-height:36px;padding:6px 10px}input[type=range],input[type=checkbox]{accent-color:var(--accent)}input[type=range]{width:100%;min-width:0;height:24px}label.stack,.group{flex-direction:column;gap:4px;display:flex}fieldset{border:0}legend,.label{justify-content:space-between;width:100%;margin-bottom:4px;font-weight:600;display:flex}.label output{color:var(--accent);font-variant-numeric:tabular-nums;font-weight:700}.pair{gap:8px;display:flex}.segmented{border:1px solid var(--line);border-radius:6px;display:flex;overflow:hidden}.segmented label{text-align:center;flex:1}.segmented input{opacity:0;position:absolute}.segmented span{cursor:pointer;padding:8px 4px;display:block}.segmented input:checked+span{background:var(--accent);color:var(--on-accent);font-weight:600}.segmented input:focus-visible+span{outline:2px solid var(--text);outline-offset:-3px}details{border-top:1px solid var(--line);padding-top:10px}summary{font-weight:600}summary em{color:var(--accent);margin-left:6px;font-style:normal;font-weight:700}.chips{flex-wrap:wrap;gap:6px;max-height:190px;padding:10px 2px 2px;display:flex;overflow-y:auto}.chips button,.text-button{border:1px solid var(--line);background:var(--field);border-radius:14px;padding:5px 10px}.chips small{color:var(--muted);margin-left:5px;font-size:11px}.chips button[aria-pressed=true]{border-color:var(--accent);background:var(--accent);color:var(--on-accent)}.chips button[aria-pressed=true] small{color:inherit}.settings{flex-direction:column;align-items:flex-start;gap:8px;padding-top:10px;display:flex}.check{align-items:center;gap:8px;display:flex}.close{background:0 0;border:0;padding:4px 8px;font-size:22px;line-height:1}@media (width<=600px){.dock{right:12px}dialog{border-left:0;width:100%}input[type=search],input[type=number],select{font-size:16px}}";
	function h(tag, attrs = {}, ...children) {
		const el = document.createElement(tag);
		for (const [name, value] of Object.entries(attrs)) if (value === true) el.setAttribute(name, "");
		else if (value !== false) el.setAttribute(name, String(value));
		el.append(...children);
		return el;
	}
	function filterIcon() {
		const ns = "http://www.w3.org/2000/svg";
		const svg = document.createElementNS(ns, "svg");
		svg.setAttribute("viewBox", "0 0 24 24");
		svg.setAttribute("aria-hidden", "true");
		const path = document.createElementNS(ns, "path");
		path.setAttribute("d", "M10 18h4v-2h-4v2zM3 6v2h18V6H3zm3 7h12v-2H6v2z");
		svg.append(path);
		return svg;
	}
	var feet = (cm) => {
		const inches = Math.round(cm / 2.54);
		return `${Math.floor(inches / 12)}'${inches % 12}"`;
	};
	var RANGES = [{
		title: "Age",
		min: "minAge",
		max: "maxAge",
		limits: AGE,
		format: (lo, hi) => `${lo} – ${hi >= AGE[1] ? `${hi}+` : hi}`
	}, {
		title: "Height",
		min: "minHeight",
		max: "maxHeight",
		limits: HEIGHT,
		format: (lo, hi) => `${lo} cm (${feet(lo)}) – ${hi >= HEIGHT[1] ? `${hi}+` : hi} cm (${feet(hi)})`
	}];
	var TYPING = "textarea, select, input:not([type=\"checkbox\"], [type=\"radio\"], [type=\"range\"])";
	var countdown = (ms) => {
		const seconds = Math.ceil(ms / 1e3);
		return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
	};
	function createPanel(options) {
		const state = structuredClone(options.filters);
		const badges = { ...options.badges };
		const syncers = [];
		let view = null;
		let timer;
		const emit = (save) => {
			for (const sync of syncers) sync();
			options.onFilters(structuredClone(state), save);
		};
		const search = h("input", {
			type: "search",
			placeholder: "Search name or alias",
			"aria-label": "Search name or alias"
		});
		search.addEventListener("input", () => {
			state.searchQuery = search.value;
			emit(false);
		});
		search.addEventListener("change", () => emit(true));
		syncers.push(() => {
			if (search.value !== state.searchQuery) search.value = state.searchQuery;
		});
		const sort = h("select", {}, ...Object.entries(SORTS).map(([value, label]) => h("option", { value }, label)));
		sort.addEventListener("change", () => {
			state.sort = sort.value;
			emit(true);
		});
		syncers.push(() => sort.value = state.sort);
		function segmented(title, key, choices) {
			const row = h("div", { class: "segmented" });
			for (const [value, label] of choices) {
				const radio = h("input", {
					type: "radio",
					name: key,
					value
				});
				radio.addEventListener("change", () => {
					state[key] = value;
					emit(true);
				});
				syncers.push(() => radio.checked = state[key] === value);
				row.append(h("label", {}, radio, h("span", {}, label)));
			}
			return h("fieldset", {}, h("legend", {}, title), row);
		}
		function range({ title, min, max, limits, format }) {
			const output = h("output");
			const slider = (key, label) => {
				const input = h("input", {
					type: "range",
					min: limits[0],
					max: limits[1],
					"aria-label": `${label} ${title.toLowerCase()}`
				});
				input.addEventListener("input", () => {
					state[key] = Number(input.value);
					if (state[min] > state[max]) state[key === min ? max : min] = state[key];
					emit(false);
				});
				input.addEventListener("change", () => emit(true));
				syncers.push(() => input.value = String(state[key]));
				return input;
			};
			syncers.push(() => output.textContent = format(state[min], state[max]));
			return h("div", { class: "group" }, h("div", { class: "label" }, title, output), h("div", { class: "pair" }, slider(min, "Minimum"), slider(max, "Maximum")));
		}
		const ratingOutput = h("output");
		const rating = h("input", {
			type: "range",
			min: 0,
			max: 10,
			step: .1,
			"aria-label": "Minimum rating"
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
		const favorites = h("input", {
			type: "number",
			min: 0,
			step: 100,
			placeholder: "Any"
		});
		favorites.addEventListener("input", () => {
			state.minFavorites = Math.max(0, Math.floor(Number(favorites.value) || 0));
			emit(false);
		});
		favorites.addEventListener("change", () => emit(true));
		syncers.push(() => {
			if (Number(favorites.value) !== state.minFavorites) favorites.value = state.minFavorites ? String(state.minFavorites) : "";
		});
		const groups = TAG_KEYS.map((key) => {
			const chosen = h("em");
			const box = h("div", { class: "chips" });
			const details = h("details", {
				hidden: true,
				open: state[key].length > 0
			}, h("summary", {}, TAG_GROUPS[key], chosen), box);
			const buttons = new Map();
			const chip = (value) => {
				const button = h("button", { type: "button" }, tagLabel(key, value), h("small"));
				button.addEventListener("click", () => {
					state[key] = state[key].includes(value) ? state[key].filter((v) => v !== value) : [...state[key], value];
					emit(true);
				});
				buttons.set(value, button);
				return button;
			};
			const render = () => {
				const counts = view?.tags[key] ?? new Map();
				const values = sortTags(key, [...new Set([...counts.keys(), ...state[key]])]);
				details.hidden = !values.length;
				chosen.textContent = state[key].length ? String(state[key].length) : "";
				values.forEach((value, i) => {
					const button = buttons.get(value) ?? chip(value);
					button.setAttribute("aria-pressed", String(state[key].includes(value)));
					button.lastChild.textContent = String(counts.get(value) ?? 0);
					if (box.children[i] !== button) box.insertBefore(button, box.children[i] ?? null);
				});
			};
			syncers.push(render);
			return {
				details,
				render
			};
		});
		const toggles = [
			["showAge", "Age badge"],
			["showCupBoobs", "Cup and breast badge"],
			["showCountry", "Nationality badge"]
		].map(([key, label]) => {
			const box = h("input", { type: "checkbox" });
			box.checked = badges[key];
			box.addEventListener("change", () => {
				badges[key] = box.checked;
				options.onBadges({ ...badges });
			});
			return h("label", { class: "check" }, box, label);
		});
		const clear = h("button", {
			type: "button",
			class: "text-button"
		}, "Clear cached profiles");
		clear.addEventListener("click", () => {
			if (confirm("Clear cached profiles? They have to be fetched again, slowly.")) options.onClearCache();
		});
		const cacheNote = h("p", { class: "hint" });
		const exportButton = h("button", {
			type: "button",
			class: "text-button"
		}, "Export backup");
		exportButton.addEventListener("click", () => {
			const url = URL.createObjectURL(new Blob([options.onExport()], { type: "application/json" }));
			h("a", {
				href: url,
				download: "bpedia-filter-backup.json"
			}).click();
			setTimeout(() => URL.revokeObjectURL(url), 1e4);
		});
		const file = h("input", {
			type: "file",
			accept: ".json,application/json",
			hidden: true
		});
		file.addEventListener("change", async () => {
			const json = await file.files?.[0]?.text();
			file.value = "";
			if (json === void 0) return;
			try {
				options.onImport(json);
			} catch {
				alert("That file is not a Babepedia Filter backup.");
			}
		});
		const importButton = h("button", {
			type: "button",
			class: "text-button"
		}, "Import backup");
		importButton.addEventListener("click", () => file.click());
		const summary = h("p", { "aria-live": "polite" });
		const reset = h("button", {
			type: "button",
			class: "text-button"
		}, "Reset");
		reset.addEventListener("click", () => {
			Object.assign(state, structuredClone(DEFAULT_FILTERS));
			emit(true);
		});
		const close = h("button", {
			type: "button",
			class: "close",
			"aria-label": "Close filters"
		}, "×");
		const notice = h("p", {
			class: "notice",
			role: "status",
			hidden: true
		});
		const dialog = h("dialog", {
			"aria-label": "Filters",
			tabindex: -1
		}, h("header", {}, h("div", {}, h("h2", {}, "Filters"), summary), reset, close), h("div", { class: "body" }, notice, search, h("label", { class: "stack" }, h("span", { class: "label" }, "Sort"), sort), segmented("Performer", "professionFilter", [
			["all", "All"],
			["pornstar", "Porn star"],
			["non-pornstar", "Not porn"]
		]), segmented("Breasts", "boobs", [
			["all", "All"],
			["natural", "Natural"],
			["implants", "Implants"]
		]), ...RANGES.map(range), h("div", { class: "group" }, h("div", { class: "label" }, "Rating", ratingOutput), rating), h("label", { class: "stack" }, h("span", { class: "label" }, "Minimum favorites"), favorites), ...groups.map((group) => group.details), h("details", {}, h("summary", {}, "Settings"), h("div", { class: "settings" }, ...toggles, h("div", { class: "pair" }, exportButton, importButton, file), clear, cacheNote))));
		const count = h("b");
		const fab = h("button", {
			type: "button",
			class: "fab",
			title: "Filters (F)",
			"aria-label": "Filters"
		}, filterIcon(), count);
		const pill = h("span", {
			class: "pill",
			hidden: true
		});
		const toggle = () => {
			if (dialog.open) return dialog.close();
			dialog.showModal();
			dialog.focus();
		};
		fab.addEventListener("click", toggle);
		close.addEventListener("click", () => dialog.close());
		dialog.addEventListener("click", (event) => {
			if (event.target === dialog && event.clientX < dialog.getBoundingClientRect().left) dialog.close();
		});
		document.addEventListener("keydown", (event) => {
			if (event.key.toLowerCase() !== "f" || event.ctrlKey || event.metaKey || event.altKey) return;
			const target = event.composedPath()[0];
			if (target.isContentEditable || target.matches(TYPING)) return;
			event.preventDefault();
			toggle();
		});
		const host = h("div", { id: "bp-root" });
		const style = h("style", {}, panel_default);
		host.attachShadow({ mode: "open" }).append(style, h("div", { class: "dock" }, pill, fab), dialog);
		document.body.append(host);
		const syncTheme = () => host.toggleAttribute("data-dark", document.body.classList.contains("lightsoff"));
		new MutationObserver(syncTheme).observe(document.body, { attributeFilter: ["class"] });
		syncTheme();
		function renderStatus() {
			if (!view) return;
			const pause = view.blockedUntil - Date.now();
			const waiting = view.unchecked;
			const paused = pause > 0 ? `Babepedia rate limit. Resuming in ${countdown(pause)}.` : "";
			const checking = waiting ? `${waiting} not checked yet.` : "";
			notice.textContent = [paused, checking].filter(Boolean).join(" ");
			notice.hidden = !notice.textContent;
			pill.textContent = paused ? `Paused ${countdown(pause)}` : waiting ? `Checking ${waiting}…` : "";
			pill.hidden = !pill.textContent;
			if (pause > 0) timer ??= setInterval(renderStatus, 1e3);
			else {
				clearInterval(timer);
				timer = void 0;
			}
		}
		for (const sync of syncers) sync();
		return { update(next) {
			view = next;
			const active = activeCount(state);
			count.textContent = String(active);
			count.hidden = !active;
			reset.hidden = !active && state.sort === "site";
			summary.textContent = active ? `Showing ${next.shown} of ${next.total}` : `${next.total} performers`;
			cacheNote.textContent = `${next.cached} saved on this device.`;
			for (const group of groups) group.render();
			renderStatus();
		} };
	}
	var slugOf = (href) => href.match(/\/babe\/([^/?#]+)/)?.[1] ?? null;
	var cards = [];
	var known = new WeakSet();
	var onScreen = new Set();
	var failed = new Set();
	var layout = "";
	var filters;
	function readCard(el) {
		const link = el.querySelector("a[href*=\"/babe/\"]");
		const slug = link && slugOf(link.getAttribute("href") ?? "");
		if (!link || !slug) return null;
		const name = link.title.includes(" / ") ? link.title : link.querySelector("img")?.alt || slug.replace(/_/g, " ");
		const rating = el.textContent?.match(/(\d+(?:\.\d+)?)\/10/);
		return {
			el,
			slug,
			name,
			cardRating: rating ? Number(rating[1]) : null
		};
	}
	function scan(watch) {
		let added = 0;
		for (const el of document.querySelectorAll(".thumbshot:not(.menuthumb)")) {
			if (known.has(el)) continue;
			const card = readCard(el);
			if (!card) continue;
			known.add(el);
			cards.push(card);
			watch.observe(el);
			added++;
		}
		return added;
	}
	var subject = (card) => ({
		name: card.name,
		cardRating: card.cardRating,
		profile: Cache.get(card.slug)
	});
	var missing = (card) => !failed.has(card.slug) && !Cache.get(card.slug);
	function nextSlug() {
		const visible = cards.filter((card) => onScreen.has(card.el));
		return (visible.find(missing) ?? cards.find((card) => missing(card) && needsProfile(filters, card.cardRating) && matches(subject(card), {
			...DEFAULT_FILTERS,
			searchQuery: filters.searchQuery,
			minRating: card.cardRating === null ? 0 : filters.minRating
		})) ?? visible.find((card) => {
			const profile = Cache.get(card.slug);
			return !failed.has(card.slug) && profile && Cache.isStale(profile);
		}))?.slug ?? null;
	}
	function apply() {
		const tags = Object.fromEntries(TAG_KEYS.map((key) => [key, new Map()]));
		const subjects = cards.map((card) => ({
			card,
			...subject(card)
		}));
		let shown = 0;
		let unchecked = 0;
		for (const item of subjects) {
			const { card, profile } = item;
			if (profile) {
				renderBadges(card.el, profile, filters.sort, card.cardRating !== null);
				for (const key of TAG_KEYS) for (const value of tagValues(profile, key)) tags[key].set(value, (tags[key].get(value) ?? 0) + 1);
			} else if (!failed.has(card.slug) && needsProfile(filters, card.cardRating)) unchecked++;
			const visible = matches(item, filters);
			card.el.classList.toggle("bp-hidden", !visible);
			if (visible) shown++;
		}
		for (const { el } of cards) {
			const list = el.parentElement;
			if (filters.sort === "site") list.classList.remove("bp-sorting");
			else if (getComputedStyle(list).display === "block") list.classList.add("bp-sorting");
		}
		if (filters.sort === "site") for (const { el } of cards) el.style.order = "";
		else subjects.sort((a, b) => compare(a, b, filters.sort)).forEach(({ card }, i) => card.el.style.order = String(i + 1));
		const arranged = cards.map(({ el }) => el.classList.contains("bp-hidden") + el.style.order).join();
		if (arranged !== layout) {
			layout = arranged;
			window.dispatchEvent(new Event("scroll"));
		}
		return {
			shown,
			total: cards.length,
			unchecked,
			blockedUntil: Cache.getBlockedUntil(),
			tags,
			cached: Cache.size()
		};
	}
	function main() {
		Cache.load();
		if (/^\/babe\/[^/]+\/?$/.test(location.pathname)) {
			const slug = slugOf(location.pathname);
			const profile = parseProfile(document);
			if (slug && profile) Cache.set(slug, profile);
			return;
		}
		filters = Cache.getFilters();
		let panel = null;
		let frame = 0;
		const refresh = () => {
			frame ||= requestAnimationFrame(() => {
				frame = 0;
				panel?.update(apply());
			});
		};
		const loader = createLoader({
			next: nextSlug,
			done: (slug, profile) => {
				if (profile) Cache.set(slug, profile);
				else failed.add(slug);
				refresh();
			},
			blocked: refresh
		});
		const watch = new IntersectionObserver((entries) => {
			for (const { target, isIntersecting } of entries) if (isIntersecting) onScreen.add(target);
			else onScreen.delete(target);
			loader.wake();
		}, { rootMargin: "400px" });
		const start = () => {
			if (!scan(watch)) return;
			panel ??= createPanel({
				filters,
				badges: Cache.getBadges(),
				onFilters: (next, save) => {
					filters = next;
					if (save) Cache.setFilters(next);
					refresh();
					loader.wake();
				},
				onBadges: (badges) => {
					Cache.setBadges(badges);
					applyBadgeSettings(badges);
				},
				onExport: Cache.exportData,
				onImport: (json) => {
					const count = Cache.importData(json);
					alert(`Imported ${count} new or newer profiles. The page will reload.`);
					location.reload();
				},
				onClearCache: () => {
					Cache.clearProfiles();
					location.reload();
				}
			});
			applyBadgeSettings(Cache.getBadges());
			panel.update(apply());
			loader.wake();
		};
		start();
		new MutationObserver((mutations) => {
			if (mutations.some((m) => [...m.addedNodes].some((node) => node instanceof Element && (node.matches(".thumbshot") || node.querySelector(".thumbshot"))))) start();
		}).observe(document.getElementById("content") ?? document.body, {
			childList: true,
			subtree: true
		});
	}
	main();
})();
