// ==UserScript==
// @name         Better ImpexCube
// @namespace    https://github.com/quantavil/userscript
// @version      2.7.2
// @description  Modern dark UI for ImpexCube export filing: one-box job search, searchable dropdowns, forgiving date entry, RITC-matched DBK schemes, one-click invoice and product switching, and typed confirmation before deleting a job.
// @license      GPL-3.0-or-later
// @match        *://impexcube.in/*
// @match        *://*.impexcube.in/*
// @connect      impexcube.in
// @grant        GM_xmlhttpRequest
// @grant        unsafeWindow
// @run-at       document-start
// ==/UserScript==

(function() {
	"use strict";
	function watchDom(selector, scan) {
		scan();
		new MutationObserver((mutations) => {
			const relevant = (node) => node instanceof Element && (node.matches(selector) || node.querySelector(selector));
			if (mutations.some((m) => [...m.addedNodes, ...m.removedNodes].some(relevant))) scan();
		}).observe(document.body, {
			childList: true,
			subtree: true
		});
	}
	function highlight(element, text, query) {
		const start = query ? text.toLowerCase().indexOf(query.toLowerCase()) : -1;
		if (start < 0) {
			element.textContent = text;
			return;
		}
		const mark = element.ownerDocument.createElement("mark");
		mark.textContent = text.slice(start, start + query.length);
		element.replaceChildren(text.slice(0, start), mark, text.slice(start + query.length));
	}
	var ids = 0;
	var uid = (prefix) => `${prefix}-${++ids}`;
	function icon(path) {
		const ns = "http://www.w3.org/2000/svg";
		const svg = document.createElementNS(ns, "svg");
		svg.setAttribute("viewBox", "0 0 24 24");
		svg.setAttribute("aria-hidden", "true");
		const shape = document.createElementNS(ns, "path");
		shape.setAttribute("d", path);
		svg.append(shape);
		return svg;
	}
	var promoText = /subscribe|newsletter|news letter|webinar|special offer/i;
	var dismissLabel = /^(close|cancel|skip|no,? thanks|not now|later|dismiss|×|x)$/i;
	function installAnnouncementDismiss() {
		const dismissed = new WeakSet();
		const closeButton = (root) => root.querySelector(".closeIcon, .btn-close, button.close, [data-dismiss='modal'], [data-bs-dismiss='modal']") ?? [...root.querySelectorAll("button, a.btn, .btn")].find((button) => dismissLabel.test(button.textContent?.trim() ?? "")) ?? null;
		const dismiss = (box) => {
			dismissed.add(box);
			closeButton(box)?.click();
			const root = box.closest(".modal, .jconfirm") ?? box;
			root.hidden = true;
			root.style.setProperty("display", "none", "important");
			if (!document.querySelector(".modal.show:not([hidden])")) document.body.classList.remove("modal-open");
		};
		watchDom(".jconfirm, .modal", () => {
			for (const box of document.querySelectorAll(".jconfirm-box, .modal-dialog")) {
				if (dismissed.has(box)) continue;
				const content = box.querySelector(".content, .modal-body") ?? box;
				if (!!box.querySelector(".content img") && !content.textContent?.trim() && !box.querySelector("input, select, textarea, .buttons button") || promoText.test(box.textContent ?? "")) dismiss(box);
			}
		});
	}
	var path = "/frmswitchBranch.aspx";
	var storageKey = "better-impexcube-context";
	var prefix$3 = "better-impexcube-context:";
	var branchId = "#ContentPlaceHolder1_ddlbranch";
	var yearId = "#ContentPlaceHolder1_drFinancial";
	async function installContextSwitch() {
		if (location.hostname.toLowerCase() !== "export.impexcube.in") return;
		if (location.pathname.toLowerCase() === path.toLowerCase()) {
			let saved = "";
			try {
				saved = sessionStorage.getItem(storageKey) ?? "";
				sessionStorage.removeItem(storageKey);
			} catch {}
			if (!saved && window.name.startsWith(prefix$3)) {
				saved = window.name.slice(25);
				window.name = "";
			}
			if (!saved) return;
			try {
				const choice = JSON.parse(saved);
				if (!choice || typeof choice !== "object" || !("branch" in choice) || !("year" in choice) || typeof choice.branch !== "string" || typeof choice.year !== "string") return;
				const branch = document.querySelector(branchId);
				const year = document.querySelector(yearId);
				const go = document.querySelector("#ContentPlaceHolder1_btnGo");
				if (!branch || !year || !go || !Array.from(branch.options).some((o) => o.value === choice.branch && !o.disabled) || !Array.from(year.options).some((o) => o.value === choice.year && !o.disabled)) return;
				branch.value = choice.branch;
				year.value = choice.year;
				go.click();
			} catch {}
			return;
		}
		const branchLabel = document.querySelector("#lblBranchName");
		const yearLabel = document.querySelector("#lblFyear");
		if (!branchLabel || !yearLabel) return;
		try {
			const response = await fetch(path, { signal: AbortSignal.timeout(15e3) });
			if (!response.ok) return;
			const page = new DOMParser().parseFromString(await response.text(), "text/html");
			const branch = page.querySelector(branchId);
			const year = page.querySelector(yearId);
			if (!branch || !year) return;
			const branchText = branchLabel.textContent?.replace(/^\s*branch\s*:\s*/i, "").trim().toUpperCase();
			const yearText = yearLabel.textContent?.replace(/^\s*fin\.year\s*:\s*/i, "").trim();
			const currentBranch = Array.from(branch.options).find((o) => o.text.trim().toUpperCase() === branchText);
			const currentYear = Array.from(year.options).find((o) => o.text.trim() === yearText);
			if (!currentBranch || !currentYear) return;
			const controls = [branch, year].map((source, index) => {
				const select = document.createElement("select");
				select.className = "bic-context-select";
				select.setAttribute("aria-label", index ? "Financial year" : "Branch");
				for (const option of source.options) select.append(option.cloneNode(true));
				select.value = index ? currentYear.value : currentBranch.value;
				const label = document.createElement("label");
				label.className = "bic-context";
				label.append(index ? "Fin.Year : " : "Branch : ", select);
				return {
					label,
					select
				};
			});
			const change = () => {
				const payload = JSON.stringify({
					branch: controls[0].select.value,
					year: controls[1].select.value
				});
				try {
					sessionStorage.setItem(storageKey, payload);
				} catch {
					window.name = prefix$3 + payload;
				}
				location.assign(path);
			};
			for (const control of controls) control.select.addEventListener("change", change);
			branchLabel.before(controls[0].label);
			yearLabel.before(controls[1].label);
			branchLabel.style.display = "none";
			yearLabel.style.display = "none";
		} catch {}
	}
	var minimum = 3;
	var pageColour = [
		20,
		22,
		27,
		1
	];
	var fields$1 = "input:not([type=hidden], [type=checkbox], [type=radio], [type=image], [type=file], [type=range], [type=color]), textarea, select";
	var ignored = "script, style, noscript, option, svg *, .MSRS-RVC *, [id*=_oReportDiv], [id*=_oReportDiv] *";
	function parse$2(value) {
		const parts = value.startsWith("rgb") ? value.match(/[\d.]+/g) : null;
		if (!parts || parts.length < 3) return null;
		const [r, g, b, a = 1] = parts.map(Number);
		return [
			r,
			g,
			b,
			a
		];
	}
	var mix = (top, under) => [
		top[0] * top[3] + under[0] * (1 - top[3]),
		top[1] * top[3] + under[1] * (1 - top[3]),
		top[2] * top[3] + under[2] * (1 - top[3]),
		1
	];
	function luminance([r, g, b]) {
		const linear = (channel) => {
			const v = channel / 255;
			return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4;
		};
		return .2126 * linear(r) + .7152 * linear(g) + .0722 * linear(b);
	}
	function backdrop(element, cache) {
		const known = cache.get(element);
		if (known !== void 0) return known;
		const style = getComputedStyle(element);
		const own = parse$2(style.backgroundColor);
		let result = null;
		if (!style.backgroundImage || style.backgroundImage === "none") {
			if (own && own[3] >= 1) result = own;
			else {
				const under = element.parentElement ? backdrop(element.parentElement, cache) : pageColour;
				result = under && own ? mix(own, under) : under;
			}
		}
		cache.set(element, result);
		return result;
	}
	var hasText = (element) => element.matches(fields$1) || Array.from(element.childNodes).some((node) => node.nodeType === 3 && node.textContent?.trim());
	function markUnreadable(root) {
		const cache = new Map();
		for (const element of root.querySelectorAll("*")) {
			if (element.dataset.bicInk || element === element.ownerDocument.activeElement || !hasText(element) || element.matches(ignored)) continue;
			const style = getComputedStyle(element);
			const text = parse$2(style.webkitTextFillColor || style.color);
			const behind = text && backdrop(element, cache);
			if (!text || !behind) continue;
			const back = luminance(behind);
			const front = luminance(mix(text, behind));
			if ((Math.max(front, back) + .05) / (Math.min(front, back) + .05) < minimum) element.dataset.bicInk = back < .18 ? "light" : "dark";
		}
	}
	function installContrastGuard() {
		let timer;
		const schedule = () => {
			if (timer !== void 0) return;
			timer = setTimeout(() => {
				timer = void 0;
				markUnreadable(document.body);
			}, 250);
		};
		watchDom("*", schedule);
		window.addEventListener("load", schedule);
		document.addEventListener("focusout", schedule);
		document.addEventListener("change", schedule);
	}
	var min = Math.min;
	var max = Math.max;
	var round = Math.round;
	var floor = Math.floor;
	var createCoords = (v) => ({
		x: v,
		y: v
	});
	var oppositeSideMap = {
		left: "right",
		right: "left",
		bottom: "top",
		top: "bottom"
	};
	function clamp(start, value, end) {
		return max(start, min(value, end));
	}
	function evaluate(value, param) {
		return typeof value === "function" ? value(param) : value;
	}
	function getSide(placement) {
		return placement.split("-")[0];
	}
	function getAlignment(placement) {
		return placement.split("-")[1];
	}
	function getOppositeAxis(axis) {
		return axis === "x" ? "y" : "x";
	}
	function getAxisLength(axis) {
		return axis === "y" ? "height" : "width";
	}
	function getSideAxis(placement) {
		const firstChar = placement[0];
		return firstChar === "t" || firstChar === "b" ? "y" : "x";
	}
	function getAlignmentAxis(placement) {
		return getOppositeAxis(getSideAxis(placement));
	}
	function getAlignmentSides(placement, rects, rtl) {
		if (rtl === void 0) rtl = false;
		const alignment = getAlignment(placement);
		const alignmentAxis = getAlignmentAxis(placement);
		const length = getAxisLength(alignmentAxis);
		let mainAlignmentSide = alignmentAxis === "x" ? alignment === (rtl ? "end" : "start") ? "right" : "left" : alignment === "start" ? "bottom" : "top";
		if (rects.reference[length] > rects.floating[length]) mainAlignmentSide = getOppositePlacement(mainAlignmentSide);
		return [mainAlignmentSide, getOppositePlacement(mainAlignmentSide)];
	}
	function getExpandedPlacements(placement) {
		const oppositePlacement = getOppositePlacement(placement);
		return [
			getOppositeAlignmentPlacement(placement),
			oppositePlacement,
			getOppositeAlignmentPlacement(oppositePlacement)
		];
	}
	function getOppositeAlignmentPlacement(placement) {
		return placement.includes("start") ? placement.replace("start", "end") : placement.replace("end", "start");
	}
	function getSideList(placement, isStart, rtl) {
		if (getSideAxis(placement) === "y") return isStart !== !!rtl ? ["left", "right"] : ["right", "left"];
		return isStart ? ["top", "bottom"] : ["bottom", "top"];
	}
	function getOppositeAxisPlacements(placement, flipAlignment, direction, rtl) {
		const alignment = getAlignment(placement);
		let list = getSideList(placement, direction === "start", rtl);
		if (alignment) {
			list = list.map((side) => side + "-" + alignment);
			if (flipAlignment) list = list.concat(list.map(getOppositeAlignmentPlacement));
		}
		return list;
	}
	function getOppositePlacement(placement) {
		const side = getSide(placement);
		return oppositeSideMap[side] + placement.slice(side.length);
	}
	function expandPaddingObject(padding) {
		var _padding$top, _padding$right, _padding$bottom, _padding$left;
		return {
			top: (_padding$top = padding.top) != null ? _padding$top : 0,
			right: (_padding$right = padding.right) != null ? _padding$right : 0,
			bottom: (_padding$bottom = padding.bottom) != null ? _padding$bottom : 0,
			left: (_padding$left = padding.left) != null ? _padding$left : 0
		};
	}
	function getPaddingObject(padding) {
		return typeof padding !== "number" ? expandPaddingObject(padding) : {
			top: padding,
			right: padding,
			bottom: padding,
			left: padding
		};
	}
	function rectToClientRect(rect) {
		const { x, y, width, height } = rect;
		return {
			width,
			height,
			top: y,
			left: x,
			right: x + width,
			bottom: y + height,
			x,
			y
		};
	}
	function computeCoordsFromPlacement(_ref, placement, rtl) {
		let { reference, floating } = _ref;
		const sideAxis = getSideAxis(placement);
		const alignmentAxis = getAlignmentAxis(placement);
		const sideLength = getAxisLength(sideAxis);
		const alignLength = getAxisLength(alignmentAxis);
		const side = getSide(placement);
		const alignment = getAlignment(placement);
		const commonAlign = reference[alignLength] / 2 - floating[alignLength] / 2;
		return {
			[sideAxis]: side === "top" || side === "left" ? reference[sideAxis] - floating[sideLength] : reference[sideAxis] + reference[sideLength],
			[alignmentAxis]: reference[alignmentAxis] + reference[alignLength] / 2 - floating[alignLength] / 2 + (alignment ? commonAlign * (alignment === "end" ? 1 : -1) * (rtl && sideAxis === "y" ? -1 : 1) : 0)
		};
	}
	async function detectOverflow(state, options) {
		var _await$platform$isEle;
		if (options === void 0) options = {};
		const { x, y, platform, rects, elements, strategy } = state;
		const { boundary = "clippingAncestors", rootBoundary = "viewport", elementContext = "floating", altBoundary = false, padding = 0 } = evaluate(options, state);
		const paddingObject = getPaddingObject(padding);
		const element = elements[altBoundary ? elementContext === "floating" ? "reference" : "floating" : elementContext];
		const clippingClientRect = rectToClientRect(await platform.getClippingRect({
			element: ((_await$platform$isEle = await (platform.isElement == null ? void 0 : platform.isElement(element))) != null ? _await$platform$isEle : true) ? element : element.contextElement || await (platform.getDocumentElement == null ? void 0 : platform.getDocumentElement(elements.floating)),
			boundary,
			rootBoundary,
			strategy
		}));
		const rect = elementContext === "floating" ? {
			x,
			y,
			width: rects.floating.width,
			height: rects.floating.height
		} : rects.reference;
		const offsetParent = await (platform.getOffsetParent == null ? void 0 : platform.getOffsetParent(elements.floating));
		const elementClientRect = rectToClientRect(platform.convertOffsetParentRelativeRectToViewportRelativeRect ? await platform.convertOffsetParentRelativeRectToViewportRelativeRect({
			elements,
			rect,
			offsetParent,
			strategy
		}) : rect);
		const scaleX = rect.width ? elementClientRect.width / rect.width : 0;
		const scaleY = rect.height ? elementClientRect.height / rect.height : 0;
		const offsetScale = await (platform.isElement == null ? void 0 : platform.isElement(offsetParent)) && await (platform.getScale == null ? void 0 : platform.getScale(offsetParent)) || {
			x: scaleX || scaleY || 1,
			y: scaleY || scaleX || 1
		};
		return {
			top: (clippingClientRect.top - elementClientRect.top + paddingObject.top) / offsetScale.y,
			bottom: (elementClientRect.bottom - clippingClientRect.bottom + paddingObject.bottom) / offsetScale.y,
			left: (clippingClientRect.left - elementClientRect.left + paddingObject.left) / offsetScale.x,
			right: (elementClientRect.right - clippingClientRect.right + paddingObject.right) / offsetScale.x
		};
	}
	var MAX_RESET_COUNT = 50;
	var computePosition$1 = async (reference, floating, config) => {
		const { placement = "bottom", strategy = "absolute", middleware = [], platform } = config;
		const platformWithDetectOverflow = platform.detectOverflow ? platform : {
			...platform,
			detectOverflow
		};
		const rtl = await (platform.isRTL == null ? void 0 : platform.isRTL(floating));
		let rects = await platform.getElementRects({
			reference,
			floating,
			strategy
		});
		let { x, y } = computeCoordsFromPlacement(rects, placement, rtl);
		let statefulPlacement = placement;
		let resetCount = 0;
		const middlewareData = {};
		for (let i = 0; i < middleware.length; i++) {
			const currentMiddleware = middleware[i];
			if (!currentMiddleware) continue;
			const { name, fn } = currentMiddleware;
			const { x: nextX, y: nextY, data, reset } = await fn({
				x,
				y,
				initialPlacement: placement,
				placement: statefulPlacement,
				strategy,
				middlewareData,
				rects,
				platform: platformWithDetectOverflow,
				elements: {
					reference,
					floating
				}
			});
			x = nextX != null ? nextX : x;
			y = nextY != null ? nextY : y;
			middlewareData[name] = {
				...middlewareData[name],
				...data
			};
			if (reset && resetCount < MAX_RESET_COUNT) {
				resetCount++;
				if (typeof reset === "object") {
					if (reset.placement) statefulPlacement = reset.placement;
					if (reset.rects) rects = reset.rects === true ? await platform.getElementRects({
						reference,
						floating,
						strategy
					}) : reset.rects;
					({x, y} = computeCoordsFromPlacement(rects, statefulPlacement, rtl));
				}
				i = -1;
			}
		}
		return {
			x,
			y,
			placement: statefulPlacement,
			strategy,
			middlewareData
		};
	};
	var flip$1 = function(options) {
		if (options === void 0) options = {};
		return {
			name: "flip",
			options,
			async fn(state) {
				var _middlewareData$arrow, _middlewareData$flip;
				const { placement, middlewareData, rects, initialPlacement, platform, elements } = state;
				const { mainAxis: checkMainAxis = true, crossAxis: checkCrossAxis = true, fallbackPlacements: specifiedFallbackPlacements, fallbackStrategy = "bestFit", fallbackAxisSideDirection = "none", flipAlignment = true, ...detectOverflowOptions } = evaluate(options, state);
				if ((_middlewareData$arrow = middlewareData.arrow) != null && _middlewareData$arrow.alignmentOffset) return {};
				const side = getSide(placement);
				const initialSideAxis = getSideAxis(initialPlacement);
				const isBasePlacement = getSide(initialPlacement) === initialPlacement;
				const rtl = await (platform.isRTL == null ? void 0 : platform.isRTL(elements.floating));
				const fallbackPlacements = specifiedFallbackPlacements || (isBasePlacement || !flipAlignment ? [getOppositePlacement(initialPlacement)] : getExpandedPlacements(initialPlacement));
				const hasFallbackAxisSideDirection = fallbackAxisSideDirection !== "none";
				if (!specifiedFallbackPlacements && hasFallbackAxisSideDirection) fallbackPlacements.push(...getOppositeAxisPlacements(initialPlacement, flipAlignment, fallbackAxisSideDirection, rtl));
				const placements = [initialPlacement, ...fallbackPlacements];
				const overflow = await platform.detectOverflow(state, detectOverflowOptions);
				const overflows = [];
				let overflowsData = ((_middlewareData$flip = middlewareData.flip) == null ? void 0 : _middlewareData$flip.overflows) || [];
				if (checkMainAxis) overflows.push(overflow[side]);
				if (checkCrossAxis) {
					const sides = getAlignmentSides(placement, rects, rtl);
					overflows.push(overflow[sides[0]], overflow[sides[1]]);
				}
				overflowsData = [...overflowsData, {
					placement,
					overflows
				}];
				if (!overflows.every((side) => side <= 0)) {
					var _middlewareData$flip2, _overflowsData$filter;
					const nextIndex = (((_middlewareData$flip2 = middlewareData.flip) == null ? void 0 : _middlewareData$flip2.index) || 0) + 1;
					const nextPlacement = placements[nextIndex];
					if (nextPlacement) {
						if (!(checkCrossAxis === "alignment" ? initialSideAxis !== getSideAxis(nextPlacement) : false) || overflowsData.every((d) => getSideAxis(d.placement) === initialSideAxis ? d.overflows[0] > 0 : true)) return {
							data: {
								index: nextIndex,
								overflows: overflowsData
							},
							reset: { placement: nextPlacement }
						};
					}
					let resetPlacement = (_overflowsData$filter = overflowsData.filter((d) => d.overflows[0] <= 0).sort((a, b) => a.overflows[1] - b.overflows[1])[0]) == null ? void 0 : _overflowsData$filter.placement;
					if (!resetPlacement) {
						if (fallbackStrategy === "bestFit") {
							var _overflowsData$filter2;
							resetPlacement = (_overflowsData$filter2 = overflowsData.filter((d) => {
								const currentSideAxis = getSideAxis(d.placement);
								return !hasFallbackAxisSideDirection || currentSideAxis === initialSideAxis || currentSideAxis === "y";
							}).map((d) => [d.placement, d.overflows.reduce((acc, overflow) => acc + (overflow > 0 ? overflow : 0), 0)]).sort((a, b) => a[1] - b[1])[0]) == null ? void 0 : _overflowsData$filter2[0];
						} else if (fallbackStrategy === "initialPlacement") resetPlacement = initialPlacement;
					}
					if (placement !== resetPlacement) return { reset: { placement: resetPlacement } };
				}
				return {};
			}
		};
	};
	var originSides = new Set(["left", "top"]);
	async function convertValueToCoords(state, options) {
		const { placement, platform, elements } = state;
		const rtl = await (platform.isRTL == null ? void 0 : platform.isRTL(elements.floating));
		const side = getSide(placement);
		const alignment = getAlignment(placement);
		const isVertical = getSideAxis(placement) === "y";
		const mainAxisMulti = originSides.has(side) ? -1 : 1;
		const crossAxisMulti = rtl && isVertical ? -1 : 1;
		const rawValue = evaluate(options, state);
		let mainAxis;
		let crossAxis = 0;
		let alignmentAxis;
		if (typeof rawValue === "number") mainAxis = rawValue;
		else {
			mainAxis = rawValue.mainAxis || 0;
			crossAxis = rawValue.crossAxis || 0;
			alignmentAxis = rawValue.alignmentAxis;
		}
		if (alignment && typeof alignmentAxis === "number") crossAxis = alignment === "end" ? alignmentAxis * -1 : alignmentAxis;
		return isVertical ? {
			x: crossAxis * crossAxisMulti,
			y: mainAxis * mainAxisMulti
		} : {
			x: mainAxis * mainAxisMulti,
			y: crossAxis * crossAxisMulti
		};
	}
	var offset$1 = function(options) {
		if (options === void 0) options = 0;
		return {
			name: "offset",
			options,
			async fn(state) {
				var _middlewareData$offse, _middlewareData$arrow;
				const { x, y, placement, middlewareData } = state;
				const diffCoords = await convertValueToCoords(state, options);
				if (placement === ((_middlewareData$offse = middlewareData.offset) == null ? void 0 : _middlewareData$offse.placement) && (_middlewareData$arrow = middlewareData.arrow) != null && _middlewareData$arrow.alignmentOffset) return {};
				return {
					x: x + diffCoords.x,
					y: y + diffCoords.y,
					data: {
						...diffCoords,
						placement
					}
				};
			}
		};
	};
	var shift$1 = function(options) {
		if (options === void 0) options = {};
		return {
			name: "shift",
			options,
			async fn(state) {
				const { x, y, placement, platform } = state;
				const { mainAxis: checkMainAxis = true, crossAxis: checkCrossAxis = false, limiter = { fn: (_ref) => {
					let { x, y } = _ref;
					return {
						x,
						y
					};
				} }, ...detectOverflowOptions } = evaluate(options, state);
				const overflow = await platform.detectOverflow(state, detectOverflowOptions);
				const crossAxis = getSideAxis(placement);
				const mainAxis = getOppositeAxis(crossAxis);
				let mainAxisCoord = state[mainAxis];
				let crossAxisCoord = state[crossAxis];
				const clampCoord = (axis, coord) => clamp(coord + overflow[axis === "y" ? "top" : "left"], coord, coord - overflow[axis === "y" ? "bottom" : "right"]);
				if (checkMainAxis) mainAxisCoord = clampCoord(mainAxis, mainAxisCoord);
				if (checkCrossAxis) crossAxisCoord = clampCoord(crossAxis, crossAxisCoord);
				const limitedCoords = limiter.fn({
					...state,
					[mainAxis]: mainAxisCoord,
					[crossAxis]: crossAxisCoord
				});
				return {
					...limitedCoords,
					data: {
						x: limitedCoords.x - x,
						y: limitedCoords.y - y,
						enabled: {
							[mainAxis]: checkMainAxis,
							[crossAxis]: checkCrossAxis
						}
					}
				};
			}
		};
	};
	var size$1 = function(options) {
		if (options === void 0) options = {};
		return {
			name: "size",
			options,
			async fn(state) {
				const { placement, rects, platform, elements } = state;
				const { apply = () => {}, ...detectOverflowOptions } = evaluate(options, state);
				const overflow = await platform.detectOverflow(state, detectOverflowOptions);
				const side = getSide(placement);
				const alignment = getAlignment(placement);
				const isYAxis = getSideAxis(placement) === "y";
				const { width, height } = rects.floating;
				let heightSide;
				let widthSide;
				if (isYAxis) {
					heightSide = side;
					widthSide = alignment === (await (platform.isRTL == null ? void 0 : platform.isRTL(elements.floating)) ? "start" : "end") ? "left" : "right";
				} else {
					widthSide = side;
					heightSide = alignment === "end" ? "top" : "bottom";
				}
				const maximumClippingHeight = height - overflow.top - overflow.bottom;
				const maximumClippingWidth = width - overflow.left - overflow.right;
				const overflowAvailableHeight = min(height - overflow[heightSide], maximumClippingHeight);
				const overflowAvailableWidth = min(width - overflow[widthSide], maximumClippingWidth);
				const shiftData = state.middlewareData.shift;
				const noShift = !shiftData;
				let availableHeight = overflowAvailableHeight;
				let availableWidth = overflowAvailableWidth;
				if (shiftData != null && shiftData.enabled.x) availableWidth = maximumClippingWidth;
				if (shiftData != null && shiftData.enabled.y) availableHeight = maximumClippingHeight;
				if (noShift && !alignment) {
					if (isYAxis) availableWidth = width - 2 * max(overflow.left, overflow.right);
					else availableHeight = height - 2 * max(overflow.top, overflow.bottom);
				}
				await apply({
					...state,
					availableWidth,
					availableHeight
				});
				const nextDimensions = await platform.getDimensions(elements.floating);
				if (width !== nextDimensions.width || height !== nextDimensions.height) return { reset: { rects: true } };
				return {};
			}
		};
	};
	function hasWindow() {
		return typeof window !== "undefined";
	}
	function getNodeName(node) {
		if (isNode(node)) return (node.nodeName || "").toLowerCase();
		return "#document";
	}
	function getWindow(node) {
		var _node$ownerDocument;
		return (node == null || (_node$ownerDocument = node.ownerDocument) == null ? void 0 : _node$ownerDocument.defaultView) || window;
	}
	function getDocumentElement(node) {
		var _ref;
		return (_ref = (isNode(node) ? node.ownerDocument : node.document) || window.document) == null ? void 0 : _ref.documentElement;
	}
	function isNode(value) {
		if (!hasWindow()) return false;
		return value instanceof Node || value instanceof getWindow(value).Node;
	}
	function isElement(value) {
		if (!hasWindow()) return false;
		return value instanceof Element || value instanceof getWindow(value).Element;
	}
	function isHTMLElement(value) {
		if (!hasWindow()) return false;
		return value instanceof HTMLElement || value instanceof getWindow(value).HTMLElement;
	}
	function isShadowRoot(value) {
		if (!hasWindow() || typeof ShadowRoot === "undefined") return false;
		return value instanceof ShadowRoot || value instanceof getWindow(value).ShadowRoot;
	}
	function isOverflowElement(element) {
		const { overflow, overflowX, overflowY, display } = getComputedStyle$1(element);
		return /auto|scroll|overlay|hidden|clip/.test(overflow + overflowY + overflowX) && display !== "inline" && display !== "contents";
	}
	function isTableElement(element) {
		return /^(table|td|th)$/.test(getNodeName(element));
	}
	var topLayerSelectors = [":popover-open", ":modal"];
	function isTopLayer(element) {
		if (typeof element.matches !== "function") return false;
		for (let i = 0; i < topLayerSelectors.length;) try {
			if (element.matches(topLayerSelectors[i])) return true;
			i++;
		} catch (_e) {
			topLayerSelectors.splice(i, 1);
		}
		return false;
	}
	var willChangeRe = /transform|translate|scale|rotate|perspective|filter/;
	var containRe = /paint|layout|strict|content/;
	var isNotNone = (value) => !!value && value !== "none";
	var isWebKitValue;
	function isContainingBlock(elementOrCss) {
		const css = isElement(elementOrCss) ? getComputedStyle$1(elementOrCss) : elementOrCss;
		return isNotNone(css.transform) || isNotNone(css.translate) || isNotNone(css.scale) || isNotNone(css.rotate) || isNotNone(css.perspective) || !isWebKit() && (isNotNone(css.backdropFilter) || isNotNone(css.filter)) || willChangeRe.test(css.willChange || "") || containRe.test(css.contain || "");
	}
	function getContainingBlock(element) {
		let currentNode = getParentNode(element);
		while (isHTMLElement(currentNode) && !isLastTraversableNode(currentNode)) {
			if (isContainingBlock(currentNode)) return currentNode;
			else if (isTopLayer(currentNode)) return null;
			currentNode = getParentNode(currentNode);
		}
		return null;
	}
	function isWebKit() {
		if (isWebKitValue == null) isWebKitValue = typeof CSS !== "undefined" && CSS.supports && CSS.supports("-webkit-backdrop-filter", "none");
		return isWebKitValue;
	}
	function isLastTraversableNode(node) {
		return /^(html|body|#document)$/.test(getNodeName(node));
	}
	function getComputedStyle$1(element) {
		return getWindow(element).getComputedStyle(element);
	}
	function getNodeScroll(element) {
		if (isElement(element)) return {
			scrollLeft: element.scrollLeft,
			scrollTop: element.scrollTop
		};
		return {
			scrollLeft: element.scrollX,
			scrollTop: element.scrollY
		};
	}
	function getParentNode(node) {
		if (getNodeName(node) === "html") return node;
		const result = node.assignedSlot || node.parentNode || isShadowRoot(node) && node.host || getDocumentElement(node);
		return isShadowRoot(result) ? result.host : result;
	}
	function getNearestOverflowAncestor(node) {
		const parentNode = getParentNode(node);
		if (isLastTraversableNode(parentNode)) return (node.ownerDocument || node).body || getDocumentElement(node);
		if (isHTMLElement(parentNode) && isOverflowElement(parentNode)) return parentNode;
		return getNearestOverflowAncestor(parentNode);
	}
	function getOverflowAncestors(node, list, traverseIframes) {
		var _node$ownerDocument2;
		if (list === void 0) list = [];
		if (traverseIframes === void 0) traverseIframes = true;
		const scrollableAncestor = getNearestOverflowAncestor(node);
		const isBody = scrollableAncestor === ((_node$ownerDocument2 = node.ownerDocument) == null ? void 0 : _node$ownerDocument2.body) || scrollableAncestor === getDocumentElement(node);
		const win = getWindow(scrollableAncestor);
		if (isBody) {
			const frameElement = getFrameElement(win);
			return list.concat(win, win.visualViewport || [], scrollableAncestor && isOverflowElement(scrollableAncestor) ? scrollableAncestor : [], frameElement && traverseIframes ? getOverflowAncestors(frameElement) : []);
		} else return list.concat(scrollableAncestor, getOverflowAncestors(scrollableAncestor, [], traverseIframes));
	}
	function getFrameElement(win) {
		return win.parent && Object.getPrototypeOf(win.parent) ? win.frameElement : null;
	}
	function getCssDimensions(element) {
		const css = getComputedStyle$1(element);
		let width = parseFloat(css.width) || 0;
		let height = parseFloat(css.height) || 0;
		const hasOffset = isHTMLElement(element);
		const offsetWidth = hasOffset ? element.offsetWidth : width;
		const offsetHeight = hasOffset ? element.offsetHeight : height;
		const shouldFallback = round(width) !== offsetWidth || round(height) !== offsetHeight;
		if (shouldFallback) {
			width = offsetWidth;
			height = offsetHeight;
		}
		return {
			width,
			height,
			$: shouldFallback
		};
	}
	function unwrapElement(element) {
		return !isElement(element) ? element.contextElement : element;
	}
	function getScale(element) {
		const domElement = unwrapElement(element);
		if (!isHTMLElement(domElement)) return createCoords(1);
		const rect = domElement.getBoundingClientRect();
		const { width, height, $ } = getCssDimensions(domElement);
		const x = ($ ? round(rect.width) : rect.width) / width;
		const y = ($ ? round(rect.height) : rect.height) / height;
		return {
			x: x && Number.isFinite(x) ? x : 1,
			y: y && Number.isFinite(y) ? y : 1
		};
	}
	var noOffsets = createCoords(0);
	function getVisualOffsets(element) {
		const win = getWindow(element);
		if (!isWebKit() || !win.visualViewport) return noOffsets;
		return {
			x: win.visualViewport.offsetLeft,
			y: win.visualViewport.offsetTop
		};
	}
	function shouldAddVisualOffsets(element, isFixed, floatingOffsetParent) {
		if (isFixed === void 0) isFixed = false;
		return !!floatingOffsetParent && isFixed && floatingOffsetParent === getWindow(element);
	}
	function getBoundingClientRect(element, includeScale, isFixedStrategy, offsetParent) {
		if (includeScale === void 0) includeScale = false;
		if (isFixedStrategy === void 0) isFixedStrategy = false;
		const clientRect = element.getBoundingClientRect();
		const domElement = unwrapElement(element);
		const scale = includeScale && (!offsetParent || isElement(offsetParent)) ? getScale(offsetParent || element) : createCoords(1);
		const visualOffsets = shouldAddVisualOffsets(domElement, isFixedStrategy, offsetParent) ? getVisualOffsets(domElement) : createCoords(0);
		let x = (clientRect.left + visualOffsets.x) / scale.x;
		let y = (clientRect.top + visualOffsets.y) / scale.y;
		let width = clientRect.width / scale.x;
		let height = clientRect.height / scale.y;
		if (domElement && offsetParent) {
			const win = getWindow(domElement);
			const offsetWin = isElement(offsetParent) ? getWindow(offsetParent) : offsetParent;
			let currentWin = win;
			let currentIFrame = getFrameElement(currentWin);
			while (currentIFrame && offsetWin !== currentWin) {
				const iframeScale = getScale(currentIFrame);
				const iframeRect = currentIFrame.getBoundingClientRect();
				const css = getComputedStyle$1(currentIFrame);
				const left = iframeRect.left + (currentIFrame.clientLeft + parseFloat(css.paddingLeft)) * iframeScale.x;
				const top = iframeRect.top + (currentIFrame.clientTop + parseFloat(css.paddingTop)) * iframeScale.y;
				x *= iframeScale.x;
				y *= iframeScale.y;
				width *= iframeScale.x;
				height *= iframeScale.y;
				x += left;
				y += top;
				currentWin = getWindow(currentIFrame);
				currentIFrame = getFrameElement(currentWin);
			}
		}
		return rectToClientRect({
			width,
			height,
			x,
			y
		});
	}
	function getCurrentCSSZoom(element) {
		return element.currentCSSZoom || 1;
	}
	function getWindowScrollBarX(html, rect) {
		if (rect === void 0) rect = html.getBoundingClientRect();
		return rect.left + html.scrollLeft;
	}
	function getHTMLOffset(documentElement, scroll) {
		const htmlRect = documentElement.getBoundingClientRect();
		return {
			x: htmlRect.left + scroll.scrollLeft - getWindowScrollBarX(documentElement, htmlRect),
			y: htmlRect.top + scroll.scrollTop
		};
	}
	function convertOffsetParentRelativeRectToViewportRelativeRect(_ref) {
		let { elements, rect, offsetParent, strategy } = _ref;
		const isFixed = strategy === "fixed";
		const documentElement = getDocumentElement(offsetParent);
		if (offsetParent === documentElement) return rect;
		let scroll = {
			scrollLeft: 0,
			scrollTop: 0
		};
		let scale = createCoords(1);
		let offsetX = 0;
		let offsetY = 0;
		const isOffsetParentAnHTMLElement = isHTMLElement(offsetParent);
		if (isOffsetParentAnHTMLElement || !isFixed) {
			if (getNodeName(offsetParent) !== "body" || isOverflowElement(documentElement)) scroll = getNodeScroll(offsetParent);
			if (isOffsetParentAnHTMLElement) {
				const offsetRect = getBoundingClientRect(offsetParent);
				scale = getScale(offsetParent);
				offsetX = offsetRect.x + offsetParent.clientLeft * scale.x;
				offsetY = offsetRect.y + offsetParent.clientTop * scale.y;
			}
		}
		const htmlOffset = !isOffsetParentAnHTMLElement && !isFixed ? getHTMLOffset(documentElement, scroll) : createCoords(0);
		if (!isElement(offsetParent) && elements) scale = createCoords(getCurrentCSSZoom(elements.floating));
		return {
			width: rect.width * scale.x,
			height: rect.height * scale.y,
			x: rect.x * scale.x - scroll.scrollLeft * (isOffsetParentAnHTMLElement ? scale.x : 1) + offsetX + htmlOffset.x,
			y: rect.y * scale.y - scroll.scrollTop * (isOffsetParentAnHTMLElement ? scale.y : 1) + offsetY + htmlOffset.y
		};
	}
	function getClientRects(element) {
		return element.getClientRects ? Array.from(element.getClientRects()) : [];
	}
	function getDocumentRect(html) {
		const scroll = getNodeScroll(html);
		const body = html.ownerDocument.body || html;
		const width = max(html.scrollWidth, html.clientWidth, body.scrollWidth, body.clientWidth);
		const height = max(html.scrollHeight, html.clientHeight, body.scrollHeight, body.clientHeight);
		let x = -scroll.scrollLeft + getWindowScrollBarX(html);
		const y = -scroll.scrollTop;
		if (getComputedStyle$1(body).direction === "rtl") x += max(html.clientWidth, body.clientWidth) - width;
		return {
			width,
			height,
			x,
			y
		};
	}
	var SCROLLBAR_MAX = 25;
	function getViewportRect(element, strategy, rootBoundary) {
		if (rootBoundary === void 0) rootBoundary = "viewport";
		const isLayoutViewport = rootBoundary === "layoutViewport";
		const win = getWindow(element);
		const html = getDocumentElement(element);
		const visualViewport = win.visualViewport;
		let width = html.clientWidth;
		let height = html.clientHeight;
		let x = 0;
		let y = 0;
		if (visualViewport) {
			const layoutRelativeClientCoords = !isWebKit() || strategy === "fixed";
			if (isLayoutViewport) {
				if (!layoutRelativeClientCoords) {
					x = -visualViewport.offsetLeft;
					y = -visualViewport.offsetTop;
				}
			} else {
				width = visualViewport.width;
				height = visualViewport.height;
				if (layoutRelativeClientCoords) {
					x = visualViewport.offsetLeft;
					y = visualViewport.offsetTop;
				}
			}
		}
		const windowScrollbarX = getWindowScrollBarX(html, html.getBoundingClientRect());
		const reservedWidth = win.document.compatMode === "BackCompat" ? width - html.clientWidth : html.clientWidth - html.offsetWidth * getCurrentCSSZoom(html);
		if (windowScrollbarX <= 0 && reservedWidth > 0 && reservedWidth / getCurrentCSSZoom(html.ownerDocument.body || html) <= SCROLLBAR_MAX) {
			const scrollbarGutter = getComputedStyle$1(html).scrollbarGutter;
			if (scrollbarGutter && scrollbarGutter !== "auto") width -= reservedWidth;
		}
		return {
			width,
			height,
			x,
			y
		};
	}
	function getInnerBoundingClientRect(element, strategy) {
		const clientRect = getBoundingClientRect(element, true, strategy === "fixed");
		const top = clientRect.top + element.clientTop;
		const left = clientRect.left + element.clientLeft;
		const scale = getScale(element);
		return {
			width: element.clientWidth * scale.x,
			height: element.clientHeight * scale.y,
			x: left * scale.x,
			y: top * scale.y
		};
	}
	function getClientRectFromClippingAncestor(element, clippingAncestor, strategy) {
		let rect;
		if (clippingAncestor === "viewport" || clippingAncestor === "layoutViewport") rect = getViewportRect(element, strategy, clippingAncestor);
		else if (clippingAncestor === "document") rect = getDocumentRect(getDocumentElement(element));
		else if (isElement(clippingAncestor)) rect = getInnerBoundingClientRect(clippingAncestor, strategy);
		else {
			const visualOffsets = getVisualOffsets(element);
			rect = {
				x: clippingAncestor.x - visualOffsets.x,
				y: clippingAncestor.y - visualOffsets.y,
				width: clippingAncestor.width,
				height: clippingAncestor.height
			};
		}
		return rectToClientRect(rect);
	}
	function getClippingElementAncestors(element, cache) {
		const cachedResult = cache.get(element);
		if (cachedResult) return cachedResult;
		let result = getOverflowAncestors(element, [], false).filter((el) => isElement(el) && !isLastTraversableNode(el));
		let lastKeptComputedStyle = null;
		const elementIsFixed = getComputedStyle$1(element).position === "fixed";
		let currentNode = elementIsFixed ? getParentNode(element) : element;
		while (isElement(currentNode) && !isLastTraversableNode(currentNode)) {
			const computedStyle = getComputedStyle$1(currentNode);
			const currentNodeIsContaining = isContainingBlock(currentNode);
			const lastPosition = lastKeptComputedStyle ? lastKeptComputedStyle.position : elementIsFixed ? "fixed" : "";
			if (!currentNodeIsContaining && (lastPosition === "fixed" || lastPosition === "absolute" && computedStyle.position === "static")) result = result.filter((ancestor) => ancestor !== currentNode);
			else lastKeptComputedStyle = computedStyle;
			if (isTopLayer(currentNode)) {
				const externalAncestors = getOverflowAncestors(currentNode, [], false);
				result = result.filter((ancestor) => !externalAncestors.includes(ancestor));
				break;
			}
			currentNode = getParentNode(currentNode);
		}
		cache.set(element, result);
		return result;
	}
	function getClippingRect(_ref) {
		let { element, boundary, rootBoundary, strategy } = _ref;
		const clippingAncestors = [...boundary === "clippingAncestors" ? isTopLayer(element) ? [] : getClippingElementAncestors(element, this._c) : [].concat(boundary), rootBoundary];
		const firstRect = getClientRectFromClippingAncestor(element, clippingAncestors[0], strategy);
		let top = firstRect.top;
		let right = firstRect.right;
		let bottom = firstRect.bottom;
		let left = firstRect.left;
		for (let i = 1; i < clippingAncestors.length; i++) {
			const rect = getClientRectFromClippingAncestor(element, clippingAncestors[i], strategy);
			top = max(rect.top, top);
			right = min(rect.right, right);
			bottom = min(rect.bottom, bottom);
			left = max(rect.left, left);
		}
		return {
			width: right - left,
			height: bottom - top,
			x: left,
			y: top
		};
	}
	function getDimensions(element) {
		const { width, height } = getCssDimensions(element);
		return {
			width,
			height
		};
	}
	function getRectRelativeToOffsetParent(element, offsetParent, strategy, floating) {
		const isOffsetParentAnHTMLElement = isHTMLElement(offsetParent);
		const documentElement = getDocumentElement(offsetParent);
		const isFixed = strategy === "fixed";
		const rect = getBoundingClientRect(element, true, isFixed, offsetParent);
		let scroll = {
			scrollLeft: 0,
			scrollTop: 0
		};
		let offsetX = 0;
		let offsetY = 0;
		if (isOffsetParentAnHTMLElement || !isFixed) {
			if (getNodeName(offsetParent) !== "body" || isOverflowElement(documentElement)) scroll = getNodeScroll(offsetParent);
			if (isOffsetParentAnHTMLElement) {
				const offsetRect = getBoundingClientRect(offsetParent, true, isFixed, offsetParent);
				offsetX = offsetRect.x + offsetParent.clientLeft;
				offsetY = offsetRect.y + offsetParent.clientTop;
			}
		}
		if (!isOffsetParentAnHTMLElement) offsetX = getWindowScrollBarX(documentElement);
		const htmlOffset = !isOffsetParentAnHTMLElement && !isFixed ? getHTMLOffset(documentElement, scroll) : createCoords(0);
		const zoom = isElement(offsetParent) ? 1 : getCurrentCSSZoom(floating);
		return {
			x: (rect.left + scroll.scrollLeft - offsetX - htmlOffset.x) / zoom,
			y: (rect.top + scroll.scrollTop - offsetY - htmlOffset.y) / zoom,
			width: rect.width / zoom,
			height: rect.height / zoom
		};
	}
	function isStaticPositioned(element) {
		return getComputedStyle$1(element).position === "static";
	}
	function getTrueOffsetParent(element, polyfill) {
		if (!isHTMLElement(element) || getComputedStyle$1(element).position === "fixed") return null;
		if (polyfill) return polyfill(element);
		let rawOffsetParent = element.offsetParent;
		if (getDocumentElement(element) === rawOffsetParent) rawOffsetParent = rawOffsetParent.ownerDocument.body;
		return rawOffsetParent;
	}
	function getOffsetParent(element, polyfill) {
		const win = getWindow(element);
		if (isTopLayer(element)) return win;
		if (!isHTMLElement(element)) {
			let svgOffsetParent = getParentNode(element);
			while (svgOffsetParent && !isLastTraversableNode(svgOffsetParent)) {
				if (isElement(svgOffsetParent) && !isStaticPositioned(svgOffsetParent)) return svgOffsetParent;
				svgOffsetParent = getParentNode(svgOffsetParent);
			}
			return win;
		}
		let offsetParent = getTrueOffsetParent(element, polyfill);
		while (offsetParent && isTableElement(offsetParent) && isStaticPositioned(offsetParent)) offsetParent = getTrueOffsetParent(offsetParent, polyfill);
		if (offsetParent && isLastTraversableNode(offsetParent) && isStaticPositioned(offsetParent) && !isContainingBlock(offsetParent)) return win;
		return offsetParent || getContainingBlock(element) || win;
	}
	var getElementRects = async function(data) {
		const getOffsetParentFn = this.getOffsetParent || getOffsetParent;
		const floatingDimensions = await (0, this.getDimensions)(data.floating);
		return {
			reference: getRectRelativeToOffsetParent(data.reference, await getOffsetParentFn(data.floating), data.strategy, data.floating),
			floating: {
				x: 0,
				y: 0,
				width: floatingDimensions.width,
				height: floatingDimensions.height
			}
		};
	};
	function isRTL(element) {
		return getComputedStyle$1(element).direction === "rtl";
	}
	var platform = {
		convertOffsetParentRelativeRectToViewportRelativeRect,
		getDocumentElement,
		getClippingRect,
		getOffsetParent,
		getElementRects,
		getClientRects,
		getDimensions,
		getScale,
		isElement,
		isRTL
	};
	function rectsAreEqual(a, b) {
		return a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
	}
	function observeMove(element, onMove, ancestorResize) {
		let io = null;
		let timeoutId;
		const root = getDocumentElement(element);
		function cleanup() {
			var _io;
			clearTimeout(timeoutId);
			(_io = io) == null || _io.disconnect();
			io = null;
		}
		function refresh(skip, threshold) {
			if (skip === void 0) skip = false;
			if (threshold === void 0) threshold = 1;
			cleanup();
			const elementRectForRootMargin = element.getBoundingClientRect();
			const { left, top, width, height } = elementRectForRootMargin;
			if (!skip) onMove();
			if (!width || !height) return;
			const insetTop = floor(top);
			const insetRight = floor(root.clientWidth - (left + width));
			const insetBottom = floor(root.clientHeight - (top + height));
			const insetLeft = floor(left);
			const options = {
				rootMargin: -insetTop + "px " + -insetRight + "px " + -insetBottom + "px " + -insetLeft + "px",
				threshold: clamp(0, threshold, 1) || 1
			};
			let isFirstUpdate = true;
			function handleObserve(entries) {
				const ratio = entries[0].intersectionRatio;
				if (!rectsAreEqual(elementRectForRootMargin, element.getBoundingClientRect())) return refresh();
				if (ratio !== threshold) {
					if (!isFirstUpdate) return refresh();
					if (!ratio) timeoutId = setTimeout(() => {
						refresh(false, 1e-7);
					}, 1e3);
					else refresh(false, ratio);
				}
				isFirstUpdate = false;
			}
			try {
				io = new IntersectionObserver(handleObserve, {
					...options,
					root: root.ownerDocument
				});
			} catch (_e) {
				io = new IntersectionObserver(handleObserve, options);
			}
			io.observe(element);
		}
		const win = getWindow(element);
		const handleResize = () => refresh(ancestorResize);
		win.addEventListener("resize", handleResize);
		refresh(true);
		return () => {
			win.removeEventListener("resize", handleResize);
			cleanup();
		};
	}
	function autoUpdate(reference, floating, update, options) {
		if (options === void 0) options = {};
		const { ancestorScroll = true, ancestorResize = true, elementResize = typeof ResizeObserver === "function", layoutShift = typeof IntersectionObserver === "function", animationFrame = false } = options;
		const referenceEl = unwrapElement(reference);
		const ancestors = ancestorScroll || ancestorResize ? [...referenceEl ? getOverflowAncestors(referenceEl) : [], ...floating ? getOverflowAncestors(floating) : []] : [];
		ancestors.forEach((ancestor) => {
			ancestorScroll && ancestor.addEventListener("scroll", update);
			ancestorResize && ancestor.addEventListener("resize", update);
		});
		const cleanupIo = referenceEl && layoutShift ? observeMove(referenceEl, update, ancestorResize) : null;
		let reobserveFrame = -1;
		let resizeObserver = null;
		let floatingWidth = -1;
		let floatingHeight = -1;
		let reobserveAfterReferenceResize = false;
		if (elementResize) {
			resizeObserver = new ResizeObserver((entries) => {
				let changed = false;
				let referenceResized = false;
				entries.forEach((_ref) => {
					let { target, contentRect } = _ref;
					if (target !== floating) {
						changed = true;
						referenceResized = true;
						return;
					}
					if (reobserveAfterReferenceResize) {
						reobserveAfterReferenceResize = false;
						changed = true;
					}
					const { width, height } = contentRect;
					if (width !== floatingWidth || height !== floatingHeight) changed = true;
					floatingWidth = width;
					floatingHeight = height;
				});
				if (!changed) return;
				if (resizeObserver && floating) {
					resizeObserver.unobserve(floating);
					cancelAnimationFrame(reobserveFrame);
					reobserveFrame = requestAnimationFrame(() => {
						var _resizeObserver;
						(_resizeObserver = resizeObserver) == null || _resizeObserver.observe(floating);
					});
					reobserveAfterReferenceResize = referenceResized;
				}
				update();
			});
			if (referenceEl && !animationFrame) resizeObserver.observe(referenceEl);
			if (floating) resizeObserver.observe(floating);
		}
		let frameId;
		let prevRefRect = null;
		let animationFrameStopped = false;
		if (animationFrame) frameLoop();
		function frameLoop() {
			const nextRefRect = getBoundingClientRect(reference);
			if (prevRefRect && !rectsAreEqual(prevRefRect, nextRefRect)) update();
			prevRefRect = nextRefRect;
			if (!animationFrameStopped) frameId = requestAnimationFrame(frameLoop);
		}
		update();
		return () => {
			var _resizeObserver2;
			ancestors.forEach((ancestor) => {
				ancestorScroll && ancestor.removeEventListener("scroll", update);
				ancestorResize && ancestor.removeEventListener("resize", update);
			});
			cleanupIo?.();
			(_resizeObserver2 = resizeObserver) == null || _resizeObserver2.disconnect();
			resizeObserver = null;
			if (animationFrame) {
				animationFrameStopped = true;
				cancelAnimationFrame(frameId);
			}
		};
	}
	var offset = offset$1;
	var shift = shift$1;
	var flip = flip$1;
	var size = size$1;
	var computePosition = (reference, floating, options) => {
		const cache = new Map();
		const mergedOptions = options != null ? options : {};
		const platformWithCache = {
			...platform,
			...mergedOptions.platform,
			_c: cache
		};
		return computePosition$1(reference, floating, {
			...mergedOptions,
			platform: platformWithCache
		});
	};
	function anchor(reference, floating, width) {
		const middleware = [
			offset(4),
			flip(),
			shift({ padding: 8 })
		];
		if (width) middleware.push(size({
			padding: 8,
			apply({ rects, availableWidth, elements }) {
				elements.floating.style.width = `${Math.min(width(rects.reference.width), availableWidth)}px`;
			}
		}));
		return autoUpdate(reference, floating, () => {
			computePosition(reference, floating, {
				strategy: "fixed",
				placement: "bottom-start",
				middleware
			}).then(({ x, y }) => {
				Object.assign(floating.style, {
					left: `${x}px`,
					top: `${y}px`
				});
			});
		});
	}
	var months = [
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
		"Dec"
	];
	var format$1 = (date) => `${String(date.getDate()).padStart(2, "0")}/${String(date.getMonth() + 1).padStart(2, "0")}/${date.getFullYear()}`;
	function parse$1(value) {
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
			return y >= 1900 && y <= 2100 && !Number.isNaN(result.getTime()) ? result : null;
		}
		let day, month, year;
		const compact = text.match(/^(\d{2})(\d{2})(\d{4})$/);
		const numeric = text.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{2}|\d{4})$/);
		const named = text.match(/^(\d{1,2})[\s./-]*([a-z]+)(?:[\s,./-]+(\d{2}|\d{4}))?$/);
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
		if (year < 100) year += year < 50 ? 2e3 : 1900;
		const result = new Date(year, month, day);
		return year >= 1900 && year <= 2100 && result.getFullYear() === year && result.getMonth() === month && result.getDate() === day ? result : null;
	}
	function setInvalid(input, invalid) {
		input.classList.toggle("invalid", invalid);
		if (invalid) input.setAttribute("aria-invalid", "true");
		else input.removeAttribute("aria-invalid");
	}
	function installDates() {
		const popup = document.createElement("div");
		popup.className = "impex-calendar-popup";
		popup.hidden = true;
		document.body.append(popup);
		let active = null;
		let cleanup;
		const close = () => {
			popup.hidden = true;
			active = null;
			cleanup?.();
			cleanup = void 0;
		};
		const setDate = (date) => {
			if (!active || active.disabled || active.readOnly) return;
			const input = active;
			input.value = format$1(date);
			setInvalid(input, false);
			close();
			input.dispatchEvent(new Event("input", { bubbles: true }));
			input.dispatchEvent(new Event("change", { bubbles: true }));
		};
		const render = (view) => {
			const year = view.getFullYear(), month = view.getMonth();
			popup.replaceChildren();
			const header = document.createElement("div");
			header.className = "impex-cal-header";
			for (const [label, action, delta] of [
				[
					"«",
					"prev-year",
					-12
				],
				[
					"‹",
					"prev-month",
					-1
				],
				[
					"›",
					"next-month",
					1
				],
				[
					"»",
					"next-year",
					12
				]
			]) {
				const button = document.createElement("button");
				button.type = "button";
				button.className = "impex-cal-nav";
				button.dataset.action = action;
				button.textContent = label;
				button.setAttribute("aria-label", action.replace("-", " "));
				button.addEventListener("click", () => render(new Date(year, month + delta, 1)));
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
			for (const day of [
				"Su",
				"Mo",
				"Tu",
				"We",
				"Th",
				"Fr",
				"Sa"
			]) {
				const label = document.createElement("span");
				label.textContent = day;
				grid.append(label);
			}
			const first = new Date(year, month, 1).getDay();
			const count = Math.ceil((first + new Date(year, month + 1, 0).getDate()) / 7) * 7;
			const selectedFormatted = active?.value ? format$1(parse$1(active.value) ?? new Date(1900, 0, 1)) : "";
			for (let i = 0; i < count; i++) {
				const date = new Date(year, month, i - first + 1), button = document.createElement("button");
				button.type = "button";
				button.className = "impex-cal-day";
				button.textContent = String(date.getDate());
				button.dataset.date = format$1(date);
				button.setAttribute("aria-label", format$1(date));
				if (date.getMonth() !== month) button.classList.add("other-month");
				if (format$1(date) === format$1(new Date())) button.classList.add("today");
				if (active && format$1(date) === selectedFormatted) button.classList.add("selected");
				button.addEventListener("click", () => setDate(date));
				grid.append(button);
			}
			const shortcuts = document.createElement("div");
			shortcuts.className = "impex-quick-btns";
			for (const [label, delta] of [["Today", 0], ["Yesterday", -1]]) {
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
		const show = (input, button) => {
			if (input.disabled || input.readOnly) return;
			if (active === input && !popup.hidden) {
				close();
				return;
			}
			close();
			active = input;
			popup.hidden = false;
			render(parse$1(input.value) ?? new Date());
			cleanup = anchor(button, popup);
		};
		const outside = (event) => {
			const target = event.target;
			if (active && !popup.contains(target) && target !== active && !(target instanceof Element && target.closest(".impex-date-btn"))) close();
		};
		document.addEventListener("pointerdown", outside);
		document.addEventListener("focusin", outside);
		document.addEventListener("keydown", (event) => {
			if (event.key === "Escape") close();
		});
		const controls = new WeakSet();
		const scan = () => {
			document.querySelectorAll("input").forEach((input) => {
				if (controls.has(input) || !["text", "date"].includes(input.type)) return;
				if (!/date/i.test(`${input.id} ${input.name} ${input.placeholder}`) && !input.classList.contains("hasDatepicker") && !input.getAttribute("onblur")?.includes("IsValidDate")) return;
				if (input.type === "date") return;
				controls.add(input);
				input.classList.add("impex-date-input");
				input.removeAttribute("maxlength");
				if (!input.title) input.title = "DD/MM/YYYY. Also accepts “18 dec”, “today” or “-1”; ↑ ↓ change the day.";
				const wrapper = document.createElement("span");
				wrapper.className = "impex-date-wrapper";
				input.before(wrapper);
				wrapper.append(input);
				const button = document.createElement("button");
				button.type = "button";
				button.className = "impex-date-btn";
				button.append(icon("M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM3 10h18M8 3v4M16 3v4"));
				button.setAttribute("aria-label", "Open calendar");
				wrapper.append(button);
				const sync = () => {
					button.disabled = input.disabled || input.readOnly;
					if (button.disabled && active === input) close();
				};
				new MutationObserver(sync).observe(input, {
					attributes: true,
					attributeFilter: ["disabled", "readonly"]
				});
				sync();
				button.addEventListener("click", () => show(input, button));
				const keyFilter = input.getAttribute("onkeypress") ?? "";
				if (/\b(?:isNumberDateKey|EnterDate)\s*\(/i.test(keyFilter)) input.addEventListener("keypress", (event) => {
					if (/^[a-z+ -]$/i.test(event.key)) event.stopImmediatePropagation();
				}, true);
				const normalize = () => {
					if (!input.value.trim()) {
						setInvalid(input, false);
						return;
					}
					if (input.readOnly || input.disabled) return;
					const date = parse$1(input.value);
					if (date) {
						input.value = format$1(date);
						setInvalid(input, false);
					} else setInvalid(input, true);
				};
				input.addEventListener("change", normalize, true);
				input.addEventListener("blur", normalize, true);
				input.addEventListener("keydown", (event) => {
					if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
					if (input.disabled || input.readOnly) return;
					const date = parse$1(input.value) ?? new Date();
					date.setDate(date.getDate() + (event.key === "ArrowUp" ? 1 : -1));
					input.value = format$1(date);
					input.dispatchEvent(new Event("input", { bubbles: true }));
					input.dispatchEvent(new Event("change", { bubbles: true }));
					event.preventDefault();
				});
			});
			if (active && !active.isConnected) close();
		};
		watchDom("input", scan);
	}
	var n;
	var t;
	var i;
	var f$1;
	var u;
	var o$1;
	var e;
	var l;
	var c;
	var a$1;
	var h = Symbol.for("pv");
	var p = {};
	var y = [];
	var v = /^m(i|n|o|s|text|space)$/;
	var w = Array.isArray;
	var d = y.slice;
	var _ = Object.assign;
	function g(n) {
		n && n.parentNode && n.remove();
	}
	function m(r, i, f, u, o) {
		var e = {
			type: r,
			props: i,
			key: f,
			ref: u,
			__k: null,
			__: null,
			__b: 0,
			__e: null,
			__c: null,
			constructor: h,
			__v: o || ++t,
			__i: -1,
			__u: 0
		};
		return !o && n.vnode && n.vnode(e), e;
	}
	function $(n) {
		return n.children;
	}
	function x(n, t) {
		this.props = n, this.context = t, this.__g = 0;
	}
	function S(n, t) {
		if (null != t) {
			for (var r; t < n.__k.length; t++) if ((r = n.__k[t]) && r.__e) return r.__e;
			if ("function" != typeof n.type || n.props.__P) return null;
		}
		return n.__ && S(n.__, n.__i + 1);
	}
	function C(t) {
		(8 & t.__g || (t.__g |= 8, i.push(t), u++)) && f$1 == n.debounceRendering || ((f$1 = n.debounceRendering) || queueMicrotask)(j);
	}
	function j() {
		try {
			for (var t, r, e, l, c, a, s, p = 1; i.length;) if (n.__k && n.__k(), i.length > p && i.sort(o$1), t = i.shift(), p = i.length, t && 8 & t.__g && (c = t.__P) && (l = (r = t.__v).__e, a = [], s = [], (e = _({ constructor: h }, r)).__v = r.__v + 1, n.vnode && n.vnode(e), N(c, e, r, t.__n, c.namespaceURI, 32 & r.__u ? [l] : null, a, l || S(r), 32 & r.__u, s), e.__v = r.__v, e.__.__k[e.__i] = e, B(a, e, s), r.__ = r.__e = null, e.__e != l)) for (; (e = e.__) && e.__c && !e.props.__P;) e.__e = null, e.__k.some(function(n) {
				return n && (e.__e = n.__e);
			});
		} finally {
			(u = i.length) && (f$1 || queueMicrotask)(j);
		}
	}
	function L(n, t, r, i, f, u, o, e, l, c, a) {
		var s, h, v, d, _, g, k, b = i.__k || y;
		for (w(t) || (t = [t]), l = H(r, t, b, l, g = t.length), s = 0; s < g; s++) null != (v = r.__k[s]) && (h = ~v.__i && b[v.__i] || p, v.__i = s, k = N(n, v, h, f, u, o, e, l, c, a), d = v.__e, (h.ref != v.ref || 8 & h.__u) && (h.ref && E(h.ref, null, v, h), v.ref && a.push(v.ref, v.__c || d, v)), _ = _ || d, !(4 & v.__u) || v.__v && l && l == h.__e && "function" == typeof v.type ? "function" == typeof v.type && void 0 !== k ? l = k : d && (l = d.nextSibling) : l = I(v, l, n, !h.__v), h.__ && (h.__ = h.__e = null), v.__u &= -21);
		return r.__e = _, l;
	}
	function H(n, t, r, i, f) {
		var u, o, e, l, c, a, s, p, y, v = r.length, d = v, _ = 0, g = 0, k = n.__k = Array(f);
		for (u = 0; u < f; u++) null != (o = t[u]) && "boolean" != typeof o && "function" != typeof o ? ("object" != typeof o || o.constructor === String ? o = k[u] = m(null, o) : w(o) ? o = k[u] = m($, { children: o }) : o.constructor === h && o.__b ? o = k[u] = m(o.type, o.props, o.key, o.ref, o.__v) : k[u] = o, l = u + _, o.__ = n, o.__b = n.__b + 1, e = null, ~(c = o.__i = A(o, r, l, d)) && (d--, (e = r[c]) && (e.__u |= 2)), e && e.__v ? (o.__u |= 16, c == l - 1 ? _-- : c == l + 1 ? _++ : c != l && (c > l ? _-- : _++, g = 1)) : (~c || (f > v ? _-- : f < v && _++), "function" != typeof o.type && (o.__u |= 4))) : k[u] = null;
		if (g) {
			for (a = [], s = [], u = 0; u < f; u++) if ((o = k[u]) && 16 & o.__u) {
				for (_ = 0, p = a.length; _ < p;) a[y = _ + p >> 1] < o.__i ? _ = y + 1 : p = y;
				a[_] = o.__i, s[u] = _ + 1;
			}
			for (_ = a.length; u--;) s[u] && (s[u] == _ ? _-- : k[u].__u |= 4);
		}
		if (d) for (u = 0; u < v; u++) !(e = r[u]) || 2 & e.__u || (e.__e == i && (i = S(e)), F(e, e));
		return i;
	}
	function I(n, t, r, i) {
		var f, u, o, e, l;
		if ("function" == typeof n.type) {
			if (n.props.__P) return t;
			if (f = n.__k) for (u = 0; u < f.length; u++) (o = f[u]) && (o.__ = n, t = I(o, t, r, !1));
			return t;
		}
		for (t && !t.parentNode && (t = S(n)) && !t.parentNode && (t = null), e = n.__e, l = t; l && 8 == l.nodeType;) l = l.nextSibling;
		for (e != l && (!i && r.moveBefore && e.parentNode ? r.moveBefore(e, t) : r.insertBefore(e, t || null)), t = e; (t = t && t.nextSibling) && 8 == t.nodeType && !t.data.startsWith("$s"););
		return t;
	}
	function A(n, t, r, i) {
		var f, u = n.key, o = n.type, e = t[r], l = e && !(2 & e.__u);
		if (null === e && null == u || l && u == e.key && o == e.type) return r;
		if (i > (l ? 1 : 0)) {
			for (f = r - 1; f >= 0; f--) if ((e = t[f]) && !(2 & e.__u) && u == e.key && o == e.type) return f;
			for (f = r + 1; f < t.length; f++) if ((e = t[f]) && !(2 & e.__u) && u == e.key && o == e.type) return f;
		}
		return -1;
	}
	function O(n, t, r) {
		r ??= "", "-" == t[0] ? n.setProperty(t, r) : n[t] = r;
	}
	function P(n, t, r, i, f) {
		var u, o;
		if ("style" == t) if ("string" == typeof r) n.style.cssText = r;
		else {
			if ("string" == typeof i && (n.style.cssText = i = ""), i) for (t in i) r && t in r || O(n.style, t);
			if (r) for (t in r) i && r[t] === i[t] || O(n.style, t, r[t]);
		}
		else if ("o" == t[0] && "n" == t[1]) "function" != typeof r && (r = null), (n.__e || (n.__e = {}))[t] = r, r && "function" == typeof i || (o = a$1[t] || (a$1[t] = T(t)), (n.__a || (n.__a = {}))[t] = c, u = t != (t = t.replace(l, "$1")), (t = t.slice(2))[0] < "a" && (t = t.toLowerCase()), r ? n.addEventListener(t, o, u) : n.removeEventListener(t, o, u));
		else {
			if ("http://www.w3.org/2000/svg" == f) t = t.replace(/xlink(H|:h)/, "h").replace(/sName$/, "s");
			else if ("width" != t && "height" != t && "href" != t && "list" != t && "form" != t && "tabIndex" != t && "download" != t && "rowSpan" != t && "colSpan" != t && "role" != t && "popover" != t && t in n) try {
				n[t] = null == r ? "" : r;
				return;
			} catch (n) {}
			if ("function" == typeof r) return;
			null == r || !1 === r && "-" != t[4] ? n.removeAttribute(t) : n.setAttribute(t, "popover" == t && 1 == r ? "" : r);
		}
	}
	function T(t) {
		return function(r) {
			var i = this.__e;
			if (i) {
				if (i = i[t], null == r[e]) r[e] = c++;
				else if (r[e] < this.__a[t]) return;
				return i(n.event ? n.event(r) : r);
			}
		};
	}
	function N(t, r, i, f, u, o, e, l, c, a) {
		var s, p, v, w, d, k, b, m, M, C, j, H, I, q, A, O, P, T, N = r.type;
		if (r.constructor !== h) return null;
		128 & i.__u && (c = 32 & i.__u, s = i.__c.__z) && (r.__u |= c, p = o = [], 8 == s.nodeType ? l = V(s, o) : o.push(s), l = o[0] || l), (s = n.__b) && s(r);
		n: if ("function" == typeof N) {
			v = e.length;
			try {
				if (m = r.props, M = (s = N.prototype) && s.render, C = (s = N.contextType) && f[s.__c], j = s ? C ? C.props.value : s.__ : f, (w = i.__c) ? (r.__c = w, 2 & w.__g && (w.__g |= 1)) : (M ? r.__c = w = new N(m, j) : (r.__c = w = new x(m, j), w.constructor = N, w.render = G), C && C.sub(w), w.state || (w.state = {}), w.__n = f, w.__g |= 8, w.__h = [], w.__k = []), M && (w.__s || (w.__s = w.state), N.getDerivedStateFromProps && (w.__s == w.state && (w.__s = _({}, w.__s)), _(w.__s, N.getDerivedStateFromProps(m, w.__s)))), d = w.props, k = w.state, w.__v = r, i.__c) {
					if (m !== d && M && !N.getDerivedStateFromProps && w.componentWillReceiveProps && w.componentWillReceiveProps(m, j), r.__v == i.__v && !(8 & w.__g) || !(4 & w.__g) && w.shouldComponentUpdate && !1 === w.shouldComponentUpdate(m, w.__s, j)) {
						r.__v != i.__v && (w.props = m, w.state = w.__s, w.__g &= -9), r.__e = i.__e, r.__k = i.__k, r.__k.some(function(n) {
							n && (n.__ = r);
						}), y.push.apply(w.__h, w.__k), w.__k = [], w.__h.length && e.push(w), l = S(i);
						break n;
					}
					w.componentWillUpdate && w.componentWillUpdate(m, w.__s, j), M && w.componentDidUpdate && w.__h.push(function() {
						w.componentDidUpdate(d, k, b);
					});
				} else M && !N.getDerivedStateFromProps && w.componentWillMount && w.componentWillMount(), M && w.componentDidMount && w.__h.push(w.componentDidMount);
				w.context = j, w.props = m, w.__P = t, w.__g &= -5, H = n.__r, I = M ? 1 : 25;
				do
					w.__g &= -9, H && H(r), s = w.render(w.props, w.state = w.__s, w.context);
				while (8 & w.__g && --I);
				M && (y.push.apply(w.__h, w.__k), w.__k = []), w.state = w.__s, w.getChildContext && (f = _({}, f, w.getChildContext())), M && i.__c && w.getSnapshotBeforeUpdate && (b = w.getSnapshotBeforeUpdate(d, k)), q = s && s.type === $ && null == s.key ? s.props.children : s, m.__P && (s = l, u = (t = m.__P).namespaceURI, c = o = null, i.props && i.props.__P != t && (i.__k.some(function(n) {
					n && F(n, n);
				}), i.__k = null), l = i.__k && S(i, 0)), l = L(t, q, r, i, f, u, o, e, l, c, a), m.__P && (r.__e = null, l = s), r.__u &= -161, p && p.some(g), w.__h.length && e.push(w), 1 & w.__g && (w.__g &= -4);
			} catch (t) {
				if (e.length = v, r.__v = null, c || o) if (t && t.then) {
					if (r.__u |= 128 | c, o) {
						for (~(P = o.indexOf(l || void 0)) || (P = o.length); (T = o[P - 1]) && 8 == T.nodeType;) P--;
						for (; P < o.length; P++) if (T = o[P]) if (o[P] = null, A) {
							if (T == O) break;
						} else {
							if (8 != T.nodeType) break;
							T.data.startsWith("$s") && (O = V(A = T));
						}
					}
					if (!A) {
						for (; l && 8 == l.nodeType && l.nextSibling;) l = l.nextSibling;
						A = l;
					}
					(s = V(A = r.__c.__z || (r.__c.__z = A))) ? (r.__e = A, l = s) : r.__e = l, l = l && l.nextSibling;
				} else o && o.some(g);
				else r.__e = i.__e;
				r.__k || (r.__k = i.__k || []), r.__k.some(function(n) {
					n && (n.__ = r);
				}), t && t.then || z(r), (s = i.__c) && s.__v != r && ((r.__c = s).__v = r), n.__e(t, r, i);
			}
		} else l = r.__e = D(i.__e, r, i, f, u, o, e, c, a, t);
		return (s = n.diffed) && s(r), l;
	}
	function V(n, t) {
		if (n && 8 == n.nodeType && n.data.startsWith("$s")) for (var r = 1; n = n.nextSibling;) {
			if (8 == n.nodeType) {
				if (n.data.startsWith("$s")) r++;
				else if (n.data.startsWith("/$s") && !--r) return n;
			}
			t && t.push(n);
		}
	}
	function z(n) {
		n && (n.__c && (n.__c.__g |= 4), n.__k && n.__k.some(z));
	}
	function B(t, r, i) {
		for (var f = 0; f < i.length;) E(i[f++], i[f++], i[f++]);
		n.__c && n.__c(r, t), t.some(function(r) {
			try {
				t = r.__h, r.__h = [], t.some(function(n) {
					n.call(r);
				});
			} catch (t) {
				n.__e(t, r.__v);
			}
		});
	}
	function D(t, r, i, f, u, o, e, l, c, a) {
		var s, h, y, w, _, k, b, m, M = i.props || p, $ = r.props, x = r.type;
		if ("svg" == x ? u = "http://www.w3.org/2000/svg" : "math" == x ? u = "http://www.w3.org/1998/Math/MathML" : u || (u = "http://www.w3.org/1999/xhtml"), o) {
			for (s = 0; s < o.length; s++) if ((_ = o[s]) && (x ? _.localName == x : 3 == _.nodeType)) {
				t = _, o[s] = null;
				break;
			}
		}
		if (!t) {
			if (m = a.ownerDocument || document, !x) return m.createTextNode($);
			t = m.createElementNS(u, x, $.is ? $ : a), l && (n.__m && n.__m(r, o), l = !1), o = null;
		}
		if (x) {
			if (a = "template" == x && t.content || t, o = "textarea" == x && null != $.defaultValue ? null : o && d.call(a.childNodes), !l && o) for (M = {}, s = 0; s < t.attributes.length; s++) M[(_ = t.attributes[s]).name] = _.value;
			for (s in M) _ = M[s], "dangerouslySetInnerHTML" == s ? y = _ : "children" == s || s in $ || "value" == s && "defaultValue" in $ || "checked" == s && "defaultChecked" in $ || P(t, s, null, _, u);
			for (s in $) _ = $[s], "children" == s ? w = _ : "dangerouslySetInnerHTML" == s ? h = _ : "value" == s ? k = _ : "checked" == s ? b = _ : l && "function" != typeof _ || M[s] === _ || P(t, s, _, M[s], u);
			h ? (l || y && (h.__html == y.__html || h.__html == t.innerHTML) || (t.innerHTML = h.__html), r.__k = []) : (y && (t.textContent = ""), ("foreignObject" == x || "http://www.w3.org/1998/Math/MathML" == u && v.test(x)) && (u = "http://www.w3.org/1999/xhtml"), L(a, w, r, i, f, u, o, e, o ? o[0] : i.__k && S(i, 0), l, c), o && o.some(g)), l && "textarea" != x || (s = "value", "progress" == x && null == k ? t.removeAttribute(s) : null == k || k === t[s] && ("progress" != x || k) || P(t, s, k, M[s], u), s = "checked", null != b && b != t[s] && P(t, s, b, M[s], u));
		} else M === $ || l && t.data == $ || (t.data = $);
		return t;
	}
	function E(t, r, i, f) {
		try {
			"function" == typeof t ? r ? r.__x = t(r) || 1 : f && (f = f.__c || f.__e) && (r = f.__x) && (f.__x = null, "function" == typeof r ? r() : t(null)) : t.current = r;
		} catch (t) {
			n.__e(t, i);
		}
	}
	function F(t, r, i) {
		var f, u, o, e;
		if (n.unmount && n.unmount(t), !(f = t.ref) || f.current && f.current != t.__e || E(f, null, r, t), f = t.__c) {
			if (f.componentWillUnmount) try {
				f.componentWillUnmount();
			} catch (t) {
				n.__e(t, r);
			}
			f.__P = f.__n = null;
		}
		if (f = t.__k) for (e = 0; e < f.length; e++) f[e] && F(f[e], r, "function" != typeof t.type || i && !t.props.__P);
		i || ((f = t.__c) && (f = f.__z) && (u = V(f, o = [])) && (f == t.__e && o.some(g), g(u), g(f)), g(t.__e)), t.__e = t.__c = t.__ = null;
	}
	function G(n, t, r) {
		return this.constructor(n, r);
	}
	function J(t, r) {
		var i, f, u, o;
		n.__ && n.__(t, r), 9 == r.nodeType && (r = r.documentElement), f = (i = t && 32 & t.__u) ? null : r.__k, r.__k = m($, { children: [t] }), u = [], o = [], N(r, r.__k, f || p, p, r.namespaceURI, f ? null : r.firstChild ? d.call(r.childNodes) : null, u, f ? f.__e : r.firstChild, i, o), B(u, r.__k, o), r.__k.props.children = null;
	}
	n = { __e: function(n, t, r, i) {
		for (var f, o, e; t = t.__;) if ((f = t.__c) && (t = f.__v) && !(1 & f.__g)) {
			f.__g |= 4;
			try {
				if ((e = (o = f.constructor) && o.getDerivedStateFromError) && f.setState(o.getDerivedStateFromError(n)), f.componentDidCatch && (f.componentDidCatch(n, i || {}), e = 1), e && 8 & f.__g) return void (f.__g |= 2);
			} catch (t) {
				n = t;
			}
		}
		throw u = 0, n;
	} }, t = 0, x.prototype.setState = function(n, t) {
		var r = this.__s;
		r && r != this.state || (r = this.__s = _({}, this.state)), "function" == typeof n && (n = n(_({}, r), this.props)), n && (_(r, n), this.__v && (t && this.__k.push(t), C(this)));
	}, x.prototype.forceUpdate = function(n) {
		this.__v && (this.__g |= 4, n && this.__h.push(n), C(this));
	}, x.prototype.render = $, i = [], u = 0, o$1 = function(n, t) {
		return n.__v.__b - t.__v.__b;
	}, e = Symbol(), l = /(PointerCapture)$|Capture$/i, c = 0, a$1 = {};
	function parseDbkRows(value) {
		if (!Array.isArray(value)) throw new Error("Unexpected DBK response");
		return value.map((row) => {
			if (!row || typeof row !== "object" || !("ActualDBK_SERNo" in row) || typeof row.ActualDBK_SERNo !== "string" || !row.ActualDBK_SERNo.trim()) throw new Error("Unexpected DBK row");
			const item = row;
			return {
				code: row.ActualDBK_SERNo.trim(),
				description: String(item.ActualDBK_Desc ?? ""),
				rate: String(item.ActualDBKRate ?? "")
			};
		});
	}
	function filterDbk(rows, query) {
		const term = query.trim().toLowerCase();
		return rows.filter((row) => `${row.code} ${row.description}`.toLowerCase().includes(term));
	}
	async function lookupDbk(ritc, post) {
		if (!/^\d{8}$/.test(ritc)) throw new Error("Enter an 8-digit RITC number");
		return parseDbkRows(await post("https://impexcube.in/DutyStructureExport/FillDBK", JSON.stringify({
			RITC: ritc,
			Country: "null",
			Mode: "DBK"
		})));
	}
	var f = Symbol.for("pv");
	var o = 0;
	function a(t, e, n$1, u, a, i) {
		e || (e = {});
		var c, l, p = e;
		if ("ref" in p && "function" != typeof t) for (l in p = {}, e) "ref" == l ? c = e[l] : p[l] = e[l];
		var s = {
			type: t,
			props: p,
			key: n$1,
			ref: c,
			__k: null,
			__: null,
			__b: 0,
			__e: null,
			__c: null,
			constructor: f,
			__v: --o,
			__i: -1,
			__u: 0
		};
		return (a || i) && (s.__source = a, s.__self = i), n.vnode && n.vnode(s), s;
	}
	var cache = new Map();
	var attached = new Map();
	var dbkSelector = "input[id$=\"tbProduct_TabPanel1_txtDBKSchNo\"]";
	var ritcSelector = "input[id$=\"tbProduct_TabPanel1_txtRitccode\"]";
	function post(url, body) {
		return new Promise((resolve, reject) => GM_xmlhttpRequest({
			method: "POST",
			url,
			data: body,
			timeout: 15e3,
			headers: { "Content-Type": "application/json; charset=utf-8" },
			onload: (response) => {
				try {
					if (response.status < 200 || response.status >= 300) throw new Error("Request failed");
					resolve(JSON.parse(response.responseText));
				} catch (error) {
					reject(error);
				}
			},
			onerror: () => reject(new Error("Network error")),
			ontimeout: () => reject(new Error("Request timed out"))
		}));
	}
	function attach(input) {
		if (attached.has(input)) return;
		const host = document.createElement("div");
		host.className = "bic-dbk-popup";
		host.hidden = true;
		host.id = uid("bic-dbk");
		document.body.append(host);
		input.setAttribute("aria-autocomplete", "list");
		input.setAttribute("aria-controls", host.id);
		input.setAttribute("aria-expanded", "false");
		let rows = [];
		let active = -1;
		let currentRitc = "";
		let state = "";
		let request = 0;
		let cleanup;
		let nativeDisposed = false;
		let selecting = false;
		let typed = false;
		const query = () => typed ? input.value.trim() : "";
		const shown = () => filterDbk(rows, query());
		const marked = (text) => (element) => {
			if (element) highlight(element, text, query());
		};
		let blurTimer;
		const getRitc = () => document.querySelector(ritcSelector)?.value.trim() ?? "";
		function close() {
			clearTimeout(blurTimer);
			blurTimer = void 0;
			host.hidden = true;
			input.setAttribute("aria-expanded", "false");
			input.removeAttribute("aria-activedescendant");
			cleanup?.();
			cleanup = void 0;
		}
		function select(row) {
			if (input.disabled || input.readOnly || getRitc() !== currentRitc) return close();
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
			J(a("div", {
				class: "bic-dbk-list",
				role: "listbox",
				"aria-label": "DBK schemes",
				children: state ? a("div", {
					class: "bic-dbk-message",
					role: "status",
					children: state
				}) : visible.length === 0 ? a("div", {
					class: "bic-dbk-message",
					role: "status",
					children: "No matching DBK schemes"
				}) : [a("div", {
					class: "bic-dbk-head",
					role: "presentation",
					children: [a("span", { children: [
						visible.length,
						" scheme",
						visible.length === 1 ? "" : "s",
						" · RITC",
						" ",
						currentRitc
					] }), a("span", { children: "↑↓ Enter" })]
				}, "head"), ...visible.map((row, index) => a("div", {
					id: `${host.id}-${index}`,
					role: "option",
					tabIndex: -1,
					"aria-selected": active === index,
					"aria-current": row.code === input.value.trim() || void 0,
					class: `bic-dbk-option ${active === index ? "is-active" : ""}`,
					onMouseDown: (event) => {
						event.preventDefault();
						select(row);
					},
					children: [
						a("span", {
							class: "bic-dbk-code",
							ref: marked(row.code)
						}),
						a("span", {
							class: "bic-dbk-description",
							ref: marked(row.description)
						}),
						a("span", {
							class: "bic-dbk-rate",
							children: row.rate ? `${row.rate}%` : ""
						})
					]
				}, row.code))]
			}), host);
			if (active >= 0 && visible[active]) input.setAttribute("aria-activedescendant", `${host.id}-${active}`);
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
				if (serial !== request || getRitc() !== ritc || !input.isConnected) return;
				cache.set(ritc, {
					rows: found,
					expires: Date.now() + 3e5
				});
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
			blurTimer = void 0;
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
			refresh();
		}
		input.addEventListener("focus", open);
		input.addEventListener("input", () => {
			if (selecting) return;
			const closed = host.hidden;
			if (closed) open();
			typed = true;
			if (closed) draw();
			else if (getRitc() !== currentRitc) refresh();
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
				active = Math.max(0, Math.min(visible.length - 1, active + (event.key === "ArrowDown" ? 1 : -1)));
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
		const outside = (event) => {
			if (event.target !== input && !host.contains(event.target)) close();
		};
		const ritcChanged = (event) => {
			if (event.target instanceof Element && event.target.matches(ritcSelector) && !host.hidden) refresh();
		};
		document.addEventListener("pointerdown", outside);
		document.addEventListener("input", ritcChanged);
		document.addEventListener("change", ritcChanged);
		attached.set(input, () => {
			clearTimeout(blurTimer);
			request++;
			close();
			J(null, host);
			host.remove();
			document.removeEventListener("pointerdown", outside);
			document.removeEventListener("input", ritcChanged);
			document.removeEventListener("change", ritcChanged);
		});
	}
	function installDbk() {
		watchDom(dbkSelector, () => {
			for (const [input, dispose] of attached) if (!input.isConnected) {
				dispose();
				attached.delete(input);
			}
			document.querySelectorAll(dbkSelector).forEach(attach);
		});
	}
	function score(text, query) {
		text = text.toLocaleLowerCase();
		if (!query) return 1;
		if (text === query) return 100;
		if (text.startsWith(query)) return 80;
		if (text.includes(query)) return 60;
		let position = -1;
		for (const char of query) {
			position = text.indexOf(char, position + 1);
			if (position < 0) return 0;
		}
		return 10;
	}
	function enhance(select) {
		const previousTabIndex = select.getAttribute("tabindex");
		const previousAriaHidden = select.getAttribute("aria-hidden");
		const wrapper = document.createElement("span");
		wrapper.className = "bd-wrapper";
		wrapper.style.width = select.style.width || "";
		const trigger = document.createElement("button");
		trigger.type = "button";
		trigger.className = "bd-trigger";
		trigger.setAttribute("aria-haspopup", "listbox");
		trigger.setAttribute("aria-expanded", "false");
		select.before(wrapper);
		wrapper.append(select, trigger);
		select.classList.add("bd-enhanced");
		select.tabIndex = -1;
		select.setAttribute("aria-hidden", "true");
		const popup = document.createElement("div");
		popup.className = "bd-dropdown";
		popup.hidden = true;
		const search = document.createElement("input");
		search.type = "text";
		search.className = "bd-search";
		search.placeholder = "Type to search...";
		search.setAttribute("aria-label", "Search options");
		search.setAttribute("role", "combobox");
		search.setAttribute("aria-expanded", "true");
		search.setAttribute("aria-autocomplete", "list");
		const list = document.createElement("div");
		list.className = "bd-options";
		list.setAttribute("role", "listbox");
		list.id = uid("bic-options");
		search.setAttribute("aria-controls", list.id);
		popup.append(search, list);
		document.body.append(popup);
		let options = [];
		let visible = [];
		let active = -1;
		let cleanup;
		let open = false;
		const sync = () => {
			options = Array.from(select.options, (element) => ({
				element,
				value: element.value,
				text: element.textContent?.trim() ?? "",
				disabled: element.disabled || element.parentElement?.tagName === "OPTGROUP" && element.parentElement.disabled
			}));
			trigger.textContent = select.selectedOptions[0]?.textContent?.trim() || "--Choose--";
			trigger.title = trigger.textContent;
			const label = select.getAttribute("aria-labelledby")?.split(/\s+/).map((id) => document.getElementById(id)?.textContent?.trim()).filter(Boolean).join(" ") || select.getAttribute("aria-label")?.trim() || [...select.labels].map((item) => item.textContent?.trim()).filter(Boolean).join(" ");
			if (label) trigger.setAttribute("aria-label", `${label}: ${trigger.textContent}`);
			else trigger.removeAttribute("aria-label");
			trigger.disabled = select.matches(":disabled");
			wrapper.hidden = select.hidden || select.style.display === "none";
			wrapper.style.width = select.style.width || "";
			wrapper.classList.toggle("bd-sized", !!select.style.width);
			trigger.style.font = getComputedStyle(select).font;
			if (trigger.disabled && open) close(false);
		};
		const draw = () => {
			const query = search.value.trim().toLocaleLowerCase();
			visible = options.map((option, index) => ({
				option,
				index,
				rank: Math.max(score(option.text, query), score(option.value, query))
			})).filter((item) => item.rank > 0).sort((a, b) => b.rank - a.rank || a.index - b.index).map((item) => item.option);
			if (active < 0 || active >= visible.length || visible[active]?.disabled) active = visible.findIndex((item) => !item.disabled);
			list.replaceChildren();
			if (!visible.length) {
				const empty = document.createElement("div");
				empty.className = "bd-option";
				empty.setAttribute("role", "status");
				empty.textContent = "No matches found";
				list.append(empty);
				return;
			}
			visible.forEach((item, index) => {
				const row = document.createElement("div");
				row.className = `bd-option${index === active ? " bd-highlighted" : ""}`;
				row.id = `${list.id}-${index}`;
				row.setAttribute("role", "option");
				row.setAttribute("aria-selected", String(item.element.selected));
				row.setAttribute("aria-disabled", String(item.disabled));
				const text = document.createElement("span");
				highlight(text, item.text, query);
				row.append(text);
				if (item.value && item.value !== item.text && item.value.length <= 15) {
					const code = document.createElement("small");
					highlight(code, item.value, query);
					row.append(code);
				}
				row.addEventListener("mousedown", (event) => {
					event.preventDefault();
					choose(item);
				});
				list.append(row);
			});
			if (active >= 0) search.setAttribute("aria-activedescendant", `${list.id}-${active}`);
			else search.removeAttribute("aria-activedescendant");
		};
		const close = (focus) => {
			if (!open) return;
			open = false;
			popup.hidden = true;
			trigger.setAttribute("aria-expanded", "false");
			cleanup?.();
			cleanup = void 0;
			document.removeEventListener("pointerdown", outside);
			if (focus && trigger.isConnected && !trigger.disabled) trigger.focus();
		};
		const choose = (item) => {
			if (select.disabled || item.disabled || !item.element.isConnected) return;
			const changed = !item.element.selected;
			item.element.selected = true;
			close(true);
			sync();
			if (changed) {
				select.dispatchEvent(new Event("input", { bubbles: true }));
				select.dispatchEvent(new Event("change", { bubbles: true }));
			}
		};
		const show = () => {
			sync();
			if (select.disabled) return;
			open = true;
			popup.hidden = false;
			trigger.setAttribute("aria-expanded", "true");
			search.value = "";
			active = options.findIndex((option) => option.element.selected && !option.disabled);
			draw();
			document.addEventListener("pointerdown", outside);
			cleanup = anchor(trigger, popup, (width) => Math.min(Math.max(width, 180), 360));
			search.focus();
			list.children[active]?.scrollIntoView({ block: "nearest" });
		};
		trigger.addEventListener("click", () => open ? close(true) : show());
		trigger.addEventListener("keydown", (event) => {
			if (event.key === "ArrowDown" || event.key === "ArrowUp") {
				event.preventDefault();
				if (!open) show();
			}
		});
		select.addEventListener("focus", () => {
			if (!trigger.disabled) trigger.focus();
		});
		search.addEventListener("input", () => {
			active = -1;
			draw();
		});
		search.addEventListener("keydown", (event) => {
			if (event.key === "Escape") {
				event.preventDefault();
				close(true);
			} else if (event.key === "Tab") {
				close(false);
				if (!trigger.disabled) trigger.focus();
			} else if (event.key === "Enter") {
				event.preventDefault();
				const item = visible[active];
				if (item) choose(item);
			} else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
				event.preventDefault();
				const direction = event.key === "ArrowDown" ? 1 : -1;
				let next = active + direction;
				while (next >= 0 && next < visible.length && visible[next]?.disabled) next += direction;
				if (next >= 0 && next < visible.length) active = next;
				draw();
				list.children[active]?.scrollIntoView({ block: "nearest" });
			}
		});
		const outside = (event) => {
			if (!wrapper.contains(event.target) && !popup.contains(event.target)) close(false);
		};
		const onChange = () => {
			sync();
			if (open) draw();
		};
		select.addEventListener("change", onChange);
		const observer = new MutationObserver(onChange);
		observer.observe(select, {
			attributes: true,
			childList: true,
			subtree: true,
			characterData: true
		});
		sync();
		return () => {
			observer.disconnect();
			cleanup?.();
			document.removeEventListener("pointerdown", outside);
			select.removeEventListener("change", onChange);
			wrapper.before(select);
			wrapper.remove();
			popup.remove();
			select.classList.remove("bd-enhanced");
			if (previousAriaHidden === null) select.removeAttribute("aria-hidden");
			else select.setAttribute("aria-hidden", previousAriaHidden);
			if (previousTabIndex === null) select.removeAttribute("tabindex");
			else select.setAttribute("tabindex", previousTabIndex);
		};
	}
	function installDropdowns() {
		const controls = new Map();
		const scan = () => {
			for (const [element, dispose] of controls) if (!element.isConnected) {
				dispose();
				controls.delete(element);
			}
			document.querySelectorAll("select").forEach((select) => {
				if (!controls.has(select) && !select.matches(".bic-context-select") && !select.multiple && !(select.size > 1)) controls.set(select, enhance(select));
			});
		};
		watchDom("select", scan);
	}
	var form_style_default = "#lblCompName,#lblName{color:var(--bic-text)}#lblUser{color:var(--bic-text)!important}tr:has(>.welcome){background:var(--bic-head)!important}#menu_div,#navigation,#nav,#nav li a,#nav li ul a{opacity:1!important}#nav,#nav>li,#nav>li>a{background:var(--bic-head)!important;color:var(--bic-text)!important;border-color:var(--bic-border)!important}#nav>li{position:relative!important}#nav>li>a{border-right:1px solid var(--bic-border)!important;font-family:var(--bic-font)!important}#nav>li:hover,#nav>li:hover>a{background:var(--bic-hover)!important}#nav li a:before,.nav li a:before{content:none!important;display:none!important}#nav li ul{background:var(--bic-surface-2)!important;border:1px solid var(--bic-border)!important;border-radius:var(--bic-radius-lg)!important;box-shadow:var(--bic-shadow)!important;z-index:1000!important;width:max-content!important;min-width:175px!important;margin:0!important;padding:5px!important}#nav>li>ul.first,#nav>li>ul{top:100%!important;left:0!important}#nav li ul li{float:none!important;clear:both!important;background:0 0!important;width:100%!important;display:block!important;position:relative!important}#nav li.hide,#nav li ul li.hide{display:none!important}#nav li ul li a{float:none!important;border-radius:var(--bic-radius)!important;width:auto!important;font-size:12.5px!important;font-family:var(--bic-font)!important;color:var(--bic-text)!important;white-space:nowrap!important;background:0 0!important;border:none!important;justify-content:space-between!important;align-items:center!important;padding:7px 12px!important;display:flex!important}#nav li ul li:hover,#nav li ul li:hover>a,#nav li ul li a:hover,#nav li ul a:focus-visible{background:var(--bic-accent-wash)!important;color:var(--bic-accent)!important}#nav li ul li ul{z-index:1001!important;margin-left:2px!important;top:0!important;left:100%!important}#nav li ul li:has(>ul):not(.hide)>a:after{content:\"›\";color:var(--bic-muted);margin-left:14px;font-size:14px}#nav li ul li:hover:has(>ul)>a:after{color:var(--bic-accent)}.bic-context{white-space:nowrap;font:8pt Verdana,sans-serif;color:var(--bic-muted)!important}.bic-context select{max-width:124px;height:15px;min-height:0;line-height:13px;font:inherit;border:1px solid var(--bic-border);cursor:pointer;padding:0 4px;background:var(--bic-raised)!important;color:var(--bic-text)!important}.bic-context option{background:var(--bic-raised)!important;color:var(--bic-text)!important}td:has(>#btnBranch){white-space:nowrap}#ContentPlaceHolder1_tbProduct,#ContentPlaceHolder1_tbInvoice{color:var(--bic-text);font:14px/1.35 var(--bic-font)!important}#ContentPlaceHolder1_tbInvoice_header .ajax__tab_tab br{display:none}#ContentPlaceHolder1_tbProduct_TabSupportingdoc_Td84{font-size:0;text-align:left!important;background:0 0!important;padding:0 0 12px!important}#ContentPlaceHolder1_tbProduct_TabSupportingdoc_Label157{display:block;color:var(--bic-text)!important;font:700 18px/1.3 var(--bic-font)!important}input.stylebutton{min-width:max-content;min-height:30px;padding:0 14px!important}td:has(>#ContentPlaceHolder1_btnExit){white-space:nowrap}td:has(>#ContentPlaceHolder1_btnExit)>input.stylebutton{min-height:34px;margin:2px 3px;background:var(--bic-raised)!important;border-color:var(--bic-border-strong)!important;width:auto!important;color:var(--bic-text)!important;font:600 12px var(--bic-font)!important;padding:0 13px!important}td:has(>#ContentPlaceHolder1_btnExit)>input.stylebutton:hover{background:var(--bic-raised)!important;border-color:var(--bic-accent-edge)!important}#ContentPlaceHolder1_tbProduct :is(td,div)[bgcolor],#ContentPlaceHolder1_tbInvoice :is(td,div)[bgcolor]{background-color:var(--bic-panel)!important}#ContentPlaceHolder1_tbProduct_TabSupportingdoc_lblSDAmend{color:var(--bic-muted)!important}#ContentPlaceHolder1_txtJobNo,#ContentPlaceHolder1_ddlInvNo,#ContentPlaceHolder1_ddlPrdSNo{background:var(--bic-field);color:var(--bic-text);border:1px solid var(--bic-field-edge)}#ContentPlaceHolder1_btnGetJob{background:var(--bic-raised);color:var(--bic-text);border:1px solid var(--bic-border-strong)}#ContentPlaceHolder1_tbInvoice table[bgcolor],#ContentPlaceHolder1_tbInvoice div[style*=F0F8FF]{background:var(--bic-panel)!important}#ContentPlaceHolder1_tbInvoice_TabPanel1_lblisAmend{color:var(--bic-muted)!important}#ContentPlaceHolder1_tbInvoice_TabPanel1_gvInvoiceDetails a{color:var(--bic-link)!important}#ContentPlaceHolder1_tbInvoice_TabPanel3 :is(#ContentPlaceHolder1_tbInvoice_TabPanel3_txtinvoicevalueINR,#ContentPlaceHolder1_tbInvoice_TabPanel3_txtproductamountINR,#ContentPlaceHolder1_tbInvoice_TabPanel3_txtfobvalueINR){min-width:105px!important}#ContentPlaceHolder1_tbProduct .bic-product-table{color:var(--bic-text);border:1px solid var(--bic-border)!important}#ContentPlaceHolder1_tbProduct .bic-product-table th{font:600 12px/1.2 var(--bic-font);padding:8px 5px;background:var(--bic-head)!important;color:var(--bic-muted)!important;border:1px solid var(--bic-line)!important;border-width:0 0 1px!important}#ContentPlaceHolder1_tbProduct .bic-product-table td{padding:6px 5px;border:1px solid var(--bic-line)!important;color:var(--bic-text)!important;border-width:0 0 1px!important}#ContentPlaceHolder1_tbProduct .bic-product-table tr:nth-child(2n){background:var(--bic-row-alt)!important}#ContentPlaceHolder1_tbProduct .bic-product-table tr:nth-child(odd){background:var(--bic-panel)!important}#ContentPlaceHolder1_tbProduct .bic-product-table tr[style*=font-weight\\:bold]{background:var(--bic-accent-wash)!important}#ContentPlaceHolder1_tbProduct .bic-product-table tr:last-child:not(:has(a)){background:var(--bic-raised)!important}#ContentPlaceHolder1_tbProduct .bic-product-table a{color:var(--bic-link)!important}#ContentPlaceHolder1_tbProduct .bic-product-table tr:hover td,#ContentPlaceHolder1_tbProduct .bic-product-table tr:focus-within td{box-shadow:inset 0 0 0 999px #f0b95c14}#ContentPlaceHolder1_tbProduct .bic-product-table :is(a,input):focus-visible{outline:2px solid var(--bic-accent);outline-offset:1px}.bic-history-table{background:var(--bic-panel);border:1px solid var(--bic-border);border-radius:var(--bic-radius-lg);box-shadow:var(--bic-shadow-card);font:12px/1.35 var(--bic-font);box-sizing:border-box!important;width:100%!important;display:block!important}.bic-history-table>tbody{box-sizing:border-box;flex-direction:column;gap:0;width:100%;padding:0 10px 10px;display:flex}.bic-history-table>tbody>tr{border:0;margin:0;padding:0;display:block;background:0 0!important}.bic-history-table>tbody>tr>td{border:0;padding:0;display:block;background:0 0!important}.bic-history-table .bic-h-head{border-bottom:1px solid var(--bic-border);border-radius:11px 11px 0 0;width:calc(100% + 20px);margin:0 -10px 2px;background:var(--bic-head)!important}.bic-history-table .bic-h-head>td{padding:11px 12px 10px!important}.bic-history-table .bic-h-head strong{font:700 11px/1 var(--bic-font);letter-spacing:.12em;text-transform:uppercase;color:var(--bic-text)}.bic-history-table .bic-h-head strong:before{content:\"\";background:var(--bic-accent);vertical-align:-1px;border-radius:2px;width:3px;height:11px;margin-right:8px;display:inline-block}.bic-history-table .bic-h-status{padding-bottom:6px!important}.bic-history-table .bic-h-status[hidden],.bic-history-table .bic-h-nav[hidden],.bic-history-table .bic-h-quick-group[hidden]{display:none!important}.bic-history-table .bic-h-status span{border:1px solid var(--bic-border)!important;border-radius:var(--bic-radius)!important;background:var(--bic-field)!important;color:var(--bic-muted)!important;text-align:center!important;font:500 11px/1.35 var(--bic-font)!important;padding:5px 8px!important;text-decoration:none!important;display:block!important}.bic-history-table .bic-h-control{grid-template-columns:70px minmax(0,1fr);align-items:center;gap:6px;padding:0 0 5px!important;display:grid!important}.bic-history-table .bic-h-control>td{width:auto!important;max-width:none!important}.bic-history-table .bic-h-control>td:first-child{letter-spacing:.04em;text-transform:uppercase;white-space:nowrap;width:auto!important;color:var(--bic-muted)!important;font:600 10px/1.2 var(--bic-font)!important}.bic-history-table .bic-h-control>td:last-child{min-width:0}.bic-history-table .bic-h-job>td:last-child{align-items:center;gap:5px;display:flex}.bic-history-table .bic-h-job #ContentPlaceHolder1_txtJobNo{flex:1;min-width:0;border-radius:var(--bic-radius)!important;width:auto!important;height:27px!important;min-height:26px!important;font:600 12px/1.2 var(--bic-mono)!important;padding:2px 7px!important}.bic-history-table .bic-h-job #ContentPlaceHolder1_btnGetJob{cursor:pointer;flex:none;border:1px solid var(--bic-accent-edge)!important;border-radius:var(--bic-radius)!important;background:var(--bic-accent)!important;width:38px!important;height:27px!important;color:var(--bic-on-accent)!important;font:700 11px var(--bic-font)!important;margin:0!important;padding:0!important}.bic-history-table .bic-h-job #ContentPlaceHolder1_btnGetJob:hover{background:var(--bic-accent-hover)!important}.bic-history-table .bic-h-control .bd-wrapper{height:27px;width:100%!important;display:block!important}.bic-history-table .bic-h-control .bd-enhanced{height:27px!important;min-height:27px!important}.bic-history-table .bic-h-control .bd-trigger{text-overflow:ellipsis;border-radius:var(--bic-radius)!important;height:27px!important;color:var(--bic-text)!important;font:600 12px/1.2 var(--bic-font)!important;padding:0 22px 0 8px!important}.bic-history-table .bic-h-product .bd-trigger{color:var(--bic-text)!important;font:700 12px/1.2 var(--bic-mono)!important}.bic-history-table .bic-h-nav{padding:0 0 5px!important}.bic-history-table .bic-h-quick{flex-direction:column;gap:5px;display:flex}.bic-history-table .bic-h-quick-label{color:var(--bic-muted);font:600 10px/1.2 var(--bic-font);letter-spacing:.08em;text-transform:uppercase;margin-bottom:3px;display:block}.bic-history-table .bic-h-chips{scrollbar-color:var(--bic-border-strong) transparent;scrollbar-width:thin;flex-wrap:wrap;gap:4px;max-height:220px;padding-right:2px;display:flex;overflow:hidden auto}.bic-history-table .bic-h-quick-group[data-group=product] .bic-h-chips{max-height:108px}.bic-history-table .bic-h-chip{appearance:none;border:1px solid var(--bic-border);background:var(--bic-field);min-width:28px;max-width:100%;min-height:24px;color:var(--bic-text);font:600 11px/1.55 var(--bic-font);text-overflow:ellipsis;white-space:nowrap;cursor:pointer;border-radius:999px;padding:1px 9px;overflow:hidden}.bic-history-table .bic-h-chip:hover{border-color:var(--bic-accent-edge);background:var(--bic-hover);color:var(--bic-text)}.bic-history-table .bic-h-chip.is-active{border-color:var(--bic-accent-edge);background:var(--bic-accent);color:var(--bic-on-accent)}.bic-history-table .bic-h-stat{grid-template-columns:minmax(0,1fr) auto;align-items:baseline;gap:8px;border:0!important;border-bottom:1px solid var(--bic-line)!important;background:0 0!important;padding:3px 4px!important;display:grid!important}.bic-history-table .bic-h-stat>td{width:auto!important;max-width:none!important}.bic-history-table .bic-h-stat>td:first-child{letter-spacing:.04em;text-transform:uppercase;text-overflow:ellipsis;white-space:nowrap;min-width:0;overflow:hidden;color:var(--bic-muted)!important;font:600 10px/1.35 var(--bic-font)!important}.bic-history-table .bic-h-stat>td:last-child{overflow-wrap:anywhere;font-variant-numeric:tabular-nums;text-align:right;justify-self:end;min-width:0;color:var(--bic-text)!important;font:600 11.5px/1.35 var(--bic-mono)!important}.bic-history-table .bic-h-stat>td:last-child>span.arealaber1a{width:auto!important;font:inherit!important}.bic-history-table .bic-h-key>td:last-child{color:var(--bic-accent)!important;font-size:13px!important}.bic-history-table .bic-h-stat td:last-child>span.arealaber1a:empty:after{content:\"—\";color:var(--bic-muted);font-weight:400}.bic-history-table #ContentPlaceHolder1_lblInvAmtCurrency,.bic-history-table #ContentPlaceHolder1_lblProductCurrency{border:1px solid var(--bic-border);letter-spacing:.04em;vertical-align:1px;border-radius:3px;margin-left:4px;padding:0 3px;display:inline-block;width:auto!important;color:var(--bic-muted)!important;font:600 9px/1.5 var(--bic-font)!important}.bic-history-table .bic-h-action{padding:8px 0 0!important}.bic-history-table .bic-h-action input.stylebutton{letter-spacing:.02em;border-radius:var(--bic-radius)!important;width:100%!important;height:34px!important;font:700 12px/1 var(--bic-font)!important}#MainDiv table:has(#ContentPlaceHolder1_lblIName){background:var(--bic-panel)!important;border:1px solid var(--bic-border)!important;box-sizing:border-box!important;border-radius:8px!important;max-width:860px!important;margin:24px auto!important;padding:24px 28px!important;box-shadow:0 10px 30px #00000059!important}#MainDiv table:has(#ContentPlaceHolder1_lblIName)>tbody>tr>td{border:none!important}#MainDiv table:has(#ContentPlaceHolder1_lblIName) table:has(#ContentPlaceHolder1_txtJobNo){box-shadow:none!important;background:0 0!important;border:none!important;margin:16px auto 8px!important;padding:0!important}#MainDiv table:has(#ContentPlaceHolder1_lblIName) table:has(#ContentPlaceHolder1_txtJobNo) td{border:none!important}#ContentPlaceHolder1_lblIName{letter-spacing:.3px;font:700 18px/1.3 var(--bic-font)!important;color:var(--bic-accent)!important;padding-bottom:8px!important;display:inline-block!important}#ContentPlaceHolder1_lblJobNo{font:600 13px/1.4 var(--bic-font)!important;color:var(--bic-text)!important;margin-right:8px!important}#ContentPlaceHolder1_txtJobNo{height:32px!important;min-height:32px!important;font:13px/1.3 var(--bic-font)!important;border-radius:var(--bic-radius)!important;background:var(--bic-field)!important;color:var(--bic-text)!important;border:1px solid var(--bic-field-edge)!important;vertical-align:middle!important;padding:4px 10px!important}#ContentPlaceHolder1_btnViewJob{cursor:pointer;transition:background-color .15s;width:auto!important;min-width:80px!important;height:32px!important;min-height:32px!important;line-height:30px!important;font:600 13px var(--bic-font)!important;border-radius:var(--bic-radius)!important;background:var(--bic-accent)!important;color:var(--bic-on-accent)!important;border:1px solid var(--bic-accent-edge)!important;vertical-align:middle!important;margin-left:8px!important;padding:0 16px!important}#ContentPlaceHolder1_btnViewJob:hover{background:var(--bic-accent-hover)!important}.grid_scroll-2{border-radius:var(--bic-radius)!important;background:0 0!important;margin-top:14px!important}.grid_scroll-2:not(:has(table)){border:none!important;height:auto!important;min-height:0!important}.grid_scroll-2:has(table){border:1px solid var(--bic-border)!important;background:var(--bic-panel)!important}.grid_scroll-2 table{border-collapse:collapse!important;width:100%!important;font:13px var(--bic-font)!important}.grid_scroll-2 table th{background:var(--bic-head)!important;color:var(--bic-text)!important;border:1px solid var(--bic-border)!important;padding:8px 10px!important;font-weight:600!important}.grid_scroll-2 table td{border:1px solid var(--bic-border)!important;color:var(--bic-text)!important;padding:7px 10px!important}";
	var public_style_default = ".top-bar,.site-navbar,nav.navbar[style*=\"337ab7\" i],footer[style*=\"337ab7\" i]{background:var(--bic-panel)!important;color:var(--bic-text)!important;border-color:var(--bic-border)!important;box-shadow:none!important}.site-navbar{border-bottom:1px solid var(--bic-border)!important}:root .top-bar a,:root .site-navbar .site-navigation .site-menu>li>a,:root .sticky-wrapper .site-navbar ul li a,:root .site-navbar .site-menu .nav-link,:root nav.navbar .nav-link{color:var(--bic-text)!important}:root .top-bar a:hover,:root .site-navbar .site-navigation .site-menu>li>a:hover,:root .sticky-wrapper .site-navbar ul li a:hover,:root .site-navbar .site-navigation .site-menu .active,:root nav.navbar .nav-link:hover,:root nav.navbar .nav-link.active{color:var(--bic-accent)!important}.site-navbar .site-navigation .site-menu .has-children .dropdown{border-radius:0 0 8px 8px;background:var(--bic-raised)!important;border:1px solid var(--bic-border)!important;border-top:2px solid var(--bic-accent)!important;box-shadow:0 10px 25px #0009!important}.site-navbar .site-navigation .site-menu .has-children .dropdown a{color:var(--bic-text)!important}.site-menu .has-children .dropdown>li>a:hover,.site-menu .has-children .dropdown a.active{background:var(--bic-accent-wash)!important;color:var(--bic-accent)!important}.site-logo img{display:none!important}.site-logo a:after{content:\"IMPEX CUBE\";color:var(--bic-accent);font:700 20px/1.4 var(--bic-font);letter-spacing:.12em;padding:6px 0;display:inline-block}nav.navbar .site-logo{padding:4px 8px}.top-bar .float-right,footer[style*=\"337ab7\" i],.benefits-image,.benefit-image,.scm-logo,.bg-overlay,#mainContent .slideshow{display:none!important}#mainContent>div:has(>.slideshow){display:none!important}:is(.about,.get-touch){color:var(--bic-accent)!important}:is(.scm-content,.get-content){color:var(--bic-muted)!important}.box{border:1px solid var(--bic-border);border-radius:12px;background:var(--bic-panel)!important;height:auto!important;margin-top:0!important}.listing,.listing li{color:var(--bic-text)!important}.listing strong{color:var(--bic-accent)}.col-md-3 hr{border:0;height:1px;background:var(--bic-border)!important}button.button{background:var(--bic-accent)!important;border:1px solid var(--bic-accent-edge)!important;color:var(--bic-on-accent)!important;border-radius:6px!important}button.button:hover{background:var(--bic-accent-hover)!important}.container-fluid>div[style*=\"background-color:#fff\" i]{max-width:560px;margin:0 auto;background:0 0!important}.container-fluid>div[style*=\"background-color:#fff\" i]>br{display:none}.container-fluid>div[style*=\"background-color:#fff\" i]>.row{justify-content:center;gap:24px;margin:0 0 24px}.container-fluid>div[style*=\"background-color:#fff\" i]>.row>[class*=col-]{flex:none;width:auto;max-width:none;padding:0}.container-fluid>div[style*=\"background-color:#fff\" i] a img{object-fit:contain;border:1px solid var(--bic-border);background:#fff;border-radius:14px;height:180px;padding:16px;transition:transform .15s,box-shadow .15s;width:180px!important}.container-fluid>div[style*=\"background-color:#fff\" i] a:is(:hover,:focus-visible) img{transform:translateY(-3px);box-shadow:0 10px 24px #0008}#mainContent{justify-content:center;align-items:center;min-height:420px;background:0 0!important;height:auto!important}#mainContent>.col-md-4{flex:none;width:min(100%,400px)}#mainContent .card{border-radius:12px;padding:24px 0;box-shadow:0 12px 30px #0006;background:var(--bic-panel)!important;color:var(--bic-text)!important;border:1px solid var(--bic-border)!important}#mainContent .card :is(label,h3,.form-label){color:var(--bic-text);display:block}#mainContent .card label{color:var(--bic-muted);margin-bottom:4px;font-size:13px}#mainContent .card :is(select,input.form-control){width:100%;min-height:38px;font-size:13px!important}#mainContent .card :is(.btn,input[type=submit],#btnGo){width:100%;min-height:38px;box-shadow:none;border-radius:6px;font-weight:600;border:1px solid var(--bic-accent-edge)!important;background:var(--bic-accent)!important;color:var(--bic-on-accent)!important}#mainContent .card :is(.btn,input[type=submit],#btnGo):hover{background:var(--bic-accent-hover)!important}#mainContent .card a{color:var(--bic-accent)!important}#mainContent .card ::placeholder{color:var(--bic-muted);opacity:.7}.card-box{border:1px solid var(--bic-border);border-radius:12px;background:var(--bic-panel)!important;color:var(--bic-text)!important;box-shadow:none!important}.card-box :is(h1,h2,h3,h4,h5,.card-title){color:var(--bic-text)!important;border-color:var(--bic-border)!important}.card-box :is(h1,h2,h3,h4,h5,div,hr)[style*=box-shadow],.card-box :is(h1,h2,h3,h4,h5){box-shadow:none!important}.card-box label{margin-bottom:4px;font-size:13px;display:block;color:var(--bic-muted)!important}.card-box :is(select,input.form-control,input[type=text]){width:100%;min-height:38px;font-size:13px}.card-box .bd-wrapper{min-height:38px;display:block}.card-box :is(.btn,input[type=submit],button[type=submit]):not(.bd-trigger){font-weight:600;background:var(--bic-accent)!important;color:var(--bic-on-accent)!important;border:1px solid var(--bic-accent-edge)!important}.card-box :is(.btn,input[type=submit]):not(.bd-trigger):hover{background:var(--bic-accent-hover)!important}.card-box a{color:var(--bic-accent)!important}.card-box :is(p,span,small)[style*=color],.card-box :is(p,span,div)[class*=text-]{color:var(--bic-muted)!important}.card-box table{color:var(--bic-text);border-color:var(--bic-border)}.card-box :is(th,td){color:var(--bic-text)!important;border-color:var(--bic-border)!important;background:0 0!important}.card-box th{background:var(--bic-head)!important}.card-box :is(.head_card,.head_card h2){color:var(--bic-text)!important;background:0 0!important}.card-box :is(input.form-control,input.cls_inp,input[type=text]){border-radius:4px;background:var(--bic-field)!important;color:var(--bic-text)!important;border:1px solid var(--bic-field-edge)!important}.card-box input::placeholder{color:var(--bic-muted);opacity:.8}.card-box{padding-bottom:14px}.card-box>.row,.card-box>form>.row{margin-left:0;margin-right:0;padding-left:14px;padding-right:14px}.card-box [class*=col-]:has(>.btn){min-width:max-content;max-width:none}.card-box .head_card>*{box-shadow:none!important}:root .card-box .row,:root .card-box .main_Duty_content2,:root .card-box [class*=col-]{color:var(--bic-text)!important;background:0 0!important}:root .card-box summary{border:1px solid var(--bic-border);border-radius:4px;background:var(--bic-head)!important;color:var(--bic-accent)!important}:root .card-box summary *{color:inherit!important}:root .card-box :is(.tariff,.first-table) :is(td,label,strong){color:var(--bic-muted)!important}:root .card-box .first-table td:not(.tariff),:root .card-box .first-table label{color:var(--bic-text)!important}:root .card-box :is(td,th){border-color:var(--bic-border)!important}:root .card-box :is(h2,.head_card){border-bottom:0;box-shadow:none!important}:root header.site-navbar,:root .site-navbar.js-sticky-header,:root .site-navbar.shrink,:root .sticky-wrapper .site-navbar{background:var(--bic-panel)!important}:root .nav-tabs{border-bottom:1px solid var(--bic-border)!important}:root .nav-tabs .nav-link{color:var(--bic-muted)!important;background:0 0!important;border:1px solid #0000!important}:root .nav-tabs .nav-link:hover{color:var(--bic-accent)!important}:root .nav-tabs .nav-link.active{background:var(--bic-raised)!important;color:var(--bic-accent)!important;border-color:var(--bic-border) var(--bic-border) var(--bic-raised)!important}body:has(#mainContent){min-height:100vh;margin:0;background:radial-gradient(820px 480px at 50% -8%, #f0b95c1f, transparent 70%), var(--bic-bg) fixed!important}#mainContent .card{box-shadow:var(--bic-shadow);border-radius:18px;padding:30px 6px 22px;position:relative;overflow:hidden}#mainContent .card:before{content:\"\";background:linear-gradient(90deg, transparent, var(--bic-accent), transparent);height:3px;position:absolute;inset:0 0 auto}#mainContent .card h3{letter-spacing:-.01em;font-size:24px;font-weight:700}#mainContent .card :is(select,input.form-control){border-radius:10px;min-height:42px}#mainContent .card :is(.btn,input[type=submit],#btnGo){border-radius:10px;min-height:42px;box-shadow:0 6px 18px #f0b95c33;background-image:var(--bic-sheen)!important}.card-box{box-shadow:var(--bic-shadow-card)!important}";
	var site_style_default = ":root{--lightningcss-light: ;--lightningcss-dark:initial;color-scheme:dark;--bic-bg:#14161b;--bic-panel:#1b1e25;--bic-row-alt:#1f232b;--bic-head:#222731;--bic-surface-2:#232833;--bic-raised:#2a303b;--bic-hover:#303744;--bic-field:#111319;--bic-field-edge:#465064;--bic-border:#2c323e;--bic-border-strong:#404859;--bic-line:#ffffff12;--bic-text:#e9ecf2;--bic-muted:#9fa8ba;--bic-accent:#f0b95c;--bic-accent-hover:#ffcb76;--bic-accent-edge:#b98a3e;--bic-accent-wash:#3a2f1d;--bic-on-accent:#1f1504;--bic-link:#f4cd87;--bic-info:#7dd3fc;--bic-disabled:#20232b;--bic-disabled-text:#a4acbb;--bic-danger:#ffa0a0;--bic-danger-bg:#2f171a;--bic-danger-border:#6e272b;--bic-success:#86efac;--bic-success-bg:#11291f;--bic-success-border:#24533d;--bic-radius:8px;--bic-radius-lg:12px;--bic-shadow:0 18px 44px #0009, 0 2px 8px #0006;--bic-shadow-card:0 1px 2px #0006, 0 8px 24px #0003;--bic-ring:0 0 0 3px #f0b95c38;--bic-sheen:linear-gradient(180deg, #ffffff38, #fff0);--bic-font:Inter, \"Segoe UI Variable Text\", \"Segoe UI\", Roboto, \"Noto Sans\", Arial, sans-serif;--bic-mono:\"JetBrains Mono\", ui-monospace, SFMono-Regular, Menlo, monospace;scrollbar-color:var(--bic-border-strong) transparent}::selection{background:var(--bic-accent);color:var(--bic-on-accent)}body{-webkit-font-smoothing:antialiased;background:var(--bic-bg)!important;color:var(--bic-text)!important;font-family:var(--bic-font)!important}body :where(td,th,div,p,a,label,legend,li,h1,h2,h3,h4,h5,h6,font,input,select,textarea,button,span:not([class*=fa],[class*=icon],[class*=glyph],[class*=bic-])):not([id$=_oReportDiv i] *,.MSRS-RVC *){font-family:var(--bic-font)!important}.main,.page,.panel,.panel-body{color:var(--bic-text);background-color:#0000}input[type=text],input[type=password],input[type=number],input[type=search],input[type=email],input[type=tel],input:not([type]),select,textarea{box-sizing:border-box;border:1px solid var(--bic-field-edge);border-radius:var(--bic-radius);-webkit-text-fill-color:var(--bic-text);min-height:28px;font:13px/1.3 var(--bic-font);padding:3px 7px;background:var(--bic-field)!important;color:var(--bic-text)!important}option,optgroup{background-color:var(--bic-field)!important;color:var(--bic-text)!important}:is(input[type=text],input[type=password],input[type=number],input[type=search],select,textarea):hover:not(:disabled,[readonly]){border-color:var(--bic-muted)}:is(input[type=text],input[type=password],input[type=number],input[type=search],select,textarea):focus{box-shadow:var(--bic-ring);border-color:var(--bic-accent)!important}input:is([type=submit],[type=button],[type=reset]){border:1px solid var(--bic-border-strong);border-radius:var(--bic-radius);background-color:var(--bic-raised);min-height:28px;color:var(--bic-text);cursor:pointer;padding:2px 12px}input:is([type=submit],[type=button],[type=reset]):hover:not(:disabled){border-color:var(--bic-accent-edge)}@media (prefers-reduced-motion:no-preference){:is(input,select,textarea,button,.ajax__tab_tab,.bic-h-chip){transition:background-color .14s,border-color .14s,box-shadow .14s,filter .14s,color .14s}}:is(input,select,textarea):disabled{background:var(--bic-disabled);color:var(--bic-disabled-text)}:is(input,select,textarea,button,a):focus-visible{outline:2px solid var(--bic-accent);outline-offset:2px}.main a{color:var(--bic-link)}:root .ajax__tab_header{background:var(--bic-head);border:1px solid var(--bic-border);border-radius:var(--bic-radius-lg) var(--bic-radius-lg) 0 0;border-bottom:0;flex-wrap:wrap;align-items:center;gap:2px;min-height:44px;padding:6px 8px;display:flex;height:auto!important;overflow:visible!important}:root .ajax__tab_header>span,:root .ajax__tab_outer,:root .ajax__tab_inner{background:0 0!important;height:auto!important;padding:0!important}.ajax__tab_tab{border-radius:var(--bic-radius);cursor:pointer;display:inline-block;height:auto!important;color:var(--bic-muted)!important;font:600 13px/1.25 var(--bic-font)!important;background:0 0!important;border:1px solid #0000!important;margin:1px!important;padding:8px 12px!important}.ajax__tab_active .ajax__tab_tab{background:var(--bic-accent-wash)!important;border-color:var(--bic-accent-edge)!important;color:var(--bic-accent)!important}.ajax__tab_outer:hover .ajax__tab_tab,.ajax__tab_tab:hover{background:var(--bic-hover)!important;color:var(--bic-text)!important}.ajax__tab_active .ajax__tab_outer:hover .ajax__tab_tab,.ajax__tab_active .ajax__tab_tab:hover{background:var(--bic-accent-wash)!important;color:var(--bic-accent)!important}.ajax__tab_body{border-radius:0 0 var(--bic-radius-lg) var(--bic-radius-lg);color:var(--bic-text);box-shadow:var(--bic-shadow-card);background:var(--bic-panel)!important;border:1px solid var(--bic-border)!important;padding:16px!important}table.table-wrapper,table[id*=_gv]{border:1px solid var(--bic-border)!important;color:var(--bic-text)!important}table.table-wrapper th,table[id*=_gv] th{padding:8px 5px;background:var(--bic-head)!important;color:var(--bic-text)!important}table.table-wrapper td,table[id*=_gv] td{color:var(--bic-text)!important}table.table-wrapper tr:nth-child(2n),table[id*=_gv] tr:nth-child(2n){background:var(--bic-row-alt)!important}table.table-wrapper tr:nth-child(odd),table[id*=_gv] tr:nth-child(odd){background:var(--bic-panel)!important}table.table-wrapper a,table[id*=_gv] a{color:var(--bic-link)!important}:is(.completionList,.completionListProduct){box-shadow:0 12px 30px #0008;background:var(--bic-surface-2)!important;color:var(--bic-text)!important;border:1px solid var(--bic-border-strong)!important}:is(.completionList,.completionListProduct) :is(li,table,tbody,tr,td,th,div,span),.listItem{background:var(--bic-surface-2)!important;color:var(--bic-text)!important;border-color:var(--bic-border)!important}:is(.completionList,.completionListProduct) th{background:var(--bic-hover)!important;color:var(--bic-text)!important}:is(.completionList,.completionListProduct) :is(li:hover,tr:hover,.highlightedListItem,.itemHighlighted),.highlightedListItem{background:var(--bic-accent-wash)!important;color:var(--bic-text)!important}:is(.completionList,.completionListProduct) :is(li:hover,tr:hover) :is(td,span){background:var(--bic-accent-wash)!important}:is(table,td,div,fieldset)[bgcolor=white i],:is(table,td,div,fieldset)[bgcolor=\\#ffffff i],:is(table,td,div,fieldset)[bgcolor=\\#fff i],:is(table,td,div,fieldset)[style*=\\#ffffff i]:not([id$=_oReportCell i]):not(.MSRS-RVC *),:is(table,td,div,fieldset)[style*=\"#fff;\" i]:not([id$=_oReportCell i]):not(.MSRS-RVC *),:is(table,td,div,fieldset)[style*=\\#f0f8ff i],:is(table,td,div,fieldset)[style*=\"background-color: white\" i]:not([id$=_oReportCell i]):not(.MSRS-RVC *),:is(table,td,div,fieldset)[style*=background-color\\:white i]:not([id$=_oReportCell i]):not(.MSRS-RVC *),:is(table,td,div,fieldset)[style*=\"background: white\" i]:not([id$=_oReportCell i]):not(.MSRS-RVC *),:is(table,td,div,fieldset)[style*=background\\:white i]:not([id$=_oReportCell i]):not(.MSRS-RVC *){background-color:var(--bic-panel)!important}#MainDiv{min-height:calc(100vh - 120px);background-color:var(--bic-bg)!important;color:var(--bic-text)!important;height:auto!important}.actionmenu .dot{background-color:var(--bic-muted)!important}#ContentPlaceHolder1_txtPortdetails{background:var(--bic-field)!important;color:var(--bic-text)!important}.ui-autocomplete.ui-menu{box-shadow:0 12px 30px #0008;background:var(--bic-surface-2)!important;color:var(--bic-text)!important;border:1px solid var(--bic-border-strong)!important}.ui-autocomplete .ui-autocomplete-header{background:var(--bic-hover)!important;color:var(--bic-text)!important;border-color:var(--bic-border)!important}.ui-autocomplete .ui-menu-item-wrapper{background:var(--bic-surface-2)!important;color:var(--bic-text)!important;border-color:var(--bic-border)!important}.ui-autocomplete .ui-menu-item-wrapper:is(:hover,.ui-state-active){background:var(--bic-accent-wash)!important;color:var(--bic-text)!important}.ajax__tab_body fieldset{color:var(--bic-text);border-color:var(--bic-border)!important}.ajax__tab_body legend{color:var(--bic-muted)}table:has(>tbody>tr>th){border-color:var(--bic-border)!important;color:var(--bic-text)!important}table:has(>tbody>tr>th)>tbody>tr>th{background:var(--bic-head)!important}table:has(>tbody>tr>th)>tbody>tr>td{color:var(--bic-text)!important}table:has(>tbody>tr>th)>tbody>tr:nth-child(2n){background:var(--bic-row-alt)!important;color:var(--bic-text)!important}table:has(>tbody>tr>th)>tbody>tr:nth-child(odd){background:var(--bic-panel)!important;color:var(--bic-text)!important}table:has(>tbody>tr>th)>tbody>tr[style*=font-weight\\:bold i]{background:var(--bic-accent-wash)!important}:is(table:has(>tbody>tr>th)>tbody>tr>td[style*=background i],table:has(>tbody>tr>th)>tbody>tr>td[bgcolor]){background:0 0!important}table:has(>tbody>tr>th)>tbody>tr>td a{color:var(--bic-link)!important}input[type=text]:focus,textarea:focus{background-color:var(--bic-field)!important;color:var(--bic-text)!important}:is(input[type=text],input[type=password],input[type=number],input[type=search],input:not([type]),select,textarea):focus-visible{box-shadow:var(--bic-ring);outline-offset:-2px!important;border-color:var(--bic-accent)!important;outline:2px solid #0000!important}:is(span,font,label,a,p)[style*=color\\:Red i],:is(span,font,label,a,p)[style*=\"color: Red\" i],:is(span,font,label,a,p)[style*=color\\:red i],font[color=red i]{color:var(--bic-danger)!important}:is(span,font,label,a,p)[style*=color\\:Green i],:is(span,font,label,a,p)[style*=\"color: Green\" i],:is(span,font,label,a,p)[style*=color\\:green i]{color:var(--bic-success)!important}:is(span,font,label,a,p)[style*=color\\:Blue i],:is(span,font,label,a,p)[style*=\"color: Blue\" i],:is(span,font,label,a,p)[style*=color\\:blue i],:is(span,font,label,a,p)[style*=\"color:#0066FF\" i]{color:var(--bic-info)!important}:is(span,font,label,p)[style*=color\\:Black i],:is(span,font,label,p)[style*=\"color: Black\" i],:is(span,font,label,p)[style*=color\\:black i]{color:var(--bic-text)!important}#ContentPlaceHolder1_lblMessage{letter-spacing:.2px;font:600 13px/1.4 var(--bic-font)!important}#ContentPlaceHolder1_lblMessage:not(:empty){text-align:center!important;border-radius:6px!important;margin:14px auto 8px!important;padding:8px 18px!important;display:inline-block!important;box-shadow:0 2px 8px #00000040!important}#ContentPlaceHolder1_lblMessage:not(:empty)[style*=green i],#ContentPlaceHolder1_lblMessage:not(:empty)[style*=Green i]{background-color:var(--bic-success-bg)!important;border:1px solid var(--bic-success-border)!important;color:var(--bic-success)!important}#ContentPlaceHolder1_lblMessage:not(:empty)[style*=red i],#ContentPlaceHolder1_lblMessage:not(:empty)[style*=Red i]{background-color:var(--bic-danger-bg)!important;border:1px solid var(--bic-danger-border)!important;color:var(--bic-danger)!important}:root :is(input:disabled,select:disabled,textarea:disabled,input[readonly],textarea[readonly],input.aspNetDisabled,select.aspNetDisabled){-webkit-text-fill-color:var(--bic-disabled-text);opacity:1;background-color:var(--bic-disabled)!important;color:var(--bic-disabled-text)!important}:is(span,font,label,a,p,td)[style*=\"color:#ff0000\" i],:is(span,font,label,a,p,td)[style*=\"color:#ff3300\" i],:is(span,font,label,a,p,td)[style*=\"color: #ff0000\" i],.style1007,a[href*=frmChangePassword i]{color:var(--bic-danger)!important}table[id*=GridViewJobHistory]{background:var(--bic-panel)!important;border-color:var(--bic-border)!important}table[id*=GridViewJobHistory] :is(td,th){color:var(--bic-text)!important;border-color:var(--bic-border)!important;background:0 0!important}textarea{font-size:12px}.panel:has(>.menubar,>.navbar){background:var(--bic-panel)!important;color:var(--bic-text)!important}.panel>:is(.menubar,.navbar){background:var(--bic-head)!important;color:var(--bic-text)!important}.panel>.panel-body{background:var(--bic-panel)!important;color:var(--bic-text)!important}table[id*=_gv]{background:var(--bic-panel)!important}input:is(.masterbutton,.button_image1,.stylebutton){cursor:pointer;background-color:var(--bic-accent)!important;background-image:var(--bic-sheen)!important;color:var(--bic-on-accent)!important;border:1px solid var(--bic-accent-edge)!important;border-radius:var(--bic-radius)!important;text-shadow:none!important;font-weight:600!important;box-shadow:0 1px 2px #0007!important}input:is(.masterbutton,.button_image1,.stylebutton):hover:not(:disabled){background-color:var(--bic-accent-hover)!important;box-shadow:0 4px 14px #f0b95c40!important}input:is(.masterbutton,.button_image1,.stylebutton):active:not(:disabled){filter:brightness(.92)}input:is(.masterbutton,.button_image1,.stylebutton):disabled{filter:grayscale(.6)brightness(.7);cursor:not-allowed;box-shadow:none!important}div[id*=ReportViewer i][id*=_ctl13 i],.MSRS-RVC [id*=_ctl13 i],.MSRS-RVC [id*=ReportArea i],[id*=VisibleReportContent i]{background-color:var(--bic-surface-2)!important;padding:16px 0!important}div[id*=ReportViewer i] [id$=_oReportDiv i],.MSRS-RVC [id$=_oReportDiv i]{box-shadow:none!important;background-color:#0000!important}div[id*=ReportViewer i] [id$=_oReportDiv i]>table,.MSRS-RVC [id$=_oReportDiv i]>table{margin:0 auto!important}div[id*=ReportViewer i] [id$=_oReportCell i],.MSRS-RVC [id$=_oReportCell i]{color:#000!important;background-color:#fff!important;box-shadow:0 4px 24px #00000073!important}div[id*=ReportViewer i] [id$=_oReportCell i] :is(span,div,table,td,th,p,b,i,font),.MSRS-RVC [id$=_oReportCell i] :is(span,div,table,td,th,p,b,i,font){color:#000!important}.ToolBarBackground,.MenuBarBkGnd,div[id*=ReportViewer i][id*=_ctl09 i]{background:var(--bic-head)!important;border-bottom:1px solid var(--bic-border)!important;color:var(--bic-text)!important}.ToolBarBackground input,.ToolBarBackground select,.MenuBarBkGnd input,.MenuBarBkGnd select{background:var(--bic-field)!important;color:var(--bic-text)!important;border:1px solid var(--bic-field-edge)!important}.ToolBarBackground .glyphui{filter:invert()brightness(1.5)!important}.ToolBarBackground :is(.DisabledButton,.aspNetDisabled) .glyphui{filter:invert()brightness(.6)!important;opacity:.5!important}.ToolBarBackground div:hover:not(.DisabledButton):not(.aspNetDisabled){background:var(--bic-hover)!important}img[src*=Blank\\.gif i]{display:none!important}table.auto-style68,table.auto-style68>tbody>tr>td{border:none!important}table.auto-style68>tbody>tr:first-child>td:first-child{width:350px!important}table:has(#ContentPlaceHolder1_ddlChecklistFormat)>tbody>tr>td:first-child{vertical-align:top!important;width:200px!important}.contextMenu{background:var(--bic-panel)!important;border:1px solid var(--bic-border-strong)!important;box-sizing:border-box!important;border-radius:6px!important;width:130px!important;padding:4px 0!important;box-shadow:0 12px 30px #0008!important}.contextMenu li{margin:0!important;padding:0!important}.contextMenu li a{color:var(--bic-text)!important;height:auto!important;line-height:20px!important;font:13px var(--bic-font)!important;padding:5px 12px 5px 30px!important;display:block!important}.contextMenu li.hover a,.contextMenu li a:hover{background-color:var(--bic-accent-wash)!important;color:var(--bic-accent)!important}.contextMenu li.separator{border-top:1px solid var(--bic-border)!important;margin:3px 0!important}.dx-datagrid,.dx-datagrid-container,.dx-gridbase-container{background-color:var(--bic-panel)!important;color:var(--bic-text)!important;border-color:var(--bic-border)!important}.dx-datagrid-headers{background-color:var(--bic-head)!important;color:var(--bic-text)!important;border-bottom:1px solid var(--bic-border)!important}.dx-datagrid-headers .dx-header-row,.dx-datagrid-headers th,.dx-datagrid-headers td{background:var(--bic-head)!important;color:var(--bic-text)!important;border-color:var(--bic-border)!important}.dx-datagrid-headers .dx-datagrid-text-content{color:var(--bic-text)!important}.dx-datagrid-rowsview{background-color:var(--bic-panel)!important;color:var(--bic-text)!important}.dx-datagrid-rowsview .dx-row,.dx-datagrid-rowsview td{border-color:var(--bic-border)!important;color:var(--bic-text)!important}.dx-datagrid-rowsview .dx-data-row:nth-child(2n){background-color:var(--bic-row-alt)!important}.dx-datagrid-rowsview .dx-data-row:nth-child(odd){background-color:var(--bic-panel)!important}.dx-datagrid-rowsview .dx-data-row:hover,.dx-datagrid-rowsview .dx-data-row:hover td{background-color:var(--bic-hover)!important}.dx-datagrid-header-panel,.dx-toolbar,.dx-toolbar-items-container{background-color:var(--bic-panel)!important;border-color:var(--bic-border)!important}.dx-pager{background-color:var(--bic-head)!important;color:var(--bic-text)!important;border-top:1px solid var(--bic-border)!important}.dx-pager .dx-page,.dx-pager .dx-page-sizes .dx-page-size{color:var(--bic-text)!important}.dx-pager .dx-selection,.dx-pager .dx-page.dx-selection{background-color:var(--bic-accent)!important;color:var(--bic-on-accent)!important}.dx-button-mode-contained.dx-button-default,.btn-primary,button.btn-primary{background-color:var(--bic-accent)!important;border-color:var(--bic-accent-edge)!important;color:var(--bic-on-accent)!important}.btn-success,button.btn-success{color:#fff!important;background-color:#2d6a4f!important;border-color:#2d6a4f!important}@media print{body{color:#000!important;background:#fff!important}div[id*=ReportViewer i] [id$=_oReportCell i],.MSRS-RVC [id$=_oReportCell i]{box-shadow:none!important}}input:is([type=checkbox],[type=radio]){accent-color:var(--bic-accent)}:is(input,textarea)::placeholder{color:var(--bic-muted);opacity:.8}#dvDash{overflow:auto!important}.jconfirm .jconfirm-box{border:1px solid var(--bic-border);border-radius:10px;box-shadow:0 18px 48px #000a;background:var(--bic-panel)!important;color:var(--bic-text)!important}.jconfirm .jconfirm-box :is(.jconfirm-title,.jconfirm-content,.jconfirm-content *){color:var(--bic-text)!important;background:0 0!important}.jconfirm .jconfirm-box .jconfirm-buttons button{border-radius:5px;background:var(--bic-accent)!important;color:var(--bic-on-accent)!important}.jconfirm .jconfirm-box .jconfirm-buttons button:hover{background:var(--bic-accent-hover)!important}.jconfirm .closeIcon{color:var(--bic-muted)!important}:is(div,td,tr,table,fieldset)[style*=\"background-color:#A6D3FB\" i],:is(tr,td,table)[bgcolor=\\#F0F8FF i],:is(tr,td,table)[bgcolor=\\#A6D3FB i]{background:var(--bic-panel)!important}div[style*=\"background-color:#A6D3FB\" i] fieldset{border-radius:6px;border:1px solid var(--bic-border)!important}div[style*=\"background-color:#A6D3FB\" i] legend{padding:0 6px;color:var(--bic-accent)!important}#ContentPlaceHolder1_plPass[style*=\\#ffffff i]{background:var(--bic-panel)!important}div[style*=\"background-color: #FFFFFF\" i]:has(>iframe){background:var(--bic-panel)!important}#ContentPlaceHolder1_panelStatus :is(table,div)[style*=white i],#ContentPlaceHolder1_panelStatus #divResult{background-color:var(--bic-panel)!important;color:var(--bic-text)!important}#ContentPlaceHolder1_panelStatus th{background-color:var(--bic-head)!important;color:var(--bic-text)!important}input[type=file]{border-radius:4px;background:var(--bic-field)!important;color:var(--bic-text)!important;border:1px solid var(--bic-field-edge)!important}input[type=file]::file-selector-button{background:var(--bic-raised);color:var(--bic-text);border:1px solid var(--bic-border);cursor:pointer;border-radius:4px;margin-right:8px;padding:3px 10px}label:not([style*=color i]){color:var(--bic-text)}:is(span,label)[style*=\"rgb(0, 128, 0)\" i]{color:var(--bic-success)!important}:is(span,label,h4)[style*=\"rgb(255, 0, 0)\" i]{color:var(--bic-danger)!important}:is(span,label,h4)[style*=\"rgb(0, 0, 255)\" i]{color:var(--bic-info)!important}.btn-info,button.btn-info{color:#06202e!important;background-color:#38bdf8!important;border-color:#38bdf8!important}:is(.Popup,.PopupCopy){border-radius:8px;box-shadow:0 18px 48px #000a;background:var(--bic-panel)!important;color:var(--bic-text)!important;border:1px solid var(--bic-border-strong)!important}:is(.Popup,.PopupCopy) :is(h1,h2,h3,h4,label,span,td,div){color:var(--bic-text)!important}:-webkit-any(input,textarea,select):-webkit-autofill{caret-color:var(--bic-text);transition:background-color 9999s ease-out;-webkit-text-fill-color:var(--bic-text)!important;box-shadow:0 0 0 1000px var(--bic-field) inset!important}:is(input,textarea,select):autofill{caret-color:var(--bic-text);transition:background-color 9999s ease-out;-webkit-text-fill-color:var(--bic-text)!important;box-shadow:0 0 0 1000px var(--bic-field) inset!important}:-webkit-any(input,textarea,select):-webkit-autofill:focus{caret-color:var(--bic-text);transition:background-color 9999s ease-out;-webkit-text-fill-color:var(--bic-text)!important;box-shadow:0 0 0 1000px var(--bic-field) inset!important}:is(input,textarea,select):autofill:focus{caret-color:var(--bic-text);transition:background-color 9999s ease-out;-webkit-text-fill-color:var(--bic-text)!important;box-shadow:0 0 0 1000px var(--bic-field) inset!important}label.link>a{color:var(--bic-info)!important}.bootstrap-select>.dropdown-menu,.bootstrap-select .dropdown-menu.inner{box-shadow:0 12px 30px #0008;background:var(--bic-surface-2)!important;border:1px solid var(--bic-border-strong)!important}.bootstrap-select .dropdown-menu :is(li,a,.text,.dropdown-item){color:var(--bic-text)!important;background:0 0!important}.bootstrap-select .dropdown-menu :is(a:hover,.active>a,li.selected>a,.dropdown-item:hover,.dropdown-item.active,.dropdown-item.selected){background:var(--bic-accent-wash)!important}.bootstrap-select>.dropdown-toggle,.bootstrap-select>.dropdown-toggle.bs-placeholder{background:var(--bic-field)!important;color:var(--bic-text)!important;border:1px solid var(--bic-field-edge)!important}.bootstrap-select>.dropdown-toggle .filter-option-inner-inner{color:var(--bic-text)!important}h4.clsHeaderMaster,.page-headerStyle{color:var(--bic-info)!important}table[id*=_gv] :is(th,td),table.table-wrapper :is(th,td){border-color:var(--bic-line) transparent!important}table:has(>tbody>tr>th)>tbody>tr>:is(th,td){border-color:var(--bic-line) transparent!important}table[id*=_gv] th,table.table-wrapper th{font-weight:600;color:var(--bic-muted)!important;border-bottom-color:var(--bic-border-strong)!important}table:has(>tbody>tr>th)>tbody>tr>th{font-weight:600;color:var(--bic-muted)!important;border-bottom-color:var(--bic-border-strong)!important}table[id*=_gv]>tbody>tr>td,table.table-wrapper>tbody>tr>td{padding-top:5px;padding-bottom:5px}table:has(>tbody>tr>th)>tbody>tr>td{padding-top:5px;padding-bottom:5px}table[id*=_gv]>tbody>tr:hover>td,table.table-wrapper>tbody>tr:hover>td{box-shadow:inset 0 0 0 999px #f0b95c12}table:has(>tbody>tr>th)>tbody>tr:hover>td{box-shadow:inset 0 0 0 999px #f0b95c12}.ajax__tab_body fieldset{border-radius:var(--bic-radius-lg)}.panel:has(>.menubar,>.navbar){border-radius:var(--bic-radius-lg);box-shadow:var(--bic-shadow-card);border:1px solid var(--bic-border)!important}.panel>:is(.menubar,.navbar){border-radius:var(--bic-radius-lg) var(--bic-radius-lg) 0 0}fieldset{border-radius:var(--bic-radius-lg);border:1px solid var(--bic-border)!important}legend{color:var(--bic-muted);padding:0 6px;font-weight:600}#nav a,.contextMenu li a{text-decoration:none!important}#nav{border-radius:var(--bic-radius)}:root [data-bic-ink=light]:not(#bic-none){color:var(--bic-text)!important;-webkit-text-fill-color:var(--bic-text)!important}:root a[data-bic-ink=light]:not(#bic-none){color:var(--bic-link)!important;-webkit-text-fill-color:var(--bic-link)!important}:root [data-bic-ink=dark]:not(#bic-none){color:var(--bic-bg)!important;-webkit-text-fill-color:var(--bic-bg)!important}";
	var widgets_default = ":is(.bd-dropdown,.bic-dbk-popup,.impex-calendar-popup,.bic-job-results){z-index:2147483000;box-sizing:border-box;border:1px solid var(--bic-border-strong);border-radius:var(--bic-radius-lg);background:var(--bic-surface-2);color:var(--bic-text);box-shadow:var(--bic-shadow);font:13px/1.4 var(--bic-font);text-align:left}:is(.bd-dropdown,.bic-dbk-popup,.impex-calendar-popup,.bic-job-results) mark{color:var(--bic-accent);background:0 0;font-weight:700}@media (prefers-reduced-motion:no-preference){:is(.bd-dropdown,.bic-dbk-popup,.impex-calendar-popup,.bic-job-results):not([hidden]){animation:.12s ease-out bic-pop}@keyframes bic-pop{0%{opacity:0;translate:0 -4px}}}:is(.bd-dropdown,.bic-dbk-popup,.impex-calendar-popup,.bic-job-results,.bd-wrapper)[hidden]{display:none}.bd-wrapper{vertical-align:middle;max-width:100%;display:inline-block;position:relative}.bd-wrapper .bd-enhanced{visibility:hidden!important}.bd-wrapper.bd-sized .bd-enhanced{width:100%!important}.bd-wrapper .bd-trigger{box-sizing:border-box;text-align:left;text-overflow:ellipsis;white-space:nowrap;width:100%;min-width:0;height:100%;min-height:0;box-shadow:none;cursor:pointer;margin:0;padding:0 22px 0 8px;line-height:normal;position:absolute;inset:0;overflow:hidden;background:var(--bic-field)!important;color:var(--bic-text)!important;border:1px solid var(--bic-field-edge)!important;border-radius:var(--bic-radius)!important}.bd-wrapper .bd-trigger:after{content:\"\";border:solid var(--bic-muted);border-width:0 1.5px 1.5px 0;width:5px;height:5px;position:absolute;top:50%;right:8px;translate:0 -70%;rotate:45deg}.bd-wrapper .bd-trigger:hover:not(:disabled){border-color:var(--bic-accent-edge)!important}.bd-wrapper .bd-trigger:disabled{cursor:not-allowed;background:var(--bic-disabled)!important;color:var(--bic-disabled-text)!important}.bd-dropdown{padding:4px;position:fixed}.bd-dropdown .bd-search{box-sizing:border-box;border:1px solid var(--bic-field-edge);border-radius:var(--bic-radius);background:var(--bic-field);width:100%;color:var(--bic-text);margin-bottom:4px;padding:5px 8px}.bd-options{overscroll-behavior:contain;max-height:240px;overflow:auto}.bd-option{border-radius:var(--bic-radius);cursor:pointer;align-items:center;gap:8px;padding:5px 8px;display:flex}.bd-option>span{overflow-wrap:anywhere;flex:1;min-width:0}.bd-option small{color:var(--bic-muted);font:11px var(--bic-mono)}.bd-option[aria-selected=true]:after{content:\"✓\";color:var(--bic-accent)}.bd-option:hover,.bd-highlighted{background:var(--bic-accent-wash)}.bd-option[aria-disabled=true]{opacity:.5;cursor:not-allowed}.impex-date-wrapper{vertical-align:middle;align-items:center;gap:4px;display:inline-flex!important}.impex-date-input{font-variant-numeric:tabular-nums;min-width:98px!important}.impex-date-wrapper .impex-date-input.invalid{border-color:var(--bic-danger)!important;box-shadow:0 0 0 3px #ffa0a038!important}.impex-date-wrapper .impex-date-btn{border:1px solid var(--bic-field-edge);border-radius:var(--bic-radius);background:var(--bic-raised);width:28px;min-height:26px;color:var(--bic-muted);cursor:pointer;place-items:center;margin:0;padding:0;display:inline-grid}.impex-date-wrapper .impex-date-btn svg{fill:none;stroke:currentColor;stroke-width:2px;stroke-linecap:round;width:15px;height:15px}.impex-date-wrapper .impex-date-btn:hover:not(:disabled){border-color:var(--bic-accent-edge);color:var(--bic-accent)}.impex-date-wrapper .impex-date-btn:disabled{opacity:.5;cursor:not-allowed}.impex-calendar-popup{text-align:center;font-variant-numeric:tabular-nums;width:248px;max-width:calc(100vw - 16px);padding:8px;position:fixed}.impex-calendar-popup button{box-sizing:border-box;border-radius:var(--bic-radius);min-width:0;color:inherit;font:inherit;cursor:pointer;box-shadow:none;text-shadow:none;background:0 0;border:0;margin:0;padding:0;line-height:1}.impex-cal-header{grid-template-columns:26px 26px minmax(0,1fr) 26px 26px;align-items:center;display:grid}.impex-cal-title{white-space:nowrap;font-weight:700}.impex-calendar-popup .impex-cal-nav{height:26px;color:var(--bic-muted);font-size:16px}.impex-cal-grid{grid-template-columns:repeat(7,minmax(0,1fr));gap:1px;margin:6px 0;display:grid}.impex-cal-grid>span{height:22px;color:var(--bic-muted);place-items:center;font-size:11px;font-weight:600;display:grid}.impex-calendar-popup .impex-cal-day{place-items:center;width:100%;height:29px;display:grid}.impex-calendar-popup .impex-cal-day.other-month{color:var(--bic-muted);opacity:.55}.impex-calendar-popup .impex-cal-day.today:not(.selected){box-shadow:inset 0 0 0 1px var(--bic-accent);color:var(--bic-accent);font-weight:700}.impex-calendar-popup button:hover:not(.selected){background:var(--bic-accent-wash)}.impex-calendar-popup .impex-cal-day.selected{background:var(--bic-accent);color:var(--bic-on-accent);font-weight:700}.impex-quick-btns{border-top:1px solid var(--bic-line);justify-content:center;gap:6px;padding-top:6px;display:flex}.impex-calendar-popup .impex-quick-btn{color:var(--bic-link);padding:6px 12px;font-weight:600}.bic-dbk-popup{position:fixed;overflow:hidden}.bic-dbk-list{overscroll-behavior:contain;max-height:280px;overflow:auto}.bic-dbk-head{border-bottom:1px solid var(--bic-line);background:var(--bic-surface-2);color:var(--bic-muted);justify-content:space-between;gap:12px;padding:6px 12px;font-size:11px;display:flex;position:sticky;top:0}.bic-dbk-option{cursor:pointer;grid-template-columns:max-content minmax(0,1fr) max-content;align-items:baseline;gap:12px;padding:8px 12px;scroll-margin-top:28px;display:grid}.bic-dbk-option+.bic-dbk-option{border-top:1px solid var(--bic-line)}.bic-dbk-option:hover,.bic-dbk-option.is-active{background:var(--bic-accent-wash)}.bic-dbk-option[aria-current]{box-shadow:inset 3px 0 var(--bic-accent)}.bic-dbk-code{min-width:62px;color:var(--bic-link);font:700 12px var(--bic-mono)}.bic-dbk-description{overflow-wrap:anywhere}.bic-dbk-rate{background:var(--bic-field);font:600 11px var(--bic-mono);font-variant-numeric:tabular-nums;border-radius:999px;padding:1px 7px}.bic-dbk-rate:empty{display:none}.bic-dbk-message{color:var(--bic-muted);padding:12px}.bic-job-search{text-align:left;vertical-align:middle;width:min(560px,75%);font:13px var(--bic-font);display:inline-block;position:relative}.bic-job-search input{box-sizing:border-box;width:100%;min-height:32px;padding:6px 10px}.bic-job-results{max-height:380px;padding:4px;position:absolute;top:calc(100% + 4px);left:0;right:0;overflow:auto}.bic-job-result{border-radius:var(--bic-radius);align-items:center;gap:8px;padding:7px 8px;display:flex}.bic-job-result+.bic-job-result{border-top:1px solid var(--bic-line)}.bic-job-result:hover,.bic-job-result:focus-within{background:var(--bic-hover)}.bic-job-result>div{overflow-wrap:anywhere;cursor:pointer;flex:1;min-width:0}.bic-job-result strong{font-variant-numeric:tabular-nums}.bic-job-result small{color:var(--bic-muted);display:block}.bic-job-result button,.bic-job-more{border:1px solid var(--bic-border-strong);border-radius:var(--bic-radius);background:var(--bic-raised);color:var(--bic-text);font:inherit;cursor:pointer;padding:4px 10px}.bic-job-result button:hover,.bic-job-more:hover{border-color:var(--bic-accent-edge);color:var(--bic-accent)}.bic-job-result .bic-job-open:is(:hover,:focus-visible){background:var(--bic-accent);color:var(--bic-on-accent)}.bic-job-message{color:var(--bic-muted);padding:9px 10px}.bic-job-more{margin:0 6px}.bic-job-hint{border-top:1px solid var(--bic-line);color:var(--bic-muted);padding:5px 10px 2px;font-size:11px}.contextMenu .bic-delete-menu a{background-image:none;position:relative;color:var(--bic-danger)!important}.contextMenu .bic-delete-menu svg{position:absolute;top:50%;left:7px;transform:translateY(-50%);stroke:currentColor!important}.contextMenu .bic-delete-menu:is(.hover,:hover) a{background-color:var(--bic-danger-bg)!important}.bic-delete-dialog{border:1px solid var(--bic-border-strong);border-radius:var(--bic-radius-lg);background:var(--bic-panel);width:min(400px,100% - 48px);color:var(--bic-text);box-shadow:var(--bic-shadow);font:14px var(--bic-font);text-align:left;padding:20px}.bic-delete-dialog::backdrop{-webkit-backdrop-filter:blur(2px);backdrop-filter:blur(2px);background:#000a}.bic-delete-dialog h2{color:var(--bic-danger);margin:0 0 10px;font-size:18px}.bic-delete-dialog p{margin:0 0 14px;line-height:1.5}.bic-delete-dialog label{color:var(--bic-muted);font-size:13px;font-weight:600;display:block}.bic-delete-dialog input{width:100%;min-height:34px;margin:6px 0 18px;display:block}.bic-delete-actions{justify-content:flex-end;gap:8px;display:flex}.bic-delete-actions button{border:1px solid var(--bic-border-strong);border-radius:var(--bic-radius);background:var(--bic-raised);color:var(--bic-text);font:600 13px var(--bic-font);cursor:pointer;padding:7px 14px}.bic-delete-actions .bic-delete-confirm{color:#fff;background:#b42318;border-color:#b42318}.bic-delete-actions .bic-delete-confirm:disabled{opacity:.45;cursor:not-allowed}.bic-product-table td{padding-top:4px;padding-bottom:4px}";
	function installFormStyle() {
		const style = document.createElement("style");
		style.textContent = [
			site_style_default,
			form_style_default,
			public_style_default,
			widgets_default
		].join("\n");
		(document.head ?? document.documentElement).append(style);
		const last = () => (document.head ?? document.documentElement).append(style);
		document.addEventListener("DOMContentLoaded", last, { once: true });
		window.addEventListener("load", last, { once: true });
	}
	var prefix$2 = "ContentPlaceHolder1_tbProduct_TabSupportingdoc_";
	var todayDate = () => {
		const parts = new Intl.DateTimeFormat("en-GB", {
			timeZone: "Asia/Kolkata",
			day: "2-digit",
			month: "2-digit",
			year: "numeric"
		}).formatToParts(new Date());
		return `${parts.find((p) => p.type === "day")?.value ?? "01"}/${parts.find((p) => p.type === "month")?.value ?? "01"}/${parts.find((p) => p.type === "year")?.value ?? "1970"}`;
	};
	function installInvoiceDate(load = async () => {
		const response = await fetch("/efrmInvoiceDetails.aspx?JobMode=Shipment", {
			credentials: "same-origin",
			signal: AbortSignal.timeout(15e3)
		});
		if (!response.ok || !new URL(response.url).pathname.toLowerCase().endsWith("/efrminvoicedetails.aspx")) throw new Error("Invoice page unavailable");
		return response.text();
	}, today = todayDate) {
		if (!/\/frmEProductMainPage\.aspx$/i.test(location.pathname)) return;
		const attempted = new WeakSet();
		const input = (id) => document.getElementById(id);
		const scan = () => {
			const issue = input(`${prefix$2}txtDocIssueDt`);
			const job = input("ContentPlaceHolder1_txtJobNo")?.value.trim();
			const invoice = document.getElementById("ContentPlaceHolder1_ddlInvNo")?.value.trim();
			const docNo = input(`${prefix$2}txtDocumentNo`);
			const irn = input(`${prefix$2}txtIRNNo`);
			const type = document.getElementById(`${prefix$2}ddldoctypecode`);
			if (!issue || attempted.has(issue) || !job || !invoice || !docNo || !irn || !type || issue.disabled || issue.readOnly || issue.value !== today() || docNo.value || irn.value || type.value) return;
			attempted.add(issue);
			let touched = false;
			issue.addEventListener("input", () => {
				touched = true;
			}, { once: true });
			load().then((html) => {
				const page = new DOMParser().parseFromString(html, "text/html");
				if (page.getElementById("ContentPlaceHolder1_txtJobNo")?.value.trim() !== job) return;
				const rows = [...page.querySelectorAll("#ContentPlaceHolder1_tbInvoice_TabPanel1_gvInvoiceDetails tr")];
				const headings = [...rows.shift()?.querySelectorAll("th") ?? []].map((cell) => cell.textContent?.trim().toLowerCase() ?? "");
				const invNoIndex = headings.findIndex((h) => /^inv\.?\s*no\.?$/i.test(h));
				const dateIndex = headings.findIndex((h) => /^date$/i.test(h));
				if (invNoIndex < 0 || dateIndex < 0) return;
				const matches = rows.filter((row) => row.cells[invNoIndex]?.textContent?.trim() === invoice);
				const date = matches.length === 1 ? matches[0]?.cells[dateIndex]?.textContent?.trim() : void 0;
				if (!date || !/^\d{2}\/\d{2}\/\d{4}$/.test(date) || touched || !issue.isConnected || issue.disabled || issue.readOnly || issue.value !== today() || docNo.value || irn.value || type.value || input("ContentPlaceHolder1_txtJobNo")?.value.trim() !== job || document.getElementById("ContentPlaceHolder1_ddlInvNo")?.value.trim() !== invoice) return;
				issue.value = date;
				issue.dispatchEvent(new Event("input", { bubbles: true }));
				issue.dispatchEvent(new Event("change", { bubbles: true }));
			}).catch(() => {});
		};
		watchDom("input, select", scan);
	}
	function openWithHandoff(path, message) {
		const tab = window.open("", "_blank");
		if (!tab) return;
		tab.name = message;
		tab.location.href = path;
	}
	function fromSameOrigin() {
		if (!document.referrer || document.referrer.startsWith(location.origin)) return true;
		try {
			return window.opener?.location.origin === location.origin;
		} catch {
			return false;
		}
	}
	function takeHandoff(prefix) {
		if (!window.name.startsWith(prefix) || !fromSameOrigin()) return null;
		const message = window.name.slice(prefix.length);
		window.name = "";
		return message;
	}
	var deletePath = "/frmDeleteJobNo.aspx";
	var prefix$1 = "better-impexcube-delete:";
	var jobPattern$1 = /^[A-Za-z0-9/_-]{1,100}$/;
	var openDelete = (job) => openWithHandoff(deletePath, `${prefix$1}open:${job}`);
	function element(tag, className, ...children) {
		const node = document.createElement(tag);
		if (className) node.className = className;
		node.append(...children);
		return node;
	}
	function confirmDelete(job, input, native) {
		const typed = element("input", "bic-delete-confirm-input");
		typed.type = "text";
		typed.autocomplete = "off";
		typed.spellcheck = false;
		const cancel = element("button", "bic-delete-cancel", "Cancel");
		const confirm = element("button", "bic-delete-confirm", "Delete job");
		cancel.type = confirm.type = "button";
		confirm.disabled = true;
		const dialog = element("dialog", "bic-delete-dialog", element("h2", "", "Delete job?"), element("p", "", "This will delete ", element("strong", "", job), ". Check the job details on this page before continuing."), element("label", "", "Type the job number to confirm", typed), element("div", "bic-delete-actions", cancel, confirm));
		dialog.setAttribute("closedby", "any");
		const valid = () => typed.value.trim() === job && input.value.trim() === job;
		const update = () => {
			confirm.disabled = !valid();
		};
		typed.addEventListener("input", update);
		input.addEventListener("input", update);
		cancel.addEventListener("click", () => dialog.close());
		dialog.addEventListener("close", () => dialog.remove());
		confirm.addEventListener("click", () => {
			if (!valid()) return;
			confirm.disabled = true;
			native.click();
			update();
		});
		document.body.append(dialog);
		dialog.showModal();
		typed.focus();
	}
	function installJobDelete(open = openDelete) {
		if (location.pathname.toLowerCase() === deletePath.toLowerCase()) {
			const handoff = takeHandoff(prefix$1);
			if (handoff === null) return;
			const separator = handoff.indexOf(":");
			const phase = handoff.slice(0, separator);
			const job = handoff.slice(separator + 1);
			if (separator < 0 || !jobPattern$1.test(job)) return;
			const input = document.querySelector("#ContentPlaceHolder1_txtJobno");
			const go = document.querySelector("#ContentPlaceHolder1_btngo");
			const native = document.querySelector("#ContentPlaceHolder1_btnChangeFyear");
			if (phase === "open" && input && go && input.form) {
				input.value = job;
				window.name = `${prefix$1}loaded:${job}`;
				input.form.requestSubmit(go);
			} else if (phase === "loaded" && input?.value === job && native) confirmDelete(job, input, native);
			return;
		}
		if (location.pathname.toLowerCase() !== "/efrmjobdetails.aspx") return;
		const menu = document.querySelector("#myMenu");
		const grid = document.querySelector("#ContentPlaceHolder1_gvJobNo");
		if (!menu || !grid || menu.querySelector(".bic-delete-menu")) return;
		let job = "";
		const selectRow = (event) => {
			job = event.target.closest("tr")?.querySelector(".jobnomenu")?.textContent?.trim() ?? "";
		};
		grid.addEventListener("mousedown", selectRow, true);
		grid.addEventListener("contextmenu", selectRow, true);
		const item = document.createElement("li");
		const link = element("a", "", icon("M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 10v6M14 10v6"), "Delete job");
		link.href = "#";
		item.append(link);
		item.className = "bic-delete-menu";
		item.addEventListener("click", (event) => {
			event.preventDefault();
			event.stopImmediatePropagation();
			if (job) open(job);
		}, true);
		menu.append(item);
	}
	function isArray(value) {
		return !Array.isArray ? getTag(value) === "[object Array]" : Array.isArray(value);
	}
	function baseToString(value) {
		if (typeof value == "string") return value;
		if (typeof value === "bigint") return value.toString();
		const result = value + "";
		return result == "0" && 1 / value == -1e400 ? "-0" : result;
	}
	function toString(value) {
		return value == null ? "" : baseToString(value);
	}
	function isString(value) {
		return typeof value === "string";
	}
	function isNumber(value) {
		return typeof value === "number";
	}
	function isBoolean(value) {
		return value === true || value === false || isObjectLike(value) && getTag(value) == "[object Boolean]";
	}
	function isObject(value) {
		return typeof value === "object";
	}
	function isObjectLike(value) {
		return isObject(value) && value !== null;
	}
	function isDefined(value) {
		return value !== void 0 && value !== null;
	}
	function isBlank(value) {
		return !value.trim().length;
	}
	function getTag(value) {
		return value == null ? value === void 0 ? "[object Undefined]" : "[object Null]" : Object.prototype.toString.call(value);
	}
	var EXTENDED_SEARCH_UNAVAILABLE = "Extended search is not available";
	var LOGICAL_SEARCH_UNAVAILABLE = "Logical search is not available";
	var TOKEN_SEARCH_UNAVAILABLE = "Token search is not available";
	var INCORRECT_INDEX_TYPE = "Incorrect 'index' type";
	var INVALID_DOC_INDEX = "Invalid doc index: must be a non-negative integer within the bounds of the docs array";
	var LOGICAL_SEARCH_INVALID_QUERY_FOR_KEY = (key) => `Invalid value for key ${key}`;
	var PATTERN_LENGTH_TOO_LARGE = (max) => `Pattern length exceeds max of ${max}.`;
	var MISSING_KEY_PROPERTY = (name) => `Missing ${name} property in key`;
	var INVALID_KEY_WEIGHT_VALUE = (key) => `Property 'weight' in key '${key}' must be a positive integer`;
	var FUSE_MATCH_TOKEN_SEARCH_UNSUPPORTED = "Fuse.match does not support useTokenSearch: token search requires corpus-level statistics (df, fieldCount) that a one-off string comparison does not have. Use new Fuse(...).search(...) instead.";
	var hasOwn = Object.prototype.hasOwnProperty;
	var KeyStore = class {
		constructor(keys) {
			this._keys = [];
			this._keyMap = {};
			let totalWeight = 0;
			keys.forEach((key) => {
				const obj = createKey(key);
				this._keys.push(obj);
				this._keyMap[obj.id] = obj;
				totalWeight += obj.weight;
			});
			this._keys.forEach((key) => {
				key.weight /= totalWeight;
			});
		}
		get(keyId) {
			return this._keyMap[keyId];
		}
		keys() {
			return this._keys;
		}
		toJSON() {
			return JSON.stringify(this._keys);
		}
	};
	function createKey(key) {
		let path = null;
		let id = null;
		let src = null;
		let weight = 1;
		let getFn = null;
		if (isString(key) || isArray(key)) {
			src = key;
			path = createKeyPath(key);
			id = createKeyId(key);
		} else {
			if (!hasOwn.call(key, "name")) throw new Error(MISSING_KEY_PROPERTY("name"));
			const name = key.name;
			src = name;
			if (hasOwn.call(key, "weight") && key.weight !== void 0) {
				weight = key.weight;
				if (weight <= 0) throw new Error(INVALID_KEY_WEIGHT_VALUE(createKeyId(name)));
			}
			path = createKeyPath(name);
			id = createKeyId(name);
			getFn = key.getFn ?? null;
		}
		return {
			path,
			id,
			weight,
			src,
			getFn
		};
	}
	function createKeyPath(key) {
		return isArray(key) ? key : key.split(".");
	}
	function createKeyId(key) {
		return isArray(key) ? key.join(".") : key;
	}
	function get(obj, path) {
		const list = [];
		let arr = false;
		const deepGet = (obj, path, index, arrayIndex) => {
			if (!isDefined(obj)) return;
			if (!path[index]) list.push(arrayIndex !== void 0 ? {
				v: obj,
				i: arrayIndex
			} : obj);
			else {
				const value = obj[path[index]];
				if (!isDefined(value)) return;
				if (index === path.length - 1 && (isString(value) || isNumber(value) || isBoolean(value) || typeof value === "bigint")) list.push(arrayIndex !== void 0 ? {
					v: toString(value),
					i: arrayIndex
				} : toString(value));
				else if (isArray(value)) {
					arr = true;
					for (let i = 0, len = value.length; i < len; i += 1) deepGet(value[i], path, index + 1, i);
				} else if (path.length) deepGet(value, path, index + 1, arrayIndex);
			}
		};
		deepGet(obj, isString(path) ? path.split(".") : path, 0);
		return arr ? list : list[0];
	}
	var MatchOptions = {
		includeMatches: false,
		findAllMatches: false,
		minMatchCharLength: 1
	};
	var BasicOptions = {
		isCaseSensitive: false,
		ignoreDiacritics: false,
		includeScore: false,
		keys: [],
		shouldSort: true,
		sortFn: (a, b) => a.score === b.score ? a.idx < b.idx ? -1 : 1 : a.score < b.score ? -1 : 1
	};
	var FuzzyOptions = {
		location: 0,
		threshold: .6,
		distance: 100
	};
	var AdvancedOptions = {
		useExtendedSearch: false,
		useTokenSearch: false,
		tokenize: void 0,
		tokenMatch: "any",
		getFn: get,
		ignoreLocation: false,
		ignoreFieldNorm: false,
		fieldNormWeight: 1
	};
	var Config = Object.freeze({
		...BasicOptions,
		...MatchOptions,
		...FuzzyOptions,
		...AdvancedOptions
	});
	function isWordSeparator(code) {
		return code >= 9 && code <= 13 || code === 32 || code === 160;
	}
	function norm(weight = 1, mantissa = 3) {
		const cache = new Map();
		const m = Math.pow(10, mantissa);
		return {
			get(value) {
				let numTokens = 0;
				let inWord = false;
				for (let i = 0; i < value.length; i++) if (!isWordSeparator(value.charCodeAt(i))) {
					if (!inWord) {
						numTokens++;
						inWord = true;
					}
				} else inWord = false;
				if (numTokens === 0) numTokens = 1;
				if (cache.has(numTokens)) return cache.get(numTokens);
				const n = Math.round(m / Math.pow(numTokens, .5 * weight)) / m;
				cache.set(numTokens, n);
				return n;
			},
			clear() {
				cache.clear();
			}
		};
	}
	var FuseIndex = class {
		constructor({ getFn = Config.getFn, fieldNormWeight = Config.fieldNormWeight } = {}) {
			this.norm = norm(fieldNormWeight, 3);
			this.getFn = getFn;
			this.isCreated = false;
			this.docs = [];
			this.keys = [];
			this._keysMap = {};
			this.setIndexRecords();
		}
		setSources(docs = []) {
			this.docs = docs;
		}
		setIndexRecords(records = []) {
			this.records = records;
		}
		setKeys(keys = []) {
			this.keys = keys;
			this._keysMap = {};
			keys.forEach((key, idx) => {
				this._keysMap[key.id] = idx;
			});
		}
		create() {
			if (this.isCreated || !this.docs.length) return;
			this.isCreated = true;
			const len = this.docs.length;
			this.records = new Array(len);
			let recordCount = 0;
			if (isString(this.docs[0])) for (let i = 0; i < len; i++) {
				const record = this._createStringRecord(this.docs[i], i);
				if (record) this.records[recordCount++] = record;
			}
			else for (let i = 0; i < len; i++) this.records[recordCount++] = this._createObjectRecord(this.docs[i], i);
			this.records.length = recordCount;
			this.norm.clear();
		}
		add(doc, docIndex) {
			if (!Number.isInteger(docIndex) || docIndex < 0) throw new Error(INVALID_DOC_INDEX);
			if (isString(doc)) {
				const record = this._createStringRecord(doc, docIndex);
				if (record) this.records.push(record);
				return record;
			}
			const record = this._createObjectRecord(doc, docIndex);
			this.records.push(record);
			return record;
		}
		removeAt(idx) {
			if (!Number.isInteger(idx) || idx < 0) throw new Error(INVALID_DOC_INDEX);
			for (let i = 0, len = this.records.length; i < len; i += 1) if (this.records[i].i === idx) {
				this.records.splice(i, 1);
				break;
			}
			for (let i = 0, len = this.records.length; i < len; i += 1) if (this.records[i].i > idx) this.records[i].i -= 1;
		}
		removeAll(indices) {
			const toRemove = new Set();
			for (const v of indices) if (Number.isInteger(v) && v >= 0) toRemove.add(v);
			if (toRemove.size === 0) return;
			this.records = this.records.filter((r) => !toRemove.has(r.i));
			const sorted = Array.from(toRemove).sort((a, b) => a - b);
			for (const record of this.records) {
				let lo = 0;
				let hi = sorted.length;
				while (lo < hi) {
					const mid = lo + hi >>> 1;
					if (sorted[mid] < record.i) lo = mid + 1;
					else hi = mid;
				}
				record.i -= lo;
			}
		}
		getValueForItemAtKeyId(item, keyId) {
			return item[this._keysMap[keyId]];
		}
		size() {
			return this.records.length;
		}
		_createStringRecord(doc, docIndex) {
			if (!isDefined(doc) || isBlank(doc)) return null;
			return {
				v: doc,
				i: docIndex,
				n: this.norm.get(doc)
			};
		}
		_createObjectRecord(doc, docIndex) {
			const record = {
				i: docIndex,
				$: {}
			};
			for (let keyIndex = 0, keyLen = this.keys.length; keyIndex < keyLen; keyIndex++) {
				const key = this.keys[keyIndex];
				const value = key.getFn ? key.getFn(doc) : this.getFn(doc, key.path);
				if (!isDefined(value)) continue;
				if (isArray(value)) {
					const subRecords = [];
					for (let i = 0, len = value.length; i < len; i += 1) {
						const item = value[i];
						if (!isDefined(item)) continue;
						if (isString(item)) {
							if (!isBlank(item)) {
								const subRecord = {
									v: item,
									i,
									n: this.norm.get(item)
								};
								subRecords.push(subRecord);
							}
						} else if (isDefined(item.v)) {
							const text = isString(item.v) ? item.v : toString(item.v);
							if (!isBlank(text)) {
								const subRecord = {
									v: text,
									i: item.i,
									n: this.norm.get(text)
								};
								subRecords.push(subRecord);
							}
						}
					}
					record.$[keyIndex] = subRecords;
				} else if (isString(value) && !isBlank(value)) {
					const subRecord = {
						v: value,
						n: this.norm.get(value)
					};
					record.$[keyIndex] = subRecord;
				}
			}
			return record;
		}
		toJSON() {
			return {
				keys: this.keys.map(({ getFn, ...key }) => key),
				records: this.records
			};
		}
	};
	function createIndex(keys, docs, { getFn = Config.getFn, fieldNormWeight = Config.fieldNormWeight } = {}) {
		const myIndex = new FuseIndex({
			getFn,
			fieldNormWeight
		});
		myIndex.setKeys(keys.map(createKey));
		myIndex.setSources(docs);
		myIndex.create();
		return myIndex;
	}
	function parseIndex(data, { getFn = Config.getFn, fieldNormWeight = Config.fieldNormWeight } = {}) {
		const { keys, records } = data;
		const myIndex = new FuseIndex({
			getFn,
			fieldNormWeight
		});
		myIndex.setKeys(keys);
		myIndex.setIndexRecords(records);
		return myIndex;
	}
	function convertMaskToIndices(matchmask = [], minMatchCharLength = Config.minMatchCharLength) {
		const indices = [];
		let start = -1;
		let end = -1;
		let i = 0;
		for (let len = matchmask.length; i < len; i += 1) {
			const match = matchmask[i];
			if (match && start === -1) start = i;
			else if (!match && start !== -1) {
				end = i - 1;
				if (end - start + 1 >= minMatchCharLength) indices.push([start, end]);
				start = -1;
			}
		}
		if (matchmask[i - 1] && i - start >= minMatchCharLength) indices.push([start, i - 1]);
		return indices;
	}
	function search(text, pattern, patternAlphabet, { location = Config.location, distance = Config.distance, threshold = Config.threshold, findAllMatches = Config.findAllMatches, minMatchCharLength = Config.minMatchCharLength, includeMatches = Config.includeMatches, ignoreLocation = Config.ignoreLocation } = {}) {
		if (pattern.length > 32) throw new Error(PATTERN_LENGTH_TOO_LARGE(32));
		const patternLen = pattern.length;
		const textLen = text.length;
		const expectedLocation = Math.max(0, Math.min(location, textLen));
		let currentThreshold = threshold;
		let bestLocation = expectedLocation;
		const calcScore = (errors, currentLocation) => {
			const accuracy = errors / patternLen;
			if (ignoreLocation) return accuracy;
			const proximity = Math.abs(expectedLocation - currentLocation);
			if (!distance) return proximity ? 1 : accuracy;
			return accuracy + proximity / distance;
		};
		const computeMatches = minMatchCharLength > 1 || includeMatches;
		const matchMask = computeMatches ? Array(textLen) : [];
		let index;
		while ((index = text.indexOf(pattern, bestLocation)) > -1) {
			const score = calcScore(0, index);
			currentThreshold = Math.min(score, currentThreshold);
			bestLocation = index + patternLen;
			if (computeMatches) {
				let i = 0;
				while (i < patternLen) {
					matchMask[index + i] = 1;
					i += 1;
				}
			}
		}
		bestLocation = -1;
		let lastBitArr = [];
		let finalScore = 1;
		let bestErrors = 0;
		let binMax = patternLen + textLen;
		const mask = 1 << patternLen - 1;
		for (let i = 0; i < patternLen; i += 1) {
			let binMin = 0;
			let binMid = binMax;
			while (binMin < binMid) {
				if (calcScore(i, expectedLocation + binMid) <= currentThreshold) binMin = binMid;
				else binMax = binMid;
				binMid = Math.floor((binMax - binMin) / 2 + binMin);
			}
			binMax = binMid;
			let start = Math.max(1, expectedLocation - binMid + 1);
			const finish = findAllMatches ? textLen : Math.min(expectedLocation + binMid, textLen) + patternLen;
			const bitArr = Array(finish + 2);
			bitArr[finish + 1] = (1 << i) - 1;
			for (let j = finish; j >= start; j -= 1) {
				const currentLocation = j - 1;
				const charMatch = patternAlphabet[text[currentLocation]];
				bitArr[j] = (bitArr[j + 1] << 1 | 1) & charMatch;
				if (i) bitArr[j] |= (lastBitArr[j + 1] | lastBitArr[j]) << 1 | 1 | lastBitArr[j + 1];
				if (bitArr[j] & mask) {
					finalScore = calcScore(i, currentLocation);
					if (finalScore <= currentThreshold) {
						currentThreshold = finalScore;
						bestLocation = currentLocation;
						bestErrors = i;
						if (bestLocation <= expectedLocation) break;
						start = Math.max(1, 2 * expectedLocation - bestLocation);
					}
				}
			}
			if (calcScore(i + 1, expectedLocation) > currentThreshold) break;
			lastBitArr = bitArr;
		}
		if (computeMatches && bestLocation >= 0) {
			const matchEnd = Math.min(textLen - 1, bestLocation + patternLen - 1 + bestErrors);
			for (let k = bestLocation; k <= matchEnd; k += 1) if (patternAlphabet[text[k]]) matchMask[k] = 1;
		}
		const result = {
			isMatch: bestLocation >= 0,
			score: Math.max(.001, finalScore)
		};
		if (computeMatches) {
			const indices = convertMaskToIndices(matchMask, minMatchCharLength);
			if (!indices.length) result.isMatch = false;
			else if (includeMatches) result.indices = indices;
		}
		return result;
	}
	function createPatternAlphabet(pattern) {
		const mask = {};
		for (let i = 0, len = pattern.length; i < len; i += 1) {
			const char = pattern.charAt(i);
			mask[char] = (mask[char] || 0) | 1 << len - i - 1;
		}
		return mask;
	}
	function mergeIndices(indices) {
		if (indices.length <= 1) return indices;
		indices.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
		const merged = [indices[0]];
		for (let i = 1, len = indices.length; i < len; i += 1) {
			const last = merged[merged.length - 1];
			const curr = indices[i];
			if (curr[0] <= last[1] + 1) last[1] = Math.max(last[1], curr[1]);
			else merged.push(curr);
		}
		return merged;
	}
	var NON_DECOMPOSABLE_MAP = {
		"ł": "l",
		"Ł": "L",
		"đ": "d",
		"Đ": "D",
		"ø": "o",
		"Ø": "O",
		"ħ": "h",
		"Ħ": "H",
		"ŧ": "t",
		"Ŧ": "T",
		"ı": "i",
		"ß": "ss"
	};
	var NON_DECOMPOSABLE_RE = new RegExp("[" + Object.keys(NON_DECOMPOSABLE_MAP).join("") + "]", "g");
	var stripDiacritics = typeof String.prototype.normalize === "function" ? (str) => str.normalize("NFD").replace(/[\u0300-\u036F\u0483-\u0489\u0591-\u05BD\u05BF\u05C1\u05C2\u05C4\u05C5\u05C7\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06DC\u06DF-\u06E4\u06E7\u06E8\u06EA-\u06ED\u0711\u0730-\u074A\u07A6-\u07B0\u07EB-\u07F3\u07FD\u0816-\u0819\u081B-\u0823\u0825-\u0827\u0829-\u082D\u0859-\u085B\u08D3-\u08E1\u08E3-\u0903\u093A-\u093C\u093E-\u094F\u0951-\u0957\u0962\u0963\u0981-\u0983\u09BC\u09BE-\u09C4\u09C7\u09C8\u09CB-\u09CD\u09D7\u09E2\u09E3\u09FE\u0A01-\u0A03\u0A3C\u0A3E-\u0A42\u0A47\u0A48\u0A4B-\u0A4D\u0A51\u0A70\u0A71\u0A75\u0A81-\u0A83\u0ABC\u0ABE-\u0AC5\u0AC7-\u0AC9\u0ACB-\u0ACD\u0AE2\u0AE3\u0AFA-\u0AFF\u0B01-\u0B03\u0B3C\u0B3E-\u0B44\u0B47\u0B48\u0B4B-\u0B4D\u0B56\u0B57\u0B62\u0B63\u0B82\u0BBE-\u0BC2\u0BC6-\u0BC8\u0BCA-\u0BCD\u0BD7\u0C00-\u0C04\u0C3E-\u0C44\u0C46-\u0C48\u0C4A-\u0C4D\u0C55\u0C56\u0C62\u0C63\u0C81-\u0C83\u0CBC\u0CBE-\u0CC4\u0CC6-\u0CC8\u0CCA-\u0CCD\u0CD5\u0CD6\u0CE2\u0CE3\u0D00-\u0D03\u0D3B\u0D3C\u0D3E-\u0D44\u0D46-\u0D48\u0D4A-\u0D4D\u0D57\u0D62\u0D63\u0D82\u0D83\u0DCA\u0DCF-\u0DD4\u0DD6\u0DD8-\u0DDF\u0DF2\u0DF3\u0E31\u0E34-\u0E3A\u0E47-\u0E4E\u0EB1\u0EB4-\u0EB9\u0EBB\u0EBC\u0EC8-\u0ECD\u0F18\u0F19\u0F35\u0F37\u0F39\u0F3E\u0F3F\u0F71-\u0F84\u0F86\u0F87\u0F8D-\u0F97\u0F99-\u0FBC\u0FC6\u102B-\u103E\u1056-\u1059\u105E-\u1060\u1062-\u1064\u1067-\u106D\u1071-\u1074\u1082-\u108D\u108F\u109A-\u109D\u135D-\u135F\u1712-\u1714\u1732-\u1734\u1752\u1753\u1772\u1773\u17B4-\u17D3\u17DD\u180B-\u180D\u1885\u1886\u18A9\u1920-\u192B\u1930-\u193B\u1A17-\u1A1B\u1A55-\u1A5E\u1A60-\u1A7C\u1A7F\u1AB0-\u1ABE\u1B00-\u1B04\u1B34-\u1B44\u1B6B-\u1B73\u1B80-\u1B82\u1BA1-\u1BAD\u1BE6-\u1BF3\u1C24-\u1C37\u1CD0-\u1CD2\u1CD4-\u1CE8\u1CED\u1CF2-\u1CF4\u1CF7-\u1CF9\u1DC0-\u1DF9\u1DFB-\u1DFF\u20D0-\u20F0\u2CEF-\u2CF1\u2D7F\u2DE0-\u2DFF\u302A-\u302F\u3099\u309A\uA66F-\uA672\uA674-\uA67D\uA69E\uA69F\uA6F0\uA6F1\uA802\uA806\uA80B\uA823-\uA827\uA880\uA881\uA8B4-\uA8C5\uA8E0-\uA8F1\uA8FF\uA926-\uA92D\uA947-\uA953\uA980-\uA983\uA9B3-\uA9C0\uA9E5\uAA29-\uAA36\uAA43\uAA4C\uAA4D\uAA7B-\uAA7D\uAAB0\uAAB2-\uAAB4\uAAB7\uAAB8\uAABE\uAABF\uAAC1\uAAEB-\uAAEF\uAAF5\uAAF6\uABE3-\uABEA\uABEC\uABED\uFB1E\uFE00-\uFE0F\uFE20-\uFE2F]/g, "").replace(NON_DECOMPOSABLE_RE, (ch) => NON_DECOMPOSABLE_MAP[ch]) : (str) => str;
	var BitapSearch = class {
		constructor(pattern, { location = Config.location, threshold = Config.threshold, distance = Config.distance, includeMatches = Config.includeMatches, findAllMatches = Config.findAllMatches, minMatchCharLength = Config.minMatchCharLength, isCaseSensitive = Config.isCaseSensitive, ignoreDiacritics = Config.ignoreDiacritics, ignoreLocation = Config.ignoreLocation } = {}) {
			this.options = {
				location,
				threshold,
				distance,
				includeMatches,
				findAllMatches,
				minMatchCharLength,
				isCaseSensitive,
				ignoreDiacritics,
				ignoreLocation
			};
			pattern = isCaseSensitive ? pattern : pattern.toLowerCase();
			pattern = ignoreDiacritics ? stripDiacritics(pattern) : pattern;
			this.pattern = pattern;
			this.chunks = [];
			if (!this.pattern.length) return;
			const addChunk = (pattern, startIndex) => {
				this.chunks.push({
					pattern,
					alphabet: createPatternAlphabet(pattern),
					startIndex
				});
			};
			const len = this.pattern.length;
			if (len > 32) {
				let i = 0;
				const remainder = len % 32;
				const end = len - remainder;
				while (i < end) {
					addChunk(this.pattern.substr(i, 32), i);
					i += 32;
				}
				if (remainder) {
					const startIndex = len - 32;
					addChunk(this.pattern.substr(startIndex), startIndex);
				}
			} else addChunk(this.pattern, 0);
		}
		searchIn(text) {
			const { isCaseSensitive, ignoreDiacritics, includeMatches } = this.options;
			text = isCaseSensitive ? text : text.toLowerCase();
			text = ignoreDiacritics ? stripDiacritics(text) : text;
			if (this.pattern === text) {
				if (text.length < this.options.minMatchCharLength) return {
					isMatch: false,
					score: 1
				};
				const result = {
					isMatch: true,
					score: 0
				};
				if (includeMatches) result.indices = [[0, text.length - 1]];
				return result;
			}
			const { location, distance, threshold, findAllMatches, minMatchCharLength, ignoreLocation } = this.options;
			const allIndices = [];
			let totalScore = 0;
			let hasMatches = false;
			this.chunks.forEach(({ pattern, alphabet, startIndex }) => {
				const { isMatch, score, indices } = search(text, pattern, alphabet, {
					location: location + startIndex,
					distance,
					threshold,
					findAllMatches,
					minMatchCharLength,
					includeMatches,
					ignoreLocation
				});
				if (isMatch) hasMatches = true;
				totalScore += score;
				if (isMatch && indices) allIndices.push(...indices);
			});
			const result = {
				isMatch: hasMatches,
				score: hasMatches ? totalScore / this.chunks.length : 1
			};
			if (hasMatches && includeMatches) result.indices = mergeIndices(allIndices);
			return result;
		}
	};
	var registeredSearchers = [];
	function register(...args) {
		registeredSearchers.push(...args);
	}
	function createSearcher(pattern, options) {
		for (let i = 0, len = registeredSearchers.length; i < len; i += 1) {
			const searcherClass = registeredSearchers[i];
			if (searcherClass.condition(pattern, options)) return new searcherClass(pattern, options);
		}
		return new BitapSearch(pattern, options);
	}
	var LogicalOperator = {
		AND: "$and",
		OR: "$or"
	};
	var KeyType = {
		PATH: "$path",
		PATTERN: "$val"
	};
	var isExpression = (query) => !!(query[LogicalOperator.AND] || query[LogicalOperator.OR]);
	var isPath = (query) => !!query[KeyType.PATH];
	var isLeaf = (query) => !isArray(query) && isObject(query) && !isExpression(query);
	var convertToExplicit = (query) => ({ [LogicalOperator.AND]: Object.keys(query).map((key) => ({ [key]: query[key] })) });
	function parse(query, options, { auto = true } = {}) {
		const next = (query) => {
			if (isString(query)) {
				const obj = {
					keyId: null,
					pattern: query
				};
				if (auto) obj.searcher = createSearcher(query, options);
				return obj;
			}
			const keys = Object.keys(query);
			const isQueryPath = isPath(query);
			if (!isQueryPath && keys.length > 1 && !isExpression(query)) return next(convertToExplicit(query));
			if (isLeaf(query)) {
				const key = isQueryPath ? query[KeyType.PATH] : keys[0];
				const pattern = isQueryPath ? query[KeyType.PATTERN] : query[key];
				if (!isString(pattern)) throw new Error(LOGICAL_SEARCH_INVALID_QUERY_FOR_KEY(key));
				const obj = {
					keyId: createKeyId(key),
					pattern
				};
				if (auto) obj.searcher = createSearcher(pattern, options);
				return obj;
			}
			const node = {
				children: [],
				operator: keys[0]
			};
			keys.forEach((key) => {
				const value = query[key];
				if (isArray(value)) value.forEach((item) => {
					node.children.push(next(item));
				});
			});
			return node;
		};
		if (!isExpression(query)) query = convertToExplicit(query);
		return next(query);
	}
	function computeScoreSingle(matches, { ignoreFieldNorm = Config.ignoreFieldNorm }) {
		let totalScore = 1;
		matches.forEach(({ key, norm, score }) => {
			const weight = key ? key.weight : null;
			totalScore *= Math.pow(score === 0 && weight ? Number.EPSILON : score, (weight || 1) * (ignoreFieldNorm ? 1 : norm));
		});
		return totalScore;
	}
	function computeScore(results, { ignoreFieldNorm = Config.ignoreFieldNorm }) {
		results.forEach((result) => {
			result.score = computeScoreSingle(result.matches, { ignoreFieldNorm });
		});
	}
	var MaxHeap = class {
		constructor(limit, comparator) {
			this.limit = limit;
			this.heap = [];
			this.comparator = comparator;
		}
		get size() {
			return this.heap.length;
		}
		insert(item) {
			if (this.size < this.limit) {
				this.heap.push(item);
				this._bubbleUp(this.size - 1);
			} else if (this.comparator(item, this.heap[0]) < 0) {
				this.heap[0] = item;
				this._sinkDown(0);
			}
		}
		extractSorted() {
			return this.heap.sort(this.comparator);
		}
		_bubbleUp(i) {
			const heap = this.heap;
			while (i > 0) {
				const parent = i - 1 >> 1;
				if (this.comparator(heap[i], heap[parent]) <= 0) break;
				const tmp = heap[i];
				heap[i] = heap[parent];
				heap[parent] = tmp;
				i = parent;
			}
		}
		_sinkDown(i) {
			const heap = this.heap;
			const len = heap.length;
			let largest = i;
			do {
				i = largest;
				const left = 2 * i + 1;
				const right = 2 * i + 2;
				if (left < len && this.comparator(heap[left], heap[largest]) > 0) largest = left;
				if (right < len && this.comparator(heap[right], heap[largest]) > 0) largest = right;
				if (largest !== i) {
					const tmp = heap[i];
					heap[i] = heap[largest];
					heap[largest] = tmp;
				}
			} while (largest !== i);
		}
	};
	function formatMatches(result) {
		const matches = [];
		result.matches.forEach((match) => {
			if (!isDefined(match.indices) || !match.indices.length) return;
			const obj = {
				indices: match.indices,
				value: match.value
			};
			if (match.key) obj.key = match.key.id;
			if (match.idx > -1) obj.refIndex = match.idx;
			matches.push(obj);
		});
		return matches;
	}
	function format(results, docs, { includeMatches = Config.includeMatches, includeScore = Config.includeScore } = {}) {
		return results.map((result) => {
			const { idx } = result;
			const data = {
				item: docs[idx],
				refIndex: idx
			};
			if (includeMatches) data.matches = formatMatches(result);
			if (includeScore) data.score = result.score;
			return data;
		});
	}
	var DEFAULT_TOKEN = /[\p{L}\p{M}\p{N}_]+/gu;
	var warned = new WeakSet();
	function warnNonGlobal(regex) {
		if (!warned.has(regex)) {
			warned.add(regex);
			console.warn(`[Fuse] tokenize regex ${regex} lacks the global flag; only the first match per text will be returned. Add the 'g' flag.`);
		}
	}
	function resolveTokenize(tokenize) {
		if (typeof tokenize === "function") {
			let validated = false;
			return (text) => {
				const result = tokenize(text);
				if (!validated) {
					validated = true;
					if (!Array.isArray(result) || result.some((t) => typeof t !== "string")) throw new Error(`[Fuse] tokenize function must return string[]; received ${Array.isArray(result) ? "array containing non-strings" : typeof result}.`);
				}
				return result;
			};
		}
		if (tokenize instanceof RegExp) {
			if (!tokenize.global) warnNonGlobal(tokenize);
			return (text) => text.match(tokenize) || [];
		}
		return (text) => text.match(DEFAULT_TOKEN) || [];
	}
	function createAnalyzer({ isCaseSensitive = false, ignoreDiacritics = false, tokenize } = {}) {
		const tokenizeFn = resolveTokenize(tokenize);
		return { tokenize(text) {
			if (!isCaseSensitive) text = text.toLowerCase();
			if (ignoreDiacritics) text = stripDiacritics(text);
			return tokenizeFn(text);
		} };
	}
	function addField(index, text, docIdx, analyzer) {
		const tokens = analyzer.tokenize(text);
		if (!tokens.length) return;
		index.fieldCount++;
		index.docFieldCount.set(docIdx, (index.docFieldCount.get(docIdx) || 0) + 1);
		const distinctTerms = new Set(tokens);
		let perDocTerms = index.docTermFieldHits.get(docIdx);
		if (!perDocTerms) {
			perDocTerms = new Map();
			index.docTermFieldHits.set(docIdx, perDocTerms);
		}
		for (const term of distinctTerms) {
			perDocTerms.set(term, (perDocTerms.get(term) || 0) + 1);
			index.df.set(term, (index.df.get(term) || 0) + 1);
		}
	}
	function ingestRecord(index, record, keyCount, analyzer) {
		const { i: docIdx, v, $: fields } = record;
		if (v !== void 0) {
			addField(index, v, docIdx, analyzer);
			return;
		}
		if (!fields) return;
		for (let keyIdx = 0; keyIdx < keyCount; keyIdx++) {
			const value = fields[keyIdx];
			if (!value) continue;
			if (Array.isArray(value)) for (const sub of value) addField(index, sub.v, docIdx, analyzer);
			else addField(index, value.v, docIdx, analyzer);
		}
	}
	function buildInvertedIndex(records, keyCount, analyzer) {
		const index = {
			fieldCount: 0,
			df: new Map(),
			docFieldCount: new Map(),
			docTermFieldHits: new Map()
		};
		for (const record of records) ingestRecord(index, record, keyCount, analyzer);
		return index;
	}
	function addToInvertedIndex(index, record, keyCount, analyzer) {
		ingestRecord(index, record, keyCount, analyzer);
	}
	function removeFromInvertedIndex(index, docIdx) {
		const fieldCount = index.docFieldCount.get(docIdx);
		if (fieldCount === void 0) return;
		index.fieldCount -= fieldCount;
		index.docFieldCount.delete(docIdx);
		const perDocTerms = index.docTermFieldHits.get(docIdx);
		if (!perDocTerms) return;
		for (const [term, hits] of perDocTerms) {
			const next = (index.df.get(term) || 0) - hits;
			if (next <= 0) index.df.delete(term);
			else index.df.set(term, next);
		}
		index.docTermFieldHits.delete(docIdx);
	}
	function removeAndShiftInvertedIndex(index, removedIndices) {
		if (removedIndices.length === 0) return;
		const sorted = Array.from(new Set(removedIndices)).sort((a, b) => a - b);
		for (const idx of sorted) removeFromInvertedIndex(index, idx);
		const shift = (oldIdx) => {
			let lo = 0;
			let hi = sorted.length;
			while (lo < hi) {
				const mid = lo + hi >>> 1;
				if (sorted[mid] < oldIdx) lo = mid + 1;
				else hi = mid;
			}
			return oldIdx - lo;
		};
		const firstRemoved = sorted[0];
		const shiftedDocFieldCount = new Map();
		for (const [oldKey, count] of index.docFieldCount) shiftedDocFieldCount.set(oldKey > firstRemoved ? shift(oldKey) : oldKey, count);
		index.docFieldCount = shiftedDocFieldCount;
		const shiftedDocTermFieldHits = new Map();
		for (const [oldKey, terms] of index.docTermFieldHits) shiftedDocTermFieldHits.set(oldKey > firstRemoved ? shift(oldKey) : oldKey, terms);
		index.docTermFieldHits = shiftedDocTermFieldHits;
	}
	var Fuse = class {
		constructor(docs, options, index) {
			this.options = {
				...Config,
				...options
			};
			if (this.options.useExtendedSearch && true) throw new Error(EXTENDED_SEARCH_UNAVAILABLE);
			if (this.options.useTokenSearch && true) throw new Error(TOKEN_SEARCH_UNAVAILABLE);
			this._keyStore = new KeyStore(this.options.keys);
			this._docs = docs;
			this._myIndex = null;
			this._invertedIndex = null;
			this.setCollection(docs, index);
			this._lastQuery = null;
			this._lastSearcher = null;
		}
		_getSearcher(query) {
			if (this._lastQuery === query) return this._lastSearcher;
			const searcher = createSearcher(query, this._invertedIndex ? {
				...this.options,
				_invertedIndex: this._invertedIndex
			} : this.options);
			this._lastQuery = query;
			this._lastSearcher = searcher;
			return searcher;
		}
		setCollection(docs, index) {
			this._docs = docs;
			if (index && !(index instanceof FuseIndex)) throw new Error(INCORRECT_INDEX_TYPE);
			this._myIndex = index || createIndex(this.options.keys, this._docs, {
				getFn: this.options.getFn,
				fieldNormWeight: this.options.fieldNormWeight
			});
			if (this.options.useTokenSearch) {
				const analyzer = createAnalyzer({
					isCaseSensitive: this.options.isCaseSensitive,
					ignoreDiacritics: this.options.ignoreDiacritics,
					tokenize: this.options.tokenize
				});
				this._invertedIndex = buildInvertedIndex(this._myIndex.records, this._myIndex.keys.length, analyzer);
			}
			this._invalidateSearcherCache();
		}
		add(doc) {
			if (!isDefined(doc)) return;
			this._docs.push(doc);
			const record = this._myIndex.add(doc, this._docs.length - 1);
			if (this._invertedIndex && record) {
				const analyzer = createAnalyzer({
					isCaseSensitive: this.options.isCaseSensitive,
					ignoreDiacritics: this.options.ignoreDiacritics,
					tokenize: this.options.tokenize
				});
				addToInvertedIndex(this._invertedIndex, record, this._myIndex.keys.length, analyzer);
			}
			this._invalidateSearcherCache();
		}
		remove(predicate = () => false) {
			const results = [];
			const indicesToRemove = [];
			for (let i = 0, len = this._docs.length; i < len; i += 1) if (predicate(this._docs[i], i)) {
				results.push(this._docs[i]);
				indicesToRemove.push(i);
			}
			if (indicesToRemove.length) {
				if (this._invertedIndex) removeAndShiftInvertedIndex(this._invertedIndex, indicesToRemove);
				const toRemove = new Set(indicesToRemove);
				this._docs = this._docs.filter((_, i) => !toRemove.has(i));
				this._myIndex.removeAll(indicesToRemove);
				this._invalidateSearcherCache();
			}
			return results;
		}
		removeAt(idx) {
			if (!Number.isInteger(idx) || idx < 0 || idx >= this._docs.length) throw new Error(INVALID_DOC_INDEX);
			if (this._invertedIndex) removeAndShiftInvertedIndex(this._invertedIndex, [idx]);
			const doc = this._docs.splice(idx, 1)[0];
			this._myIndex.removeAt(idx);
			this._invalidateSearcherCache();
			return doc;
		}
		_invalidateSearcherCache() {
			this._lastQuery = null;
			this._lastSearcher = null;
		}
		getIndex() {
			return this._myIndex;
		}
		_normalizedKeys() {
			return this._myIndex.keys.map((key) => this._keyStore.get(key.id) || key);
		}
		search(query, options) {
			const { limit = -1 } = options || {};
			const { includeMatches, includeScore, shouldSort, sortFn, ignoreFieldNorm } = this.options;
			if (isString(query) && !query.trim()) {
				let docs = this._docs.map((item, idx) => ({
					item,
					refIndex: idx
				}));
				if (isNumber(limit) && limit > -1) docs = docs.slice(0, limit);
				return docs;
			}
			const useHeap = shouldSort && isNumber(limit) && limit > 0 && isString(query);
			const comparator = sortFn;
			const stable = (a, b) => comparator(a, b) || a.idx - b.idx;
			let results;
			if (useHeap) {
				const heap = new MaxHeap(limit, stable);
				if (isString(this._docs[0])) this._searchStringList(query, {
					heap,
					ignoreFieldNorm
				});
				else this._searchObjectList(query, {
					heap,
					ignoreFieldNorm
				});
				results = heap.extractSorted();
			} else {
				results = isString(query) ? isString(this._docs[0]) ? this._searchStringList(query) : this._searchObjectList(query) : this._searchLogical(query);
				computeScore(results, { ignoreFieldNorm });
				if (shouldSort) results.sort(isString(query) ? stable : comparator);
				if (isNumber(limit) && limit > -1) results = results.slice(0, limit);
			}
			return format(results, this._docs, {
				includeMatches,
				includeScore
			});
		}
		_searchStringList(query, { heap, ignoreFieldNorm } = {}) {
			const searcher = this._getSearcher(query);
			const requireAllTokens = this.options.useTokenSearch && this.options.tokenMatch === "all";
			const { records } = this._myIndex;
			const results = heap ? null : [];
			records.forEach(({ v: text, i: idx, n: norm }) => {
				if (!isDefined(text)) return;
				const searchResult = searcher.searchIn(text);
				if (searchResult.isMatch) {
					const match = {
						score: searchResult.score,
						value: text,
						norm,
						indices: searchResult.indices
					};
					if (requireAllTokens) {
						match.matchedMask = searchResult.matchedMask;
						match.matchedTerms = searchResult.matchedTerms;
						match.termCount = searchResult.termCount;
					}
					const matches = [match];
					if (!requireAllTokens || this._coversAllTokens(matches)) {
						const result = {
							item: text,
							idx,
							matches
						};
						if (heap) {
							result.score = computeScoreSingle(result.matches, { ignoreFieldNorm });
							heap.insert(result);
						} else results.push(result);
					}
				}
			});
			return results;
		}
		_searchLogical(query) {
			throw new Error(LOGICAL_SEARCH_UNAVAILABLE);
		}
		_searchObjectList(query, { heap, ignoreFieldNorm } = {}) {
			const searcher = this._getSearcher(query);
			const requireAllTokens = this.options.useTokenSearch && this.options.tokenMatch === "all";
			const { records } = this._myIndex;
			const keys = this._normalizedKeys();
			const results = heap ? null : [];
			records.forEach(({ $: item, i: idx }) => {
				if (!isDefined(item)) return;
				const matches = [];
				let anyKeyFailed = false;
				let hasInverse = false;
				keys.forEach((key, keyIndex) => {
					const keyMatches = this._findMatches({
						key,
						value: item[keyIndex],
						searcher
					});
					if (keyMatches.length) {
						matches.push(...keyMatches);
						if (keyMatches[0].hasInverse) hasInverse = true;
					} else anyKeyFailed = true;
				});
				if (hasInverse && anyKeyFailed) return;
				if (matches.length && (!requireAllTokens || this._coversAllTokens(matches))) {
					const result = {
						idx,
						item,
						matches
					};
					if (heap) {
						result.score = computeScoreSingle(result.matches, { ignoreFieldNorm });
						heap.insert(result);
					} else results.push(result);
				}
			});
			return results;
		}
		_findMatches({ key, value, searcher }) {
			if (!isDefined(value)) return [];
			const matches = [];
			if (isArray(value)) value.forEach(({ v: text, i: idx, n: norm }) => {
				if (!isDefined(text)) return;
				const searchResult = searcher.searchIn(text);
				if (searchResult.isMatch) {
					const match = {
						score: searchResult.score,
						key,
						value: text,
						idx,
						norm,
						indices: searchResult.indices,
						hasInverse: searchResult.hasInverse
					};
					if (searchResult.termCount !== void 0) {
						match.matchedMask = searchResult.matchedMask;
						match.matchedTerms = searchResult.matchedTerms;
						match.termCount = searchResult.termCount;
					}
					matches.push(match);
				}
			});
			else {
				const { v: text, n: norm } = value;
				const searchResult = searcher.searchIn(text);
				if (searchResult.isMatch) {
					const match = {
						score: searchResult.score,
						key,
						value: text,
						norm,
						indices: searchResult.indices,
						hasInverse: searchResult.hasInverse
					};
					if (searchResult.termCount !== void 0) {
						match.matchedMask = searchResult.matchedMask;
						match.matchedTerms = searchResult.matchedTerms;
						match.termCount = searchResult.termCount;
					}
					matches.push(match);
				}
			}
			return matches;
		}
		_coversAllTokens(matches) {
			const termCount = matches.length ? matches[0].termCount : void 0;
			if (termCount === void 0) return true;
			if (termCount <= 31) {
				let coverage = 0;
				for (let i = 0; i < matches.length; i++) coverage |= matches[i].matchedMask || 0;
				return coverage === 2 ** termCount - 1;
			}
			const coverage = new Set();
			for (let i = 0; i < matches.length; i++) {
				const terms = matches[i].matchedTerms;
				if (terms) for (const t of terms) coverage.add(t);
			}
			return coverage.size === termCount;
		}
	};
	Fuse.version = "7.5.0";
	Fuse.createIndex = createIndex;
	Fuse.parseIndex = parseIndex;
	Fuse.config = Config;
	Fuse.match = function(pattern, text, options) {
		if (options && options.useTokenSearch) throw new Error(FUSE_MATCH_TOKEN_SEARCH_UNSUPPORTED);
		return createSearcher(pattern, {
			...Config,
			...options
		}).searchIn(text);
	};
	Fuse.parseQuery = parse;
	Fuse.use = function(...plugins) {
		plugins.forEach((plugin) => register(plugin));
	};
	var entry_default = Fuse;
	function parseJobs(doc) {
		if (!doc.querySelector("#ContentPlaceHolder1_txtSearch")) throw new Error("Search session unavailable");
		const table = doc.querySelector("#ContentPlaceHolder1_gvJobNo");
		if (!table) return [];
		const headers = Array.from(table.querySelectorAll("th"), (th) => th.textContent?.trim().toLowerCase());
		const exporter = headers.findIndex((h) => /^(exporter|exporter\s*name)$/i.test(h ?? ""));
		const sb = headers.findIndex((h) => /^(sb\s*no\.?|sbno|shipping\s*bill\s*no\.?)$/i.test(h ?? ""));
		const consignee = headers.findIndex((header) => /^(consignee|consignee ?name)$/.test(header ?? ""));
		return Array.from(table.rows).flatMap((row) => {
			const job = row.querySelector(".jobnomenu")?.textContent?.trim();
			if (!job || !row.querySelector("a[href*=\"Select$\"]")) return [];
			return [{
				job,
				exporter: row.cells[exporter]?.textContent?.trim() ?? "",
				sb: row.cells[sb]?.textContent?.trim() ?? "",
				...consignee >= 0 ? { consignee: row.cells[consignee]?.textContent?.trim() ?? "" } : {}
			}];
		});
	}
	function nextPage(doc, page) {
		for (const link of doc.querySelectorAll("#ContentPlaceHolder1_gvJobNo a")) {
			const match = link.getAttribute("href")?.match(/^javascript:__doPostBack\('([^']*\$gvJobNo)',\s*'(Page\$\d+)'\)$/);
			if (match?.[1] && match[2] === `Page$${page}`) return {
				target: match[1],
				argument: match[2]
			};
		}
		return null;
	}
	function rankJobs(jobs, query, onlyMatches = false) {
		const matches = new entry_default(jobs, {
			keys: [
				"job",
				"sb",
				"exporter",
				"consignee"
			],
			threshold: .35,
			ignoreLocation: true
		}).search(query).map((result) => result.item);
		if (onlyMatches) return matches;
		const found = new Set(matches);
		return [...matches, ...jobs.filter((job) => !found.has(job))];
	}
	var searchPath = "/efrmJobDetails.aspx";
	var copyPath = "/frmCopyEJobDetails.aspx";
	var prefix = "better-impexcube:";
	var fields = [
		["a.JobNo", "Job number"],
		["a.SBNo", "SB number"],
		["b.ExporterName", "Exporter"],
		["b.Consignee", "Consignee"]
	];
	var jobPattern = /^[A-Za-z0-9/_-]{1,100}$/;
	function handoff() {
		const message = takeHandoff(prefix);
		if (message === null) return false;
		let data;
		try {
			data = JSON.parse(message);
		} catch {
			return false;
		}
		if (typeof data.job !== "string" || !jobPattern.test(data.job)) return false;
		if (data.action === "copy" && location.pathname.toLowerCase() === copyPath.toLowerCase()) {
			const input = document.querySelector("#ContentPlaceHolder1_txtJobNo");
			if (input) {
				input.value = data.job;
				input.dispatchEvent(new Event("input", { bubbles: true }));
				input.focus();
			}
			return false;
		}
		if (location.pathname.toLowerCase() !== searchPath.toLowerCase()) return false;
		if (data.action === "search") {
			const select = document.querySelector("#ContentPlaceHolder1_ddlsearch");
			const input = document.querySelector("#ContentPlaceHolder1_txtSearch");
			const button = document.querySelector("#ContentPlaceHolder1_btnSearch");
			if (select && input && button && select.form) {
				select.value = "a.JobNo";
				input.value = data.job;
				window.name = prefix + JSON.stringify({
					action: "select",
					job: data.job
				});
				select.form.requestSubmit(button);
				return true;
			}
		} else if (data.action === "select") {
			const link = Array.from(document.querySelectorAll("#ContentPlaceHolder1_gvJobNo tr")).find((r) => r.querySelector(".jobnomenu")?.textContent?.trim() === data.job)?.querySelector("a[href*=\"Select$\"]");
			if (link) {
				link.click();
				return true;
			}
		}
		return false;
	}
	function openJob(job, action) {
		openWithHandoff(action === "copy" ? copyPath : searchPath, prefix + JSON.stringify({
			action,
			job
		}));
	}
	async function searchJobs(query, signal, pageLimit, progress) {
		const response = await fetch(searchPath, { signal });
		if (!response.ok) throw new Error("Search unavailable");
		const doc = new DOMParser().parseFromString(await response.text(), "text/html");
		const form = doc.querySelector("form");
		if (!form || !doc.querySelector("#ContentPlaceHolder1_txtSearch")) throw new Error("Search session unavailable");
		const jobs = new Map();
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
					body: new URLSearchParams([...data]),
					signal
				});
				if (!result.ok) throw new Error("Search unavailable");
				const page = new DOMParser().parseFromString(await result.text(), "text/html");
				for (const job of parseJobs(page)) {
					const previous = jobs.get(job.job);
					jobs.set(job.job, {
						...previous,
						...job,
						consignee: job.consignee || previous?.consignee
					});
				}
				const next = nextPage(page, pageNumber + 1);
				if (!next) break;
				if (pageNumber === pageLimit) {
					partial = true;
					break;
				}
				const nextForm = page.querySelector("form");
				if (!nextForm) throw new Error("Search session unavailable");
				data = new FormData(nextForm);
				data.set("__EVENTTARGET", next.target);
				data.set("__EVENTARGUMENT", next.argument);
			}
		}
		return {
			jobs: [...jobs.values()],
			partial
		};
	}
	function installJobSearch() {
		if (handoff()) return;
		if (location.pathname.toLowerCase() !== searchPath.toLowerCase()) return;
		const native = document.querySelector("#ContentPlaceHolder1_txtSearch");
		const select = document.querySelector("#ContentPlaceHolder1_ddlsearch");
		const button = document.querySelector("#ContentPlaceHolder1_btnSearch");
		const label = document.querySelector("#ContentPlaceHolder1_lblSearch");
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
		if (!input.value.trim() && [...select.options].some((option) => option.value === "0")) select.value = "0";
		const combined = () => !select.value || select.value === "0";
		let timer;
		let controller;
		let generation = 0;
		const message = (text) => {
			results.replaceChildren();
			const p = document.createElement("div");
			p.className = "bic-job-message";
			p.textContent = text;
			results.append(p);
			results.hidden = false;
		};
		const runSearch = (query, current, pageLimit) => {
			controller?.abort();
			controller = new AbortController();
			const signal = controller.signal;
			message("Searching…");
			const progress = (field, page) => {
				if (current === generation) message(`Searching ${field}, page ${page}…`);
			};
			(async () => {
				let result = await searchJobs(query, signal, pageLimit, progress);
				let suggestions = false;
				if (!result.jobs.length && query.length >= 4) {
					result = await searchJobs(query.slice(0, 3), signal, pageLimit, progress);
					suggestions = true;
				}
				if (current !== generation) return;
				const jobs = rankJobs(result.jobs, query, suggestions);
				results.replaceChildren();
				if (!jobs.length) {
					message(result.partial ? "No matches in the pages checked." : "No matching jobs found.");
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
					highlight(details, [
						job.exporter,
						job.consignee ? `Consignee: ${job.consignee}` : "",
						job.sb && `SB ${job.sb}`
					].filter(Boolean).join(" · "), query);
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
			})().catch((error) => {
				if (current === generation && !(error instanceof DOMException && error.name === "AbortError")) message("Search failed. Check your session and try again.");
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
		box.addEventListener("keydown", (event) => {
			if (event.key === "Escape" && event.target !== input) {
				input.focus();
				results.hidden = true;
				return;
			}
			if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
			if (results.hidden) return;
			const buttons = [...results.querySelectorAll(".bic-job-open")];
			if (!buttons.length) return;
			event.preventDefault();
			const row = event.target.closest(".bic-job-result");
			const next = buttons.findIndex((b) => row?.contains(b)) + (event.key === "ArrowDown" ? 1 : -1);
			if (next < 0) input.focus();
			else buttons[Math.min(next, buttons.length - 1)]?.focus();
		});
		document.addEventListener("keydown", (event) => {
			const target = event.target;
			if (event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey || target?.closest?.("input, textarea, select, [contenteditable]")) return;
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
			if (combined() && input.value.trim().length >= 2 && results.childNodes.length) results.hidden = false;
		});
		document.addEventListener("pointerdown", (event) => {
			if (!box.contains(event.target)) results.hidden = true;
		});
	}
	function currentFinancialYear(date = new Date()) {
		if (Number.isNaN(date.getTime())) return "";
		const parts = new Intl.DateTimeFormat("en-US", {
			timeZone: "Asia/Kolkata",
			year: "numeric",
			month: "numeric"
		}).formatToParts(date);
		const year = Number(parts.find((part) => part.type === "year")?.value);
		const start = Number(parts.find((part) => part.type === "month")?.value) >= 4 ? year : year - 1;
		return `${start}-${start + 1}`;
	}
	var defaulted = new WeakSet();
	function applyLoginDefaults(date) {
		const company = document.querySelector("#drCompany");
		const branch = document.querySelector("#drBranch");
		const year = document.querySelector("#drFinancial");
		const go = document.querySelector("#btnGo");
		if (!company || !branch || !year || !go?.form) return false;
		if (defaulted.has(company)) return true;
		defaulted.add(company);
		const desiredYear = currentFinancialYear(date);
		const find = (select, label) => {
			const options = Array.from(select.options).filter((option) => !option.disabled && option.value && option.text.trim().toUpperCase() === label);
			return options.length === 1 ? options[0] : void 0;
		};
		const desiredBranch = find(branch, "MORADABAD");
		const desiredYearOption = find(year, desiredYear);
		if (!desiredBranch || !desiredYearOption) return true;
		branch.value = desiredBranch.value;
		year.value = desiredYearOption.value;
		const companies = Array.from(company.options).filter((option) => !option.disabled && option.value && !/^--?\s*(choose|select)/i.test(option.text.trim()));
		if (companies.length !== 1) return true;
		company.value = companies[0].value;
		go.click();
		return true;
	}
	function installLoginDefaults(date = new Date()) {
		if (location.hostname.toLowerCase() !== "export.impexcube.in") return;
		watchDom("select", () => applyLoginDefaults(date));
	}
	var newLoginText = /new login detected/i;
	function releaseScrollLock() {
		if (document.body?.classList.contains("jconfirm-noscroll") && !document.querySelector(".jconfirm, .jconfirm-box")) document.body.classList.remove("jconfirm-noscroll");
	}
	function installNewLoginDeny() {
		const answered = new WeakSet();
		watchDom(".jconfirm", () => {
			for (const box of document.querySelectorAll(".jconfirm-box")) {
				if (answered.has(box) || !newLoginText.test(box.textContent ?? "")) continue;
				const deny = [...box.querySelectorAll(".buttons button")].find((button) => /^deny$/i.test(button.textContent?.trim() ?? ""));
				if (!deny) continue;
				answered.add(box);
				deny.click();
			}
			releaseScrollLock();
		});
	}
	var INVOICE_ID = "ContentPlaceHolder1_ddlInvNo";
	var PRODUCT_ID = "ContentPlaceHolder1_ddlProductSLNo";
	var JOB_ID = "ContentPlaceHolder1_txtJobNo";
	var GO_ID = "ContentPlaceHolder1_btnGetJob";
	var STATUS_ID = "ContentPlaceHolder1_LblJobSelect";
	var SUBMIT_ID = "ContentPlaceHolder1_btnSubmitAll";
	var KEY_VALUES = new Set([
		"Invoice Amount",
		"Product Value",
		"FOB Value",
		"PMV Value",
		"Drawback Amt",
		"ROSL Amt"
	]);
	var ROW_CLASSES = [
		"bic-h-head",
		"bic-h-status",
		"bic-h-control",
		"bic-h-job",
		"bic-h-invoice",
		"bic-h-product",
		"bic-h-nav",
		"bic-h-stat",
		"bic-h-key",
		"bic-h-action"
	];
	var installed = new WeakSet();
	function isProductPage() {
		return /\/frmEProductMainPage\.aspx$/i.test(location.pathname);
	}
	function dispatchChange(select) {
		const EventConstructor = select.ownerDocument.defaultView?.Event ?? Event;
		select.dispatchEvent(new EventConstructor("change", { bubbles: true }));
	}
	function isDisabled(option) {
		return option.disabled || option.parentElement?.tagName === "OPTGROUP" && option.parentElement.disabled;
	}
	function focusSelect(select) {
		(select.closest(".bd-wrapper")?.querySelector(".bd-trigger") ?? select).focus();
	}
	function signature(select) {
		return [select.disabled ? "1" : "0", ...[...select.options].map((option) => `${option.value}\u0000${option.textContent?.trim() ?? ""}\u0000${option.selected ? "1" : "0"}\u0000${isDisabled(option) ? "1" : "0"}`)].join("");
	}
	function createChipGroup(doc, key, label) {
		const group = doc.createElement("div");
		group.className = "bic-h-quick-group";
		group.dataset.group = key;
		const caption = doc.createElement("span");
		caption.className = "bic-h-quick-label";
		caption.textContent = label;
		const chips = doc.createElement("div");
		chips.className = "bic-h-chips";
		chips.setAttribute("role", "group");
		chips.setAttribute("aria-label", label);
		group.append(caption, chips);
		group.hidden = true;
		return {
			group,
			chips
		};
	}
	function buildChips(panel, select, target, kind) {
		const current = signature(select);
		if (kind === "invoice" ? panel.invoiceSignature === current : panel.productSignature === current) return;
		if (kind === "invoice") panel.invoiceSignature = current;
		else panel.productSignature = current;
		target.chips.replaceChildren();
		const options = [...select.options].filter((option) => option.value.trim() && !isDisabled(option));
		if (select.disabled || options.length < 2) {
			target.group.hidden = true;
			return;
		}
		const label = kind === "invoice" ? "Invoice" : "Product";
		const fragment = panel.table.ownerDocument.createDocumentFragment();
		for (const option of options) {
			const text = option.textContent?.trim() || option.value;
			const chip = panel.table.ownerDocument.createElement("button");
			chip.type = "button";
			chip.className = "bic-h-chip";
			chip.textContent = text;
			chip.title = `${label} ${text}`;
			chip.setAttribute("aria-label", `${label} ${text}`);
			chip.setAttribute("aria-pressed", String(option.selected));
			if (option.selected) chip.classList.add("is-active");
			chip.addEventListener("click", () => {
				if (select.disabled) return;
				if (option.selected) {
					focusSelect(select);
					return;
				}
				option.selected = true;
				panel.internal = true;
				try {
					dispatchChange(select);
				} finally {
					panel.internal = false;
				}
			});
			fragment.append(chip);
		}
		target.chips.append(fragment);
		target.group.hidden = false;
	}
	function maybeAutoSelect(panel) {
		if (panel.autoSelected || panel.userChanged || panel.invoice.disabled) return;
		const first = [...panel.invoice.options].find((option) => option.value.trim() && !isDisabled(option));
		if (!first) return;
		panel.autoSelected = true;
		if (panel.invoice.value.trim()) return;
		first.selected = true;
		panel.internal = true;
		try {
			dispatchChange(panel.invoice);
		} finally {
			panel.internal = false;
		}
	}
	function refresh(panel) {
		if (panel.disposed || !panel.table.isConnected) return;
		const job = panel.job.value.trim();
		if (job !== panel.lastJob) {
			panel.lastJob = job;
			panel.autoSelected = false;
			panel.userChanged = false;
		}
		if (panel.statusRow) {
			const text = panel.statusRow.textContent?.trim() ?? "";
			panel.statusRow.hidden = !text;
		}
		buildChips(panel, panel.invoice, panel.invoiceGroup, "invoice");
		buildChips(panel, panel.product, panel.productGroup, "product");
		panel.nav.hidden = panel.invoiceGroup.group.hidden && panel.productGroup.group.hidden;
		maybeAutoSelect(panel);
	}
	function setupPanel(doc, table) {
		const invoice = doc.getElementById(INVOICE_ID);
		const product = doc.getElementById(PRODUCT_ID);
		const job = doc.getElementById(JOB_ID);
		if (!invoice || !product || !job || invoice.tagName !== "SELECT" || product.tagName !== "SELECT" || job.tagName !== "INPUT") return;
		table.classList.add("bic-history-table");
		const rows = [...table.rows];
		for (const row of rows) row.classList.remove(...ROW_CLASSES);
		table.querySelector(".bic-h-nav")?.remove();
		let statusRow = null;
		let anchorRow = null;
		for (const [index, row] of rows.entries()) {
			const label = row.cells[0]?.textContent?.trim() ?? "";
			if (row.querySelector("strong")?.textContent?.trim().toLowerCase() === "history") row.classList.add("bic-h-head");
			else if (row.querySelector(`#${STATUS_ID}`) || index === 1 && row.cells.length === 1) {
				row.classList.add("bic-h-status");
				statusRow = row;
			} else if (label === "JobNo") row.classList.add("bic-h-control", "bic-h-job");
			else if (label === "Invoice No") {
				row.classList.add("bic-h-control", "bic-h-invoice");
				anchorRow ??= row;
			} else if (label === "Prd.SNo") {
				row.classList.add("bic-h-control", "bic-h-product");
				anchorRow = row;
			} else if (row.querySelector(`#${SUBMIT_ID}`)) row.classList.add("bic-h-action");
			else if (label && row.cells.length >= 2 && row.cells[1]?.querySelector("span[id^=\"ContentPlaceHolder1_\"]")) {
				row.classList.add("bic-h-stat");
				if (KEY_VALUES.has(label)) row.classList.add("bic-h-key");
			}
		}
		const nav = doc.createElement("tr");
		nav.className = "bic-h-nav";
		const cell = doc.createElement("td");
		cell.colSpan = 2;
		const quick = doc.createElement("div");
		quick.className = "bic-h-quick";
		const invoiceGroup = createChipGroup(doc, "invoice", "Invoices");
		const productGroup = createChipGroup(doc, "product", "Products");
		quick.append(invoiceGroup.group, productGroup.group);
		cell.append(quick);
		nav.append(cell);
		if (anchorRow) anchorRow.insertAdjacentElement("afterend", nav);
		else if (table.tBodies[0]) table.tBodies[0].append(nav);
		else table.append(nav);
		const goElement = doc.getElementById(GO_ID);
		const go = goElement?.tagName === "INPUT" ? goElement : null;
		let observer;
		const panel = {
			table,
			job,
			invoice,
			product,
			go,
			statusRow,
			nav,
			invoiceGroup,
			productGroup,
			invoiceSignature: "",
			productSignature: "",
			lastJob: job.value.trim(),
			autoSelected: false,
			userChanged: false,
			internal: false,
			disposed: false,
			dispose: () => {
				panel.disposed = true;
				observer?.disconnect();
				panel.invoice.removeEventListener("change", onInvoiceChange);
				panel.product.removeEventListener("change", onProductChange);
				panel.go?.removeEventListener("click", onGo);
				panel.nav.remove();
				panel.table.classList.remove("bic-history-table");
				for (const row of panel.table.rows) row.classList.remove(...ROW_CLASSES);
				if (panel.statusRow) panel.statusRow.hidden = false;
			}
		};
		function onInvoiceChange() {
			if (!panel.internal) panel.userChanged = true;
			refresh(panel);
		}
		function onProductChange() {
			refresh(panel);
		}
		function onGo() {
			panel.autoSelected = false;
			panel.userChanged = false;
		}
		panel.invoice.addEventListener("change", onInvoiceChange);
		panel.product.addEventListener("change", onProductChange);
		panel.go?.addEventListener("click", onGo);
		observer = new ((doc.defaultView?.MutationObserver) ?? MutationObserver)(() => refresh(panel));
		for (const select of [panel.invoice, panel.product]) observer.observe(select, {
			attributes: true,
			attributeFilter: ["disabled"],
			childList: true,
			subtree: true
		});
		if (panel.statusRow) observer.observe(panel.statusRow, {
			characterData: true,
			childList: true,
			subtree: true
		});
		refresh(panel);
		return panel;
	}
	function installProductHistory() {
		if (!isProductPage()) return;
		const doc = document;
		if (installed.has(doc)) return;
		installed.add(doc);
		let panel;
		const scan = () => {
			const invoice = doc.getElementById(INVOICE_ID);
			if (invoice?.tagName !== "SELECT") {
				panel?.dispose();
				panel = void 0;
				return;
			}
			const table = invoice.closest("table");
			if (table?.tagName !== "TABLE") {
				panel?.dispose();
				panel = void 0;
				return;
			}
			if (panel?.table === table && panel.invoice === invoice && panel.product.isConnected && panel.job.isConnected) {
				refresh(panel);
				return;
			}
			panel?.dispose();
			panel = setupPanel(doc, table);
		};
		watchDom("table, select", scan);
		scan();
	}
	function installProductUi() {
		if (!/\/frmEProductMainPage\.aspx$/i.test(location.pathname)) return;
		const titled = new WeakSet();
		const showValue = (event) => {
			const field = event.target;
			if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) || !field.id.includes("tbProduct_") || field instanceof HTMLInputElement && field.type !== "text" || Boolean(field.getAttribute("title")?.trim()) && !titled.has(field)) return;
			field.title = field.value;
			titled.add(field);
		};
		for (const type of [
			"focusin",
			"pointerover",
			"input",
			"change"
		]) document.addEventListener(type, showValue);
		document.addEventListener("keydown", (event) => {
			if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.key !== "ArrowDown" && event.key !== "ArrowUp" || !(event.target instanceof Element) || event.target.tagName !== "A" || event.target.textContent?.trim().toLowerCase() !== "select") return;
			const table = event.target.closest(".bic-product-table");
			const row = event.target.closest("tr");
			if (!table || !row) return;
			const rows = [...table.rows];
			const direction = event.key === "ArrowDown" ? 1 : -1;
			for (let index = rows.indexOf(row) + direction; index >= 0 && index < rows.length; index += direction) {
				const link = Array.from(rows[index]?.querySelectorAll("a") ?? []).find((item) => item.textContent?.trim().toLowerCase() === "select");
				if (link) {
					event.preventDefault();
					link.focus();
					break;
				}
			}
		});
		const scan = () => {
			document.querySelectorAll("table:not(.bic-product-table)").forEach((table) => {
				const headings = [...table.querySelectorAll("th")].filter((cell) => cell.closest("table") === table).map((cell) => cell.textContent?.trim().toLowerCase().replace(/[^a-z0-9]/g, " ") ?? "");
				if (headings.some((h) => /\bpro\s*des\b/.test(h)) && headings.some((h) => /\britc\s*no\b/.test(h))) table.classList.add("bic-product-table");
			});
		};
		watchDom("table, tbody, tr, th", scan);
	}
	installFormStyle();
	function initialize() {
		installLoginDefaults();
		installAnnouncementDismiss();
		installNewLoginDeny();
		installContextSwitch();
		installJobDelete();
		installJobSearch();
		installDropdowns();
		installDates();
		installDbk();
		installProductUi();
		installProductHistory();
		installInvoiceDate();
		installContrastGuard();
	}
	if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", initialize, { once: true });
	else initialize();
})();
