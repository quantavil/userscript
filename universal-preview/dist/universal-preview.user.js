// ==UserScript==
// @name         Universal Preview
// @namespace    https://github.com/quantavil/userscript/
// @version      2.1.0
// @author       quantavil
// @description  Smart viewport-driven video preview autoplay with adaptive static & hover discovery.
// @license      GPL-3.0-or-later
// @match        *://*/*
// @grant        GM_getValue
// @grant        GM_registerMenuCommand
// @grant        GM_setClipboard
// @grant        GM_setValue
// @run-at       document-end
// @noframes
// ==/UserScript==

(function() {
	"use strict";
	var HIGH_CONFIDENCE_ATTRS = [
		"data-previewvideo",
		"data-preview-video",
		"data-preview-url",
		"data-preview",
		"data-mediabook",
		"data-trailer",
		"data-hover-video",
		"data-thumb-video",
		"data-video-url",
		"data-video-src",
		"data-video",
		"data-webm",
		"data-mp4",
		"data-clip",
		"preview",
		"mediabook",
		"vsrc"
	];
	var FALLBACK_ATTRS = [
		"data-src",
		"data-lazy-src",
		"onmouseover",
		"onmouseenter"
	];
	var OBSERVED_ATTR_FILTER = Array.from(new Set([
		...HIGH_CONFIDENCE_ATTRS,
		"src",
		"data-src",
		"data-lazy-src"
	]));
	var HIGH_CONF_KEY_RE = /preview|mediabook|trailer|clip|webm|mp4|video|hover|vsrc/i;
	var VIDEO_EXT_RE = /\.(?:mp4|webm|m4v|mov|ogv)$/i;
	var REJECT_EXT_RE = /\.(?:jpe?g|png|webp|gif|avif|svg|bmp|css|m?js|html?|php|aspx?|m3u8|mpd|json|xml|ico|woff2?|ttf)$/i;
	var EXTENSIONLESS_MEDIA_HINT_RE = /(?:preview|mediabook|trailer|mp4|webm|clip|stream|thumb|video|media|cdn)/i;
	var PAGE_PATH_REJECT_RE = /\/(?:watch|view|embed|video\.php|profile|user|channel|search|tag|category|playlist)\b/i;
	var EMBEDDED_VIDEO_URL_RE = /(?:https?:\/\/|\/\/|\/)[^\s"'<>\\),\]}]+?\.(?:mp4|webm|m4v|mov|ogv)(?:\?[^\s"'<>\\),\]}]*)?(?:#[^\s"'<>\\),\]}]*)?/gi;
	var AVATAR_HINT_RE = /avatar|icon|logo|badge|emoji|author|channel|profile|verified|userpic/i;
	var MIN_GROUP_SIZE = 2;
	var MIN_SHARED_SIG_CARDS = 3;
	var CODEC_SCORE = (() => {
		const scores = {
			mp4: 3,
			webm: 3,
			m4v: 2,
			ogv: 1,
			mov: 1
		};
		if (typeof document === "undefined") return scores;
		const v = document.createElement("video");
		if (typeof v.canPlayType !== "function") return scores;
		const check = (mime) => {
			const res = v.canPlayType(mime);
			return res === "probably" ? 4 : res === "maybe" ? 2 : 0;
		};
		scores.mp4 = check("video/mp4; codecs=\"avc1.42E01E\"") || check("video/mp4") || 2;
		scores.webm = check("video/webm; codecs=\"vp9\"") || check("video/webm") || 2;
		scores.m4v = check("video/mp4") || 2;
		scores.ogv = check("video/ogg") || 1;
		scores.mov = check("video/quicktime") || 1;
		return scores;
	})();
	function unescapeUrlText(raw) {
		return raw.replaceAll("\\/", "/").replace(/\\u002f/gi, "/");
	}
	function resolveVideoUrl(raw, baseUrl = "https://example.com/", allowExtensionless = false, cardHrefs = null) {
		const trimmed = raw.trim();
		if (!trimmed || /[\s"'{}<>`\\]/.test(trimmed) || /^(?:javascript|data|mailto|tel):/i.test(trimmed)) return null;
		try {
			const parsed = new URL(trimmed, baseUrl);
			if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
			const href = parsed.href;
			if (cardHrefs?.has(href)) return null;
			const path = parsed.pathname;
			if (REJECT_EXT_RE.test(path)) return null;
			if (VIDEO_EXT_RE.test(path)) return href;
			if (allowExtensionless && EXTENSIONLESS_MEDIA_HINT_RE.test(path + parsed.search) && !PAGE_PATH_REJECT_RE.test(path)) return href;
			return null;
		} catch {
			return null;
		}
	}
	function extractVideoUrlsFromValue(raw, baseUrl = "https://example.com/", allowExtensionless = false, cardHrefs = null) {
		const out = [];
		const direct = resolveVideoUrl(raw, baseUrl, allowExtensionless, cardHrefs);
		if (direct) {
			out.push(direct);
			return out;
		}
		const unescaped = unescapeUrlText(raw);
		EMBEDDED_VIDEO_URL_RE.lastIndex = 0;
		let match;
		while ((match = EMBEDDED_VIDEO_URL_RE.exec(unescaped)) !== null) {
			const candidate = resolveVideoUrl(match[0], baseUrl, false, cardHrefs);
			if (candidate && !out.includes(candidate)) out.push(candidate);
		}
		return out;
	}
	function scoreVideoUrl(url, isTouch) {
		let score = 0;
		const extMatch = url.split(/[?#]/)[0].match(/\.([a-z0-9]+)$/i);
		const ext = extMatch ? extMatch[1].toLowerCase() : "";
		score += (CODEC_SCORE[ext] ?? 1) * 10;
		if (/preview|mediabook|thumb|trailer|clip/i.test(url)) score += 6;
		if (/(?:240|360|480)p|small|low|sd\b/i.test(url)) score += isTouch ? 6 : 2;
		if (/(?:1080|2160|4k|uhd)p?|full|original|download/i.test(url)) score -= isTouch ? 8 : 3;
		return score;
	}
	function pickBestVideoUrl(urls, isTouch) {
		if (urls.length === 0) return null;
		if (urls.length === 1) return urls[0];
		let best = urls[0];
		let bestScore = scoreVideoUrl(best, isTouch);
		for (let i = 1; i < urls.length; i++) {
			const score = scoreVideoUrl(urls[i], isTouch);
			if (score > bestScore) {
				best = urls[i];
				bestScore = score;
			}
		}
		return best;
	}
	function isMainPlayerVideo(video) {
		if (video.controls) return true;
		const rect = video.getBoundingClientRect?.();
		if (rect && typeof window !== "undefined" && rect.width > window.innerWidth * .65 && rect.height > 260) return true;
		return false;
	}
	function getVideoDirectOrLazySource(video, baseUrl) {
		if (video.currentSrc || video.getAttribute("src")) return {
			ready: true,
			lazyUrl: null
		};
		if (video.querySelector("source[src]") !== null) return {
			ready: true,
			lazyUrl: null
		};
		for (const attr of [
			"data-src",
			"data-lazy-src",
			"data-video-src"
		]) {
			const raw = video.getAttribute(attr);
			if (!raw) continue;
			const url = extractVideoUrlsFromValue(raw, baseUrl, true)[0];
			if (url) return {
				ready: false,
				lazyUrl: url
			};
		}
		for (const srcEl of video.querySelectorAll("source[data-src], source[data-lazy-src]")) {
			const raw = srcEl.getAttribute("data-src") || srcEl.getAttribute("data-lazy-src");
			if (!raw) continue;
			const url = extractVideoUrlsFromValue(raw, baseUrl, true)[0];
			if (url) return {
				ready: false,
				lazyUrl: url
			};
		}
		return null;
	}
	function existingVideoInCard(card, baseUrl) {
		const videos = card instanceof HTMLVideoElement ? [card] : Array.from(card.querySelectorAll("video"));
		for (const video of videos) {
			if (video.dataset.upOwned === "1" || isMainPlayerVideo(video)) continue;
			const info = getVideoDirectOrLazySource(video, baseUrl);
			if (info) return {
				video,
				lazyUrl: info.lazyUrl
			};
		}
		return null;
	}
	function collectCardHrefs(card, baseUrl) {
		const hrefs = new Set();
		const links = card.tagName === "A" ? [card] : Array.from(card.querySelectorAll("a[href]"));
		for (const link of links) {
			const raw = link.getAttribute("href");
			if (!raw) continue;
			try {
				hrefs.add(new URL(raw, baseUrl).href);
			} catch {}
		}
		return hrefs;
	}
	function extractPreviewFromCard(card, baseUrl = typeof window !== "undefined" ? window.location.href : "https://example.com/", rule = null, isTouch = false) {
		const existing = existingVideoInCard(card, baseUrl);
		if (existing) return {
			kind: "existing",
			video: existing.video,
			lazyUrl: existing.lazyUrl
		};
		const cardHrefs = collectCardHrefs(card, baseUrl);
		const targets = [card, ...Array.from(card.querySelectorAll("*"))];
		const preferredAttrs = rule?.previewAttrs ?? HIGH_CONFIDENCE_ATTRS;
		const highConfidence = [];
		const lowConfidence = [];
		for (const el of targets) {
			if (!(el instanceof HTMLElement) || el.dataset.upOwned === "1") continue;
			for (const attr of preferredAttrs) {
				const raw = el.getAttribute(attr);
				if (!raw) continue;
				for (const url of extractVideoUrlsFromValue(raw, baseUrl, true, cardHrefs)) if (!highConfidence.includes(url)) highConfidence.push(url);
			}
			for (const attrNode of Array.from(el.attributes)) {
				const name = attrNode.name;
				if (!attrNode.value || name.startsWith("data-up-") || name === "href" || name === "src" || name === "style" || name === "class") continue;
				const isHinted = HIGH_CONF_KEY_RE.test(name);
				if (!isHinted && !FALLBACK_ATTRS.includes(name) && !name.startsWith("data-")) continue;
				const allowExtensionless = isHinted && name !== "onmouseover" && name !== "onmouseenter";
				const urls = extractVideoUrlsFromValue(attrNode.value, baseUrl, allowExtensionless, cardHrefs);
				const bucket = isHinted ? highConfidence : lowConfidence;
				for (const url of urls) if (!bucket.includes(url)) bucket.push(url);
			}
		}
		const best = pickBestVideoUrl(highConfidence.length ? highConfidence : lowConfidence, isTouch);
		return best ? {
			kind: "url",
			url: best
		} : null;
	}
	function isLikelyAvatarOrIcon(el, rect) {
		const hint = `${typeof el.className === "string" ? el.className : ""} ${el.getAttribute("alt") ?? ""} ${el.getAttribute("src") ?? ""}`;
		if (AVATAR_HINT_RE.test(hint)) return true;
		if (rect && rect.width > 0 && rect.height > 0 && rect.width <= 68 && rect.height <= 68) {
			const ratio = rect.width / rect.height;
			if (ratio >= .8 && ratio <= 1.25) return true;
		}
		const attrW = Number(el.getAttribute("width")) || 0;
		const attrH = Number(el.getAttribute("height")) || 0;
		if (attrW > 0 && attrH > 0 && attrW <= 68 && attrH <= 68) {
			const ratio = attrW / attrH;
			if (ratio >= .8 && ratio <= 1.25) return true;
		}
		return false;
	}
	function mediaAreaScore(el) {
		const rect = el.getBoundingClientRect?.();
		const avatarPenalty = isLikelyAvatarOrIcon(el, rect) ? .01 : 1;
		if (rect && rect.width > 0 && rect.height > 0) {
			const ratio = rect.width / rect.height;
			const videoShapeBonus = ratio >= 1.2 && ratio <= 2.3 || ratio >= .45 && ratio <= .7 ? 1.3 : 1;
			return rect.width * rect.height * avatarPenalty * videoShapeBonus;
		}
		const w = Number(el.getAttribute("width")) || 0;
		const h = Number(el.getAttribute("height")) || 0;
		if (w > 0 && h > 0) return w * h * avatarPenalty;
		return (el.tagName === "VIDEO" ? 5e4 : 4e4) * avatarPenalty;
	}
	function primaryMediaInCard(card) {
		const media = Array.from(card.querySelectorAll("img, video")).filter((m) => m.dataset.upOwned !== "1");
		if (media.length === 0) return null;
		let best = media[0];
		let bestScore = mediaAreaScore(best);
		for (let i = 1; i < media.length; i++) {
			const score = mediaAreaScore(media[i]);
			if (score > bestScore) {
				best = media[i];
				bestScore = score;
			}
		}
		return best;
	}
	function findPreviewWrap(card, rule = null) {
		if (rule?.wrapSelector) for (const sel of rule.wrapSelector.split(",")) {
			const trimmed = sel.trim();
			if (!trimmed) continue;
			try {
				if (card.matches(trimmed)) return card;
				const hit = card.querySelector(trimmed);
				if (hit) return hit;
			} catch {}
		}
		const media = primaryMediaInCard(card);
		if (!media) return card;
		const mediaRect = media.getBoundingClientRect?.();
		const hasMediaBox = Boolean(mediaRect && mediaRect.width > 40 && mediaRect.height > 40);
		let bestWrap = null;
		let cur = media.parentElement;
		while (cur && cur !== card) {
			const tag = cur.tagName;
			if (tag !== "PICTURE" && (tag === "A" || tag === "DIV" || tag === "FIGURE" || tag === "SPAN")) {
				if (!(cur.querySelector("h1, h2, h3, h4, h5, h6, p") !== null)) {
					if (hasMediaBox && mediaRect) {
						const curRect = cur.getBoundingClientRect?.();
						if (Boolean(curRect && curRect.width > 0 && curRect.height > 0 && curRect.width <= mediaRect.width * 1.15 && curRect.height <= mediaRect.height * 1.15)) bestWrap = cur;
						else if (bestWrap) break;
					} else if ((cur.textContent || "").trim().length <= 24) {
						bestWrap = cur;
						break;
					}
				}
			}
			cur = cur.parentElement;
		}
		if (bestWrap) return bestWrap;
		const fallbackBox = media.parentElement?.tagName === "PICTURE" ? media.parentElement.parentElement : media.closest("a, div, figure");
		if (fallbackBox && fallbackBox.tagName !== "PICTURE" && card.contains(fallbackBox)) return fallbackBox;
		return card;
	}
	function removeNestedCards(cards) {
		const set = new Set(cards);
		return cards.filter((card) => {
			let p = card.parentElement;
			while (p) {
				if (set.has(p)) return false;
				p = p.parentElement;
			}
			return true;
		});
	}
	function inIgnoredChrome(el) {
		return el.closest("header, nav, footer") !== null;
	}
	function looksLikeMediaCard(el) {
		if (el.tagName === "VIDEO") return true;
		return el.querySelector("img, video") !== null || el.tagName === "A" || el.querySelector("a[href]") !== null;
	}
	function elementSignature(el) {
		const firstClass = Array.from(el.classList).find((c) => !c.startsWith("up-"));
		return firstClass ? `${el.tagName}.${firstClass}` : el.tagName;
	}
	function isPreviewDataEl(el, baseUrl) {
		if (!(el instanceof HTMLElement) || el.dataset.upOwned === "1") return false;
		if (el.tagName === "VIDEO") return !isMainPlayerVideo(el) && getVideoDirectOrLazySource(el, baseUrl) !== null;
		for (const attr of Array.from(el.attributes)) {
			const name = attr.name;
			if (!attr.value || name.startsWith("data-up-") || name === "href" || name === "src" || name === "class" || name === "style") continue;
			const isHinted = HIGH_CONF_KEY_RE.test(name);
			if (!isHinted && !FALLBACK_ATTRS.includes(name) && !name.startsWith("data-")) continue;
			const allowExtensionless = isHinted && name !== "onmouseover" && name !== "onmouseenter";
			if (extractVideoUrlsFromValue(attr.value, baseUrl, allowExtensionless).length > 0) return true;
		}
		return false;
	}
	function findGridCards(root, baseUrl = typeof window !== "undefined" ? window.location.href : "https://example.com/", rule = null) {
		if (rule?.cardSelector) try {
			const matched = removeNestedCards(Array.from(root.querySelectorAll(rule.cardSelector)));
			if (matched.length > 0) return {
				cards: matched,
				mode: "rule"
			};
		} catch {}
		const previewNodes = [];
		const previewCount = new WeakMap();
		for (const node of Array.from(root.querySelectorAll("*"))) {
			if (inIgnoredChrome(node) || !isPreviewDataEl(node, baseUrl)) continue;
			previewNodes.push(node);
			let p = node;
			while (p && p.tagName !== "BODY" && p.tagName !== "HTML") {
				previewCount.set(p, (previewCount.get(p) ?? 0) + 1);
				p = p.parentElement;
			}
		}
		if (previewNodes.length > 0) {
			const candidates = new Set();
			const sigBuckets = new Map();
			const parentTagCounts = new Map();
			for (const node of previewNodes) {
				let cur = node;
				while (cur && cur.tagName !== "BODY" && cur.tagName !== "HTML") {
					if (previewCount.get(cur) !== 1) break;
					if (looksLikeMediaCard(cur)) {
						const sig = elementSignature(cur);
						let sigList = sigBuckets.get(sig);
						if (!sigList) {
							sigList = [];
							sigBuckets.set(sig, sigList);
						}
						if (!sigList.includes(cur)) sigList.push(cur);
						const parent = cur.parentElement;
						if (parent && parent.tagName !== "BODY" && parent.tagName !== "HTML") {
							let tagMap = parentTagCounts.get(parent);
							if (!tagMap) {
								tagMap = new Map();
								parentTagCounts.set(parent, tagMap);
							}
							let group = tagMap.get(cur.tagName);
							if (!group) {
								group = [];
								tagMap.set(cur.tagName, group);
							}
							if (!group.includes(cur)) group.push(cur);
						}
					}
					cur = cur.parentElement;
				}
			}
			for (const tagMap of parentTagCounts.values()) for (const group of tagMap.values()) if (group.length >= MIN_GROUP_SIZE) for (const el of group) candidates.add(el);
			for (const list of sigBuckets.values()) if (list.length >= MIN_SHARED_SIG_CARDS) for (const el of list) candidates.add(el);
			const staticCards = removeNestedCards(Array.from(candidates));
			if (staticCards.length > 0) return {
				cards: staticCards,
				mode: "static"
			};
		}
		const thumbImgs = [];
		const imgCount = new WeakMap();
		for (const img of Array.from(root.querySelectorAll("img"))) {
			if (inIgnoredChrome(img)) continue;
			const rect = img.getBoundingClientRect?.();
			if (isLikelyAvatarOrIcon(img, rect)) continue;
			if (rect && rect.width > 0 && (rect.width < 110 || rect.height < 65)) continue;
			const attrW = Number(img.getAttribute("width")) || 0;
			const attrH = Number(img.getAttribute("height")) || 0;
			if (attrW > 0 && attrH > 0 && (attrW < 110 || attrH < 65)) continue;
			if (!img.closest("a[href]")) continue;
			thumbImgs.push(img);
			let p = img;
			while (p && p.tagName !== "BODY" && p.tagName !== "HTML") {
				imgCount.set(p, (imgCount.get(p) ?? 0) + 1);
				p = p.parentElement;
			}
		}
		const structuralBuckets = new Map();
		for (const img of thumbImgs) {
			let cur = img.parentElement;
			while (cur && cur.tagName !== "BODY" && cur.tagName !== "HTML") {
				if (imgCount.get(cur) !== 1) break;
				const sig = elementSignature(cur);
				let list = structuralBuckets.get(sig);
				if (!list) {
					list = [];
					structuralBuckets.set(sig, list);
				}
				if (!list.includes(cur)) list.push(cur);
				cur = cur.parentElement;
			}
		}
		const structuralCandidates = [];
		for (const list of structuralBuckets.values()) if (list.length >= MIN_SHARED_SIG_CARDS) structuralCandidates.push(...list);
		return {
			cards: removeNestedCards(structuralCandidates),
			mode: structuralCandidates.length > 0 ? "structural" : "none"
		};
	}
	function sampleCardDataKeys(cards) {
		const keys = new Set();
		for (const card of cards.slice(0, 2)) for (const el of [card, ...Array.from(card.querySelectorAll("*"))]) {
			if (!(el instanceof HTMLElement)) continue;
			for (const k of Object.keys(el.dataset)) if (!k.startsWith("up")) keys.add(`data-${k}`);
		}
		return Array.from(keys).slice(0, 12);
	}
	var MAX_ERRORS = 15;
	var Diagnostics = class {
		counts = {
			matched: 0,
			playing: 0,
			noUrl: 0,
			saveDataSkip: 0,
			capSkip: 0,
			csp: 0,
			autoplay: 0,
			mediaErr: 0
		};
		errors = [];
		record(reason, detail) {
			this.counts[reason] += 1;
			if (detail && (reason === "csp" || reason === "autoplay" || reason === "mediaErr")) {
				this.errors.push({
					time: new Date().toISOString().slice(11, 19),
					reason,
					detail: detail.slice(0, 140)
				});
				if (this.errors.length > MAX_ERRORS) this.errors.shift();
			}
		}
		markWrap(wrap, label) {
			if (!label) {
				delete wrap.dataset.upDiag;
				return;
			}
			wrap.dataset.upDiag = label;
		}
		setInspectMode(enabled) {
			if (typeof document === "undefined") return;
			if (enabled) document.documentElement.dataset.upInspect = "true";
			else delete document.documentElement.dataset.upInspect;
		}
		getCounts() {
			return { ...this.counts };
		}
		buildReport(info) {
			const lines = [
				"Universal Preview Debug Report (v2)",
				`host: ${info.host} | mode: ${info.mode ?? "auto"}`,
				`enabled: ${info.enabled} (autoEnableAll: ${info.autoEnableAll}, hoverProbe: ${info.hoverProbe ?? true})`,
				`saveData: ${info.saveData} | cap: ${info.cap}`,
				`trackedCards: ${info.trackedCards} | activePlayers: ${info.activePlayers}`,
				`counts: ${JSON.stringify(this.counts)}`,
				`sampleDataKeys: ${info.sampleDataKeys.length ? info.sampleDataKeys.join(", ") : "(none)"}`
			];
			if (this.errors.length > 0) {
				lines.push("recentErrors:");
				for (const e of this.errors) lines.push(`  [${e.time}] ${e.reason}: ${e.detail}`);
			}
			return lines.join("\n");
		}
	};
	function pickTop(items, max, minRatio, activeSlots) {
		const vh = typeof window !== "undefined" ? window.innerHeight || 800 : 800;
		const centerY = vh / 2;
		return items.filter((c) => c.ratio >= minRatio).map((c) => {
			const rect = c.item?.getBoundingClientRect?.();
			const dist = rect && rect.height > 0 ? Math.abs(rect.top + rect.height / 2 - centerY) / vh : 0;
			const sticky = activeSlots?.has(c.item) ? 12 : 0;
			return {
				item: c.item,
				score: c.ratio * 100 - dist * 25 + sticky
			};
		}).sort((a, b) => b.score - a.score).slice(0, Math.max(0, max)).map((c) => c.item);
	}
	var DEFAULT_MIN_RATIO = .5;
	var DEFAULT_DWELL_MS = 160;
	var DEFAULT_HOVER_PROBE_MS = 400;
	var MAX_ATTEMPTS = 2;
	var RETRY_DELAY_MS = 1500;
	var HOST_VIDEO_CEILING = 32;
	function defaultSaveData() {
		if (typeof navigator === "undefined") return false;
		return navigator.connection?.saveData === true;
	}
	function defaultCreateVideo() {
		const video = document.createElement("video");
		video.className = "up-video";
		video.dataset.upOwned = "1";
		video.muted = true;
		video.defaultMuted = true;
		video.loop = true;
		video.playsInline = true;
		video.preload = "metadata";
		video.disablePictureInPicture = true;
		video.disableRemotePlayback = true;
		video.setAttribute("x-webkit-airplay", "deny");
		video.setAttribute("aria-hidden", "true");
		return video;
	}
	function fireHoverEvents(card, wrap, media, entering) {
		const bubbleTarget = media ?? wrap;
		const enterTargets = Array.from(new Set([
			media,
			wrap,
			card
		].filter(Boolean)));
		const bubbleTypes = entering ? [
			"pointerover",
			"mouseover",
			"mousemove"
		] : ["pointerout", "mouseout"];
		const directTypes = entering ? ["pointerenter", "mouseenter"] : ["pointerleave", "mouseleave"];
		const dispatch = (el, type, bubbles) => {
			const win = el.ownerDocument?.defaultView ?? (typeof window !== "undefined" ? window : null);
			const PointerCtor = win?.PointerEvent ?? (typeof PointerEvent === "function" ? PointerEvent : null);
			const MouseCtor = win?.MouseEvent ?? (typeof MouseEvent === "function" ? MouseEvent : null);
			const EventCtor = win?.Event ?? Event;
			try {
				const Evt = type.startsWith("pointer") && PointerCtor ? PointerCtor : MouseCtor ?? EventCtor;
				el.dispatchEvent(new Evt(type, {
					bubbles,
					cancelable: true
				}));
			} catch {
				try {
					el.dispatchEvent(new EventCtor(type, {
						bubbles,
						cancelable: true
					}));
				} catch {}
			}
		};
		for (const type of bubbleTypes) dispatch(bubbleTarget, type, true);
		for (const el of enterTargets) for (const type of directTypes) dispatch(el, type, false);
	}
	function matchesCspBlockedUri(sourceUrl, blockedUri) {
		if (!sourceUrl.startsWith(blockedUri)) return false;
		if (blockedUri.endsWith("/")) return true;
		const next = sourceUrl[blockedUri.length];
		return next === void 0 || next === "/" || next === "?" || next === "#";
	}
	var PreviewPool = class {
		maxActive;
		minRatio;
		dwellMs;
		hoverProbeMs;
		rule;
		diag;
		isTouch;
		hoverProbeEnabled;
		saveData;
		isHidden;
		createVideo;
		explicitBaseUrl;
		io;
		tracked = new Map();
		cardToWrap = new WeakMap();
		sourceCache = new WeakMap();
		slots = new Map();
		attempts = new Map();
		blocked = new Set();
		retryTimers = new Map();
		dwellTimer = null;
		probeTimer = null;
		destroyed = false;
		autoplayLocked = false;
		hoverState = "idle";
		onVisibility = () => {
			if (this.isHidden()) this.stopAll();
			else this.scheduleReconcile();
		};
		removeGestureListeners = () => {
			if (typeof document === "undefined") return;
			document.removeEventListener("pointerdown", this.onUserGesture, true);
			document.removeEventListener("keydown", this.onUserGesture, true);
		};
		onUserGesture = () => {
			this.autoplayLocked = false;
			this.removeGestureListeners();
			this.scheduleReconcile();
		};
		onCspViolation = (e) => {
			const directive = e.effectiveDirective || e.violatedDirective || "";
			if (!directive.startsWith("media-src")) return;
			const blockedUri = e.blockedURI || "";
			if (!blockedUri || blockedUri === "inline" || blockedUri === "eval") return;
			for (const [wrap, slot] of Array.from(this.slots)) if (slot.source.kind === "url" && matchesCspBlockedUri(slot.source.url, blockedUri)) {
				this.diag.record("csp", `${directive} blocked ${slot.source.url}`);
				this.setDiagState(wrap, "CSP");
				this.blocked.add(wrap);
				this.stop(wrap);
			}
		};
		constructor(options) {
			this.maxActive = Math.max(1, options.maxActive);
			this.minRatio = options.minRatio ?? DEFAULT_MIN_RATIO;
			this.dwellMs = options.dwellMs ?? DEFAULT_DWELL_MS;
			this.hoverProbeMs = options.hoverProbeMs ?? DEFAULT_HOVER_PROBE_MS;
			this.rule = options.rule ?? null;
			this.diag = options.diagnostics;
			this.isTouch = Boolean(options.isTouch);
			this.hoverProbeEnabled = options.hoverProbeEnabled !== false;
			this.saveData = options.saveData ?? defaultSaveData;
			this.isHidden = options.isHidden ?? (() => typeof document !== "undefined" && document.hidden);
			this.createVideo = options.createVideo ?? defaultCreateVideo;
			this.explicitBaseUrl = options.baseUrl;
			this.io = typeof IntersectionObserver === "undefined" ? null : new IntersectionObserver((entries) => {
				for (const entry of entries) {
					const t = this.tracked.get(entry.target);
					if (!t) continue;
					t.ratio = entry.intersectionRatio;
					if (t.ratio < this.minRatio) {
						this.clearRetryTimer(t.wrap);
						if (this.slots.has(t.wrap)) this.stop(t.wrap);
						this.setDiagState(t.wrap, null);
					}
				}
				this.scheduleReconcile();
			}, { threshold: [
				0,
				.25,
				.5,
				.75,
				1
			] });
			if (typeof document !== "undefined") {
				document.addEventListener("visibilitychange", this.onVisibility);
				document.addEventListener("securitypolicyviolation", this.onCspViolation);
			}
		}
		observe(card) {
			if (this.destroyed || !this.io || this.cardToWrap.has(card)) return;
			const wrap = findPreviewWrap(card, this.rule);
			if (this.tracked.has(wrap)) return;
			this.cardToWrap.set(card, wrap);
			this.tracked.set(wrap, {
				card,
				wrap,
				ratio: 0,
				lastDiag: null
			});
			this.diag.record("matched");
			this.io.observe(wrap);
		}
		unobserve(card) {
			const wrap = this.cardToWrap.get(card);
			if (!wrap) return;
			this.cardToWrap.delete(card);
			this.sourceCache.delete(card);
			this.io?.unobserve(wrap);
			this.forget(wrap);
			this.tracked.delete(wrap);
		}
		setMaxActive(next) {
			this.maxActive = Math.max(1, next);
			this.reconcile();
		}
		setHoverProbeEnabled(enabled) {
			this.hoverProbeEnabled = Boolean(enabled);
			if (!enabled) {
				this.clearProbeTimer();
				this.hoverState = "unsupported";
			} else if (this.hoverState === "unsupported") this.hoverState = "idle";
			this.reconcile();
		}
		getHoverDiscoveryState() {
			return this.hoverState;
		}
		invalidateCache(card) {
			if (card) this.sourceCache.delete(card);
			else this.sourceCache = new WeakMap();
		}
		resetHoverDiscovery() {
			this.clearProbeTimer();
			this.hoverState = "idle";
			this.invalidateCache();
		}
		getTrackedCards() {
			return Array.from(this.tracked.values(), (t) => t.card);
		}
		getActiveCount() {
			return this.slots.size;
		}
		reconcile() {
			if (this.destroyed) return;
			this.clearDwellTimer();
			for (const t of Array.from(this.tracked.values())) if (!t.card.isConnected || !t.wrap.isConnected) this.unobserve(t.card);
			if (this.isHidden() || this.saveData() || this.autoplayLocked) {
				if (this.saveData()) this.diag.record("saveDataSkip");
				this.stopAll();
				return;
			}
			const candidates = [];
			const sources = new Map();
			let probeCandidate = null;
			for (const [wrap, t] of this.tracked) {
				if (t.ratio < this.minRatio) {
					this.setDiagState(wrap, null);
					continue;
				}
				if (this.blocked.has(wrap)) continue;
				if ((this.attempts.get(wrap) ?? 0) >= MAX_ATTEMPTS) continue;
				const source = this.getCachedSource(t.card);
				if (source) {
					sources.set(wrap, source);
					candidates.push({
						item: wrap,
						ratio: t.ratio
					});
				} else if (this.hoverState === "supported") {
					sources.set(wrap, {
						kind: "hover",
						card: t.card
					});
					candidates.push({
						item: wrap,
						ratio: t.ratio
					});
				} else {
					if (!probeCandidate || t.ratio > probeCandidate.ratio) probeCandidate = {
						wrap,
						card: t.card,
						ratio: t.ratio
					};
					if (this.hoverState !== "probing" && t.lastDiag !== "NO-URL") {
						this.diag.record("noUrl");
						this.setDiagState(wrap, "NO-URL");
					}
				}
			}
			if (candidates.length === 0 && probeCandidate && this.hoverProbeEnabled && this.hoverState === "idle") this.probeHoverSupport(probeCandidate.wrap, probeCandidate.card);
			const wanted = new Set(pickTop(candidates, this.maxActive, this.minRatio, this.slots));
			for (const c of candidates) if (!wanted.has(c.item) && this.tracked.get(c.item)?.lastDiag !== "CAP") {
				this.diag.record("capSkip");
				this.setDiagState(c.item, "CAP");
			}
			for (const wrap of Array.from(this.slots.keys())) if (!wanted.has(wrap)) this.stop(wrap);
			let ownedHeadroom = this.computeOwnedHeadroom();
			for (const wrap of wanted) {
				if (this.slots.has(wrap) || this.retryTimers.has(wrap)) continue;
				const source = sources.get(wrap);
				if (!source) continue;
				if (source.kind === "url") {
					if (ownedHeadroom <= 0) continue;
					ownedHeadroom -= 1;
				}
				this.start(wrap, source);
			}
		}
		destroy() {
			this.destroyed = true;
			this.clearDwellTimer();
			this.clearProbeTimer();
			for (const wrap of [...this.slots.keys(), ...this.retryTimers.keys()]) this.forget(wrap);
			for (const wrap of this.tracked.keys()) this.io?.unobserve(wrap);
			this.io?.disconnect();
			this.tracked.clear();
			this.attempts.clear();
			this.blocked.clear();
			this.removeGestureListeners();
			if (typeof document !== "undefined") {
				document.removeEventListener("visibilitychange", this.onVisibility);
				document.removeEventListener("securitypolicyviolation", this.onCspViolation);
			}
		}
		getBaseUrl() {
			if (this.explicitBaseUrl) return this.explicitBaseUrl;
			return typeof window !== "undefined" ? window.location.href : "https://example.com/";
		}
		setDiagState(wrap, label) {
			const t = this.tracked.get(wrap);
			if (t) t.lastDiag = label;
			this.diag.markWrap(wrap, label);
		}
		getCachedSource(card) {
			if (this.sourceCache.has(card)) return this.sourceCache.get(card) ?? null;
			const src = extractPreviewFromCard(card, this.getBaseUrl(), this.rule, this.isTouch);
			if (src) this.sourceCache.set(card, src);
			return src;
		}
		probeHoverSupport(wrap, card) {
			if (!this.hoverProbeEnabled || this.hoverState !== "idle") return;
			this.hoverState = "probing";
			const media = primaryMediaInCard(card);
			fireHoverEvents(card, wrap, media, true);
			this.probeTimer = window.setTimeout(() => {
				this.probeTimer = null;
				if (this.destroyed) return;
				const found = extractPreviewFromCard(card, this.getBaseUrl(), this.rule, this.isTouch);
				fireHoverEvents(card, wrap, media, false);
				this.sourceCache.delete(card);
				this.hoverState = found ? "supported" : "unsupported";
				this.reconcile();
			}, this.hoverProbeMs);
		}
		scheduleReconcile() {
			if (this.destroyed) return;
			if (this.dwellMs <= 0) {
				this.reconcile();
				return;
			}
			this.clearDwellTimer();
			this.dwellTimer = window.setTimeout(() => {
				this.dwellTimer = null;
				this.reconcile();
			}, this.dwellMs);
		}
		clearDwellTimer() {
			if (this.dwellTimer !== null) {
				window.clearTimeout(this.dwellTimer);
				this.dwellTimer = null;
			}
		}
		clearProbeTimer() {
			if (this.probeTimer !== null) {
				window.clearTimeout(this.probeTimer);
				this.probeTimer = null;
			}
		}
		computeOwnedHeadroom() {
			if (typeof document === "undefined") return this.maxActive;
			let activeHostVideos = 0;
			for (const v of document.querySelectorAll("video:not([data-up-owned=\"1\"])")) if (!v.paused || v.readyState > 0) activeHostVideos += 1;
			const ownedCount = document.querySelectorAll("video[data-up-owned=\"1\"]").length;
			return Math.max(0, HOST_VIDEO_CEILING - activeHostVideos - ownedCount);
		}
		start(wrap, source) {
			if (source.kind === "hover") {
				const media = primaryMediaInCard(source.card);
				fireHoverEvents(source.card, wrap, media, true);
				const slot = {
					source,
					video: null,
					owned: false,
					addedPositioned: false,
					addedBlock: false,
					savedProps: null,
					hoverTimer: window.setTimeout(() => {
						if (this.slots.get(wrap) !== slot) return;
						const found = extractPreviewFromCard(source.card, this.getBaseUrl(), this.rule, this.isTouch);
						if (found?.kind === "existing" && found.video.paused) {
							found.video.muted = true;
							found.video.playsInline = true;
							Promise.resolve(found.video.play()).catch(() => {});
						}
					}, 120),
					cleanup: () => {
						if (slot.hoverTimer !== void 0) window.clearTimeout(slot.hoverTimer);
						fireHoverEvents(source.card, wrap, media, false);
					}
				};
				this.slots.set(wrap, slot);
				this.setDiagState(wrap, "HOVER");
				this.diag.record("playing");
				return;
			}
			let video;
			let owned = false;
			let addedPositioned = false;
			let addedBlock = false;
			let savedProps = null;
			if (source.kind === "existing") {
				video = source.video;
				const hadSrc = video.hasAttribute("src");
				const needsHydrate = Boolean(source.lazyUrl && !hadSrc && !video.currentSrc);
				savedProps = {
					muted: video.muted,
					defaultMuted: video.defaultMuted,
					loop: video.loop,
					playsInline: video.playsInline,
					hadSrc,
					hydratedLazy: needsHydrate
				};
				video.muted = true;
				video.defaultMuted = true;
				video.loop = true;
				video.playsInline = true;
				if (needsHydrate && source.lazyUrl) video.src = source.lazyUrl;
			} else {
				video = this.createVideo();
				owned = true;
				if (typeof getComputedStyle === "function") {
					const style = getComputedStyle(wrap);
					if (style.position === "static") {
						wrap.classList.add("up-wrap-pos");
						addedPositioned = true;
					}
					if (style.display === "inline") {
						wrap.classList.add("up-wrap-block");
						addedBlock = true;
					}
				}
				video.src = source.url;
				const media = primaryMediaInCard(this.tracked.get(wrap)?.card || wrap);
				if (media && media.parentElement === wrap) media.after(video);
				else if (media?.parentElement?.tagName === "PICTURE" && media.parentElement.parentElement === wrap) media.parentElement.after(video);
				else wrap.append(video);
			}
			const onPlaying = () => {
				if (this.slots.get(wrap) !== slot) return;
				this.attempts.delete(wrap);
				wrap.classList.add("up-playing");
				if (!slot.owned) video.classList.add("up-existing-playing");
				this.diag.record("playing");
				this.setDiagState(wrap, "OK");
			};
			const onError = () => {
				if (this.slots.get(wrap) !== slot) return;
				if (!video.getAttribute("src") && !video.currentSrc) return;
				const code = video.error?.code;
				const permanent = code === 4;
				this.handleFailure(wrap, slot, "mediaErr", `MediaError code=${code ?? "unknown"}`, permanent);
			};
			const slot = {
				source,
				video,
				owned,
				addedPositioned,
				addedBlock,
				savedProps,
				cleanup: () => {
					video.removeEventListener("playing", onPlaying);
					video.removeEventListener("error", onError);
				}
			};
			this.slots.set(wrap, slot);
			video.addEventListener("playing", onPlaying);
			video.addEventListener("error", onError);
			Promise.resolve(video.play()).catch((err) => {
				if (this.slots.get(wrap) !== slot) return;
				const name = err?.name;
				if (name === "AbortError") return;
				if (name === "NotAllowedError") {
					this.handleAutoplayBlocked(wrap, slot);
					return;
				}
				this.handleFailure(wrap, slot, "mediaErr", name ? `play() ${name}` : "play() failed", false);
			});
		}
		handleAutoplayBlocked(wrap, slot) {
			if (this.slots.get(wrap) !== slot) return;
			this.diag.record("autoplay", "Autoplay blocked until user gesture");
			this.setDiagState(wrap, "AUTOPLAY");
			this.stop(wrap);
			if (!this.autoplayLocked && typeof document !== "undefined") {
				this.autoplayLocked = true;
				document.addEventListener("pointerdown", this.onUserGesture, {
					once: true,
					capture: true
				});
				document.addEventListener("keydown", this.onUserGesture, {
					once: true,
					capture: true
				});
			}
		}
		handleFailure(wrap, slot, reason, detail, permanent) {
			if (this.slots.get(wrap) !== slot) return;
			this.diag.record(reason, detail);
			this.setDiagState(wrap, reason === "autoplay" ? "AUTOPLAY" : "ERR");
			const card = this.tracked.get(wrap)?.card;
			if (card) this.sourceCache.delete(card);
			this.stop(wrap);
			if (permanent) {
				this.blocked.add(wrap);
				return;
			}
			const tries = (this.attempts.get(wrap) ?? 0) + 1;
			this.attempts.set(wrap, tries);
			if (tries >= MAX_ATTEMPTS) return;
			this.clearRetryTimer(wrap);
			this.retryTimers.set(wrap, window.setTimeout(() => {
				this.retryTimers.delete(wrap);
				const tracked = this.tracked.get(wrap);
				if (!tracked || tracked.ratio < this.minRatio) return;
				this.reconcile();
			}, RETRY_DELAY_MS * tries));
		}
		stop(wrap) {
			wrap.classList.remove("up-playing");
			const slot = this.slots.get(wrap);
			if (!slot) return;
			this.slots.delete(wrap);
			slot.cleanup();
			if (slot.addedPositioned) wrap.classList.remove("up-wrap-pos");
			if (slot.addedBlock) wrap.classList.remove("up-wrap-block");
			const video = slot.video;
			if (!video) return;
			if (slot.owned) {
				video.pause();
				video.removeAttribute("src");
				video.load();
				video.remove();
			} else {
				video.classList.remove("up-existing-playing");
				video.pause();
				if (slot.savedProps) {
					video.muted = slot.savedProps.muted;
					video.defaultMuted = slot.savedProps.defaultMuted;
					video.loop = slot.savedProps.loop;
					video.playsInline = slot.savedProps.playsInline;
					if (slot.savedProps.hydratedLazy && !slot.savedProps.hadSrc) {
						video.removeAttribute("src");
						video.load();
					}
				}
			}
		}
		stopAll() {
			for (const wrap of Array.from(this.slots.keys())) this.stop(wrap);
		}
		clearRetryTimer(wrap) {
			const timer = this.retryTimers.get(wrap);
			if (timer !== void 0) {
				window.clearTimeout(timer);
				this.retryTimers.delete(wrap);
			}
		}
		forget(wrap) {
			this.stop(wrap);
			this.clearRetryTimer(wrap);
			this.attempts.delete(wrap);
			this.setDiagState(wrap, null);
		}
	};
	var SITE_RULES = [];
	function findSiteRule(hostname) {
		const clean = hostname.trim().toLowerCase();
		if (!clean) return null;
		for (const rule of SITE_RULES) if (rule.hostPattern.test(clean)) return rule;
		return null;
	}
	var STORAGE_KEY = "universal-preview:v2";
	var LEGACY_STORAGE_KEY = "universal-preview:v1";
	var gmStore = {
		get(key) {
			try {
				if (typeof GM_getValue === "function") {
					const val = GM_getValue(key, null);
					return typeof val === "string" ? val : val == null ? null : JSON.stringify(val);
				}
			} catch {}
			try {
				return typeof localStorage !== "undefined" ? localStorage.getItem(key) : null;
			} catch {
				return null;
			}
		},
		set(key, value) {
			try {
				if (typeof GM_setValue === "function") {
					GM_setValue(key, value);
					return;
				}
			} catch {}
			try {
				if (typeof localStorage !== "undefined") localStorage.setItem(key, value);
			} catch {}
		}
	};
	function normalizeHost(hostname) {
		return hostname.trim().toLowerCase().replace(/^(?:(?:www|m|mobile)\.)+/, "");
	}
	function clampCap(value, fallback) {
		if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
		return Math.max(1, Math.min(12, Math.round(value)));
	}
	function defaultSettings() {
		return {
			schemaVersion: 2,
			autoEnableAll: false,
			hoverProbe: true,
			mobileCap: 3,
			desktopCap: 6,
			inspect: false,
			sites: {}
		};
	}
	function loadSettings(store = gmStore) {
		const base = defaultSettings();
		const raw = store.get("universal-preview:v2") || store.get(LEGACY_STORAGE_KEY);
		if (!raw) return base;
		try {
			const parsed = JSON.parse(raw);
			if (!parsed || typeof parsed !== "object" || parsed.schemaVersion !== 1 && parsed.schemaVersion !== 2) return base;
			const sites = {};
			if (parsed.sites && typeof parsed.sites === "object") for (const [host, entry] of Object.entries(parsed.sites)) {
				if (!entry || typeof entry !== "object") continue;
				const enabled = entry.enabled;
				if (typeof enabled === "boolean") sites[host] = { enabled };
			}
			return {
				schemaVersion: 2,
				autoEnableAll: typeof parsed.autoEnableAll === "boolean" ? parsed.autoEnableAll : false,
				hoverProbe: typeof parsed.hoverProbe === "boolean" ? parsed.hoverProbe : true,
				mobileCap: clampCap(parsed.mobileCap, 3),
				desktopCap: clampCap(parsed.desktopCap, 6),
				inspect: typeof parsed.inspect === "boolean" ? parsed.inspect : false,
				sites
			};
		} catch {
			return base;
		}
	}
	function saveSettings(settings, store = gmStore) {
		const clean = {
			schemaVersion: 2,
			autoEnableAll: Boolean(settings.autoEnableAll),
			hoverProbe: Boolean(settings.hoverProbe),
			mobileCap: clampCap(settings.mobileCap, 3),
			desktopCap: clampCap(settings.desktopCap, 6),
			inspect: Boolean(settings.inspect),
			sites: { ...settings.sites }
		};
		store.set(STORAGE_KEY, JSON.stringify(clean));
	}
	function isSiteEnabled(settings, normalizedHost) {
		const override = settings.sites[normalizedHost]?.enabled;
		if (typeof override === "boolean") return override;
		return settings.autoEnableAll;
	}
	function setSiteEnabled(settings, normalizedHost, enabled, store = gmStore) {
		const next = {
			...settings,
			sites: {
				...settings.sites,
				[normalizedHost]: { enabled }
			}
		};
		saveSettings(next, store);
		return next;
	}
	var SVG_NS = "http://www.w3.org/2000/svg";
	var CAP_PRESETS = [
		2,
		3,
		6,
		8
	];
	var SHEET_CSS = `
:host {
  all: initial;
  color-scheme: dark;
  font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  --up-bg: #0c0c0e;
  --up-band: #131316;
  --up-hover: #1a1a1f;
  --up-line: rgba(255, 255, 255, 0.09);
  --up-line-strong: rgba(255, 255, 255, 0.16);
  --up-fg: #f3f2ee;
  --up-muted: #919198;
  --up-accent: #f3f2ee;
  --up-accent-ink: #0c0c0e;
  --up-live: #22c55e;
  --up-focus: #ff6b2c;
}

* {
  box-sizing: border-box;
}

::selection {
  background: rgba(255, 107, 44, 0.28);
  color: var(--up-fg);
}

.drawer {
  position: fixed;
  inset: 0;
  margin: 16px 16px auto auto;
  width: min(352px, calc(100vw - 32px));
  height: auto;
  max-height: calc(100svh - 32px);
  padding: 0;
  border: 1px solid var(--up-line-strong);
  border-radius: 12px;
  background: var(--up-bg);
  color: var(--up-fg);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.06),
    0 24px 64px rgba(0, 0, 0, 0.68),
    0 4px 18px rgba(0, 0, 0, 0.44);
  display: grid;
  grid-template-rows: auto minmax(0, 1fr) auto;
  overflow: hidden;
  overscroll-behavior: contain;
  opacity: 0;
  transition-property: opacity, transform, display, overlay;
  transition-duration: 0.2s;
  transition-timing-function: cubic-bezier(0.22, 1, 0.36, 1);
  transition-behavior: allow-discrete;
}

@media (prefers-reduced-motion: no-preference) {
  .drawer {
    transform: translateY(-6px) translateX(10px);
  }
}

.drawer:is([open]):where(:not([data-closing])) {
  opacity: 1;
}

@media (prefers-reduced-motion: no-preference) {
  .drawer:is([open]):where(:not([data-closing])) {
    transform: translateY(0) translateX(0);
  }
}

@starting-style {
  .drawer:is([open]):where(:not([data-closing])) {
    opacity: 0;
  }

  @media (prefers-reduced-motion: no-preference) {
    .drawer:is([open]):where(:not([data-closing])) {
      transform: translateY(-6px) translateX(10px);
    }
  }
}

.drawer::backdrop {
  background: rgba(5, 5, 7, 0);
  overscroll-behavior: contain;
  transition-property: background-color, display, overlay;
  transition-duration: 0.2s;
  transition-timing-function: cubic-bezier(0.22, 1, 0.36, 1);
  transition-behavior: allow-discrete;
}

.drawer:is([open]):where(:not([data-closing]))::backdrop {
  background: rgba(5, 5, 7, 0.38);
}

@starting-style {
  .drawer:is([open]):where(:not([data-closing]))::backdrop {
    background: rgba(5, 5, 7, 0);
  }
}

.drawer-fallback-open {
  opacity: 1 !important;
  transform: none !important;
}

.sheet-handle {
  display: none;
}

.header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 16px 18px 14px;
  background: var(--up-band);
  border-bottom: 1px solid var(--up-line);
}

.heading-block {
  min-width: 0;
  flex: 1;
}

.title-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.title {
  margin: 0;
  font-size: 14.5px;
  font-weight: 650;
  letter-spacing: -0.015em;
  line-height: 1.2;
  color: var(--up-fg);
}

.status-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 7px;
  border-radius: 999px;
  border: 1px solid var(--up-line-strong);
  background: var(--up-bg);
  font-size: 11px;
  font-weight: 560;
  color: var(--up-muted);
}

.status-pill[data-active="true"] {
  color: var(--up-fg);
}

.status-dot {
  width: 6px;
  height: 6px;
  border-radius: 999px;
  background: #5c5c63;
}

.status-dot[data-active="true"] {
  background: var(--up-live);
}

.sub {
  margin: 5px 0 0;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  font-size: 12px;
  line-height: 1.35;
  color: var(--up-muted);
  word-break: break-word;
}

.host-name {
  color: var(--up-fg);
  font-weight: 550;
}

.icon-btn {
  flex: 0 0 auto;
  width: 30px;
  height: 30px;
  border-radius: 7px;
  border: 1px solid var(--up-line);
  background: transparent;
  color: var(--up-muted);
  display: grid;
  place-items: center;
  cursor: pointer;
  transition: background-color 0.14s ease, color 0.14s ease, border-color 0.14s ease;
}

.icon-btn:hover {
  background: var(--up-hover);
  border-color: var(--up-line-strong);
  color: var(--up-fg);
}

.icon-btn:focus-visible,
.step-btn:focus-visible,
.preset-btn:focus-visible,
.btn:focus-visible,
.switch:focus-visible + .track {
  outline: 2px solid var(--up-focus);
  outline-offset: 2px;
}

.body {
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-width: thin;
  scrollbar-color: var(--up-line-strong) transparent;
}

.status-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 9px 18px;
  border-bottom: 1px solid var(--up-line);
  font-size: 11.5px;
  color: var(--up-muted);
}

.status-kv {
  display: flex;
  align-items: center;
  gap: 5px;
}

.telemetry-val {
  color: var(--up-fg);
  font-weight: 620;
  font-variant-numeric: tabular-nums;
}

.row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  padding: 13px 18px;
  transition: background-color 0.13s ease;
}

.row-stack {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 13px 18px;
}

.row-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

label.row {
  cursor: pointer;
}

label.row:hover {
  background: var(--up-hover);
}

.row + .row,
.row + .row-stack,
.row-stack + .row,
.row-stack + .row-stack {
  border-top: 1px solid var(--up-line);
}

.row-primary {
  background: rgba(255, 255, 255, 0.025);
}

.row-copy {
  min-width: 0;
  flex: 1;
}

.row-title {
  display: block;
  font-size: 13.5px;
  font-weight: 560;
  line-height: 1.3;
  color: var(--up-fg);
}

.row-desc {
  display: block;
  margin-top: 2px;
  font-size: 11.5px;
  line-height: 1.35;
  color: var(--up-muted);
}

.switch-wrap {
  position: relative;
  flex: 0 0 auto;
  width: 38px;
  height: 22px;
}

.switch {
  position: absolute;
  inset: 0;
  margin: 0;
  opacity: 0;
  cursor: pointer;
}

.track {
  display: block;
  width: 100%;
  height: 100%;
  border-radius: 999px;
  background: #242429;
  border: 1px solid var(--up-line-strong);
  position: relative;
  transition: background-color 0.16s ease, border-color 0.16s ease;
}

.track::after {
  content: "";
  position: absolute;
  top: 2px;
  left: 2px;
  width: 16px;
  height: 16px;
  border-radius: 999px;
  background: #a1a1aa;
  transition: transform 0.16s cubic-bezier(0.22, 1, 0.36, 1), background-color 0.16s ease;
}

.switch:checked + .track {
  background: var(--up-accent);
  border-color: var(--up-accent);
}

.switch:checked + .track::after {
  transform: translateX(16px);
  background: var(--up-accent-ink);
}

.cap-controls {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.presets {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.preset-btn {
  min-width: 34px;
  height: 28px;
  padding: 0 8px;
  border-radius: 6px;
  border: 1px solid var(--up-line);
  background: var(--up-band);
  color: var(--up-muted);
  font-size: 12px;
  font-weight: 560;
  font-variant-numeric: tabular-nums;
  cursor: pointer;
  transition: background-color 0.13s ease, color 0.13s ease, border-color 0.13s ease;
}

.preset-btn:hover {
  background: var(--up-hover);
  color: var(--up-fg);
}

.preset-btn[aria-pressed="true"] {
  background: var(--up-accent);
  border-color: var(--up-accent);
  color: var(--up-accent-ink);
  font-weight: 650;
}

.stepper {
  display: inline-flex;
  align-items: center;
  border: 1px solid var(--up-line-strong);
  border-radius: 7px;
  background: var(--up-band);
  padding: 2px;
  gap: 2px;
}

.step-btn {
  width: 26px;
  height: 24px;
  border: 0;
  border-radius: 5px;
  background: transparent;
  color: var(--up-fg);
  display: grid;
  place-items: center;
  cursor: pointer;
  transition: background-color 0.13s ease, opacity 0.13s ease;
}

.step-btn:hover:not(:disabled) {
  background: var(--up-hover);
}

.step-btn:disabled {
  opacity: 0.32;
  cursor: not-allowed;
}

.cap-val {
  min-width: 24px;
  text-align: center;
  font-size: 12.5px;
  font-weight: 650;
  font-variant-numeric: tabular-nums;
  color: var(--up-fg);
}

.footer {
  padding: 12px 18px 14px;
  border-top: 1px solid var(--up-line);
  background: var(--up-band);
}

.actions {
  display: flex;
  gap: 8px;
}

.btn {
  flex: 1;
  min-height: 36px;
  padding: 0 12px;
  border-radius: 8px;
  border: 1px solid var(--up-line-strong);
  background: transparent;
  color: var(--up-fg);
  font-size: 12.5px;
  font-weight: 600;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  cursor: pointer;
  transition: background-color 0.14s ease, transform 0.1s ease;
}

.btn:hover {
  background: var(--up-hover);
}

.btn:active {
  transform: scale(0.985);
}

.btn-primary {
  flex: 1.5;
  background: var(--up-accent);
  border-color: var(--up-accent);
  color: var(--up-accent-ink);
}

.btn-primary:hover {
  background: #e2e1dc;
}

.status {
  margin: 6px 0 0;
  font-size: 11px;
  line-height: 1.3;
  color: var(--up-muted);
  min-height: 14px;
}

@media (max-width: 640px) {
  .drawer {
    margin: auto 0 0;
    width: 100%;
    max-width: none;
    max-height: 86svh;
    border-radius: 16px 16px 0 0;
    border-bottom: 0;
    border-left: 0;
    border-right: 0;
  }

  @media (prefers-reduced-motion: no-preference) {
    .drawer {
      transform: translateY(24px);
    }

    .drawer:is([open]):where(:not([data-closing])) {
      transform: translateY(0);
    }

    @starting-style {
      .drawer:is([open]):where(:not([data-closing])) {
        transform: translateY(24px);
      }
    }
  }

  .sheet-handle {
    display: block;
    width: 34px;
    height: 4px;
    border-radius: 999px;
    background: var(--up-line-strong);
    margin: 8px auto 0;
  }

  .header {
    padding-top: 10px;
  }

  .row,
  .row-stack {
    padding-top: 14px;
    padding-bottom: 14px;
  }

  .preset-btn {
    min-width: 40px;
    height: 34px;
  }

  .step-btn {
    width: 32px;
    height: 30px;
  }

  .footer {
    padding-bottom: calc(16px + env(safe-area-inset-bottom, 0px));
  }
}

@media (prefers-reduced-motion: reduce) {
  .drawer,
  .drawer::backdrop,
  .track,
  .track::after,
  .btn,
  .preset-btn,
  .icon-btn {
    transition-duration: 0.08s;
  }
}
`;
	function el(tag, attrs = {}, children = []) {
		const node = document.createElement(tag);
		for (const [k, v] of Object.entries(attrs)) {
			if (v === void 0) continue;
			if (k === "className") node.className = String(v);
			else if (k === "textContent") node.textContent = String(v);
			else if (k === "checked" && node instanceof HTMLInputElement) node.checked = Boolean(v);
			else if (typeof v === "boolean") {
				if (v) node.setAttribute(k, "");
			} else node.setAttribute(k, v);
		}
		for (const child of children) node.append(child);
		return node;
	}
	function createIcon(size, paths) {
		const svg = document.createElementNS(SVG_NS, "svg");
		svg.setAttribute("width", String(size));
		svg.setAttribute("height", String(size));
		svg.setAttribute("viewBox", "0 0 24 24");
		svg.setAttribute("fill", "none");
		svg.setAttribute("stroke", "currentColor");
		svg.setAttribute("stroke-width", "1.8");
		svg.setAttribute("stroke-linecap", "round");
		svg.setAttribute("stroke-linejoin", "round");
		svg.setAttribute("aria-hidden", "true");
		for (const d of paths) {
			const p = document.createElementNS(SVG_NS, "path");
			p.setAttribute("d", d);
			svg.append(p);
		}
		return svg;
	}
	var ICONS = {
		close: () => createIcon(15, ["M18 6 6 18", "m6 6 12 12"]),
		minus: () => createIcon(13, ["M5 12h14"]),
		plus: () => createIcon(13, ["M12 5v14", "M5 12h14"]),
		copy: () => createIcon(14, ["M9 9h10a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2z", "M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"]),
		check: () => createIcon(14, ["m20 6-11 11-5-5"])
	};
	function copyText(text) {
		try {
			if (typeof GM_setClipboard === "function") {
				GM_setClipboard(text, "text");
				return Promise.resolve(true);
			}
		} catch {}
		if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) return navigator.clipboard.writeText(text).then(() => true).catch(() => false);
		return Promise.resolve(false);
	}
	var supportsDisplayTransition;
	function canTransitionDisplay() {
		if (supportsDisplayTransition !== void 0) return supportsDisplayTransition;
		if (typeof window === "undefined" || !window.CSS?.supports?.("transition-behavior", "allow-discrete") || !document.body) return false;
		const probe = document.createElement("div");
		probe.style.cssText = "transition: display 1s allow-discrete !important; display: block;";
		document.body.appendChild(probe);
		const initialDisplay = getComputedStyle(probe).display;
		probe.style.display = "none";
		supportsDisplayTransition = initialDisplay === "block" && getComputedStyle(probe).display === "block";
		probe.remove();
		return supportsDisplayTransition;
	}
	function supportsTopLayerExit() {
		return typeof window !== "undefined" && Boolean(window.CSS?.supports?.("overlay", "auto")) && canTransitionDisplay();
	}
	var SettingsSheet = class {
		hostEl = null;
		statusTimer = null;
		closing = false;
		deps;
		constructor(deps) {
			this.deps = deps;
		}
		open() {
			if (this.hostEl) {
				this.close();
				return;
			}
			this.closing = false;
			const s = this.deps.getSettings();
			let currentCap = s[this.deps.isTouch ? "mobileCap" : "desktopCap"];
			const hostEl = el("div");
			hostEl.dataset.upHost = "1";
			const shadow = hostEl.attachShadow({ mode: "open" });
			const style = el("style", { textContent: SHEET_CSS });
			const statusDot = el("span", {
				className: "status-dot",
				"data-active": String(this.deps.isEnabled())
			});
			const statusState = el("span", { textContent: this.deps.isEnabled() ? "Active" : "Off" });
			const statusPill = el("span", {
				className: "status-pill",
				"data-active": String(this.deps.isEnabled())
			}, [statusDot, statusState]);
			const modeText = el("span", {
				className: "mode-label",
				textContent: this.deps.getModeLabel()
			});
			const subEl = el("p", { className: "sub" }, [
				el("span", {
					className: "host-name",
					textContent: this.deps.host
				}),
				el("span", { textContent: "·" }),
				modeText
			]);
			const closeBtn = el("button", {
				className: "icon-btn",
				type: "button",
				"aria-label": "Close settings",
				autofocus: true
			}, [ICONS.close()]);
			const header = el("div", {}, [el("div", {
				className: "sheet-handle",
				"aria-hidden": "true"
			}), el("header", { className: "header" }, [el("div", { className: "heading-block" }, [el("div", { className: "title-row" }, [el("h2", {
				className: "title",
				textContent: "Universal Preview"
			}), statusPill]), subEl]), closeBtn])]);
			const activeVal = el("span", {
				className: "telemetry-val",
				textContent: "0"
			});
			const trackedVal = el("span", {
				className: "telemetry-val",
				textContent: "0"
			});
			const deviceVal = el("span", {
				className: "telemetry-val",
				textContent: this.deps.isTouch ? "Touch" : "Desktop"
			});
			const syncTelemetry = () => {
				const enabled = this.deps.isEnabled();
				statusDot.dataset.active = String(enabled);
				statusPill.dataset.active = String(enabled);
				statusState.textContent = enabled ? "Active" : "Off";
				modeText.textContent = this.deps.getModeLabel();
				const stats = this.deps.getStats?.() ?? {
					tracked: 0,
					active: 0
				};
				activeVal.textContent = String(stats.active);
				trackedVal.textContent = String(stats.tracked);
			};
			syncTelemetry();
			const statusBar = el("div", { className: "status-bar" }, [
				el("div", { className: "status-kv" }, [el("span", { textContent: "Playing" }), activeVal]),
				el("div", { className: "status-kv" }, [el("span", { textContent: "Tracked" }), trackedVal]),
				el("div", { className: "status-kv" }, [el("span", { textContent: "Profile" }), deviceVal])
			]);
			const makeSwitchRow = (id, title, desc, checked, onChange, extraClass = "") => {
				const input = el("input", {
					id,
					className: "switch",
					type: "checkbox",
					role: "switch",
					checked
				});
				input.addEventListener("change", () => {
					onChange(input.checked);
					syncTelemetry();
				});
				return {
					input,
					row: el("label", {
						className: extraClass ? `row ${extraClass}` : "row",
						for: id
					}, [el("span", { className: "row-copy" }, [el("span", {
						className: "row-title",
						textContent: title
					}), el("span", {
						className: "row-desc",
						textContent: desc
					})]), el("span", { className: "switch-wrap" }, [input, el("span", { className: "track" })])])
				};
			};
			const siteToggle = makeSwitchRow("up-enable", "Enable on this site", `Autoplay video previews while scrolling ${this.deps.host}`, this.deps.isEnabled(), (val) => this.deps.onToggleSite(val), "row-primary");
			const globalToggle = makeSwitchRow("up-global", "Auto-enable everywhere", "Run automatically on unconfigured websites", s.autoEnableAll, (val) => {
				this.deps.onToggleGlobal(val);
				siteToggle.input.checked = this.deps.isEnabled();
			});
			const hoverToggle = makeSwitchRow("up-hover", "Smart hover discovery", "Probe hover playback when static clip URLs are absent", s.hoverProbe, (val) => this.deps.onToggleHoverProbe(val));
			const inspectToggle = makeSwitchRow("up-inspect", "Inspect overlays", "Outline matched cards with OK, HOVER, CAP, or ERR tags", s.inspect, (val) => this.deps.onToggleInspect(val));
			const capValEl = el("span", {
				className: "cap-val",
				textContent: String(currentCap)
			});
			const decBtn = el("button", {
				type: "button",
				className: "step-btn",
				"aria-label": "Decrease simultaneous clips",
				disabled: currentCap <= 1
			}, [ICONS.minus()]);
			const incBtn = el("button", {
				type: "button",
				className: "step-btn",
				"aria-label": "Increase simultaneous clips",
				disabled: currentCap >= 12
			}, [ICONS.plus()]);
			const presetButtons = CAP_PRESETS.map((preset) => el("button", {
				type: "button",
				className: "preset-btn",
				"aria-pressed": String(currentCap === preset),
				textContent: String(preset)
			}));
			const applyCap = (nextRaw) => {
				const next = clampCap(nextRaw, currentCap);
				if (next === currentCap) return;
				currentCap = next;
				capValEl.textContent = String(currentCap);
				decBtn.disabled = currentCap <= 1;
				incBtn.disabled = currentCap >= 12;
				presetButtons.forEach((btn, idx) => {
					btn.setAttribute("aria-pressed", String(CAP_PRESETS[idx] === currentCap));
				});
				this.deps.onChangeCap(this.deps.isTouch, currentCap);
				syncTelemetry();
			};
			presetButtons.forEach((btn, idx) => {
				btn.addEventListener("click", () => applyCap(CAP_PRESETS[idx]));
			});
			decBtn.addEventListener("click", () => applyCap(currentCap - 1));
			incBtn.addEventListener("click", () => applyCap(currentCap + 1));
			const capRow = el("div", { className: "row-stack" }, [el("div", { className: "row-head" }, [el("div", { className: "row-copy" }, [el("span", {
				className: "row-title",
				textContent: "Active clip limit"
			}), el("span", {
				className: "row-desc",
				textContent: `Concurrent players on ${this.deps.isTouch ? "mobile" : "desktop"}`
			})])]), el("div", { className: "cap-controls" }, [el("div", { className: "presets" }, presetButtons), el("div", { className: "stepper" }, [
				decBtn,
				capValEl,
				incBtn
			])])]);
			const body = el("div", { className: "body" }, [
				statusBar,
				siteToggle.row,
				capRow,
				globalToggle.row,
				hoverToggle.row,
				inspectToggle.row
			]);
			const statusEl = el("p", {
				className: "status",
				"aria-live": "polite"
			});
			const copyIconWrap = el("span", { style: "display:inline-flex" }, [ICONS.copy()]);
			const reportLabel = el("span", { textContent: "Copy Debug Report" });
			const reportBtn = el("button", {
				type: "button",
				className: "btn btn-primary"
			}, [copyIconWrap, reportLabel]);
			const doneBtn = el("button", {
				type: "button",
				className: "btn",
				textContent: "Close"
			});
			reportBtn.addEventListener("click", async () => {
				const report = this.deps.buildReport();
				if (await copyText(report)) {
					statusEl.textContent = "Debug report copied to clipboard.";
					copyIconWrap.replaceChildren(ICONS.check());
					reportLabel.textContent = "Copied";
					if (this.statusTimer !== null) window.clearTimeout(this.statusTimer);
					this.statusTimer = window.setTimeout(() => {
						this.statusTimer = null;
						copyIconWrap.replaceChildren(ICONS.copy());
						reportLabel.textContent = "Copy Debug Report";
						statusEl.textContent = "";
					}, 2200);
				} else window.prompt("Copy debug report:", report);
			});
			const drawer = el("dialog", {
				className: "drawer",
				closedby: "any",
				"aria-modal": "true",
				"aria-label": "Universal Preview Settings"
			}, [
				header,
				body,
				el("footer", { className: "footer" }, [el("div", { className: "actions" }, [reportBtn, doneBtn]), statusEl])
			]);
			shadow.append(style, drawer);
			(document.body || document.documentElement).append(hostEl);
			this.hostEl = hostEl;
			const finalizeDetach = () => {
				if (this.hostEl !== hostEl) return;
				if (this.statusTimer !== null) {
					window.clearTimeout(this.statusTimer);
					this.statusTimer = null;
				}
				hostEl._upCleanup?.();
				hostEl.remove();
				this.hostEl = null;
				this.closing = false;
			};
			const requestClose = () => {
				if (this.closing || this.hostEl !== hostEl) return;
				this.closing = true;
				if (!(typeof drawer.showModal === "function")) {
					finalizeDetach();
					return;
				}
				if (!supportsTopLayerExit()) {
					drawer.setAttribute("data-closing", "");
					const anims = typeof drawer.getAnimations === "function" ? drawer.getAnimations({ subtree: true }) : [];
					if (anims.length > 0) {
						Promise.race([Promise.allSettled(anims.map((a) => a.finished)), new Promise((r) => window.setTimeout(r, 240))]).then(() => {
							if (typeof drawer.close === "function" && drawer.open) drawer.close();
							finalizeDetach();
						});
						return;
					}
				}
				if (typeof drawer.close === "function" && drawer.open) drawer.close();
				finalizeDetach();
			};
			const onKeyDown = (e) => {
				if (e.key === "Escape") {
					e.preventDefault();
					requestClose();
				}
			};
			drawer.addEventListener("cancel", (e) => {
				e.preventDefault();
				requestClose();
			});
			drawer.addEventListener("close", () => {
				finalizeDetach();
			});
			if (typeof HTMLDialogElement === "function" && !("closedBy" in HTMLDialogElement.prototype)) drawer.addEventListener("click", (e) => {
				if (e.target !== drawer || e.detail === 0) return;
				const rect = drawer.getBoundingClientRect();
				if (!(rect.top <= e.clientY && e.clientY <= rect.bottom && rect.left <= e.clientX && e.clientX <= rect.right)) requestClose();
			});
			document.addEventListener("keydown", onKeyDown);
			hostEl._upCleanup = () => document.removeEventListener("keydown", onKeyDown);
			closeBtn.addEventListener("click", () => requestClose());
			doneBtn.addEventListener("click", () => requestClose());
			if (typeof drawer.showModal === "function") try {
				drawer.showModal();
			} catch {
				drawer.setAttribute("open", "");
				drawer.classList.add("drawer-fallback-open");
			}
			else {
				drawer.setAttribute("open", "");
				drawer.classList.add("drawer-fallback-open");
			}
		}
		close() {
			if (!this.hostEl) return;
			if (this.statusTimer !== null) {
				window.clearTimeout(this.statusTimer);
				this.statusTimer = null;
			}
			const drawer = this.hostEl.shadowRoot?.querySelector("dialog");
			if (drawer && typeof drawer.close === "function" && drawer.open) drawer.close();
			this.hostEl._upCleanup?.();
			this.hostEl.remove();
			this.hostEl = null;
			this.closing = false;
		}
	};
	var HOST_CSS = `
.up-wrap-pos {
  position: relative !important;
}

.up-wrap-block {
  display: block !important;
}

.up-video {
  position: absolute !important;
  inset: 0 !important;
  width: 100% !important;
  height: 100% !important;
  object-fit: cover !important;
  border-radius: inherit !important;
  pointer-events: none !important;
  z-index: 1 !important;
  opacity: 0;
  transition: opacity 0.18s ease;
  background: transparent !important;
}

.up-playing > .up-video {
  opacity: 1 !important;
}

.up-existing-playing {
  display: block !important;
  opacity: 1 !important;
  visibility: visible !important;
}

[data-up-inspect="true"] [data-up-diag] {
  outline: 2px solid #f59e0b !important;
  outline-offset: -2px !important;
}

[data-up-inspect="true"] [data-up-diag="OK"],
[data-up-inspect="true"] [data-up-diag="HOVER"] {
  outline-color: #22c55e !important;
}

[data-up-inspect="true"] [data-up-diag="CSP"],
[data-up-inspect="true"] [data-up-diag="ERR"],
[data-up-inspect="true"] [data-up-diag="AUTOPLAY"] {
  outline-color: #ef4444 !important;
}

[data-up-inspect="true"] [data-up-diag]::after {
  content: attr(data-up-diag);
  position: absolute;
  top: 4px;
  right: 4px;
  z-index: 20;
  padding: 2px 5px;
  border-radius: 4px;
  background: rgba(15, 17, 21, 0.88);
  color: #f8fafc;
  font: 700 10px/1.2 ui-monospace, SFMono-Regular, monospace;
  pointer-events: none;
}

@media (prefers-reduced-motion: reduce) {
  .up-video {
    transition: none !important;
  }
}
`;
	function injectHostStyles() {
		if (typeof document === "undefined" || document.getElementById("up-styles")) return;
		const style = document.createElement("style");
		style.id = "up-styles";
		style.textContent = HOST_CSS;
		(document.head || document.documentElement).append(style);
	}
	function removeHostStyles() {
		if (typeof document === "undefined") return;
		document.getElementById("up-styles")?.remove();
	}
	var SCAN_DEBOUNCE_MS = 150;
	function isTouchDevice() {
		return window.matchMedia?.("(pointer: coarse)").matches ?? false;
	}
	function activeCap(settings, touch) {
		return touch ? settings.mobileCap : settings.desktopCap;
	}
	function isInternalMutation(mutation) {
		const target = mutation.target;
		if (target instanceof HTMLElement && (target.dataset.upOwned === "1" || target.dataset.upHost === "1")) return true;
		if (mutation.type === "attributes") return (mutation.attributeName ?? "").startsWith("data-up-");
		const nodes = [...mutation.addedNodes, ...mutation.removedNodes];
		return nodes.length > 0 && nodes.every((n) => n instanceof HTMLElement && (n.dataset.upOwned === "1" || n.dataset.upHost === "1"));
	}
	function bootstrap() {
		const host = normalizeHost(window.location.hostname);
		const rule = findSiteRule(window.location.hostname);
		const touch = isTouchDevice();
		let settings = loadSettings();
		const diag = new Diagnostics();
		diag.setInspectMode(settings.inspect);
		let pool = null;
		let observer = null;
		let scanTimer = null;
		let lastCards = [];
		let lastMode = "idle";
		let lastHref = window.location.href;
		const scan = () => {
			if (!pool || !document.body) return;
			const result = findGridCards(document.body, window.location.href, rule);
			lastCards = result.cards;
			lastMode = result.mode;
			for (const card of result.cards) pool.observe(card);
			pool.reconcile();
		};
		const scheduleScan = () => {
			if (!pool || scanTimer !== null) return;
			scanTimer = window.setTimeout(() => {
				scanTimer = null;
				scan();
			}, SCAN_DEBOUNCE_MS);
		};
		const onRouteChange = () => {
			const currentHref = window.location.href;
			if (currentHref === lastHref) return;
			lastHref = currentHref;
			pool?.resetHoverDiscovery();
			scheduleScan();
		};
		const startEngine = () => {
			if (pool || !document.body) return;
			injectHostStyles();
			pool = new PreviewPool({
				maxActive: activeCap(settings, touch),
				rule,
				isTouch: touch,
				hoverProbeEnabled: settings.hoverProbe,
				diagnostics: diag
			});
			scan();
			observer = new MutationObserver((mutations) => {
				if (mutations.every(isInternalMutation)) return;
				if (mutations.some((m) => m.type === "attributes")) pool?.invalidateCache();
				scheduleScan();
			});
			observer.observe(document.body, {
				childList: true,
				subtree: true,
				attributes: true,
				attributeFilter: OBSERVED_ATTR_FILTER
			});
		};
		const stopEngine = () => {
			if (scanTimer !== null) {
				window.clearTimeout(scanTimer);
				scanTimer = null;
			}
			observer?.disconnect();
			observer = null;
			pool?.destroy();
			pool = null;
			lastCards = [];
			lastMode = "disabled";
			removeHostStyles();
		};
		const syncActiveState = () => {
			if (isSiteEnabled(settings, host)) startEngine();
			else stopEngine();
		};
		const sheet = new SettingsSheet({
			host,
			isTouch: touch,
			getSettings: () => settings,
			isEnabled: () => isSiteEnabled(settings, host),
			getModeLabel: () => {
				if (!pool) return "Disabled";
				if (rule) return `Site rule (${rule.id})`;
				if (pool.getHoverDiscoveryState() === "supported") return "Smart hover-assisted";
				if (lastMode === "static") return "Static preview detector";
				if (lastMode === "structural") return "Structural grid detector";
				return "Auto detector";
			},
			getStats: () => ({
				tracked: pool?.getTrackedCards().length ?? 0,
				active: pool?.getActiveCount() ?? 0
			}),
			onToggleSite: (enabled) => {
				settings = setSiteEnabled(settings, host, enabled);
				syncActiveState();
			},
			onToggleGlobal: (enabled) => {
				settings = {
					...settings,
					autoEnableAll: enabled
				};
				saveSettings(settings);
				syncActiveState();
			},
			onToggleHoverProbe: (enabled) => {
				settings = {
					...settings,
					hoverProbe: enabled
				};
				saveSettings(settings);
				pool?.setHoverProbeEnabled(enabled);
			},
			onChangeCap: (mobile, cap) => {
				settings = {
					...settings,
					[mobile ? "mobileCap" : "desktopCap"]: cap
				};
				saveSettings(settings);
				pool?.setMaxActive(activeCap(settings, touch));
			},
			onToggleInspect: (enabled) => {
				settings = {
					...settings,
					inspect: enabled
				};
				saveSettings(settings);
				diag.setInspectMode(enabled);
				pool?.reconcile();
			},
			buildReport: () => diag.buildReport({
				host,
				mode: pool?.getHoverDiscoveryState() === "supported" ? "hover" : lastMode,
				enabled: isSiteEnabled(settings, host),
				autoEnableAll: settings.autoEnableAll,
				hoverProbe: settings.hoverProbe,
				saveData: navigator.connection?.saveData === true,
				cap: activeCap(settings, touch),
				trackedCards: pool?.getTrackedCards().length ?? 0,
				activePlayers: pool?.getActiveCount() ?? 0,
				sampleDataKeys: sampleCardDataKeys(lastCards)
			})
		});
		if (typeof GM_registerMenuCommand === "function") GM_registerMenuCommand("Preview settings", () => sheet.open());
		for (const method of ["pushState", "replaceState"]) {
			const orig = history[method];
			if (typeof orig === "function") history[method] = function(...args) {
				const ret = orig.apply(this, args);
				onRouteChange();
				return ret;
			};
		}
		window.addEventListener("popstate", onRouteChange);
		window.addEventListener("hashchange", onRouteChange);
		syncActiveState();
	}
	bootstrap();
})();
