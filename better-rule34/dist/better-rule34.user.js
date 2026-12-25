// ==UserScript==
// @name         Better Rule34Video
// @namespace    https://github.com/quantavil/userscript/
// @version      2.2.0
// @author       quantavil
// @description  Rule34Video enhancements: in-sheet minimum rating and view count filters, seamless infinite scroll, viewport preview autoplay, watch history tracking, and ad cleanup.
// @license      GPL-3.0-or-later
// @match        *://*.rule34video.com/*
// @match        *://rule34video.com/*
// @match        *://*.rule35video.com/*
// @match        *://rule35video.com/*
// @run-at       document-end
// ==/UserScript==

(function() {
	"use strict";
	var ENTITY_SEGMENTS = [
		"tags",
		"categories",
		"models",
		"channels",
		"playlists",
		"search"
	];
	var NON_LISTING_SEGMENTS = new Set([
		...ENTITY_SEGMENTS,
		"video",
		"videos"
	]);
	var ENTITY_PATH_RE = new RegExp(`^(\\/(?:${ENTITY_SEGMENTS.join("|")})\\/[^/]+)(?:\\/(\\d+))?\\/?$`);
	var CATALOG_PATH_RE = /^(\/[^/]+)(?:\/(\d+))?\/?$/;
	var WATCH_PATH_RE = /^\/videos?\/\d+(?:\/|$)/;
	function parsePositiveInt(raw) {
		if (!raw) return null;
		const n = Number.parseInt(raw, 10);
		return Number.isFinite(n) && n > 0 ? n : null;
	}
	function parseListingPath(pathname) {
		if (!pathname || pathname === "/" || WATCH_PATH_RE.test(pathname)) return null;
		const entityMatch = ENTITY_PATH_RE.exec(pathname);
		if (entityMatch) return {
			base: entityMatch[1],
			page: parsePositiveInt(entityMatch[2])
		};
		const catalogMatch = CATALOG_PATH_RE.exec(pathname);
		if (catalogMatch && !NON_LISTING_SEGMENTS.has(catalogMatch[1].slice(1))) return {
			base: catalogMatch[1],
			page: parsePositiveInt(catalogMatch[2])
		};
		return null;
	}
	function isPaginationKey(key) {
		return /^from/i.test(key) || /^page$/i.test(key) || /^p$/i.test(key);
	}
	function stripPageSegment(pathname) {
		if (!pathname || pathname === "/") return "/";
		const parsed = parseListingPath(pathname);
		return parsed ? `${parsed.base}/` : pathname;
	}
	function pageNumberFromPath(pathname) {
		return parseListingPath(pathname)?.page ?? null;
	}
	function appendPageToPath(pathname, pageNum) {
		if (!pathname || pathname === "/") return `/latest-updates/${pageNum}/`;
		const parsed = parseListingPath(pathname);
		if (parsed) return `${parsed.base}/${pageNum}/`;
		if (/\/\d+\/?$/.test(pathname)) return pathname.replace(/\/\d+\/?$/, `/${pageNum}/`);
		return pathname.endsWith("/") ? `${pathname}${pageNum}/` : `${pathname}/${pageNum}/`;
	}
	var DEFAULT_FILTER = {
		minRating: 0,
		minViews: 0,
		hideWatched: false
	};
	var VIEW_UNIT_MULTIPLIER = {
		K: 1e3,
		M: 1e6,
		B: 1e9
	};
	function parseViews(viewStr) {
		if (!viewStr) return null;
		const normalized = viewStr.trim().replace(/(\d)[\s\u00a0]+(?=\d)/g, "$1").replace(/(\d),(\d{1,2})(?=\s*[KkMmBb]\b)/g, "$1.$2").replace(/,/g, "");
		const match = /(\d+(?:\.\d+)?|\.\d+)\s*([KkMmBb])?/.exec(normalized);
		if (!match) return null;
		const num = Number.parseFloat(match[1]);
		if (!Number.isFinite(num)) return null;
		const unit = match[2]?.toUpperCase();
		const multiplier = unit ? VIEW_UNIT_MULTIPLIER[unit] ?? 1 : 1;
		return Math.round(num * multiplier);
	}
	function parseRatingPercent(ratingStr) {
		const match = /(\d{1,3})\s*%/.exec(ratingStr ?? "");
		return match ? Math.min(100, Number.parseInt(match[1], 10)) : null;
	}
	var SITE_ORIGIN = "https://rule34video.com/";
	var ALLOWED_HOSTS = [
		"rule34video.com",
		"rule34video.party",
		"rule35video.com"
	];
	var AD_PATH = "/v1/d.php";
	function isAllowedHost(hostname) {
		const host = hostname.toLowerCase();
		const currentHost = typeof window !== "undefined" ? window.location?.hostname?.toLowerCase() : "";
		return (currentHost ? [...ALLOWED_HOSTS, currentHost] : ALLOWED_HOSTS).some((allowed) => host === allowed || host.endsWith(`.${allowed}`));
	}
	function isAdLink(href) {
		if (!href || href.startsWith("#")) return false;
		try {
			const url = new URL(href, SITE_ORIGIN);
			if (url.protocol !== "http:" && url.protocol !== "https:") return false;
			return !isAllowedHost(url.hostname) || url.pathname.includes(AD_PATH);
		} catch {
			return false;
		}
	}
	function isAdCard(el) {
		if (el.classList.contains("spot-thumb") || el.closest(".spots")) return true;
		if (el.querySelector("iframe") || el.querySelector("template[data-r34c=\"ads\"]")) return true;
		const header = el.querySelector("header");
		if (header && /^\s*(ad|ads|advert\w*|sponsor\w*)\s*$/i.test(header.textContent ?? "")) return true;
		return isAdLink(el.querySelector("a.th, a[href]")?.getAttribute("href") ?? "");
	}
	function videoIdFromHref(href) {
		return /(?:video|videos)\/(\d+)/.exec(href || "")?.[1] ?? "";
	}
	function cardIdOf(el) {
		const href = el.querySelector("a.th, a[href*=\"/video/\"], a[href*=\"/videos/\"]")?.getAttribute("href") || "";
		return el.dataset.videoCardId || videoIdFromHref(href);
	}
	function extractCardData(el) {
		if (isAdCard(el)) return null;
		const id = cardIdOf(el);
		if (!id) return null;
		const rating = el.querySelector(".video-card-meta__rating, .rating");
		const views = el.querySelector(".video-card-meta__views, .video-views-count, .video-views") ?? el.querySelector(".views:not([class*=\"comment\" i]), [data-views]");
		return {
			id,
			ratingPercent: parseRatingPercent(rating?.textContent ?? "") ?? parseRatingPercent(rating?.getAttribute("title") || rating?.getAttribute("aria-label") || ""),
			viewsCount: parseViews(views?.textContent?.trim() ?? "") ?? parseViews(views?.getAttribute("data-views") || views?.getAttribute("title") || views?.getAttribute("aria-label") || "")
		};
	}
	function matchesClientFilter(card, filter, watched = false) {
		if (filter.hideWatched && watched) return false;
		if (filter.minRating > 0 && card.ratingPercent !== null && card.ratingPercent < filter.minRating) return false;
		if (filter.minViews > 0 && card.viewsCount !== null && card.viewsCount < filter.minViews) return false;
		return true;
	}
	function resolveNextPageUrl(currentUrlStr, nextRawHref) {
		try {
			const trimmedHref = nextRawHref.trim();
			if (!trimmedHref || trimmedHref.startsWith("#") || trimmedHref.startsWith("javascript:")) return "";
			const current = new URL(currentUrlStr);
			const next = new URL(trimmedHref, current.href);
			const own = new Set(next.searchParams.keys());
			current.searchParams.forEach((val, key) => {
				if (!isPaginationKey(key) && !own.has(key)) next.searchParams.append(key, val);
			});
			return next.toString();
		} catch {
			return nextRawHref;
		}
	}
	function parseKvsParameters(dataParams) {
		const raw = {};
		for (const part of (dataParams || "").split(";")) {
			const colon = part.indexOf(":");
			if (colon === -1) continue;
			const key = part.slice(0, colon).trim();
			if (key) raw[key] = part.slice(colon + 1).trim();
		}
		let fromParam = null;
		for (const key of Object.keys(raw)) {
			if (!/^from/i.test(key)) continue;
			const parsed = Number.parseInt(raw[key], 10);
			if (!Number.isNaN(parsed) && parsed > 0) {
				fromParam = parsed;
				break;
			}
		}
		return {
			fromParam,
			sortBy: raw["sort_by"] ? raw["sort_by"] : null
		};
	}
	var AD_SELECTOR = [
		".spot-thumb",
		".spots",
		".sidebar_ad_buttons",
		".footer_spots",
		".panel_header--promo",
		"ins.adsbyjuicy",
		"iframe[src*=\"sadbaguette\"]",
		"iframe[src*=\"traffic\"]",
		"iframe[src*=\"adserver\"]",
		"iframe[src*=\"/ads/\"]",
		"iframe[src*=\"juicy\"]",
		"iframe[src*=\"gentlefieldpattern\"]",
		"iframe[src*=\"trialhd\"]",
		"template[data-r34c=\"ads\"]"
	].join(",");
	function cleanAds(root = document) {
		for (const el of root.querySelectorAll(AD_SELECTOR)) (el.closest(".item.thumb") ?? el).remove();
		for (const thumb of root.querySelectorAll(".item.thumb")) if (isAdCard(thumb)) thumb.remove();
	}
	function h(tag, attrs = {}, ...children) {
		const el = document.createElement(tag);
		for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, value);
		el.append(...children);
		return el;
	}
	var FETCH_TIMEOUT_MS = 2e4;
	var LOAD_AHEAD_PX = 1200;
	function isListingPage(urlStr = window.location.href) {
		try {
			const { pathname } = new URL(urlStr);
			if (/^\/video(\/|$)|^\/videos\/\d+(?:\/|$)/.test(pathname)) return false;
			if (/^\/albums?(\/|$)/.test(pathname)) return false;
			if (/^\/(tags|categories|models|channels|playlists|search)\/?$/.test(pathname)) return false;
			return !/^\/(login|signup|invite|premium|static|info|feedback|members|my|upload|support)(\/|$)/.test(pathname);
		} catch {
			return true;
		}
	}
	var NON_VIDEO_CONTAINER_EXCLUSION = ":not([id^=\"list_categories_\"]):not([id^=\"list_playlists_\"]):not([id^=\"list_models_\"]):not([id^=\"list_tags_\"]):not([id^=\"list_albums_\"])";
	function findVideosContainer(root = document) {
		return root.querySelector(`[id*="list_videos"][id$="_items"].thumbs${NON_VIDEO_CONTAINER_EXCLUSION}`) || root.querySelector(`.content_general .thumbs${NON_VIDEO_CONTAINER_EXCLUSION}`) || root.querySelector(`.twocolumns .thumbs${NON_VIDEO_CONTAINER_EXCLUSION}`) || root.querySelector(`.thumbs${NON_VIDEO_CONTAINER_EXCLUSION}`) || root.querySelector("[id*=\"list_videos\"][id$=\"_items\"]");
	}
	function unclipBodyOverflow() {
		for (const w of document.querySelectorAll("body > div")) if (w.style.overflow === "hidden") w.style.overflow = "visible";
	}
	function readActiveSort(root = document) {
		const activeBtn = root.querySelector(".filters-panel__section--sort .btn.active, .filters-panel .btn.active[data-parameters*=\"sort_by\"]");
		const match = /(?:^|;)sort_by:([^;]*)(?:;|$)/.exec(activeBtn?.getAttribute("data-parameters") || "");
		if (match?.[1]) return match[1];
		return root.querySelector(".fs-sortlinks .is-on[data-sort]")?.getAttribute("data-sort") || null;
	}
	function computeNextPageUrl(currentUrlStr, nextPageNum, sortBy) {
		try {
			const url = new URL(currentUrlStr);
			if (sortBy !== void 0) {
				if (sortBy) url.searchParams.set("sort_by", sortBy);
				else url.searchParams.delete("sort_by");
			}
			if (url.pathname.includes("/search/")) {
				url.pathname = stripPageSegment(url.pathname);
				for (const k of Array.from(url.searchParams.keys())) if (isPaginationKey(k) && k !== "from_videos") url.searchParams.delete(k);
				url.searchParams.set("from_videos", String(nextPageNum));
				return url.toString();
			}
			url.pathname = appendPageToPath(url.pathname, nextPageNum);
			for (const k of Array.from(url.searchParams.keys())) if (isPaginationKey(k)) url.searchParams.delete(k);
			return url.toString();
		} catch {
			return null;
		}
	}
	function parseNextLink(root, baseUrl, fallbackSortBy) {
		const none = {
			url: null,
			fromParam: null,
			sortBy: null
		};
		const nextLink = root.querySelector(".fs-pager a[rel=\"next\"]:not([aria-disabled=\"true\"]), .pagination .item.pager.next a, .pagination .item.active + .item:not(.jump_to):not(.pager) a, .pagination a.next");
		if (!nextLink) return none;
		const raw = nextLink.getAttribute("href") || "";
		if (raw && !raw.startsWith("#") && !raw.startsWith("javascript:")) return {
			url: resolveNextPageUrl(baseUrl, raw) || null,
			fromParam: null,
			sortBy: null
		};
		const parsed = parseKvsParameters(nextLink.getAttribute("data-parameters") || "");
		if (parsed.fromParam === null) return none;
		const sortBy = parsed.sortBy !== null ? parsed.sortBy : fallbackSortBy ?? null;
		return {
			url: computeNextPageUrl(baseUrl, parsed.fromParam, sortBy),
			fromParam: parsed.fromParam,
			sortBy
		};
	}
	function resolveNextUrl(root, baseUrl) {
		return parseNextLink(root, baseUrl, readActiveSort(document)).url;
	}
	function pageOf(urlStr) {
		try {
			const url = new URL(urlStr, window.location.href);
			const query = url.searchParams.get("from_videos") ?? url.searchParams.get("from");
			const n = Number.parseInt(query ?? "", 10);
			return n > 0 ? n : pageNumberFromPath(url.pathname);
		} catch {
			return null;
		}
	}
	var AutoPager = class {
		container = null;
		statusContainer = null;
		sentinel = null;
		observer = null;
		nextUrl = null;
		lastPage = 1;
		generation = 0;
		activeFetch = null;
		isLoading = false;
		failed = false;
		scrollBound = false;
		seenCardIds = new Set();
		onNewCards;
		maybeLoad = () => {
			if (this.isLoading || this.failed || !this.nextUrl || !this.sentinel) return;
			if (this.sentinel.getBoundingClientRect().top <= window.innerHeight + LOAD_AHEAD_PX) this.loadNextPage();
		};
		constructor(options) {
			this.onNewCards = options.onNewCards;
		}
		init() {
			this.start();
			if (this.scrollBound || !this.container) return;
			this.scrollBound = true;
			let ticking = false;
			const onScroll = () => {
				if (ticking) return;
				ticking = true;
				requestAnimationFrame(() => {
					ticking = false;
					this.maybeLoad();
				});
			};
			window.addEventListener("scroll", onScroll, { passive: true });
			window.addEventListener("resize", onScroll, { passive: true });
		}
		nudge() {
			this.maybeLoad();
		}
		reset() {
			this.generation++;
			this.activeFetch?.abort();
			this.activeFetch = null;
			for (const sep of document.querySelectorAll(".br34-page-sep")) sep.remove();
			this.start();
		}
		start() {
			unclipBodyOverflow();
			this.container = findVideosContainer();
			if (!this.container) return;
			this.indexExistingCards();
			this.lastPage = pageOf(window.location.href) ?? 1;
			this.isLoading = false;
			this.failed = false;
			this.nextUrl = resolveNextUrl(document, window.location.href);
			this.mountStatusElements();
			this.setupObserver();
		}
		nextPageNumber() {
			return this.nextUrl && pageOf(this.nextUrl) || this.lastPage + 1;
		}
		indexExistingCards() {
			this.seenCardIds.clear();
			for (const card of this.container?.querySelectorAll(".item.thumb") ?? []) {
				const id = cardIdOf(card);
				if (id) this.seenCardIds.add(id);
			}
		}
		mountStatusElements() {
			if (!this.container) return;
			this.statusContainer ??= Object.assign(document.createElement("div"), { className: "br34-autopager-container" });
			this.sentinel ??= Object.assign(document.createElement("div"), { className: "br34-sentinel" });
			this.container.after(this.statusContainer);
			this.statusContainer.before(this.sentinel);
			this.updateStatusDisplay();
		}
		setupObserver() {
			this.observer?.disconnect();
			if (typeof IntersectionObserver === "undefined" || !this.sentinel) return;
			this.observer = new IntersectionObserver(this.maybeLoad, { rootMargin: `${LOAD_AHEAD_PX}px 0px` });
			this.observer.observe(this.sentinel);
		}
		updateStatusDisplay() {
			if (!this.statusContainer) return;
			this.statusContainer.replaceChildren(this.statusNode());
		}
		statusNode() {
			if (this.isLoading) return h("div", {
				class: "br34-autopager-loading",
				role: "status"
			}, h("div", { class: "br34-spinner" }), h("span", {}, `LOADING PAGE ${this.nextPageNumber()}…`));
			if (this.failed) return h("div", {
				class: "br34-autopager-end br34-autopager-error",
				role: "alert"
			}, `COULD NOT LOAD PAGE ${this.nextPageNumber()} · `, this.loadButton("br34-retry", "RETRY"));
			if (!this.nextUrl) return h("div", { class: "br34-autopager-end" }, `END OF LIST · ${this.seenCardIds.size} VIDEOS`);
			return this.loadButton("br34-more", `LOAD PAGE ${this.nextPageNumber()}`);
		}
		loadButton(className, label) {
			const button = h("button", {
				type: "button",
				class: className
			}, label);
			button.addEventListener("click", () => void this.loadNextPage());
			return button;
		}
		async fetchCards(url, gen) {
			const controller = new AbortController();
			this.activeFetch = controller;
			const timer = window.setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
			try {
				const response = await fetch(url, {
					credentials: "include",
					signal: controller.signal,
					headers: { Accept: "text/html,application/xhtml+xml" }
				});
				if (!response.ok) throw new Error(`HTTP ${response.status} fetching ${url}`);
				const doc = new DOMParser().parseFromString(await response.text(), "text/html");
				const finalUrl = response.url || url;
				if (gen !== this.generation) return {
					doc,
					cards: [],
					finalUrl
				};
				cleanAds(doc);
				const scope = findVideosContainer(doc) ?? doc;
				const cards = [];
				for (const card of scope.querySelectorAll(".item.thumb")) {
					if (isAdCard(card)) continue;
					const id = cardIdOf(card);
					if (!id || this.seenCardIds.has(id)) continue;
					this.seenCardIds.add(id);
					prepareCard(card);
					cards.push(card);
				}
				return {
					doc,
					cards,
					finalUrl
				};
			} finally {
				window.clearTimeout(timer);
				if (this.activeFetch === controller) this.activeFetch = null;
			}
		}
		async loadNextPage() {
			if (this.isLoading || !this.nextUrl) return;
			this.container = findVideosContainer();
			if (!this.container) return;
			const gen = this.generation;
			const fetchUrl = this.nextUrl;
			const page = this.nextPageNumber();
			this.isLoading = true;
			this.failed = false;
			this.updateStatusDisplay();
			let added = [];
			try {
				const { doc, cards, finalUrl } = await this.fetchCards(fetchUrl, gen);
				if (gen !== this.generation) return;
				this.lastPage = page;
				if (cards.length === 0) this.nextUrl = null;
				else {
					const sep = h("div", { class: "br34-page-sep" }, `[ PAGE ${page} ]`);
					this.container.append(sep, ...cards);
					this.nextUrl = resolveNextUrl(doc, finalUrl);
					added = cards;
				}
			} catch (err) {
				if (gen !== this.generation) return;
				this.failed = true;
				console.error("[Better Rule34] AutoPager error:", err);
			} finally {
				if (gen === this.generation) {
					this.isLoading = false;
					this.updateStatusDisplay();
					unclipBodyOverflow();
				}
			}
			if (added.length > 0) this.onNewCards(added);
		}
	};
	function prepareCard(card) {
		const img = card.querySelector("img");
		if (!img) return;
		const real = img.getAttribute("data-rd-src") || img.getAttribute("data-webp") || img.getAttribute("data-original") || img.getAttribute("data-src");
		if (real) img.src = real;
		for (const attr of [
			"data-rd-src",
			"data-original",
			"data-webp",
			"data-src"
		]) img.removeAttribute(attr);
		img.classList.remove("lazy-load");
		img.loading = "lazy";
	}
	function pickTop(items, max, minRatio) {
		return items.filter((c) => c.ratio >= minRatio).sort((a, b) => b.ratio - a.ratio).slice(0, Math.max(0, max)).map((c) => c.item);
	}
	var MAX_ATTEMPTS = 3;
	var RETRY_DELAY_MS = 1500;
	function previewUrlOf(wrap) {
		return wrap.dataset.preview || wrap.closest("[data-preview]")?.dataset.preview || null;
	}
	var AutoplayController = class {
		maxActive;
		minRatio;
		isEligible;
		enabled;
		io;
		tracked = new Map();
		players = new Map();
		attempts = new Map();
		retryTimers = new Map();
		onVisibilityChange = () => this.reconcile();
		constructor(options) {
			this.maxActive = options.maxActive;
			this.minRatio = options.minRatio;
			this.enabled = options.enabled;
			this.isEligible = options.isEligible ?? (() => true);
			this.io = typeof IntersectionObserver === "undefined" ? null : new IntersectionObserver((entries) => {
				for (const entry of entries) {
					const t = this.tracked.get(entry.target);
					if (t) t.ratio = entry.intersectionRatio;
				}
				this.reconcile();
			}, { threshold: [
				0,
				.25,
				.5,
				.75,
				1
			] });
			document.addEventListener("visibilitychange", this.onVisibilityChange);
		}
		observe(card) {
			const wrap = card.querySelector(".wrap_image");
			if (!this.io || !wrap || this.tracked.has(wrap)) return;
			this.tracked.set(wrap, {
				card,
				ratio: 0
			});
			this.io.observe(wrap);
		}
		unobserve(card) {
			for (const [wrap, t] of Array.from(this.tracked)) {
				if (t.card !== card) continue;
				this.io?.unobserve(wrap);
				this.forget(wrap);
				this.tracked.delete(wrap);
			}
		}
		refresh() {
			this.reconcile();
		}
		reset() {
			for (const wrap of [...this.players.keys(), ...this.retryTimers.keys()]) this.forget(wrap);
			for (const wrap of this.tracked.keys()) this.io?.unobserve(wrap);
			this.tracked.clear();
			this.attempts.clear();
		}
		reconcile() {
			for (const t of Array.from(this.tracked.values())) if (!t.card.isConnected) this.unobserve(t.card);
			if (!this.enabled || document.hidden) {
				for (const wrap of Array.from(this.players.keys())) this.stop(wrap);
				return;
			}
			const candidates = [];
			for (const [wrap, t] of this.tracked) {
				if ((this.attempts.get(wrap) ?? 0) >= MAX_ATTEMPTS) continue;
				if (!this.isEligible(t.card) || !previewUrlOf(wrap)) continue;
				candidates.push({
					item: wrap,
					ratio: t.ratio
				});
			}
			const wanted = new Set(pickTop(candidates, this.maxActive, this.minRatio));
			for (const wrap of Array.from(this.players.keys())) if (!wanted.has(wrap)) this.stop(wrap);
			for (const wrap of wanted) if (!this.players.has(wrap) && !this.retryTimers.has(wrap)) this.start(wrap);
		}
		start(wrap) {
			const url = previewUrlOf(wrap);
			if (!url) return;
			const video = document.createElement("video");
			video.className = "br34-autoplay-video";
			video.muted = true;
			video.defaultMuted = true;
			video.loop = true;
			video.playsInline = true;
			video.preload = "auto";
			video.setAttribute("aria-hidden", "true");
			video.addEventListener("playing", () => {
				this.attempts.delete(wrap);
				wrap.classList.add("br34-playing");
			});
			video.addEventListener("error", () => this.fail(wrap, video));
			video.src = url;
			wrap.append(video);
			this.players.set(wrap, video);
			video.play().catch((err) => {
				if (err?.name !== "AbortError") this.fail(wrap, video);
			});
		}
		fail(wrap, video) {
			if (this.players.get(wrap) !== video) return;
			const tries = (this.attempts.get(wrap) ?? 0) + 1;
			this.attempts.set(wrap, tries);
			this.stop(wrap);
			if (tries >= MAX_ATTEMPTS) return;
			window.clearTimeout(this.retryTimers.get(wrap));
			this.retryTimers.set(wrap, window.setTimeout(() => {
				this.retryTimers.delete(wrap);
				this.reconcile();
			}, RETRY_DELAY_MS * tries));
		}
		stop(wrap) {
			wrap.classList.remove("br34-playing");
			const video = this.players.get(wrap);
			if (!video) return;
			this.players.delete(wrap);
			video.pause();
			video.removeAttribute("src");
			video.load();
			video.remove();
		}
		forget(wrap) {
			this.stop(wrap);
			window.clearTimeout(this.retryTimers.get(wrap));
			this.retryTimers.delete(wrap);
			this.attempts.delete(wrap);
		}
	};
	var WATCH_KEY = "better_rule34_watch_v2";
	var MAX_RECORDS = 5e3;
	var VALID_ID = /^\d{1,12}$/;
	function parseWatchMap(raw) {
		if (!raw) return {};
		let parsed;
		try {
			parsed = JSON.parse(raw);
		} catch {
			return {};
		}
		if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
		const out = {};
		for (const [id, value] of Object.entries(parsed)) {
			if (!VALID_ID.test(id) || !value || typeof value !== "object") continue;
			const { at, manual } = value;
			if (typeof at !== "number" || !Number.isFinite(at)) continue;
			out[id] = {
				at,
				manual: manual === true
			};
		}
		return out;
	}
	function pruneWatchMap(map, max = MAX_RECORDS) {
		const entries = Object.entries(map);
		if (entries.length <= max) return map;
		entries.sort((a, b) => b[1].at - a[1].at);
		return Object.fromEntries(entries.slice(0, max));
	}
	function defaultStore() {
		try {
			return typeof localStorage === "undefined" ? null : localStorage;
		} catch {
			return null;
		}
	}
	var store = defaultStore();
	var cache = null;
	var listeners = new Set();
	function notify() {
		for (const fn of listeners) fn();
	}
	function read() {
		if (!cache) {
			let raw = null;
			try {
				raw = store?.getItem(WATCH_KEY) ?? null;
			} catch {
				raw = null;
			}
			cache = parseWatchMap(raw);
		}
		return cache;
	}
	function write(map) {
		cache = map;
		try {
			store?.setItem(WATCH_KEY, JSON.stringify(map));
		} catch {}
		notify();
	}
	function isWatched(id) {
		return VALID_ID.test(id) && Object.prototype.hasOwnProperty.call(read(), id);
	}
	function markWatched(id, manual = false, now = Date.now()) {
		if (!VALID_ID.test(id)) return;
		write(pruneWatchMap({
			...read(),
			[id]: {
				at: now,
				manual
			}
		}));
	}
	function unmarkWatched(id) {
		if (!isWatched(id)) return;
		const next = { ...read() };
		delete next[id];
		write(next);
	}
	function toggleWatched(id) {
		if (isWatched(id)) {
			unmarkWatched(id);
			return false;
		}
		markWatched(id, true);
		return true;
	}
	function onWatchChange(fn) {
		listeners.add(fn);
		return () => {
			listeners.delete(fn);
		};
	}
	if (typeof window !== "undefined") window.addEventListener("storage", (e) => {
		if (e.key === WATCH_KEY) {
			cache = null;
			notify();
		}
	});
	var MARK_CLASS = "br34-mark";
	function decorateCard(card, id, watched) {
		const wrap = card.querySelector(".wrap_image");
		if (!wrap || !id || wrap.querySelector(`.${MARK_CLASS}`)) return;
		const button = document.createElement("button");
		button.type = "button";
		button.className = MARK_CLASS;
		button.dataset.id = id;
		button.addEventListener("click", (e) => {
			e.preventDefault();
			e.stopPropagation();
			toggleWatched(id);
		});
		wrap.append(button);
		paintCard(card, watched);
	}
	function paintCard(card, watched) {
		card.classList.toggle("br34-watched", watched);
		const button = card.querySelector(`.${MARK_CLASS}`);
		if (!button) return;
		button.textContent = watched ? "✓ WATCHED" : "+ MARK";
		button.title = watched ? "Mark as unwatched" : "Mark as watched";
		button.setAttribute("aria-pressed", String(watched));
	}
	var VIDEO_LINK_SELECTOR = "a[href*=\"/video/\"], a[href*=\"/videos/\"]";
	function hardenAnchor(a) {
		if (a.target !== "_blank") a.target = "_blank";
		const rel = (a.getAttribute("rel") || "").toLowerCase();
		if (!rel.includes("noopener")) a.setAttribute("rel", (rel ? `${rel} ` : "") + "noopener");
	}
	function hardenAnchorsIn(root) {
		for (const a of root.querySelectorAll(VIDEO_LINK_SELECTOR)) if (videoIdFromHref(a.getAttribute("href") || "")) hardenAnchor(a);
	}
	function shouldNewTabClick(e) {
		return e.button === 0 && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey;
	}
	var CONTROLS = "button, [role=\"button\"], input, select, label";
	var wired = false;
	function initNewTab(scope = document) {
		hardenAnchorsIn(scope);
		if (wired) return;
		wired = true;
		document.addEventListener("click", (e) => {
			const target = e.target instanceof Element ? e.target : null;
			if (!target || target.closest(CONTROLS)) return;
			const anchor = target.closest(VIDEO_LINK_SELECTOR);
			if (!anchor || !videoIdFromHref(anchor.getAttribute("href") || "")) return;
			hardenAnchor(anchor);
			if (!shouldNewTabClick(e)) return;
			e.preventDefault();
			e.stopPropagation();
			window.open(anchor.href, "_blank", "noopener");
		}, true);
	}
	var STORAGE_KEY = "better_rule34_console_v2";
	var DUR_PRESET_ATTR = "data-br34-dur";
	var DUR_MIN_MINUTES = "1";
	var DUR_MAX_MINUTES = "60";
	var RATING_PRESETS = [
		0,
		50,
		60,
		70,
		75,
		80,
		85,
		90,
		95
	];
	var VIEWS_PRESETS = [
		0,
		1e3,
		5e3,
		1e4,
		25e3,
		5e4,
		75e3,
		1e5,
		25e4,
		5e5
	];
	function ratingLabel(min) {
		return min > 0 ? `${min}%+` : "Any";
	}
	function viewsLabel(min) {
		if (min <= 0) return "Any";
		if (min >= 1e6) return `${min / 1e6}M+`;
		return `${min / 1e3}K+`;
	}
	function nearestPreset(value, presets) {
		let best = presets[0];
		for (const p of presets) if (Math.abs(p - value) < Math.abs(best - value)) best = p;
		return best;
	}
	function finiteOr(v, fallback) {
		return typeof v === "number" && Number.isFinite(v) ? v : fallback;
	}
	function loadFilter(raw) {
		let saved = {};
		try {
			saved = (raw ? JSON.parse(raw) : null) ?? {};
		} catch {
			saved = {};
		}
		return {
			minRating: nearestPreset(finiteOr(saved.minRating, 0), RATING_PRESETS),
			minViews: nearestPreset(finiteOr(saved.minViews, 0), VIEWS_PRESETS),
			hideWatched: saved.hideWatched === true
		};
	}
	var WATCHED_PRESETS = [0, 1];
	function watchedLabel(hide) {
		return hide ? "Hide" : "Show";
	}
	function section(kind, title, ariaLabel, presets, label) {
		const pills = presets.map((value) => h("button", {
			type: "button",
			class: "fs-opt radio",
			"aria-pressed": "false",
			"data-br34-kind": kind,
			"data-br34-value": String(value)
		}, label(value)));
		return h("div", { class: "fs-sec" }, h("div", { class: "fs-sec__h" }, h("h3", {}, title), h("span", {
			class: "fs-right fs-hint",
			"data-out": kind
		})), h("div", {
			class: "fs-opts",
			role: "group",
			"aria-label": ariaLabel
		}, ...pills));
	}
	function readStorage() {
		try {
			return localStorage.getItem(STORAGE_KEY);
		} catch {
			return null;
		}
	}
	var SheetFilter = class {
		onChange;
		roots = new Set();
		shown = "";
		chipText = h("span");
		chip;
		filter;
		constructor(onChange) {
			this.onChange = onChange;
			this.filter = loadFilter(readStorage());
			const clear = h("button", {
				type: "button",
				class: "br34-clear"
			}, "CLEAR");
			clear.addEventListener("click", () => this.reset());
			this.chip = h("div", {
				class: "br34-chip",
				role: "status"
			}, this.chipText, clear);
			this.paint();
		}
		getFilter() {
			return { ...this.filter };
		}
		mount(body) {
			const existing = body.querySelector(":scope > .br34-root");
			const root = existing ?? this.build();
			if (body.lastElementChild !== root) body.append(root);
			if (existing) return;
			for (const old of this.roots) if (!old.isConnected) this.roots.delete(old);
			this.roots.add(root);
			this.paint();
		}
		build() {
			const root = h("div", { class: "br34-root" }, section("rating", "Min rating", "Minimum rating", RATING_PRESETS, ratingLabel), section("views", "Min views", "Minimum views", VIEWS_PRESETS, viewsLabel), section("watched", "Watched", "Watched videos", WATCHED_PRESETS, watchedLabel), h("p", { class: "fs-hint br34-count" }));
			root.addEventListener("click", this.onPillClick);
			return root;
		}
		reset() {
			this.filter = { ...DEFAULT_FILTER };
			this.commit();
		}
		setCount(visible, total, list) {
			this.shown = `${visible} of ${total} loaded videos shown`;
			this.paintCount();
			const { minRating, minViews, hideWatched } = this.filter;
			const active = [
				minRating > 0 ? `${ratingLabel(minRating)} rating` : "",
				minViews > 0 ? `${viewsLabel(minViews)} views` : "",
				hideWatched ? "watched hidden" : ""
			].filter(Boolean);
			if (!list || active.length === 0) {
				this.chip.remove();
				return;
			}
			const text = `FILTERS: ${active.join(" · ")} · ${visible} of ${total} shown`;
			if (this.chipText.textContent !== text) this.chipText.textContent = text;
			if (this.chip.nextElementSibling !== list) list.before(this.chip);
		}
		onPillClick = (e) => {
			const pillEl = e.target instanceof Element ? e.target.closest("[data-br34-kind]") : null;
			if (!pillEl) return;
			e.stopPropagation();
			const value = Number(pillEl.dataset.br34Value);
			if (!Number.isFinite(value)) return;
			const kind = pillEl.dataset.br34Kind;
			if (kind === "rating") this.filter.minRating = value;
			else if (kind === "views") this.filter.minViews = value;
			else this.filter.hideWatched = value === 1;
			this.commit();
		};
		commit() {
			this.paint();
			try {
				localStorage.setItem(STORAGE_KEY, JSON.stringify(this.filter));
			} catch {}
			this.onChange({ ...this.filter });
		}
		paintCount() {
			for (const root of this.roots) {
				const count = root.querySelector(".br34-count");
				if (count.textContent !== this.shown) count.textContent = this.shown;
			}
		}
		paint() {
			const { minRating, minViews, hideWatched } = this.filter;
			const current = {
				rating: minRating,
				views: minViews,
				watched: Number(hideWatched)
			};
			const labels = {
				rating: ratingLabel(minRating),
				views: viewsLabel(minViews),
				watched: watchedLabel(current.watched)
			};
			for (const root of this.roots) {
				for (const btn of root.querySelectorAll("[data-br34-kind]")) {
					const on = Number(btn.dataset.br34Value) === current[btn.dataset.br34Kind];
					btn.classList.toggle("is-on", on);
					btn.setAttribute("aria-pressed", String(on));
				}
				for (const out of root.querySelectorAll("[data-out]")) out.textContent = labels[out.dataset.out];
			}
			this.paintCount();
		}
	};
	function typeDuration(sheet, field, value) {
		const input = sheet.querySelector(`[data-sec="dur"] [data-field="${field}"]`);
		if (!input) return;
		input.value = value;
		input.dispatchEvent(new Event("input", { bubbles: true }));
		input.dispatchEvent(new Event("change", { bubbles: true }));
	}
	function mountDurationPreset(body) {
		const durSec = body.querySelector("[data-sec=\"dur\"]");
		const opts = durSec?.querySelector(".fs-opts");
		if (!durSec || !opts) return;
		let btn = opts.querySelector(`[${DUR_PRESET_ATTR}="1-60"]`);
		if (!btn) {
			btn = h("button", {
				type: "button",
				class: "fs-opt radio",
				[DUR_PRESET_ATTR]: "1-60",
				"aria-pressed": "false"
			}, "1–60 min");
			btn.addEventListener("click", (e) => {
				e.stopPropagation();
				const sheet = body.parentElement ?? document;
				durSec.querySelector("[data-set=\"dur|custom\"]")?.click();
				typeDuration(sheet, "dmin", DUR_MIN_MINUTES);
				typeDuration(sheet, "dmax", DUR_MAX_MINUTES);
			});
			const customBtn = opts.querySelector("[data-set=\"dur|custom\"]");
			opts.insertBefore(btn, customBtn);
		}
		const dmin = durSec.querySelector("[data-field=\"dmin\"]")?.value.trim();
		const dmax = durSec.querySelector("[data-field=\"dmax\"]")?.value.trim();
		const active = dmin === DUR_MIN_MINUTES && dmax === DUR_MAX_MINUTES;
		btn.classList.toggle("is-on", active);
		btn.setAttribute("aria-pressed", String(active));
	}
	var CSS = `
/* ==========================================================================
   Better Rule34Video: dark industrial theme
   ========================================================================== */

body {
  background: #08060a !important;
  color: #e5e5e9 !important;
  font-family: 'Inter', -apple-system, BlinkMacSystemFont, sans-serif !important;
}

/* Header & Container Cleanup */
.header {
  background: #0a070e !important;
  border-bottom: 1px solid #ff0055 !important;
  box-shadow: 0 4px 20px rgba(255, 0, 85, 0.15) !important;
}

.logo a svg {
  filter: drop-shadow(0 0 8px rgba(255, 0, 85, 0.6));
}

.headline .title {
  font-family: 'JetBrains Mono', 'IBM Plex Mono', monospace !important;
  text-transform: uppercase !important;
  letter-spacing: 0.06em !important;
  color: #ffffff !important;
  border-left: 3px solid #ff0055;
  padding-left: 10px;
}

/* Card Enhancements */
.item.thumb {
  background: #0e0a14 !important;
  border: 1px solid rgba(255, 0, 85, 0.25) !important;
  border-radius: 4px !important;
  padding: 6px 6px 8px 6px !important;
  margin-bottom: 16px !important;
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.7) !important;
  transition: transform 0.15s ease, border-color 0.15s ease, box-shadow 0.15s ease !important;
  overflow: hidden !important;
  box-sizing: border-box !important;
}

.item.thumb:hover {
  transform: translateY(-3px) !important;
  border-color: #ff0055 !important;
  box-shadow: 0 8px 24px rgba(255, 0, 85, 0.35), 0 0 10px rgba(255, 0, 85, 0.15) !important;
}

.item.thumb .th {
  display: block !important;
  text-decoration: none !important;
  color: inherit !important;
  width: 100% !important;
}

.th .wrap_image {
  position: relative !important;
  border-radius: 2px !important;
  overflow: hidden !important;
  background: #050307 !important;
  border: 1px solid rgba(255, 255, 255, 0.06) !important;
  width: 100% !important;
  display: block !important;
}

.item.thumb .wrap_image img {
  width: 100% !important;
  height: auto !important;
  display: block !important;
}

.item.thumb .thumb_title {
  color: #f1f1f5 !important;
  font-family: 'Inter', system-ui, -apple-system, sans-serif !important;
  font-size: 12.5px !important;
  font-weight: 600 !important;
  line-height: 1.35 !important;
  height: 2.7em !important;
  max-height: 2.7em !important;
  overflow: hidden !important;
  text-overflow: ellipsis !important;
  display: -webkit-box !important;
  -webkit-box-orient: vertical !important;
  -webkit-line-clamp: 2 !important;
  margin: 6px 0 4px 0 !important;
  padding: 0 2px !important;
  transition: color 0.15s ease !important;
}

.item.thumb:hover .thumb_title {
  color: #ff0055 !important;
}

/* Metadata Row (Clean 2-item layout: Rating on left, Views on right) */
.item.thumb .thumb_info,
.item.thumb .video-card-meta {
  display: flex !important;
  align-items: center !important;
  justify-content: space-between !important;
  gap: 6px !important;
  font-family: 'JetBrains Mono', monospace !important;
  font-size: 11px !important;
  color: #8c8998 !important;
  padding: 2px 2px 0 2px !important;
  margin: 0 !important;
  line-height: 1.2 !important;
  width: 100% !important;
  box-sizing: border-box !important;
}

.item.thumb .thumb_info .rating,
.item.thumb .video-card-meta__rating {
  color: #00e676 !important;
  font-weight: 700 !important;
  display: inline-flex !important;
  align-items: center !important;
  gap: 3px !important;
  white-space: nowrap !important;
}

.item.thumb .thumb_info .rating svg,
.item.thumb .video-card-meta__rating svg {
  fill: #00e676 !important;
  width: 12px !important;
  height: 12px !important;
}

.item.thumb .video-views-count,
.item.thumb .video-card-meta__views {
  color: #a5a2b3 !important;
  font-weight: 700 !important;
  display: inline-flex !important;
  align-items: center !important;
  gap: 3px !important;
  white-space: nowrap !important;
}

.item.thumb .video-views-count svg,
.item.thumb .video-card-meta__views svg {
  fill: #a5a2b3 !important;
  width: 12px !important;
  height: 12px !important;
}

/* Hide "x min / hours ago" and card comment counts */
.item.thumb .added,
.thumb_info .added,
.video-card-meta__date {
  display: none !important;
}

.item.thumb [class*="comment" i] {
  display: none !important;
}

/* Suppress ads */
.spot-thumb,
.spots,
.sidebar_ad_buttons,
.footer_spots,
ins.adsbyjuicy {
  display: none !important;
}

.item.thumb[data-br34-hidden="true"] {
  display: none !important;
}

/* Autopager status: loading, end of list, retry */
.br34-sentinel { height: 1px; }
.br34-autopager-container { width: 100%; margin: 20px 0; text-align: center; clear: both; }
.br34-autopager-loading {
  display: inline-flex; align-items: center; gap: 10px;
  background: rgba(9, 6, 13, 0.95); border: 1px solid #ff0055; border-radius: 6px;
  padding: 8px 18px; color: #fff;
  font: 700 11px/1 'JetBrains Mono', monospace; letter-spacing: 0.08em; text-transform: uppercase;
}
.br34-spinner {
  width: 12px; height: 12px; border: 2px solid rgba(255, 0, 85, 0.2); border-top-color: #ff0055;
  border-radius: 50%; animation: br34-spin 0.6s linear infinite;
}
@keyframes br34-spin { to { transform: rotate(360deg); } }
.br34-autopager-end {
  display: inline-block; background: rgba(9, 6, 13, 0.95); border: 1px solid rgba(255, 0, 85, 0.3);
  border-radius: 6px; color: #8c8998; padding: 8px 18px;
  font: 700 11px/1.4 'JetBrains Mono', monospace; letter-spacing: 0.08em; text-transform: uppercase;
}
.br34-autopager-error { border-color: #ff0055; color: #ff0055; }
.br34-retry, .br34-more, .br34-clear {
  padding: 6px 12px; color: #ff0055; background: transparent;
  border: 1px solid #ff0055; border-radius: 4px; cursor: pointer;
  font: 800 10px/1 'JetBrains Mono', monospace; letter-spacing: 0.08em;
}
.br34-retry, .br34-clear { margin-left: 8px; }
.br34-retry:hover, .br34-more:hover, .br34-clear:hover { background: #ff0055; color: #000; }

/* Bar above the list while a min rating, min views or hide-watched filter is on */
.br34-chip {
  width: 100%; flex-basis: 100%; grid-column: 1 / -1; box-sizing: border-box; clear: both;
  display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 4px;
  margin: 0 0 14px; padding: 7px 10px;
  border: 1px solid rgba(255, 0, 85, 0.4); border-radius: 6px;
  color: #e5e5e9; background: rgba(255, 0, 85, 0.07);
  font: 700 11px/1.4 'JetBrains Mono', monospace; letter-spacing: 0.04em;
}

/* Keyboard focus */
.item.thumb .th:focus-visible,
.br34-mark:focus-visible,
.br34-retry:focus-visible,
.br34-more:focus-visible,
.br34-clear:focus-visible {
  outline: 2px solid #ff0055 !important;
  outline-offset: 2px;
}

/* Page boundary between auto-loaded pages */
.br34-page-sep {
  width: 100%; flex-basis: 100%; grid-column: 1 / -1; clear: both; text-align: center;
  margin: 18px 0 22px; padding: 7px 0;
  border-top: 1px dashed rgba(255, 0, 85, 0.4); border-bottom: 1px dashed rgba(255, 0, 85, 0.4);
  color: #ff0055; background: rgba(255, 0, 85, 0.05);
  font: 800 10.5px/1.4 'JetBrains Mono', monospace; letter-spacing: 0.1em; user-select: none;
}

/* Watched cards: a dark, desaturated layer over the whole thumbnail */
.item.thumb.br34-watched .wrap_image::after {
  content: "";
  position: absolute;
  inset: 0;
  z-index: 4;
  background: rgba(8, 6, 10, 0.55);
  backdrop-filter: grayscale(1);
  -webkit-backdrop-filter: grayscale(1);
  pointer-events: none;
}
.item.thumb.br34-watched .thumb_title,
.item.thumb.br34-watched .thumb_info,
.item.thumb.br34-watched .video-card-meta { opacity: 0.5; }
.item.thumb .wrap_image .time,
.item.thumb .wrap_image .quality,
.item.thumb .wrap_image .sound,
.item.thumb .wrap_image .futa { z-index: 5; }

/* Mark button on each card: always visible, filled when watched */
.br34-mark {
  position: absolute; top: 6px; left: 6px; z-index: 6;
  padding: 3px 7px; color: #f1f1f5; background: rgba(10, 7, 14, 0.85);
  border: 1px solid rgba(255, 255, 255, 0.35); border-radius: 3px; cursor: pointer;
  font: 700 10px/1.2 'JetBrains Mono', monospace; letter-spacing: 0.04em;
}
.br34-mark:hover { border-color: #ff0055; color: #fff; }
.br34-mark[aria-pressed="true"] { background: #ff0055; border-color: #ff0055; color: #000; }

/* Autoplay previews: invisible until a frame is actually playing */
.br34-autoplay-video {
  position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover;
  z-index: 2; pointer-events: none; opacity: 0; transition: opacity 0.2s ease;
  background: #050307;
}
.br34-playing .br34-autoplay-video { opacity: 1; }
.br34-playing .custom-play { opacity: 0 !important; }

/* Min rating and min views inside the ALL FILTERS sheet */
.br34-root { margin-top: 2px; }
.br34-count { margin: 0; }

/* Video page: "Mark watched" in the action row, and the fallback button */
.vp-btn.br34-watch-btn.is-on { color: #ff0055; }
.br34-dock { position: fixed; right: 16px; bottom: 16px; z-index: 2147483647; display: flex; gap: 8px; }

@media (prefers-reduced-motion: reduce) {
  .br34-spinner { animation: none; }
  .br34-autoplay-video, .item.thumb { transition: none !important; }
}
`;
	var WATCH_THRESHOLD = .85;
	var MAX_JUMP_SECONDS = 2;
	var CHECK_PATH = "M9 16.2 4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4L9 16.2z";
	function watchIdFromPath(pathname) {
		const match = /^\/videos?\/(\d{1,12})(?:\/|$)/.exec(pathname);
		return match ? match[1] : null;
	}
	function createCoverageTracker(duration, threshold = WATCH_THRESHOLD, maxJump = MAX_JUMP_SECONDS) {
		const seen = new Set();
		let last = null;
		let reached = false;
		return {
			get covered() {
				return seen.size;
			},
			reset() {
				last = null;
			},
			update(time, playing) {
				if (!playing || !Number.isFinite(time) || !(duration > 0)) {
					last = null;
					return false;
				}
				if (last !== null && time >= last && time - last <= maxJump) for (let s = Math.floor(last); s <= Math.floor(time); s++) seen.add(s);
				else seen.add(Math.floor(time));
				last = time;
				if (!reached && Math.min(seen.size, duration) / duration >= threshold) {
					reached = true;
					return true;
				}
				return false;
			}
		};
	}
	function isMainVideo(v) {
		if (v.closest(".item.thumb")) return false;
		const src = v.currentSrc || v.src || v.querySelector("source")?.src || "";
		if (src.includes("/get_file/")) return true;
		if (!v.closest("#kt_player, .player, .video-player")) return false;
		if (!/^https?:/i.test(src)) return true;
		try {
			return isAllowedHost(new URL(src).hostname);
		} catch {
			return false;
		}
	}
	var attached = false;
	function attachWatchTracker() {
		const id = watchIdFromPath(window.location.pathname);
		if (!id || attached) return;
		attached = true;
		let video = null;
		let tracker = null;
		let duration = 0;
		const onTime = (e) => {
			const v = e.target;
			if (!(v instanceof HTMLVideoElement) || !isMainVideo(v)) return;
			const d = v.duration;
			if (!Number.isFinite(d) || d <= 0) return;
			if (!tracker || v !== video || Math.abs(d - duration) >= 1) {
				video = v;
				duration = d;
				tracker = createCoverageTracker(d);
			}
			const playing = !v.paused && !v.seeking && !v.ended;
			if (tracker.update(v.currentTime, playing) && !isWatched(id)) markWatched(id, false);
		};
		const onBreak = (e) => {
			if (e.target === video) tracker?.reset();
		};
		document.addEventListener("timeupdate", onTime, true);
		document.addEventListener("pause", onBreak, true);
		document.addEventListener("seeking", onBreak, true);
	}
	function paintToggle(button) {
		const on = isWatched(button.dataset.id ?? "");
		button.classList.toggle("is-on", on);
		button.setAttribute("aria-pressed", String(on));
		button.title = on ? "Mark as unwatched" : "Mark as watched";
		const label = button.querySelector(".vp-btn__label");
		if (label) label.textContent = on ? "Watched" : "Mark watched";
	}
	function checkIcon() {
		const ns = "http://www.w3.org/2000/svg";
		const svg = document.createElementNS(ns, "svg");
		svg.setAttribute("class", "vp-ico");
		svg.setAttribute("viewBox", "0 0 24 24");
		svg.setAttribute("aria-hidden", "true");
		const path = document.createElementNS(ns, "path");
		path.setAttribute("d", CHECK_PATH);
		svg.append(path);
		return svg;
	}
	function floatingHost() {
		let dock = document.querySelector(".br34-dock");
		if (!dock) {
			dock = h("div", { class: "br34-dock" });
			(document.body || document.documentElement).append(dock);
		}
		return dock;
	}
	var toggleSubscribed = false;
	function mountWatchToggle() {
		const id = watchIdFromPath(window.location.pathname);
		if (!id) return;
		let button = document.querySelector(".br34-watch-btn");
		if (!button) {
			button = h("button", {
				type: "button",
				class: "vp-btn br34-watch-btn",
				"data-id": id
			}, checkIcon(), h("span", { class: "vp-btn__label" }));
			button.addEventListener("click", () => toggleWatched(id));
		}
		if (!button.isConnected) {
			const row = document.querySelector(".vp-actions") ?? floatingHost();
			row.insertBefore(button, row.querySelector(":scope > [data-sheet=\"more\"]"));
		}
		paintToggle(button);
		if (!toggleSubscribed) {
			toggleSubscribed = true;
			onWatchChange(() => {
				for (const b of document.querySelectorAll(".br34-watch-btn")) paintToggle(b);
			});
		}
	}
	var MAX_ACTIVE_PREVIEWS = window.matchMedia?.("(pointer: coarse)").matches ? 6 : 12;
	var MIN_VISIBLE_RATIO = .5;
	var MAX_EMPTY_PAGES = 3;
	var SCAN_DELAY_MS = 100;
	var SHEET_MARK = "[data-sec=\"date\"], [data-sec=\"dur\"]";
	var SHEET_RESET = ".fs-sheet__foot [data-act=\"reset\"]";
	var managed = new Map();
	var filterBar = new SheetFilter(onFilterChange);
	var autoplay = new AutoplayController({
		maxActive: MAX_ACTIVE_PREVIEWS,
		minRatio: MIN_VISIBLE_RATIO,
		enabled: !saveDataOn(),
		isEligible: (card) => !card.classList.contains("br34-watched") && card.dataset.br34Hidden !== "true"
	});
	var autoPager = null;
	var lastListKey = "";
	var lastSort = null;
	var emptyPages = 0;
	var scanTimer = 0;
	function saveDataOn() {
		return navigator.connection?.saveData === true;
	}
	function injectStyles() {
		if (document.getElementById("br34-styles")) return;
		(document.head || document.documentElement).append(h("style", { id: "br34-styles" }, CSS));
	}
	function adopt(el) {
		if (managed.has(el)) return;
		const data = extractCardData(el);
		if (!data) return;
		managed.set(el, data);
		hardenAnchorsIn(el);
		decorateCard(el, data.id, isWatched(data.id));
		autoplay.observe(el);
	}
	function scanCards() {
		for (const el of document.querySelectorAll(".item.thumb")) adopt(el);
		for (const el of Array.from(managed.keys())) {
			if (el.isConnected) continue;
			managed.delete(el);
			autoplay.unobserve(el);
		}
	}
	function applyFilter() {
		if (isListingPage()) {
			const filter = filterBar.getFilter();
			let visible = 0;
			for (const [el, data] of managed) {
				const ok = matchesClientFilter(data, filter, isWatched(data.id));
				el.dataset.br34Hidden = ok ? "false" : "true";
				if (ok) visible++;
			}
			filterBar.setCount(visible, managed.size, findVideosContainer());
		}
		autoplay.refresh();
	}
	function syncWatchState() {
		for (const [el, data] of managed) paintCard(el, isWatched(data.id));
		applyFilter();
		autoPager?.nudge();
	}
	function syncUrlSort(sortBy) {
		try {
			const url = new URL(window.location.href);
			if (sortBy) url.searchParams.set("sort_by", sortBy);
			else url.searchParams.delete("sort_by");
			for (const k of Array.from(url.searchParams.keys())) if (isPaginationKey(k)) url.searchParams.delete(k);
			url.pathname = stripPageSegment(url.pathname);
			window.history.replaceState(window.history.state, "", url.toString());
		} catch {}
	}
	function topCardIds(limit) {
		const ids = [];
		for (const el of findVideosContainer()?.querySelectorAll(".item.thumb") ?? []) {
			const id = cardIdOf(el);
			if (!id) continue;
			ids.push(id);
			if (ids.length >= limit) break;
		}
		return ids;
	}
	function currentListKey() {
		const params = new URLSearchParams(window.location.search);
		for (const k of Array.from(params.keys())) if (isPaginationKey(k) || k === "sort_by") params.delete(k);
		return `${window.location.pathname}?${params}|${readActiveSort(document) ?? ""}|${topCardIds(5).join(",")}`;
	}
	function mountSheetControls() {
		if (!isListingPage()) return;
		for (const body of document.querySelectorAll(".fs-sheet__body")) if (body.querySelector("[data-sec=\"date\"]") && body.querySelector("[data-sec=\"dur\"]")) {
			mountDurationPreset(body);
			filterBar.mount(body);
		}
	}
	function refresh() {
		unclipBodyOverflow();
		cleanAds();
		mountSheetControls();
		scanCards();
		applyFilter();
		mountWatchToggle();
	}
	function reloadList() {
		const sort = readActiveSort(document);
		if (sort !== lastSort) syncUrlSort(sort);
		lastSort = sort;
		managed.clear();
		autoplay.reset();
		emptyPages = 0;
		refresh();
		autoPager?.reset();
		lastListKey = currentListKey();
	}
	function startAutoPager() {
		autoPager = new AutoPager({ onNewCards });
		autoPager.init();
		lastSort = readActiveSort(document);
		lastListKey = currentListKey();
	}
	function sync() {
		if (autoPager && isListingPage() && currentListKey() !== lastListKey) {
			reloadList();
			return;
		}
		refresh();
		if (!autoPager && isListingPage() && findVideosContainer()) startAutoPager();
	}
	function onFilterChange() {
		emptyPages = 0;
		applyFilter();
		autoPager?.nudge();
	}
	function onNewCards(els) {
		for (const el of els) adopt(el);
		applyFilter();
		lastListKey = currentListKey();
		emptyPages = els.some((el) => el.dataset.br34Hidden !== "true") ? 0 : emptyPages + 1;
		if (emptyPages < MAX_EMPTY_PAGES) autoPager?.nudge();
	}
	function boot() {
		injectStyles();
		initNewTab(document);
		attachWatchTracker();
		sync();
	}
	function scheduleScan() {
		window.clearTimeout(scanTimer);
		scanTimer = window.setTimeout(sync, SCAN_DELAY_MS);
	}
	function hasSelector(nodes, selector) {
		for (const node of nodes) {
			if (!(node instanceof HTMLElement)) continue;
			if (node.matches(selector) || node.querySelector(selector)) return true;
		}
		return false;
	}
	function onSheetInput(e) {
		if (!(e.target instanceof Element)) return;
		if (e.type === "click" && e.target.closest(SHEET_RESET)) filterBar.reset();
		if (e.target.closest(`[data-sec="dur"], ${SHEET_RESET}`)) window.setTimeout(mountSheetControls);
	}
	document.addEventListener("click", onSheetInput, true);
	document.addEventListener("input", onSheetInput, true);
	onWatchChange(syncWatchState);
	if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
	else boot();
	window.addEventListener("load", boot);
	new MutationObserver((mutations) => {
		let cards = false;
		let sheet = false;
		for (const m of mutations) {
			sheet ||= hasSelector(m.addedNodes, SHEET_MARK);
			cards ||= hasSelector(m.addedNodes, ".item.thumb") || hasSelector(m.removedNodes, ".item.thumb");
		}
		if (sheet) mountSheetControls();
		if (cards) scheduleScan();
	}).observe(document.body || document.documentElement, {
		childList: true,
		subtree: true
	});
})();
