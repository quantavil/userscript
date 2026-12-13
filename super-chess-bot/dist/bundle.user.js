// ==UserScript==
// @name         ♟Super-chess-Bot
// @namespace    https://github.com/quantavil/userscript
// @version      13.1.1
// @author       quantavil
// @description  Local Stockfish analysis and move automation for Chess.com and Lichess games
// @license      GPL-3.0-or-later
// @icon         https://www.google.com/s2/favicons?sz=64&domain=chess.com
// @match        https://lichess.org/*
// @match        https://www.lichess.org/*
// @match        https://chess.com/*
// @match        https://www.chess.com/*
// @resource     julia.wasm      https://raw.githubusercontent.com/quantavil/userscript/main/super-chess-bot/engine/julia.wasm#sha256=c68bcf962bd8d83914f3b74ea43058e5daf1949419a86b61b8e9cecb0275bd53
// @resource     stockfish.js    https://unpkg.com/stockfish@19.0.2/bin/stockfish-19-lite-single.js#sha256=2ecba87750dc4dbd47085c1975610980f0cedba87ebab2e47a91f43ba5c3404c
// @resource     stockfish.wasm  https://unpkg.com/stockfish@19.0.2/bin/stockfish-19-lite-single.wasm#sha256=ee4f115bdb2d32cadf96cada104a05b5ec257d7ad6f57582190b49bc71f096de
// @grant        GM_getResourceText
// @grant        GM_getResourceURL
// @grant        GM_getValue
// @grant        GM_registerMenuCommand
// @grant        GM_setValue
// @grant        unsafeWindow
// @inject-into  page
// @run-at       document-start
// ==/UserScript==

(function() {
	"use strict";
	var boardInputListeners = new Set();
	var moveRevision = 0;
	function onBoardInput(cb) {
		boardInputListeners.add(cb);
		return () => boardInputListeners.delete(cb);
	}
	function notifyBoardInput(event) {
		if (!event.isTrusted) return;
		if ("button" in event && typeof event.button === "number" && event.button !== 0) return;
		cancelPendingMove();
		for (const listener of [...boardInputListeners]) listener();
	}
	function cancelPendingMove() {
		moveRevision++;
	}
	function getMoveRevision() {
		return moveRevision;
	}
	var DEFAULT_CONFIG = {
		lang: void 0,
		message: void 0,
		abortEarly: void 0,
		abortPipeEarly: void 0
	};
	function getGlobalConfig(config$1) {
		if (!config$1 && true) return DEFAULT_CONFIG;
		return {
			lang: config$1?.lang ?? void 0,
			message: config$1?.message,
			abortEarly: config$1?.abortEarly ?? void 0,
			abortPipeEarly: config$1?.abortPipeEarly ?? void 0
		};
	}
	function _stringify(input) {
		const type = typeof input;
		if (type === "string") return `"${input}"`;
		if (type === "number" || type === "bigint" || type === "boolean") return `${input}`;
		if (type === "object" || type === "function") return (input && Object.getPrototypeOf(input)?.constructor?.name) ?? "null";
		return type;
	}
	function _addIssue(context, label, dataset, config$1, other) {
		const input = other && "input" in other ? other.input : dataset.value;
		const expected = other?.expected ?? context.expects ?? null;
		const received = other?.received ?? _stringify(input);
		const issue = {
			kind: context.kind,
			type: context.type,
			input,
			expected,
			received,
			message: `Invalid ${label}: ${expected ? `Expected ${expected} but r` : "R"}eceived ${received}`,
			requirement: context.requirement,
			path: other?.path,
			issues: other?.issues,
			lang: config$1.lang,
			abortEarly: config$1.abortEarly,
			abortPipeEarly: config$1.abortPipeEarly
		};
		const isSchema = context.kind === "schema";
		const message$1 = other?.message ?? context.message ?? (context.reference, issue.lang, void 0) ?? (isSchema ? (issue.lang, void 0) : null) ?? config$1.message ?? (issue.lang, void 0);
		if (message$1 !== void 0) issue.message = typeof message$1 === "function" ? message$1(issue) : message$1;
		if (isSchema) dataset.typed = false;
		if (dataset.issues) dataset.issues.push(issue);
		else dataset.issues = [issue];
	}
	function _joinExpects(values$1, separator) {
		const list = [...new Set(values$1)];
		if (list.length > 1) return `(${list.join(` ${separator} `)})`;
		return list[0] ?? "never";
	}
	function _standardSchema(schema) {
		schema["~standard"] = {
			version: 1,
			vendor: "valibot",
			validate: (value$1) => schema["~run"]({ value: value$1 }, getGlobalConfig())
		};
		return schema;
	}
	function integer(message$1) {
		return {
			kind: "validation",
			type: "integer",
			reference: integer,
			async: false,
			expects: null,
			requirement: Number.isInteger,
			message: message$1,
			"~run"(dataset, config$1) {
				if (dataset.typed && !this.requirement(dataset.value)) _addIssue(this, "integer", dataset, config$1);
				return dataset;
			}
		};
	}
	function maxLength(requirement, message$1) {
		return {
			kind: "validation",
			type: "max_length",
			reference: maxLength,
			async: false,
			expects: `<=${requirement}`,
			requirement,
			message: message$1,
			"~run"(dataset, config$1) {
				if (dataset.typed && dataset.value.length > this.requirement) _addIssue(this, "length", dataset, config$1, { received: `${dataset.value.length}` });
				return dataset;
			}
		};
	}
	function maxValue(requirement, message$1) {
		return {
			kind: "validation",
			type: "max_value",
			reference: maxValue,
			async: false,
			expects: `<=${requirement instanceof Date ? requirement.toJSON() : _stringify(requirement)}`,
			requirement,
			message: message$1,
			"~run"(dataset, config$1) {
				if (dataset.typed && !(dataset.value <= this.requirement)) _addIssue(this, "value", dataset, config$1, { received: dataset.value instanceof Date ? dataset.value.toJSON() : _stringify(dataset.value) });
				return dataset;
			}
		};
	}
	function minValue(requirement, message$1) {
		return {
			kind: "validation",
			type: "min_value",
			reference: minValue,
			async: false,
			expects: `>=${requirement instanceof Date ? requirement.toJSON() : _stringify(requirement)}`,
			requirement,
			message: message$1,
			"~run"(dataset, config$1) {
				if (dataset.typed && !(dataset.value >= this.requirement)) _addIssue(this, "value", dataset, config$1, { received: dataset.value instanceof Date ? dataset.value.toJSON() : _stringify(dataset.value) });
				return dataset;
			}
		};
	}
	function getFallback(schema, dataset, config$1) {
		return typeof schema.fallback === "function" ? schema.fallback(dataset, config$1) : schema.fallback;
	}
	function fallback(schema, fallback$1) {
		return _standardSchema({
			...schema,
			fallback: fallback$1,
			"~run"(dataset, config$1) {
				const outputDataset = schema["~run"](dataset, config$1);
				return outputDataset.issues ? {
					typed: true,
					value: getFallback(this, outputDataset, config$1)
				} : outputDataset;
			}
		});
	}
	function getDefault(schema, dataset, config$1) {
		return typeof schema.default === "function" ? schema.default(dataset, config$1) : schema.default;
	}
	function boolean(message$1) {
		return _standardSchema({
			kind: "schema",
			type: "boolean",
			reference: boolean,
			expects: "boolean",
			async: false,
			message: message$1,
			"~run"(dataset, config$1) {
				if (typeof dataset.value === "boolean") dataset.typed = true;
				else _addIssue(this, "type", dataset, config$1);
				return dataset;
			}
		});
	}
	function nullable(wrapped, default_) {
		return _standardSchema({
			kind: "schema",
			type: "nullable",
			reference: nullable,
			expects: `(${wrapped.expects} | null)`,
			async: false,
			wrapped,
			default: default_,
			"~run"(dataset, config$1) {
				if (dataset.value === null) {
					if (this.default !== void 0) dataset.value = getDefault(this, dataset, config$1);
					if (dataset.value === null) {
						dataset.typed = true;
						return dataset;
					}
				}
				return this.wrapped["~run"](dataset, config$1);
			}
		});
	}
	function number(message$1) {
		return _standardSchema({
			kind: "schema",
			type: "number",
			reference: number,
			expects: "number",
			async: false,
			message: message$1,
			"~run"(dataset, config$1) {
				if (typeof dataset.value === "number" && !isNaN(dataset.value)) dataset.typed = true;
				else _addIssue(this, "type", dataset, config$1);
				return dataset;
			}
		});
	}
	function object(entries$1, message$1) {
		return _standardSchema({
			kind: "schema",
			type: "object",
			reference: object,
			expects: "Object",
			async: false,
			entries: entries$1,
			message: message$1,
			"~run"(dataset, config$1) {
				const input = dataset.value;
				if (input && typeof input === "object") {
					dataset.typed = true;
					dataset.value = {};
					for (const key in this.entries) {
						const valueSchema = this.entries[key];
						const isKeyPresent = key in input;
						if (isKeyPresent || (valueSchema.type === "exact_optional" || valueSchema.type === "optional" || valueSchema.type === "nullish") && valueSchema.default !== void 0) {
							const value$1 = isKeyPresent ? input[key] : getDefault(valueSchema);
							const valueDataset = valueSchema["~run"]({ value: value$1 }, config$1);
							if (valueDataset.issues) {
								const pathItem = {
									type: "object",
									origin: "value",
									input,
									key,
									value: value$1
								};
								for (const issue of valueDataset.issues) {
									if (issue.path) issue.path.unshift(pathItem);
									else issue.path = [pathItem];
									dataset.issues?.push(issue);
								}
								if (!dataset.issues) dataset.issues = valueDataset.issues;
								if (config$1.abortEarly) {
									dataset.typed = false;
									break;
								}
							}
							if (!valueDataset.typed) dataset.typed = false;
							dataset.value[key] = valueDataset.value;
						} else if (valueSchema.fallback !== void 0) dataset.value[key] = getFallback(valueSchema);
						else if (valueSchema.type !== "exact_optional" && valueSchema.type !== "optional" && valueSchema.type !== "nullish") {
							_addIssue(this, "key", dataset, config$1, {
								input: void 0,
								expected: `"${key}"`,
								path: [{
									type: "object",
									origin: "key",
									input,
									key,
									value: input[key]
								}]
							});
							if (config$1.abortEarly) break;
						}
					}
				} else _addIssue(this, "type", dataset, config$1);
				return dataset;
			}
		});
	}
	function picklist(options, message$1) {
		return _standardSchema({
			kind: "schema",
			type: "picklist",
			reference: picklist,
			expects: _joinExpects(options.map(_stringify), "|"),
			async: false,
			options,
			message: message$1,
			"~run"(dataset, config$1) {
				if (this.options.includes(dataset.value)) dataset.typed = true;
				else _addIssue(this, "type", dataset, config$1);
				return dataset;
			}
		});
	}
	function string(message$1) {
		return _standardSchema({
			kind: "schema",
			type: "string",
			reference: string,
			expects: "string",
			async: false,
			message: message$1,
			"~run"(dataset, config$1) {
				if (typeof dataset.value === "string") dataset.typed = true;
				else _addIssue(this, "type", dataset, config$1);
				return dataset;
			}
		});
	}
	function pipe(...pipe$1) {
		return _standardSchema({
			...pipe$1[0],
			pipe: pipe$1,
			"~run"(dataset, config$1) {
				for (const item of pipe$1) if (item.kind !== "metadata") {
					if (dataset.issues && (item.kind === "schema" || item.kind === "transformation")) {
						dataset.typed = false;
						break;
					}
					if (!dataset.issues || !config$1.abortEarly && !config$1.abortPipeEarly) dataset = item["~run"](dataset, config$1);
				}
				return dataset;
			}
		});
	}
	function safeParse(schema, input, config$1) {
		const dataset = schema["~run"]({ value: input }, getGlobalConfig(config$1));
		return {
			typed: dataset.typed,
			success: !dataset.issues,
			output: dataset.value,
			issues: dataset.issues
		};
	}
	var MAX_MOVE_TIME = 5e3;
	var MAX_TARGET_ELO = 3200;
	var OPENING_STYLES = [
		"hyper-defensive",
		"defensive",
		"balanced",
		"aggressive",
		"hyper-aggressive"
	];
	var TIMING_MODES = ["dynamic", "fixed"];
	var ENGINE_KINDS = ["stockfish", "julia"];
	function engineLabel(kind) {
		return kind === "julia" ? "Julia" : "Stockfish";
	}
	function engineDisplayName(kind) {
		return kind === "julia" ? "Julia 1.1" : "Stockfish 19";
	}
	var panelPositionSchema = object({
		top: pipe(string(), maxLength(32)),
		left: pipe(string(), maxLength(32))
	});
	var SETTING_SPECS = [
		{
			key: "hackEnabled",
			kind: "flag",
			default: false,
			persisted: false
		},
		{
			key: "botPower",
			kind: "number",
			default: 30,
			persisted: true,
			min: 1,
			max: 30
		},
		{
			key: "engine",
			kind: "enum",
			default: "stockfish",
			persisted: true,
			choices: ENGINE_KINDS
		},
		{
			key: "moveTime",
			kind: "number",
			default: 100,
			persisted: true,
			min: 25,
			max: MAX_MOVE_TIME
		},
		{
			key: "timingMode",
			kind: "enum",
			default: "dynamic",
			persisted: true,
			choices: TIMING_MODES
		},
		{
			key: "autoMove",
			kind: "flag",
			default: true,
			persisted: true
		},
		{
			key: "openingBook",
			kind: "flag",
			default: true,
			persisted: true
		},
		{
			key: "openingStyle",
			kind: "enum",
			default: "balanced",
			persisted: true,
			choices: OPENING_STYLES
		},
		{
			key: "ponderEnabled",
			kind: "flag",
			default: true,
			persisted: true
		},
		{
			key: "targetElo",
			kind: "number",
			default: 0,
			persisted: true,
			min: 0,
			max: MAX_TARGET_ELO
		},
		{
			key: "blunderShield",
			kind: "flag",
			default: true,
			persisted: true
		},
		{
			key: "madmanMode",
			kind: "flag",
			default: false,
			persisted: true
		},
		{
			key: "ghostMode",
			kind: "flag",
			default: false,
			persisted: true
		},
		{
			key: "autoRetry",
			kind: "flag",
			default: true,
			persisted: true
		},
		{
			key: "premove",
			kind: "flag",
			default: true,
			persisted: true
		},
		{
			key: "gameReport",
			kind: "flag",
			default: false,
			persisted: true
		},
		{
			key: "reportEngine",
			kind: "enum",
			default: "stockfish",
			persisted: true,
			choices: ENGINE_KINDS
		},
		{
			key: "reportDepth",
			kind: "number",
			default: 18,
			persisted: true,
			min: 10,
			max: 26
		}
	];
	function specValidator(spec) {
		switch (spec.kind) {
			case "flag": return boolean();
			case "number": return pipe(number(), integer(), minValue(spec.min ?? 0), maxValue(spec.max ?? Number.MAX_SAFE_INTEGER));
			case "enum": return picklist([...spec.choices ?? []]);
		}
	}
	var DEFAULT_SETTINGS = Object.freeze({
		...Object.fromEntries(SETTING_SPECS.map((spec) => [spec.key, spec.default])),
		menuPosition: null
	});
	var savedSettingsSchema = object({
		...Object.fromEntries(SETTING_SPECS.filter((spec) => spec.persisted).map((spec) => [spec.key, fallback(specValidator(spec), spec.default)])),
		menuPosition: fallback(nullable(panelPositionSchema), DEFAULT_SETTINGS.menuPosition)
	});
	function loadSettings(serialized) {
		let saved;
		try {
			saved = JSON.parse(serialized);
		} catch {
			return { ...DEFAULT_SETTINGS };
		}
		const result = safeParse(savedSettingsSchema, saved);
		if (!result.success) return { ...DEFAULT_SETTINGS };
		return {
			...DEFAULT_SETTINGS,
			...result.output,
			hackEnabled: false
		};
	}
	var PERSISTED_KEYS = SETTING_SPECS.filter((spec) => spec.persisted).map((spec) => spec.key);
	if (PERSISTED_KEYS.length !== SETTING_SPECS.length - 1) throw new Error("settings table must mark exactly one non-persisted field: hackEnabled");
	var settingsModel = Object.fromEntries(PERSISTED_KEYS.map((key) => [key, DEFAULT_SETTINGS[key]]));
	function persistedSettingKeys() {
		return PERSISTED_KEYS;
	}
	var activeSite$1 = null;
	function setActiveSite(site) {
		activeSite$1 = site;
	}
	function getActiveSite() {
		return activeSite$1;
	}
	function isBoardFlipped() {
		try {
			const read = getActiveSite()?.read();
			return read?.kind === "game" ? read.snapshot.orientation === "black" : false;
		} catch {
			return false;
		}
	}
	function clearRecommendation() {
		BotState.bestMove = "-";
		BotState.currentEvaluation = "-";
		BotState.principalVariation = "-";
		BotState.multiPvLines = [];
	}
	var runtimeState = {
		hackEnabled: false,
		currentEvaluation: "-",
		bestMove: "-",
		principalVariation: "-",
		statusInfo: "Ready",
		recoveryAction: null,
		multiPvLines: [],
		evalHistory: []
	};
	var preferenceKeys = Object.keys(settingsModel);
	var BotState = Object.defineProperties(runtimeState, Object.fromEntries(preferenceKeys.map((key) => [key, {
		enumerable: true,
		get: () => settingsModel[key],
		set: (value) => {
			settingsModel[key] = value;
		}
	}])));
	var OVERLAY_ATTR = "data-engine-layer";
	var botOwnedNodes = new WeakSet();
	function markBotNode(node) {
		botOwnedNodes.add(node);
		return node;
	}
	function isBotOwnedNode(node) {
		let curr = node ?? null;
		while (curr) {
			if (botOwnedNodes.has(curr)) return true;
			const el = curr;
			if (typeof el.hasAttribute === "function" && (el.hasAttribute(OVERLAY_ATTR) || el.hasAttribute("data-scb-overlay"))) return true;
			if (typeof el.closest === "function" && el.closest(`[${OVERLAY_ATTR}], [data-scb-overlay]`)) return true;
			curr = curr.parentNode;
		}
		return false;
	}
	function isBotOwnedMutation(record) {
		if (isBotOwnedNode(record.target)) return true;
		if (record.type !== "childList") return false;
		const changedNodes = [...Array.from(record.addedNodes), ...Array.from(record.removedNodes)];
		return changedNodes.length > 0 && changedNodes.every(isBotOwnedNode);
	}
	var boardCtx = null;
	var observedOrientation = null;
	var activeArrows = [];
	function attachToBoard(boardEl) {
		detachFromBoard();
		if (!boardEl || typeof document === "undefined") return;
		const drawingBoard = document.createElement("canvas");
		markBotNode(drawingBoard);
		drawingBoard.style.cssText = "position:fixed;top:0;left:0;pointer-events:none;margin:0;padding:0;";
		if (BotState.ghostMode) drawingBoard.style.display = "none";
		const ctx = drawingBoard.getContext("2d");
		if (!ctx) return;
		const overlayHost = document.createElement("div");
		markBotNode(overlayHost);
		if (typeof overlayHost.attachShadow === "function") {
			const shadow = overlayHost.attachShadow({ mode: "closed" });
			const style = document.createElement("style");
			style.textContent = ":host{all:initial;position:fixed;inset:0;pointer-events:none;z-index:2147483646;}";
			shadow.appendChild(style);
			shadow.appendChild(drawingBoard);
		} else overlayHost.appendChild(drawingBoard);
		(document.body ?? document.documentElement ?? null)?.appendChild?.(overlayHost);
		let lastWidth = -1;
		let lastHeight = -1;
		let lastDpr = -1;
		let lastLeft = "";
		let lastTop = "";
		const syncOverlay = () => {
			const rect = boardEl.getBoundingClientRect();
			const dpr = typeof window !== "undefined" && window.devicePixelRatio ? window.devicePixelRatio : 1;
			const nextLeft = `${rect.left ?? 0}px`;
			const nextTop = `${rect.top ?? 0}px`;
			if (nextLeft !== lastLeft) {
				drawingBoard.style.left = nextLeft;
				lastLeft = nextLeft;
			}
			if (nextTop !== lastTop) {
				drawingBoard.style.top = nextTop;
				lastTop = nextTop;
			}
			if (rect.width !== lastWidth || rect.height !== lastHeight || dpr !== lastDpr) {
				lastWidth = rect.width;
				lastHeight = rect.height;
				lastDpr = dpr;
				drawingBoard.width = rect.width * dpr;
				drawingBoard.height = rect.height * dpr;
				drawingBoard.style.width = `${rect.width}px`;
				drawingBoard.style.height = `${rect.height}px`;
				ctx.setTransform?.(dpr, 0, 0, dpr, 0, 0);
				redrawActiveArrows();
			}
		};
		syncOverlay();
		const ro = typeof ResizeObserver === "function" ? new ResizeObserver(syncOverlay) : null;
		ro?.observe(boardEl);
		const win = typeof window !== "undefined" ? window : null;
		const doc = typeof document !== "undefined" ? document : null;
		win?.addEventListener?.("resize", syncOverlay);
		doc?.addEventListener?.("scroll", syncOverlay, {
			capture: true,
			passive: true
		});
		const cancelPendingOnUserAction = (event) => {
			notifyBoardInput(event);
		};
		const userInputEvents = typeof PointerEvent === "undefined" ? ["mousedown", "touchstart"] : ["pointerdown"];
		for (const eventName of userInputEvents) boardEl.addEventListener(eventName, cancelPendingOnUserAction, true);
		boardCtx = {
			boardEl,
			orientation: observedOrientation ?? (isBoardFlipped() ? "black" : "white"),
			overlayHost,
			drawingBoard,
			ctx,
			syncOverlay,
			detachListeners() {
				for (const eventName of userInputEvents) boardEl.removeEventListener(eventName, cancelPendingOnUserAction, true);
				win?.removeEventListener?.("resize", syncOverlay);
				doc?.removeEventListener?.("scroll", syncOverlay, { capture: true });
				ro?.disconnect();
				overlayHost.remove?.();
				drawingBoard.remove?.();
			}
		};
		if (BotState.onUpdateDisplay) BotState.onUpdateDisplay();
	}
	function setBoardOrientation(orientation) {
		observedOrientation = orientation;
		if (!boardCtx || boardCtx.orientation === orientation) return;
		boardCtx.orientation = orientation;
		boardCtx.syncOverlay();
		const { drawingBoard, ctx } = boardCtx;
		ctx.clearRect(0, 0, drawingBoard.width, drawingBoard.height);
		redrawActiveArrows();
	}
	function isAttachedBoardFlipped() {
		return boardCtx ? boardCtx.orientation === "black" : isBoardFlipped();
	}
	function detachFromBoard() {
		if (!boardCtx) return;
		try {
			boardCtx.detachListeners();
		} catch {}
		boardCtx = null;
		activeArrows = [];
	}
	function clearArrows() {
		activeArrows = [];
		if (!boardCtx) return;
		const { drawingBoard, ctx } = boardCtx;
		ctx.clearRect(0, 0, drawingBoard.width, drawingBoard.height);
	}
	function getSquareCenterCanvasXY(square) {
		if (!boardCtx || !square || square.length < 2) return null;
		const file = "abcdefgh".indexOf(square[0]);
		const rank = parseInt(square[1], 10);
		if (file < 0 || Number.isNaN(rank)) return null;
		const rect = boardCtx.boardEl.getBoundingClientRect();
		const size = Math.min(rect.width, rect.height);
		const tile = size / 8;
		const offsetX = (rect.width - size) / 2;
		const offsetY = (rect.height - size) / 2;
		let x = file;
		let y = 8 - rank;
		if (isAttachedBoardFlipped()) {
			x = 7 - x;
			y = 7 - y;
		}
		const result = {
			x: offsetX + (x + .5) * tile,
			y: offsetY + (y + .5) * tile
		};
		if (Number.isNaN(result.x) || Number.isNaN(result.y)) return null;
		return result;
	}
	function renderArrow(uciFrom, uciTo, color, thickness) {
		if (BotState.ghostMode) return;
		if (!boardCtx || !uciFrom || !uciTo || uciFrom.length < 2 || uciTo.length < 2) return;
		const { ctx, boardEl } = boardCtx;
		const a = getSquareCenterCanvasXY(uciFrom);
		const b = getSquareCenterCanvasXY(uciTo);
		if (!a || !b) return;
		const rect = boardEl.getBoundingClientRect();
		const tile = Math.min(rect.width, rect.height) / 8;
		const angle = Math.atan2(b.y - a.y, b.x - a.x);
		const headLength = Math.max(14, tile * .35);
		const headAngle = Math.PI / 6;
		ctx.beginPath();
		ctx.arc(a.x, a.y, Math.max(4, thickness * 1.2), 0, 2 * Math.PI);
		ctx.fillStyle = color;
		ctx.fill();
		const shaftEndX = b.x - headLength * .6 * Math.cos(angle);
		const shaftEndY = b.y - headLength * .6 * Math.sin(angle);
		ctx.beginPath();
		ctx.moveTo(a.x, a.y);
		ctx.lineTo(shaftEndX, shaftEndY);
		ctx.lineWidth = Math.max(thickness, 4);
		ctx.strokeStyle = color;
		ctx.lineCap = "round";
		ctx.stroke();
		ctx.beginPath();
		ctx.moveTo(b.x, b.y);
		ctx.lineTo(b.x - headLength * Math.cos(angle - headAngle), b.y - headLength * Math.sin(angle - headAngle));
		ctx.lineTo(b.x - headLength * .5 * Math.cos(angle), b.y - headLength * .5 * Math.sin(angle));
		ctx.lineTo(b.x - headLength * Math.cos(angle + headAngle), b.y - headLength * Math.sin(angle + headAngle));
		ctx.closePath();
		ctx.fillStyle = color;
		ctx.fill();
	}
	function drawArrow(uciFrom, uciTo, color, thickness) {
		boardCtx?.syncOverlay();
		activeArrows.push({
			uciFrom,
			uciTo,
			color,
			thickness
		});
		renderArrow(uciFrom, uciTo, color, thickness);
	}
	function redrawActiveArrows() {
		if (BotState.ghostMode || !boardCtx || activeArrows.length === 0) return;
		for (const arrow of activeArrows) renderArrow(arrow.uciFrom, arrow.uciTo, arrow.color, arrow.thickness);
	}
	function drawMultiPvArrows(lines) {
		clearArrows();
		if (BotState.ghostMode || !boardCtx || !lines || lines.length === 0) return;
		const styles = [
			{
				color: "rgba(74, 222, 128, 0.85)",
				thickness: 4
			},
			{
				color: "rgba(56, 189, 248, 0.75)",
				thickness: 3
			},
			{
				color: "rgba(251, 191, 36, 0.65)",
				thickness: 2.5
			}
		];
		for (let i = Math.min(lines.length, styles.length) - 1; i >= 0; i--) {
			const uci = lines[i]?.uci;
			if (uci && uci.length >= 4) drawArrow(uci.slice(0, 2), uci.slice(2, 4), styles[i].color, styles[i].thickness);
		}
	}
	function setGhostMode(enabled) {
		if (!boardCtx) return;
		if (enabled) {
			boardCtx.drawingBoard.style.display = "none";
			clearArrows();
		} else boardCtx.drawingBoard.style.display = "";
	}
	var _Result = class {
		unwrap(ok, err) {
			const r = this._chain((value) => Result.ok(ok ? ok(value) : value), (error) => err ? Result.ok(err(error)) : Result.err(error));
			if (r.isErr) throw r.error;
			return r.value;
		}
		map(ok, err) {
			return this._chain((value) => Result.ok(ok(value)), (error) => Result.err(err ? err(error) : error));
		}
		chain(ok, err) {
			return this._chain(ok, err !== null && err !== void 0 ? err : ((error) => Result.err(error)));
		}
	};
	var _Ok = class extends _Result {
		constructor(value) {
			super();
			this.value = value;
			this.isOk = true;
			this.isErr = false;
		}
		_chain(ok, _err) {
			return ok(this.value);
		}
	};
	var _Err = class extends _Result {
		constructor(error) {
			super();
			this.error = error;
			this.isOk = false;
			this.isErr = true;
		}
		_chain(_ok, err) {
			return err(this.error);
		}
	};
	var Result;
	(function(Result) {
		function ok(value) {
			return new _Ok(value);
		}
		Result.ok = ok;
		function err(error) {
			return new _Err(error || new Error());
		}
		Result.err = err;
		function all(obj) {
			if (Array.isArray(obj)) {
				const res = [];
				for (let i = 0; i < obj.length; i++) {
					const item = obj[i];
					if (item.isErr) return item;
					res.push(item.value);
				}
				return Result.ok(res);
			}
			const res = {};
			const keys = Object.keys(obj);
			for (let i = 0; i < keys.length; i++) {
				const item = obj[keys[i]];
				if (item.isErr) return item;
				res[keys[i]] = item.value;
			}
			return Result.ok(res);
		}
		Result.all = all;
	})(Result || (Result = {}));
	var popcnt32 = (n) => {
		n = n - (n >>> 1 & 0x55555555);
		n = (n & 858993459) + (n >>> 2 & 858993459);
		return Math.imul(n + (n >>> 4) & 0xf0f0f0f, 16843009) >> 24;
	};
	var bswap32 = (n) => {
		n = n >>> 8 & 0xff00ff | (n & 0xff00ff) << 8;
		return n >>> 16 & 65535 | (n & 65535) << 16;
	};
	var rbit32 = (n) => {
		n = n >>> 1 & 0x55555555 | (n & 0x55555555) << 1;
		n = n >>> 2 & 858993459 | (n & 858993459) << 2;
		n = n >>> 4 & 0xf0f0f0f | (n & 0xf0f0f0f) << 4;
		return bswap32(n);
	};
	var SquareSet = class SquareSet {
		constructor(lo, hi) {
			this.lo = lo | 0;
			this.hi = hi | 0;
		}
		static fromSquare(square) {
			return square >= 32 ? new SquareSet(0, 1 << square - 32) : new SquareSet(1 << square, 0);
		}
		static fromRank(rank) {
			return new SquareSet(255, 0).shl64(8 * rank);
		}
		static fromFile(file) {
			return new SquareSet(16843009 << file, 16843009 << file);
		}
		static empty() {
			return new SquareSet(0, 0);
		}
		static full() {
			return new SquareSet(0xffffffff, 0xffffffff);
		}
		static corners() {
			return new SquareSet(129, 0x81000000);
		}
		static center() {
			return new SquareSet(402653184, 24);
		}
		static backranks() {
			return new SquareSet(255, 0xff000000);
		}
		static backrank(color) {
			return color === "white" ? new SquareSet(255, 0) : new SquareSet(0, 0xff000000);
		}
		static lightSquares() {
			return new SquareSet(0x55aa55aa, 0x55aa55aa);
		}
		static darkSquares() {
			return new SquareSet(0xaa55aa55, 0xaa55aa55);
		}
		complement() {
			return new SquareSet(~this.lo, ~this.hi);
		}
		xor(other) {
			return new SquareSet(this.lo ^ other.lo, this.hi ^ other.hi);
		}
		union(other) {
			return new SquareSet(this.lo | other.lo, this.hi | other.hi);
		}
		intersect(other) {
			return new SquareSet(this.lo & other.lo, this.hi & other.hi);
		}
		diff(other) {
			return new SquareSet(this.lo & ~other.lo, this.hi & ~other.hi);
		}
		intersects(other) {
			return this.intersect(other).nonEmpty();
		}
		isDisjoint(other) {
			return this.intersect(other).isEmpty();
		}
		supersetOf(other) {
			return other.diff(this).isEmpty();
		}
		subsetOf(other) {
			return this.diff(other).isEmpty();
		}
		shr64(shift) {
			if (shift >= 64) return SquareSet.empty();
			if (shift >= 32) return new SquareSet(this.hi >>> shift - 32, 0);
			if (shift > 0) return new SquareSet(this.lo >>> shift ^ this.hi << 32 - shift, this.hi >>> shift);
			return this;
		}
		shl64(shift) {
			if (shift >= 64) return SquareSet.empty();
			if (shift >= 32) return new SquareSet(0, this.lo << shift - 32);
			if (shift > 0) return new SquareSet(this.lo << shift, this.hi << shift ^ this.lo >>> 32 - shift);
			return this;
		}
		bswap64() {
			return new SquareSet(bswap32(this.hi), bswap32(this.lo));
		}
		rbit64() {
			return new SquareSet(rbit32(this.hi), rbit32(this.lo));
		}
		minus64(other) {
			const lo = this.lo - other.lo;
			const c = (lo & other.lo & 1) + (other.lo >>> 1) + (lo >>> 1) >>> 31;
			return new SquareSet(lo, this.hi - (other.hi + c));
		}
		equals(other) {
			return this.lo === other.lo && this.hi === other.hi;
		}
		size() {
			return popcnt32(this.lo) + popcnt32(this.hi);
		}
		isEmpty() {
			return this.lo === 0 && this.hi === 0;
		}
		nonEmpty() {
			return this.lo !== 0 || this.hi !== 0;
		}
		has(square) {
			return (square >= 32 ? this.hi & 1 << square - 32 : this.lo & 1 << square) !== 0;
		}
		set(square, on) {
			return on ? this.with(square) : this.without(square);
		}
		with(square) {
			return square >= 32 ? new SquareSet(this.lo, this.hi | 1 << square - 32) : new SquareSet(this.lo | 1 << square, this.hi);
		}
		without(square) {
			return square >= 32 ? new SquareSet(this.lo, this.hi & ~(1 << square - 32)) : new SquareSet(this.lo & ~(1 << square), this.hi);
		}
		toggle(square) {
			return square >= 32 ? new SquareSet(this.lo, this.hi ^ 1 << square - 32) : new SquareSet(this.lo ^ 1 << square, this.hi);
		}
		last() {
			if (this.hi !== 0) return 63 - Math.clz32(this.hi);
			if (this.lo !== 0) return 31 - Math.clz32(this.lo);
		}
		first() {
			if (this.lo !== 0) return 31 - Math.clz32(this.lo & -this.lo);
			if (this.hi !== 0) return 63 - Math.clz32(this.hi & -this.hi);
		}
		withoutFirst() {
			if (this.lo !== 0) return new SquareSet(this.lo & this.lo - 1, this.hi);
			return new SquareSet(0, this.hi & this.hi - 1);
		}
		moreThanOne() {
			return this.hi !== 0 && this.lo !== 0 || (this.lo & this.lo - 1) !== 0 || (this.hi & this.hi - 1) !== 0;
		}
		singleSquare() {
			return this.moreThanOne() ? void 0 : this.last();
		}
		*[Symbol.iterator]() {
			let lo = this.lo;
			let hi = this.hi;
			while (lo !== 0) {
				const idx = 31 - Math.clz32(lo & -lo);
				lo ^= 1 << idx;
				yield idx;
			}
			while (hi !== 0) {
				const idx = 31 - Math.clz32(hi & -hi);
				hi ^= 1 << idx;
				yield 32 + idx;
			}
		}
		*reversed() {
			let lo = this.lo;
			let hi = this.hi;
			while (hi !== 0) {
				const idx = 31 - Math.clz32(hi);
				hi ^= 1 << idx;
				yield 32 + idx;
			}
			while (lo !== 0) {
				const idx = 31 - Math.clz32(lo);
				lo ^= 1 << idx;
				yield idx;
			}
		}
	};
	var FILE_NAMES = [
		"a",
		"b",
		"c",
		"d",
		"e",
		"f",
		"g",
		"h"
	];
	var RANK_NAMES = [
		"1",
		"2",
		"3",
		"4",
		"5",
		"6",
		"7",
		"8"
	];
	var COLORS = ["white", "black"];
	var ROLES = [
		"pawn",
		"knight",
		"bishop",
		"rook",
		"queen",
		"king"
	];
	var CASTLING_SIDES = ["a", "h"];
	var isDrop = (v) => "role" in v;
	var defined = (v) => v !== void 0;
	var opposite = (color) => color === "white" ? "black" : "white";
	var squareRank = (square) => square >> 3;
	var squareFile = (square) => square & 7;
	var squareFromCoords = (file, rank) => 0 <= file && file < 8 && 0 <= rank && rank < 8 ? file + 8 * rank : void 0;
	var roleToChar = (role) => {
		switch (role) {
			case "pawn": return "p";
			case "knight": return "n";
			case "bishop": return "b";
			case "rook": return "r";
			case "queen": return "q";
			case "king": return "k";
		}
	};
	function charToRole(ch) {
		switch (ch.toLowerCase()) {
			case "p": return "pawn";
			case "n": return "knight";
			case "b": return "bishop";
			case "r": return "rook";
			case "q": return "queen";
			case "k": return "king";
			default: return;
		}
	}
	function parseSquare(str) {
		if (str.length !== 2) return;
		return squareFromCoords(str.charCodeAt(0) - "a".charCodeAt(0), str.charCodeAt(1) - "1".charCodeAt(0));
	}
	var makeSquare = (square) => FILE_NAMES[squareFile(square)] + RANK_NAMES[squareRank(square)];
	var parseUci = (str) => {
		if (str[1] === "@" && str.length === 4) {
			const role = charToRole(str[0]);
			const to = parseSquare(str.slice(2));
			if (role && defined(to)) return {
				role,
				to
			};
		} else if (str.length === 4 || str.length === 5) {
			const from = parseSquare(str.slice(0, 2));
			const to = parseSquare(str.slice(2, 4));
			let promotion;
			if (str.length === 5) {
				promotion = charToRole(str[4]);
				if (!promotion) return;
			}
			if (defined(from) && defined(to)) return {
				from,
				to,
				promotion
			};
		}
	};
	var makeUci = (move) => isDrop(move) ? `${roleToChar(move.role).toUpperCase()}@${makeSquare(move.to)}` : makeSquare(move.from) + makeSquare(move.to) + (move.promotion ? roleToChar(move.promotion) : "");
	var kingCastlesTo = (color, side) => color === "white" ? side === "a" ? 2 : 6 : side === "a" ? 58 : 62;
	var rookCastlesTo = (color, side) => color === "white" ? side === "a" ? 3 : 5 : side === "a" ? 59 : 61;
	var computeRange = (square, deltas) => {
		let range = SquareSet.empty();
		for (const delta of deltas) {
			const sq = square + delta;
			if (0 <= sq && sq < 64 && Math.abs(squareFile(square) - squareFile(sq)) <= 2) range = range.with(sq);
		}
		return range;
	};
	var tabulate = (f) => {
		const table = [];
		for (let square = 0; square < 64; square++) table[square] = f(square);
		return table;
	};
	var KING_ATTACKS = tabulate((sq) => computeRange(sq, [
		-9,
		-8,
		-7,
		-1,
		1,
		7,
		8,
		9
	]));
	var KNIGHT_ATTACKS = tabulate((sq) => computeRange(sq, [
		-17,
		-15,
		-10,
		-6,
		6,
		10,
		15,
		17
	]));
	var PAWN_ATTACKS = {
		white: tabulate((sq) => computeRange(sq, [7, 9])),
		black: tabulate((sq) => computeRange(sq, [-7, -9]))
	};
	var kingAttacks = (square) => KING_ATTACKS[square];
	var knightAttacks = (square) => KNIGHT_ATTACKS[square];
	var pawnAttacks = (color, square) => PAWN_ATTACKS[color][square];
	var FILE_RANGE = tabulate((sq) => SquareSet.fromFile(squareFile(sq)).without(sq));
	var RANK_RANGE = tabulate((sq) => SquareSet.fromRank(squareRank(sq)).without(sq));
	var DIAG_RANGE = tabulate((sq) => {
		const diag = new SquareSet(0x8040201, 0x80402010);
		const shift = 8 * (squareRank(sq) - squareFile(sq));
		return (shift >= 0 ? diag.shl64(shift) : diag.shr64(-shift)).without(sq);
	});
	var ANTI_DIAG_RANGE = tabulate((sq) => {
		const diag = new SquareSet(270549120, 16909320);
		const shift = 8 * (squareRank(sq) + squareFile(sq) - 7);
		return (shift >= 0 ? diag.shl64(shift) : diag.shr64(-shift)).without(sq);
	});
	var hyperbola = (sq, range, occupied) => {
		const o = range.intersect(occupied);
		const fwd = o.minus64(SquareSet.fromSquare(sq));
		const rev = o.bswap64().minus64(SquareSet.fromSquare(56 ^ sq));
		return fwd.xor(rev.bswap64()).intersect(range);
	};
	var rankAttacks = (sq, occupied) => {
		const range = RANK_RANGE[sq];
		const o = range.intersect(occupied);
		const fwd = o.minus64(SquareSet.fromSquare(sq));
		const rev = o.rbit64().minus64(SquareSet.fromSquare(63 - sq));
		return fwd.xor(rev.rbit64()).intersect(range);
	};
	var bishopAttacks = (square, occupied) => {
		return hyperbola(square, DIAG_RANGE[square], occupied).xor(hyperbola(square, ANTI_DIAG_RANGE[square], occupied));
	};
	var rookAttacks = (square, occupied) => hyperbola(square, FILE_RANGE[square], occupied).xor(rankAttacks(square, occupied));
	var queenAttacks = (square, occupied) => bishopAttacks(square, occupied).xor(rookAttacks(square, occupied));
	var attacks = (piece, square, occupied) => {
		switch (piece.role) {
			case "pawn": return pawnAttacks(piece.color, square);
			case "knight": return knightAttacks(square);
			case "bishop": return bishopAttacks(square, occupied);
			case "rook": return rookAttacks(square, occupied);
			case "queen": return queenAttacks(square, occupied);
			case "king": return kingAttacks(square);
		}
	};
	var ray = (a, b) => {
		const other = SquareSet.fromSquare(b);
		if (RANK_RANGE[a].intersects(other)) return RANK_RANGE[a].with(a);
		if (ANTI_DIAG_RANGE[a].intersects(other)) return ANTI_DIAG_RANGE[a].with(a);
		if (DIAG_RANGE[a].intersects(other)) return DIAG_RANGE[a].with(a);
		if (FILE_RANGE[a].intersects(other)) return FILE_RANGE[a].with(a);
		return SquareSet.empty();
	};
	var between = (a, b) => ray(a, b).intersect(SquareSet.full().shl64(a).xor(SquareSet.full().shl64(b))).withoutFirst();
	var Board = class Board {
		constructor() {}
		static default() {
			const board = new Board();
			board.reset();
			return board;
		}
		reset() {
			this.occupied = new SquareSet(65535, 0xffff0000);
			this.promoted = SquareSet.empty();
			this.white = new SquareSet(65535, 0);
			this.black = new SquareSet(0, 0xffff0000);
			this.pawn = new SquareSet(65280, 0xff0000);
			this.knight = new SquareSet(66, 0x42000000);
			this.bishop = new SquareSet(36, 603979776);
			this.rook = new SquareSet(129, 0x81000000);
			this.queen = new SquareSet(8, 0x8000000);
			this.king = new SquareSet(16, 268435456);
		}
		static empty() {
			const board = new Board();
			board.clear();
			return board;
		}
		clear() {
			this.occupied = SquareSet.empty();
			this.promoted = SquareSet.empty();
			for (const color of COLORS) this[color] = SquareSet.empty();
			for (const role of ROLES) this[role] = SquareSet.empty();
		}
		clone() {
			const board = new Board();
			board.occupied = this.occupied;
			board.promoted = this.promoted;
			for (const color of COLORS) board[color] = this[color];
			for (const role of ROLES) board[role] = this[role];
			return board;
		}
		getColor(square) {
			if (this.white.has(square)) return "white";
			if (this.black.has(square)) return "black";
		}
		getRole(square) {
			for (const role of ROLES) if (this[role].has(square)) return role;
		}
		get(square) {
			const color = this.getColor(square);
			if (!color) return;
			return {
				color,
				role: this.getRole(square),
				promoted: this.promoted.has(square)
			};
		}
		take(square) {
			const piece = this.get(square);
			if (piece) {
				this.occupied = this.occupied.without(square);
				this[piece.color] = this[piece.color].without(square);
				this[piece.role] = this[piece.role].without(square);
				if (piece.promoted) this.promoted = this.promoted.without(square);
			}
			return piece;
		}
		set(square, piece) {
			const old = this.take(square);
			this.occupied = this.occupied.with(square);
			this[piece.color] = this[piece.color].with(square);
			this[piece.role] = this[piece.role].with(square);
			if (piece.promoted) this.promoted = this.promoted.with(square);
			return old;
		}
		has(square) {
			return this.occupied.has(square);
		}
		*[Symbol.iterator]() {
			for (const square of this.occupied) yield [square, this.get(square)];
		}
		pieces(color, role) {
			return this[color].intersect(this[role]);
		}
		rooksAndQueens() {
			return this.rook.union(this.queen);
		}
		bishopsAndQueens() {
			return this.bishop.union(this.queen);
		}
		steppers() {
			return this.knight.union(this.pawn).union(this.king);
		}
		sliders() {
			return this.bishop.union(this.rook).union(this.queen);
		}
		kingOf(color) {
			return this.pieces(color, "king").singleSquare();
		}
	};
	var IllegalSetup;
	(function(IllegalSetup) {
		IllegalSetup["Empty"] = "ERR_EMPTY";
		IllegalSetup["OppositeCheck"] = "ERR_OPPOSITE_CHECK";
		IllegalSetup["PawnsOnBackrank"] = "ERR_PAWNS_ON_BACKRANK";
		IllegalSetup["Kings"] = "ERR_KINGS";
		IllegalSetup["Variant"] = "ERR_VARIANT";
	})(IllegalSetup || (IllegalSetup = {}));
	var PositionError = class extends Error {};
	var attacksTo = (square, attacker, board, occupied) => board[attacker].intersect(rookAttacks(square, occupied).intersect(board.rooksAndQueens()).union(bishopAttacks(square, occupied).intersect(board.bishopsAndQueens())).union(knightAttacks(square).intersect(board.knight)).union(kingAttacks(square).intersect(board.king)).union(pawnAttacks(opposite(attacker), square).intersect(board.pawn)));
	var Castles = class Castles {
		constructor() {}
		static default() {
			const castles = new Castles();
			castles.castlingRights = SquareSet.corners();
			castles.rook = {
				white: {
					a: 0,
					h: 7
				},
				black: {
					a: 56,
					h: 63
				}
			};
			castles.path = {
				white: {
					a: new SquareSet(14, 0),
					h: new SquareSet(96, 0)
				},
				black: {
					a: new SquareSet(0, 0xe000000),
					h: new SquareSet(0, 0x60000000)
				}
			};
			return castles;
		}
		static empty() {
			const castles = new Castles();
			castles.castlingRights = SquareSet.empty();
			castles.rook = {
				white: {
					a: void 0,
					h: void 0
				},
				black: {
					a: void 0,
					h: void 0
				}
			};
			castles.path = {
				white: {
					a: SquareSet.empty(),
					h: SquareSet.empty()
				},
				black: {
					a: SquareSet.empty(),
					h: SquareSet.empty()
				}
			};
			return castles;
		}
		clone() {
			const castles = new Castles();
			castles.castlingRights = this.castlingRights;
			castles.rook = {
				white: {
					a: this.rook.white.a,
					h: this.rook.white.h
				},
				black: {
					a: this.rook.black.a,
					h: this.rook.black.h
				}
			};
			castles.path = {
				white: {
					a: this.path.white.a,
					h: this.path.white.h
				},
				black: {
					a: this.path.black.a,
					h: this.path.black.h
				}
			};
			return castles;
		}
		add(color, side, king, rook) {
			const kingTo = kingCastlesTo(color, side);
			const rookTo = rookCastlesTo(color, side);
			this.castlingRights = this.castlingRights.with(rook);
			this.rook[color][side] = rook;
			this.path[color][side] = between(rook, rookTo).with(rookTo).union(between(king, kingTo).with(kingTo)).without(king).without(rook);
		}
		static fromSetup(setup) {
			const castles = Castles.empty();
			const rooks = setup.castlingRights.intersect(setup.board.rook);
			for (const color of COLORS) {
				const backrank = SquareSet.backrank(color);
				const king = setup.board.kingOf(color);
				if (!defined(king) || !backrank.has(king)) continue;
				const side = rooks.intersect(setup.board[color]).intersect(backrank);
				const aSide = side.first();
				if (defined(aSide) && aSide < king) castles.add(color, "a", king, aSide);
				const hSide = side.last();
				if (defined(hSide) && king < hSide) castles.add(color, "h", king, hSide);
			}
			return castles;
		}
		discardRook(square) {
			if (this.castlingRights.has(square)) {
				this.castlingRights = this.castlingRights.without(square);
				for (const color of COLORS) for (const side of CASTLING_SIDES) if (this.rook[color][side] === square) this.rook[color][side] = void 0;
			}
		}
		discardColor(color) {
			this.castlingRights = this.castlingRights.diff(SquareSet.backrank(color));
			this.rook[color].a = void 0;
			this.rook[color].h = void 0;
		}
	};
	var Position = class {
		constructor(rules) {
			this.rules = rules;
		}
		reset() {
			this.board = Board.default();
			this.pockets = void 0;
			this.turn = "white";
			this.castles = Castles.default();
			this.epSquare = void 0;
			this.remainingChecks = void 0;
			this.halfmoves = 0;
			this.fullmoves = 1;
		}
		setupUnchecked(setup) {
			this.board = setup.board.clone();
			this.board.promoted = SquareSet.empty();
			this.pockets = void 0;
			this.turn = setup.turn;
			this.castles = Castles.fromSetup(setup);
			this.epSquare = validEpSquare(this, setup.epSquare);
			this.remainingChecks = void 0;
			this.halfmoves = setup.halfmoves;
			this.fullmoves = setup.fullmoves;
		}
		kingAttackers(square, attacker, occupied) {
			return attacksTo(square, attacker, this.board, occupied);
		}
		playCaptureAt(square, captured) {
			this.halfmoves = 0;
			if (captured.role === "rook") this.castles.discardRook(square);
			if (this.pockets) this.pockets[opposite(captured.color)][captured.promoted ? "pawn" : captured.role]++;
		}
		ctx() {
			const variantEnd = this.isVariantEnd();
			const king = this.board.kingOf(this.turn);
			if (!defined(king)) return {
				king,
				blockers: SquareSet.empty(),
				checkers: SquareSet.empty(),
				variantEnd,
				mustCapture: false
			};
			const snipers = rookAttacks(king, SquareSet.empty()).intersect(this.board.rooksAndQueens()).union(bishopAttacks(king, SquareSet.empty()).intersect(this.board.bishopsAndQueens())).intersect(this.board[opposite(this.turn)]);
			let blockers = SquareSet.empty();
			for (const sniper of snipers) {
				const b = between(king, sniper).intersect(this.board.occupied);
				if (!b.moreThanOne()) blockers = blockers.union(b);
			}
			const checkers = this.kingAttackers(king, opposite(this.turn), this.board.occupied);
			return {
				king,
				blockers,
				checkers,
				variantEnd,
				mustCapture: false
			};
		}
		clone() {
			var _a, _b;
			const pos = new this.constructor();
			pos.board = this.board.clone();
			pos.pockets = (_a = this.pockets) === null || _a === void 0 ? void 0 : _a.clone();
			pos.turn = this.turn;
			pos.castles = this.castles.clone();
			pos.epSquare = this.epSquare;
			pos.remainingChecks = (_b = this.remainingChecks) === null || _b === void 0 ? void 0 : _b.clone();
			pos.halfmoves = this.halfmoves;
			pos.fullmoves = this.fullmoves;
			return pos;
		}
		validate() {
			if (this.board.occupied.isEmpty()) return Result.err(new PositionError(IllegalSetup.Empty));
			if (this.board.king.size() !== 2) return Result.err(new PositionError(IllegalSetup.Kings));
			if (!defined(this.board.kingOf(this.turn))) return Result.err(new PositionError(IllegalSetup.Kings));
			const otherKing = this.board.kingOf(opposite(this.turn));
			if (!defined(otherKing)) return Result.err(new PositionError(IllegalSetup.Kings));
			if (this.kingAttackers(otherKing, this.turn, this.board.occupied).nonEmpty()) return Result.err(new PositionError(IllegalSetup.OppositeCheck));
			if (SquareSet.backranks().intersects(this.board.pawn)) return Result.err(new PositionError(IllegalSetup.PawnsOnBackrank));
			return Result.ok(void 0);
		}
		dropDests(_ctx) {
			return SquareSet.empty();
		}
		dests(square, ctx) {
			ctx = ctx || this.ctx();
			if (ctx.variantEnd) return SquareSet.empty();
			const piece = this.board.get(square);
			if (!piece || piece.color !== this.turn) return SquareSet.empty();
			let pseudo, legal;
			if (piece.role === "pawn") {
				pseudo = pawnAttacks(this.turn, square).intersect(this.board[opposite(this.turn)]);
				const delta = this.turn === "white" ? 8 : -8;
				const step = square + delta;
				if (0 <= step && step < 64 && !this.board.occupied.has(step)) {
					pseudo = pseudo.with(step);
					const canDoubleStep = this.turn === "white" ? square < 16 : square >= 48;
					const doubleStep = step + delta;
					if (canDoubleStep && !this.board.occupied.has(doubleStep)) pseudo = pseudo.with(doubleStep);
				}
				if (defined(this.epSquare) && canCaptureEp(this, square, ctx)) legal = SquareSet.fromSquare(this.epSquare);
			} else if (piece.role === "bishop") pseudo = bishopAttacks(square, this.board.occupied);
			else if (piece.role === "knight") pseudo = knightAttacks(square);
			else if (piece.role === "rook") pseudo = rookAttacks(square, this.board.occupied);
			else if (piece.role === "queen") pseudo = queenAttacks(square, this.board.occupied);
			else pseudo = kingAttacks(square);
			pseudo = pseudo.diff(this.board[this.turn]);
			if (defined(ctx.king)) {
				if (piece.role === "king") {
					const occ = this.board.occupied.without(square);
					for (const to of pseudo) if (this.kingAttackers(to, opposite(this.turn), occ).nonEmpty()) pseudo = pseudo.without(to);
					return pseudo.union(castlingDest(this, "a", ctx)).union(castlingDest(this, "h", ctx));
				}
				if (ctx.checkers.nonEmpty()) {
					const checker = ctx.checkers.singleSquare();
					if (!defined(checker)) return SquareSet.empty();
					pseudo = pseudo.intersect(between(checker, ctx.king).with(checker));
				}
				if (ctx.blockers.has(square)) pseudo = pseudo.intersect(ray(square, ctx.king));
			}
			if (legal) pseudo = pseudo.union(legal);
			return pseudo;
		}
		isVariantEnd() {
			return false;
		}
		variantOutcome(_ctx) {}
		hasInsufficientMaterial(color) {
			if (this.board[color].intersect(this.board.pawn.union(this.board.rooksAndQueens())).nonEmpty()) return false;
			if (this.board[color].intersects(this.board.knight)) return this.board[color].size() <= 2 && this.board[opposite(color)].diff(this.board.king).diff(this.board.queen).isEmpty();
			if (this.board[color].intersects(this.board.bishop)) return (!this.board.bishop.intersects(SquareSet.darkSquares()) || !this.board.bishop.intersects(SquareSet.lightSquares())) && this.board.pawn.isEmpty() && this.board.knight.isEmpty();
			return true;
		}
		toSetup() {
			var _a, _b;
			return {
				board: this.board.clone(),
				pockets: (_a = this.pockets) === null || _a === void 0 ? void 0 : _a.clone(),
				turn: this.turn,
				castlingRights: this.castles.castlingRights,
				epSquare: legalEpSquare(this),
				remainingChecks: (_b = this.remainingChecks) === null || _b === void 0 ? void 0 : _b.clone(),
				halfmoves: Math.min(this.halfmoves, 150),
				fullmoves: Math.min(Math.max(this.fullmoves, 1), 9999)
			};
		}
		isInsufficientMaterial() {
			return COLORS.every((color) => this.hasInsufficientMaterial(color));
		}
		hasDests(ctx) {
			ctx = ctx || this.ctx();
			for (const square of this.board[this.turn]) if (this.dests(square, ctx).nonEmpty()) return true;
			return this.dropDests(ctx).nonEmpty();
		}
		isLegal(move, ctx) {
			if (isDrop(move)) {
				if (!this.pockets || this.pockets[this.turn][move.role] <= 0) return false;
				if (move.role === "pawn" && SquareSet.backranks().has(move.to)) return false;
				return this.dropDests(ctx).has(move.to);
			} else {
				if (move.promotion === "pawn") return false;
				if (move.promotion === "king" && this.rules !== "antichess") return false;
				if (!!move.promotion !== (this.board.pawn.has(move.from) && SquareSet.backranks().has(move.to))) return false;
				const dests = this.dests(move.from, ctx);
				return dests.has(move.to) || dests.has(normalizeMove(this, move).to);
			}
		}
		isCheck() {
			const king = this.board.kingOf(this.turn);
			return defined(king) && this.kingAttackers(king, opposite(this.turn), this.board.occupied).nonEmpty();
		}
		isEnd(ctx) {
			if (ctx ? ctx.variantEnd : this.isVariantEnd()) return true;
			return this.isInsufficientMaterial() || !this.hasDests(ctx);
		}
		isCheckmate(ctx) {
			ctx = ctx || this.ctx();
			return !ctx.variantEnd && ctx.checkers.nonEmpty() && !this.hasDests(ctx);
		}
		isStalemate(ctx) {
			ctx = ctx || this.ctx();
			return !ctx.variantEnd && ctx.checkers.isEmpty() && !this.hasDests(ctx);
		}
		outcome(ctx) {
			const variantOutcome = this.variantOutcome(ctx);
			if (variantOutcome) return variantOutcome;
			ctx = ctx || this.ctx();
			if (this.isCheckmate(ctx)) return { winner: opposite(this.turn) };
			else if (this.isInsufficientMaterial() || this.isStalemate(ctx)) return { winner: void 0 };
			else return;
		}
		allDests(ctx) {
			ctx = ctx || this.ctx();
			const d = new Map();
			if (ctx.variantEnd) return d;
			for (const square of this.board[this.turn]) d.set(square, this.dests(square, ctx));
			return d;
		}
		play(move) {
			const turn = this.turn;
			const epSquare = this.epSquare;
			const castling = castlingSide(this, move);
			this.epSquare = void 0;
			this.halfmoves += 1;
			if (turn === "black") this.fullmoves += 1;
			this.turn = opposite(turn);
			if (isDrop(move)) {
				this.board.set(move.to, {
					role: move.role,
					color: turn
				});
				if (this.pockets) this.pockets[turn][move.role]--;
				if (move.role === "pawn") this.halfmoves = 0;
			} else {
				const piece = this.board.take(move.from);
				if (!piece) return;
				let epCapture;
				if (piece.role === "pawn") {
					this.halfmoves = 0;
					if (move.to === epSquare) epCapture = this.board.take(move.to + (turn === "white" ? -8 : 8));
					const delta = move.from - move.to;
					if (Math.abs(delta) === 16 && 8 <= move.from && move.from <= 55) this.epSquare = move.from + move.to >> 1;
					if (move.promotion) {
						piece.role = move.promotion;
						piece.promoted = !!this.pockets;
					}
				} else if (piece.role === "rook") this.castles.discardRook(move.from);
				else if (piece.role === "king") {
					if (castling) {
						const rookFrom = this.castles.rook[turn][castling];
						if (defined(rookFrom)) {
							const rook = this.board.take(rookFrom);
							this.board.set(kingCastlesTo(turn, castling), piece);
							if (rook) this.board.set(rookCastlesTo(turn, castling), rook);
						}
					}
					this.castles.discardColor(turn);
				}
				if (!castling) {
					const capture = this.board.set(move.to, piece) || epCapture;
					if (capture) this.playCaptureAt(move.to, capture);
				}
			}
			if (this.remainingChecks) {
				if (this.isCheck()) this.remainingChecks[turn] = Math.max(this.remainingChecks[turn] - 1, 0);
			}
		}
	};
	var Chess = class extends Position {
		constructor() {
			super("chess");
		}
		static default() {
			const pos = new this();
			pos.reset();
			return pos;
		}
		static fromSetup(setup) {
			const pos = new this();
			pos.setupUnchecked(setup);
			return pos.validate().map((_) => pos);
		}
		clone() {
			return super.clone();
		}
	};
	var validEpSquare = (pos, square) => {
		if (!defined(square)) return;
		const epRank = pos.turn === "white" ? 5 : 2;
		const forward = pos.turn === "white" ? 8 : -8;
		if (squareRank(square) !== epRank) return;
		if (pos.board.occupied.has(square) || pos.board.occupied.has(square + forward)) return;
		const pawn = square - forward;
		if (!pos.board.pawn.has(pawn) || !pos.board[opposite(pos.turn)].has(pawn)) return;
		return square;
	};
	var legalEpSquare = (pos) => {
		if (!defined(pos.epSquare)) return;
		const ctx = pos.ctx();
		const candidates = pos.board.pieces(pos.turn, "pawn").intersect(pawnAttacks(opposite(pos.turn), pos.epSquare));
		for (const candidate of candidates) if (pos.dests(candidate, ctx).has(pos.epSquare)) return pos.epSquare;
	};
	var canCaptureEp = (pos, pawnFrom, ctx) => {
		if (!defined(pos.epSquare)) return false;
		if (!pawnAttacks(pos.turn, pawnFrom).has(pos.epSquare)) return false;
		if (!defined(ctx.king)) return true;
		const delta = pos.turn === "white" ? 8 : -8;
		const captured = pos.epSquare - delta;
		return pos.kingAttackers(ctx.king, opposite(pos.turn), pos.board.occupied.toggle(pawnFrom).toggle(captured).with(pos.epSquare)).without(captured).isEmpty();
	};
	var castlingDest = (pos, side, ctx) => {
		if (!defined(ctx.king) || ctx.checkers.nonEmpty()) return SquareSet.empty();
		const rook = pos.castles.rook[pos.turn][side];
		if (!defined(rook)) return SquareSet.empty();
		if (pos.castles.path[pos.turn][side].intersects(pos.board.occupied)) return SquareSet.empty();
		const kingTo = kingCastlesTo(pos.turn, side);
		const kingPath = between(ctx.king, kingTo);
		const occ = pos.board.occupied.without(ctx.king);
		for (const sq of kingPath) if (pos.kingAttackers(sq, opposite(pos.turn), occ).nonEmpty()) return SquareSet.empty();
		const rookTo = rookCastlesTo(pos.turn, side);
		const after = pos.board.occupied.toggle(ctx.king).toggle(rook).toggle(rookTo);
		if (pos.kingAttackers(kingTo, opposite(pos.turn), after).nonEmpty()) return SquareSet.empty();
		return SquareSet.fromSquare(rook);
	};
	var pseudoDests = (pos, square, ctx) => {
		if (ctx.variantEnd) return SquareSet.empty();
		const piece = pos.board.get(square);
		if (!piece || piece.color !== pos.turn) return SquareSet.empty();
		let pseudo = attacks(piece, square, pos.board.occupied);
		if (piece.role === "pawn") {
			let captureTargets = pos.board[opposite(pos.turn)];
			if (defined(pos.epSquare)) captureTargets = captureTargets.with(pos.epSquare);
			pseudo = pseudo.intersect(captureTargets);
			const delta = pos.turn === "white" ? 8 : -8;
			const step = square + delta;
			if (0 <= step && step < 64 && !pos.board.occupied.has(step)) {
				pseudo = pseudo.with(step);
				const canDoubleStep = pos.turn === "white" ? square < 16 : square >= 48;
				const doubleStep = step + delta;
				if (canDoubleStep && !pos.board.occupied.has(doubleStep)) pseudo = pseudo.with(doubleStep);
			}
			return pseudo;
		} else pseudo = pseudo.diff(pos.board[pos.turn]);
		if (square === ctx.king) return pseudo.union(castlingDest(pos, "a", ctx)).union(castlingDest(pos, "h", ctx));
		else return pseudo;
	};
	var castlingSide = (pos, move) => {
		if (isDrop(move)) return;
		const delta = move.to - move.from;
		if (Math.abs(delta) !== 2 && !pos.board[pos.turn].has(move.to)) return;
		if (!pos.board.king.has(move.from)) return;
		return delta > 0 ? "h" : "a";
	};
	var normalizeMove = (pos, move) => {
		const side = castlingSide(pos, move);
		if (!side) return move;
		const rookFrom = pos.castles.rook[pos.turn][side];
		return {
			from: move.from,
			to: defined(rookFrom) ? rookFrom : move.to
		};
	};
	var MaterialSide = class MaterialSide {
		constructor() {}
		static empty() {
			const m = new MaterialSide();
			for (const role of ROLES) m[role] = 0;
			return m;
		}
		static fromBoard(board, color) {
			const m = new MaterialSide();
			for (const role of ROLES) m[role] = board.pieces(color, role).size();
			return m;
		}
		clone() {
			const m = new MaterialSide();
			for (const role of ROLES) m[role] = this[role];
			return m;
		}
		equals(other) {
			return ROLES.every((role) => this[role] === other[role]);
		}
		add(other) {
			const m = new MaterialSide();
			for (const role of ROLES) m[role] = this[role] + other[role];
			return m;
		}
		subtract(other) {
			const m = new MaterialSide();
			for (const role of ROLES) m[role] = this[role] - other[role];
			return m;
		}
		nonEmpty() {
			return ROLES.some((role) => this[role] > 0);
		}
		isEmpty() {
			return !this.nonEmpty();
		}
		hasPawns() {
			return this.pawn > 0;
		}
		hasNonPawns() {
			return this.knight > 0 || this.bishop > 0 || this.rook > 0 || this.queen > 0 || this.king > 0;
		}
		size() {
			return this.pawn + this.knight + this.bishop + this.rook + this.queen + this.king;
		}
	};
	var Material = class Material {
		constructor(white, black) {
			this.white = white;
			this.black = black;
		}
		static empty() {
			return new Material(MaterialSide.empty(), MaterialSide.empty());
		}
		static fromBoard(board) {
			return new Material(MaterialSide.fromBoard(board, "white"), MaterialSide.fromBoard(board, "black"));
		}
		clone() {
			return new Material(this.white.clone(), this.black.clone());
		}
		equals(other) {
			return this.white.equals(other.white) && this.black.equals(other.black);
		}
		add(other) {
			return new Material(this.white.add(other.white), this.black.add(other.black));
		}
		subtract(other) {
			return new Material(this.white.subtract(other.white), this.black.subtract(other.black));
		}
		count(role) {
			return this.white[role] + this.black[role];
		}
		size() {
			return this.white.size() + this.black.size();
		}
		isEmpty() {
			return this.white.isEmpty() && this.black.isEmpty();
		}
		nonEmpty() {
			return !this.isEmpty();
		}
		hasPawns() {
			return this.white.hasPawns() || this.black.hasPawns();
		}
		hasNonPawns() {
			return this.white.hasNonPawns() || this.black.hasNonPawns();
		}
	};
	var RemainingChecks = class RemainingChecks {
		constructor(white, black) {
			this.white = white;
			this.black = black;
		}
		static default() {
			return new RemainingChecks(3, 3);
		}
		clone() {
			return new RemainingChecks(this.white, this.black);
		}
		equals(other) {
			return this.white === other.white && this.black === other.black;
		}
	};
	var InvalidFen;
	(function(InvalidFen) {
		InvalidFen["Fen"] = "ERR_FEN";
		InvalidFen["Board"] = "ERR_BOARD";
		InvalidFen["Pockets"] = "ERR_POCKETS";
		InvalidFen["Turn"] = "ERR_TURN";
		InvalidFen["Castling"] = "ERR_CASTLING";
		InvalidFen["EpSquare"] = "ERR_EP_SQUARE";
		InvalidFen["RemainingChecks"] = "ERR_REMAINING_CHECKS";
		InvalidFen["Halfmoves"] = "ERR_HALFMOVES";
		InvalidFen["Fullmoves"] = "ERR_FULLMOVES";
	})(InvalidFen || (InvalidFen = {}));
	var FenError = class extends Error {};
	var nthIndexOf = (haystack, needle, n) => {
		let index = haystack.indexOf(needle);
		while (n-- > 0) {
			if (index === -1) break;
			index = haystack.indexOf(needle, index + needle.length);
		}
		return index;
	};
	var parseSmallUint = (str) => /^\d{1,4}$/.test(str) ? parseInt(str, 10) : void 0;
	var charToPiece = (ch) => {
		const role = charToRole(ch);
		return role && {
			role,
			color: ch.toLowerCase() === ch ? "black" : "white"
		};
	};
	var parseBoardFen = (boardPart) => {
		const board = Board.empty();
		let rank = 7;
		let file = 0;
		for (let i = 0; i < boardPart.length; i++) {
			const c = boardPart[i];
			if (c === "/" && file === 8) {
				file = 0;
				rank--;
			} else {
				const step = parseInt(c, 10);
				if (step > 0) file += step;
				else {
					if (file >= 8 || rank < 0) return Result.err(new FenError(InvalidFen.Board));
					const square = file + rank * 8;
					const piece = charToPiece(c);
					if (!piece) return Result.err(new FenError(InvalidFen.Board));
					if (boardPart[i + 1] === "~") {
						piece.promoted = true;
						i++;
					}
					board.set(square, piece);
					file++;
				}
			}
		}
		if (rank !== 0 || file !== 8) return Result.err(new FenError(InvalidFen.Board));
		return Result.ok(board);
	};
	var parsePockets = (pocketPart) => {
		if (pocketPart.length > 64) return Result.err(new FenError(InvalidFen.Pockets));
		const pockets = Material.empty();
		for (const c of pocketPart) {
			const piece = charToPiece(c);
			if (!piece) return Result.err(new FenError(InvalidFen.Pockets));
			pockets[piece.color][piece.role]++;
		}
		return Result.ok(pockets);
	};
	var parseCastlingFen = (board, castlingPart) => {
		let castlingRights = SquareSet.empty();
		if (castlingPart === "-") return Result.ok(castlingRights);
		for (const c of castlingPart) {
			const lower = c.toLowerCase();
			const color = c === lower ? "black" : "white";
			const rank = color === "white" ? 0 : 7;
			if ("a" <= lower && lower <= "h") castlingRights = castlingRights.with(squareFromCoords(lower.charCodeAt(0) - "a".charCodeAt(0), rank));
			else if (lower === "k" || lower === "q") {
				const rooksAndKings = board[color].intersect(SquareSet.backrank(color)).intersect(board.rook.union(board.king));
				const candidate = lower === "k" ? rooksAndKings.last() : rooksAndKings.first();
				castlingRights = castlingRights.with(defined(candidate) && board.rook.has(candidate) ? candidate : squareFromCoords(lower === "k" ? 7 : 0, rank));
			} else return Result.err(new FenError(InvalidFen.Castling));
		}
		if (COLORS.some((color) => SquareSet.backrank(color).intersect(castlingRights).size() > 2)) return Result.err(new FenError(InvalidFen.Castling));
		return Result.ok(castlingRights);
	};
	var parseRemainingChecks = (part) => {
		const parts = part.split("+");
		if (parts.length === 3 && parts[0] === "") {
			const white = parseSmallUint(parts[1]);
			const black = parseSmallUint(parts[2]);
			if (!defined(white) || white > 3 || !defined(black) || black > 3) return Result.err(new FenError(InvalidFen.RemainingChecks));
			return Result.ok(new RemainingChecks(3 - white, 3 - black));
		} else if (parts.length === 2) {
			const white = parseSmallUint(parts[0]);
			const black = parseSmallUint(parts[1]);
			if (!defined(white) || white > 3 || !defined(black) || black > 3) return Result.err(new FenError(InvalidFen.RemainingChecks));
			return Result.ok(new RemainingChecks(white, black));
		} else return Result.err(new FenError(InvalidFen.RemainingChecks));
	};
	var parseFen = (fen) => {
		const parts = fen.split(/[\s_]+/);
		const boardPart = parts.shift();
		let board;
		let pockets = Result.ok(void 0);
		if (boardPart.endsWith("]")) {
			const pocketStart = boardPart.indexOf("[");
			if (pocketStart === -1) return Result.err(new FenError(InvalidFen.Fen));
			board = parseBoardFen(boardPart.slice(0, pocketStart));
			pockets = parsePockets(boardPart.slice(pocketStart + 1, -1));
		} else {
			const pocketStart = nthIndexOf(boardPart, "/", 7);
			if (pocketStart === -1) board = parseBoardFen(boardPart);
			else {
				board = parseBoardFen(boardPart.slice(0, pocketStart));
				pockets = parsePockets(boardPart.slice(pocketStart + 1));
			}
		}
		let turn;
		const turnPart = parts.shift();
		if (!defined(turnPart) || turnPart === "w") turn = "white";
		else if (turnPart === "b") turn = "black";
		else return Result.err(new FenError(InvalidFen.Turn));
		return board.chain((board) => {
			const castlingPart = parts.shift();
			const castlingRights = defined(castlingPart) ? parseCastlingFen(board, castlingPart) : Result.ok(SquareSet.empty());
			const epPart = parts.shift();
			let epSquare;
			if (defined(epPart) && epPart !== "-") {
				epSquare = parseSquare(epPart);
				if (!defined(epSquare)) return Result.err(new FenError(InvalidFen.EpSquare));
			}
			let halfmovePart = parts.shift();
			let earlyRemainingChecks;
			if (defined(halfmovePart) && halfmovePart.includes("+")) {
				earlyRemainingChecks = parseRemainingChecks(halfmovePart);
				halfmovePart = parts.shift();
			}
			const halfmoves = defined(halfmovePart) ? parseSmallUint(halfmovePart) : 0;
			if (!defined(halfmoves)) return Result.err(new FenError(InvalidFen.Halfmoves));
			const fullmovesPart = parts.shift();
			const fullmoves = defined(fullmovesPart) ? parseSmallUint(fullmovesPart) : 1;
			if (!defined(fullmoves)) return Result.err(new FenError(InvalidFen.Fullmoves));
			const remainingChecksPart = parts.shift();
			let remainingChecks = Result.ok(void 0);
			if (defined(remainingChecksPart)) {
				if (defined(earlyRemainingChecks)) return Result.err(new FenError(InvalidFen.RemainingChecks));
				remainingChecks = parseRemainingChecks(remainingChecksPart);
			} else if (defined(earlyRemainingChecks)) remainingChecks = earlyRemainingChecks;
			if (parts.length > 0) return Result.err(new FenError(InvalidFen.Fen));
			return pockets.chain((pockets) => castlingRights.chain((castlingRights) => remainingChecks.map((remainingChecks) => {
				return {
					board,
					pockets,
					turn,
					castlingRights,
					remainingChecks,
					epSquare,
					halfmoves,
					fullmoves: Math.max(1, fullmoves)
				};
			})));
		});
	};
	var makePiece = (piece) => {
		let r = roleToChar(piece.role);
		if (piece.color === "white") r = r.toUpperCase();
		if (piece.promoted) r += "~";
		return r;
	};
	var makeBoardFen = (board) => {
		let fen = "";
		let empty = 0;
		for (let rank = 7; rank >= 0; rank--) for (let file = 0; file < 8; file++) {
			const square = file + rank * 8;
			const piece = board.get(square);
			if (!piece) empty++;
			else {
				if (empty > 0) {
					fen += empty;
					empty = 0;
				}
				fen += makePiece(piece);
			}
			if (file === 7) {
				if (empty > 0) {
					fen += empty;
					empty = 0;
				}
				if (rank !== 0) fen += "/";
			}
		}
		return fen;
	};
	var makePocket = (material) => ROLES.map((role) => roleToChar(role).repeat(material[role])).join("");
	var makePockets = (pocket) => makePocket(pocket.white).toUpperCase() + makePocket(pocket.black);
	var makeCastlingFen = (board, castlingRights) => {
		let fen = "";
		for (const color of COLORS) {
			const backrank = SquareSet.backrank(color);
			let king = board.kingOf(color);
			if (defined(king) && !backrank.has(king)) king = void 0;
			const candidates = board.pieces(color, "rook").intersect(backrank);
			for (const rook of castlingRights.intersect(backrank).reversed()) if (rook === candidates.first() && defined(king) && rook < king) fen += color === "white" ? "Q" : "q";
			else if (rook === candidates.last() && defined(king) && king < rook) fen += color === "white" ? "K" : "k";
			else {
				const file = FILE_NAMES[squareFile(rook)];
				fen += color === "white" ? file.toUpperCase() : file;
			}
		}
		return fen || "-";
	};
	var makeRemainingChecks = (checks) => `${checks.white}+${checks.black}`;
	var makeFen = (setup, opts) => [
		makeBoardFen(setup.board) + (setup.pockets ? `[${makePockets(setup.pockets)}]` : ""),
		setup.turn[0],
		makeCastlingFen(setup.board, setup.castlingRights),
		defined(setup.epSquare) ? makeSquare(setup.epSquare) : "-",
		...setup.remainingChecks ? [makeRemainingChecks(setup.remainingChecks)] : [],
		...(opts === null || opts === void 0 ? void 0 : opts.epd) ? [] : [Math.max(0, Math.min(setup.halfmoves, 9999)), Math.max(1, Math.min(setup.fullmoves, 9999))]
	].join(" ");
	var makeSanWithoutSuffix = (pos, move) => {
		let san = "";
		if (isDrop(move)) {
			if (move.role !== "pawn") san = roleToChar(move.role).toUpperCase();
			san += "@" + makeSquare(move.to);
		} else {
			const role = pos.board.getRole(move.from);
			if (!role) return "--";
			if (role === "king" && (pos.board[pos.turn].has(move.to) || Math.abs(move.to - move.from) === 2)) san = move.to > move.from ? "O-O" : "O-O-O";
			else {
				const capture = pos.board.occupied.has(move.to) || role === "pawn" && squareFile(move.from) !== squareFile(move.to);
				if (role !== "pawn") {
					san = roleToChar(role).toUpperCase();
					let others;
					if (role === "king") others = kingAttacks(move.to).intersect(pos.board.king);
					else if (role === "queen") others = queenAttacks(move.to, pos.board.occupied).intersect(pos.board.queen);
					else if (role === "rook") others = rookAttacks(move.to, pos.board.occupied).intersect(pos.board.rook);
					else if (role === "bishop") others = bishopAttacks(move.to, pos.board.occupied).intersect(pos.board.bishop);
					else others = knightAttacks(move.to).intersect(pos.board.knight);
					others = others.intersect(pos.board[pos.turn]).without(move.from);
					if (others.nonEmpty()) {
						const ctx = pos.ctx();
						for (const from of others) if (!pos.dests(from, ctx).has(move.to)) others = others.without(from);
						if (others.nonEmpty()) {
							let row = false;
							let column = others.intersects(SquareSet.fromRank(squareRank(move.from)));
							if (others.intersects(SquareSet.fromFile(squareFile(move.from)))) row = true;
							else column = true;
							if (column) san += FILE_NAMES[squareFile(move.from)];
							if (row) san += RANK_NAMES[squareRank(move.from)];
						}
					}
				} else if (capture) san = FILE_NAMES[squareFile(move.from)];
				if (capture) san += "x";
				san += makeSquare(move.to);
				if (move.promotion) san += "=" + roleToChar(move.promotion).toUpperCase();
			}
		}
		return san;
	};
	var makeSanAndPlay = (pos, move) => {
		var _a;
		const san = makeSanWithoutSuffix(pos, move);
		pos.play(move);
		if ((_a = pos.outcome()) === null || _a === void 0 ? void 0 : _a.winner) return san + "#";
		if (pos.isCheck()) return san + "+";
		return san;
	};
	var makeSan = (pos, move) => makeSanAndPlay(pos.clone(), move);
	var parseSan = (pos, san) => {
		const ctx = pos.ctx();
		const match = san.match(/^([NBRQK])?([a-h])?([1-8])?[-x]?([a-h][1-8])(?:=?([nbrqkNBRQK]))?[+#]?$/);
		if (!match) {
			let castlingSide;
			if (san === "O-O" || san === "O-O+" || san === "O-O#") castlingSide = "h";
			else if (san === "O-O-O" || san === "O-O-O+" || san === "O-O-O#") castlingSide = "a";
			if (castlingSide) {
				const rook = pos.castles.rook[pos.turn][castlingSide];
				if (!defined(ctx.king) || !defined(rook) || !pos.dests(ctx.king, ctx).has(rook)) return;
				return {
					from: ctx.king,
					to: rook
				};
			}
			const match = san.match(/^([pnbrqkPNBRQK])?@([a-h][1-8])[+#]?$/);
			if (!match) return;
			const move = {
				role: match[1] ? charToRole(match[1]) : "pawn",
				to: parseSquare(match[2])
			};
			return pos.isLegal(move, ctx) ? move : void 0;
		}
		const role = match[1] ? charToRole(match[1]) : "pawn";
		const to = parseSquare(match[4]);
		const promotion = match[5] ? charToRole(match[5]) : void 0;
		if (!!promotion !== (role === "pawn" && SquareSet.backranks().has(to))) return;
		if (promotion === "king" && pos.rules !== "antichess") return;
		let candidates = pos.board.pieces(pos.turn, role);
		if (role === "pawn" && !match[2]) candidates = candidates.intersect(SquareSet.fromFile(squareFile(to)));
		else if (match[2]) candidates = candidates.intersect(SquareSet.fromFile(match[2].charCodeAt(0) - "a".charCodeAt(0)));
		if (match[3]) candidates = candidates.intersect(SquareSet.fromRank(match[3].charCodeAt(0) - "1".charCodeAt(0)));
		const pawnAdvance = role === "pawn" ? SquareSet.fromFile(squareFile(to)) : SquareSet.empty();
		candidates = candidates.intersect(pawnAdvance.union(attacks({
			color: opposite(pos.turn),
			role
		}, to, pos.board.occupied)));
		let from;
		for (const candidate of candidates) if (pos.dests(candidate, ctx).has(to)) {
			if (defined(from)) return;
			from = candidate;
		}
		if (!defined(from)) return;
		return {
			from,
			to,
			promotion
		};
	};
	var Crazyhouse = class extends Position {
		constructor() {
			super("crazyhouse");
		}
		reset() {
			super.reset();
			this.pockets = Material.empty();
		}
		setupUnchecked(setup) {
			super.setupUnchecked(setup);
			this.board.promoted = setup.board.promoted.intersect(setup.board.occupied).diff(setup.board.king).diff(setup.board.pawn);
			this.pockets = setup.pockets ? setup.pockets.clone() : Material.empty();
		}
		static default() {
			const pos = new this();
			pos.reset();
			return pos;
		}
		static fromSetup(setup) {
			const pos = new this();
			pos.setupUnchecked(setup);
			return pos.validate().map((_) => pos);
		}
		clone() {
			return super.clone();
		}
		validate() {
			return super.validate().chain((_) => {
				var _a, _b;
				if ((_a = this.pockets) === null || _a === void 0 ? void 0 : _a.count("king")) return Result.err(new PositionError(IllegalSetup.Kings));
				if ((((_b = this.pockets) === null || _b === void 0 ? void 0 : _b.size()) || 0) + this.board.occupied.size() > 64) return Result.err(new PositionError(IllegalSetup.Variant));
				return Result.ok(void 0);
			});
		}
		hasInsufficientMaterial(color) {
			if (!this.pockets) return super.hasInsufficientMaterial(color);
			return this.board.occupied.size() + this.pockets.size() <= 3 && this.board.pawn.isEmpty() && this.board.promoted.isEmpty() && this.board.rooksAndQueens().isEmpty() && this.pockets.count("pawn") <= 0 && this.pockets.count("rook") <= 0 && this.pockets.count("queen") <= 0;
		}
		dropDests(ctx) {
			var _a, _b;
			const mask = this.board.occupied.complement().intersect(((_a = this.pockets) === null || _a === void 0 ? void 0 : _a[this.turn].hasNonPawns()) ? SquareSet.full() : ((_b = this.pockets) === null || _b === void 0 ? void 0 : _b[this.turn].hasPawns()) ? SquareSet.backranks().complement() : SquareSet.empty());
			ctx = ctx || this.ctx();
			if (defined(ctx.king) && ctx.checkers.nonEmpty()) {
				const checker = ctx.checkers.singleSquare();
				if (!defined(checker)) return SquareSet.empty();
				return mask.intersect(between(checker, ctx.king));
			} else return mask;
		}
	};
	var Atomic = class extends Position {
		constructor() {
			super("atomic");
		}
		static default() {
			const pos = new this();
			pos.reset();
			return pos;
		}
		static fromSetup(setup) {
			const pos = new this();
			pos.setupUnchecked(setup);
			return pos.validate().map((_) => pos);
		}
		clone() {
			return super.clone();
		}
		validate() {
			if (this.board.occupied.isEmpty()) return Result.err(new PositionError(IllegalSetup.Empty));
			if (this.board.king.size() > 2) return Result.err(new PositionError(IllegalSetup.Kings));
			const otherKing = this.board.kingOf(opposite(this.turn));
			if (!defined(otherKing)) return Result.err(new PositionError(IllegalSetup.Kings));
			if (this.kingAttackers(otherKing, this.turn, this.board.occupied).nonEmpty()) return Result.err(new PositionError(IllegalSetup.OppositeCheck));
			if (SquareSet.backranks().intersects(this.board.pawn)) return Result.err(new PositionError(IllegalSetup.PawnsOnBackrank));
			return Result.ok(void 0);
		}
		kingAttackers(square, attacker, occupied) {
			const attackerKings = this.board.pieces(attacker, "king");
			if (attackerKings.isEmpty() || kingAttacks(square).intersects(attackerKings)) return SquareSet.empty();
			return super.kingAttackers(square, attacker, occupied);
		}
		playCaptureAt(square, captured) {
			super.playCaptureAt(square, captured);
			this.board.take(square);
			for (const explode of kingAttacks(square).intersect(this.board.occupied).diff(this.board.pawn)) {
				const piece = this.board.take(explode);
				if ((piece === null || piece === void 0 ? void 0 : piece.role) === "rook") this.castles.discardRook(explode);
				if ((piece === null || piece === void 0 ? void 0 : piece.role) === "king") this.castles.discardColor(piece.color);
			}
		}
		hasInsufficientMaterial(color) {
			if (this.board.pieces(opposite(color), "king").isEmpty()) return false;
			if (this.board[color].diff(this.board.king).isEmpty()) return true;
			if (this.board[opposite(color)].diff(this.board.king).nonEmpty()) {
				if (this.board.occupied.equals(this.board.bishop.union(this.board.king))) {
					if (!this.board.bishop.intersect(this.board.white).intersects(SquareSet.darkSquares())) return !this.board.bishop.intersect(this.board.black).intersects(SquareSet.lightSquares());
					if (!this.board.bishop.intersect(this.board.white).intersects(SquareSet.lightSquares())) return !this.board.bishop.intersect(this.board.black).intersects(SquareSet.darkSquares());
				}
				return false;
			}
			if (this.board.queen.nonEmpty() || this.board.pawn.nonEmpty()) return false;
			if (this.board.knight.union(this.board.bishop).union(this.board.rook).size() === 1) return true;
			if (this.board.occupied.equals(this.board.knight.union(this.board.king))) return this.board.knight.size() <= 2;
			return false;
		}
		dests(square, ctx) {
			ctx = ctx || this.ctx();
			let dests = SquareSet.empty();
			for (const to of pseudoDests(this, square, ctx)) {
				const after = this.clone();
				after.play({
					from: square,
					to
				});
				const ourKing = after.board.kingOf(this.turn);
				if (defined(ourKing) && (!defined(after.board.kingOf(after.turn)) || after.kingAttackers(ourKing, after.turn, after.board.occupied).isEmpty())) dests = dests.with(to);
			}
			return dests;
		}
		isVariantEnd() {
			return !!this.variantOutcome();
		}
		variantOutcome(_ctx) {
			for (const color of COLORS) if (this.board.pieces(color, "king").isEmpty()) return { winner: opposite(color) };
		}
	};
	var Antichess = class extends Position {
		constructor() {
			super("antichess");
		}
		reset() {
			super.reset();
			this.castles = Castles.empty();
		}
		setupUnchecked(setup) {
			super.setupUnchecked(setup);
			this.castles = Castles.empty();
		}
		static default() {
			const pos = new this();
			pos.reset();
			return pos;
		}
		static fromSetup(setup) {
			const pos = new this();
			pos.setupUnchecked(setup);
			return pos.validate().map((_) => pos);
		}
		clone() {
			return super.clone();
		}
		validate() {
			if (this.board.occupied.isEmpty()) return Result.err(new PositionError(IllegalSetup.Empty));
			if (this.board[opposite(this.turn)].isEmpty()) return Result.err(new PositionError(IllegalSetup.Variant));
			if (SquareSet.backranks().intersects(this.board.pawn)) return Result.err(new PositionError(IllegalSetup.PawnsOnBackrank));
			return Result.ok(void 0);
		}
		kingAttackers(_square, _attacker, _occupied) {
			return SquareSet.empty();
		}
		ctx() {
			const ctx = super.ctx();
			if (defined(this.epSquare) && pawnAttacks(opposite(this.turn), this.epSquare).intersects(this.board.pieces(this.turn, "pawn"))) {
				ctx.mustCapture = true;
				return ctx;
			}
			const enemy = this.board[opposite(this.turn)];
			for (const from of this.board[this.turn]) if (pseudoDests(this, from, ctx).intersects(enemy)) {
				ctx.mustCapture = true;
				return ctx;
			}
			return ctx;
		}
		dests(square, ctx) {
			ctx = ctx || this.ctx();
			const dests = pseudoDests(this, square, ctx);
			const enemy = this.board[opposite(this.turn)];
			return dests.intersect(ctx.mustCapture ? defined(this.epSquare) && this.board.getRole(square) === "pawn" ? enemy.with(this.epSquare) : enemy : SquareSet.full());
		}
		hasInsufficientMaterial(color) {
			if (this.board[color].isEmpty()) return false;
			if (this.board[opposite(color)].isEmpty()) return true;
			if (this.board.occupied.equals(this.board.bishop)) {
				const weSomeOnLight = this.board[color].intersects(SquareSet.lightSquares());
				const weSomeOnDark = this.board[color].intersects(SquareSet.darkSquares());
				const theyAllOnDark = this.board[opposite(color)].isDisjoint(SquareSet.lightSquares());
				const theyAllOnLight = this.board[opposite(color)].isDisjoint(SquareSet.darkSquares());
				return weSomeOnLight && theyAllOnDark || weSomeOnDark && theyAllOnLight;
			}
			if (this.board.occupied.equals(this.board.knight) && this.board.occupied.size() === 2) return this.board.white.intersects(SquareSet.lightSquares()) !== this.board.black.intersects(SquareSet.darkSquares()) !== (this.turn === color);
			return false;
		}
		isVariantEnd() {
			return this.board[this.turn].isEmpty();
		}
		variantOutcome(ctx) {
			ctx = ctx || this.ctx();
			if (ctx.variantEnd || this.isStalemate(ctx)) return { winner: this.turn };
		}
	};
	var KingOfTheHill = class extends Position {
		constructor() {
			super("kingofthehill");
		}
		static default() {
			const pos = new this();
			pos.reset();
			return pos;
		}
		static fromSetup(setup) {
			const pos = new this();
			pos.setupUnchecked(setup);
			return pos.validate().map((_) => pos);
		}
		clone() {
			return super.clone();
		}
		hasInsufficientMaterial(_color) {
			return false;
		}
		isVariantEnd() {
			return this.board.king.intersects(SquareSet.center());
		}
		variantOutcome(_ctx) {
			for (const color of COLORS) if (this.board.pieces(color, "king").intersects(SquareSet.center())) return { winner: color };
		}
	};
	var ThreeCheck = class extends Position {
		constructor() {
			super("3check");
		}
		reset() {
			super.reset();
			this.remainingChecks = RemainingChecks.default();
		}
		setupUnchecked(setup) {
			var _a;
			super.setupUnchecked(setup);
			this.remainingChecks = ((_a = setup.remainingChecks) === null || _a === void 0 ? void 0 : _a.clone()) || RemainingChecks.default();
		}
		static default() {
			const pos = new this();
			pos.reset();
			return pos;
		}
		static fromSetup(setup) {
			const pos = new this();
			pos.setupUnchecked(setup);
			return pos.validate().map((_) => pos);
		}
		clone() {
			return super.clone();
		}
		hasInsufficientMaterial(color) {
			return this.board.pieces(color, "king").equals(this.board[color]);
		}
		isVariantEnd() {
			return !!this.remainingChecks && (this.remainingChecks.white <= 0 || this.remainingChecks.black <= 0);
		}
		variantOutcome(_ctx) {
			if (this.remainingChecks) {
				for (const color of COLORS) if (this.remainingChecks[color] <= 0) return { winner: color };
			}
		}
	};
	var racingKingsBoard = () => {
		const board = Board.empty();
		board.occupied = new SquareSet(65535, 0);
		board.promoted = SquareSet.empty();
		board.white = new SquareSet(61680, 0);
		board.black = new SquareSet(3855, 0);
		board.pawn = SquareSet.empty();
		board.knight = new SquareSet(6168, 0);
		board.bishop = new SquareSet(9252, 0);
		board.rook = new SquareSet(16962, 0);
		board.queen = new SquareSet(129, 0);
		board.king = new SquareSet(33024, 0);
		return board;
	};
	var RacingKings = class extends Position {
		constructor() {
			super("racingkings");
		}
		reset() {
			this.board = racingKingsBoard();
			this.pockets = void 0;
			this.turn = "white";
			this.castles = Castles.empty();
			this.epSquare = void 0;
			this.remainingChecks = void 0;
			this.halfmoves = 0;
			this.fullmoves = 1;
		}
		setupUnchecked(setup) {
			super.setupUnchecked(setup);
			this.castles = Castles.empty();
		}
		static default() {
			const pos = new this();
			pos.reset();
			return pos;
		}
		static fromSetup(setup) {
			const pos = new this();
			pos.setupUnchecked(setup);
			return pos.validate().map((_) => pos);
		}
		clone() {
			return super.clone();
		}
		validate() {
			if (this.isCheck() || this.board.pawn.nonEmpty()) return Result.err(new PositionError(IllegalSetup.Variant));
			return super.validate();
		}
		dests(square, ctx) {
			ctx = ctx || this.ctx();
			let dests = SquareSet.empty();
			for (const to of super.dests(square, ctx)) {
				const move = {
					from: square,
					to
				};
				const after = this.clone();
				after.play(move);
				if (!after.isCheck()) dests = dests.with(to);
			}
			return dests;
		}
		hasInsufficientMaterial(_color) {
			return false;
		}
		isVariantEnd() {
			const goal = SquareSet.fromRank(7);
			const inGoal = this.board.king.intersect(goal);
			if (inGoal.isEmpty()) return false;
			if (this.turn === "white" || inGoal.intersects(this.board.black)) return true;
			const blackKing = this.board.kingOf("black");
			if (defined(blackKing)) {
				const occ = this.board.occupied.without(blackKing);
				for (const target of kingAttacks(blackKing).intersect(goal).diff(this.board.black)) if (this.kingAttackers(target, "white", occ).isEmpty()) return false;
			}
			return true;
		}
		variantOutcome(ctx) {
			if (ctx ? !ctx.variantEnd : !this.isVariantEnd()) return;
			const goal = SquareSet.fromRank(7);
			const blackInGoal = this.board.pieces("black", "king").intersects(goal);
			const whiteInGoal = this.board.pieces("white", "king").intersects(goal);
			if (blackInGoal && !whiteInGoal) return { winner: "black" };
			if (whiteInGoal && !blackInGoal) return { winner: "white" };
			return { winner: void 0 };
		}
	};
	var hordeBoard = () => {
		const board = Board.empty();
		board.occupied = new SquareSet(0xffffffff, 0xffff0066);
		board.promoted = SquareSet.empty();
		board.white = new SquareSet(0xffffffff, 102);
		board.black = new SquareSet(0, 0xffff0000);
		board.pawn = new SquareSet(0xffffffff, 0xff0066);
		board.knight = new SquareSet(0, 0x42000000);
		board.bishop = new SquareSet(0, 603979776);
		board.rook = new SquareSet(0, 0x81000000);
		board.queen = new SquareSet(0, 0x8000000);
		board.king = new SquareSet(0, 268435456);
		return board;
	};
	var Horde = class extends Position {
		constructor() {
			super("horde");
		}
		reset() {
			this.board = hordeBoard();
			this.pockets = void 0;
			this.turn = "white";
			this.castles = Castles.default();
			this.castles.discardColor("white");
			this.epSquare = void 0;
			this.remainingChecks = void 0;
			this.halfmoves = 0;
			this.fullmoves = 1;
		}
		static default() {
			const pos = new this();
			pos.reset();
			return pos;
		}
		static fromSetup(setup) {
			const pos = new this();
			pos.setupUnchecked(setup);
			return pos.validate().map((_) => pos);
		}
		clone() {
			return super.clone();
		}
		validate() {
			if (this.board.occupied.isEmpty()) return Result.err(new PositionError(IllegalSetup.Empty));
			if (this.board.king.size() !== 1) return Result.err(new PositionError(IllegalSetup.Kings));
			const otherKing = this.board.kingOf(opposite(this.turn));
			if (defined(otherKing) && this.kingAttackers(otherKing, this.turn, this.board.occupied).nonEmpty()) return Result.err(new PositionError(IllegalSetup.OppositeCheck));
			for (const color of COLORS) {
				const backranks = this.board.pieces(color, "king").isEmpty() ? SquareSet.backrank(opposite(color)) : SquareSet.backranks();
				if (this.board.pieces(color, "pawn").intersects(backranks)) return Result.err(new PositionError(IllegalSetup.PawnsOnBackrank));
			}
			return Result.ok(void 0);
		}
		hasInsufficientMaterial(color) {
			if (this.board.pieces(color, "king").nonEmpty()) return false;
			const oppositeSquareColor = (squareColor) => squareColor === "light" ? "dark" : "light";
			const coloredSquares = (squareColor) => squareColor === "light" ? SquareSet.lightSquares() : SquareSet.darkSquares();
			const hasBishopPair = (side) => {
				const bishops = this.board.pieces(side, "bishop");
				return bishops.intersects(SquareSet.darkSquares()) && bishops.intersects(SquareSet.lightSquares());
			};
			const horde = MaterialSide.fromBoard(this.board, color);
			const hordeBishops = (squareColor) => coloredSquares(squareColor).intersect(this.board.pieces(color, "bishop")).size();
			const hordeBishopColor = hordeBishops("light") >= 1 ? "light" : "dark";
			const hordeNum = horde.pawn + horde.knight + horde.rook + horde.queen + Math.min(hordeBishops("dark"), 2) + Math.min(hordeBishops("light"), 2);
			const pieces = MaterialSide.fromBoard(this.board, opposite(color));
			const piecesBishops = (squareColor) => coloredSquares(squareColor).intersect(this.board.pieces(opposite(color), "bishop")).size();
			const piecesNum = pieces.size();
			const piecesOfRoleNot = (piece) => piecesNum - piece;
			if (hordeNum === 0) return true;
			if (hordeNum >= 4) return false;
			if ((horde.pawn >= 1 || horde.queen >= 1) && hordeNum >= 2) return false;
			if (horde.rook >= 1 && hordeNum >= 2) {
				if (!(hordeNum === 2 && horde.rook === 1 && horde.bishop === 1 && piecesOfRoleNot(piecesBishops(hordeBishopColor)) === 1)) return false;
			}
			if (hordeNum === 1) {
				if (piecesNum === 1) return true;
				else if (horde.queen === 1) return !(pieces.pawn >= 1 || pieces.rook >= 1 || piecesBishops("light") >= 2 || piecesBishops("dark") >= 2);
				else if (horde.pawn === 1) {
					const pawnSquare = this.board.pieces(color, "pawn").last();
					const promoteToQueen = this.clone();
					promoteToQueen.board.set(pawnSquare, {
						color,
						role: "queen"
					});
					const promoteToKnight = this.clone();
					promoteToKnight.board.set(pawnSquare, {
						color,
						role: "knight"
					});
					return promoteToQueen.hasInsufficientMaterial(color) && promoteToKnight.hasInsufficientMaterial(color);
				} else if (horde.rook === 1) return !(pieces.pawn >= 2 || pieces.rook >= 1 && pieces.pawn >= 1 || pieces.rook >= 1 && pieces.knight >= 1 || pieces.pawn >= 1 && pieces.knight >= 1);
				else if (horde.bishop === 1) return !(piecesBishops(oppositeSquareColor(hordeBishopColor)) >= 2 || piecesBishops(oppositeSquareColor(hordeBishopColor)) >= 1 && pieces.pawn >= 1 || pieces.pawn >= 2);
				else if (horde.knight === 1) return !(piecesNum >= 4 && (pieces.knight >= 2 || pieces.pawn >= 2 || pieces.rook >= 1 && pieces.knight >= 1 || pieces.rook >= 1 && pieces.bishop >= 1 || pieces.knight >= 1 && pieces.bishop >= 1 || pieces.rook >= 1 && pieces.pawn >= 1 || pieces.knight >= 1 && pieces.pawn >= 1 || pieces.bishop >= 1 && pieces.pawn >= 1 || hasBishopPair(opposite(color)) && pieces.pawn >= 1) && (piecesBishops("dark") < 2 || piecesOfRoleNot(piecesBishops("dark")) >= 3) && (piecesBishops("light") < 2 || piecesOfRoleNot(piecesBishops("light")) >= 3));
			} else if (hordeNum === 2) {
				if (piecesNum === 1) return true;
				else if (horde.knight === 2) return pieces.pawn + pieces.bishop + pieces.knight < 1;
				else if (hasBishopPair(color)) return !(pieces.pawn >= 1 || pieces.bishop >= 1 || pieces.knight >= 1 && pieces.rook + pieces.queen >= 1);
				else if (horde.bishop >= 1 && horde.knight >= 1) return !(pieces.pawn >= 1 || piecesBishops(oppositeSquareColor(hordeBishopColor)) >= 1 || piecesOfRoleNot(piecesBishops(hordeBishopColor)) >= 3);
				else return !(pieces.pawn >= 1 && piecesBishops(oppositeSquareColor(hordeBishopColor)) >= 1 || pieces.pawn >= 1 && pieces.knight >= 1 || piecesBishops(oppositeSquareColor(hordeBishopColor)) >= 1 && pieces.knight >= 1 || piecesBishops(oppositeSquareColor(hordeBishopColor)) >= 2 || pieces.knight >= 2 || pieces.pawn >= 2);
			} else if (hordeNum === 3) {
				if (horde.knight === 2 && horde.bishop === 1 || horde.knight === 3 || hasBishopPair(color)) return false;
				else return piecesNum === 1;
			}
			return true;
		}
		isVariantEnd() {
			return this.board.white.isEmpty() || this.board.black.isEmpty();
		}
		variantOutcome(_ctx) {
			if (this.board.white.isEmpty()) return { winner: "black" };
			if (this.board.black.isEmpty()) return { winner: "white" };
		}
	};
	var setupPosition = (rules, setup) => {
		switch (rules) {
			case "chess": return Chess.fromSetup(setup);
			case "antichess": return Antichess.fromSetup(setup);
			case "atomic": return Atomic.fromSetup(setup);
			case "horde": return Horde.fromSetup(setup);
			case "racingkings": return RacingKings.fromSetup(setup);
			case "kingofthehill": return KingOfTheHill.fromSetup(setup);
			case "3check": return ThreeCheck.fromSetup(setup);
			case "crazyhouse": return Crazyhouse.fromSetup(setup);
		}
	};
	var standard = {
		id: "standard",
		rules: "chess",
		chess960: false
	};
	var chess960 = {
		...standard,
		id: "chess960",
		chess960: true
	};
	function getVariantDefinition(variant) {
		const key = (variant || "standard").toLowerCase().replace(/[\s_-]/g, "");
		if (key === "chess" || key === "fromposition" || key === "standard") return standard;
		if (key === "chess960" || key === "fischerandom") return chess960;
		return null;
	}
	var STANDARD_INITIAL_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
	function parseRules(variant) {
		return getVariantDefinition(variant)?.rules ?? null;
	}
	function loadPosition(fen, variant, unknownVariant = "reject") {
		const rules = parseRules(variant);
		if (!rules && unknownVariant === "reject") return null;
		try {
			const setup = parseFen(fen);
			if (setup.isErr) return null;
			if (!rules) {
				const standard = setupPosition("chess", setup.value);
				return standard.isOk ? standard.value : null;
			}
			const position = setupPosition(rules, setup.value);
			return position.isOk ? position.value : null;
		} catch {
			return null;
		}
	}
	function makeEngineUci(position, move, chess960) {
		if (!chess960 && "from" in move && move.from === position.board.kingOf(position.turn)) {
			const rooks = position.castles.rook[position.turn];
			const side = move.to === rooks.a ? "a" : move.to === rooks.h ? "h" : void 0;
			if (side) return makeSquare(move.from) + makeSquare(kingCastlesTo(position.turn, side));
		}
		return makeUci(move);
	}
	function parseEngineUci(position, uci) {
		const parsed = parseUci(uci);
		if (!parsed) return null;
		const king = position.board.kingOf(position.turn);
		if ("from" in parsed && parsed.from === king) {
			const rooks = position.castles.rook[position.turn];
			const castlingTo = rooks.a !== void 0 && parsed.to === kingCastlesTo(position.turn, "a") ? rooks.a : rooks.h !== void 0 && parsed.to === kingCastlesTo(position.turn, "h") ? rooks.h : void 0;
			if (castlingTo !== void 0) {
				const move = {
					from: king,
					to: castlingTo
				};
				return position.isLegal(move) ? move : null;
			}
		}
		let move;
		try {
			move = normalizeMove(position, parsed);
		} catch {
			return null;
		}
		return position.isLegal(move) ? move : null;
	}
	function canonicalFen(fen, variant) {
		if (typeof fen !== "string") return null;
		const trimmed = fen.trim();
		if (trimmed.split(/\s+/).length !== 6) return null;
		const position = loadPosition(trimmed, variant);
		return position ? makeFen(position.toSetup()) : null;
	}
	function replaySanLine(startFen, sans, variant) {
		const rootFen = canonicalFen(startFen, variant);
		if (!rootFen) return void 0;
		const chess960 = getVariantDefinition(variant)?.chess960 ?? false;
		const root = loadPosition(rootFen, variant);
		if (!root) return void 0;
		const position = root.clone();
		try {
			const moves = [];
			const fens = [rootFen];
			for (const san of sans) {
				if (typeof san !== "string" || !san.trim()) return void 0;
				const move = parseSan(position, san.trim());
				if (!move) return void 0;
				moves.push(makeEngineUci(position, move, chess960));
				position.play(move);
				const fen = makeFen(position.toSetup());
				fens.push(fen);
			}
			return {
				history: {
					startFen: rootFen,
					moves
				},
				fens
			};
		} catch {
			return;
		}
	}
	function hasLegalMoves(fen, variant) {
		const position = loadPosition(fen, variant, "standard");
		return position ? position.hasDests() : null;
	}
	function countLegalMoves(fen, variant) {
		const position = loadPosition(fen, variant, "standard");
		if (!position) return null;
		let total = 0;
		for (const [from, dests] of position.allDests()) {
			let extra = 0;
			if (position.board.getRole(from) === "pawn") {
				for (const to of dests) if (to < 8 || to >= 56) extra += 3;
			}
			total += dests.size() + extra;
		}
		return total;
	}
	function predictFen(fen, uci, variant) {
		const position = loadPosition(fen, variant, "standard");
		if (!position) return null;
		const move = parseUci(uci);
		if (!move || !position.isLegal(move)) return null;
		position.play(move);
		const nextSetup = position.toSetup();
		nextSetup.epSquare = position.epSquare;
		return makeFen(nextSetup);
	}
	function toFourFieldFen(fen) {
		const parts = fen.trim().split(/\s+/);
		return parts.length >= 4 ? parts.slice(0, 4).join(" ") : fen.trim();
	}
	var TABLEBASE_API_URL = "https://tablebase.lichess.org/standard";
	var TABLEBASE_DEFAULT_TIMEOUT_MS = 2e3;
	var TABLEBASE_FAILURE_COOLDOWN_MS = 3e4;
	var MAX_THROTTLED_ELO = 3200;
	var REPORT_CPL_CAP = 1e3;
	var UCI_MOVE_PATTERN = /^[a-h][1-8][a-h][1-8][nbrq]?$/;
	function isValidUciMove(move) {
		return UCI_MOVE_PATTERN.test(move);
	}
	function deferred() {
		let resolve;
		let reject;
		return {
			promise: new Promise((res, rej) => {
				resolve = res;
				reject = rej;
			}),
			resolve,
			reject
		};
	}
	function abortError() {
		return new DOMException("Analysis aborted", "AbortError");
	}
	function asError(reason) {
		if (reason instanceof Error) return reason;
		return new Error(typeof reason === "string" ? reason : "Stockfish worker failed");
	}
	function withTimeout(promise, timeoutMs, label) {
		return new Promise((resolve, reject) => {
			const timer = setTimeout(() => reject(new Error(`${label} timed out after ${timeoutMs} ms`)), timeoutMs);
			promise.then((value) => {
				clearTimeout(timer);
				resolve(value);
			}, (error) => {
				clearTimeout(timer);
				reject(error);
			});
		});
	}
	function tokenValue(tokens, name) {
		const index = tokens.indexOf(name);
		return index >= 0 ? tokens[index + 1] : void 0;
	}
	function finiteInteger(raw) {
		if (raw === void 0 || !/^-?\d+$/.test(raw)) return void 0;
		const value = Number(raw);
		return Number.isSafeInteger(value) ? value : void 0;
	}
	function clampSearchDepth(depth) {
		return Math.max(1, Math.min(100, Math.floor(depth) || 1));
	}
	function clampTimeLimit(timeLimit) {
		const value = Math.floor(timeLimit);
		if (!Number.isFinite(value) || value <= 0) return 0;
		return Math.min(12e4, value);
	}
	function parseInfo(line, previous, job) {
		const tokens = line.trim().split(/\s+/);
		if (tokens[0] !== "info" || tokens[1] === "string") return previous;
		const multipvIndex = tokens.indexOf("multipv");
		const hasMultipvToken = multipvIndex >= 0;
		const multipv = hasMultipvToken ? finiteInteger(tokens[multipvIndex + 1]) ?? 1 : 1;
		const existingLine = job?.multiPvLines.get(multipv);
		const pvIndex = tokens.indexOf("pv");
		const depth = finiteInteger(tokenValue(tokens, "depth")) ?? (multipv === 1 ? previous.depth : existingLine?.depth ?? 0);
		const cpIndex = tokens.indexOf("cp");
		const mateIndex = tokens.indexOf("mate");
		if (pvIndex < 0 && cpIndex < 0 && mateIndex < 0) return previous;
		let evaluation = pvIndex >= 0 ? {} : multipv === 1 ? previous.evaluation : existingLine?.evaluation ?? {};
		const isBound = tokens.includes("lowerbound") || tokens.includes("upperbound");
		if (!isBound) {
			if (cpIndex >= 0) {
				const cp = finiteInteger(tokens[cpIndex + 1]);
				if (cp !== void 0) evaluation = { cp };
			} else if (mateIndex >= 0) {
				const mate = finiteInteger(tokens[mateIndex + 1]);
				if (mate !== void 0) evaluation = { mate };
			}
		}
		if (pvIndex >= 0 && (isBound || !Number.isFinite(evaluation.cp) && !Number.isFinite(evaluation.mate))) return previous;
		const pv = pvIndex >= 0 ? tokens.slice(pvIndex + 1).join(" ") : multipv === 1 ? previous.pv : existingLine?.pv ?? "";
		const nodes = finiteInteger(tokenValue(tokens, "nodes")) ?? previous.nodes;
		const time = finiteInteger(tokenValue(tokens, "time")) ?? previous.time;
		if (job && (hasMultipvToken || pvIndex >= 0)) {
			if (hasMultipvToken) job.hasMultiPv = true;
			if (pvIndex >= 0 || existingLine === void 0) {
				const lineEntry = {
					multipv,
					depth,
					uci: pv ? pv.split(/\s+/)[0] ?? "" : "",
					pv,
					evaluation,
					...nodes !== void 0 ? { nodes } : {},
					...time !== void 0 ? { time } : {}
				};
				job.multiPvLines.set(multipv, lineEntry);
				if (depth > 0 && pvIndex >= 0 && (Number.isFinite(evaluation.cp) || Number.isFinite(evaluation.mate))) {
					let snapshot = job.multiPvSnapshots.get(depth);
					if (!snapshot) {
						snapshot = new Map();
						job.multiPvSnapshots.set(depth, snapshot);
					}
					snapshot.set(multipv, lineEntry);
					const expectedCount = job.legalMoves ? Math.min(job.multiPv, job.legalMoves) : job.multiPv;
					if (job.onDepthComplete && snapshot.size >= expectedCount) {
						const lines = Array.from(snapshot.values()).sort((a, b) => a.multipv - b.multipv);
						job.onDepthComplete(depth, lines);
					}
				}
			}
		}
		if (multipv === 1) return {
			depth,
			pv,
			evaluation,
			nodes,
			time
		};
		return previous;
	}
	function positionCommand(fen, history) {
		if (history && typeof history.startFen === "string" && history.startFen.length > 0 && !/[\r\n]/.test(history.startFen) && Array.isArray(history.moves) && history.moves.every(isValidUciMove)) {
			const moves = history.moves.join(" ");
			return `position fen ${history.startFen}${moves ? ` moves ${moves}` : ""}`;
		}
		return `position fen ${fen}`;
	}
	var UciClient = class {
		workerFactory;
		worker = null;
		disposed = false;
		setupController = null;
		setupWaiter = null;
		drainWaiter = null;
		ready = false;
		readyPromise = null;
		uciWaiter = null;
		readyWaiter = null;
		active = null;
		appliedMultiPv = 3;
		ponderJob = null;
		queue = [];
		pumping = false;
		resetRequested = false;
		chess960;
		engineName;
		initTimeoutMs;
		searchTimeoutSlackMs;
		stopTimeoutMs;
		depthOnlyTimeoutMs;
		constructor(workerFactory, options = {}) {
			this.workerFactory = workerFactory;
			this.initTimeoutMs = options.initTimeoutMs ?? 25e3;
			this.searchTimeoutSlackMs = options.searchTimeoutSlackMs ?? 3e3;
			this.stopTimeoutMs = options.stopTimeoutMs ?? 2e3;
			this.depthOnlyTimeoutMs = options.depthOnlyTimeoutMs ?? 12e4;
			this.chess960 = options.chess960 ?? false;
			this.engineName = options.engineName ?? "Stockfish";
		}
		get busy() {
			return this.pumping || this.queue.length > 0 || this.active !== null;
		}
		async warm() {
			await this.ensureReady();
		}
		analyze(fen, depth, timeLimit, signal, history, slackMs, multiPv = 3, legalMoves, onDepthComplete, options) {
			if (this.disposed) return Promise.reject(new Error("Engine client is disposed"));
			if (signal?.aborted) return Promise.reject(abortError());
			if (!fen || /[\r\n]/.test(fen)) return Promise.reject(new Error("A valid position FEN is required"));
			if (options?.searchMoves && (options.searchMoves.length === 0 || options.searchMoves.some((move) => !isValidUciMove(move)))) return Promise.reject(new Error("Valid search moves are required"));
			if (options?.deadline !== void 0 && (!Number.isFinite(options.deadline) || options.deadline <= performance.now())) return Promise.reject(new Error("Search deadline expired"));
			const positionKey = positionCommand(fen, history);
			const requestedDepth = clampSearchDepth(depth);
			const ponderJob = this.ponderJob;
			if (ponderJob) {
				if (ponderJob.positionKey === positionKey && ponderJob.depth === requestedDepth && ponderJob.multiPv === multiPv && !options) {
					this.promotePonder(ponderJob, timeLimit, signal);
					return ponderJob.promise;
				}
				this.cancelPonder();
			}
			return this.enqueue(fen, depth, timeLimit, signal, history, false, slackMs, multiPv, legalMoves, onDepthComplete, options);
		}
		ponder(fen, depth, signal, history) {
			if (this.disposed || signal?.aborted || !fen || /[\r\n]/.test(fen) || this.busy || this.ponderJob) return null;
			return this.enqueue(fen, depth, 1, signal, history, true, void 0, 3);
		}
		cancelPonder(preserveFen) {
			const job = this.ponderJob;
			if (!job) return;
			if (preserveFen !== void 0) {
				const variant = this.chess960 ? "chess960" : void 0;
				if ((canonicalFen(job.fen, variant) ?? job.fen) === (canonicalFen(preserveFen, variant) ?? preserveFen)) return;
			}
			this.ponderJob = null;
			this.abortJob(job);
		}
		enqueue(fen, depth, timeLimit, signal, history, pondering, slackMs, multiPv = 3, legalMoves, onDepthComplete, options) {
			let resolve;
			let reject;
			const promise = new Promise((res, rej) => {
				resolve = res;
				reject = rej;
			});
			const job = {
				fen,
				positionKey: positionCommand(fen, history),
				depth: clampSearchDepth(depth),
				timeLimit: clampTimeLimit(timeLimit),
				history,
				pondering,
				slackMs,
				multiPv,
				promise,
				signal,
				resolve,
				reject,
				settled: false,
				searchStarted: false,
				stopSent: false,
				info: {
					depth: 0,
					pv: "",
					evaluation: {}
				},
				multiPvLines: new Map(),
				multiPvSnapshots: new Map(),
				hasMultiPv: false,
				legalMoves,
				onDepthComplete,
				options
			};
			if (signal) this.attachAbort(job, signal);
			this.queue.push(job);
			if (pondering) this.ponderJob = job;
			this.drain();
			return promise;
		}
		attachAbort(job, signal) {
			job.signal = signal;
			job.onAbort = () => this.abortJob(job);
			signal.addEventListener("abort", job.onAbort, { once: true });
		}
		promotePonder(job, timeLimit, signal) {
			if (job.onAbort) job.signal?.removeEventListener("abort", job.onAbort);
			job.onAbort = void 0;
			job.signal = void 0;
			job.pondering = false;
			this.ponderJob = null;
			const limit = clampTimeLimit(timeLimit);
			job.timeLimit = limit > 0 ? limit : this.depthOnlyTimeoutMs;
			if (signal) this.attachAbort(job, signal);
			if (signal?.aborted) {
				this.abortJob(job);
				return;
			}
			if (this.active !== job || !job.searchStarted || job.resultValue) return;
			if (job.info.depth >= 12) {
				this.stopActiveSearch(job);
				return;
			}
			try {
				this.send("ponderhit");
				job.searchTimer = setTimeout(() => {
					this.stopActiveSearch(job);
				}, job.timeLimit);
			} catch (error) {
				job.result?.reject(error);
				this.destroyWorker();
			}
		}
		cancelAll(reason = abortError()) {
			const queued = this.queue.splice(0);
			for (const job of queued) {
				job.abortReason = reason;
				this.rejectJob(job, reason);
				this.cleanupJob(job);
			}
			if (this.active) {
				this.active.abortReason = reason;
				this.rejectJob(this.active, reason);
				if (this.active.searchStarted && !this.active.resultValue) this.stopActiveSearch(this.active);
			}
			this.ponderJob = null;
		}
		reset() {
			this.cancelAll(new Error("Engine reset"));
			if (!this.worker) return;
			this.resetRequested = true;
			this.drain();
		}
		dispose() {
			if (this.disposed) return;
			this.disposed = true;
			const reason = new Error("Engine client is disposed");
			this.resetRequested = false;
			this.ponderJob = null;
			for (const job of this.queue.splice(0)) {
				this.rejectJob(job, reason);
				this.cleanupJob(job);
			}
			if (this.active) {
				this.active.abortReason = reason;
				this.rejectJob(this.active, reason);
				this.active.result?.reject(reason);
				this.cleanupJob(this.active);
			}
			this.setupController?.abort();
			this.setupWaiter?.reject(reason);
			this.uciWaiter?.reject(reason);
			this.readyWaiter?.reject(reason);
			this.destroyWorker();
		}
		abortJob(job) {
			const reason = abortError();
			job.abortReason = reason;
			this.rejectJob(job, reason);
			if (this.active === job) {
				if (job.searchStarted && !job.resultValue) this.stopActiveSearch(job);
				return;
			}
			const index = this.queue.indexOf(job);
			if (index >= 0) {
				this.queue.splice(index, 1);
				this.cleanupJob(job);
			}
		}
		rejectJob(job, reason) {
			if (job.settled) return;
			job.settled = true;
			job.reject(reason);
		}
		resolveJob(job, result) {
			if (job.settled) return;
			job.settled = true;
			job.resolve(result);
		}
		cleanupJob(job) {
			if (job.onAbort) job.signal?.removeEventListener("abort", job.onAbort);
			if (job.searchTimer) clearTimeout(job.searchTimer);
			if (job.stopTimer) clearTimeout(job.stopTimer);
		}
		async drain() {
			if (this.pumping) return;
			this.pumping = true;
			const drained = deferred();
			this.drainWaiter = drained;
			try {
				while (this.resetRequested || this.queue.length > 0) {
					if (this.resetRequested) {
						await this.performReset();
						continue;
					}
					const job = this.queue.shift();
					if (!job) continue;
					if (job.abortReason || job.signal?.aborted) {
						this.rejectJob(job, job.abortReason ?? abortError());
						this.cleanupJob(job);
						continue;
					}
					let completed = false;
					this.active = job;
					try {
						await this.ensureReady();
						if (job.abortReason || job.signal?.aborted) throw job.abortReason ?? abortError();
						const result = await this.runSearch(job);
						if (job.timeoutReason) throw job.timeoutReason;
						if (job.abortReason || job.signal?.aborted) throw job.abortReason ?? abortError();
						this.resolveJob(job, result);
						completed = true;
					} catch (error) {
						this.rejectJob(job, error);
					} finally {
						this.cleanupJob(job);
						if (this.ponderJob === job && !completed) this.ponderJob = null;
						if (this.active === job) this.active = null;
					}
				}
			} catch (error) {
				const reason = asError(error);
				for (const job of this.queue.splice(0)) {
					this.rejectJob(job, reason);
					this.cleanupJob(job);
				}
				this.resetRequested = false;
			} finally {
				this.pumping = false;
				drained.resolve();
				if (this.drainWaiter === drained) this.drainWaiter = null;
				if (this.resetRequested || this.queue.length > 0) this.drain();
			}
		}
		async performReset() {
			if (!this.worker) {
				this.resetRequested = false;
				return;
			}
			await this.ensureReady();
			const waiter = deferred();
			this.readyWaiter = waiter;
			try {
				this.send("ucinewgame");
				this.send("isready");
				await withTimeout(waiter.promise, this.initTimeoutMs, `${this.engineName} reset`);
				this.resetRequested = false;
			} catch (error) {
				this.destroyWorker();
				throw error;
			} finally {
				if (this.readyWaiter === waiter) this.readyWaiter = null;
			}
		}
		async ensureReady() {
			if (this.disposed) throw new Error("Engine client is disposed");
			if (this.ready) return;
			if (this.readyPromise) return this.readyPromise;
			const readyPromise = this.initialize();
			this.readyPromise = readyPromise;
			try {
				await readyPromise;
			} finally {
				if (this.readyPromise === readyPromise) this.readyPromise = null;
			}
		}
		async initialize() {
			if (!this.worker) {
				const setupController = new AbortController();
				const setup = deferred();
				this.setupController = setupController;
				this.setupWaiter = setup;
				Promise.resolve().then(() => {
					if (setupController.signal.aborted) throw new Error("Engine client is disposed");
					return this.workerFactory(setupController.signal);
				}).then((worker) => {
					if (setupController.signal.aborted || this.disposed) {
						worker.terminate();
						return;
					}
					setup.resolve(worker);
				}).catch((error) => setup.reject(error));
				let worker;
				try {
					worker = await withTimeout(setup.promise, this.initTimeoutMs, `${this.engineName} worker setup`);
					if (this.disposed || setupController.signal.aborted) {
						worker.terminate();
						throw new Error("Engine client is disposed");
					}
				} catch (error) {
					setupController.abort();
					throw error;
				} finally {
					if (this.setupController === setupController) this.setupController = null;
					if (this.setupWaiter === setup) this.setupWaiter = null;
				}
				worker.onmessage = (event) => this.handleMessage(String(event.data));
				worker.onerror = (event) => this.handleError(event.error ?? new Error(event.message || `${this.engineName} worker error`));
				this.worker = worker;
			}
			const uci = deferred();
			this.uciWaiter = uci;
			this.send("uci");
			try {
				await withTimeout(uci.promise, this.initTimeoutMs, `${this.engineName} UCI initialization`);
				if (this.disposed) throw new Error("Engine client is disposed");
			} catch (error) {
				this.destroyWorker();
				throw error;
			} finally {
				if (this.uciWaiter === uci) this.uciWaiter = null;
			}
			const ready = deferred();
			this.readyWaiter = ready;
			this.send(`setoption name UCI_Chess960 value ${this.chess960}`);
			this.appliedMultiPv = 3;
			this.send(`setoption name MultiPV value ${this.appliedMultiPv}`);
			this.send("isready");
			try {
				await withTimeout(ready.promise, this.initTimeoutMs, `${this.engineName} readiness`);
				if (this.disposed) throw new Error("Engine client is disposed");
				this.ready = true;
			} catch (error) {
				this.destroyWorker();
				throw error;
			} finally {
				if (this.readyWaiter === ready) this.readyWaiter = null;
			}
		}
		async runSearch(job) {
			if (job.options?.deadline !== void 0 && job.options.deadline <= performance.now()) throw new Error("Search deadline expired");
			const result = deferred();
			job.result = result;
			const depthOnly = job.timeLimit <= 0;
			const budget = depthOnly ? this.depthOnlyTimeoutMs : job.timeLimit;
			if (job.multiPv !== this.appliedMultiPv) {
				this.send(`setoption name MultiPV value ${job.multiPv}`);
				this.appliedMultiPv = job.multiPv;
			}
			this.send(job.positionKey);
			job.searchStarted = true;
			if (job.pondering) {
				this.send(`go ponder depth ${job.depth}`);
				try {
					return await result.promise;
				} catch (error) {
					if (job.stopSent) this.destroyWorker();
					throw error;
				}
			}
			const slack = job.slackMs ?? this.searchTimeoutSlackMs;
			const untilDeadline = job.options?.deadline === void 0 ? 1e400 : Math.max(0, job.options.deadline - performance.now());
			const gracefulDeadline = untilDeadline <= budget + slack;
			job.searchTimer = setTimeout(() => {
				if (!gracefulDeadline) job.timeoutReason = new Error(`${this.engineName} search exceeded ${budget + slack} ms`);
				this.stopActiveSearch(job);
			}, Math.min(budget + slack, untilDeadline));
			const restriction = job.options?.searchMoves ? ` searchmoves ${job.options.searchMoves.join(" ")}` : "";
			this.send((depthOnly ? `go depth ${job.depth}` : `go depth ${job.depth} movetime ${job.timeLimit}`) + restriction);
			try {
				return await result.promise;
			} catch (error) {
				if (job.stopSent) this.destroyWorker();
				throw error;
			}
		}
		stopActiveSearch(job) {
			if (job.stopSent || this.active !== job) return;
			job.stopSent = true;
			if (job.searchTimer) clearTimeout(job.searchTimer);
			try {
				this.send("stop");
			} catch (error) {
				job.result?.reject(error);
				this.destroyWorker();
				return;
			}
			job.stopTimer = setTimeout(() => {
				if (this.active !== job) return;
				const reason = job.abortReason ?? job.timeoutReason ?? new Error(`${this.engineName} did not return bestmove after stop`);
				job.result?.reject(reason);
				this.destroyWorker();
			}, this.stopTimeoutMs);
		}
		handleMessage(line) {
			const message = line.trim();
			if (!message) return;
			if (message === "uciok") {
				this.uciWaiter?.resolve();
				return;
			}
			if (message === "readyok") {
				this.readyWaiter?.resolve();
				return;
			}
			const job = this.active;
			if (!job?.searchStarted) return;
			if (message.startsWith("info ")) {
				job.info = parseInfo(message, job.info, job);
				return;
			}
			if (message.startsWith("bestmove ")) {
				if (job.searchTimer) clearTimeout(job.searchTimer);
				if (job.stopTimer) clearTimeout(job.stopTimer);
				const bestmove = message.split(/\s+/)[1] ?? "";
				const terminal = bestmove === "(none)";
				let multiPv;
				if (job.hasMultiPv) {
					const expectedCount = job.legalMoves ? Math.min(job.multiPv, job.legalMoves) : job.multiPv;
					const depths = Array.from(job.multiPvSnapshots.keys()).sort((a, b) => b - a);
					for (const d of depths) {
						const snapshot = job.multiPvSnapshots.get(d);
						if (snapshot && snapshot.size >= expectedCount) {
							multiPv = Array.from(snapshot.values()).sort((a, b) => a.multipv - b.multipv);
							break;
						}
					}
					if (!multiPv && job.multiPvLines.size > 0) multiPv = Array.from(job.multiPvLines.values()).sort((a, b) => a.multipv - b.multipv);
				}
				const anchoredMultiPv = multiPv && multiPv[0]?.uci === bestmove ? multiPv : void 0;
				const common = {
					depth: job.info.depth,
					pv: job.info.pv.split(/\s+/)[0] === bestmove ? job.info.pv : isValidUciMove(bestmove) ? bestmove : "",
					evaluation: terminal || job.info.pv.split(/\s+/)[0] === bestmove ? job.info.evaluation : {},
					...job.info.nodes === void 0 ? {} : { nodes: job.info.nodes },
					...job.info.time === void 0 ? {} : { time: job.info.time },
					...anchoredMultiPv ? { multiPv: anchoredMultiPv } : {}
				};
				job.resultValue = isValidUciMove(bestmove) ? {
					...common,
					success: true,
					bestmove
				} : {
					...common,
					success: false,
					bestmove: terminal ? "(none)" : ""
				};
				job.result?.resolve(job.resultValue);
			}
		}
		handleError(reason) {
			const error = asError(reason);
			this.uciWaiter?.reject(error);
			this.readyWaiter?.reject(error);
			this.active?.result?.reject(error);
			this.destroyWorker();
		}
		send(command) {
			if (!this.worker) throw new Error(`${this.engineName} worker is unavailable`);
			this.worker.postMessage(command);
		}
		destroyWorker() {
			const worker = this.worker;
			this.worker = null;
			this.ready = false;
			this.readyPromise = null;
			if (!worker) return;
			worker.onmessage = null;
			worker.onerror = null;
			try {
				worker.terminate();
			} catch {}
		}
	};
	function createJuliaWorkerSource() {
		return `'use strict';
(function() {
  var wasmUrl = decodeURIComponent((self.location.hash || '').slice(1));
  var exports = null;
  var memory = null;
  var queue = [];
  var searching = false;
  var channel = new MessageChannel();
  var encoder = new TextEncoder();
  var decoder = new TextDecoder();

  function writeUtf8(str) {
    var bytes = encoder.encode(str);
    var ptr = exports.julia_alloc(bytes.length);
    new Uint8Array(memory.buffer, ptr, bytes.length).set(bytes);
    return { ptr: ptr, len: bytes.length };
  }

  function callString(fn, str) {
    var buf = writeUtf8(str);
    try {
      return fn(buf.ptr, buf.len);
    } finally {
      exports.julia_free(buf.ptr, buf.len);
    }
  }

  function drainQueue() {
    while (!searching && queue.length > 0 && exports) {
      var cmd = queue.shift();
      if (!cmd) continue;
      if (cmd === 'quit') {
        try { self.close(); } catch (_) {}
        return;
      }
      if (cmd === 'go' || cmd.indexOf('go ') === 0) {
        searching = true;
        var more = callString(exports.julia_go_start, cmd);
        if (more) {
          channel.port2.postMessage(null);
        } else {
          searching = false;
        }
      } else {
        callString(exports.julia_cmd, cmd);
      }
    }
  }

  channel.port1.onmessage = function() {
    if (!searching || !exports) return;
    var more = exports.julia_go_step();
    if (more) {
      channel.port2.postMessage(null);
    } else {
      searching = false;
      drainQueue();
    }
  };

  self.onmessage = function(event) {
    var cmd = String(event.data || '').trim();
    if (!cmd) return;
    if (cmd === 'stop' || cmd === 'ponderhit') {
      if (exports) callString(exports.julia_cmd, cmd);
      return;
    }
    if (cmd === 'quit') {
      if (exports && searching) callString(exports.julia_cmd, 'stop');
      queue.length = 0;
      queue.push('quit');
      if (!searching) drainQueue();
      return;
    }
    queue.push(cmd);
    if (!searching && exports) drainQueue();
  };

  var imports = {
    env: {
      js_now_ms: function() { return performance.now(); },
      js_emit: function(ptr, len) {
        var line = decoder.decode(new Uint8Array(memory.buffer, ptr, len));
        self.postMessage(line);
      }
    }
  };

  fetch(wasmUrl)
    .then(function(res) {
      if (!res.ok) throw new Error('Julia WASM fetch failed: ' + res.status);
      return res.arrayBuffer();
    })
    .then(function(bytes) { return WebAssembly.instantiate(bytes, imports); })
    .then(function(result) {
      exports = result.instance.exports;
      memory = exports.memory;
      exports.julia_init();
      drainQueue();
    })
    .catch(function(err) {
      setTimeout(function() { throw err; }, 0);
    });
})();`;
	}
	var ResourceWorker = class {
		worker;
		objectUrls;
		constructor(worker, objectUrls) {
			this.worker = worker;
			this.objectUrls = objectUrls;
		}
		get onmessage() {
			return this.worker.onmessage;
		}
		set onmessage(handler) {
			this.worker.onmessage = handler;
		}
		get onerror() {
			return this.worker.onerror;
		}
		set onerror(handler) {
			this.worker.onerror = handler;
		}
		postMessage(command) {
			this.worker.postMessage(command);
		}
		terminate() {
			this.worker.terminate();
			for (const objectUrl of this.objectUrls) URL.revokeObjectURL(objectUrl);
		}
	};
	async function createResourceWorker(label, resolveJsSource, wasmResourceName, signal) {
		if (typeof Worker === "undefined") throw new Error(`${label} requires browser Web Worker support`);
		if (typeof Blob === "undefined" || typeof URL === "undefined" || typeof URL.createObjectURL !== "function") throw new Error(`${label} worker resources are unavailable in this browser`);
		if (typeof GM_getResourceURL !== "function") throw new Error(`${label} resources are missing; check userscript @resource permissions`);
		const source = resolveJsSource();
		const wasmUrl = GM_getResourceURL(wasmResourceName);
		if (typeof source !== "string" || source.length === 0 || typeof wasmUrl !== "string" || wasmUrl.length === 0) throw new Error(`${label} JavaScript or WASM resource could not be loaded`);
		let wasmObjectUrl;
		let workerObjectUrl;
		try {
			const response = await fetch(wasmUrl, { signal });
			if (!response.ok) throw new Error(`WASM resource request failed with status ${response.status}`);
			const wasm = await response.arrayBuffer();
			if (signal.aborted) throw new DOMException("Worker setup aborted", "AbortError");
			wasmObjectUrl = URL.createObjectURL(new Blob([wasm], { type: "application/wasm" }));
			workerObjectUrl = URL.createObjectURL(new Blob([source], { type: "text/javascript" }));
			const workerUrl = `${workerObjectUrl}#${encodeURIComponent(wasmObjectUrl)}`;
			return new ResourceWorker(new Worker(workerUrl), [workerObjectUrl, wasmObjectUrl]);
		} catch (error) {
			if (workerObjectUrl) URL.revokeObjectURL(workerObjectUrl);
			if (wasmObjectUrl) URL.revokeObjectURL(wasmObjectUrl);
			const detail = error instanceof Error ? `: ${error.message}` : "";
			throw new Error(`${label} worker could not start${detail}`);
		}
	}
	function createStockfishWorker(signal) {
		if (typeof Worker === "undefined") return Promise.reject(new Error("Stockfish requires browser Web Worker support"));
		if (typeof GM_getResourceText !== "function") return Promise.reject(new Error("Stockfish resources are missing; check userscript @resource permissions"));
		return createResourceWorker("Stockfish", () => GM_getResourceText("stockfish.js"), "stockfish.wasm", signal);
	}
	function createJuliaWorker(signal) {
		return createResourceWorker("Julia", createJuliaWorkerSource, "julia.wasm", signal);
	}
	function workerFactoryFor(kind) {
		return kind === "julia" ? createJuliaWorker : createStockfishWorker;
	}
	var EngineWorkerClient = class {
		currentChess960 = false;
		currentEngine = settingsModel.engine;
		client = new UciClient(workerFactoryFor(this.currentEngine), { engineName: engineLabel(this.currentEngine) });
		async ensureEngine(chess960 = false, engineKind = settingsModel.engine) {
			if (this.currentChess960 !== chess960 || this.currentEngine !== engineKind) {
				this.cancelPonder();
				this.client.dispose();
				this.currentChess960 = chess960;
				this.currentEngine = engineKind;
				this.client = new UciClient(workerFactoryFor(engineKind), {
					chess960,
					engineName: engineLabel(engineKind)
				});
			}
			const client = this.client;
			await client.warm();
			if (client !== this.client) throw new Error("Engine request was replaced");
			return client;
		}
		async warm(engineKind = settingsModel.engine) {
			await this.ensureEngine(this.currentChess960, engineKind);
		}
		async analyze(fen, depth, timeLimit, signal, history, slackMs, variant, multiPv, legalMoves, onDepthComplete, options) {
			if (signal?.aborted) throw new DOMException("Search aborted", "AbortError");
			const definition = getVariantDefinition(variant);
			if (!definition) throw new Error(`Unknown variant: ${variant}`);
			return (await this.ensureEngine(definition.chess960, options?.engine ?? settingsModel.engine)).analyze(fen, depth, timeLimit, signal, history, slackMs, multiPv, legalMoves, onDepthComplete, options);
		}
		ponder(fen, depth, history, variant) {
			if (!fen || this.client.busy || this.currentEngine !== settingsModel.engine) return false;
			const definition = getVariantDefinition(variant);
			if (!definition || definition.chess960 !== this.currentChess960) return false;
			const promise = this.client.ponder(fen, depth, void 0, history);
			if (!promise) return false;
			promise.catch(() => {});
			return true;
		}
		cancelPonder(preserveFen) {
			this.client.cancelPonder(preserveFen);
		}
		reset() {
			this.cancelPonder();
			this.client.reset();
		}
	};
	var engineWorker = new EngineWorkerClient();
	function warmEngine() {
		return engineWorker.warm();
	}
	function resetEngine() {
		engineWorker.reset();
	}
	function getAnalysis(fen, depth, timeLimit, signal, history, slackMs, variant, multiPv, legalMoves, onDepthComplete, options) {
		return engineWorker.analyze(fen, depth, timeLimit, signal, history, slackMs, variant, multiPv, legalMoves, onDepthComplete, options);
	}
	function ponderPosition(fen, depth, history, variant) {
		return engineWorker.ponder(fen, depth, history, variant);
	}
	function cancelPonder(preserveFen) {
		engineWorker.cancelPonder(preserveFen);
	}
	function parseBestLine(data) {
		if (!data || typeof data !== "object") return null;
		const result = data;
		const uci = typeof result.bestmove === "string" ? result.bestmove.trim() : "";
		if (!result.success || !isValidUciMove(uci)) return null;
		const score = {};
		if (typeof result.evaluation?.cp === "number" && Number.isFinite(result.evaluation.cp)) score.cp = result.evaluation.cp;
		else if (typeof result.evaluation?.mate === "number" && Number.isFinite(result.evaluation.mate)) score.mate = result.evaluation.mate;
		const anchoredMultiPv = result.multiPv && result.multiPv.length > 0 && result.multiPv[0]?.uci === uci ? result.multiPv : void 0;
		return {
			uci,
			pv: typeof result.pv === "string" && result.pv.trim() ? result.pv.trim() : uci,
			score,
			...anchoredMultiPv ? { multiPv: anchoredMultiPv } : {}
		};
	}
	var n$1;
	var t$2;
	var r$2;
	var i$2;
	var f$3;
	var u$3;
	var o$3;
	var e$2;
	var l$2;
	var c$2;
	var a$3;
	var h$2 = Symbol.for("pv");
	var p$2 = {};
	var y$3 = [];
	var v$2 = /^m(i|n|o|s|text|space)$/;
	var w$2 = Array.isArray;
	var d$1 = y$3.slice;
	var _$3 = Object.assign;
	function g$2(n) {
		n && n.parentNode && n.remove();
	}
	function k$2(n, t, r) {
		var i, f, u, o = {}, e = arguments.length;
		for (u in t) "key" == u ? i = t[u] : "ref" == u && "function" != typeof n ? f = t[u] : o[u] = t[u];
		return e > 2 && (o.children = e > 3 ? d$1.call(arguments, 2) : r), m$3(n, o, i, f, null);
	}
	function m$3(r, i, f, u, o) {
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
			constructor: h$2,
			__v: o || ++t$2,
			__i: -1,
			__u: 0
		};
		return !o && n$1.vnode && n$1.vnode(e), e;
	}
	function $(n) {
		return n.children;
	}
	function x$2(n, t) {
		this.props = n, this.context = t, this.__g = 0;
	}
	function S$2(n, t) {
		if (null != t) {
			for (var r; t < n.__k.length; t++) if ((r = n.__k[t]) && r.__e) return r.__e;
			if ("function" != typeof n.type || n.props.__P) return null;
		}
		return n.__ && S$2(n.__, n.__i + 1);
	}
	function C$2(t) {
		(8 & t.__g || (t.__g |= 8, i$2.push(t), u$3++)) && f$3 == n$1.debounceRendering || ((f$3 = n$1.debounceRendering) || queueMicrotask)(j$2);
	}
	function j$2() {
		try {
			for (var t, r, e, l, c, a, s, p = 1; i$2.length;) if (n$1.__k && n$1.__k(), i$2.length > p && i$2.sort(o$3), t = i$2.shift(), p = i$2.length, t && 8 & t.__g && (c = t.__P) && (l = (r = t.__v).__e, a = [], s = [], (e = _$3({ constructor: h$2 }, r)).__v = r.__v + 1, n$1.vnode && n$1.vnode(e), N(c, e, r, t.__n, c.namespaceURI, 32 & r.__u ? [l] : null, a, l || S$2(r), 32 & r.__u, s), e.__v = r.__v, e.__.__k[e.__i] = e, B$1(a, e, s), r.__ = r.__e = null, e.__e != l)) for (; (e = e.__) && e.__c && !e.props.__P;) e.__e = null, e.__k.some(function(n) {
				return n && (e.__e = n.__e);
			});
		} finally {
			(u$3 = i$2.length) && (f$3 || queueMicrotask)(j$2);
		}
	}
	function L(n, t, r, i, f, u, o, e, l, c, a) {
		var s, h, v, d, _, g, k, b = i.__k || y$3;
		for (w$2(t) || (t = [t]), l = H(r, t, b, l, g = t.length), s = 0; s < g; s++) null != (v = r.__k[s]) && (h = ~v.__i && b[v.__i] || p$2, v.__i = s, k = N(n, v, h, f, u, o, e, l, c, a), d = v.__e, (h.ref != v.ref || 8 & h.__u) && (h.ref && E(h.ref, null, v, h), v.ref && a.push(v.ref, v.__c || d, v)), _ = _ || d, !(4 & v.__u) || v.__v && l && l == h.__e && "function" == typeof v.type ? "function" == typeof v.type && void 0 !== k ? l = k : d && (l = d.nextSibling) : l = I(v, l, n, !h.__v), h.__ && (h.__ = h.__e = null), v.__u &= -21);
		return r.__e = _, l;
	}
	function H(n, t, r, i, f) {
		var u, o, e, l, c, a, s, p, y, v = r.length, d = v, _ = 0, g = 0, k = n.__k = Array(f);
		for (u = 0; u < f; u++) null != (o = t[u]) && "boolean" != typeof o && "function" != typeof o ? ("object" != typeof o || o.constructor === String ? o = k[u] = m$3(null, o) : w$2(o) ? o = k[u] = m$3($, { children: o }) : o.constructor === h$2 && o.__b ? o = k[u] = m$3(o.type, o.props, o.key, o.ref, o.__v) : k[u] = o, l = u + _, o.__ = n, o.__b = n.__b + 1, e = null, ~(c = o.__i = A$2(o, r, l, d)) && (d--, (e = r[c]) && (e.__u |= 2)), e && e.__v ? (o.__u |= 16, c == l - 1 ? _-- : c == l + 1 ? _++ : c != l && (c > l ? _-- : _++, g = 1)) : (~c || (f > v ? _-- : f < v && _++), "function" != typeof o.type && (o.__u |= 4))) : k[u] = null;
		if (g) {
			for (a = [], s = [], u = 0; u < f; u++) if ((o = k[u]) && 16 & o.__u) {
				for (_ = 0, p = a.length; _ < p;) a[y = _ + p >> 1] < o.__i ? _ = y + 1 : p = y;
				a[_] = o.__i, s[u] = _ + 1;
			}
			for (_ = a.length; u--;) s[u] && (s[u] == _ ? _-- : k[u].__u |= 4);
		}
		if (d) for (u = 0; u < v; u++) !(e = r[u]) || 2 & e.__u || (e.__e == i && (i = S$2(e)), F$1(e, e));
		return i;
	}
	function I(n, t, r, i) {
		var f, u, o, e, l;
		if ("function" == typeof n.type) {
			if (n.props.__P) return t;
			if (f = n.__k) for (u = 0; u < f.length; u++) (o = f[u]) && (o.__ = n, t = I(o, t, r, !1));
			return t;
		}
		for (t && !t.parentNode && (t = S$2(n)) && !t.parentNode && (t = null), e = n.__e, l = t; l && 8 == l.nodeType;) l = l.nextSibling;
		for (e != l && (!i && r.moveBefore && e.parentNode ? r.moveBefore(e, t) : r.insertBefore(e, t || null)), t = e; (t = t && t.nextSibling) && 8 == t.nodeType && !t.data.startsWith("$s"););
		return t;
	}
	function A$2(n, t, r, i) {
		var f, u = n.key, o = n.type, e = t[r], l = e && !(2 & e.__u);
		if (null === e && null == u || l && u == e.key && o == e.type) return r;
		if (i > (l ? 1 : 0)) {
			for (f = r - 1; f >= 0; f--) if ((e = t[f]) && !(2 & e.__u) && u == e.key && o == e.type) return f;
			for (f = r + 1; f < t.length; f++) if ((e = t[f]) && !(2 & e.__u) && u == e.key && o == e.type) return f;
		}
		return -1;
	}
	function O$2(n, t, r) {
		r ??= "", "-" == t[0] ? n.setProperty(t, r) : n[t] = r;
	}
	function P$1(n, t, r, i, f) {
		var u, o;
		if ("style" == t) if ("string" == typeof r) n.style.cssText = r;
		else {
			if ("string" == typeof i && (n.style.cssText = i = ""), i) for (t in i) r && t in r || O$2(n.style, t);
			if (r) for (t in r) i && r[t] === i[t] || O$2(n.style, t, r[t]);
		}
		else if ("o" == t[0] && "n" == t[1]) "function" != typeof r && (r = null), (n.__e || (n.__e = {}))[t] = r, r && "function" == typeof i || (o = a$3[t] || (a$3[t] = T(t)), (n.__a || (n.__a = {}))[t] = c$2, u = t != (t = t.replace(l$2, "$1")), (t = t.slice(2))[0] < "a" && (t = t.toLowerCase()), r ? n.addEventListener(t, o, u) : n.removeEventListener(t, o, u));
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
				if (i = i[t], null == r[e$2]) r[e$2] = c$2++;
				else if (r[e$2] < this.__a[t]) return;
				return i(n$1.event ? n$1.event(r) : r);
			}
		};
	}
	function N(t, r, i, f, u, o, e, l, c, a) {
		var s, p, v, w, d, k, b, m, M, C, j, H, I, q, A, O, P, T, N = r.type;
		if (r.constructor !== h$2) return null;
		128 & i.__u && (c = 32 & i.__u, s = i.__c.__z) && (r.__u |= c, p = o = [], 8 == s.nodeType ? l = V(s, o) : o.push(s), l = o[0] || l), (s = n$1.__b) && s(r);
		n: if ("function" == typeof N) {
			v = e.length;
			try {
				if (m = r.props, M = (s = N.prototype) && s.render, C = (s = N.contextType) && f[s.__c], j = s ? C ? C.props.value : s.__ : f, (w = i.__c) ? (r.__c = w, 2 & w.__g && (w.__g |= 1)) : (M ? r.__c = w = new N(m, j) : (r.__c = w = new x$2(m, j), w.constructor = N, w.render = G), C && C.sub(w), w.state || (w.state = {}), w.__n = f, w.__g |= 8, w.__h = [], w.__k = []), M && (w.__s || (w.__s = w.state), N.getDerivedStateFromProps && (w.__s == w.state && (w.__s = _$3({}, w.__s)), _$3(w.__s, N.getDerivedStateFromProps(m, w.__s)))), d = w.props, k = w.state, w.__v = r, i.__c) {
					if (m !== d && M && !N.getDerivedStateFromProps && w.componentWillReceiveProps && w.componentWillReceiveProps(m, j), r.__v == i.__v && !(8 & w.__g) || !(4 & w.__g) && w.shouldComponentUpdate && !1 === w.shouldComponentUpdate(m, w.__s, j)) {
						r.__v != i.__v && (w.props = m, w.state = w.__s, w.__g &= -9), r.__e = i.__e, r.__k = i.__k, r.__k.some(function(n) {
							n && (n.__ = r);
						}), y$3.push.apply(w.__h, w.__k), w.__k = [], w.__h.length && e.push(w), l = S$2(i);
						break n;
					}
					w.componentWillUpdate && w.componentWillUpdate(m, w.__s, j), M && w.componentDidUpdate && w.__h.push(function() {
						w.componentDidUpdate(d, k, b);
					});
				} else M && !N.getDerivedStateFromProps && w.componentWillMount && w.componentWillMount(), M && w.componentDidMount && w.__h.push(w.componentDidMount);
				w.context = j, w.props = m, w.__P = t, w.__g &= -5, H = n$1.__r, I = M ? 1 : 25;
				do
					w.__g &= -9, H && H(r), s = w.render(w.props, w.state = w.__s, w.context);
				while (8 & w.__g && --I);
				M && (y$3.push.apply(w.__h, w.__k), w.__k = []), w.state = w.__s, w.getChildContext && (f = _$3({}, f, w.getChildContext())), M && i.__c && w.getSnapshotBeforeUpdate && (b = w.getSnapshotBeforeUpdate(d, k)), q = s && s.type === $ && null == s.key ? s.props.children : s, m.__P && (s = l, u = (t = m.__P).namespaceURI, c = o = null, i.props && i.props.__P != t && (i.__k.some(function(n) {
					n && F$1(n, n);
				}), i.__k = null), l = i.__k && S$2(i, 0)), l = L(t, q, r, i, f, u, o, e, l, c, a), m.__P && (r.__e = null, l = s), r.__u &= -161, p && p.some(g$2), w.__h.length && e.push(w), 1 & w.__g && (w.__g &= -4);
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
				} else o && o.some(g$2);
				else r.__e = i.__e;
				r.__k || (r.__k = i.__k || []), r.__k.some(function(n) {
					n && (n.__ = r);
				}), t && t.then || z$1(r), (s = i.__c) && s.__v != r && ((r.__c = s).__v = r), n$1.__e(t, r, i);
			}
		} else l = r.__e = D$1(i.__e, r, i, f, u, o, e, c, a, t);
		return (s = n$1.diffed) && s(r), l;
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
	function z$1(n) {
		n && (n.__c && (n.__c.__g |= 4), n.__k && n.__k.some(z$1));
	}
	function B$1(t, r, i) {
		for (var f = 0; f < i.length;) E(i[f++], i[f++], i[f++]);
		n$1.__c && n$1.__c(r, t), t.some(function(r) {
			try {
				t = r.__h, r.__h = [], t.some(function(n) {
					n.call(r);
				});
			} catch (t) {
				n$1.__e(t, r.__v);
			}
		});
	}
	function D$1(t, r, i, f, u, o, e, l, c, a) {
		var s, h, y, w, _, k, b, m, M = i.props || p$2, $ = r.props, x = r.type;
		if ("svg" == x ? u = "http://www.w3.org/2000/svg" : "math" == x ? u = "http://www.w3.org/1998/Math/MathML" : u || (u = "http://www.w3.org/1999/xhtml"), o) {
			for (s = 0; s < o.length; s++) if ((_ = o[s]) && (x ? _.localName == x : 3 == _.nodeType)) {
				t = _, o[s] = null;
				break;
			}
		}
		if (!t) {
			if (m = a.ownerDocument || document, !x) return m.createTextNode($);
			t = m.createElementNS(u, x, $.is ? $ : a), l && (n$1.__m && n$1.__m(r, o), l = !1), o = null;
		}
		if (x) {
			if (a = "template" == x && t.content || t, o = "textarea" == x && null != $.defaultValue ? null : o && d$1.call(a.childNodes), !l && o) for (M = {}, s = 0; s < t.attributes.length; s++) M[(_ = t.attributes[s]).name] = _.value;
			for (s in M) _ = M[s], "dangerouslySetInnerHTML" == s ? y = _ : "children" == s || s in $ || "value" == s && "defaultValue" in $ || "checked" == s && "defaultChecked" in $ || P$1(t, s, null, _, u);
			for (s in $) _ = $[s], "children" == s ? w = _ : "dangerouslySetInnerHTML" == s ? h = _ : "value" == s ? k = _ : "checked" == s ? b = _ : l && "function" != typeof _ || M[s] === _ || P$1(t, s, _, M[s], u);
			h ? (l || y && (h.__html == y.__html || h.__html == t.innerHTML) || (t.innerHTML = h.__html), r.__k = []) : (y && (t.textContent = ""), ("foreignObject" == x || "http://www.w3.org/1998/Math/MathML" == u && v$2.test(x)) && (u = "http://www.w3.org/1999/xhtml"), L(a, w, r, i, f, u, o, e, o ? o[0] : i.__k && S$2(i, 0), l, c), o && o.some(g$2)), l && "textarea" != x || (s = "value", "progress" == x && null == k ? t.removeAttribute(s) : null == k || k === t[s] && ("progress" != x || k) || P$1(t, s, k, M[s], u), s = "checked", null != b && b != t[s] && P$1(t, s, b, M[s], u));
		} else M === $ || l && t.data == $ || (t.data = $);
		return t;
	}
	function E(t, r, i, f) {
		try {
			"function" == typeof t ? r ? r.__x = t(r) || 1 : f && (f = f.__c || f.__e) && (r = f.__x) && (f.__x = null, "function" == typeof r ? r() : t(null)) : t.current = r;
		} catch (t) {
			n$1.__e(t, i);
		}
	}
	function F$1(t, r, i) {
		var f, u, o, e;
		if (n$1.unmount && n$1.unmount(t), !(f = t.ref) || f.current && f.current != t.__e || E(f, null, r, t), f = t.__c) {
			if (f.componentWillUnmount) try {
				f.componentWillUnmount();
			} catch (t) {
				n$1.__e(t, r);
			}
			f.__P = f.__n = null;
		}
		if (f = t.__k) for (e = 0; e < f.length; e++) f[e] && F$1(f[e], r, "function" != typeof t.type || i && !t.props.__P);
		i || ((f = t.__c) && (f = f.__z) && (u = V(f, o = [])) && (f == t.__e && o.some(g$2), g$2(u), g$2(f)), g$2(t.__e)), t.__e = t.__c = t.__ = null;
	}
	function G(n, t, r) {
		return this.constructor(n, r);
	}
	function J(t, r) {
		var i, f, u, o;
		n$1.__ && n$1.__(t, r), 9 == r.nodeType && (r = r.documentElement), f = (i = t && 32 & t.__u) ? null : r.__k, r.__k = m$3($, { children: [t] }), u = [], o = [], N(r, r.__k, f || p$2, p$2, r.namespaceURI, f ? null : r.firstChild ? d$1.call(r.childNodes) : null, u, f ? f.__e : r.firstChild, i, o), B$1(u, r.__k, o), r.__k.props.children = null;
	}
	n$1 = { __e: function(n, t, r, i) {
		for (var f, o, e; t = t.__;) if ((f = t.__c) && (t = f.__v) && !(1 & f.__g)) {
			f.__g |= 4;
			try {
				if ((e = (o = f.constructor) && o.getDerivedStateFromError) && f.setState(o.getDerivedStateFromError(n)), f.componentDidCatch && (f.componentDidCatch(n, i || {}), e = 1), e && 8 & f.__g) return void (f.__g |= 2);
			} catch (t) {
				n = t;
			}
		}
		throw u$3 = 0, n;
	} }, t$2 = 0, r$2 = function(n) {
		return null != n && n.constructor === h$2;
	}, x$2.prototype.setState = function(n, t) {
		var r = this.__s;
		r && r != this.state || (r = this.__s = _$3({}, this.state)), "function" == typeof n && (n = n(_$3({}, r), this.props)), n && (_$3(r, n), this.__v && (t && this.__k.push(t), C$2(this)));
	}, x$2.prototype.forceUpdate = function(n) {
		this.__v && (this.__g |= 4, n && this.__h.push(n), C$2(this));
	}, x$2.prototype.render = $, i$2 = [], u$3 = 0, o$3 = function(n, t) {
		return n.__v.__b - t.__v.__b;
	}, e$2 = Symbol(), l$2 = /(PointerCapture)$|Capture$/i, c$2 = 0, a$3 = {};
	var t$1;
	var r$1;
	var u$2;
	var o$2 = Object.is;
	var i$1 = 0;
	var f$2 = [];
	var c$1 = [];
	var e$1 = n$1;
	var a$2 = e$1.__r;
	var v$1 = e$1.diffed;
	var l$1 = e$1.__c;
	var h$1 = e$1.unmount;
	function m$2(n) {
		var u = t$1++;
		e$1.__h && e$1.__h(r$1, u, i$1 || n), i$1 = 0;
		var o = r$1.__H || (r$1.__H = {
			__: [],
			__h: []
		});
		return o.__[u] || (o.__[u] = {});
	}
	function s$1(n) {
		return i$1 = 1, p$1(D, n);
	}
	function p$1(n, t, u) {
		var i, f = m$2(2);
		return f.t = n, f.__c || (f.__ = [u ? u(t) : D(void 0, t), function(n) {
			var t = (f.__N || f.__)[0], r = f.t(t, n);
			o$2(t, r) || (f.__N = [r, f.__[1]], f.__c.setState({}));
		}], f.__c = r$1, r$1.__f || (r$1.__f = !0, r$1.shouldComponentUpdate = (i = r$1.shouldComponentUpdate, function(n, t, r) {
			var u = this.__H;
			if (!u) return !0;
			var f = !1, c = this.props != n;
			if (u.__.some(function(n) {
				n.__N && (f = !0, o$2(n.__[0], n.__N[0]) || (c = !0));
			}), i) {
				var e = i.call(this, n, t, r);
				return f ? e || c : e;
			}
			return !f || c;
		}))), f.__;
	}
	function y$2(n, t) {
		var u = m$2(3);
		!e$1.__s && C$1(u.__H, t) && (u.__P = !0, u.__ = n, u.u = t, r$1.__H.__h.push(u));
	}
	function _$2(n) {
		return i$1 = 5, A$1(function() {
			return { current: n };
		}, []);
	}
	function A$1(n, t) {
		var r = m$2(7);
		return C$1(r.__H, t) && (r.__ = n(), r.__H = t), r.__;
	}
	function x$1(n) {
		for (var t, r = [], u = function() {
			try {
				z(t);
			} catch (u) {
				n ? e$1.__e(u, { __: (t = t.__P) && t.__v }) : (t.__c = function() {
					throw u;
				}, r.push(t));
			}
		}; t = c$1.shift();) u();
		c$1 = r;
	}
	function O$1() {
		var n;
		do
			for (x$1(1); n = f$2.shift();) {
				var t = n.__H;
				if (n.__P && t) try {
					t.__h.some(z), t.__h.some(B), t.__h = [];
				} catch (r) {
					t.__h = [], e$1.__e(r, n.__v);
				}
			}
		while (c$1.length);
	}
	e$1.__k = x$1, e$1.__r = function(n) {
		a$2 && a$2(n);
		var u = n.__c, o = u.__H;
		o && (r$1 == u ? u.__h = [] : (o.__h.some(z), o.__h.some(B)), o.__h = [], o.__.some(function(n) {
			n.__N && (n.__ = n.__N), n.u = n.__N = void 0;
		})), r$1 = u, t$1 = 0;
	}, e$1.diffed = function(n) {
		v$1 && v$1(n);
		var t = n.__c;
		t && t.__H && (t.__H.__h.length && k$1(f$2.push(t)), t.__H.__.some(function(n) {
			n.u && (n.__H = n.u);
		})), r$1 = null;
	}, e$1.__c = function(n, t) {
		t.some(function(n) {
			try {
				n.__h.some(z), n.__h = n.__h.filter(function(n) {
					return !n.__ || B(n);
				});
			} catch (t) {
				n.__h = [function() {
					throw t;
				}];
			}
		}), l$1 && l$1(n, t);
	}, e$1.unmount = function(n) {
		h$1 && h$1(n);
		var t, r, u = n.__c;
		u && u.__H && (u.__H.__.some(function(u) {
			try {
				if (u.__P && u.__c) {
					if (void 0 === r) {
						for (r = n.__; r && (!r.__c || !r.__c.__P);) r = r.__;
						r = r && r.__c;
					}
					u.__P = r, k$1(c$1.push(u));
				} else z(u);
			} catch (n) {
				t = n;
			}
		}), u.__H = void 0, t && e$1.__e(t, u.__v));
	};
	var P = "function" == typeof requestAnimationFrame;
	function g$1(n) {
		var t = function() {
			clearTimeout(r), P && cancelAnimationFrame(u), setTimeout(n);
		}, r = setTimeout(t, 35), u = P && requestAnimationFrame(t);
	}
	function k$1(n) {
		1 != n && u$2 == e$1.requestAnimationFrame || ((u$2 = e$1.requestAnimationFrame) || g$1)(O$1);
	}
	function z(n) {
		var t = n.__c;
		"function" == typeof t && (n.__c = void 0, t());
	}
	function B(n) {
		n.__c = n.__();
	}
	function C$1(n, t) {
		return !n || n.length != t.length || t.some(function(t, r) {
			return !o$2(t, n[r]);
		});
	}
	function D(n, t) {
		return "function" == typeof t ? t(n) : t;
	}
	var i = Symbol.for("preact-signals");
	function t() {
		if (!(e > 1)) {
			var i, t = !1;
			(function() {
				var i = c;
				c = void 0;
				while (void 0 !== i) {
					var t = i.S;
					if (t.v === i.v) {
						for (var n = t.t; void 0 !== n; n = n.x) if (n.i === i.i) n.i = t.i;
					}
					i = i.o;
				}
			})();
			while (void 0 !== v) {
				var n = v;
				v = void 0;
				h++;
				while (void 0 !== n) {
					var r = n.u;
					n.u = void 0;
					n.f &= -3;
					if (!(8 & n.f) && w$1(n)) try {
						n.c();
					} catch (n) {
						if (!t) {
							i = n;
							t = !0;
						}
					}
					n = r;
				}
			}
			h = 0;
			e--;
			if (t) throw i;
		} else e--;
	}
	function n(i) {
		if (e > 0) return i();
		u$1 = ++s;
		e++;
		try {
			return i();
		} finally {
			t();
		}
	}
	var r;
	var o$1 = void 0;
	function f$1(i) {
		var t = o$1, n = r;
		o$1 = void 0;
		r = void 0;
		try {
			return i();
		} finally {
			o$1 = t;
			r = n;
		}
	}
	var v = void 0;
	var e = 0;
	var h = 0;
	var s = 0;
	var u$1 = 0;
	var c = void 0;
	var a$1 = 0;
	function d(i) {
		if (void 0 !== o$1) {
			var t = i.n;
			if (void 0 === t || t.t !== o$1) {
				t = {
					i: 0,
					S: i,
					p: o$1.s,
					n: void 0,
					t: o$1,
					e: void 0,
					x: void 0,
					r: t
				};
				if (void 0 !== o$1.s) o$1.s.n = t;
				o$1.s = t;
				i.n = t;
				if (32 & o$1.f) i.S(t);
				return t;
			} else if (-1 === t.i) {
				t.i = 0;
				if (void 0 !== t.n) {
					t.n.p = t.p;
					if (void 0 !== t.p) t.p.n = t.n;
					t.p = o$1.s;
					t.n = void 0;
					o$1.s.n = t;
					o$1.s = t;
				}
				return t;
			}
		}
	}
	function l(i, t) {
		this.v = i;
		this.i = 0;
		this.n = void 0;
		this.t = void 0;
		this.l = 0;
		this.W = null == t ? void 0 : t.watched;
		this.Z = null == t ? void 0 : t.unwatched;
		this.name = null == t ? void 0 : t.name;
	}
	l.prototype.brand = i;
	l.prototype.h = function() {
		return !0;
	};
	l.prototype.S = function(i) {
		var t = this, n = this.t;
		if (n !== i && void 0 === i.e) {
			i.x = n;
			this.t = i;
			if (void 0 !== n) n.e = i;
			else f$1(function() {
				var i;
				null == (i = t.W) || i.call(t);
			});
		}
	};
	l.prototype.U = function(i) {
		var t = this;
		if (void 0 !== this.t) {
			var n = i.e, r = i.x;
			if (void 0 !== n) {
				n.x = r;
				i.e = void 0;
			}
			if (void 0 !== r) {
				r.e = n;
				i.x = void 0;
			}
			if (i === this.t) {
				this.t = r;
				if (void 0 === r) f$1(function() {
					var i;
					null == (i = t.Z) || i.call(t);
				});
			}
		}
	};
	l.prototype.subscribe = function(i) {
		var t = this;
		return x(function() {
			var n = t.value;
			f$1(function() {
				return i(n);
			});
		}, { name: "sub" });
	};
	l.prototype.valueOf = function() {
		return this.value;
	};
	l.prototype.toString = function() {
		return this.value + "";
	};
	l.prototype.toJSON = function() {
		return this.value;
	};
	l.prototype.peek = function() {
		var i = this;
		return f$1(function() {
			return i.value;
		});
	};
	Object.defineProperty(l.prototype, "value", {
		get: function() {
			var i = d(this);
			if (void 0 !== i) i.i = this.i;
			return this.v;
		},
		set: function(i) {
			if (i !== this.v) {
				if (h > 100) throw new Error("Cycle detected");
				(function(i) {
					if (0 !== e && 0 === h) {
						if (i.l !== u$1) {
							i.l = u$1;
							c = {
								S: i,
								v: i.v,
								i: i.i,
								o: c
							};
						}
					}
				})(this);
				this.v = i;
				this.i++;
				a$1++;
				e++;
				try {
					for (var n = this.t; void 0 !== n; n = n.x) n.t.N();
				} finally {
					t();
				}
			}
		}
	});
	function y$1(i, t) {
		return new l(i, t);
	}
	function w$1(i) {
		for (var t = i.s; void 0 !== t; t = t.n) if (t.S.i !== t.i || !t.S.h() || t.S.i !== t.i) return !0;
		return !1;
	}
	function b$1(i) {
		for (var t = i.s; void 0 !== t; t = t.n) {
			var n = t.S.n;
			if (void 0 !== n) t.r = n;
			t.S.n = t;
			t.i = -1;
			if (void 0 === t.n) {
				i.s = t;
				break;
			}
		}
	}
	function _$1(i) {
		var t = i.s, n = void 0;
		while (void 0 !== t) {
			var r = t.p;
			if (-1 === t.i) {
				t.S.U(t);
				if (void 0 !== r) r.n = t.n;
				if (void 0 !== t.n) t.n.p = r;
			} else n = t;
			t.S.n = t.r;
			if (void 0 !== t.r) t.r = void 0;
			t = r;
		}
		i.s = n;
	}
	function j$1(i, t) {
		l.call(this, void 0, t);
		this.x = i;
		this.s = void 0;
		this.g = a$1 - 1;
		this.f = 4;
	}
	j$1.prototype = new l();
	j$1.prototype.h = function() {
		this.f &= -3;
		if (1 & this.f) return !1;
		if (32 == (36 & this.f)) return !0;
		this.f &= -5;
		if (this.g === a$1) return !0;
		this.g = a$1;
		this.f |= 1;
		if (this.i > 0 && !w$1(this)) {
			this.f &= -2;
			return !0;
		}
		var i = o$1;
		try {
			b$1(this);
			o$1 = this;
			var t = this.x();
			if (16 & this.f || this.v !== t || 0 === this.i) {
				this.v = t;
				this.f &= -17;
				this.i++;
			}
		} catch (i) {
			this.v = i;
			this.f |= 16;
			this.i++;
		}
		o$1 = i;
		_$1(this);
		this.f &= -2;
		return !0;
	};
	j$1.prototype.S = function(i) {
		if (void 0 === this.t) {
			this.f |= 36;
			for (var t = this.s; void 0 !== t; t = t.n) t.S.S(t);
		}
		l.prototype.S.call(this, i);
	};
	j$1.prototype.U = function(i) {
		if (void 0 !== this.t) {
			l.prototype.U.call(this, i);
			if (void 0 === this.t) {
				this.f &= -33;
				for (var t = this.s; void 0 !== t; t = t.n) t.S.U(t);
			}
		}
	};
	j$1.prototype.N = function() {
		if (!(2 & this.f)) {
			this.f |= 6;
			for (var i = this.t; void 0 !== i; i = i.x) i.t.N();
		}
	};
	Object.defineProperty(j$1.prototype, "value", { get: function() {
		if (1 & this.f) throw new Error("Cycle detected");
		var i = d(this);
		this.h();
		if (void 0 !== i) i.i = this.i;
		if (16 & this.f) throw this.v;
		return this.v;
	} });
	function p(i, t) {
		return new j$1(i, t);
	}
	function O(i) {
		var n = i.j;
		i.j = void 0;
		if ("function" == typeof n) {
			e++;
			var r = o$1;
			o$1 = void 0;
			try {
				n();
			} catch (t) {
				i.x = void 0;
				i.f &= -2;
				i.f |= 8;
				m$1(i);
				throw t;
			} finally {
				o$1 = r;
				t();
			}
		}
	}
	function m$1(i) {
		for (var t = i.s; void 0 !== t; t = t.n) t.S.U(t);
		i.s = void 0;
		O(i);
	}
	function g(i) {
		if (o$1 !== this) throw new Error("Out-of-order effect");
		_$1(this);
		o$1 = i;
		this.f &= -2;
		try {
			if (8 & this.f) m$1(this);
		} finally {
			t();
		}
	}
	function S$1(i, t) {
		this.x = i;
		this.j = void 0;
		this.s = void 0;
		this.u = void 0;
		this.f = 32;
		this.name = null == t ? void 0 : t.name;
		if (r) r.push(this);
	}
	S$1.prototype.c = function() {
		var i = this.S();
		try {
			if (8 & this.f) return;
			if (void 0 === this.x) return;
			var t = this.x();
			if ("function" == typeof t) this.j = t;
		} finally {
			i();
		}
	};
	S$1.prototype.S = function() {
		if (1 & this.f) throw new Error("Cycle detected");
		this.f |= 1;
		this.f &= -9;
		O(this);
		b$1(this);
		e++;
		var i = o$1;
		o$1 = this;
		return g.bind(this, i);
	};
	S$1.prototype.N = function() {
		if (!(2 & this.f)) {
			this.f |= 2;
			this.u = v;
			v = this;
		}
	};
	S$1.prototype.d = function() {
		this.x = void 0;
		this.f |= 8;
		if (!(1 & this.f)) m$1(this);
	};
	S$1.prototype.dispose = function() {
		this.d();
	};
	function x(i, t) {
		var n = new S$1(i, t);
		try {
			n.c();
		} catch (i) {
			n.d();
			throw i;
		}
		var r = n.d.bind(n);
		r[Symbol.dispose] = r;
		return r;
	}
	var m;
	var _;
	var b = "undefined" != typeof window && !!window.__PREACT_SIGNALS_DEVTOOLS__;
	var w = [];
	x(function() {
		m = this.N;
	})();
	function k(n, i) {
		n$1[n] = i.bind(null, n$1[n] || function() {});
	}
	function A(n) {
		if (_) {
			var i = _;
			_ = void 0;
			i();
		}
		_ = n && n.S();
	}
	function q(n) {
		var i = this, r = n.data, t = useSignal(r);
		t.name = "ReactiveDom";
		t.value = r;
		var e = A$1(function() {
			var n = i, r = i.__v;
			while (r = r.__) if (r.__c) {
				r.__c.__$f |= 4;
				break;
			}
			var f = p(function() {
				var n = t.value.value;
				return 0 === n ? 0 : !0 === n ? "" : n || "";
			}), e = p(function() {
				return !Array.isArray(f.value) && !r$2(f.value);
			}), u = x(function() {
				this.N = C;
				if (e.value) {
					var i = f.value;
					if (n.__v && n.__v.__e && 3 === n.__v.__e.nodeType) n.__v.__e.data = i;
				}
			}), a = i.__$u.d;
			i.__$u.d = function() {
				u();
				a.call(this);
			};
			return [e, f];
		}, []), u = e[0], a = e[1];
		return u.value ? a.peek() : a.value;
	}
	q.displayName = "ReactiveTextNode";
	Object.defineProperties(l.prototype, {
		constructor: {
			configurable: !0,
			value: k$2($, null).constructor
		},
		type: {
			configurable: !0,
			value: q
		},
		props: {
			configurable: !0,
			get: function() {
				var n = this;
				return { data: { get value() {
					return n.value;
				} } };
			}
		},
		__b: {
			configurable: !0,
			value: 1
		}
	});
	k("__b", function(n, i) {
		A();
		if ("string" == typeof i.type) {
			var r, t = i.props;
			for (var o in t) if ("children" !== o) {
				var f = t[o];
				if (f instanceof l) {
					if (!r) i.__np = r = {};
					r[o] = f;
					t[o] = f.peek();
				}
			}
		}
		n(i);
	});
	k("__r", function(n, r) {
		n(r);
		if (r.type !== $) {
			A();
			var t, o = r.__c;
			if (o) {
				o.__$f &= -2;
				if (void 0 === (t = o.__$u)) o.__$u = t = function(n, i) {
					var r;
					x(function() {
						r = this;
					}, { name: i });
					r.c = n;
					return r;
				}(function(n) {
					return function() {
						var i;
						if (b) null == (i = this.y) || i.call(this);
						n.__$f |= 1;
						n.setState({});
					};
				}(o), "function" == typeof r.type ? r.type.displayName || r.type.name : "");
			}
			A(t);
		}
	});
	k("__e", function(n, i, r, t) {
		A();
		n(i, r, t);
	});
	k("diffed", function(n, i) {
		A();
		var r;
		if ("string" == typeof i.type && (r = i.__e)) {
			var t = i.__np, o = i.props, f = r.U;
			if (f) for (var e in f) {
				var u = f[e];
				if (!(void 0 === u || t && e in t)) {
					u.d();
					f[e] = void 0;
				}
			}
			if (t) {
				if (!f) {
					f = {};
					r.U = f;
				}
				for (var a in t) {
					var c = f[a], v = t[a];
					if (void 0 === c) {
						c = S(r, a, v, o);
						f[a] = c;
					} else c.o(v, o);
				}
			}
		}
		n(i);
	});
	function S(n, i, r, t) {
		var o = i in n && void 0 === n.ownerSVGElement, f = y$1(r);
		return {
			o: function(n, i) {
				f.value = n;
				t = i;
			},
			d: x(function() {
				this.N = C;
				var r = f.value.value;
				if (t[i] !== r) {
					t[i] = r;
					if (o) n[i] = r;
					else if (null != r && (!1 !== r || "-" === i[4])) n.setAttribute(i, r);
					else n.removeAttribute(i);
				}
			})
		};
	}
	k("unmount", function(n, i) {
		if ("string" == typeof i.type) {
			var r = i.__e;
			if (r) {
				var t = r.U;
				if (t) {
					r.U = void 0;
					for (var o in t) {
						var f = t[o];
						if (f) f.d();
					}
				}
			}
			var e = i.__np;
			if (e) {
				var u = i.props;
				for (var a in e) u[a] = e[a];
			}
			i.__np = void 0;
		} else {
			var c = i.__c;
			if (c) {
				c.__$f |= 8;
				var v = c.__$u;
				if (v) {
					c.__$u = void 0;
					v.d();
				}
				var s = c.__$m;
				if (s) {
					c.__$m = void 0;
					var l;
					while (l = s.pop()) if (l[Symbol.dispose]) l[Symbol.dispose]();
				}
			}
		}
		n(i);
	});
	k("__k", function(n) {
		return f$1(n);
	});
	k("__h", function(n, i, r, t) {
		if (t < 3) i.__$f |= 2;
		n(i, r, t);
	});
	x$2.prototype.shouldComponentUpdate = function(n, i) {
		if (this.__R) return !0;
		var r = this.__$u, t = r && void 0 !== r.s;
		for (var o in i) return !0;
		if (this.__f || "boolean" == typeof this.u && !0 === this.u) {
			var f = 2 & this.__$f;
			if (!(t || f || 4 & this.__$f)) return !0;
			if (1 & this.__$f) return !0;
		} else {
			if (!(t || 4 & this.__$f)) return !0;
			if (3 & this.__$f) return !0;
		}
		for (var e in n) if ("__source" !== e && n[e] !== this.props[e]) return !0;
		for (var u in this.props) if (!(u in n)) return !0;
		return !1;
	};
	function useSignal(n, i) {
		return A$1(function() {
			return y$1(n, i);
		}, []);
	}
	var F = function(n) {
		queueMicrotask(function() {
			queueMicrotask(n);
		});
	};
	function j() {
		n(function() {
			var n;
			while (n = w.shift()) m.call(n);
		});
	}
	function C() {
		if (1 === w.push(this)) (n$1.requestAnimationFrame || F)(j);
	}
	var DEFAULT_WARNING = "Warning: Move timings and evaluations are client-side browser telemetry estimates.";
	function formatEmt(ms) {
		if (!Number.isFinite(ms) || ms <= 0) return "0:00:00";
		const totalSeconds = Math.round(ms / 100) / 10;
		const hours = Math.floor(totalSeconds / 3600);
		const minutes = Math.floor(totalSeconds % 3600 / 60);
		const remainderSec = totalSeconds % 60;
		const roundedRemainder = Math.round(remainderSec * 10) / 10;
		const secPart = roundedRemainder % 1 === 0 ? Math.floor(roundedRemainder).toString() : roundedRemainder.toFixed(1);
		const paddedSec = roundedRemainder < 10 ? `0${secPart}` : secPart;
		return `${hours}:${minutes < 10 ? `0${minutes}` : `${minutes}`}:${paddedSec}`;
	}
	function escapeHeader(val) {
		return val.replace(/["\\]/g, "\\$&").replace(/\r?\n/g, " ");
	}
	function sanitizeComment(text) {
		return text.replace(/[{}]/g, "").trim();
	}
	function localPgnDate(now) {
		const pad = (value) => `${value}`.padStart(2, "0");
		return `${now.getFullYear()}.${pad(now.getMonth() + 1)}.${pad(now.getDate())}`;
	}
	function rootMoveNumbering(startFen) {
		const fields = startFen?.trim().split(/\s+/);
		return {
			fullmove: Math.max(1, Number.parseInt(fields?.[5] ?? "1", 10) || 1),
			offset: fields?.[1] === "b" ? 1 : 0
		};
	}
	function buildPgn(moves, options = {}) {
		const event = options.event ?? "Live Chess";
		const site = options.site ?? "Super Chess Bot";
		const date = options.date ?? localPgnDate(new Date());
		const round = options.round ?? "-";
		const white = options.white ?? "White";
		const black = options.black ?? "Black";
		const result = options.result ?? "*";
		const startFen = options.startFen;
		const warningNotice = options.warningNotice ?? DEFAULT_WARNING;
		const headers = [
			["Event", event],
			["Site", site],
			["Date", date],
			["Round", round],
			["White", white],
			["Black", black],
			["Result", result]
		];
		const trimmedStart = startFen?.trim();
		if (trimmedStart && trimmedStart !== "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1") {
			headers.push(["SetUp", "1"]);
			headers.push(["FEN", trimmedStart]);
		}
		const variantId = getVariantDefinition(options.variant)?.id ?? options.variant;
		if (variantId && variantId !== "standard") headers.push(["Variant", variantId]);
		const headerLines = headers.map(([k, v]) => `[${k} "${escapeHeader(v)}"]`).join("\n");
		const { fullmove: rootFullmove, offset: rootOffset } = rootMoveNumbering(startFen);
		const tokens = [];
		for (let idx = 0; idx < moves.length; idx++) {
			const move = moves[idx];
			const relativePly = move.ply - 1 + rootOffset;
			const isWhite = relativePly % 2 === 0;
			const moveNumber = rootFullmove + Math.floor(relativePly / 2);
			tokens.push(isWhite ? `${moveNumber}.` : `${moveNumber}...`);
			tokens.push(move.san);
			const emtTag = typeof move.elapsedMs === "number" && Number.isFinite(move.elapsedMs) && move.elapsedMs > 0 ? `[%emt ${formatEmt(move.elapsedMs)}]` : "";
			if (idx === moves.length - 1 && warningNotice) {
				const combined = [emtTag, sanitizeComment(warningNotice)].filter(Boolean).join(" ");
				if (combined) tokens.push(`{ ${combined} }`);
			} else if (emtTag) tokens.push(`{ ${emtTag} }`);
		}
		if (moves.length === 0 && warningNotice) {
			const notice = sanitizeComment(warningNotice);
			if (notice) tokens.push(`{ ${notice} }`);
		}
		tokens.push(result);
		return `${headerLines}\n\n${tokens.join(" ")}\n`;
	}
	var GameHistoryTracker = class {
		activeGameId = null;
		startFen = STANDARD_INITIAL_FEN;
		position = Chess.default();
		variant;
		moves = [];
		lastWhiteClock = null;
		lastBlackClock = null;
		turnStartTime = performance.now();
		result = null;
		positionFailure = null;
		reset(gameId, startFen, initialTime = performance.now(), variant) {
			this.activeGameId = gameId ?? null;
			this.startFen = startFen?.trim() || "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
			this.variant = variant;
			this.position = loadPosition(this.startFen, variant);
			this.positionFailure = this.position ? null : `root position "${this.startFen}" could not be built`;
			this.moves = [];
			this.lastWhiteClock = null;
			this.lastBlackClock = null;
			this.turnStartTime = initialTime;
			this.result = null;
			gameMovesSignal.value = [];
		}
		updateFromSnapshot(snapshot, now = performance.now()) {
			const gameId = snapshot.gameId;
			const sameGame = gameId === this.activeGameId;
			const variant = snapshot.variant ?? (sameGame ? this.variant : void 0);
			const historyStartFen = snapshot.history?.startFen?.trim() || (sameGame ? this.startFen : "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1");
			if (gameId !== this.activeGameId || historyStartFen !== this.startFen || variant !== this.variant) this.reset(gameId, historyStartFen, now, variant);
			const currWhiteClock = snapshot.whiteRemainingMs ?? (snapshot.playerColor === "w" ? snapshot.remainingMs : null);
			const currBlackClock = snapshot.blackRemainingMs ?? (snapshot.playerColor === "b" ? snapshot.remainingMs : null);
			const historyMoves = snapshot.history?.moves ?? this.moves.map((move) => move.uci);
			if (this.moves.some((move, index) => historyMoves[index] !== move.uci)) this.reset(gameId, historyStartFen, now, variant);
			if (snapshot.result) this.result = snapshot.result;
			if (this.positionFailure) {
				console.warn(`${this.positionFailure}; move recording is paused.`);
				return;
			}
			const currentPlyCount = this.moves.length;
			const targetPlyCount = historyMoves.length;
			if (targetPlyCount > currentPlyCount) {
				const isSingleStep = targetPlyCount === currentPlyCount + 1;
				for (let i = currentPlyCount; i < targetPlyCount; i++) {
					const uci = historyMoves[i];
					if (!this.position) break;
					const turn = this.position.turn === "white" ? "w" : "b";
					let san;
					const move = parseEngineUci(this.position, uci);
					if (!move) break;
					try {
						san = makeSan(this.position, move);
						this.position.play(move);
					} catch {
						break;
					}
					const fen = makeFen(this.position.toSetup());
					let elapsedMs = null;
					if (isSingleStep && i === currentPlyCount) {
						const prevClock = turn === "w" ? this.lastWhiteClock : this.lastBlackClock;
						const currClock = turn === "w" ? currWhiteClock : currBlackClock;
						const increment = typeof snapshot.incrementMs === "number" && Number.isFinite(snapshot.incrementMs) && snapshot.incrementMs >= 0 ? snapshot.incrementMs : 0;
						const delta = prevClock != null && currClock != null && (prevClock >= currClock || increment > 0) ? prevClock - currClock + increment : null;
						elapsedMs = delta != null && delta >= 0 && delta < 36e5 ? delta : Math.max(0, Math.round(now - this.turnStartTime));
					}
					const record = {
						ply: i + 1,
						uci,
						san,
						turn,
						elapsedMs,
						fen,
						timestamp: Date.now()
					};
					this.moves.push(record);
					this.turnStartTime = now;
				}
				gameMovesSignal.value = [...this.moves];
			}
			if (this.moves.length > currentPlyCount) {
				this.lastWhiteClock = currWhiteClock;
				this.lastBlackClock = currBlackClock;
			} else {
				if (this.lastWhiteClock == null) this.lastWhiteClock = currWhiteClock;
				if (this.lastBlackClock == null) this.lastBlackClock = currBlackClock;
			}
		}
		getMoves() {
			return this.moves;
		}
		getStartFen() {
			return this.startFen;
		}
		getGameId() {
			return this.activeGameId;
		}
		getResult() {
			return this.result;
		}
		getMovePairs() {
			const pairs = [];
			const { fullmove: rootFullmove, offset: rootOffset } = rootMoveNumbering(this.startFen);
			for (const move of this.moves) {
				const moveNumber = rootFullmove + Math.floor((move.ply - 1 + rootOffset) / 2);
				let pair = pairs.find((p) => p.moveNumber === moveNumber);
				if (!pair) {
					pair = { moveNumber };
					pairs.push(pair);
				}
				if (move.turn === "w") pair.white = move;
				else pair.black = move;
			}
			return pairs;
		}
		exportPgn(siteName, result) {
			return buildPgn(this.moves.map((m) => ({
				ply: m.ply,
				san: m.san,
				elapsedMs: m.elapsedMs
			})), {
				site: siteName,
				startFen: this.startFen,
				result: result ?? this.result ?? "*",
				...this.variant && this.variant !== "standard" ? { variant: this.variant } : {}
			});
		}
	};
	var gameHistoryTracker = new GameHistoryTracker();
	var gameMovesSignal = y$1([]);
	var CPL_CAP = REPORT_CPL_CAP;
	function winPercent(cp) {
		return 50 + 50 * (2 / (1 + Math.exp(-.00368208 * cp)) - 1);
	}
	function moveAccuracy(wpBefore, wpAfter) {
		return 103.1668 * Math.exp(-.04354 * (wpBefore - wpAfter)) - 3.1669;
	}
	function clampAccuracy(value) {
		return Math.min(100, Math.max(0, value));
	}
	var VERDICT_WP_DROP = {
		excellent: 2,
		good: 5,
		inaccuracy: 10,
		mistake: 20,
		blunder: Number.POSITIVE_INFINITY
	};
	function classifyByWinPercentLoss(wpLoss) {
		const loss = Math.max(0, wpLoss);
		for (const verdict of [
			"excellent",
			"good",
			"inaccuracy",
			"mistake"
		]) if (loss <= VERDICT_WP_DROP[verdict]) return verdict;
		return "blunder";
	}
	function emptyPlayer() {
		return {
			accuracy: 0,
			acpl: 0,
			inaccuracy: 0,
			mistake: 0,
			blunder: 0,
			moveCount: 0
		};
	}
	function meanAccuracy(plies) {
		if (plies.length === 0) return 0;
		return plies.reduce((sum, ply) => sum + ply.accuracy, 0) / plies.length;
	}
	function buildPlayer(plies) {
		if (plies.length === 0) return emptyPlayer();
		const counts = {
			excellent: 0,
			good: 0,
			inaccuracy: 0,
			mistake: 0,
			blunder: 0
		};
		let lossTotal = 0;
		for (const ply of plies) {
			counts[ply.verdict]++;
			lossTotal += ply.cpLoss;
		}
		return {
			accuracy: meanAccuracy(plies),
			acpl: lossTotal / plies.length,
			inaccuracy: counts.inaccuracy,
			mistake: counts.mistake,
			blunder: counts.blunder,
			moveCount: plies.length
		};
	}
	function buildGameReport(plies, total) {
		if (plies.length === 0) return null;
		return {
			white: buildPlayer(plies.filter((ply) => ply.color === "w")),
			black: buildPlayer(plies.filter((ply) => ply.color === "b")),
			analyzed: plies.length,
			total
		};
	}
	var REPORT_DEPTH = 18;
	var initial = {
		running: false,
		done: false,
		analyzed: 0,
		total: 0,
		report: null,
		error: null
	};
	var gameReportSignal = y$1(initial);
	var active$1 = null;
	var lastKey = "";
	var activeKey = "";
	function toCp(score) {
		if (typeof score.mate === "number" && Number.isFinite(score.mate)) return score.mate > 0 ? CPL_CAP : -CPL_CAP;
		if (typeof score.cp === "number" && Number.isFinite(score.cp)) return Math.max(-CPL_CAP, Math.min(CPL_CAP, score.cp));
		return null;
	}
	function scorePly(before, afterOpponentView) {
		const after = -afterOpponentView;
		const cpLoss = Math.max(0, Math.min(CPL_CAP, before - after));
		const wpBefore = winPercent(before);
		const wpAfter = winPercent(after);
		return {
			cpLoss,
			accuracy: clampAccuracy(moveAccuracy(wpBefore, wpAfter)),
			verdict: classifyByWinPercentLoss(wpBefore - wpAfter)
		};
	}
	async function runGameReport(moves, startFen, gameId, depth = REPORT_DEPTH, force = false, options = {}) {
		const eligible = () => {
			const read = getActiveSite()?.read();
			if (!read) return false;
			return read.kind === "game" && read.snapshot.phase === "finished" && (options.isEligible?.() ?? true);
		};
		if (!eligible()) {
			cancelGameReport();
			return;
		}
		if (moves.length === 0) {
			resetGameReport();
			return;
		}
		const key = JSON.stringify([
			gameId,
			startFen,
			options.variant,
			options.engine ?? "stockfish",
			depth,
			moves.map((move) => [move.uci, move.fen])
		]);
		if ((key === lastKey || active$1 && key === activeKey) && !force) return;
		lastKey = "";
		active$1?.abort();
		const ctrl = new AbortController();
		active$1 = ctrl;
		activeKey = key;
		gameReportSignal.value = {
			running: true,
			done: false,
			analyzed: 0,
			total: moves.length,
			report: null,
			error: null
		};
		const positions = [startFen, ...moves.map((move) => move.fen)];
		const scores = [];
		try {
			for (let i = 0; i < positions.length; i++) {
				if (ctrl.signal.aborted || !eligible()) return;
				const history = {
					startFen,
					moves: moves.slice(0, i).map((move) => move.uci)
				};
				const result = await getAnalysis(positions[i], depth, 0, ctrl.signal, history, void 0, options.variant, 1, void 0, void 0, options.engine ? { engine: options.engine } : void 0);
				if (ctrl.signal.aborted || !eligible()) return;
				const score = toCp(result.evaluation);
				if (score == null || result.success === false && result.bestmove !== "(none)") throw new Error("Report position has no valid evaluation");
				scores.push(score);
				if (i > 0) gameReportSignal.value = {
					...gameReportSignal.value,
					analyzed: i
				};
			}
			const plies = [];
			for (let i = 0; i < moves.length; i++) {
				const record = moves[i];
				const scored = scorePly(scores[i], scores[i + 1]);
				plies.push({
					ply: record.ply,
					color: record.turn,
					san: record.san,
					cpLoss: scored.cpLoss,
					accuracy: scored.accuracy,
					verdict: scored.verdict
				});
			}
			const report = buildGameReport(plies, moves.length);
			if (ctrl.signal.aborted || !eligible()) return;
			lastKey = key;
			gameReportSignal.value = {
				running: false,
				done: true,
				analyzed: plies.length,
				total: moves.length,
				report,
				error: null
			};
		} catch (error) {
			if (ctrl.signal.aborted) return;
			const message = error instanceof Error ? error.message : String(error);
			gameReportSignal.value = {
				running: false,
				done: false,
				analyzed: 0,
				total: moves.length,
				report: null,
				error: `Report analysis failed: ${message}`
			};
			console.warn("Game report analysis failed.", error);
		} finally {
			if (active$1 === ctrl) {
				active$1 = null;
				activeKey = "";
				if (!gameReportSignal.value.done) gameReportSignal.value = {
					...gameReportSignal.value,
					running: false
				};
			}
		}
	}
	function resetGameReport() {
		active$1?.abort();
		active$1 = null;
		activeKey = "";
		lastKey = "";
		gameReportSignal.value = initial;
	}
	function cancelGameReport() {
		lastKey = "";
		active$1?.abort();
		active$1 = null;
		activeKey = "";
		gameReportSignal.value = {
			...gameReportSignal.value,
			running: false,
			error: null
		};
	}
	function debounce(fn, wait = 150) {
		let timer = null;
		let pending = null;
		const run = () => {
			timer = null;
			const args = pending;
			pending = null;
			if (args) fn(...args);
		};
		const debounced = ((...args) => {
			pending = args;
			if (timer !== null) clearTimeout(timer);
			timer = setTimeout(run, wait);
		});
		debounced.flush = () => {
			if (timer === null) return;
			clearTimeout(timer);
			run();
		};
		debounced.cancel = () => {
			if (timer !== null) clearTimeout(timer);
			timer = null;
			pending = null;
		};
		return debounced;
	}
	function mateToDisplay(mate) {
		return `${mate < 0 ? "-" : "+"}M${Math.abs(mate)}`;
	}
	function scoreToDisplay(score) {
		if (typeof score?.mate === "number" && Number.isFinite(score.mate)) return mateToDisplay(score.mate);
		if (typeof score?.cp === "number") return `${score.cp > 0 ? "+" : ""}${(score.cp / 100).toFixed(2)}`;
		return "-";
	}
	function resolveGmGetValue() {
		if (typeof GM_getValue === "function") return GM_getValue;
		if (typeof globalThis !== "undefined") {
			const candidate = globalThis.GM_getValue;
			if (typeof candidate === "function") return candidate;
		}
		return null;
	}
	function resolveGmSetValue() {
		if (typeof GM_setValue === "function") return GM_setValue;
		if (typeof globalThis !== "undefined") {
			const candidate = globalThis.GM_setValue;
			if (typeof candidate === "function") return candidate;
		}
		return null;
	}
	function readLocalStorage(key) {
		try {
			if (typeof localStorage === "undefined" || typeof localStorage.getItem !== "function") return null;
			return localStorage.getItem(key);
		} catch {
			return null;
		}
	}
	function writeLocalStorage(key, value) {
		try {
			if (typeof localStorage === "undefined" || typeof localStorage.setItem !== "function") return false;
			localStorage.setItem(key, value);
			return true;
		} catch {
			return false;
		}
	}
	function resolveGmPair() {
		const getValue = resolveGmGetValue();
		const setValue = resolveGmSetValue();
		return getValue && setValue ? {
			getValue,
			setValue
		} : null;
	}
	function scrubLocalStorage(key) {
		try {
			if (typeof localStorage !== "undefined" && typeof localStorage.removeItem === "function") localStorage.removeItem(key);
		} catch {}
	}
	function readPersistentValue(key) {
		const gm = resolveGmPair();
		if (gm) {
			const { getValue: gmGet, setValue: gmSet } = gm;
			try {
				const gmValue = gmGet(key, null);
				if (typeof gmValue === "string") {
					scrubLocalStorage(key);
					return gmValue;
				}
				if (gmValue !== null && gmValue !== void 0) {
					scrubLocalStorage(key);
					return String(gmValue);
				}
			} catch {}
			const legacy = readLocalStorage(key);
			if (legacy !== null && gmSet) try {
				gmSet(key, legacy);
				scrubLocalStorage(key);
			} catch {}
			return legacy;
		}
		return readLocalStorage(key);
	}
	function writePersistentValue(key, value) {
		const gm = resolveGmPair();
		if (gm) {
			gm.setValue(key, value);
			scrubLocalStorage(key);
			return;
		}
		if (!writeLocalStorage(key, value)) throw new Error(`Failed to persist preference "${key}"`);
	}
	var STORAGE_KEY = "scb_settings_v2";
	var menuPositionGetter = null;
	function setMenuPositionGetter(getter) {
		menuPositionGetter = getter;
	}
	function readSetting(key) {
		return settingsModel[key];
	}
	function applySettings(settings) {
		for (const key of persistedSettingKeys()) settingsModel[key] = settings[key];
		BotState.hackEnabled = false;
	}
	var Settings = {
		save: debounce(() => {
			try {
				const settings = {
					...Object.fromEntries(persistedSettingKeys().map((key) => [key, readSetting(key)])),
					hackEnabled: false,
					menuPosition: menuPositionGetter?.() ?? null
				};
				writePersistentValue(STORAGE_KEY, JSON.stringify(settings));
			} catch (e) {
				console.warn("Failed to save preferences:", e);
			}
		}, 200),
		load() {
			try {
				const saved = readPersistentValue(STORAGE_KEY);
				if (!saved) {
					BotState.hackEnabled = false;
					return null;
				}
				const settings = loadSettings(saved);
				applySettings(settings);
				return settings;
			} catch {
				const settings = { ...DEFAULT_SETTINGS };
				applySettings(settings);
				return settings;
			}
		}
	};
	function flushSettingsOnUnload() {
		if (typeof window === "undefined" || typeof window.addEventListener !== "function") return;
		window.addEventListener("pagehide", () => Settings.save.flush());
		window.addEventListener("beforeunload", () => Settings.save.flush());
	}
	function pageWindow() {
		return typeof unsafeWindow === "undefined" ? window : unsafeWindow;
	}
	function pageDocument() {
		return typeof unsafeWindow === "undefined" ? document : unsafeWindow.document;
	}
	function mutationElement(target) {
		return target.nodeType === 1 ? target : target.parentElement ?? null;
	}
	function isObject(value) {
		return typeof value === "object" && value !== null || typeof value === "function";
	}
	var cloakedFunctions = new WeakSet();
	function cloakFunction(original, handler) {
		if (cloakedFunctions.has(original)) return original;
		const proxy = new Proxy(original, { apply(target, thisArg, argArray) {
			return handler.call(thisArg, target, ...argArray);
		} });
		cloakedFunctions.add(proxy);
		return proxy;
	}
	function isVisibleBoard(board) {
		try {
			if (board.isConnected === false) return false;
			const style = (board.ownerDocument?.defaultView)?.getComputedStyle(board) ?? (typeof getComputedStyle === "function" ? getComputedStyle(board) : null);
			if (style?.display === "none" || style?.visibility === "hidden" || style?.visibility === "collapse") return false;
			if (typeof board.getClientRects === "function" && board.getClientRects().length === 0) return false;
			const rect = board.getBoundingClientRect?.();
			return !rect || rect.width > 0 && rect.height > 0;
		} catch {
			return false;
		}
	}
	var wrappedPrototypes = new WeakSet();
	var hookedRegistries = new WeakSet();
	function installChesscomControllerBridge(page, onController) {
		const notify = (controller, owner) => {
			if (!isObject(controller)) return;
			try {
				onController(controller, owner);
			} catch {}
		};
		const controllerFrom = (owner, result) => {
			if (isObject(result)) {
				const nested = Reflect.get(result, "game");
				if (isObject(nested)) return nested;
				if (typeof Reflect.get(result, "getFEN") === "function") return result;
			}
			return owner?.game ?? result;
		};
		const wrapPrototype = (proto) => {
			if (!isObject(proto) || wrappedPrototypes.has(proto)) return;
			wrappedPrototypes.add(proto);
			const initDesc = Object.getOwnPropertyDescriptor(proto, "init");
			const originalInit = Reflect.get(proto, "init");
			if (typeof originalInit === "function") {
				const init = originalInit;
				try {
					Object.defineProperty(proto, "init", {
						configurable: true,
						enumerable: initDesc?.enumerable ?? false,
						writable: true,
						value: cloakFunction(init, function(orig, ...args) {
							const result = Reflect.apply(orig, this, args);
							try {
								notify(controllerFrom(this, result), this);
							} catch {}
							return result;
						})
					});
				} catch {}
			}
			const createGameDesc = Object.getOwnPropertyDescriptor(proto, "createGame");
			const originalCreateGame = Reflect.get(proto, "createGame");
			if (typeof originalCreateGame === "function") {
				const createGame = originalCreateGame;
				try {
					Object.defineProperty(proto, "createGame", {
						configurable: true,
						enumerable: createGameDesc?.enumerable ?? false,
						writable: true,
						value: cloakFunction(createGame, function(orig, ...args) {
							const result = Reflect.apply(orig, this, args);
							try {
								notify(controllerFrom(this, result), this);
							} catch {}
							return result;
						})
					});
				} catch {}
			}
		};
		const wrapConstructor = (candidate) => {
			if (!isObject(candidate)) return;
			const prototype = Reflect.get(candidate, "prototype");
			if (isObject(prototype)) wrapPrototype(prototype);
		};
		try {
			const registry = page.customElements;
			if (registry && typeof registry.define === "function" && !hookedRegistries.has(registry)) {
				hookedRegistries.add(registry);
				const originalDefine = registry.define;
				try {
					registry.define = cloakFunction(originalDefine, function(orig, name, ctor, options) {
						try {
							if (name === "wc-chess-board") wrapConstructor(ctor);
						} catch {}
						return Reflect.apply(orig, this ?? registry, [
							name,
							ctor,
							options
						]);
					});
				} catch {}
			}
		} catch {}
		try {
			wrapConstructor(page.customElements?.get?.("wc-chess-board"));
		} catch {}
		try {
			const boards = page.document?.querySelectorAll?.("wc-chess-board");
			if (boards) for (const board of Array.from(boards)) try {
				if (isObject(board?.game)) notify(board.game, board);
			} catch {}
		} catch {}
		return true;
	}
	var PROMOTION_CHOOSER_STATE = "PomotionAreaShowing";
	var BOARD_SELECTOR$1 = "wc-chess-board, chess-board, .board";
	function hasGameApi(board) {
		return typeof board.game?.getFEN === "function";
	}
	function boardArea(board) {
		const rect = board.getBoundingClientRect?.();
		return rect ? rect.width * rect.height : 0;
	}
	function getBoard(doc = pageDocument()) {
		const visible = (typeof doc.querySelectorAll === "function" ? Array.from(doc.querySelectorAll(BOARD_SELECTOR$1)) : [doc.querySelector(BOARD_SELECTOR$1)].filter((board) => !!board)).filter(isVisibleBoard);
		visible.sort((a, b) => Number(hasGameApi(b)) - Number(hasGameApi(a)) || boardArea(b) - boardArea(a));
		return visible[0] ?? null;
	}
	var getFen = (game) => {
		try {
			return game?.getFEN ? game.getFEN() : null;
		} catch {
			return null;
		}
	};
	function getStartingFen(game) {
		try {
			const starting = game?.getFingerprints?.()?.startingFen;
			return typeof starting === "string" && starting.trim() ? starting : null;
		} catch {
			return null;
		}
	}
	var CLOCK_SELECTOR = ".clock-player-turn .clock-time-monospace, .clock-player-turn .clock-time, .clock-player-turn .move-time-content, .clock-player-turn.move-time-content";
	var WHITE_CLOCK_SELECTOR = ".clock-white .clock-time-monospace, .clock-white .clock-time, .clock-white .move-time-content, .clock-white.move-time-content";
	var BLACK_CLOCK_SELECTOR = ".clock-black .clock-time-monospace, .clock-black .clock-time, .clock-black .move-time-content, .clock-black.move-time-content";
	function parseClockText(text) {
		if (!text) return null;
		const trimmed = text.trim();
		let seconds;
		const hms = /^(?:(\d+):)?(\d+):(\d{2}(?:\.\d+)?)$/.exec(trimmed);
		if (hms) {
			const hours = hms[1] ? Number(hms[1]) : 0;
			const minutes = Number(hms[2]);
			const remainder = Number(hms[3]);
			if (!Number.isFinite(hours) || !Number.isFinite(minutes) || !Number.isFinite(remainder)) return null;
			if (hms[1] && minutes >= 60) return null;
			if (remainder >= 60) return null;
			seconds = hours * 3600 + minutes * 60 + remainder;
		} else if (/^\d+(?:\.\d+)?$/.test(trimmed)) seconds = Number(trimmed);
		else return null;
		return Number.isFinite(seconds) ? Math.round(seconds * 1e3) : null;
	}
	function getRemainingMs(doc) {
		return parseClockText(doc.querySelector(CLOCK_SELECTOR)?.textContent?.trim());
	}
	function getColorRemainingMs(doc, color) {
		const selector = color === "w" ? WHITE_CLOCK_SELECTOR : BLACK_CLOCK_SELECTOR;
		return parseClockText(doc.querySelector(selector)?.textContent?.trim());
	}
	var getSideToMove = (game) => {
		try {
			const turn = game?.getTurn?.();
			if (turn === 1) return "w";
			if (turn === 2) return "b";
		} catch {}
		const fen = getFen(game);
		return fen ? fen.split(" ")[1] || null : null;
	};
	var getOrientation = (game) => {
		try {
			const options = game?.getOptions?.();
			if (options) {
				if (typeof options.flipped === "boolean") return options.flipped ? "black" : "white";
				if (typeof options.isWhiteOnBottom === "boolean") return options.isWhiteOnBottom ? "white" : "black";
			}
		} catch {}
		try {
			return game?.getPlayingAs?.() === 2 ? "black" : "white";
		} catch {
			return "white";
		}
	};
	function isLegalChesscomMove(game, from, to, promotion) {
		try {
			const checker = game?.isLegalMove;
			if (typeof checker !== "function") return false;
			return checker.call(game, {
				from,
				to,
				...promotion ? { promotion } : {}
			}) === true;
		} catch {
			return false;
		}
	}
	function resetStuckPromotionWindow(game) {
		try {
			if (game?.getState?.() !== PROMOTION_CHOOSER_STATE) return;
			game?.getRenderer?.()?.closePromotionWindow?.();
		} catch {}
	}
	function observeBoard(board, listener) {
		const Observer = board.ownerDocument?.defaultView?.MutationObserver;
		if (!Observer) return () => {};
		let active = true;
		let queued = false;
		const observer = new Observer((records) => {
			if (!active || !records.some((record) => !isBotOwnedMutation(record)) || queued) return;
			queued = true;
			queueMicrotask(() => {
				queued = false;
				if (active) listener();
			});
		});
		observer.observe(board, {
			childList: true,
			subtree: true,
			attributes: true,
			attributeFilter: [
				"class",
				"style",
				"data-piece"
			]
		});
		return () => {
			active = false;
			observer.disconnect();
		};
	}
	var DEFAULT_BRIDGE_ERROR$1 = "Chess.com board controller not captured. Enable synchronous page-context injection in your userscript manager, then reload.";
	var nextGameId = 0;
	var BOARD_SELECTOR = "wc-chess-board, chess-board, .board";
	var CLOCK_REGION_SELECTOR = ".clock-player-turn";
	var RESULT_SELECTOR = ".game-over-modal-content";
	function fingerprint(result) {
		if (result.kind !== "game") return {
			identity: null,
			value: JSON.stringify([result.kind, result.reason])
		};
		const snapshot = result.snapshot;
		return {
			identity: snapshot.identity,
			value: JSON.stringify([
				snapshot.gameId,
				snapshot.fen,
				snapshot.playerColor,
				snapshot.sideToMove,
				snapshot.orientation,
				snapshot.phase,
				snapshot.inputReady,
				snapshot.remainingMs,
				snapshot.result,
				snapshot.history?.startFen,
				snapshot.history?.moves,
				snapshot.confirmedFens,
				snapshot.confirmationSource
			])
		};
	}
	function closestOrSelf(element, selector) {
		return element.matches(selector) ? element : element.closest(selector);
	}
	function nodeContainsSelector(node, selector) {
		const element = mutationElement(node);
		return !!element && (element.matches(selector) || !!element.querySelector(selector));
	}
	function isRelevantMutation(records) {
		return records.some((record) => {
			const target = mutationElement(record.target);
			if (!target || isBotOwnedNode(target) || target.closest("[data-engine-layer], [data-scb-overlay]")) return false;
			const onBoard = !!closestOrSelf(target, BOARD_SELECTOR);
			const onClock = !!closestOrSelf(target, CLOCK_REGION_SELECTOR);
			const onResult = !!closestOrSelf(target, RESULT_SELECTOR);
			if (record.type === "attributes") {
				if (record.attributeName === "data-game-id") return onBoard;
				if (record.attributeName === "class") return onBoard || onClock || onResult;
				return false;
			}
			if (record.type === "characterData") return onClock || onResult;
			if (record.type !== "childList") return false;
			if (onClock || onResult) return true;
			return [...Array.from(record.addedNodes), ...Array.from(record.removedNodes)].some((node) => nodeContainsSelector(node, BOARD_SELECTOR) || nodeContainsSelector(node, ".clock-player-turn .clock-time-monospace, .clock-player-turn .clock-time, .clock-player-turn .move-time-content, .clock-player-turn.move-time-content") || nodeContainsSelector(node, RESULT_SELECTOR));
		});
	}
	var cachedStartingFen = null;
	var cachedSansLine = [];
	var cachedHistoryResult;
	function clearChesscomHistoryCache() {
		cachedStartingFen = null;
		cachedSansLine = [];
		cachedHistoryResult = void 0;
	}
	function readChesscomHistory(game) {
		const startingFen = getStartingFen(game);
		const sans = game.getHistorySANs?.();
		if (!startingFen || !Array.isArray(sans)) return void 0;
		const line = sans.filter((san) => typeof san === "string" && san.trim().length > 0);
		if (cachedHistoryResult !== void 0 && startingFen === cachedStartingFen && line.length === cachedSansLine.length && line.every((san, index) => san === cachedSansLine[index])) return cachedHistoryResult;
		const replay = replaySanLine(startingFen, line);
		if (!replay) {
			clearChesscomHistoryCache();
			return;
		}
		cachedStartingFen = startingFen;
		cachedSansLine = [...line];
		cachedHistoryResult = {
			history: replay.history,
			confirmedFens: replay.fens
		};
		return cachedHistoryResult;
	}
	function extractChesscomIncrement(game) {
		try {
			const options = game?.getOptions?.();
			if (!options) return null;
			if (typeof options.increment === "number" && Number.isFinite(options.increment)) return Math.round(options.increment >= 100 ? options.increment : options.increment * 1e3);
			const tc = options.timeControl ?? options.timeController;
			if (typeof tc === "object" && tc !== null) {
				const inc = tc.increment ?? tc.inc;
				if (typeof inc === "number" && Number.isFinite(inc)) return Math.round(inc >= 100 ? inc : inc * 1e3);
			}
			if (typeof tc === "string") {
				const match = /\+(\d+)$/.exec(tc);
				if (match) return parseInt(match[1], 10) * 1e3;
			}
		} catch {}
		return null;
	}
	function extractChesscomResult(game, isFinished) {
		if (!isFinished || !game) return null;
		try {
			if (typeof game.getResult === "function") {
				const res = String(game.getResult()).trim();
				if (/^(1-0|0-1|1\/2-1\/2|\*)$/.test(res)) return res;
			}
		} catch {}
		return null;
	}
	function createChesscomAdapter(page = pageWindow) {
		let currentBoard = null;
		let currentGame = null;
		let currentIdentity = null;
		let currentGameId = "";
		let lastPlayerColor = null;
		let controller = null;
		let controllerBoard = null;
		let bridgeInstalled = false;
		const read = () => {
			if (!ensureBridge()) return {
				kind: "ineligible",
				reason: "Chess.com controller hook is unavailable"
			};
			const doc = page().document;
			const board = getBoard(doc);
			if (!board) return {
				kind: "waiting",
				reason: "Waiting for board"
			};
			const liveGame = board.game ?? null;
			const liveValid = Boolean(liveGame && typeof liveGame.getFEN === "function");
			if (liveValid && liveGame !== controller) {
				controller = liveGame;
				controllerBoard = board;
			}
			const game = liveValid ? liveGame : controller !== null && (controllerBoard === board || controllerBoard === null && board === currentBoard) ? controller : null;
			if (!game || typeof game.getFEN !== "function") return {
				kind: "waiting",
				reason: DEFAULT_BRIDGE_ERROR$1
			};
			const fen = getFen(game);
			if (!fen) return {
				kind: "ineligible",
				reason: "Chess.com position is unavailable"
			};
			const sideToMove = getSideToMove(game);
			if (sideToMove !== "w" && sideToMove !== "b") return {
				kind: "ineligible",
				reason: "Chess.com position is malformed"
			};
			if (board !== currentBoard || game !== currentGame) {
				currentBoard = board;
				currentGame = game;
				currentIdentity = {};
				lastPlayerColor = null;
				clearChesscomHistoryCache();
				const declaredId = game.id ?? board.getAttribute("data-game-id");
				currentGameId = declaredId == null ? `chesscom-${++nextGameId}` : String(declaredId);
			}
			const isFinished = Boolean(game.isGameOver?.() || typeof game.getResult === "function" && /^(1-0|0-1|1\/2-1\/2)$/.test(String(game.getResult())) || doc.querySelector(".game-over-modal-content"));
			const playingAs = game.getPlayingAs?.();
			let playerColor = null;
			if (playingAs === 1) {
				playerColor = "w";
				lastPlayerColor = "w";
			} else if (playingAs === 2) {
				playerColor = "b";
				lastPlayerColor = "b";
			} else if (isFinished) {
				const orientation = getOrientation(game);
				playerColor = lastPlayerColor ?? (orientation === "black" ? "b" : "w");
			}
			if (!playerColor) return {
				kind: "ineligible",
				reason: "Chess.com player color is unavailable"
			};
			const orientation = getOrientation(game);
			const phase = isFinished ? "finished" : "live";
			const controllerState = game.getState?.();
			const settled = controllerState === void 0 || controllerState === "Idle";
			const history = readChesscomHistory(game);
			const confirmedFens = history?.confirmedFens;
			const remainingMs = getRemainingMs(doc);
			const whiteRemainingMs = getColorRemainingMs(doc, "w");
			const blackRemainingMs = getColorRemainingMs(doc, "b");
			const incrementMs = remainingMs != null || whiteRemainingMs != null || blackRemainingMs != null ? extractChesscomIncrement(game) ?? 0 : null;
			const result = extractChesscomResult(game, isFinished);
			return {
				kind: "game",
				snapshot: {
					identity: currentIdentity ?? {},
					gameId: currentGameId,
					board,
					fen,
					playerColor,
					sideToMove,
					orientation,
					phase,
					inputReady: phase === "live" && sideToMove === playerColor && settled,
					remainingMs,
					confirmationSource: "controller-local",
					...incrementMs != null ? { incrementMs } : {},
					...result ? { result } : {},
					...whiteRemainingMs != null ? { whiteRemainingMs } : {},
					...blackRemainingMs != null ? { blackRemainingMs } : {},
					...history ? { history: history.history } : {},
					...confirmedFens ? { confirmedFens } : {}
				}
			};
		};
		const notify = () => {
			const next = read();
			const fp = fingerprint(next);
			if (next.kind === "game" && lastNotifiedIdentity !== fp.identity) {
				lastNotifiedIdentity = fp.identity;
				previousFingerprint = "";
			}
			if (fp.value === previousFingerprint) return;
			previousFingerprint = fp.value;
			for (const listener of [...listeners]) try {
				listener();
			} catch (error) {
				console.error("Board listener failed.", error);
			}
		};
		let lastNotifiedIdentity = null;
		let previousFingerprint = "";
		const listeners = new Set();
		const instrumentController = (captured, owner) => {
			if (!captured || typeof captured !== "object") return;
			controller = captured;
			controllerBoard = owner ?? null;
			notify();
		};
		const ensureBridge = () => {
			if (bridgeInstalled) return true;
			try {
				bridgeInstalled = installChesscomControllerBridge(page(), instrumentController);
			} catch {
				bridgeInstalled = false;
			}
			return bridgeInstalled;
		};
		ensureBridge();
		return {
			id: "chesscom",
			read: () => read(),
			subscribe(listener) {
				let stopObserving = () => {};
				let stopObservingBoard = () => {};
				let observedBoard = null;
				let observedGame = null;
				let moveListener = null;
				let queued = false;
				let active = true;
				const initial = read();
				let previous = fingerprint(initial);
				previousFingerprint = previous.value;
				if (initial.kind === "game") lastNotifiedIdentity = initial.snapshot.identity;
				const detachGame = () => {
					if (observedGame && moveListener) observedGame.off?.("Move", moveListener);
					observedGame = null;
					moveListener = null;
				};
				const detachBoard = () => {
					stopObservingBoard();
					stopObservingBoard = () => {};
					observedBoard = null;
				};
				const bind = (result) => {
					const board = result.kind === "game" ? result.snapshot.board : null;
					if (board !== observedBoard) {
						detachBoard();
						observedBoard = board;
						if (board) stopObservingBoard = observeBoard(board, notifySubscribed);
					}
					const game = result.kind === "game" ? currentGame : null;
					if (game === observedGame) return;
					detachGame();
					if (game && typeof game.on === "function" && typeof game.off === "function") {
						observedGame = game;
						moveListener = notifySubscribed;
						game.on("Move", moveListener);
					}
				};
				const notifySubscribed = () => {
					if (!active) return;
					const result = read();
					bind(result);
					const next = fingerprint(result);
					if (next.identity === previous.identity && next.value === previous.value) return;
					previous = next;
					try {
						listener();
					} catch (error) {
						console.error("Board listener failed.", error);
					}
				};
				listeners.add(notifySubscribed);
				bind(initial);
				const doc = page().document;
				const Observer = page().MutationObserver;
				if (doc.body && Observer) {
					const observer = new Observer((records) => {
						if (!isRelevantMutation(records)) return;
						if (queued) return;
						queued = true;
						queueMicrotask(() => {
							queued = false;
							notifySubscribed();
						});
					});
					observer.observe(doc.body, {
						childList: true,
						subtree: true,
						attributes: true,
						attributeFilter: ["class", "data-game-id"],
						characterData: true
					});
					stopObserving = () => observer.disconnect();
				}
				return () => {
					active = false;
					listeners.delete(notifySubscribed);
					stopObserving();
					detachBoard();
					detachGame();
				};
			},
			async submitMove(request) {
				if (request.signal.aborted || !request.isCurrent()) return false;
				if (currentGame) resetStuckPromotionWindow(currentGame);
				const current = read();
				if (current.kind !== "game" || current.snapshot.identity !== request.identity || canonicalFen(current.snapshot.fen) !== canonicalFen(request.fromFen) || !current.snapshot.inputReady) return false;
				const game = currentGame;
				if (!game || typeof game.move !== "function") return false;
				const uci = request.uci;
				if (typeof uci !== "string" || uci.length < 4) return false;
				const from = uci.slice(0, 2);
				const to = uci.slice(2, 4);
				const promotionChar = uci.length > 4 ? uci[4].toLowerCase() : "";
				const promotion = /^[qrbn]$/.test(promotionChar) ? promotionChar : void 0;
				if (!isLegalChesscomMove(game, from, to, promotion)) return false;
				if (request.signal.aborted || !request.isCurrent() || currentGame !== game) return false;
				try {
					request.onDispatch?.();
					return game.move({
						from,
						to,
						...promotion ? { promotion } : {},
						userGenerated: true
					})?.type === "Move";
				} catch {
					return false;
				}
			},
			cancelInput() {}
		};
	}
	function installLichessControllerBridge(page, onController) {
		const hookedSites = new WeakSet();
		const hookedAssets = new WeakMap();
		const wrapAsset = (asset) => {
			if (!isObject(asset)) return asset;
			const cached = hookedAssets.get(asset);
			if (cached) return cached;
			const originalPageInitializer = Reflect.get(asset, "loadEsmPage");
			const roundInitializer = Reflect.get(asset, "loadEsm");
			if (typeof originalPageInitializer !== "function" || typeof roundInitializer !== "function") return asset;
			const descriptors = Object.getOwnPropertyDescriptors(asset);
			const wrappedAsset = {};
			for (const key of Reflect.ownKeys(descriptors)) {
				if (key === "loadEsm" || key === "loadEsmPage") continue;
				const descriptor = descriptors[key];
				if (descriptor) Object.defineProperty(wrappedAsset, key, descriptor);
			}
			const loadEsmDesc = Object.getOwnPropertyDescriptor(asset, "loadEsm");
			const loadEsmPageDesc = Object.getOwnPropertyDescriptor(asset, "loadEsmPage");
			const wrappedRoundInitializer = cloakFunction(roundInitializer, (orig, name, ...args) => {
				const result = Reflect.apply(orig, asset, [name, ...args]);
				const options = args[0];
				const usesNpmModule = isObject(options) && Reflect.get(options, "npm") === true;
				if (name !== "round" || usesNpmModule) return result;
				return Promise.resolve(result).then((controller) => {
					try {
						onController(controller);
					} catch {}
					return controller;
				});
			});
			Object.defineProperty(wrappedAsset, "loadEsm", {
				configurable: true,
				enumerable: loadEsmDesc?.enumerable ?? true,
				writable: true,
				value: wrappedRoundInitializer
			});
			Object.defineProperty(wrappedAsset, "loadEsmPage", {
				configurable: true,
				enumerable: loadEsmPageDesc?.enumerable ?? true,
				writable: true,
				value: cloakFunction(originalPageInitializer, (orig, name, ...args) => {
					if (name !== "round") return Reflect.apply(orig, asset, [name, ...args]);
					const [dataId] = args;
					const initElement = typeof dataId === "string" ? page.document.getElementById(dataId) : null;
					if (initElement) try {
						const init = JSON.parse(initElement.innerHTML);
						initElement.remove();
						return Reflect.apply(wrappedRoundInitializer, wrappedAsset, [name, { init }]);
					} catch {}
					return Reflect.apply(orig, asset, [name, ...args]);
				})
			});
			if (Object.isFrozen(asset)) Object.freeze(wrappedAsset);
			else if (Object.isSealed(asset)) Object.seal(wrappedAsset);
			hookedAssets.set(asset, wrappedAsset);
			return wrappedAsset;
		};
		const hookSite = (site) => {
			if (!isObject(site)) return false;
			if (hookedSites.has(site)) return true;
			let asset = wrapAsset(Reflect.get(site, "asset"));
			const descriptor = Object.getOwnPropertyDescriptor(site, "asset");
			if (descriptor?.configurable === false) {
				if (!descriptor.writable || !Reflect.set(site, "asset", asset)) return false;
				hookedSites.add(site);
				return true;
			}
			try {
				Object.defineProperty(site, "asset", {
					configurable: true,
					enumerable: descriptor?.enumerable ?? true,
					get: () => asset,
					set: (next) => {
						asset = wrapAsset(next);
					}
				});
				hookedSites.add(site);
				return true;
			} catch {
				return false;
			}
		};
		let currentSite;
		try {
			currentSite = Reflect.get(page, "site");
			const descriptor = Object.getOwnPropertyDescriptor(page, "site");
			if (descriptor?.configurable === false) return hookSite(currentSite);
			Object.defineProperty(page, "site", {
				configurable: true,
				enumerable: descriptor?.enumerable ?? true,
				get: () => currentSite,
				set: (next) => {
					currentSite = next;
					hookSite(next);
				}
			});
		} catch {
			return hookSite(currentSite);
		}
		if (currentSite !== void 0) hookSite(currentSite);
		return true;
	}
	var PROMOTION_ROLE = {
		queen: "queen",
		rook: "rook",
		bishop: "bishop",
		knight: "knight"
	};
	var ROUND_CAPTURE_GRACE_MS = 5e3;
	var LICHESS_SUPPORTED_VARIANTS = new Set([
		"standard",
		"fromPosition",
		"chess960"
	]);
	var DEFAULT_BRIDGE_ERROR = "Lichess round controller not captured. Enable synchronous page-context injection in your userscript manager, then reload.";
	function lichessColor(color) {
		return color === "w" ? "white" : "black";
	}
	function engineColor(color) {
		if (color === "white") return "w";
		if (color === "black") return "b";
		return null;
	}
	function stepFen(round, phase) {
		const lastPly = round.lastPly?.();
		const currentPly = phase === "replay" && Number.isInteger(round.ply) ? round.ply : lastPly;
		if (Number.isInteger(currentPly) && round.stepAt) try {
			const step = round.stepAt(currentPly);
			if (step && typeof step.fen === "string") return step;
		} catch {
			return null;
		}
		const steps = round.data?.steps;
		const step = steps?.[steps.length - 1];
		return step && typeof step.fen === "string" ? step : null;
	}
	function matchesStepFen(storedFen, expectedFen) {
		if (typeof storedFen !== "string") return false;
		const trimmed = storedFen.trim();
		const fullFen = canonicalFen(trimmed);
		if (fullFen) return fullFen === expectedFen;
		return !/\s/.test(trimmed) && trimmed === expectedFen.split(" ")[0];
	}
	function buildHistoryFor(data, selectedStep) {
		const steps = data.steps;
		if (!steps?.length || steps[0]?.ply !== 0) return void 0;
		const selectedIndex = steps.findIndex((step) => step.ply === selectedStep.ply);
		if (selectedIndex < 0) return void 0;
		const selectedSteps = steps.slice(0, selectedIndex + 1);
		if (selectedSteps.some((step, index) => step.ply !== index)) return void 0;
		const variant = data.game?.variant?.key ?? "standard";
		const startFen = canonicalFen(selectedSteps[0]?.fen ?? "", variant);
		if (!startFen) return void 0;
		const replay = replaySanLine(startFen, selectedSteps.slice(1).map((step) => step.san), variant);
		if (!replay) return void 0;
		if (replay.fens.some((position, index) => !matchesStepFen(selectedSteps[index]?.fen, position))) return void 0;
		const fen = replay.fens.at(-1);
		if (!fen || !matchesStepFen(selectedStep.fen, fen)) return void 0;
		return {
			fen,
			history: replay.history,
			confirmedFens: replay.fens
		};
	}
	function createHistoryReader() {
		let cachedData = null;
		let cachedSteps;
		let cachedPly;
		let cachedFen;
		let cachedSan;
		let cachedLength;
		let cachedResult;
		return (data, selectedStep) => {
			const steps = data.steps;
			if (cachedResult !== void 0 && data === cachedData && steps === cachedSteps && selectedStep.ply === cachedPly && selectedStep.fen === cachedFen && selectedStep.san === cachedSan && steps?.length === cachedLength) return cachedResult;
			cachedData = data;
			cachedSteps = steps;
			cachedPly = selectedStep.ply;
			cachedFen = selectedStep.fen;
			cachedSan = selectedStep.san;
			cachedLength = steps?.length;
			cachedResult = buildHistoryFor(data, selectedStep);
			return cachedResult;
		};
	}
	function moveDetails(request, variant = "standard") {
		const sourceFen = canonicalFen(request.fromFen, variant);
		const expectedFen = canonicalFen(request.expectedFen, variant);
		if (!sourceFen || !expectedFen) return null;
		const setup = parseFen(sourceFen);
		if (setup.isErr) return null;
		const rules = parseRules(variant);
		const position = rules ? setupPosition(rules, setup.value) : null;
		if (!position || position.isErr) {
			const match = /^([a-h][1-8])([a-h][1-8])([nbrq]?)$/.exec(request.uci);
			if (!match) return null;
			return {
				from: match[1],
				toCandidates: [match[2]],
				...match[3] ? { promotionRole: PROMOTION_ROLE[match[3]] } : {}
			};
		}
		const move = parseUci(request.uci);
		if (!move || !("from" in move) || !position.value.isLegal(move)) return null;
		const normalized = normalizeMove(position.value, move);
		const from = makeSquare(move.from);
		const toCandidates = [...new Set([makeSquare(move.to), makeSquare(normalized.to)])];
		position.value.play(move);
		if (canonicalFen(makeFen(position.value.toSetup()), variant) !== expectedFen) return null;
		const promotionRole = move.promotion ? PROMOTION_ROLE[move.promotion] : void 0;
		if (move.promotion && !promotionRole) return null;
		return {
			from,
			toCandidates,
			...promotionRole ? { promotionRole } : {}
		};
	}
	function wrapMethod(target, key, after) {
		const original = target[key];
		if (typeof original !== "function") return;
		try {
			target[key] = cloakFunction(original, function(orig, ...args) {
				const result = Reflect.apply(orig, this, args);
				queueMicrotask(after);
				return result;
			});
		} catch {}
	}
	function extractLichessIncrement(round, data) {
		try {
			const clockObj = round.clock ?? data?.clock;
			const inc = clockObj?.increment ?? clockObj?.inc;
			if (typeof inc === "number" && Number.isFinite(inc) && inc >= 0) return Math.round(inc >= 100 ? inc : inc * 1e3);
		} catch {}
		return null;
	}
	function extractLichessResult(data, statusId) {
		if (statusId < 25) return null;
		const winner = (data?.game)?.winner;
		if (winner === "white") return "1-0";
		if (winner === "black") return "0-1";
		return "1/2-1/2";
	}
	function createLichessAdapter(page = pageWindow) {
		const currentPage = page();
		const listeners = new Set();
		let round = null;
		let roundBoard = null;
		let lastRound = null;
		let lastGameId = null;
		let lastBoard = null;
		let identity = {};
		let previousFingerprint = "";
		const readHistory = createHistoryReader();
		let roundSeenAt = null;
		const uncapturedReason = () => {
			if (!currentPage.document.querySelector(".round__app")) return "Waiting for a Lichess game";
			roundSeenAt ??= Date.now();
			return Date.now() - roundSeenAt < ROUND_CAPTURE_GRACE_MS ? "Waiting for the Lichess round" : DEFAULT_BRIDGE_ERROR;
		};
		const capture = () => {
			if (!round) return {
				kind: "waiting",
				reason: uncapturedReason()
			};
			try {
				const data = round.data;
				const game = data?.game;
				const player = data?.player;
				if (!data || !game || !player) return {
					kind: "waiting",
					reason: "Waiting for Lichess game state"
				};
				if (typeof game.variant?.key !== "string" || !LICHESS_SUPPORTED_VARIANTS.has(game.variant.key)) return {
					kind: "ineligible",
					reason: "Lichess variant is not supported"
				};
				if (player.spectator === true) return {
					kind: "ineligible",
					reason: "Lichess player round is required"
				};
				if (typeof game.id !== "string" || !game.id) return {
					kind: "waiting",
					reason: "Waiting for Lichess game identity"
				};
				const statusId = game.status?.id;
				if (typeof statusId !== "number" || !Number.isFinite(statusId)) return {
					kind: "waiting",
					reason: "Waiting for Lichess game status"
				};
				if (statusId < 20) return {
					kind: "waiting",
					reason: "Lichess game has not started"
				};
				const board = currentPage.document.querySelector(".round__app .cg-wrap, .round__board .cg-wrap, .round .cg-wrap, .cg-wrap");
				if (!board || !isVisibleBoard(board)) return {
					kind: "waiting",
					reason: "Waiting for Lichess chessboard"
				};
				if (roundBoard && board !== roundBoard) return {
					kind: "waiting",
					reason: "Waiting for the Lichess round"
				};
				const playerColor = engineColor(player.color);
				const orientation = round.chessground?.state?.orientation;
				if (!playerColor || orientation !== "white" && orientation !== "black") return {
					kind: "ineligible",
					reason: "Lichess player color or board orientation is unavailable"
				};
				const replaying = round.replaying?.() === true;
				const phase = statusId >= 25 ? "finished" : replaying ? "replay" : "live";
				if (phase === "live" && round.isPlaying?.() !== true) return {
					kind: "ineligible",
					reason: "Lichess player round is required"
				};
				const selectedStep = stepFen(round, phase);
				if (!selectedStep) return {
					kind: "ineligible",
					reason: "Lichess accepted FEN is unavailable"
				};
				const variantKey = game.variant?.key ?? "standard";
				const history = readHistory(data, selectedStep);
				const fen = canonicalFen(selectedStep.fen, variantKey) ?? history?.fen ?? null;
				if (!fen) return {
					kind: "ineligible",
					reason: "Lichess accepted FEN is unavailable"
				};
				const sideToMove = fen.split(" ")[1];
				if (sideToMove !== "w" && sideToMove !== "b") return {
					kind: "ineligible",
					reason: "Lichess side to move is unavailable"
				};
				const gameId = game.id;
				if (round !== lastRound || gameId !== lastGameId || board !== lastBoard) {
					lastRound = round;
					lastGameId = gameId;
					lastBoard = board;
					roundBoard = board;
					identity = {};
				}
				const cgState = round.chessground?.state;
				const canMove = round.canMove?.() === true;
				const inputReady = phase === "live" && sideToMove === playerColor && canMove && cgState?.turnColor === lichessColor(playerColor) && cgState.movable?.color === lichessColor(playerColor) && !cgState.selected && !round.loading && !round.redirecting && !round.toSubmit;
				let remainingMs = null;
				let whiteRemainingMs = null;
				let blackRemainingMs = null;
				try {
					const clock = round.clock?.millisOf?.(lichessColor(playerColor));
					if (typeof clock === "number" && Number.isFinite(clock) && clock >= 0) remainingMs = clock;
					const wClock = round.clock?.millisOf?.("white");
					if (typeof wClock === "number" && Number.isFinite(wClock) && wClock >= 0) whiteRemainingMs = wClock;
					const bClock = round.clock?.millisOf?.("black");
					if (typeof bClock === "number" && Number.isFinite(bClock) && bClock >= 0) blackRemainingMs = bClock;
				} catch {}
				const incrementMs = remainingMs != null || whiteRemainingMs != null || blackRemainingMs != null ? extractLichessIncrement(round, data) ?? 0 : null;
				const result = extractLichessResult(data, statusId);
				return {
					kind: "game",
					snapshot: {
						identity,
						gameId,
						board,
						fen,
						playerColor,
						sideToMove,
						orientation,
						phase,
						inputReady,
						remainingMs,
						confirmationSource: "site-accepted",
						...incrementMs != null ? { incrementMs } : {},
						...result ? { result } : {},
						...whiteRemainingMs != null ? { whiteRemainingMs } : {},
						...blackRemainingMs != null ? { blackRemainingMs } : {},
						...history ? {
							history: history.history,
							confirmedFens: history.confirmedFens
						} : {},
						variant: variantKey
					}
				};
			} catch {
				return {
					kind: "waiting",
					reason: "Waiting for Lichess game state"
				};
			}
		};
		const fingerprint = (read) => read.kind === "game" ? JSON.stringify([
			read.snapshot.gameId,
			read.snapshot.fen,
			read.snapshot.playerColor,
			read.snapshot.orientation,
			read.snapshot.phase,
			read.snapshot.result,
			read.snapshot.inputReady,
			read.snapshot.history?.moves
		]) : JSON.stringify([read.kind, read.reason]);
		const notify = () => {
			const next = capture();
			const nextFingerprint = fingerprint(next);
			if (next.kind === "game" && lastNotifiedIdentity !== next.snapshot.identity) {
				lastNotifiedIdentity = next.snapshot.identity;
				previousFingerprint = "";
			}
			if (nextFingerprint === previousFingerprint) return;
			previousFingerprint = nextFingerprint;
			for (const listener of [...listeners]) try {
				listener();
			} catch (error) {
				console.error("Round listener failed.", error);
			}
		};
		let lastNotifiedIdentity = null;
		const instrumentRound = (controller) => {
			if (!controller || typeof controller !== "object") return;
			round = controller;
			roundBoard = null;
			const target = round;
			for (const method of [
				"jump",
				"flipNow",
				"reload"
			]) wrapMethod(target, method, notify);
			const handlers = round.socket?.handlers;
			if (handlers) for (const method of [
				"move",
				"drop",
				"endData",
				"reload"
			]) wrapMethod(handlers, method, notify);
			notify();
		};
		const bridgeInstalled = installLichessControllerBridge(currentPage, instrumentRound);
		return {
			id: "lichess",
			read: () => bridgeInstalled ? capture() : {
				kind: "ineligible",
				reason: "Lichess round hook is unavailable"
			},
			subscribe(listener) {
				listeners.add(listener);
				const current = capture();
				previousFingerprint = fingerprint(current);
				if (current.kind === "game") lastNotifiedIdentity = current.snapshot.identity;
				return () => listeners.delete(listener);
			},
			async submitMove(request) {
				const current = capture();
				const variant = current.kind === "game" ? current.snapshot.variant : "standard";
				if (request.signal.aborted || request.isCurrent() !== true || current.kind !== "game" || current.snapshot.identity !== request.identity || canonicalFen(current.snapshot.fen, variant) !== canonicalFen(request.fromFen, variant) || !current.snapshot.inputReady) return false;
				const controller = round;
				const cgState = controller?.chessground?.state;
				const pluginMove = controller?.pluginMove;
				if (!controller || !cgState || typeof pluginMove !== "function") return false;
				const detail = moveDetails(request, variant);
				if (!detail) return false;
				const destinations = cgState.movable?.dests?.get?.(detail.from);
				if (!destinations) return false;
				const legalDestinations = new Set(Array.from(destinations, String));
				const target = detail.toCandidates.find((candidate) => legalDestinations.has(candidate));
				if (!target) return false;
				if (request.signal.aborted || !request.isCurrent() || round !== controller) return false;
				try {
					request.onDispatch?.();
					pluginMove.call(controller, detail.from, target, detail.promotionRole, true);
					return true;
				} catch {
					return false;
				}
			},
			cancelInput() {}
		};
	}
	var activeSite;
	function selectSite(hostname, page) {
		if (hostname === "chess.com" || hostname === "www.chess.com") return createChesscomAdapter(page);
		if (hostname === "lichess.org" || hostname === "www.lichess.org") return createLichessAdapter(page);
		return null;
	}
	function getSite() {
		if (activeSite === void 0) {
			activeSite = selectSite(pageWindow().location.hostname);
			setActiveSite(activeSite);
		}
		return activeSite;
	}
	function readSite() {
		return getSite()?.read() ?? {
			kind: "ineligible",
			reason: "Unsupported site"
		};
	}
	function asUci(move) {
		if (typeof move === "string") return move;
		if (!move || typeof move !== "object") return null;
		const value = move;
		if (typeof value.uci === "string") return value.uci;
		if (typeof value.from === "string" && typeof value.to === "string") {
			const promotion = value.promo ?? value.promotion;
			return value.from + value.to + (typeof promotion === "string" ? promotion : "");
		}
		return null;
	}
	function sanOf(position, uci) {
		const move = parseUci(uci);
		if (!move || !position.isLegal(move)) return null;
		return String(makeSanAndPlay(position, move));
	}
	function uciToSan(fen, input, variant) {
		if (!input) return "";
		const uci = asUci(input);
		if (!uci || uci.length < 4) return typeof input === "string" ? input : "";
		const position = loadPosition(fen, variant, "standard");
		if (!position) return uci;
		return sanOf(position, uci) ?? uci;
	}
	function uciListToSan(fen, moves, variant) {
		const position = loadPosition(fen, variant, "standard");
		if (!position) return [...moves];
		return moves.map((uci) => {
			return sanOf(position.clone(), uci) ?? uci;
		});
	}
	function formatMove(fen, uci, variant) {
		const position = loadPosition(fen, variant, "standard");
		const moveNumber = position?.fullmoves ?? (Number.parseInt(fen.split(/\s+/)[5] ?? "", 10) || 1);
		const whiteToMove = position ? position.turn === "white" : fen.split(/\s+/)[1] === "w";
		const san = position ? sanOf(position.clone(), uci) ?? uci : uciToSan(fen, uci, variant);
		return whiteToMove ? `${moveNumber}. ${san}` : `${moveNumber}... ${san}`;
	}
	function uciSequenceToSan(fen, uciSequence, variant) {
		if (!uciSequence || uciSequence === "-") return uciSequence;
		const moves = uciSequence.trim().split(/\s+/).filter(Boolean);
		if (moves.length === 0) return uciSequence;
		const position = loadPosition(fen, variant, "standard");
		if (!position) return uciSequence;
		const pos = position.clone();
		let moveNum = pos.fullmoves;
		let isWhite = pos.turn === "white";
		const parts = [];
		for (let i = 0; i < moves.length; i++) {
			const uci = moves[i];
			const san = sanOf(pos, uci);
			if (!san) {
				parts.push(uci);
				break;
			}
			if (i === 0) parts.push(isWhite ? `${moveNum}. ${san}` : `${moveNum}... ${san}`);
			else if (isWhite) parts.push(`${moveNum}. ${san}`);
			else parts.push(san);
			if (!isWhite) moveNum++;
			isWhite = !isWhite;
		}
		return parts.join(" ");
	}
	var hostLayouts = new WeakMap();
	function applyLayout(state) {
		const parts = [`top: ${state.top};`, `right: ${state.right};`];
		if (state.left) parts.push(`left: ${state.left};`);
		if (state.hidden) parts.push("display: none;");
		const next = `:host { ${parts.join(" ")} }`;
		if (state.styleEl.textContent !== next) state.styleEl.textContent = next;
	}
	function registerHostLayout(host, styleEl, initial) {
		const top = initial?.top || "20px";
		const left = initial?.left || "";
		const state = {
			styleEl,
			top,
			left,
			right: left ? "auto" : "20px",
			hidden: Boolean(initial?.hidden)
		};
		hostLayouts.set(host, state);
		applyLayout(state);
	}
	function setHostPosition(host, left, top) {
		const state = hostLayouts.get(host);
		if (state) {
			if (state.left === left && state.top === top && state.right === "auto") return;
			state.left = left;
			state.top = top;
			state.right = "auto";
			applyLayout(state);
			return;
		}
		if (host.style.left !== left) host.style.left = left;
		if (host.style.top !== top) host.style.top = top;
		if (host.style.right !== "auto") host.style.right = "auto";
	}
	function setHostHidden(host, hidden) {
		const state = hostLayouts.get(host);
		if (state) {
			if (state.hidden === hidden) return;
			state.hidden = hidden;
			applyLayout(state);
			return;
		}
		const nextDisplay = hidden ? "none" : "";
		if (host.style.display !== nextDisplay) host.style.display = nextDisplay;
	}
	function getHostPosition(host) {
		if (!host) return null;
		const state = hostLayouts.get(host);
		if (state) return {
			top: state.top,
			left: state.left
		};
		return {
			top: host.style.top,
			left: host.style.left
		};
	}
	var panel_default = ":host{--ink:#1b1a17;--well:#151411;--wood:#252420;--wood-raised:#302e28;--line:#3b3932;--paper:#efe9dc;--muted:#a8a193;--brass:#d9a94f;--sage:#8fb996;--brick:#d8826b;--serif:\"Iowan Old Style\", \"Palatino Linotype\", Palatino, \"Book Antiqua\", Georgia, serif;--sans:system-ui, -apple-system, \"Segoe UI\", Roboto, \"Helvetica Neue\", Arial, sans-serif;--radius:14px;--radius-control:8px;--target:40px;--ease:cubic-bezier(.2, .7, .2, 1);all:initial;z-index:9999999;width:min(380px,100vw - 24px);color:var(--paper);--lightningcss-light: ;--lightningcss-dark:initial;color-scheme:dark;font:13px / 1.45 var(--sans);-webkit-font-smoothing:antialiased;position:fixed;inset:20px 20px auto auto}:host *,:host :before,:host :after{box-sizing:border-box}.panel button{font:inherit;color:inherit}.panel :is(button,input):focus-visible{outline:2px solid var(--brass);outline-offset:2px}.panel{border:1px solid var(--line);border-radius:var(--radius);background:var(--ink);overflow:hidden;box-shadow:0 16px 40px #0000006b}.panel-bar{cursor:grab;touch-action:none;-webkit-user-select:none;user-select:none;align-items:center;gap:10px;min-height:60px;padding:8px 8px 8px 12px;display:flex}.panel[data-state=open] .panel-bar{border-bottom:1px solid var(--line)}.panel.dragging .panel-bar{cursor:grabbing}.panel-mark{border-radius:var(--radius-control);background:var(--wood-raised);width:32px;height:32px;color:var(--brass);flex:none;place-items:center;display:grid}.panel-mark-icon{display:block}.panel-bar-text{flex-direction:column;flex:auto;gap:3px;min-width:0;display:flex;overflow:hidden}.panel-title{text-overflow:ellipsis;white-space:nowrap;letter-spacing:-.005em;min-width:0;font-size:14px;font-weight:600;overflow:hidden}.panel-status,.panel-summary{min-width:0;color:var(--muted);align-items:center;gap:7px;font-size:12px;display:flex}.panel-status-text{text-overflow:ellipsis;white-space:nowrap;overflow:hidden}.panel-summary b{color:var(--paper);font:600 17px / 1 var(--serif)}.panel-summary>span:last-child{color:var(--brass);font-variant-numeric:tabular-nums}.panel-dot{background:var(--muted);border-radius:50%;flex:none;width:7px;height:7px}.panel[data-tone=ready] .panel-dot{background:var(--sage)}.panel[data-tone=working] .panel-dot{background:var(--sage);animation:panel-pulse 1.6s var(--ease) infinite}.panel[data-tone=paused] .panel-dot{background:var(--brass)}.panel[data-tone=error] .panel-dot{background:var(--brick)}.panel[data-tone=error] .panel-status{color:var(--brick)}.panel[data-tone=paused] .panel-status{color:var(--brass)}@keyframes panel-pulse{0%,to{box-shadow:0 0 #8fb99680}50%{box-shadow:0 0 0 5px #8fb99600}}.panel-icon{width:var(--target);height:var(--target);border:1px solid var(--line);border-radius:var(--radius-control);background:var(--wood);cursor:pointer;flex:none;place-items:center;display:grid}.panel-icon:hover{background:var(--wood-raised)}.panel-help-toggle{width:28px;height:28px;color:var(--muted);transition:color .14s var(--ease), background .14s var(--ease);background:0 0;border:0}.panel-help-toggle:hover{background:var(--wood-raised);color:var(--paper)}.panel-help-toggle.is-active{color:var(--brass);background:color-mix(in oklab, var(--brass) 14%, transparent)}.panel-chevron{transition:transform .18s var(--ease)}.panel[data-state=collapsed] .panel-chevron{transform:rotate(180deg)}.panel-enable{min-height:var(--target);border:1px solid var(--line);background:var(--wood);cursor:pointer;border-radius:999px;flex:none;align-items:center;gap:8px;padding:0 10px 0 12px;font-size:12px;font-weight:500;display:inline-flex}.panel-enable:hover{background:var(--wood-raised)}.panel-enable-state{min-width:18px;color:var(--muted);font-variant-numeric:tabular-nums}.panel-enable[aria-pressed=true]{border-color:color-mix(in oklab, var(--brass) 55%, var(--line))}.panel-enable[aria-pressed=true] .panel-enable-state{color:var(--brass)}.panel-enable-wide{border-radius:var(--radius-control);justify-content:space-between;width:100%;padding:0 12px;font-size:13px}.panel-enable-action{align-items:center;gap:8px;display:inline-flex}.panel-quick-enable{border:1px solid var(--line);background:var(--wood);min-height:32px;color:var(--muted);cursor:pointer;transition:background .14s var(--ease), border-color .14s var(--ease), color .14s var(--ease);border-radius:999px;flex:none;align-items:center;gap:6px;padding:0 6px 0 8px;font-size:11px;font-weight:500;display:inline-flex}.panel-quick-enable:hover{background:var(--wood-raised);color:var(--paper)}.panel-quick-state{min-width:16px;color:var(--muted);font-variant-numeric:tabular-nums;font-weight:600}.panel-quick-enable[aria-pressed=true]{border-color:color-mix(in oklab, var(--brass) 55%, var(--line));color:var(--brass)}.panel-quick-enable[aria-pressed=true] .panel-quick-state{color:var(--brass)}.panel-switch{flex:none;align-items:center;width:34px;height:20px;display:inline-flex;position:relative}.panel-switch-input{z-index:1;cursor:pointer;opacity:0;width:100%;height:100%;margin:0;position:absolute;inset:0}.panel-switch-track{background:var(--line);transition:background .16s var(--ease);border-radius:999px;position:absolute;inset:0}.panel-switch-knob{background:var(--muted);pointer-events:none;width:14px;height:14px;transition:transform .16s var(--ease), background .16s var(--ease);border-radius:50%;position:absolute;top:3px;left:3px}.panel-enable .panel-switch-knob,.panel-quick-enable .panel-switch-knob{background:var(--paper)}.panel-switch-input:checked~.panel-switch-track{background:var(--sage)}.panel-enable[aria-pressed=true] .panel-switch-track,.panel-quick-enable[aria-pressed=true] .panel-switch-track,.panel-toggle-enable .panel-switch-input:checked~.panel-switch-track{background:var(--brass)}.panel-switch-input:checked~.panel-switch-knob,.panel-enable[aria-pressed=true] .panel-switch-knob,.panel-quick-enable[aria-pressed=true] .panel-switch-knob{background:var(--ink);transform:translate(14px)}.panel-body{overscroll-behavior:contain;scrollbar-color:var(--line) transparent;scrollbar-width:thin;max-height:min(76vh,680px);animation:panel-rise .18s var(--ease);overflow:auto}@keyframes panel-rise{0%{opacity:0;transform:translateY(-4px)}}.panel-guide{overscroll-behavior:contain;scrollbar-color:var(--line) transparent;scrollbar-width:thin;max-height:min(76vh,680px);animation:panel-rise .18s var(--ease);flex-direction:column;gap:14px;padding:14px 16px 16px;display:flex;overflow-y:auto}.panel-guide-head{border-bottom:1px solid var(--line);justify-content:space-between;align-items:center;padding-bottom:10px;display:flex}.panel-guide-title{color:var(--paper);align-items:center;gap:8px;font-size:13px;font-weight:600;display:flex}.panel-guide-title svg{color:var(--brass)}.panel-guide-section{flex-direction:column;gap:8px;display:flex}.panel-guide-heading{color:var(--brass);letter-spacing:.06em;text-transform:uppercase;font-size:11px;font-weight:700}.panel-guide-item{border:1px solid var(--line);border-radius:var(--radius-control);background:var(--wood);padding:8px 10px;font-size:12px;line-height:1.45}.panel-guide-item strong{color:var(--paper);margin-bottom:3px;font-weight:600;display:block}.panel-guide-item p{color:var(--muted);margin:0}.panel-hero{padding:14px 16px}.panel-move-row{justify-content:space-between;align-items:baseline;gap:12px;display:flex}.panel-move{overflow-wrap:anywhere;color:var(--paper);font:600 36px / 1.05 var(--serif);letter-spacing:.01em}.panel-score{color:var(--brass);font-variant-numeric:tabular-nums;font-size:18px;font-weight:600}.panel-line{color:var(--muted);font-variant-numeric:tabular-nums;text-overflow:ellipsis;white-space:nowrap;margin:6px 0 0;font-size:12px;overflow:hidden}.panel-multipv-list{border-top:1px dashed var(--line);flex-direction:column;gap:4px;margin-top:10px;padding-top:8px;display:flex}.panel-multipv-row{background:var(--well);font-variant-numeric:tabular-nums;text-align:left;border:0;border-radius:4px;grid-template-columns:24px 44px 50px 1fr;align-items:center;gap:6px;width:100%;padding:3px 6px;font-size:11px;display:grid}.panel-multipv-row.is-clickable{cursor:pointer;transition:background .14s,filter .14s}.panel-multipv-row.is-clickable:hover{background:var(--wood-raised)}.panel-move-meta{align-items:center;gap:8px;display:inline-flex}.panel-play-btn{border:1px solid var(--brass);color:var(--brass);cursor:pointer;background:0 0;border-radius:999px;padding:3px 10px;font-size:11px;font-weight:600;transition:background .14s,color .14s}.panel-play-btn:hover{background:var(--brass);color:var(--ink)}.panel-multipv-row[data-rank=\"1\"]{border-left:2px solid var(--sage)}.panel-multipv-row[data-rank=\"2\"]{border-left:2px solid #50b4ff}.panel-multipv-row[data-rank=\"3\"]{border-left:2px solid #ffb432}.panel-multipv-badge{color:var(--muted);font-weight:600}.panel-multipv-move{color:var(--paper);font-weight:600;font-family:var(--serif)}.panel-multipv-eval{color:var(--brass);font-weight:500}.panel-multipv-pv{color:var(--muted);text-overflow:ellipsis;white-space:nowrap;overflow:hidden}.panel-trend{flex-direction:column;gap:6px;margin-top:12px;display:flex}.panel-trend-head{justify-content:space-between;align-items:baseline;padding:0 2px;font-size:11px;display:flex}.panel-trend-label-wrap{align-items:baseline;gap:6px;display:flex}.panel-trend-title{color:var(--muted);text-transform:uppercase;letter-spacing:.05em;font-size:11px;font-weight:600}.panel-trend-subtitle{color:color-mix(in srgb, var(--muted) 65%, transparent);font-variant-numeric:tabular-nums;font-size:10px;font-weight:400}.panel-trend-val{color:var(--brass);font-variant-numeric:tabular-nums;font-size:12px;font-weight:700}.panel-trend-val[data-tone=sage]{color:var(--sage)}.panel-trend-val[data-tone=brick]{color:var(--brick)}.panel-trend-box{border-radius:var(--radius-control);background:var(--well);border:1px solid var(--line);padding:6px 8px;overflow:hidden}.panel-trend-svg{width:100%;height:56px;display:block;overflow:visible}.panel-trend-axis-text{font-size:8.5px;font-weight:500;font-family:var(--sans);fill:var(--muted);opacity:.7}.panel-notice{border-radius:var(--radius-control);background:var(--wood);box-shadow:inset 0 0 0 1px var(--line);grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:12px;margin-top:12px;padding:10px 12px;font-size:12px;display:grid}.panel-notice p{margin:0}.panel-notice[data-kind=retry]{box-shadow:inset 0 0 0 1px color-mix(in oklab, var(--brick) 60%, transparent)}.panel-notice[data-kind=resume]{box-shadow:inset 0 0 0 1px color-mix(in oklab, var(--brass) 60%, transparent)}.panel-button{min-height:var(--target);border:1px solid var(--brass);border-radius:var(--radius-control);background:var(--brass);color:var(--ink);white-space:nowrap;cursor:pointer;padding:0 14px;font-size:13px;font-weight:600}.panel-button:hover{filter:brightness(1.06)}.panel-button:disabled{opacity:.45;cursor:not-allowed;filter:none}.panel-settings{border-top:1px solid var(--line);gap:2px;padding:12px 16px 16px;display:grid}.panel-toggles{margin-top:6px;display:grid}.panel-toggle{cursor:pointer;justify-content:space-between;align-items:center;gap:12px;min-height:44px;display:flex}.panel-toggle-enable-label{color:var(--paper);letter-spacing:.01em;font-size:13px;font-weight:700}.panel-section-divider{background:var(--line);border:none;height:1px;margin:10px 0}.panel-note{color:var(--muted);margin:4px 0 0;font-size:12px}.panel-field{gap:6px;padding:8px 0 4px;display:grid}.panel-field-head{justify-content:space-between;align-items:baseline;gap:10px;display:flex}.panel-field-head output{font-variant-numeric:tabular-nums;font-weight:600}.panel-field-label{color:var(--muted);font-size:12px}.panel-field-hint{color:var(--muted);margin-top:2px;font-size:11px;line-height:1.35;display:block}.panel-range{appearance:none;cursor:pointer;width:100%;height:28px;accent-color:var(--brass);background:0 0;margin:0;display:block}.panel-range::-webkit-slider-runnable-track{background:var(--line);border-radius:999px;height:4px}.panel-range::-moz-range-track{background:var(--line);border-radius:999px;height:4px}.panel-range::-webkit-slider-thumb{appearance:none;border:2px solid var(--ink);background:var(--brass);border-radius:50%;width:20px;height:20px;margin-top:-8px}.panel-range::-moz-range-thumb{border:2px solid var(--ink);background:var(--brass);border-radius:50%;width:20px;height:20px}.panel-segmented{border-radius:var(--radius-control);background:var(--wood);grid-auto-columns:1fr;grid-auto-flow:column;gap:4px;padding:4px;display:grid}.panel-segment{min-height:var(--target);color:var(--muted);cursor:pointer;background:0 0;border:0;border-radius:6px;font-weight:500}.panel-segment[aria-pressed=true]{background:var(--wood-raised);box-shadow:inset 0 0 0 1px var(--line);color:var(--paper)}.panel-timing-row{justify-content:space-between;align-items:center;gap:12px;padding:8px 0 4px;display:flex}.panel-timing-label{color:var(--paper);font-size:13px;font-weight:500}.panel-timing-segmented{border-radius:var(--radius-control);background:var(--wood);border:1px solid var(--line);grid-auto-columns:minmax(78px,1fr);grid-auto-flow:column;gap:3px;padding:3px;display:inline-grid}.panel-timing-segment{min-height:28px;color:var(--muted);transition:background .14s var(--ease), color .14s var(--ease);border-radius:6px;justify-content:center;align-items:center;gap:6px;padding:0 10px;font-size:11px;font-weight:500;display:inline-flex}.panel-timing-segment svg{width:13px;height:13px;color:var(--muted);transition:color .14s var(--ease);flex-shrink:0;display:block}.panel-timing-segment:hover,.panel-timing-segment:hover svg{color:var(--paper)}.panel-timing-segment[aria-pressed=true]{background:var(--wood-raised);box-shadow:inset 0 0 0 1px var(--line);color:var(--paper)}.panel-timing-segment[aria-pressed=true] svg{color:var(--brass)}.panel-opening-style-section{gap:6px;padding:2px 0 4px;display:grid}.panel-opening-style-picker{grid-auto-columns:1fr;grid-auto-flow:column}.panel-opening-style-picker .panel-segment{min-height:34px;transition:background .14s var(--ease), color .14s var(--ease);justify-content:center;align-items:center;padding:0;display:flex}.panel-opening-style-picker .panel-segment svg{color:var(--muted);transition:color .14s var(--ease), transform .14s var(--ease);display:block}.panel-opening-style-picker .panel-segment:hover svg{color:var(--paper);transform:scale(1.08)}.panel-opening-style-picker .panel-segment[aria-pressed=true] svg{color:var(--brass);transform:scale(1.05)}.panel-activity{border-top:1px solid var(--line);background:var(--well)}.panel-activity-head{justify-content:space-between;align-items:center;gap:8px;min-height:44px;padding:0 8px 0 16px;display:flex}.panel-disclosure{min-height:var(--target);cursor:pointer;background:0 0;border:0;align-items:center;gap:8px;padding:0;font-size:13px;font-weight:600;display:inline-flex}.panel-count{background:var(--wood-raised);min-width:24px;color:var(--muted);font-variant-numeric:tabular-nums;text-align:center;border-radius:999px;padding:2px 6px;font-size:11px}.panel-activity-actions{gap:4px;display:flex}.panel-icon-btn{border-radius:var(--radius-control);width:32px;height:32px;color:var(--muted);cursor:pointer;transition:background .14s var(--ease), color .14s var(--ease);background:0 0;border:0;justify-content:center;align-items:center;display:inline-flex}.panel-icon-btn:hover{background:var(--wood-raised);color:var(--paper)}.panel-icon-btn.is-success{color:var(--sage)}.panel-log{overscroll-behavior:contain;scrollbar-color:var(--line) transparent;scrollbar-width:thin;gap:6px;min-height:80px;max-height:240px;padding:2px 16px 14px;display:grid;overflow:auto}.panel-log:focus-visible{outline:2px solid var(--brass);outline-offset:2px}.panel-log-empty{color:var(--muted);margin:0;font-size:12px}.panel-report{border-bottom:1px solid var(--line);flex-direction:column;gap:10px;padding:12px 16px;display:flex}.panel-report-head{justify-content:space-between;align-items:center;gap:8px;display:flex}.panel-report-title{color:var(--paper);letter-spacing:.01em;font-size:12px;font-weight:600}.panel-report-engine-segmented{flex:none;width:auto}.panel-report-engine-btn{white-space:nowrap;min-height:22px;padding:2px 8px;font-size:11px}.panel-report-engine-btn:disabled{opacity:.45;cursor:not-allowed}.panel-report-error{color:var(--brick);margin:0;font-size:11px;line-height:1.4}.panel-report-row{align-items:center;gap:8px;margin-top:6px;display:flex}.panel-report-stepper{min-height:var(--target);border:1px solid var(--line);border-radius:var(--radius-control);background:var(--wood);flex:none;align-items:center;display:inline-flex;overflow:hidden}.panel-report-step-btn{width:32px;min-height:var(--target);color:var(--paper);cursor:pointer;background:0 0;border:none;justify-content:center;align-items:center;padding:0;font-size:15px;font-weight:600;transition:background .15s;display:inline-flex}.panel-report-step-btn:disabled{opacity:.35;cursor:not-allowed}.panel-report-step-btn:hover:not(:disabled){background:var(--wood-raised)}.panel-report-depth-val{min-width:26px;color:var(--paper);font-variant-numeric:tabular-nums;text-align:center;-webkit-user-select:none;user-select:none;padding:0 2px;font-size:13px;font-weight:600}.panel-report-action-btn{min-height:var(--target);border:1px solid var(--brass);border-radius:var(--radius-control);background:var(--brass);color:var(--ink);cursor:pointer;white-space:nowrap;flex:auto;justify-content:center;align-items:center;gap:6px;padding:0 14px;font-size:13px;font-weight:600;transition:filter .15s;display:inline-flex}.panel-report-action-btn:disabled{opacity:.45;cursor:not-allowed;filter:none}.panel-report-action-btn:hover:not(:disabled){filter:brightness(1.06)}.panel-report-cancel-btn{min-height:var(--target);border:1px solid var(--brick);border-radius:var(--radius-control);background:var(--brick);color:#fff;cursor:pointer;justify-content:center;align-items:center;padding:0 12px;font-size:13px;font-weight:600;transition:filter .15s;display:inline-flex}.panel-report-cancel-btn:hover{filter:brightness(1.1)}.panel-report-external-btn{border:1px solid var(--line);border-radius:var(--radius-control);background:var(--wood);width:100%;min-height:30px;color:var(--paper);cursor:pointer;justify-content:space-between;align-items:center;gap:8px;padding:0 10px;font-size:11px;font-weight:500;transition:border-color .15s,background .15s;display:inline-flex}.panel-report-external-btn:disabled{opacity:.45;cursor:not-allowed}.panel-report-external-btn:hover:not(:disabled){border-color:var(--brass);background:var(--wood-raised)}.panel-report-player{border:1px solid var(--line);border-radius:var(--radius-control);background:var(--wood);flex-direction:column;gap:7px;padding:9px 10px;display:flex}.panel-report-name{color:var(--paper);font-size:12px;font-weight:600}.panel-report-accuracy{font-variant-numeric:tabular-nums;font-size:17px;font-weight:600}.panel-report-accuracy[data-tone=high]{color:var(--sage)}.panel-report-accuracy[data-tone=mid]{color:var(--brass)}.panel-report-accuracy[data-tone=low]{color:var(--brick)}.panel-report-stats{grid-template-columns:1fr 1fr;gap:5px 10px;margin:0;display:grid}.panel-report-stat{align-items:baseline;gap:5px;min-width:0;display:flex}.panel-report-stat dt{font-variant-numeric:tabular-nums;font-size:13px;font-weight:600}.panel-report-stat dd{color:var(--muted);text-overflow:ellipsis;white-space:nowrap;margin:0;font-size:11px;overflow:hidden}.panel-report-stat[data-kind=inaccuracy] dt{color:#7fc4d8}.panel-report-stat[data-kind=mistake] dt{color:var(--brass)}.panel-report-stat[data-kind=blunder] dt{color:var(--brick)}.panel-report-stat[data-kind=acpl] dt{color:var(--muted)}.panel-report-status{color:var(--muted);margin:0;font-size:11px}.panel-report-status-quiet{color:color-mix(in srgb, var(--muted) 80%, transparent);font-size:10px;line-height:1.4}.panel-scoresheet{font-variant-numeric:tabular-nums;flex-direction:column;width:100%;margin-bottom:6px;display:flex}.panel-scoresheet-row{transition:background .12s var(--ease);grid-template-columns:20px minmax(0,1fr) minmax(0,1fr) 62px 62px;align-items:center;gap:4px;padding:5px 6px;font-size:12px;display:grid}.panel-scoresheet-row[data-stripe=even]{background:color-mix(in srgb, var(--paper) 5%, transparent)}.panel-scoresheet-row:hover{background:var(--wood-raised)}.panel-scoresheet-num{color:var(--muted);text-align:right;font-size:11px;font-weight:600}.panel-scoresheet-move{color:var(--paper);text-overflow:ellipsis;white-space:nowrap;font-size:13px;font-weight:600;line-height:1.3;overflow:hidden}.panel-scoresheet-move[data-active]{background:var(--wood-raised);border-radius:3px;padding:1px 5px}.panel-scoresheet-time{justify-content:flex-end;align-items:center;gap:5px;min-width:0;display:flex}.panel-scoresheet-bar{background:var(--line);border-radius:3px;flex:none;width:26px;height:5px;overflow:hidden}.panel-scoresheet-bar:after{width:var(--fill);background:var(--brass);content:\"\";border-radius:3px;height:100%;display:block}.panel-scoresheet-time-label{color:var(--muted);font-size:10px}.panel-log-entry{overflow-wrap:anywhere;grid-template-columns:44px minmax(0,1fr);gap:8px;margin:0;font-size:12px;line-height:1.45;display:grid}.panel-log-entry time{color:var(--muted);font-variant-numeric:tabular-nums}.log-text-info{color:var(--paper)}.log-text-status{color:var(--muted)}.log-text-move{color:var(--sage)}.log-text-warn{color:var(--brass)}.log-text-error{color:var(--brick)}@media (pointer:coarse){:host{--target:48px}.panel-range::-webkit-slider-runnable-track{height:6px}.panel-range::-webkit-slider-thumb{width:28px;height:28px;margin-top:-11px}.panel-range::-moz-range-thumb{width:28px;height:28px}.panel-icon-btn{width:44px;height:44px}}@media (width<=560px){:host{width:100%;inset:auto 0 0!important}.panel{padding-bottom:env(safe-area-inset-bottom,0px);border-bottom:0;border-left:0;border-right:0;border-radius:16px 16px 0 0;box-shadow:0 -10px 30px #0000005c}.panel-bar{cursor:default;touch-action:manipulation;gap:8px;padding:8px 8px 8px 10px}.panel-bar .panel-icon{width:32px;height:32px}.panel-body,.panel-guide{-webkit-overflow-scrolling:touch;max-height:min(70vh,580px)}.panel-log{-webkit-overflow-scrolling:touch;max-height:180px}}@media (width<=380px){.panel-title{font-size:13px}.panel-quick-enable{gap:4px;padding:0 4px 0 6px}.panel-notice{grid-template-columns:1fr;gap:8px}}@media (prefers-reduced-motion:reduce){.panel *,.panel :before,.panel :after{transition-duration:1ms!important;animation-duration:1ms!important;animation-iteration-count:1!important}}";
	var MAX_COMPRESSED_TOKEN_CHARS = 16384;
	function toBase64Url(bytes) {
		let binary = "";
		const chunk = 32768;
		for (let i = 0; i < bytes.length; i += chunk) binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
		return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
	}
	async function compressDeflateRaw(text) {
		if (typeof CompressionStream === "undefined") return null;
		try {
			const encoded = new TextEncoder().encode(text);
			const copy = new Uint8Array(new ArrayBuffer(encoded.byteLength));
			copy.set(encoded);
			const stream = new CompressionStream("deflate-raw");
			const writer = stream.writable.getWriter();
			const reader = stream.readable.getReader();
			const chunks = [];
			const writeDone = writer.write(copy).then(() => writer.close()).catch(() => null);
			let total = 0;
			for (;;) {
				const { done, value } = await reader.read();
				if (done) break;
				total += value.byteLength;
				chunks.push(value);
			}
			await writeDone;
			const merged = new Uint8Array(total);
			let offset = 0;
			for (const part of chunks) {
				merged.set(part, offset);
				offset += part.byteLength;
			}
			const token = toBase64Url(merged);
			return token.length > 0 && token.length <= MAX_COMPRESSED_TOKEN_CHARS ? token : null;
		} catch {
			return null;
		}
	}
	async function buildExternalReviewUrl(pgn, options = {}) {
		const trimmed = pgn.trim();
		if (!trimmed) throw new Error("Cannot build an external review URL from an empty PGN.");
		const base = options.baseUrl ?? "https://quantavil.github.io/chess-review/";
		const normalizedBase = base.endsWith("/") ? base : `${base}/`;
		const params = new URLSearchParams();
		const compressed = await compressDeflateRaw(trimmed);
		if (compressed) params.set("z", compressed);
		else params.set("pgn", trimmed);
		if (options.side) params.set("u", options.side);
		return `${normalizedBase}#/import?${params.toString()}`;
	}
	var f = Symbol.for("pv");
	var o = 0;
	Array.isArray;
	function a(t, e, n, u, a, i) {
		e || (e = {});
		var c, l, p = e;
		if ("ref" in p && "function" != typeof t) for (l in p = {}, e) "ref" == l ? c = e[l] : p[l] = e[l];
		var s = {
			type: t,
			props: p,
			key: n,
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
		return (a || i) && (s.__source = a, s.__self = i), n$1.vnode && n$1.vnode(s), s;
	}
	function formatTrendValue(value) {
		const text = value.toFixed(1);
		if (value > 0) return `+${text}`;
		return text === "-0.0" ? "0.0" : text;
	}
	function EvalTrendGraph({ history }) {
		if (!history || history.length === 0) return null;
		const width = 280;
		const height = 56;
		const startX = 26;
		const zeroY = height / 2;
		const maxEval = 10;
		const usableHalf = 22;
		const coords = history.map((val, idx) => {
			return {
				x: history.length === 1 ? 152 : startX + idx / (history.length - 1) * 252,
				y: zeroY - Math.max(-10, Math.min(maxEval, val)) / maxEval * usableHalf
			};
		});
		const pathD = coords.length > 1 ? coords.reduce((acc, pt, i) => `${acc} ${i === 0 ? "M" : "L"} ${pt.x.toFixed(1)},${pt.y.toFixed(1)}`, "") : "";
		const lastX = coords[coords.length - 1].x.toFixed(1);
		const firstX = coords[0].x.toFixed(1);
		const areaD = pathD ? `${pathD} L ${lastX},${zeroY} L ${firstX},${zeroY} Z` : "";
		const latest = coords[coords.length - 1];
		const latestVal = history[history.length - 1];
		const latestFormatted = formatTrendValue(latestVal);
		const valTone = latestVal > .3 ? "sage" : latestVal < -.3 ? "brick" : "brass";
		return a("div", {
			class: "panel-trend",
			children: [a("div", {
				class: "panel-trend-head",
				children: [a("div", {
					class: "panel-trend-label-wrap",
					children: [a("span", {
						class: "panel-trend-title",
						children: "Eval Trend"
					}), a("span", {
						class: "panel-trend-subtitle",
						children: [history.length, history.length === 1 ? " turn" : " turns"]
					})]
				}), a("span", {
					class: "panel-trend-val",
					"data-tone": valTone,
					children: latestFormatted
				})]
			}), a("div", {
				class: "panel-trend-box",
				children: a("svg", {
					class: "panel-trend-svg",
					viewBox: `0 0 ${width} ${height}`,
					preserveAspectRatio: "none",
					"aria-hidden": "true",
					children: [
						a("defs", { children: a("linearGradient", {
							id: "scb-eval-fill",
							x1: "0",
							y1: "0",
							x2: "0",
							y2: "1",
							children: [
								a("stop", {
									offset: "0%",
									"stop-color": "var(--sage)",
									"stop-opacity": "0.22"
								}),
								a("stop", {
									offset: "50%",
									"stop-color": "var(--brass)",
									"stop-opacity": "0.08"
								}),
								a("stop", {
									offset: "100%",
									"stop-color": "var(--brick)",
									"stop-opacity": "0.22"
								})
							]
						}) }),
						a("text", {
							x: "21",
							y: "10",
							"text-anchor": "end",
							class: "panel-trend-axis-text",
							children: "+10"
						}),
						a("text", {
							x: "21",
							y: 31,
							"text-anchor": "end",
							class: "panel-trend-axis-text",
							children: "0"
						}),
						a("text", {
							x: "21",
							y: "52",
							"text-anchor": "end",
							class: "panel-trend-axis-text",
							children: "-10"
						}),
						a("line", {
							x1: startX,
							y1: zeroY,
							x2: 278,
							y2: zeroY,
							stroke: "var(--muted)",
							"stroke-dasharray": "3 3",
							"stroke-width": "1",
							"stroke-opacity": "0.6"
						}),
						areaD && a("path", {
							d: areaD,
							fill: "url(#scb-eval-fill)"
						}),
						pathD && a("path", {
							d: pathD,
							fill: "none",
							stroke: "var(--brass)",
							"stroke-width": "1.75",
							"stroke-linejoin": "round"
						}),
						a("circle", {
							cx: latest.x,
							cy: latest.y,
							r: "4",
							fill: "none",
							stroke: "var(--brass)",
							"stroke-width": "1.2",
							"stroke-opacity": "0.6"
						}),
						a("circle", {
							cx: latest.x,
							cy: latest.y,
							r: "2.2",
							fill: "var(--brass)"
						})
					]
				})
			})]
		});
	}
	function percent(value) {
		if (value == null) return "—";
		return `${Math.round(value)}%`;
	}
	function stepReportDepth(depth, direction) {
		return Math.min(26, Math.max(10, depth + direction));
	}
	function atDepthLimit(depth, direction) {
		return direction < 0 ? depth <= 10 : depth >= 26;
	}
	function accuracyTone(value) {
		if (value == null) return "none";
		if (value >= 90) return "high";
		if (value >= 75) return "mid";
		return "low";
	}
	function ReportPlayer({ label, report }) {
		const accuracy = report.moveCount > 0 ? report.accuracy : null;
		return a("div", {
			class: "panel-report-player",
			children: [a("div", {
				class: "panel-report-head",
				children: [a("span", {
					class: "panel-report-name",
					children: label
				}), a("span", {
					class: "panel-report-accuracy",
					"data-tone": accuracyTone(accuracy),
					children: percent(accuracy)
				})]
			}), a("dl", {
				class: "panel-report-stats",
				children: [
					a("div", {
						class: "panel-report-stat",
						"data-kind": "inaccuracy",
						children: [a("dt", { children: report.inaccuracy }), a("dd", { children: "Inaccuracies" })]
					}),
					a("div", {
						class: "panel-report-stat",
						"data-kind": "mistake",
						children: [a("dt", { children: report.mistake }), a("dd", { children: "Mistakes" })]
					}),
					a("div", {
						class: "panel-report-stat",
						"data-kind": "blunder",
						children: [a("dt", { children: report.blunder }), a("dd", { children: "Blunders" })]
					}),
					a("div", {
						class: "panel-report-stat",
						"data-kind": "acpl",
						children: [a("dt", { children: accuracy == null ? "—" : report.acpl.toFixed(0) }), a("dd", { children: "Avg centipawn loss" })]
					})
				]
			})]
		});
	}
	var REPORT_ENGINE_SHORT = {
		stockfish: "SF 19",
		julia: "Julia 1.1"
	};
	function GameReportPanel({ reportDepth, reportEngine = "stockfish", onDepthChange, onEngineChange, onGenerate, onCancel, onOpenExternal, canGenerate }) {
		const progress = gameReportSignal.value;
		const movesCount = gameHistoryTracker.getMoves().length;
		const decDepth = () => onDepthChange(stepReportDepth(reportDepth, -1));
		const incDepth = () => onDepthChange(stepReportDepth(reportDepth, 1));
		const atMinDepth = atDepthLimit(reportDepth, -1);
		const atMaxDepth = atDepthLimit(reportDepth, 1);
		return a("section", {
			class: "panel-report",
			"aria-label": "Game report",
			children: [
				a("div", {
					class: "panel-report-head",
					children: [a("span", {
						class: "panel-report-title",
						children: "Game report"
					}), a("div", {
						class: "panel-segmented panel-report-engine-segmented",
						title: `Local engine estimate (${engineDisplayName(reportEngine)})`,
						children: ENGINE_KINDS.map((kind) => a("button", {
							type: "button",
							class: "panel-segment panel-report-engine-btn",
							disabled: progress.running,
							"aria-pressed": reportEngine === kind,
							"aria-label": `Use ${engineDisplayName(kind)} for game report`,
							title: `Run game report with ${engineDisplayName(kind)}`,
							onClick: () => onEngineChange?.(kind),
							children: REPORT_ENGINE_SHORT[kind]
						}, kind))
					})]
				}),
				a("div", {
					class: "panel-report-row",
					children: [
						a("div", {
							class: "panel-report-stepper",
							title: `Search depth per move: ${reportDepth}`,
							children: [
								a("button", {
									type: "button",
									class: "panel-report-step-btn",
									disabled: atMinDepth || progress.running,
									"aria-label": "Decrease depth",
									onClick: decDepth,
									children: "−"
								}),
								a("span", {
									class: "panel-report-depth-val",
									children: reportDepth
								}),
								a("button", {
									type: "button",
									class: "panel-report-step-btn",
									disabled: atMaxDepth || progress.running,
									"aria-label": "Increase depth",
									onClick: incDepth,
									children: "+"
								})
							]
						}),
						a("button", {
							type: "button",
							class: "panel-report-action-btn",
							disabled: !canGenerate || movesCount === 0 || progress.running,
							onClick: onGenerate,
							children: progress.running ? `Analyzing ${progress.analyzed}/${progress.total}…` : progress.done ? "Regenerate report" : "Generate report"
						}),
						progress.running && a("button", {
							type: "button",
							class: "panel-report-cancel-btn",
							title: "Cancel analysis",
							"aria-label": "Cancel analysis",
							onClick: onCancel,
							children: "✕"
						})
					]
				}),
				onOpenExternal && a("button", {
					type: "button",
					class: "panel-report-external-btn",
					disabled: movesCount === 0,
					title: "Open interactive move-by-move review (Brilliant/Blunder badges, eval chart, puzzles) in a new tab",
					onClick: onOpenExternal,
					children: [a("span", { children: "Open interactive review" }), a("span", {
						"aria-hidden": "true",
						children: "↗"
					})]
				}),
				progress.error && a("p", {
					class: "panel-report-error",
					role: "alert",
					children: progress.error
				}),
				progress.report && a($, { children: [a(ReportPlayer, {
					label: "White",
					report: progress.report.white
				}), a(ReportPlayer, {
					label: "Black",
					report: progress.report.black
				})] })
			]
		});
	}
	function MoveTime({ ms, max }) {
		if (ms == null) return a("span", { class: "panel-scoresheet-time" });
		const fill = max > 0 ? Math.max(6, Math.min(100, Math.round(ms / max * 100))) : 6;
		return a("span", {
			class: "panel-scoresheet-time",
			title: `${(ms / 1e3).toFixed(1)}s`,
			children: [a("span", {
				class: "panel-scoresheet-bar",
				style: { "--fill": `${fill}%` },
				"aria-hidden": "true"
			}), a("span", {
				class: "panel-scoresheet-time-label",
				children: [(ms / 1e3).toFixed(1), "s"]
			})]
		});
	}
	function MoveScoresheet({ pairs }) {
		const max = pairs.reduce((peak, pair) => Math.max(peak, pair.white?.elapsedMs ?? 0, pair.black?.elapsedMs ?? 0), 0);
		const lastNumber = pairs.at(-1)?.moveNumber ?? -1;
		return a("div", {
			class: "panel-scoresheet",
			children: pairs.map((pair) => {
				const isLastPair = pair.moveNumber === lastNumber;
				const whiteActive = isLastPair && pair.black == null;
				const blackActive = isLastPair && pair.black != null;
				return a("div", {
					class: "panel-scoresheet-row",
					"data-stripe": pair.moveNumber % 2 === 0 ? "even" : "odd",
					children: [
						a("span", {
							class: "panel-scoresheet-num",
							children: [pair.moveNumber, "."]
						}),
						a("span", {
							class: "panel-scoresheet-move",
							"data-turn": "w",
							"data-active": whiteActive || void 0,
							children: pair.white?.san ?? ""
						}),
						a("span", {
							class: "panel-scoresheet-move",
							"data-turn": "b",
							"data-active": blackActive || void 0,
							children: pair.black?.san ?? ""
						}),
						a(MoveTime, {
							ms: pair.white?.elapsedMs,
							max
						}),
						a(MoveTime, {
							ms: pair.black?.elapsedMs,
							max
						})
					]
				}, pair.moveNumber);
			})
		});
	}
	function KnightIcon() {
		return a("svg", {
			class: "panel-mark-icon",
			viewBox: "0 0 45 45",
			width: "22",
			height: "22",
			fill: "none",
			stroke: "currentColor",
			"stroke-linecap": "round",
			"stroke-linejoin": "round",
			"aria-hidden": "true",
			children: [
				a("path", {
					d: "M22 10c10.5 1 16.5 8 16 29H15c0-9 10-6.5 8-21",
					fill: "currentColor",
					stroke: "currentColor",
					"stroke-width": "1.5"
				}),
				a("path", {
					d: "M24 18c.38 2.91-5.55 7.37-8 9-3 2-2.82 4.34-5 4-1.04-.94 1.41-3.04 0-3-1 0 .19 1.23-1 2-1 0-4 1-4-4 0-2 6-12 6-12 0 0 1.89-1.9 2-3.5-.73-.99-.5-2-.5-3 1-1 3 2.5 3 2.5l2 0s.78-1.99 2.5-3c1 0 1 3 1 3z",
					fill: "currentColor",
					stroke: "currentColor",
					"stroke-width": "1.5"
				}),
				a("circle", {
					cx: "15",
					cy: "14",
					r: "1.5",
					fill: "var(--ink)",
					stroke: "none"
				}),
				a("path", {
					d: "M14 39v2h24v-2",
					stroke: "currentColor",
					"stroke-width": "1.5"
				})
			]
		});
	}
	function PowerIcon() {
		return a("svg", {
			viewBox: "0 0 16 16",
			width: "12",
			height: "12",
			fill: "none",
			stroke: "currentColor",
			"stroke-width": "1.8",
			"stroke-linecap": "round",
			"stroke-linejoin": "round",
			"aria-hidden": "true",
			children: [a("path", { d: "M8 2v4.5" }), a("path", { d: "M4.2 4.5a5.5 5.5 0 1 0 7.6 0" })]
		});
	}
	function CopyIcon() {
		return a("svg", {
			viewBox: "0 0 16 16",
			width: "14",
			height: "14",
			fill: "none",
			stroke: "currentColor",
			"stroke-width": "1.6",
			"stroke-linecap": "round",
			"stroke-linejoin": "round",
			"aria-hidden": "true",
			children: [a("rect", {
				x: "5",
				y: "5",
				width: "8",
				height: "8",
				rx: "1.5"
			}), a("path", { d: "M3 11V3.5A1.5 1.5 0 0 1 4.5 2H10" })]
		});
	}
	function CheckIcon() {
		return a("svg", {
			viewBox: "0 0 16 16",
			width: "14",
			height: "14",
			fill: "none",
			stroke: "currentColor",
			"stroke-width": "2",
			"stroke-linecap": "round",
			"stroke-linejoin": "round",
			"aria-hidden": "true",
			children: a("path", { d: "M3.5 8.5l3 3 6-6" })
		});
	}
	function ClearIcon() {
		return a("svg", {
			viewBox: "0 0 16 16",
			width: "14",
			height: "14",
			fill: "none",
			stroke: "currentColor",
			"stroke-width": "1.5",
			"stroke-linecap": "round",
			"stroke-linejoin": "round",
			"aria-hidden": "true",
			children: [
				a("path", { d: "M2.5 4.5h11" }),
				a("path", { d: "M6 2.5h4" }),
				a("path", { d: "M4.5 4.5l.8 8.4a1.2 1.2 0 0 0 1.2 1.1h3a1.2 1.2 0 0 0 1.2-1.1l.8-8.4" }),
				a("path", { d: "M7 7.5v3.5M9 7.5v3.5" })
			]
		});
	}
	function Chevron() {
		return a("svg", {
			class: "panel-chevron",
			viewBox: "0 0 16 16",
			width: "16",
			height: "16",
			"aria-hidden": "true",
			children: a("path", {
				d: "M4 6l4 4 4-4",
				fill: "none",
				stroke: "currentColor",
				"stroke-width": "1.75",
				"stroke-linecap": "round",
				"stroke-linejoin": "round"
			})
		});
	}
	function IconDualShields() {
		return a("svg", {
			width: "18",
			height: "18",
			viewBox: "0 0 24 24",
			fill: "none",
			stroke: "currentColor",
			"stroke-width": "1.8",
			"stroke-linecap": "round",
			"stroke-linejoin": "round",
			"aria-hidden": "true",
			children: [
				a("path", { d: "M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" }),
				a("path", { d: "M12 18s5-2.5 5-6.5V7.5l-5-2-5 2V11.5c0 4 5 6.5 5 6.5z" }),
				a("path", { d: "M12 9v5M9.5 11.5h5" })
			]
		});
	}
	function IconShield() {
		return a("svg", {
			width: "18",
			height: "18",
			viewBox: "0 0 24 24",
			fill: "none",
			stroke: "currentColor",
			"stroke-width": "1.8",
			"stroke-linecap": "round",
			"stroke-linejoin": "round",
			"aria-hidden": "true",
			children: a("path", { d: "M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" })
		});
	}
	function IconScale() {
		return a("svg", {
			width: "18",
			height: "18",
			viewBox: "0 0 24 24",
			fill: "none",
			stroke: "currentColor",
			"stroke-width": "1.8",
			"stroke-linecap": "round",
			"stroke-linejoin": "round",
			"aria-hidden": "true",
			children: a("path", { d: "M7 20h10M6 6l6-1 6 1M12 3v17M9 12l-3-6-3 6a3 3 0 0 0 6 0M21 12l-3-6-3 6a3 3 0 0 0 6 0" })
		});
	}
	function IconSword() {
		return a("svg", {
			width: "18",
			height: "18",
			viewBox: "0 0 24 24",
			fill: "none",
			stroke: "currentColor",
			"stroke-width": "1.8",
			"stroke-linecap": "round",
			"stroke-linejoin": "round",
			"aria-hidden": "true",
			children: [
				a("path", { d: "m11 19-6-6" }),
				a("path", { d: "m5 21-2-2" }),
				a("path", { d: "m8 16-4 4" }),
				a("path", { d: "M9.5 17.5 20.414 6.586A2 2 0 0 0 21 5.172V3h-2.172a2 2 0 0 0-1.414.586L6.5 14.5" })
			]
		});
	}
	function IconDualSwordsSparks() {
		return a("svg", {
			width: "18",
			height: "18",
			viewBox: "0 0 24 24",
			fill: "none",
			stroke: "currentColor",
			"stroke-width": "1.8",
			"stroke-linecap": "round",
			"stroke-linejoin": "round",
			"aria-hidden": "true",
			children: [
				a("path", { d: "m13 19 6-6" }),
				a("path", { d: "M14.5 17.5 3.586 6.586A2 2 0 0 1 3 5.172V3h2.172a2 2 0 0 1 1.414.586L17.5 14.5" }),
				a("path", { d: "m14.828 6.172 2.586-2.586A2 2 0 0 1 18.828 3H21v2.172a2 2 0 0 1-.586 1.414l-2.586 2.586" }),
				a("path", { d: "m16 16 4 4" }),
				a("path", { d: "m19 21 2-2" }),
				a("path", { d: "m5 14 4 4" }),
				a("path", { d: "m5 21-2-2" }),
				a("path", { d: "m7.5 16.5-3.5 3.5" })
			]
		});
	}
	function OpeningStyleIcon({ style }) {
		switch (style) {
			case "hyper-defensive": return a(IconDualShields, {});
			case "defensive": return a(IconShield, {});
			case "balanced": return a(IconScale, {});
			case "aggressive": return a(IconSword, {});
			case "hyper-aggressive": return a(IconDualSwordsSparks, {});
		}
	}
	function BrainIcon() {
		return a("svg", {
			width: "13",
			height: "13",
			viewBox: "0 0 24 24",
			fill: "none",
			stroke: "currentColor",
			"stroke-width": "2",
			"stroke-linecap": "round",
			"stroke-linejoin": "round",
			"aria-hidden": "true",
			children: [a("path", { d: "M9.5 2A2.5 2.5 0 0 1 12 4.5v15a2.5 2.5 0 0 1-4.96.44 2.5 2.5 0 0 1-2.96-3.08 3 3 0 0 1-.34-5.58 2.5 2.5 0 0 1 1.32-4.24 2.5 2.5 0 0 1 4.44-2.04z" }), a("path", { d: "M14.5 2A2.5 2.5 0 0 0 12 4.5v15a2.5 2.5 0 0 0 4.96.44 2.5 2.5 0 0 0 2.96-3.08 3 3 0 0 0 .34-5.58 2.5 2.5 0 0 0-1.32-4.24 2.5 2.5 0 0 0-4.44-2.04z" })]
		});
	}
	function LightningIcon() {
		return a("svg", {
			width: "13",
			height: "13",
			viewBox: "0 0 24 24",
			fill: "none",
			stroke: "currentColor",
			"stroke-width": "2",
			"stroke-linecap": "round",
			"stroke-linejoin": "round",
			"aria-hidden": "true",
			children: a("polygon", { points: "13 2 3 14 12 14 11 22 21 10 12 10 13 2" })
		});
	}
	function HelpIcon() {
		return a("svg", {
			width: "14",
			height: "14",
			viewBox: "0 0 24 24",
			fill: "none",
			stroke: "currentColor",
			"stroke-width": "2",
			"stroke-linecap": "round",
			"stroke-linejoin": "round",
			"aria-hidden": "true",
			children: [
				a("circle", {
					cx: "12",
					cy: "12",
					r: "10"
				}),
				a("path", { d: "M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" }),
				a("path", { d: "M12 17h.01" })
			]
		});
	}
	var ROUTINE_STATUS = /^(?:Bot disabled|Ready$|Preparing (?:Stockfish|Julia)|Loading (?:Stockfish|Julia)|Analyzing|Pondering|Submitting move|Move confirmed|Waiting for opponent|Waiting for board|Ready ·|Resuming\.\.\.)/;
	var ERROR_STATUS = /error|failed|unavailable|not confirmed|crashed|no legal move|timed out|could not/i;
	var WORKING_STATUS = /preparing|loading|analyz|ponder|submitting|resuming/i;
	function isRoutineStatus(status) {
		if (!status) return true;
		return ROUTINE_STATUS.test(status);
	}
	function isErrorStatus(status) {
		if (!status) return false;
		return ERROR_STATUS.test(status);
	}
	function isWorkingStatus(status) {
		if (!status) return false;
		return WORKING_STATUS.test(status);
	}
	function setupProblem(status) {
		if (!status) return false;
		return /controller not captured|Enable synchronous/i.test(status);
	}
	function getStatusTone(status, enabled) {
		if (isErrorStatus(status)) return "error";
		if (isWorkingStatus(status)) return "working";
		return enabled ? "ready" : "idle";
	}
	var EDGE_MARGIN = 8;
	var DOCK_QUERY = "(max-width: 560px)";
	var COLLAPSED_KEY = "scb_panel_collapsed";
	var LOG_STICK_PX = 16;
	var COPY_FEEDBACK_MS = 1400;
	var readSettings = () => ({ ...BotState });
	var settingsSignal = y$1(readSettings());
	var sliderPreviewOverrides = new Map();
	function previewPanelSetting(key, value) {
		sliderPreviewOverrides.set(key, value);
		settingsSignal.value = {
			...settingsSignal.value,
			[key]: value
		};
	}
	var analysisSignal = y$1({
		status: BotState.statusInfo,
		evaluation: BotState.currentEvaluation,
		bestMove: BotState.bestMove,
		principalVariation: BotState.principalVariation,
		recoveryAction: BotState.recoveryAction,
		multiPvLines: BotState.multiPvLines,
		evalHistory: BotState.evalHistory
	});
	var logsSignal = y$1([]);
	var nextLogId = 0;
	var logTextClass = {
		info: "log-text-info",
		status: "log-text-status",
		engine: "log-text-status",
		error: "log-text-error",
		warn: "log-text-warn",
		move: "log-text-move"
	};
	function shallowEqual(a, b) {
		return Object.keys(b).every((key) => {
			const valA = a[key];
			const valB = b[key];
			if (valA === valB) return true;
			if (Array.isArray(valA) && Array.isArray(valB)) {
				if (valA.length !== valB.length) return false;
				return valA.every((v, i) => v === valB[i]);
			}
			return false;
		});
	}
	function appendPanelLog(text, type = "info") {
		const entry = {
			id: ++nextLogId,
			text,
			type,
			time: new Date().toLocaleTimeString([], {
				hour: "2-digit",
				minute: "2-digit",
				hourCycle: "h23"
			})
		};
		logsSignal.value = [...logsSignal.value, entry].slice(-100);
	}
	function clearPanelLogs() {
		logsSignal.value = [];
	}
	function syncPanelSettings() {
		const next = readSettings();
		for (const [key, value] of sliderPreviewOverrides) next[key] = value;
		if (shallowEqual(settingsSignal.value, next)) return;
		settingsSignal.value = next;
	}
	function updatePanelAnalysis(next) {
		if (shallowEqual(analysisSignal.value, next)) return;
		analysisSignal.value = next;
	}
	function writeBotState(key, value) {
		const target = BotState;
		target[key] = value;
		if (key === "ghostMode") setGhostMode(value);
	}
	var SEARCH_ALTERING_SETTINGS = new Set([
		"botPower",
		"engine",
		"moveTime",
		"timingMode",
		"targetElo",
		"blunderShield",
		"madmanMode",
		"openingBook",
		"openingStyle",
		"ponderEnabled"
	]);
	function updatePanelSetting(key, value, actions) {
		sliderPreviewOverrides.delete(key);
		settingsSignal.value = {
			...settingsSignal.value,
			[key]: value
		};
		writeBotState(key, value);
		Settings.save();
		if (key === "hackEnabled") actions?.setEnabled?.(value);
		else if (SEARCH_ALTERING_SETTINGS.has(key) || key === "autoMove" && value) actions?.refreshSettings?.();
	}
	function toggleGhostMode(actions) {
		const next = !settingsSignal.value.ghostMode;
		updatePanelSetting("ghostMode", next, actions);
		return next;
	}
	function clampPosition(left, top, width, height, viewportWidth = window.innerWidth, viewportHeight = window.innerHeight) {
		const maxLeft = Math.max(EDGE_MARGIN, viewportWidth - width - EDGE_MARGIN);
		const maxTop = Math.max(EDGE_MARGIN, viewportHeight - height - EDGE_MARGIN);
		return {
			left: Math.min(Math.max(EDGE_MARGIN, left), maxLeft),
			top: Math.min(Math.max(EDGE_MARGIN, top), maxTop)
		};
	}
	function clampedPanelPosition(rect, viewport, docked) {
		if (docked || rect.width <= 0 || rect.height <= 0) return null;
		return clampPosition(rect.left, rect.top, rect.width, rect.height, viewport.width, viewport.height);
	}
	function placeHost(host, left, top) {
		setHostPosition(host, `${left}px`, `${top}px`);
	}
	function isDocked() {
		return typeof window.matchMedia === "function" && window.matchMedia(DOCK_QUERY).matches;
	}
	function readStoredCollapsed() {
		try {
			const value = readPersistentValue(COLLAPSED_KEY);
			return value === null ? null : value === "1";
		} catch {
			return null;
		}
	}
	function storeCollapsed(collapsed) {
		try {
			writePersistentValue(COLLAPSED_KEY, collapsed ? "1" : "0");
		} catch {}
	}
	function mountPanel(root, host, actions) {
		J(a(Panel, {
			host,
			actions
		}), root);
	}
	function formatBudget(milliseconds) {
		return milliseconds < 1e3 ? `${milliseconds} ms` : `${Number((milliseconds / 1e3).toFixed(2))} s`;
	}
	function displayValue(value) {
		return value && value !== "-" ? value : "—";
	}
	function hasLine(value) {
		return !!value && value !== "-";
	}
	function statusTone(analysis, enabled) {
		if (analysis.recoveryAction === "retry") return "error";
		if (analysis.recoveryAction === "resume") return "paused";
		return getStatusTone(analysis.status, enabled);
	}
	function SwitchKnob() {
		return a($, { children: [a("span", {
			class: "panel-switch-track",
			"aria-hidden": "true"
		}), a("span", {
			class: "panel-switch-knob",
			"aria-hidden": "true"
		})] });
	}
	function QuickEnableButton({ enabled, onToggle }) {
		return a("button", {
			type: "button",
			class: "panel-quick-enable",
			"aria-pressed": enabled,
			"aria-label": enabled ? "Disable bot" : "Enable bot",
			title: enabled ? "Disable bot" : "Enable bot",
			onClick: () => onToggle(!enabled),
			children: [
				a(PowerIcon, {}),
				a("span", {
					class: "panel-quick-state",
					children: enabled ? "On" : "Off"
				}),
				a("span", {
					class: "panel-switch",
					"aria-hidden": "true",
					children: a(SwitchKnob, {})
				})
			]
		});
	}
	function Toggle({ label, checked, onChange }) {
		return a("label", {
			class: "panel-toggle",
			children: [a("span", { children: label }), a("span", {
				class: "panel-switch",
				children: [a("input", {
					class: "panel-switch-input",
					type: "checkbox",
					checked,
					"aria-label": label,
					onChange: (event) => onChange(event.currentTarget.checked)
				}), a(SwitchKnob, {})]
			})]
		});
	}
	function Slider({ id, label, value, min, max, step, format, hint, onPreview, onCommit }) {
		return a("div", {
			class: "panel-field",
			children: [
				a("div", {
					class: "panel-field-head",
					children: [a("label", {
						htmlFor: id,
						children: label
					}), a("output", { children: format(value) })]
				}),
				a("input", {
					id,
					class: "panel-range",
					type: "range",
					min,
					max,
					step,
					value,
					"aria-valuetext": format(value),
					onInput: (event) => onPreview(Number(event.currentTarget.value)),
					onChange: (event) => onCommit(Number(event.currentTarget.value))
				}),
				hint && a("span", {
					class: "panel-field-hint",
					children: hint
				})
			]
		});
	}
	var ENGINE_PRESENTATION = {
		stockfish: {
			label: "Stockfish 19",
			tooltip: "Stockfish 19 Lite WASM (~1.8 MB): strongest overall strength (>3190 UCI_Elo)"
		},
		julia: {
			label: "Julia 1.1",
			tooltip: "Julia 1.1 WASM (~388 KiB, +simd128): ~646–707 kN/s, ~5x faster startup (~2832 UCI_Elo)"
		}
	};
	var TIMING_MODE_PRESENTATION = {
		dynamic: {
			label: "Dynamic",
			tooltip: "Dynamic: adaptive thinking time, natural pacing on forced moves & opening book"
		},
		fixed: {
			label: "Fixed",
			tooltip: "Fixed: rigid full-budget thinking time per move"
		}
	};
	var OPENING_STYLE_PRESENTATION = {
		"hyper-defensive": {
			label: "Hyper-Defensive",
			tooltip: "Hyper-Defensive: Ironclad fortresses & solid pawn structures (Berlin, Petroff, Slav, Réti)"
		},
		defensive: {
			label: "Defensive",
			tooltip: "Defensive: Positional control & resilient structures (Caro-Kann, French, QGD)"
		},
		balanced: {
			label: "Balanced",
			tooltip: "Balanced: Classical grandmaster mainlines & standard book (Ruy Lopez, Italian)"
		},
		aggressive: {
			label: "Aggressive",
			tooltip: "Aggressive: Sharp tactical lines & active piece attacks (King’s Gambit, Scotch, Evans)"
		},
		"hyper-aggressive": {
			label: "Hyper-Aggressive (Gambit)",
			tooltip: "Hyper-Aggressive: High-risk gambits & tactical fireworks (Danish, Traxler, Stafford)"
		}
	};
	function RecoveryNotice({ kind, onRecover }) {
		const resume = kind === "resume";
		return a("div", {
			class: "panel-notice",
			role: "alert",
			"data-kind": kind,
			children: [a("p", { children: resume ? "Board input paused the bot. Resume when you are ready." : "The last action did not finish. Retry this position." }), a("button", {
				type: "button",
				class: "panel-button",
				onClick: onRecover,
				children: resume ? "Resume bot" : "Retry position"
			})]
		});
	}
	function SetupNotice({ status }) {
		if (!status || !setupProblem(status)) return null;
		return a("div", {
			class: "panel-notice",
			role: "alert",
			"data-kind": "error",
			children: a("p", { children: status })
		});
	}
	function PanelGuide({ onClose }) {
		return a("section", {
			class: "panel-guide",
			id: "panel-guide",
			"aria-label": "Super Chess Bot Guide",
			children: [
				a("div", {
					class: "panel-guide-head",
					children: [a("span", {
						class: "panel-guide-title",
						children: [a(HelpIcon, {}), a("span", { children: "Quick Guide & Controls" })]
					}), onClose && a("button", {
						type: "button",
						class: "panel-button",
						onClick: onClose,
						children: "Back to controls"
					})]
				}),
				a("div", {
					class: "panel-guide-section",
					children: [
						a("span", {
							class: "panel-guide-heading",
							children: "Automation & Recovery"
						}),
						a("div", {
							class: "panel-guide-item",
							children: [a("strong", { children: "Auto Move & Auto Retry" }), a("p", { children: "Auto Move plays moves automatically. Auto Retry makes up to two retries for failed searches or input failures before dispatch. Uncertain move outcomes require manual recovery." })]
						}),
						a("div", {
							class: "panel-guide-item",
							children: [a("strong", { children: "Background Ponder" }), a("p", { children: "Searches predicted replies during the opponent's turn and reuses analysis when the position matches." })]
						})
					]
				}),
				a("div", {
					class: "panel-guide-section",
					children: [
						a("span", {
							class: "panel-guide-heading",
							children: "Move Pacing"
						}),
						a("div", {
							class: "panel-guide-item",
							children: [a("strong", { children: "Engine (Stockfish 19 vs Julia 1.1)" }), a("p", { children: "Choose between Stockfish 19 Lite WASM (default, strongest) and Julia 1.1 WASM (388 KiB, +simd128, fast startup, 984 B fractal neural eval). Both support Multi-PV, Chess960, and cooperative stop." })]
						}),
						a("div", {
							class: "panel-guide-item",
							children: [a("strong", { children: "Dynamic vs Fixed Timing" }), a("p", { children: "Dynamic timing varies move delays with position complexity. Fixed timing uses the configured search budget; engine startup and site response can add latency." })]
						}),
						a("div", {
							class: "panel-guide-item",
							children: [a("strong", { children: "Target Elo & Blunder Shield" }), a("p", { children: "Target Elo adjusts candidate selection; ratings are not calibrated. Set 0 for the strongest selected line. Blunder Shield filters candidates with large evaluation drops." })]
						}),
						a("div", {
							class: "panel-guide-item",
							children: [a("strong", { children: "Manual Assist & Keyboard Shortcuts" }), a("p", { children: "Disable Auto Move to see arrows and play moves yourself without interruption. Click Play or any Multi-PV line — or press Space (best move), 1 / 2 / 3 (PV line), Alt+A (Auto Move), or Alt+G (Ghost Mode)." })]
						}),
						a("div", {
							class: "panel-guide-item",
							children: [a("strong", { children: "Stream-Safe Ghost Mode" }), a("p", { children: "Hides all board arrows and panel controls for clean streaming and recording. Toggle via the userscript menu command (GM menu: ♟ Toggle Ghost Mode)." })]
						})
					]
				}),
				a("div", {
					class: "panel-guide-section",
					children: [
						a("span", {
							class: "panel-guide-heading",
							children: "Opening & Endgame Power"
						}),
						a("div", {
							class: "panel-guide-item",
							children: [a("strong", { children: "Opening Repertoire" }), a("p", { children: "Choose from 5 styles: Hyper-Defensive, Defensive, Balanced, Aggressive, or Hyper-Aggressive (Gambits)." })]
						}),
						a("div", {
							class: "panel-guide-item",
							children: [a("strong", { children: "Multi-PV & Syzygy 7-Piece" }), a("p", { children: "Displays up to 3 candidate lines. Standard positions with up to 7 pieces query Lichess Syzygy tablebases alongside local search, using the first available valid result." })]
						}),
						a("div", {
							class: "panel-guide-item",
							children: [a("strong", { children: "Activity & Standard PGN Export" }), a("p", { children: "Displays full game moves with per-move timing estimates for both players. Click the copy icon in Activity to export standard pasteable PGN with [%emt] move times and telemetry disclosure." })]
						})
					]
				})
			]
		});
	}
	function Panel({ host, actions }) {
		const settings = settingsSignal.value;
		const analysis = analysisSignal.value;
		const logs = logsSignal.value;
		const gameMoves = gameMovesSignal.value;
		const movePairs = gameHistoryTracker.getMovePairs();
		const tone = statusTone(analysis, settings.hackEnabled);
		const [collapsed, setCollapsed] = s$1(() => readStoredCollapsed() ?? isDocked());
		const [helpOpen, setHelpOpen] = s$1(false);
		const [activityOpen, setActivityOpen] = s$1(false);
		const [dragging, setDragging] = s$1(false);
		const [copied, setCopied] = s$1(false);
		const logElement = _$2(null);
		const stickToBottom = _$2(true);
		const copyTimer = _$2(null);
		const activeDragPointerId = _$2(null);
		const toggleCollapsed = () => {
			setCollapsed((value) => !value);
			setHelpOpen(false);
		};
		const updateSetting = (key, value) => updatePanelSetting(key, value, actions);
		const previewSlider = previewPanelSetting;
		y$2(() => storeCollapsed(collapsed), [collapsed]);
		y$2(() => {
			if (host) setHostHidden(host, settings.ghostMode);
		}, [host, settings.ghostMode]);
		y$2(() => {
			const keepOnScreen = () => {
				const next = clampedPanelPosition(host.getBoundingClientRect(), {
					width: window.innerWidth,
					height: window.innerHeight
				}, isDocked());
				if (!next) return;
				placeHost(host, next.left, next.top);
			};
			const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(keepOnScreen);
			observer?.observe(host);
			window.addEventListener("resize", keepOnScreen);
			const frame = requestAnimationFrame(keepOnScreen);
			return () => {
				observer?.disconnect();
				window.removeEventListener("resize", keepOnScreen);
				cancelAnimationFrame(frame);
			};
		}, [host, collapsed]);
		y$2(() => () => {
			if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
		}, []);
		y$2(() => {
			if (logs.length === 0 && gameMoves.length === 0) stickToBottom.current = true;
			const log = logElement.current;
			if (activityOpen && log && stickToBottom.current) log.scrollTop = log.scrollHeight;
		}, [
			logs,
			gameMoves,
			activityOpen
		]);
		const beginDrag = (event) => {
			if (isDocked() || event.button !== 0 || event.target.closest("button, input, label, a")) return;
			if (activeDragPointerId.current !== null) return;
			event.preventDefault();
			const pointerId = event.pointerId;
			activeDragPointerId.current = pointerId;
			const dragTarget = event.currentTarget;
			try {
				dragTarget?.setPointerCapture?.(pointerId);
			} catch {}
			const start = host.getBoundingClientRect();
			const originX = event.clientX;
			const originY = event.clientY;
			const drag = new AbortController();
			const finish = () => {
				if (activeDragPointerId.current !== pointerId) return;
				activeDragPointerId.current = null;
				drag.abort();
				try {
					if (dragTarget?.hasPointerCapture?.(pointerId)) dragTarget.releasePointerCapture(pointerId);
				} catch {}
				setDragging(false);
				Settings.save();
			};
			setDragging(true);
			window.addEventListener("pointermove", (pointer) => {
				if (pointer.pointerId !== pointerId) return;
				const next = clampPosition(start.left + pointer.clientX - originX, start.top + pointer.clientY - originY, start.width, start.height);
				placeHost(host, next.left, next.top);
			}, { signal: drag.signal });
			for (const type of ["pointerup", "pointercancel"]) window.addEventListener(type, (pointer) => {
				if (pointer.pointerId === pointerId) finish();
			}, {
				once: true,
				signal: drag.signal
			});
			window.addEventListener("blur", finish, {
				once: true,
				signal: drag.signal
			});
		};
		const exportCurrentGamePgn = () => {
			const siteName = typeof window !== "undefined" && window.location?.hostname?.includes("lichess") ? "Lichess" : "Chess.com";
			const result = gameHistoryTracker.getResult() ?? void 0;
			return gameHistoryTracker.exportPgn(siteName, result);
		};
		const copyLogs = async () => {
			const text = gameMoves.length > 0 ? exportCurrentGamePgn() : logs.map((entry) => `[${entry.time}] ${entry.text}`).join("\n");
			if (!text || !navigator.clipboard?.writeText) return;
			try {
				await navigator.clipboard.writeText(text);
				setCopied(true);
				if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
				copyTimer.current = window.setTimeout(() => {
					copyTimer.current = null;
					setCopied(false);
				}, COPY_FEEDBACK_MS);
			} catch {
				setCopied(false);
			}
		};
		const openExternalReview = async () => {
			if (gameHistoryTracker.getMoves().length === 0) return;
			const pgn = exportCurrentGamePgn();
			const side = isBoardFlipped() ? "Black" : "White";
			const tab = typeof window !== "undefined" ? window.open("about:blank", "_blank") : null;
			if (tab) tab.opener = null;
			try {
				const url = await buildExternalReviewUrl(pgn, { side });
				if (tab) tab.location.href = url;
				else if (typeof window !== "undefined") window.open(url, "_blank", "noopener");
			} catch {
				tab?.close();
			}
		};
		const move = displayValue(analysis.bestMove);
		const evaluation = displayValue(analysis.evaluation);
		const line = hasLine(analysis.principalVariation) ? analysis.principalVariation : "Waiting for a position";
		return a("aside", {
			class: `panel${dragging ? " dragging" : ""}`,
			"data-state": collapsed ? "collapsed" : "open",
			"data-tone": tone,
			"aria-label": "Super Chess Bot controls",
			children: [a("header", {
				class: "panel-bar",
				onPointerDown: beginDrag,
				children: [
					a("span", {
						class: "panel-mark",
						"aria-hidden": "true",
						children: a(KnightIcon, {})
					}),
					a("div", {
						class: "panel-bar-text",
						children: [a("strong", {
							class: "panel-title",
							children: "Super Chess Bot"
						}), collapsed ? a("span", {
							class: "panel-summary",
							children: [a("span", {
								class: "panel-dot",
								"aria-hidden": "true"
							}), move !== "—" ? a($, { children: [a("b", { children: move }), a("span", { children: evaluation })] }) : a("span", {
								class: "panel-status-text",
								children: analysis.status || "Ready"
							})]
						}) : a("span", {
							class: "panel-status",
							title: analysis.status,
							"aria-live": "polite",
							children: [a("span", {
								class: "panel-dot",
								"aria-hidden": "true"
							}), a("span", {
								class: "panel-status-text",
								children: analysis.status || "Ready"
							})]
						})]
					}),
					!collapsed && a("button", {
						type: "button",
						class: `panel-icon panel-help-toggle ${helpOpen ? "is-active" : ""}`,
						"aria-expanded": helpOpen,
						"aria-controls": "panel-guide",
						"aria-label": "Bot guide",
						title: "Bot guide",
						onClick: () => setHelpOpen((v) => !v),
						children: a(HelpIcon, {})
					}),
					a(QuickEnableButton, {
						enabled: settings.hackEnabled,
						onToggle: (next) => updateSetting("hackEnabled", next)
					}),
					a("button", {
						type: "button",
						class: "panel-icon",
						"aria-expanded": !collapsed,
						"aria-controls": helpOpen ? "panel-guide" : "panel-body",
						"aria-label": collapsed ? "Show panel" : "Hide panel",
						title: collapsed ? "Show panel" : "Hide panel",
						onClick: toggleCollapsed,
						children: a(Chevron, {})
					})
				]
			}), helpOpen ? a(PanelGuide, { onClose: () => setHelpOpen(false) }) : !collapsed && a("div", {
				class: "panel-body",
				id: "panel-body",
				children: [
					a("section", {
						class: "panel-hero",
						"aria-label": "Suggested move",
						children: [
							a("div", {
								class: "panel-move-row",
								children: [a("output", {
									class: "panel-move",
									"aria-label": "Suggested move",
									children: move
								}), a("div", {
									class: "panel-move-meta",
									children: [settings.hackEnabled && !settings.autoMove && move !== "—" && actions.playMove && a("button", {
										type: "button",
										class: "panel-play-btn",
										title: "Play suggested move now (Space)",
										onClick: () => actions.playMove?.(),
										children: "Play"
									}), a("output", {
										class: "panel-score",
										"aria-label": "Evaluation",
										children: evaluation
									})]
								})]
							}),
							(!analysis.multiPvLines || analysis.multiPvLines.length <= 1) && a("p", {
								class: "panel-line",
								title: analysis.principalVariation,
								children: line
							}),
							analysis.multiPvLines && analysis.multiPvLines.length > 1 && a("div", {
								class: "panel-multipv-list",
								children: analysis.multiPvLines.slice(0, 3).map((pvLine) => {
									const lineScore = scoreToDisplay(pvLine.evaluation);
									return settings.hackEnabled && !settings.autoMove && !!actions.playMove ? a("button", {
										type: "button",
										class: "panel-multipv-row is-clickable",
										"data-rank": pvLine.multipv,
										title: `Play #${pvLine.multipv}: ${pvLine.san || pvLine.uci} (key ${pvLine.multipv})`,
										onClick: () => actions.playMove?.(pvLine.uci),
										children: [
											a("span", {
												class: "panel-multipv-badge",
												children: ["#", pvLine.multipv]
											}),
											a("span", {
												class: "panel-multipv-move",
												children: pvLine.san || pvLine.uci
											}),
											a("span", {
												class: "panel-multipv-eval",
												children: lineScore
											}),
											a("span", {
												class: "panel-multipv-pv",
												children: pvLine.pv
											})
										]
									}, pvLine.multipv) : a("div", {
										class: "panel-multipv-row",
										"data-rank": pvLine.multipv,
										children: [
											a("span", {
												class: "panel-multipv-badge",
												children: ["#", pvLine.multipv]
											}),
											a("span", {
												class: "panel-multipv-move",
												children: pvLine.san || pvLine.uci
											}),
											a("span", {
												class: "panel-multipv-eval",
												children: lineScore
											}),
											a("span", {
												class: "panel-multipv-pv",
												title: pvLine.pv,
												children: pvLine.pv
											})
										]
									}, pvLine.multipv);
								})
							}),
							a(EvalTrendGraph, { history: analysis.evalHistory }),
							a(SetupNotice, { status: analysis.status }),
							analysis.recoveryAction && a(RecoveryNotice, {
								kind: analysis.recoveryAction,
								onRecover: () => actions.recover?.()
							})
						]
					}),
					a(GameReportPanel, {
						reportDepth: settings.reportDepth,
						reportEngine: settings.reportEngine,
						canGenerate: !!analysis.reportAvailable,
						onGenerate: () => actions.generateReport?.(),
						onCancel: () => actions.cancelReport?.(),
						onOpenExternal: openExternalReview,
						onDepthChange: (next) => updateSetting("reportDepth", next),
						onEngineChange: (next) => updateSetting("reportEngine", next)
					}),
					a("section", {
						class: "panel-settings",
						"aria-label": "Bot settings",
						children: [
							a("div", {
								class: "panel-toggles",
								children: [
									a(Toggle, {
										label: "Auto move",
										checked: settings.autoMove,
										onChange: (next) => updateSetting("autoMove", next)
									}),
									a(Toggle, {
										label: "Auto retry",
										checked: settings.autoRetry,
										onChange: (next) => updateSetting("autoRetry", next)
									}),
									a(Toggle, {
										label: "Premove",
										checked: settings.premove,
										onChange: (next) => updateSetting("premove", next)
									}),
									a(Toggle, {
										label: "Background ponder",
										checked: settings.ponderEnabled,
										onChange: (next) => updateSetting("ponderEnabled", next)
									}),
									a(Toggle, {
										label: "Blunder shield",
										checked: settings.blunderShield,
										onChange: (next) => updateSetting("blunderShield", next)
									}),
									a(Toggle, {
										label: "Madman · max aggression",
										checked: settings.madmanMode,
										onChange: (next) => updateSetting("madmanMode", next)
									}),
									a(Toggle, {
										label: "Auto game report",
										checked: settings.gameReport,
										onChange: (next) => updateSetting("gameReport", next)
									}),
									a(Toggle, {
										label: "Opening book",
										checked: settings.openingBook,
										onChange: (next) => updateSetting("openingBook", next)
									}),
									settings.openingBook && a("div", {
										class: "panel-opening-style-section",
										children: a("div", {
											class: "panel-segmented panel-opening-style-picker",
											children: OPENING_STYLES.map((id) => a("button", {
												type: "button",
												class: "panel-segment",
												"aria-pressed": settings.openingStyle === id,
												"aria-label": OPENING_STYLE_PRESENTATION[id].label,
												title: OPENING_STYLE_PRESENTATION[id].tooltip,
												onClick: () => updateSetting("openingStyle", id),
												children: a(OpeningStyleIcon, { style: id })
											}, id))
										})
									})
								]
							}),
							a("hr", { class: "panel-section-divider" }),
							a("div", {
								class: "panel-timing-row",
								children: [a("span", {
									class: "panel-timing-label",
									children: "Engine"
								}), a("div", {
									class: "panel-segmented panel-timing-segmented",
									children: ENGINE_KINDS.map((kind) => a("button", {
										type: "button",
										class: "panel-segment panel-timing-segment",
										"aria-pressed": settings.engine === kind,
										"aria-label": ENGINE_PRESENTATION[kind].label,
										title: ENGINE_PRESENTATION[kind].tooltip,
										onClick: () => updateSetting("engine", kind),
										children: a("span", { children: ENGINE_PRESENTATION[kind].label })
									}, kind))
								})]
							}),
							a("div", {
								class: "panel-timing-row",
								children: [a("span", {
									class: "panel-timing-label",
									children: "Timing mode"
								}), a("div", {
									class: "panel-segmented panel-timing-segmented",
									children: TIMING_MODES.map((mode) => a("button", {
										type: "button",
										class: "panel-segment panel-timing-segment",
										"aria-pressed": settings.timingMode === mode,
										"aria-label": TIMING_MODE_PRESENTATION[mode].label,
										title: TIMING_MODE_PRESENTATION[mode].tooltip,
										onClick: () => updateSetting("timingMode", mode),
										children: [mode === "dynamic" ? a(BrainIcon, {}) : a(LightningIcon, {}), a("span", { children: TIMING_MODE_PRESENTATION[mode].label })]
									}, mode))
								})]
							}),
							a(Slider, {
								id: "bot-depth",
								label: "Depth cap",
								value: settings.botPower,
								min: 1,
								max: 30,
								step: 1,
								format: String,
								onPreview: (value) => previewSlider("botPower", value),
								onCommit: (value) => updateSetting("botPower", value)
							}),
							a(Slider, {
								id: "move-budget",
								label: settings.timingMode === "dynamic" ? "Move budget" : "Move time",
								value: settings.moveTime,
								min: 25,
								max: 5e3,
								step: 25,
								format: formatBudget,
								onPreview: (value) => previewSlider("moveTime", value),
								onCommit: (value) => updateSetting("moveTime", value)
							}),
							a(Slider, {
								id: "bot-elo",
								label: "Target Elo",
								value: settings.targetElo,
								min: 0,
								max: 3200,
								step: 50,
								format: (v) => v === 0 ? "Max strength" : v >= 3200 ? `${v} (Max strength)` : `${v} Elo target`,
								onPreview: (value) => previewSlider("targetElo", value),
								onCommit: (value) => updateSetting("targetElo", value)
							})
						]
					}),
					a("section", {
						class: "panel-activity",
						"aria-label": "Activity log",
						children: [a("div", {
							class: "panel-activity-head",
							children: [a("button", {
								type: "button",
								class: "panel-disclosure",
								"aria-expanded": activityOpen,
								"aria-controls": "panel-log",
								onClick: () => setActivityOpen((value) => !value),
								children: ["Activity", a("span", {
									class: "panel-count",
									children: movePairs.length > 0 ? movePairs.length : logs.length
								})]
							}), activityOpen && a("div", {
								class: "panel-activity-actions",
								children: [a("button", {
									type: "button",
									class: `panel-icon-btn ${copied ? "is-success" : ""}`,
									"aria-label": copied ? movePairs.length > 0 ? "PGN copied to clipboard" : "Logs copied to clipboard" : movePairs.length > 0 ? "Copy PGN" : "Copy logs",
									title: copied ? movePairs.length > 0 ? "Copied PGN!" : "Copied logs!" : movePairs.length > 0 ? "Copy PGN" : "Copy logs",
									onClick: copyLogs,
									children: copied ? a(CheckIcon, {}) : a(CopyIcon, {})
								}), a("button", {
									type: "button",
									class: "panel-icon-btn",
									"aria-label": "Clear log",
									title: "Clear log",
									onClick: () => actions.clearConsole?.(),
									children: a(ClearIcon, {})
								})]
							})]
						}), activityOpen && a("div", {
							id: "panel-log",
							ref: logElement,
							class: "panel-log",
							role: "log",
							"aria-label": "Engine activity",
							"aria-live": "polite",
							tabIndex: 0,
							onScroll: () => {
								const log = logElement.current;
								if (log) stickToBottom.current = log.scrollHeight - log.scrollTop - log.clientHeight < LOG_STICK_PX;
							},
							children: movePairs.length === 0 && logs.length === 0 ? a("p", {
								class: "panel-log-empty",
								children: "Game moves and system events will appear here."
							}) : a($, { children: [movePairs.length > 0 && a(MoveScoresheet, { pairs: movePairs }), logs.filter((entry) => entry.type === "error" || entry.type === "warn" || entry.type === "engine" || entry.type === "move" || movePairs.length === 0).map((entry) => a("p", {
								class: `panel-log-entry ${logTextClass[entry.type]}`,
								children: [a("time", { children: entry.time }), a("span", { children: entry.text })]
							}, entry.id))] })
						})]
					})
				]
			})]
		});
	}
	var lastMultiPvSource = null;
	var lastMultiPvLines = [];
	function multiPvWithSans(lines, sans, fen, variant) {
		if (lines === lastMultiPvSource) {
			if (lastMultiPvLines.length === sans.length && sans.every((san, index) => lastMultiPvLines[index]?.san === san)) return lastMultiPvLines;
		}
		lastMultiPvSource = lines;
		lastMultiPvLines = lines.map((line, index) => ({
			...line,
			san: sans[index],
			pv: fen ? uciSequenceToSan(fen, line.pv, variant) : line.pv
		}));
		return lastMultiPvLines;
	}
	var ui = {
		menuWrap: null,
		lastStatus: "",
		log(msg, type = "info") {
			appendPanelLog(msg, type);
		},
		clearConsole() {
			clearPanelLogs();
			this.lastStatus = "";
		},
		updateDisplay() {
			syncPanelSettings();
			const read = readSite();
			const snapshot = read.kind === "game" ? read.snapshot : null;
			const fen = snapshot?.fen ?? null;
			const san = fen && BotState.bestMove !== "-" ? uciToSan(fen, BotState.bestMove, snapshot?.variant) : BotState.bestMove;
			const suggestedMove = fen ? san : BotState.bestMove;
			const formattedPv = fen && BotState.principalVariation !== "-" ? uciSequenceToSan(fen, BotState.principalVariation, snapshot?.variant) : BotState.principalVariation;
			if (BotState.statusInfo !== this.lastStatus) {
				if (!isRoutineStatus(BotState.statusInfo)) {
					const type = BotState.recoveryAction === "retry" || isErrorStatus(BotState.statusInfo) ? "error" : "status";
					this.log(BotState.statusInfo, type);
				}
				this.lastStatus = BotState.statusInfo;
			}
			const lines = BotState.multiPvLines ?? [];
			const sans = fen ? uciListToSan(fen, lines.map((line) => line.uci), snapshot?.variant) : lines.map((line) => line.uci);
			updatePanelAnalysis({
				status: BotState.statusInfo,
				evaluation: BotState.currentEvaluation,
				bestMove: suggestedMove,
				principalVariation: formattedPv,
				recoveryAction: BotState.recoveryAction,
				reportAvailable: !!snapshot && snapshot.phase === "finished",
				multiPvLines: multiPvWithSans(lines, sans, fen, snapshot?.variant),
				evalHistory: BotState.evalHistory ?? []
			});
		}
	};
	async function buildUI(actions = {}) {
		if (ui.menuWrap) return;
		const host = document.createElement("div");
		markBotNode(host);
		const saved = Settings.load();
		syncPanelSettings();
		const shadowRoot = host.attachShadow({ mode: "closed" });
		const style = document.createElement("style");
		style.textContent = panel_default;
		const layoutStyle = document.createElement("style");
		registerHostLayout(host, layoutStyle, {
			top: saved?.menuPosition?.top || "20px",
			left: saved?.menuPosition?.left || "",
			hidden: BotState.ghostMode
		});
		const appRoot = document.createElement("div");
		appRoot.id = "panelRoot";
		shadowRoot.append(style, layoutStyle, appRoot);
		document.body.appendChild(host);
		ui.menuWrap = host;
		setMenuPositionGetter(() => getHostPosition(ui.menuWrap));
		mountPanel(appRoot, host, {
			...actions,
			clearConsole: () => ui.clearConsole()
		});
	}
	var EPD_BOOK = {
		"rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq -": {
			default: [
				["e2e4", 65],
				["d2d4", 25],
				["c2c4", 10]
			],
			"hyper-defensive": [
				["g1f3", 50],
				["c2c4", 30],
				["d2d4", 20]
			],
			defensive: [
				["d2d4", 60],
				["c2c4", 25],
				["g1f3", 15]
			],
			balanced: [
				["e2e4", 65],
				["d2d4", 25],
				["c2c4", 10]
			],
			aggressive: [["e2e4", 80], ["d2d4", 20]],
			"hyper-aggressive": [["e2e4", 85], ["d2d4", 15]]
		},
		"rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3": {
			default: [
				["c7c5", 60],
				["e7e5", 30],
				["c7c6", 5],
				["e7e6", 5]
			],
			"hyper-defensive": [["e7e5", 60], ["c7c6", 40]],
			defensive: [["c7c6", 50], ["e7e6", 50]],
			balanced: [
				["c7c5", 60],
				["e7e5", 30],
				["c7c6", 5],
				["e7e6", 5]
			],
			aggressive: [["c7c5", 75], ["e7e5", 25]],
			"hyper-aggressive": [
				["e7e5", 50],
				["c7c5", 35],
				["d7d5", 15]
			]
		},
		"rnbqkbnr/pppppppp/8/8/3P4/8/PPP1PPPP/RNBQKBNR b KQkq d3": {
			default: [
				["g8f6", 70],
				["d7d5", 25],
				["c7c5", 5]
			],
			"hyper-defensive": [["d7d5", 70], ["g8f6", 30]],
			defensive: [["d7d5", 50], ["g8f6", 50]],
			balanced: [
				["g8f6", 70],
				["d7d5", 25],
				["c7c5", 5]
			],
			aggressive: [["g8f6", 80], ["c7c5", 20]],
			"hyper-aggressive": [
				["g8f6", 60],
				["c7c5", 25],
				["e7e5", 15]
			]
		},
		"rnbqkbnr/pppppppp/8/8/2P5/8/PP1PPPPP/RNBQKBNR b KQkq c3": {
			default: [["e7e5", 70], ["g8f6", 30]],
			"hyper-defensive": [["e7e6", 60], ["c7c6", 40]],
			defensive: [["e7e6", 50], ["c7c5", 50]],
			balanced: [["e7e5", 70], ["g8f6", 30]],
			aggressive: [["e7e5", 80], ["g8f6", 20]],
			"hyper-aggressive": [["e7e5", 70], ["f7f5", 30]]
		},
		"rnbqkbnr/pppppppp/8/8/8/5N2/PPPPPPPP/RNBQKB1R b KQkq -": {
			default: [["d7d5", 60], ["g8f6", 40]],
			"hyper-defensive": [["d7d5", 70], ["c7c6", 30]],
			defensive: [["d7d5", 60], ["g8f6", 40]],
			balanced: [["d7d5", 60], ["g8f6", 40]],
			aggressive: [["g8f6", 70], ["c7c5", 30]],
			"hyper-aggressive": [["c7c5", 60], ["g8f6", 40]]
		},
		"rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq -": {
			default: [
				["g1f3", 75],
				["f1c4", 15],
				["f2f4", 10]
			],
			"hyper-defensive": [["g1f3", 100]],
			defensive: [["g1f3", 80], ["f1c4", 20]],
			balanced: [
				["g1f3", 75],
				["f1c4", 15],
				["f2f4", 10]
			],
			aggressive: [
				["f2f4", 50],
				["g1f3", 30],
				["b1c3", 20]
			],
			"hyper-aggressive": [
				["d2d4", 50],
				["f2f4", 40],
				["b1c3", 10]
			]
		},
		"rnbqkbnr/pp1ppppp/8/2p5/4P3/8/PPPP1PPP/RNBQKBNR w KQkq c6": {
			default: [
				["g1f3", 75],
				["d2d4", 15],
				["b1c3", 10]
			],
			"hyper-defensive": [["g1f3", 60], ["c2c3", 40]],
			defensive: [["g1f3", 70], ["c2c3", 30]],
			balanced: [
				["g1f3", 75],
				["d2d4", 15],
				["b1c3", 10]
			],
			aggressive: [
				["d2d4", 55],
				["f2f4", 30],
				["g1f3", 15]
			],
			"hyper-aggressive": [["d2d4", 60], ["b2b4", 40]]
		},
		"rnbqkbnr/pppp1ppp/4p3/8/4P3/8/PPPP1PPP/RNBQKBNR w KQkq -": [["d2d4", 100]],
		"rnbqkbnr/pp1ppppp/2p5/8/4P3/8/PPPP1PPP/RNBQKBNR w KQkq -": {
			default: [["d2d4", 100]],
			aggressive: [["d2d4", 70], ["c2c4", 30]],
			"hyper-aggressive": [["d2d4", 60], ["f2f4", 40]]
		},
		"rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR w KQkq d6": {
			default: [["e4d5", 100]],
			"hyper-aggressive": [["e4d5", 80], ["g1f3", 20]]
		},
		"rnbqkbnr/ppp1pppp/8/3p4/3P4/8/PPP1PPPP/RNBQKBNR w KQkq -": {
			default: [["c2c4", 85], ["g1f3", 15]],
			"hyper-defensive": [["g1f3", 70], ["c2c4", 30]],
			defensive: [["c2c4", 70], ["g1f3", 30]],
			balanced: [["c2c4", 85], ["g1f3", 15]],
			aggressive: [["c2c4", 75], ["e2e4", 25]],
			"hyper-aggressive": [["e2e4", 70], ["c2c4", 30]]
		},
		"rnbqkb1r/pppppppp/5n2/8/3P4/8/PPP1PPPP/RNBQKBNR w KQkq -": {
			default: [["c2c4", 85], ["g1f3", 15]],
			"hyper-defensive": [["g1f3", 60], ["c2c4", 40]],
			defensive: [["c2c4", 70], ["g1f3", 30]],
			balanced: [["c2c4", 85], ["g1f3", 15]],
			aggressive: [["c2c4", 80], ["c1g5", 20]],
			"hyper-aggressive": [["c1g5", 60], ["c2c4", 40]]
		},
		"rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq -": {
			default: [["b8c6", 85], ["g8f6", 15]],
			"hyper-defensive": [["g8f6", 100]],
			defensive: [["b8c6", 70], ["g8f6", 30]],
			balanced: [["b8c6", 85], ["g8f6", 15]],
			aggressive: [["b8c6", 80], ["g8f6", 20]],
			"hyper-aggressive": [
				["g8f6", 60],
				["f7f5", 30],
				["b8c6", 10]
			]
		},
		"rnbqkbnr/pppp1ppp/8/4p3/4PP2/8/PPPP2PP/RNBQKBNR b KQkq f3": {
			default: [["e5f4", 80], ["d7d5", 20]],
			"hyper-defensive": [["d7d5", 60], ["e5f4", 40]],
			defensive: [["d7d5", 50], ["e5f4", 50]],
			balanced: [["e5f4", 80], ["d7d5", 20]],
			aggressive: [["e5f4", 85], ["d7d5", 15]],
			"hyper-aggressive": [["e5f4", 80], ["f8c5", 20]]
		},
		"rnbqkbnr/pppp1ppp/8/4p3/3P4/8/PPP1PPPP/RNBQKBNR b KQkq -": [["e5d4", 100]],
		"rnbqkbnr/pp1ppppp/8/2p5/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq -": {
			default: [
				["d7d6", 60],
				["b8c6", 30],
				["e7e6", 10]
			],
			"hyper-defensive": [["e7e6", 60], ["d7d6", 40]],
			defensive: [
				["e7e6", 50],
				["b8c6", 30],
				["d7d6", 20]
			],
			balanced: [
				["d7d6", 60],
				["b8c6", 30],
				["e7e6", 10]
			],
			aggressive: [["d7d6", 70], ["b8c6", 30]],
			"hyper-aggressive": [["d7d6", 65], ["g7g6", 35]]
		},
		"rnbqkbnr/pp1ppppp/8/2p5/3PP3/8/PPP2PPP/RNBQKBNR b KQkq -": [["c5d4", 100]],
		"rnbqkbnr/pp1ppppp/8/2p5/1P2P3/8/P1PPPPPP/RNBQKBNR b KQkq b3": [["c5b4", 100]],
		"rnbqkbnr/pp1ppppp/8/2p5/4PP2/8/PPPP2PP/RNBQKBNR b KQkq f3": [["d7d6", 60], ["b8c6", 40]],
		"rnbqkbnr/pppp1ppp/4p3/8/3PP3/8/PPP2PPP/RNBQKBNR b KQkq -": [["d7d5", 100]],
		"rnbqkbnr/pp1ppppp/2p5/8/3PP3/8/PPP2PPP/RNBQKBNR b KQkq -": [["d7d5", 100]],
		"rnbqkbnr/ppp1pppp/8/3P4/8/8/PPPP1PPP/RNBQKBNR b KQkq -": {
			default: [["d8d5", 70], ["g8f6", 30]],
			"hyper-defensive": [["d8d5", 100]],
			defensive: [["d8d5", 100]],
			balanced: [["d8d5", 70], ["g8f6", 30]],
			aggressive: [["g8f6", 75], ["d8d5", 25]],
			"hyper-aggressive": [["g8f6", 85], ["d8d5", 15]]
		},
		"rnbqkbnr/ppp1pppp/8/3p4/2PP4/8/PP2PPPP/RNBQKBNR b KQkq c3": {
			default: [
				["e7e6", 70],
				["c7c6", 20],
				["d5c4", 10]
			],
			"hyper-defensive": [["c7c6", 60], ["e7e6", 40]],
			defensive: [["e7e6", 60], ["c7c6", 40]],
			balanced: [
				["e7e6", 70],
				["c7c6", 20],
				["d5c4", 10]
			],
			aggressive: [
				["d5c4", 50],
				["e7e6", 30],
				["c7c6", 20]
			],
			"hyper-aggressive": [
				["e7e5", 60],
				["d5c4", 30],
				["b8c6", 10]
			]
		},
		"rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR b KQkq -": [["d5e4", 100]],
		"rnbqkb1r/pppppppp/5n2/8/2PP4/8/PP2PPPP/RNBQKBNR b KQkq c3": {
			default: [
				["e7e6", 50],
				["g7g6", 30],
				["c7c5", 20]
			],
			"hyper-defensive": [["e7e6", 70], ["g7g6", 30]],
			defensive: [["e7e6", 60], ["g7g6", 40]],
			balanced: [
				["e7e6", 50],
				["g7g6", 30],
				["c7c5", 20]
			],
			aggressive: [["g7g6", 70], ["c7c5", 30]],
			"hyper-aggressive": [
				["e7e5", 50],
				["c7c5", 35],
				["g7g6", 15]
			]
		},
		"r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq -": {
			default: [
				["f1c4", 50],
				["f1b5", 35],
				["d2d4", 15]
			],
			"hyper-defensive": [["f1b5", 60], ["b1c3", 40]],
			defensive: [["f1b5", 60], ["f1c4", 40]],
			balanced: [
				["f1c4", 50],
				["f1b5", 35],
				["d2d4", 15]
			],
			aggressive: [["f1c4", 65], ["d2d4", 35]],
			"hyper-aggressive": [["f1c4", 70], ["d2d4", 30]]
		},
		"rnbqkb1r/pppp1ppp/5n2/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq -": {
			default: [["f3e5", 80], ["d2d4", 20]],
			"hyper-defensive": [["f3e5", 100]],
			defensive: [["f3e5", 80], ["d2d4", 20]],
			balanced: [["f3e5", 80], ["d2d4", 20]],
			aggressive: [["f3e5", 70], ["f1c4", 30]],
			"hyper-aggressive": [["f3e5", 70], ["f1c4", 30]]
		},
		"rnbqkbnr/pppp1ppp/8/8/3pP3/8/PPP2PPP/RNBQKBNR w KQkq -": {
			default: [["c2c3", 70], ["g1f3", 30]],
			"hyper-aggressive": [["c2c3", 90], ["g1f3", 10]],
			aggressive: [["c2c3", 75], ["g1f3", 25]]
		},
		"rnbqkbnr/pppp1ppp/8/8/4Pp2/8/PPPP2PP/RNBQKBNR w KQkq -": {
			default: [["g1f3", 80], ["f1c4", 20]],
			"hyper-aggressive": [["f1c4", 60], ["g1f3", 40]]
		},
		"rnbqkbnr/pp2pppp/3p4/2p5/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq -": [["d2d4", 100]],
		"rnbqkbnr/pp1ppppp/8/8/3pP3/8/PPP2PPP/RNBQKBNR w KQkq -": {
			default: [["c2c3", 80], ["g1f3", 20]],
			aggressive: [["c2c3", 90], ["g1f3", 10]],
			"hyper-aggressive": [["c2c3", 90], ["g1f3", 10]]
		},
		"rnbqkbnr/ppp2ppp/4p3/3p4/3PP3/8/PPP2PPP/RNBQKBNR w KQkq -": [["b1c3", 60], ["e4e5", 40]],
		"rnbqkbnr/pp2pppp/2p5/3p4/3PP3/8/PPP2PPP/RNBQKBNR w KQkq -": [["b1c3", 60], ["e4e5", 40]],
		"rnbqkbnr/ppp2ppp/4p3/3p4/2PP4/8/PP2PPPP/RNBQKBNR w KQkq -": [["b1c3", 70], ["g1f3", 30]],
		"rnbqkbnr/ppp1pppp/8/8/4p3/8/PPPP1PPP/RNBQKBNR w KQkq -": [["b1c3", 100]],
		"rnbqkb1r/pppp1ppp/4pn2/8/2PP4/8/PP2PPPP/RNBQKBNR w KQkq -": [["b1c3", 70], ["g1f3", 30]],
		"rnbqkb1r/pppppp1p/5np1/8/2PP4/8/PP2PPPP/RNBQKBNR w KQkq -": [["b1c3", 80], ["g1f3", 20]],
		"rnbqkb1r/pp1ppppp/5n2/2pP4/2P5/8/PP2PPPP/RNBQKBNR b KQkq -": {
			default: [["e7e6", 60], ["b7b5", 40]],
			"hyper-aggressive": [["b7b5", 80], ["e7e6", 20]],
			aggressive: [["b7b5", 60], ["e7e6", 40]]
		},
		"rnbqkb1r/pppp1ppp/5n2/4P3/2P5/8/PP2PPPP/RNBQKBNR b KQkq -": [["f6g4", 100]],
		"rnbqkbnr/ppp2ppp/8/3pP3/2P5/8/PP2PPPP/RNBQKBNR b KQkq -": [["d5d4", 100]],
		"r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R b KQkq -": {
			default: [["f8c5", 50], ["g8f6", 50]],
			"hyper-defensive": [["f8c5", 70], ["g8f6", 30]],
			defensive: [["f8c5", 60], ["g8f6", 40]],
			balanced: [["f8c5", 50], ["g8f6", 50]],
			aggressive: [["g8f6", 70], ["f8c5", 30]],
			"hyper-aggressive": [["g8f6", 90], ["f8c5", 10]]
		},
		"r1bqkbnr/pppp1ppp/2n5/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R b KQkq -": {
			default: [["a7a6", 75], ["g8f6", 25]],
			"hyper-defensive": [["g8f6", 90], ["a7a6", 10]],
			defensive: [["g8f6", 50], ["a7a6", 50]],
			balanced: [["a7a6", 75], ["g8f6", 25]],
			aggressive: [["a7a6", 80], ["f7f5", 20]],
			"hyper-aggressive": [["f7f5", 60], ["a7a6", 40]]
		},
		"r1bqkbnr/pppp1ppp/2n5/4p3/3PP3/5N2/PPP2PPP/RNBQKB1R b KQkq d3": [["e5d4", 100]],
		"rnbqkb1r/pppp1ppp/8/4N3/4P3/8/PPPP1PPP/RNBQKB1R b KQkq -": {
			default: [["d7d6", 85], ["b8c6", 15]],
			"hyper-defensive": [["d7d6", 100]],
			defensive: [["d7d6", 100]],
			balanced: [["d7d6", 85], ["b8c6", 15]],
			aggressive: [["d7d6", 50], ["b8c6", 50]],
			"hyper-aggressive": [["b8c6", 90], ["d7d6", 10]]
		},
		"rnbqkbnr/pppp1ppp/8/8/3pP3/2P5/PP3PPP/RNBQKBNR b KQkq -": {
			default: [["d4c3", 80], ["d7d5", 20]],
			aggressive: [["d4c3", 85], ["d7d5", 15]],
			"hyper-aggressive": [["d4c3", 90], ["d7d5", 10]]
		},
		"rnbqkbnr/ppp1pppp/8/8/4p3/2N5/PPPP1PPP/R1BQKBNR b KQkq -": [["g8f6", 100]],
		"rnbqkbnr/pp2pppp/3p4/8/3pP3/5N2/PPP2PPP/RNBQKB1R w KQkq -": [["f3d4", 100]],
		"rnbqkbnr/pp1ppppp/8/8/4P3/2p5/PP3PPP/RNBQKBNR w KQkq -": [["b1c3", 100]],
		"rnbqkbnr/ppp2ppp/4p3/3p4/2PP4/2N5/PP2PPPP/R1BQKBNR b KQkq -": [["g8f6", 80], ["c7c6", 20]],
		"rnbqkb1r/pppp1ppp/4pn2/8/2PP4/2N5/PP2PPPP/R1BQKBNR b KQkq -": [["f8b4", 70], ["d7d5", 30]],
		"rnbqkb1r/pppppp1p/5np1/8/2PP4/2N5/PP2PPPP/R1BQKBNR b KQkq -": [["d7d5", 50], ["f8g7", 50]],
		"r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq -": {
			default: [
				["d2d3", 60],
				["f3g5", 30],
				["d2d4", 10]
			],
			"hyper-defensive": [["d2d3", 80], ["d2d4", 20]],
			defensive: [["d2d3", 75], ["d2d4", 25]],
			balanced: [
				["d2d3", 60],
				["f3g5", 30],
				["d2d4", 10]
			],
			aggressive: [["f3g5", 70], ["d2d4", 30]],
			"hyper-aggressive": [["f3g5", 85], ["d2d4", 15]]
		},
		"r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq -": {
			default: [
				["c2c3", 60],
				["d2d3", 30],
				["b2b4", 10]
			],
			"hyper-defensive": [["d2d3", 70], ["c2c3", 30]],
			defensive: [["d2d3", 60], ["c2c3", 40]],
			balanced: [
				["c2c3", 60],
				["d2d3", 30],
				["b2b4", 10]
			],
			aggressive: [["b2b4", 60], ["c2c3", 40]],
			"hyper-aggressive": [["b2b4", 85], ["c2c3", 15]]
		},
		"r1bqkbnr/pppp1ppp/2n5/8/2BpP3/5N2/PPP2PPP/RNBQK2R b KQkq -": [["f8c5", 50], ["g8f6", 50]],
		"r1bqkb1r/ppp2ppp/2p5/4P3/4P3/8/PPPP1PPP/RNBQKB1R w KQkq -": [["d2d3", 80], ["b1c3", 20]],
		"rnbqkb1r/ppp1pppp/5n2/8/4p3/2N2P2/PPPP2PP/R1BQKBNR b KQkq -": [["e4f3", 100]],
		"r1bqkb1r/pppp1ppp/2n2n2/4p1N1/2B1P3/8/PPPP1PPP/RNBQK2R b KQkq -": {
			default: [["d7d5", 100]],
			"hyper-defensive": [["d7d5", 100]],
			defensive: [["d7d5", 100]],
			balanced: [["d7d5", 100]],
			aggressive: [["d7d5", 75], ["f8c5", 25]],
			"hyper-aggressive": [["f8c5", 90], ["d7d5", 10]]
		},
		"r1bqk1nr/pppp1ppp/2n5/8/1bB1P3/2P2N2/P2P1PPP/RNBQK2R b KQkq -": [["b4a5", 70], ["b4e7", 30]],
		"rnbqkbnr/pppp1ppp/8/8/2B1P3/8/PB3PPP/RN1QK1NR b KQkq -": [["d7d6", 50], ["g8f6", 50]],
		"rnbqkb1r/pp2pppp/3p1n2/8/3NP3/2N5/PPP2PPP/R1BQKB1R b KQkq -": {
			default: [
				["a7a6", 60],
				["g7g6", 25],
				["b8c6", 15]
			],
			"hyper-defensive": [["a7a6", 50], ["e7e6", 50]],
			defensive: [["e7e6", 50], ["a7a6", 50]],
			balanced: [
				["a7a6", 60],
				["g7g6", 25],
				["b8c6", 15]
			],
			aggressive: [["g7g6", 65], ["a7a6", 35]],
			"hyper-aggressive": [["g7g6", 80], ["a7a6", 20]]
		},
		"rnbqkbnr/pp2pppp/3p4/8/3NP3/8/PPP2PPP/RNBQKB1R b KQkq -": {
			default: [
				["a7a6", 55],
				["g8f6", 30],
				["b8c6", 15]
			],
			"hyper-defensive": [["b8c6", 50], ["g8f6", 50]],
			defensive: [["g8f6", 50], ["b8c6", 50]],
			balanced: [
				["a7a6", 55],
				["g8f6", 30],
				["b8c6", 15]
			],
			aggressive: [
				["g7g6", 55],
				["a7a6", 25],
				["g8f6", 20]
			],
			"hyper-aggressive": [["g7g6", 70], ["a7a6", 30]]
		},
		"rnbqkb1r/pp2pppp/3p1n2/8/3NP3/8/PPP2PPP/RNBQKB1R w KQkq -": {
			default: [
				["b1c3", 70],
				["g2g3", 15],
				["f1c4", 15]
			],
			"hyper-defensive": [["f1c4", 55], ["b1c3", 45]],
			defensive: [["b1c3", 60], ["f1c4", 40]],
			balanced: [
				["b1c3", 70],
				["g2g3", 15],
				["f1c4", 15]
			],
			aggressive: [["b1c3", 60], ["g2g3", 40]],
			"hyper-aggressive": [["g2g3", 60], ["f1c4", 40]]
		},
		"rnbqkbnr/1p2pppp/p2p4/8/3NP3/2N5/PPP2PPP/R1BQKB1R b KQkq -": {
			default: [
				["g8f6", 60],
				["b8d7", 30],
				["e7e6", 10]
			],
			"hyper-defensive": [["b8d7", 60], ["g8f6", 40]],
			defensive: [["b8d7", 55], ["g8f6", 45]],
			balanced: [
				["g8f6", 60],
				["b8d7", 30],
				["e7e6", 10]
			],
			aggressive: [["g8f6", 55], ["b7b5", 45]],
			"hyper-aggressive": [["b7b5", 70], ["g8f6", 30]]
		},
		"rnbqkbnr/pp1p1ppp/4p3/2p5/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq -": {
			default: [["d2d4", 80], ["b1c3", 20]],
			"hyper-defensive": [["d2d4", 85], ["f3e5", 15]],
			defensive: [["d2d4", 90], ["b1c3", 10]],
			balanced: [["d2d4", 80], ["b1c3", 20]],
			aggressive: [["b1c3", 55], ["f3e5", 45]],
			"hyper-aggressive": [["f3e5", 70], ["b1c3", 30]]
		},
		"r1bqkbnr/pp1ppppp/2n5/2p5/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq -": {
			default: [["d2d4", 70], ["c2c3", 30]],
			"hyper-defensive": [["c2c3", 60], ["d2d4", 40]],
			defensive: [["c2c3", 55], ["d2d4", 45]],
			balanced: [["d2d4", 70], ["c2c3", 30]],
			aggressive: [["b1c3", 50], ["d2d4", 50]],
			"hyper-aggressive": [["b1c3", 70], ["g2g3", 30]]
		},
		"r1bqkbnr/pp1ppppp/2n5/2p5/4P3/2N5/PPPP1PPP/R1BQKBNR w KQkq -": {
			default: [["g2g3", 60], ["d2d4", 40]],
			"hyper-defensive": [["g2g3", 65], ["d2d4", 35]],
			defensive: [["g2g3", 70], ["d2d4", 30]],
			balanced: [["g2g3", 60], ["d2d4", 40]],
			aggressive: [["d2d4", 60], ["f1b5", 40]],
			"hyper-aggressive": [["f1b5", 60], ["d2d4", 40]]
		},
		"rnbqkbnr/pp2pppp/8/2pp4/4P3/2P5/PP1P1PPP/RNBQKBNR w KQkq d6": {
			default: [["d2d4", 75], ["g1f3", 25]],
			"hyper-defensive": [["g1f3", 70], ["d2d4", 30]],
			defensive: [["g1f3", 75], ["d2d4", 25]],
			balanced: [["d2d4", 75], ["g1f3", 25]],
			aggressive: [["d2d4", 85], ["f2f4", 15]],
			"hyper-aggressive": [["d2d4", 90], ["f2f4", 10]]
		},
		"rnbqkbnr/pp2pppp/2p5/3p4/3PP3/2N5/PPP2PPP/R1BQKBNR b KQkq -": {
			default: [
				["d5e4", 45],
				["g8f6", 30],
				["e7e5", 15],
				["b8d7", 10]
			],
			"hyper-defensive": [["g8f6", 55], ["d5e4", 45]],
			defensive: [["d5e4", 55], ["g8f6", 45]],
			balanced: [
				["d5e4", 45],
				["g8f6", 30],
				["e7e5", 15],
				["b8d7", 10]
			],
			aggressive: [
				["e7e5", 50],
				["g8f6", 30],
				["c8d7", 20]
			],
			"hyper-aggressive": [["e7e5", 60], ["c8d7", 40]]
		},
		"rnbqkb1r/pp2pppp/2p2n2/3p4/3PP3/2N5/PPP2PPP/R1BQKBNR w KQkq -": {
			default: [
				["g1f3", 60],
				["c1g5", 25],
				["c1f4", 15]
			],
			"hyper-defensive": [["f1e2", 60], ["c1f4", 40]],
			defensive: [["g1f3", 55], ["c1f4", 45]],
			balanced: [
				["g1f3", 60],
				["c1g5", 25],
				["c1f4", 15]
			],
			aggressive: [["g1f3", 60], ["c3d5", 40]],
			"hyper-aggressive": [["c3d5", 70], ["c1g5", 30]]
		},
		"rnbqkbnr/pp2pppp/2p5/3p4/2PPP3/8/PP3PPP/RNBQKBNR b KQkq c3": {
			default: [
				["d5c4", 55],
				["e7e5", 30],
				["g8f6", 15]
			],
			"hyper-defensive": [["e7e5", 60], ["d5c4", 40]],
			defensive: [["e7e5", 65], ["g8f6", 35]],
			balanced: [
				["d5c4", 55],
				["e7e5", 30],
				["g8f6", 15]
			],
			aggressive: [["d5c4", 70], ["e7e5", 30]],
			"hyper-aggressive": [["d5c4", 80], ["e7e5", 20]]
		},
		"rnbqkbnr/ppp2ppp/4p3/3p4/3PP3/2N5/PPP2PPP/R1BQKBNR b KQkq -": {
			default: [
				["g8f6", 40],
				["f8b4", 40],
				["f8e7", 20]
			],
			"hyper-defensive": [["g8f6", 60], ["f8e7", 40]],
			defensive: [["g8f6", 55], ["f8e7", 45]],
			balanced: [
				["g8f6", 40],
				["f8b4", 40],
				["f8e7", 20]
			],
			aggressive: [["f8b4", 65], ["g8f6", 35]],
			"hyper-aggressive": [["f8b4", 80], ["h7h6", 20]]
		},
		"rnbqk1nr/ppp2ppp/4p3/3p4/1b1PP3/2N5/PPP2PPP/R1BQKBNR w KQkq -": {
			default: [
				["g1f3", 45],
				["d1d2", 20],
				["e4d5", 20],
				["a2a3", 15]
			],
			"hyper-defensive": [["d1d2", 60], ["a2a3", 40]],
			defensive: [["a2a3", 65], ["d1d2", 35]],
			balanced: [
				["g1f3", 45],
				["d1d2", 20],
				["e4d5", 20],
				["a2a3", 15]
			],
			aggressive: [["g1f3", 60], ["a2a3", 40]],
			"hyper-aggressive": [["g1f3", 70], ["a2a3", 30]]
		},
		"rnbqkbnr/pp3ppp/4p3/2ppP3/3P4/8/PPP2PPP/RNBQKBNR w KQkq c6": {
			default: [
				["b1c3", 55],
				["c2c3", 25],
				["b1d2", 20]
			],
			"hyper-defensive": [["b1d2", 60], ["c2c3", 40]],
			defensive: [["c2c3", 55], ["b1d2", 45]],
			balanced: [
				["b1c3", 55],
				["c2c3", 25],
				["b1d2", 20]
			],
			aggressive: [["b1c3", 60], ["g1f3", 40]],
			"hyper-aggressive": [["b1c3", 70], ["g1f3", 30]]
		},
		"rnbqkb1r/pppppppp/5n2/8/4P3/8/PPPP1PPP/RNBQKBNR w KQkq -": {
			default: [
				["e4e5", 55],
				["g1f3", 30],
				["f1c4", 15]
			],
			"hyper-defensive": [["e4e5", 70], ["g1f3", 30]],
			defensive: [["e4e5", 65], ["g1f3", 35]],
			balanced: [
				["e4e5", 55],
				["g1f3", 30],
				["f1c4", 15]
			],
			aggressive: [
				["e4e5", 50],
				["d2d4", 35],
				["g1f3", 15]
			],
			"hyper-aggressive": [["d2d4", 60], ["e4e5", 40]]
		},
		"rnbqkbnr/ppp2ppp/8/3pp3/4PP2/8/PPPP2PP/RNBQKBNR w KQkq d6": {
			default: [
				["f4e5", 50],
				["c2c4", 30],
				["g1f3", 20]
			],
			"hyper-defensive": [["e4d5", 60], ["g1f3", 40]],
			defensive: [["e4d5", 65], ["g1f3", 35]],
			balanced: [
				["f4e5", 50],
				["c2c4", 30],
				["g1f3", 20]
			],
			aggressive: [["f4e5", 70], ["c2c4", 30]],
			"hyper-aggressive": [["f4e5", 80], ["c2c4", 20]]
		},
		"rnbqkb1r/ppp1pppp/5n2/3P4/8/8/PPPP1PPP/RNBQKBNR w KQkq -": {
			default: [
				["b1c3", 50],
				["f1c4", 30],
				["d5d6", 20]
			],
			"hyper-defensive": [["b1c3", 70], ["f1c4", 30]],
			defensive: [["b1c3", 65], ["f1c4", 35]],
			balanced: [
				["b1c3", 50],
				["f1c4", 30],
				["d5d6", 20]
			],
			aggressive: [["f1c4", 60], ["b1c3", 40]],
			"hyper-aggressive": [["f1c4", 70], ["b1c3", 30]]
		},
		"rnbqkb1r/pppppppp/5n2/8/3P4/5N2/PPP1PPPP/RNBQKB1R b KQkq -": {
			default: [
				["d7d5", 60],
				["c7c5", 15],
				["g7g6", 10],
				["e7e6", 15]
			],
			"hyper-defensive": [["d7d5", 70], ["e7e6", 30]],
			defensive: [["d7d5", 75], ["e7e6", 25]],
			balanced: [
				["d7d5", 60],
				["c7c5", 15],
				["g7g6", 10],
				["e7e6", 15]
			],
			aggressive: [
				["c7c5", 45],
				["g7g6", 40],
				["d7d5", 15]
			],
			"hyper-aggressive": [["c7c5", 60], ["g7g6", 40]]
		},
		"rnbqkbnr/ppp1pppp/8/3p4/3P4/5N2/PPP1PPPP/RNBQKB1R b KQkq -": {
			default: [
				["g8f6", 65],
				["e7e6", 20],
				["c7c6", 15]
			],
			"hyper-defensive": [["g8f6", 65], ["e7e6", 35]],
			defensive: [["g8f6", 70], ["e7e6", 30]],
			balanced: [
				["g8f6", 65],
				["e7e6", 20],
				["c7c6", 15]
			],
			aggressive: [
				["g8f6", 55],
				["c7c6", 25],
				["c8d7", 20]
			],
			"hyper-aggressive": [["c8d7", 45], ["g8f6", 55]]
		},
		"rnbqkb1r/ppp1pppp/5n2/3p4/3P1B2/5N2/PPP1PPPP/RN1QKB1R b KQkq -": {
			default: [
				["e7e6", 55],
				["c7c6", 25],
				["b8d7", 20]
			],
			"hyper-defensive": [["e7e6", 65], ["c7c6", 35]],
			defensive: [["e7e6", 70], ["c7c6", 30]],
			balanced: [
				["e7e6", 55],
				["c7c6", 25],
				["b8d7", 20]
			],
			aggressive: [["g7g6", 55], ["e7e6", 45]],
			"hyper-aggressive": [["g7g6", 65], ["c8d7", 35]]
		},
		"rnbqkb1r/ppp1pppp/5n2/3p4/3P4/4PN2/PPP2PPP/RNBQKB1R b KQkq -": {
			default: [
				["e7e6", 45],
				["c7c6", 35],
				["c8d7", 20]
			],
			"hyper-defensive": [["e7e6", 60], ["c7c6", 40]],
			defensive: [["e7e6", 65], ["c7c6", 35]],
			balanced: [
				["e7e6", 45],
				["c7c6", 35],
				["c8d7", 20]
			],
			aggressive: [["g7g6", 50], ["e7e6", 50]],
			"hyper-aggressive": [["g7g6", 60], ["e7e6", 40]]
		},
		"rnbqkb1r/pp1ppppp/5n2/2p5/2PP4/8/PP2PPPP/RNBQKBNR w KQkq c6": {
			default: [["d4d5", 80], ["b1c3", 20]],
			"hyper-defensive": [["g1f3", 55], ["b1c3", 45]],
			defensive: [["d4d5", 60], ["g1f3", 40]],
			balanced: [["d4d5", 80], ["b1c3", 20]],
			aggressive: [["d4d5", 70], ["f2f4", 30]],
			"hyper-aggressive": [["d4d5", 60], ["f2f4", 40]]
		},
		"rnbqkb1r/pp1p1ppp/4pn2/2pP4/2P5/2N5/PP2PPPP/R1BQKBNR b KQkq -": {
			default: [["g7g6", 70], ["h7h6", 30]],
			"hyper-defensive": [["f8d6", 50], ["g7g6", 50]],
			defensive: [["g7g6", 60], ["h7h6", 40]],
			balanced: [["g7g6", 70], ["h7h6", 30]],
			aggressive: [["g7g6", 80], ["h7h6", 20]],
			"hyper-aggressive": [["g7g6", 90], ["h7h6", 10]]
		},
		"rnbqkb1r/pp1ppp1p/5np1/2pP4/2P5/8/PP2PPPP/RNBQKBNR w KQkq -": {
			default: [["b1c3", 70], ["g2g3", 30]],
			"hyper-defensive": [["g2g3", 50], ["c1g5", 50]],
			defensive: [["g2g3", 55], ["b1c3", 45]],
			balanced: [["b1c3", 70], ["g2g3", 30]],
			aggressive: [["b2b4", 50], ["b1c3", 50]],
			"hyper-aggressive": [["b2b4", 60], ["c1g5", 40]]
		},
		"rnbqkb1r/p2ppppp/5n2/1ppP4/2P5/2N5/PP2PPPP/R1BQKBNR b KQkq -": {
			default: [
				["a7a6", 60],
				["e7e6", 25],
				["b5c4", 15]
			],
			"hyper-defensive": [
				["e7e6", 45],
				["a7a6", 40],
				["f6g8", 15]
			],
			defensive: [["e7e6", 55], ["a7a6", 45]],
			balanced: [
				["a7a6", 60],
				["e7e6", 25],
				["b5c4", 15]
			],
			aggressive: [["b5c4", 70], ["a7a6", 30]],
			"hyper-aggressive": [["b5c4", 80], ["a7a6", 20]]
		},
		"rnbqkb1r/ppp1pp1p/5np1/3p4/2PP4/2N2N2/PP2PPPP/R1BQKB1R b KQkq -": {
			default: [
				["c7c6", 45],
				["f8g7", 35],
				["g6g5", 20]
			],
			"hyper-defensive": [["f8g7", 60], ["c7c6", 40]],
			defensive: [["f8g7", 65], ["c7c6", 35]],
			balanced: [
				["c7c6", 45],
				["f8g7", 35],
				["g6g5", 20]
			],
			aggressive: [["c7c6", 55], ["g6g5", 45]],
			"hyper-aggressive": [["g6g5", 65], ["c7c6", 35]]
		},
		"rnbqk2r/pppp1ppp/4pn2/8/1bPP4/2N5/PP2PPPP/R1BQKBNR w KQkq -": {
			default: [
				["e2e3", 55],
				["d1d2", 20],
				["g1f3", 15],
				["a2a3", 10]
			],
			"hyper-defensive": [["e2e3", 65], ["d1d2", 35]],
			defensive: [["e2e3", 60], ["a2a3", 40]],
			balanced: [
				["e2e3", 55],
				["d1d2", 20],
				["g1f3", 15],
				["a2a3", 10]
			],
			aggressive: [["g1f3", 60], ["a2a3", 40]],
			"hyper-aggressive": [["g1f3", 70], ["a2a3", 30]]
		},
		"rnbqk2r/pppp1ppp/4pn2/8/1bPP4/2N1P3/PP3PPP/R1BQKBNR b KQkq -": {
			default: [
				["c7c5", 55],
				["b4d6", 25],
				["b8c6", 20]
			],
			"hyper-defensive": [["c7c5", 55], ["b8c6", 45]],
			defensive: [["b8c6", 50], ["c7c5", 50]],
			balanced: [
				["c7c5", 55],
				["b4d6", 25],
				["b8c6", 20]
			],
			aggressive: [["c7c5", 60], ["b4d6", 40]],
			"hyper-aggressive": [["c7c5", 70], ["b4d6", 30]]
		},
		"rnbqk2r/ppppppbp/5np1/8/2PP4/2N5/PP2PPPP/R1BQKBNR w KQkq -": {
			default: [
				["e2e4", 60],
				["g1f3", 25],
				["f2f3", 15]
			],
			"hyper-defensive": [["e2e4", 65], ["g1f3", 35]],
			defensive: [["g1f3", 55], ["e2e4", 45]],
			balanced: [
				["e2e4", 60],
				["g1f3", 25],
				["f2f3", 15]
			],
			aggressive: [["f2f3", 55], ["g1f3", 45]],
			"hyper-aggressive": [["e2e4", 70], ["f2f3", 30]]
		},
		"rnbqk2r/ppp1ppbp/3p1np1/3P4/2P1P3/2N5/PP3PPP/R1BQKBNR b KQkq -": {
			default: [["c7c6", 55], ["e7e5", 45]],
			"hyper-defensive": [["c7c6", 60], ["e7e5", 40]],
			defensive: [["c7c6", 65], ["e7e5", 35]],
			balanced: [["c7c6", 55], ["e7e5", 45]],
			aggressive: [["e7e5", 60], ["c7c6", 40]],
			"hyper-aggressive": [["e7e5", 70], ["c7c6", 30]]
		},
		"rnbqkb1r/pppp1ppp/4pn2/8/2PP4/6P1/PP2PP1P/RNBQKBNR b KQkq -": {
			default: [
				["d7d5", 55],
				["f8b4", 25],
				["g7g6", 20]
			],
			"hyper-defensive": [["d7d5", 60], ["f8e7", 40]],
			defensive: [["d7d5", 65], ["f8e7", 35]],
			balanced: [
				["d7d5", 55],
				["f8b4", 25],
				["g7g6", 20]
			],
			aggressive: [["g7g6", 55], ["d7d5", 45]],
			"hyper-aggressive": [["g7g6", 65], ["f8b4", 35]]
		},
		"rnbqkb1r/p1pp1ppp/1p2pn2/8/2PP4/5N2/PP2PPPP/RNBQKB1R w KQkq -": {
			default: [["b1c3", 60], ["g2g3", 40]],
			"hyper-defensive": [["b1c3", 65], ["e2e3", 35]],
			defensive: [["b1c3", 70], ["g2g3", 30]],
			balanced: [["b1c3", 60], ["g2g3", 40]],
			aggressive: [["g2g3", 55], ["b1c3", 45]],
			"hyper-aggressive": [["g2g3", 70], ["b1c3", 30]]
		},
		"rnbqkb1r/ppp2ppp/4pn2/3p4/2PP4/2N5/PP2PPPP/R1BQKBNR w KQkq -": {
			default: [
				["c1g5", 50],
				["e2e3", 25],
				["e2e4", 15],
				["d1c2", 10]
			],
			"hyper-defensive": [["c1g5", 60], ["d1c2", 40]],
			defensive: [["e2e3", 55], ["d1d2", 45]],
			balanced: [
				["c1g5", 50],
				["e2e3", 25],
				["e2e4", 15],
				["d1c2", 10]
			],
			aggressive: [
				["c1g5", 50],
				["e2e4", 30],
				["c3d5", 20]
			],
			"hyper-aggressive": [["c1g5", 60], ["e2e4", 40]]
		},
		"rnbqkbnr/ppp2ppp/4p3/3p4/2PP4/5N2/PP2PPPP/RNBQKB1R b KQkq -": {
			default: [
				["d5c4", 45],
				["g8f6", 35],
				["f8e7", 20]
			],
			"hyper-defensive": [["f8e7", 60], ["g8f6", 40]],
			defensive: [["g8f6", 55], ["f8e7", 45]],
			balanced: [
				["d5c4", 45],
				["g8f6", 35],
				["f8e7", 20]
			],
			aggressive: [["d5c4", 70], ["g8f6", 30]],
			"hyper-aggressive": [["d5c4", 80], ["g8f6", 20]]
		},
		"rnbqkbnr/ppp1pppp/8/8/2pP4/8/PP2PPPP/RNBQKBNR w KQkq -": {
			default: [
				["e2e3", 55],
				["b1c3", 25],
				["e2e4", 20]
			],
			"hyper-defensive": [["e2e3", 65], ["g1f3", 35]],
			defensive: [["e2e3", 60], ["b1c3", 40]],
			balanced: [
				["e2e3", 55],
				["b1c3", 25],
				["e2e4", 20]
			],
			aggressive: [["b1c3", 60], ["e2e4", 40]],
			"hyper-aggressive": [["e2e4", 65], ["b1c3", 35]]
		},
		"rnbqkbnr/pp2pppp/2p5/3p4/2PP4/8/PP2PPPP/RNBQKBNR w KQkq -": {
			default: [
				["b1c3", 50],
				["g1f3", 30],
				["c1f4", 20]
			],
			"hyper-defensive": [["g1f3", 65], ["b1c3", 35]],
			defensive: [["g1f3", 60], ["b1c3", 40]],
			balanced: [
				["b1c3", 50],
				["g1f3", 30],
				["c1f4", 20]
			],
			aggressive: [["b1c3", 60], ["c4d5", 40]],
			"hyper-aggressive": [["c4d5", 65], ["b1c3", 35]]
		},
		"rnbqkb1r/pp2pppp/2p2n2/3p4/2PP4/2N5/PP2PPPP/R1BQKBNR w KQkq -": {
			default: [
				["e2e3", 55],
				["c1g5", 20],
				["a2a4", 15],
				["c4d5", 10]
			],
			"hyper-defensive": [["e2e3", 70], ["c4d5", 30]],
			defensive: [["e2e3", 65], ["c4d5", 35]],
			balanced: [
				["e2e3", 55],
				["c1g5", 20],
				["a2a4", 15],
				["c4d5", 10]
			],
			aggressive: [["c1g5", 55], ["c4c5", 45]],
			"hyper-aggressive": [["c4c5", 60], ["a2a4", 40]]
		},
		"r1bqkbnr/1ppp1ppp/p1n5/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R w KQkq -": {
			default: [
				["b5a4", 55],
				["e1h1", 25],
				["b1c3", 20]
			],
			"hyper-defensive": [["b5a4", 60], ["e1h1", 40]],
			defensive: [["e1h1", 60], ["b5a4", 40]],
			balanced: [
				["b5a4", 55],
				["e1h1", 25],
				["b1c3", 20]
			],
			aggressive: [["b5c6", 55], ["b1c3", 45]],
			"hyper-aggressive": [["b5c6", 65], ["f3e5", 35]]
		},
		"r1bqkb1r/pppp1ppp/2n2n2/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R w KQkq -": {
			default: [
				["e1h1", 65],
				["d2d4", 20],
				["b1c3", 15]
			],
			"hyper-defensive": [["e1h1", 70], ["d2d4", 30]],
			defensive: [["e1h1", 65], ["d2d4", 35]],
			balanced: [
				["e1h1", 65],
				["d2d4", 20],
				["b1c3", 15]
			],
			aggressive: [["d2d4", 55], ["b5c6", 45]],
			"hyper-aggressive": [["b5c6", 65], ["d2d4", 35]]
		},
		"r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/3P1N2/PPP2PPP/RNBQK2R b KQkq -": {
			default: [
				["g8f6", 50],
				["d7d6", 30],
				["c6b4", 20]
			],
			"hyper-defensive": [["d7d6", 60], ["g8f6", 40]],
			defensive: [["d7d6", 65], ["g8f6", 35]],
			balanced: [
				["g8f6", 50],
				["d7d6", 30],
				["c6b4", 20]
			],
			aggressive: [["g8f6", 55], ["b7b6", 45]],
			"hyper-aggressive": [["g8f6", 65], ["d7d5", 35]]
		},
		"r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/3P1N2/PPP2PPP/RNBQK2R b KQkq -": {
			default: [
				["d7d6", 50],
				["f6e4", 25],
				["c6b4", 25]
			],
			"hyper-defensive": [["d7d6", 70], ["c6b4", 30]],
			defensive: [["d7d6", 65], ["c6b4", 35]],
			balanced: [
				["d7d6", 50],
				["f6e4", 25],
				["c6b4", 25]
			],
			aggressive: [["f6e4", 60], ["d7d6", 40]],
			"hyper-aggressive": [["f6e4", 75], ["d7d6", 25]]
		},
		"rnbqkb1r/pppp1ppp/5n2/4p3/4P3/2N5/PPPP1PPP/R1BQKBNR w KQkq -": {
			default: [
				["g1f3", 55],
				["f1c4", 30],
				["d2d4", 15]
			],
			"hyper-defensive": [["g1f3", 70], ["d2d4", 30]],
			defensive: [["g1f3", 65], ["d2d4", 35]],
			balanced: [
				["g1f3", 55],
				["f1c4", 30],
				["d2d4", 15]
			],
			aggressive: [["f1c4", 50], ["d2d4", 50]],
			"hyper-aggressive": [["f2f4", 50], ["d2d4", 50]]
		},
		"rnbqkbnr/pppp1ppp/8/4p3/2B1P3/8/PPPP1PPP/RNBQK1NR b KQkq -": {
			default: [
				["g8f6", 45],
				["f8c5", 35],
				["b8c6", 20]
			],
			"hyper-defensive": [["g8f6", 60], ["f8c5", 40]],
			defensive: [["g8f6", 55], ["f8c5", 45]],
			balanced: [
				["g8f6", 45],
				["f8c5", 35],
				["b8c6", 20]
			],
			aggressive: [["f8c5", 55], ["b8c6", 45]],
			"hyper-aggressive": [["b8c6", 60], ["d7d5", 40]]
		},
		"rnbqkbnr/pppp1ppp/8/8/4Pp2/5N2/PPPP2PP/RNBQKB1R b KQkq -": {
			default: [
				["g7g5", 55],
				["g7g6", 20],
				["g8h6", 15],
				["h7h6", 10]
			],
			"hyper-defensive": [["h7h6", 55], ["g8h6", 45]],
			defensive: [["h7h6", 60], ["g7g6", 40]],
			balanced: [
				["g7g5", 55],
				["g7g6", 20],
				["g8h6", 15],
				["h7h6", 10]
			],
			aggressive: [["g7g5", 75], ["g8h6", 25]],
			"hyper-aggressive": [["g7g5", 85], ["g8h6", 15]]
		},
		"r1bqkbnr/pppp1ppp/2n5/8/3NP3/8/PPP2PPP/RNBQKB1R b KQkq -": {
			default: [["g8f6", 65], ["f8c5", 35]],
			"hyper-defensive": [["f8c5", 65], ["g8f6", 35]],
			defensive: [["f8c5", 60], ["g8f6", 40]],
			balanced: [["g8f6", 65], ["f8c5", 35]],
			aggressive: [["g8f6", 70], ["f8c5", 30]],
			"hyper-aggressive": [["g8f6", 80], ["c6e5", 20]]
		},
		"rnbqkbnr/pppp1ppp/4p3/8/2P5/8/PP1PPPPP/RNBQKBNR w KQkq -": {
			default: [
				["b1c3", 45],
				["g1f3", 30],
				["g2g3", 25]
			],
			"hyper-defensive": [["g2g3", 55], ["g1f3", 45]],
			defensive: [["g2g3", 60], ["e2e3", 40]],
			balanced: [
				["b1c3", 45],
				["g1f3", 30],
				["g2g3", 25]
			],
			aggressive: [["e2e4", 55], ["b1c3", 45]],
			"hyper-aggressive": [["e2e4", 65], ["b1c3", 35]]
		},
		"rnbqkbnr/ppp1pppp/8/3p4/2P5/8/PP1PPPPP/RNBQKBNR w KQkq d6": {
			default: [
				["g1f3", 45],
				["b1c3", 30],
				["c4d5", 25]
			],
			"hyper-defensive": [["g1f3", 60], ["g2g3", 40]],
			defensive: [["g1f3", 65], ["e2e3", 35]],
			balanced: [
				["g1f3", 45],
				["b1c3", 30],
				["c4d5", 25]
			],
			aggressive: [["c4d5", 60], ["b1c3", 40]],
			"hyper-aggressive": [["c4d5", 75], ["b1c3", 25]]
		},
		"rnbqkbnr/pppppp1p/6p1/8/2P5/8/PP1PPPPP/RNBQKBNR w KQkq -": {
			default: [
				["b1c3", 55],
				["g1f3", 25],
				["g2g3", 20]
			],
			"hyper-defensive": [["g2g3", 60], ["g1f3", 40]],
			defensive: [["g2g3", 65], ["g1f3", 35]],
			balanced: [
				["b1c3", 55],
				["g1f3", 25],
				["g2g3", 20]
			],
			aggressive: [["e2e4", 55], ["b1c3", 45]],
			"hyper-aggressive": [["e2e4", 70], ["b1c3", 30]]
		},
		"r1bqkbnr/pppppppp/2n5/8/2P5/8/PP1PPPPP/RNBQKBNR w KQkq -": {
			default: [
				["b1c3", 50],
				["g1f3", 30],
				["g2g3", 20]
			],
			"hyper-defensive": [["g2g3", 60], ["g1f3", 40]],
			defensive: [["g1f3", 60], ["e2e3", 40]],
			balanced: [
				["b1c3", 50],
				["g1f3", 30],
				["g2g3", 20]
			],
			aggressive: [["e2e4", 60], ["b1c3", 40]],
			"hyper-aggressive": [["e2e4", 75], ["b1c3", 25]]
		},
		"rnbqkbnr/pp1ppppp/2p5/8/8/5N2/PPPPPPPP/RNBQKB1R w KQkq -": {
			default: [
				["d2d4", 55],
				["c2c4", 25],
				["g2g3", 20]
			],
			"hyper-defensive": [["g2g3", 60], ["d2d4", 40]],
			defensive: [["d2d4", 65], ["e2e3", 35]],
			balanced: [
				["d2d4", 55],
				["c2c4", 25],
				["g2g3", 20]
			],
			aggressive: [["d2d4", 60], ["c2c4", 40]],
			"hyper-aggressive": [["c2c4", 70], ["d2d4", 30]]
		},
		"r1bqkbnr/pppppppp/2n5/8/8/5N2/PPPPPPPP/RNBQKB1R w KQkq -": {
			default: [
				["d2d4", 50],
				["c2c4", 30],
				["b2b4", 20]
			],
			"hyper-defensive": [["c2c4", 55], ["e2e3", 45]],
			defensive: [["d2d4", 60], ["c2c4", 40]],
			balanced: [
				["d2d4", 50],
				["c2c4", 30],
				["b2b4", 20]
			],
			aggressive: [["b2b4", 55], ["d2d4", 45]],
			"hyper-aggressive": [["b2b4", 70], ["d2d4", 30]]
		},
		"rnbqkbnr/pppp1ppp/8/4p3/2P5/8/PP1PPPPP/RNBQKBNR w KQkq e6": {
			default: [
				["b1c3", 45],
				["g1f3", 35],
				["g2g3", 20]
			],
			"hyper-defensive": [["g1f3", 55], ["g2g3", 45]],
			defensive: [["g2g3", 50], ["g1f3", 50]],
			balanced: [
				["b1c3", 45],
				["g1f3", 35],
				["g2g3", 20]
			],
			aggressive: [["b1c3", 55], ["g2g3", 45]],
			"hyper-aggressive": [["b1c3", 60], ["e2e4", 40]]
		},
		"rnbqkbnr/pppp1ppp/8/4p3/2P5/2N5/PP1PPPPP/R1BQKBNR b KQkq -": {
			default: [
				["g8f6", 45],
				["b8c6", 30],
				["g7g6", 25]
			],
			"hyper-defensive": [["b8c6", 55], ["g7g6", 45]],
			defensive: [["g7g6", 60], ["b8c6", 40]],
			balanced: [
				["g8f6", 45],
				["b8c6", 30],
				["g7g6", 25]
			],
			aggressive: [["g8f6", 60], ["b8c6", 40]],
			"hyper-aggressive": [["g8f6", 70], ["f8e7", 30]]
		},
		"rnbqkb1r/pppppppp/5n2/8/2P5/8/PP1PPPPP/RNBQKBNR w KQkq -": {
			default: [
				["b1c3", 50],
				["g2g3", 30],
				["d2d4", 20]
			],
			"hyper-defensive": [["g2g3", 55], ["b1c3", 45]],
			defensive: [["b1c3", 55], ["g2g3", 45]],
			balanced: [
				["b1c3", 50],
				["g2g3", 30],
				["d2d4", 20]
			],
			aggressive: [["d2d4", 55], ["b1c3", 45]],
			"hyper-aggressive": [["d2d4", 65], ["b1c3", 35]]
		},
		"rnbqkbnr/pp1ppppp/8/2p5/2P5/8/PP1PPPPP/RNBQKBNR w KQkq c6": {
			default: [
				["b1c3", 50],
				["e2e4", 30],
				["g2g3", 20]
			],
			"hyper-defensive": [["g2g3", 55], ["b1c3", 45]],
			defensive: [["b1c3", 55], ["g2g3", 45]],
			balanced: [
				["b1c3", 50],
				["e2e4", 30],
				["g2g3", 20]
			],
			aggressive: [["e2e4", 60], ["b1c3", 40]],
			"hyper-aggressive": [["e2e4", 75], ["b1c3", 25]]
		},
		"rnbqkbnr/ppp1pppp/8/3p4/8/5N2/PPPPPPPP/RNBQKB1R w KQkq d6": {
			default: [
				["d2d4", 55],
				["c2c4", 25],
				["g2g3", 20]
			],
			"hyper-defensive": [["g2g3", 60], ["c2c4", 40]],
			defensive: [["c2c4", 55], ["d2d4", 45]],
			balanced: [
				["d2d4", 55],
				["c2c4", 25],
				["g2g3", 20]
			],
			aggressive: [
				["e2e4", 45],
				["c2c4", 35],
				["d2d4", 20]
			],
			"hyper-aggressive": [["e2e4", 55], ["c2c4", 45]]
		},
		"rnbqkb1r/pppppppp/5n2/8/8/5N2/PPPPPPPP/RNBQKB1R w KQkq -": {
			default: [
				["c2c4", 45],
				["d2d4", 30],
				["g2g3", 25]
			],
			"hyper-defensive": [["g2g3", 55], ["c2c4", 45]],
			defensive: [["c2c4", 55], ["d2d4", 45]],
			balanced: [
				["c2c4", 45],
				["d2d4", 30],
				["g2g3", 25]
			],
			aggressive: [
				["d2d4", 45],
				["f3g5", 30],
				["g2g3", 25]
			],
			"hyper-aggressive": [["d2d4", 55], ["f3g5", 45]]
		},
		"rnbqkbnr/pp1ppppp/8/2p5/8/5N2/PPPPPPPP/RNBQKB1R w KQkq c6": {
			default: [
				["e2e4", 55],
				["b1c3", 25],
				["d2d4", 20]
			],
			"hyper-defensive": [["d2d4", 55], ["g2g3", 45]],
			defensive: [["d2d4", 60], ["b1c3", 40]],
			balanced: [
				["e2e4", 55],
				["b1c3", 25],
				["d2d4", 20]
			],
			aggressive: [["e2e4", 70], ["b1c3", 30]],
			"hyper-aggressive": [["e2e4", 85], ["b1c3", 15]]
		}
	};
	function normalizeEpd(fen) {
		return toFourFieldFen(fen);
	}
	function bookKey(epd) {
		return `${epd.split(" ").slice(0, 3).join(" ")} -`;
	}
	var EPD_INDEX = (() => {
		const index = {};
		for (const [epd, entry] of Object.entries(EPD_BOOK)) {
			const key = bookKey(epd);
			if (index[key]) throw new Error(`duplicate opening book key: ${key}`);
			index[key] = entry;
		}
		return index;
	})();
	function getCandidatesForPosition(epd, style = "balanced") {
		const entry = EPD_INDEX[bookKey(epd)];
		if (!entry) return null;
		if (Array.isArray(entry)) return entry;
		const styleCandidates = entry[style];
		if (styleCandidates && styleCandidates.length > 0) return styleCandidates;
		return entry.default ?? entry.balanced ?? null;
	}
	function lookupBookMove(fen, styleOrRng, rng) {
		let style = "balanced";
		let rand = rng ?? Math.random;
		if (typeof styleOrRng === "function") rand = styleOrRng;
		else if (styleOrRng !== void 0) style = styleOrRng;
		const candidates = getCandidatesForPosition(normalizeEpd(fen), style);
		if (!candidates || candidates.length === 0) return null;
		const totalWeight = candidates.reduce((sum, [, w]) => sum + w, 0);
		let threshold = rand() * totalWeight;
		for (const [move, weight] of candidates) {
			threshold -= weight;
			if (threshold <= 0) return move;
		}
		return candidates[0][0];
	}
	var VALUES = {
		pawn: 100,
		knight: 310,
		bishop: 330,
		rook: 500,
		queen: 950,
		king: 0
	};
	function pressure(pos, color) {
		const king = pos.board.kingOf(opposite(color));
		if (king === void 0) return 0;
		const zone = kingAttacks(king).with(king);
		let score = 0;
		for (const [square, piece] of pos.board) {
			if (piece.color !== color || piece.role === "king") continue;
			const reached = attacks(piece, square, pos.board.occupied);
			score += reached.intersect(zone).size() * (piece.role === "pawn" ? 3 : 2);
			for (const target of reached.intersect(pos.board[opposite(color)])) {
				const role = pos.board.getRole(target);
				if (role && VALUES[role] > VALUES[piece.role]) score += 2;
			}
		}
		return score;
	}
	function legalMoves(pos, chess960) {
		const moves = [];
		for (const [from, dests] of pos.allDests()) for (const to of dests) {
			const promotion = pos.board.getRole(from) === "pawn" && (to < 8 || to >= 56);
			for (const role of promotion ? [
				"queen",
				"rook",
				"bishop",
				"knight"
			] : [void 0]) moves.push(makeEngineUci(pos, {
				from,
				to,
				...role ? { promotion: role } : {}
			}, chess960));
		}
		return moves;
	}
	function features(pos, uci, pv) {
		const move = parseEngineUci(pos, uci);
		if (!move || !pos.isLegal(move) || !("from" in move)) return null;
		const color = pos.turn;
		const piece = pos.board.get(move.from);
		if (!piece) return null;
		const after = pos.clone();
		after.play(move);
		const beforePressure = pressure(pos, color);
		const afterPressure = pressure(after, color);
		const offered = piece.role !== "king" && after.kingAttackers(move.to, opposite(color), after.board.occupied).nonEmpty();
		const pawnContact = piece.role === "pawn" && attacks(piece, move.to, after.board.occupied).intersect(after.board[opposite(color)]).nonEmpty();
		const continuation = after.clone();
		const futurePressure = [];
		const pvMoves = pv?.trim().split(/\s+/) ?? [];
		if (pvMoves[0] === uci) for (const reply of pvMoves.slice(1, 5)) {
			const next = parseEngineUci(continuation, reply);
			if (!next || !continuation.isLegal(next)) break;
			const mover = continuation.turn;
			continuation.play(next);
			if (mover === color) futurePressure.push(pressure(continuation, color));
		}
		const sustained = futurePressure.length ? 3 * futurePressure.reduce((sum, value) => sum + value, 0) / futurePressure.length : 0;
		return {
			aggression: sustained + afterPressure + 2 * (afterPressure - beforePressure) + (after.isCheck() ? 4 : 0) + (pawnContact ? 3 : 0) + (offered && afterPressure > beforePressure ? 3 : 0),
			sustained
		};
	}
	function discoverMadmanMoves(fen, existing, variant) {
		const pos = loadPosition(fen, variant);
		if (!pos) return [];
		return legalMoves(pos, getVariantDefinition(variant)?.chess960 ?? false).filter((uci) => !existing.includes(uci)).map((uci) => ({
			uci,
			score: features(pos, uci)?.aggression ?? -1e400
		})).sort((a, b) => b.score - a.score || a.uci.localeCompare(b.uci)).slice(0, 4).map(({ uci }) => uci);
	}
	function selectMadmanMove(fen, lines, options = {}) {
		const pos = loadPosition(fen, options.variant);
		if (!pos) return null;
		const candidates = lines.flatMap((line) => {
			const feature = features(pos, line.uci, line.pv);
			const cp = line.evaluation.cp;
			const mate = line.evaluation.mate;
			if (!feature || !Number.isFinite(cp) && !Number.isFinite(mate)) return [];
			return [{
				line,
				...feature,
				aggression: feature.aggression + (options.verifiedOffers?.has(line.uci) ? 20 : 0)
			}];
		});
		if (!candidates.length) return null;
		const winning = candidates.filter(({ line }) => (line.evaluation.mate ?? 0) > 0).sort((a, b) => (a.line.evaluation.mate ?? 0) - (b.line.evaluation.mate ?? 0));
		const scored = candidates.filter(({ line }) => Number.isFinite(line.evaluation.cp)).sort((a, b) => (b.line.evaluation.cp ?? 0) - (a.line.evaluation.cp ?? 0));
		const comparable = candidates.length === lines.length && new Set(lines.map((line) => line.uci)).size === lines.length && candidates.every(({ line }) => line.depth === candidates[0].line.depth);
		const baseline = winning[0] ?? (comparable && candidates[0].line.depth >= (options.minimumDepth ?? 6) ? scored[0] : candidates[0]) ?? candidates[0];
		let chosen = baseline;
		if (comparable && !winning.length && scored.length && baseline.line.depth >= (options.minimumDepth ?? 6)) {
			const maxLoss = 120;
			const eligible = scored.filter(({ line }) => line.depth === baseline.line.depth && (baseline.line.evaluation.cp ?? 0) - (line.evaluation.cp ?? 0) <= maxLoss);
			eligible.sort((a, b) => b.aggression - a.aggression || b.sustained - a.sustained || (b.line.evaluation.cp ?? 0) - (a.line.evaluation.cp ?? 0));
			chosen = eligible[0] ?? baseline;
		}
		return {
			chosenLine: chosen.line,
			lines: [chosen.line, ...lines.filter((line) => line.uci !== chosen.line.uci)],
			cpLoss: winning.length ? 0 : Math.max(0, (baseline.line.evaluation.cp ?? 0) - (chosen.line.evaluation.cp ?? 0)),
			aggression: chosen.aggression,
			captureMoves: capturesOfOfferedPiece(fen, chosen.line.uci, options.variant),
			verifiedOffer: options.verifiedOffers?.has(chosen.line.uci) ?? false
		};
	}
	function capturesOfOfferedPiece(fen, uci, variant) {
		const pos = loadPosition(fen, variant);
		if (!pos) return [];
		const move = parseEngineUci(pos, uci);
		if (!move || !pos.isLegal(move) || !("from" in move) || pos.board.getRole(move.from) === "king") return [];
		const color = pos.turn;
		pos.play(move);
		return legalMoves(pos, getVariantDefinition(variant)?.chess960 ?? false).filter((reply) => {
			const capture = parseEngineUci(pos, reply);
			return capture && (capture.to === move.to && pos.board.getColor(move.to) === color || "from" in capture && pos.board.getRole(capture.from) === "pawn" && capture.to === pos.epSquare && pos.board.getRole(move.to) === "pawn");
		});
	}
	async function analyzeMadman(fen, baseline, request, analyze = getAnalysis) {
		request.signal.throwIfAborted();
		const lines = baseline.multiPv?.length ? baseline.multiPv : [{
			uci: baseline.uci,
			pv: baseline.pv,
			evaluation: baseline.score,
			depth: 0,
			multipv: 1
		}];
		const options = { variant: request.variant };
		const anchor = lines.find((line) => line.uci === baseline.uci);
		const fallback = selectMadmanMove(fen, [{
			uci: baseline.uci,
			pv: baseline.pv,
			evaluation: baseline.score,
			depth: anchor?.depth ?? 0,
			multipv: 1
		}], options);
		if ((baseline.score.mate ?? 0) > 0) return fallback;
		let selection = lines.length === (request.expectedCount ?? lines.length) && !!anchor && anchor.depth >= 6 && Number.isFinite(baseline.score.cp) && Number.isFinite(anchor.evaluation.cp) && Math.abs((baseline.score.cp ?? 0) - (anchor.evaluation.cp ?? 0)) <= 120 ? selectMadmanMove(fen, lines, options) : fallback;
		if (selection && Number.isFinite(baseline.score.cp)) {
			const loss = Math.max(selection.cpLoss, (baseline.score.cp ?? 0) - (selection.chosenLine.evaluation.cp ?? 0));
			selection = loss <= 120 ? {
				...selection,
				cpLoss: Math.max(0, loss)
			} : fallback;
		}
		if (selection?.chosenLine.uci === baseline.uci) selection = fallback;
		const remaining = () => Math.floor(request.deadline - performance.now());
		const pos = loadPosition(fen, request.variant);
		if (!selection || !pos || remaining() < 8) return selection;
		const proposals = discoverMadmanMoves(fen, lines.map((line) => line.uci), request.variant);
		if (request.bookMove && !lines.some((line) => line.uci === request.bookMove)) {
			const move = parseEngineUci(pos, request.bookMove);
			if (move && pos.isLegal(move)) proposals.unshift(request.bookMove);
		}
		const searchMoves = [...new Set([baseline.uci, ...proposals])].slice(0, 5);
		if (request.budget >= 80 && remaining() >= 8 && searchMoves.length > 1 && Number.isFinite(anchor?.evaluation.cp)) try {
			const probe = await analyze(fen, request.depth, Math.max(1, Math.floor(remaining() * .75)), request.signal, request.history, void 0, request.variant, searchMoves.length, searchMoves.length, void 0, {
				searchMoves,
				deadline: request.deadline
			});
			request.signal.throwIfAborted();
			const batch = probe.multiPv;
			const batchAnchor = batch?.find((line) => line.uci === baseline.uci);
			if (probe.success && batch && batch.length === searchMoves.length && batchAnchor && batchAnchor.depth >= 6 && Number.isFinite(batchAnchor.evaluation.cp) && Math.abs((batchAnchor.evaluation.cp ?? 0) - (anchor?.evaluation.cp ?? 0)) <= 120 && batch.every((line) => searchMoves.includes(line.uci) && line.depth === batchAnchor.depth && Number.isFinite(line.evaluation.cp)) && new Set(batch.map((line) => line.uci)).size === batch.length) {
				const discovered = selectMadmanMove(fen, batch, options);
				const loss = discovered ? Math.max(discovered.cpLoss, (anchor?.evaluation.cp ?? 0) - (discovered.chosenLine.evaluation.cp ?? 0), (baseline.score.cp ?? 0) - (discovered.chosenLine.evaluation.cp ?? 0)) : 1e400;
				if (discovered && loss <= 120 && discovered.aggression > selection.aggression) selection = {
					...discovered,
					cpLoss: Math.max(0, loss)
				};
			}
		} catch (error) {
			if (request.signal.aborted) throw error;
		}
		if (request.budget >= 400 && remaining() >= 20 && selection.captureMoves.length > 0 && Number.isFinite(selection.chosenLine.evaluation.cp)) {
			const move = parseEngineUci(pos, selection.chosenLine.uci);
			if (!move || !pos.isLegal(move)) return selection;
			pos.play(move);
			const captureMoves = selection.captureMoves;
			try {
				const history = request.history ? {
					...request.history,
					moves: [...request.history.moves, selection.chosenLine.uci]
				} : void 0;
				const probe = await analyze(makeFen(pos.toSetup()), Math.min(request.depth, 10), Math.max(1, remaining()), request.signal, history, void 0, request.variant, 1, captureMoves.length, void 0, {
					searchMoves: captureMoves,
					deadline: request.deadline
				});
				request.signal.throwIfAborted();
				if (probe.success && probe.depth >= 6 && captureMoves.includes(probe.bestmove) && Number.isFinite(probe.evaluation.cp) && -(probe.evaluation.cp ?? 0) - (selection.chosenLine.evaluation.cp ?? 0) >= 100) selection = {
					...selection,
					verifiedOffer: true
				};
			} catch (error) {
				if (request.signal.aborted) throw error;
			}
		}
		return selection;
	}
	function evaluationToCentipawns(evaluation, mateCap = 1e4) {
		if (typeof evaluation?.mate === "number") {
			const penalty = Math.min(1e3, Math.abs(evaluation.mate) * 10);
			return evaluation.mate > 0 ? mateCap - penalty : -mateCap + penalty;
		}
		return evaluation?.cp ?? 0;
	}
	function fenKey(fen) {
		return fen.trim().split(/\s+/).slice(0, 3).join(" ");
	}
	function dest(uci) {
		return uci.slice(2, 4);
	}
	function isRecaptureChain(pv) {
		return pv.length >= 3 && dest(pv[0]) === dest(pv[1]) && dest(pv[2]) === dest(pv[1]);
	}
	function isLegalMove(fen, uci, variant) {
		const position = loadPosition(fen, variant, "standard");
		if (!position) return false;
		return parseEngineUci(position, uci) !== null;
	}
	function resolveArmedTriggerFen(startFen, movesBeforeTrigger, triggerUci, replyUci, variant) {
		const position = loadPosition(startFen, variant, "standard");
		if (!position) return null;
		for (const uci of movesBeforeTrigger) {
			const move = parseEngineUci(position, uci);
			if (!move) return null;
			position.play(move);
		}
		const triggerMove = parseEngineUci(position, triggerUci);
		if (!triggerMove) return null;
		position.play(triggerMove);
		if (!parseEngineUci(position, replyUci)) return null;
		return fenKey(makeFen(position.toSetup()));
	}
	var ROLE_VALUES = {
		pawn: 1,
		knight: 3,
		bishop: 3,
		rook: 5,
		queen: 9,
		king: 100
	};
	function populateRecaptureFallbacks(posAfterOurMove, byExpectedFen) {
		for (const [from, dests] of posAfterOurMove.allDests()) for (const to of dests) {
			const movingPiece = posAfterOurMove.board.get(from);
			const targetPiece = posAfterOurMove.board.get(to);
			if (!(targetPiece !== void 0 && targetPiece.color !== posAfterOurMove.turn || to === posAfterOurMove.epSquare && movingPiece?.role === "pawn")) continue;
			const oppMove = movingPiece?.role === "pawn" && (squareRank(to) === 0 || squareRank(to) === 7) ? {
				from,
				to,
				promotion: "queen"
			} : {
				from,
				to
			};
			const attackerVal = movingPiece ? ROLE_VALUES[movingPiece.role] ?? 0 : 0;
			const nextPos = posAfterOurMove.clone();
			nextPos.play(oppMove);
			let bestRecaptureUci = null;
			let lowestVal = 1e400;
			for (const [rFrom, rDests] of nextPos.allDests()) if (rDests.has(to)) {
				const role = nextPos.board.get(rFrom)?.role ?? "king";
				const val = ROLE_VALUES[role] ?? 99;
				if (val < lowestVal) {
					lowestVal = val;
					bestRecaptureUci = role === "pawn" && (squareRank(to) === 0 || squareRank(to) === 7) ? makeUci({
						from: rFrom,
						to,
						promotion: "queen"
					}) : makeUci({
						from: rFrom,
						to
					});
				}
			}
			if (bestRecaptureUci) {
				if (!nextPos.kingAttackers(to, opposite(nextPos.turn), nextPos.board.occupied).nonEmpty() || lowestVal <= attackerVal) {
					const key = fenKey(makeFen(nextPos.toSetup()));
					byExpectedFen.set(key, bestRecaptureUci);
				}
			}
		}
	}
	function selectOwnTurnChainPremove(startFen, lines, variant) {
		if (!lines || lines.length === 0) return { bestMoveUci: "" };
		const pv1 = lines[0];
		const pv1Moves = pv1.pv ? pv1.pv.trim().split(/\s+/) : [];
		let chosen = pv1;
		let chosenMoves = pv1Moves;
		const pv1ForcedMate = typeof pv1.evaluation.mate === "number" && pv1.evaluation.mate > 0;
		if (lines.length > 1 && !pv1ForcedMate) {
			const pv2 = lines[1];
			const pv2Moves = pv2.pv ? pv2.pv.trim().split(/\s+/) : [];
			const pv1IsChain = isRecaptureChain(pv1Moves);
			const pv2IsChain = isRecaptureChain(pv2Moves);
			if (!pv1IsChain && pv2IsChain) {
				if (evaluationToCentipawns(pv1.evaluation) - evaluationToCentipawns(pv2.evaluation) <= 120) {
					chosen = pv2;
					chosenMoves = pv2Moves;
				}
			}
		}
		const bestMoveUci = chosen.uci || chosenMoves[0] || "";
		if (!bestMoveUci) return { bestMoveUci: "" };
		const byExpectedFen = new Map();
		const pos = loadPosition(startFen, variant, "standard");
		if (pos) {
			const parsedOurMove = parseEngineUci(pos, bestMoveUci);
			if (parsedOurMove) {
				pos.play(parsedOurMove);
				populateRecaptureFallbacks(pos, byExpectedFen);
				for (const line of lines) {
					const moves = line.pv ? line.pv.trim().split(/\s+/) : [];
					if (moves.length >= 3 && (moves[0] === bestMoveUci || line === chosen)) {
						const triggerUci = moves[1];
						const replyUci = moves[2];
						const triggerFen = resolveArmedTriggerFen(startFen, [bestMoveUci], triggerUci, replyUci, variant);
						if (triggerFen) byExpectedFen.set(triggerFen, replyUci);
					}
				}
			}
		}
		return {
			bestMoveUci,
			...byExpectedFen.size > 0 ? { armed: { byExpectedFen } } : {}
		};
	}
	function selectBookPremoveReplies(nextFen, style = "balanced", rng = () => 0) {
		const pos = loadPosition(nextFen, "standard", "standard");
		if (!pos) return null;
		const byExpectedFen = new Map();
		for (const [from, dests] of pos.allDests()) {
			const isPawn = pos.board.get(from)?.role === "pawn";
			for (const to of dests) {
				const oppMove = isPawn && (squareRank(to) === 0 || squareRank(to) === 7) ? {
					from,
					to,
					promotion: "queen"
				} : {
					from,
					to
				};
				const p = pos.clone();
				p.play(oppMove);
				const oppFen = makeFen(p.toSetup());
				const reply = lookupBookMove(oppFen, style, rng);
				if (reply) byExpectedFen.set(fenKey(oppFen), reply);
			}
		}
		return byExpectedFen.size > 0 ? { byExpectedFen } : null;
	}
	function selectOpponentTurnPremove(opponentTurnFen, lines, variant) {
		if (!lines || lines.length === 0) return null;
		const byExpectedFen = new Map();
		const topLines = lines.slice(0, 6);
		for (const line of topLines) {
			const pvMoves = line.pv ? line.pv.trim().split(/\s+/) : [];
			if (pvMoves.length < 2) continue;
			const triggerOpponentUci = pvMoves[0];
			const replyOurUci = pvMoves[1];
			const expectedFen = resolveArmedTriggerFen(opponentTurnFen, [], triggerOpponentUci, replyOurUci, variant);
			if (expectedFen) byExpectedFen.set(expectedFen, replyOurUci);
		}
		return byExpectedFen.size > 0 ? { byExpectedFen } : null;
	}
	var CAPTURE_BRANCHES = 4;
	var rank = {
		prediction: 0,
		planned: 1,
		seed: 2,
		fast: 3,
		full: 4
	};
	var historyKey = (history) => history ? `${history.startFen}|${history.moves.join(" ")}` : "";
	var sameContext = (a, b) => a.identity === b.identity && a.settings === b.settings && (a.variant ?? "standard") === (b.variant ?? "standard") && historyKey(a.history) === historyKey(b.history);
	var MadmanPremoveCache = class {
		root = null;
		scope = null;
		offer = null;
		entries = new Map();
		clear() {
			this.root = null;
			this.scope = null;
			this.offer = null;
			this.entries.clear();
		}
		preserve(fen) {
			const key = canonicalFen(fen, this.scope?.variant);
			if (!key || key !== this.root && !this.entries.has(key)) this.clear();
		}
		put(rootFen, fen, context, entry) {
			const key = canonicalFen(fen, context.variant);
			const root = canonicalFen(rootFen, context.variant);
			if (!key || !root || !isLegalMove(fen, entry.uci, context.variant)) return;
			if (this.root !== root || this.scope?.identity !== context.identity || this.scope?.settings !== context.settings) this.clear();
			this.root = root;
			this.scope = context;
			const old = this.entries.get(key);
			if (old && sameContext(old.context, context)) {
				const oldMate = (old.entry.evaluation.mate ?? 0) > 0;
				const newMate = (entry.evaluation.mate ?? 0) > 0;
				if (oldMate && !newMate || oldMate === newMate && rank[old.entry.source] > rank[entry.source]) return;
			}
			if (!this.entries.has(key) && this.entries.size >= 6 + CAPTURE_BRANCHES + 1) return;
			this.entries.set(key, {
				context: {
					...context,
					history: context.history ? {
						startFen: context.history.startFen,
						moves: [...context.history.moves]
					} : void 0
				},
				entry
			});
		}
		take(fen, context) {
			const key = canonicalFen(fen, context.variant);
			const hit = key ? this.entries.get(key) : void 0;
			this.clear();
			return hit && sameContext(hit.context, context) && isLegalMove(fen, hit.entry.uci, context.variant) ? hit.entry : null;
		}
		captureHints(fen, context) {
			return this.offer && canonicalFen(fen, context.variant) === this.root && sameContext(this.offer.context, context) ? [...this.offer.moves] : [];
		}
		seed(fen, best, context) {
			const root = predictFen(fen, best.uci, context.variant);
			if (!root) return;
			const key = canonicalFen(root, context.variant);
			if (this.root !== key || this.scope?.identity !== context.identity || this.scope?.settings !== context.settings) this.clear();
			this.root = key;
			this.scope = context;
			this.offer = {
				context: {
					...context,
					history: context.history ? {
						startFen: context.history.startFen,
						moves: [...context.history.moves, best.uci]
					} : void 0
				},
				moves: capturesOfOfferedPiece(fen, best.uci, context.variant)
			};
			const moves = best.pv.trim().split(/\s+/);
			if (moves.length < 3 || moves[0] !== best.uci) return;
			const target = predictFen(root, moves[1], context.variant);
			if (!target) return;
			const history = context.history ? {
				...context.history,
				moves: [
					...context.history.moves,
					moves[0],
					moves[1]
				]
			} : void 0;
			this.put(root, target, {
				...context,
				history
			}, {
				uci: moves[2],
				pv: moves.slice(2).join(" "),
				evaluation: {},
				depth: 0,
				source: "planned",
				cpLoss: null
			});
		}
	};
	function complete(lines, moves, minimumDepth) {
		return !!lines && lines.length === moves.length && new Set(lines.map((line) => line.uci)).size === moves.length && lines.every((line) => moves.includes(line.uci) && line.depth >= minimumDepth && line.depth === lines[0].depth && (Number.isFinite(line.evaluation.cp) || Number.isFinite(line.evaluation.mate)));
	}
	async function prepareMadmanPremoves(fen, context, request, analyze = getAnalysis) {
		const live = () => {
			request.signal.throwIfAborted();
			return request.current();
		};
		const search = (target, depth, multiPv, history, moves) => analyze(target, depth, 0, request.signal, history, void 0, context.variant, multiPv, moves?.length ?? countLegalMoves(target, context.variant) ?? void 0, void 0, {
			searchMoves: moves,
			deadline: performance.now() + 80
		});
		if (!live()) return;
		let prediction;
		try {
			prediction = await search(fen, 3, 6, context.history);
		} catch {
			request.signal.throwIfAborted();
		}
		if (!live()) return;
		const branches = new Map();
		const addBranch = (uci) => {
			const next = predictFen(fen, uci, context.variant);
			if (!next) return null;
			if (!branches.has(next)) branches.set(next, {
				fen: next,
				context: {
					...context,
					history: context.history ? {
						...context.history,
						moves: [...context.history.moves, uci]
					} : void 0
				}
			});
			return branches.get(next) ?? null;
		};
		const predictions = prediction?.multiPv?.slice(0, 6) ?? [];
		const ordinary = new Set(predictions.map((line) => line.uci));
		for (const capture of [...new Set(request.captureMoves ?? [])].filter((uci) => !ordinary.has(uci) && isLegalMove(fen, uci, context.variant)).slice(0, CAPTURE_BRANCHES)) addBranch(capture);
		for (const line of predictions) {
			const branch = addBranch(line.uci);
			const moves = line.pv.trim().split(/\s+/);
			if (branch && moves[0] === line.uci && moves.length >= 2 && isLegalMove(branch.fen, moves[1], context.variant)) {
				if (!live()) return;
				request.publish(branch.fen, branch.context, {
					uci: moves[1],
					pv: moves.slice(1).join(" "),
					evaluation: {},
					depth: 0,
					source: "prediction",
					cpLoss: null
				});
			}
		}
		for (const branch of branches.values()) {
			if (!live()) return;
			try {
				const seeds = await search(branch.fen, 3, 3, branch.context.history);
				if (!live()) return;
				const seedBest = parseBestLine(seeds);
				const seedLines = seeds.multiPv;
				const expectedSeeds = Math.min(3, countLegalMoves(branch.fen, context.variant) ?? 3);
				if (seedBest && (seedBest.score.mate ?? 0) > 0 && isLegalMove(branch.fen, seedBest.uci, context.variant)) request.publish(branch.fen, branch.context, {
					uci: seedBest.uci,
					pv: seedBest.pv,
					evaluation: seedBest.score,
					depth: seeds.depth,
					source: "seed",
					cpLoss: 0
				});
				else if (seeds.success && seedLines?.length === expectedSeeds && complete(seedLines, seedLines.map((line) => line.uci), 3)) {
					const early = selectMadmanMove(branch.fen, seedLines, {
						variant: context.variant,
						minimumDepth: 3
					});
					if (early) request.publish(branch.fen, branch.context, {
						...early.chosenLine,
						source: "seed",
						cpLoss: early.cpLoss
					});
				}
				if (!live()) return;
				const existing = [...new Set([seeds.bestmove, ...(seeds.multiPv ?? []).map((line) => line.uci)])].filter((move) => isLegalMove(branch.fen, move, context.variant)).slice(0, 3);
				const moves = [...new Set([...existing, ...discoverMadmanMoves(branch.fen, existing, context.variant)])];
				if (!moves.length) continue;
				const batch = await search(branch.fen, 4, moves.length, branch.context.history, moves);
				if (!live()) return;
				const mating = parseBestLine(batch);
				if (mating && (mating.score.mate ?? 0) > 0 && moves.includes(mating.uci) && isLegalMove(branch.fen, mating.uci, context.variant)) {
					request.publish(branch.fen, branch.context, {
						uci: mating.uci,
						pv: mating.pv,
						evaluation: mating.score,
						depth: batch.depth,
						source: "fast",
						cpLoss: 0
					});
					continue;
				}
				if (!batch.success || !complete(batch.multiPv, moves, 4)) continue;
				const selected = selectMadmanMove(branch.fen, batch.multiPv, {
					variant: context.variant,
					minimumDepth: 4
				});
				if (selected) request.publish(branch.fen, branch.context, {
					...selected.chosenLine,
					source: "fast",
					cpLoss: selected.cpLoss
				});
			} catch {
				request.signal.throwIfAborted();
			}
		}
		for (const branch of branches.values()) {
			if (!live()) return;
			try {
				const budget = Math.max(80, Math.min(250, request.budget));
				const deadline = performance.now() + budget;
				const baseline = await analyze(branch.fen, request.depth, Math.max(1, Math.floor(budget * .65)), request.signal, branch.context.history, void 0, context.variant, 6, countLegalMoves(branch.fen, context.variant) ?? void 0, void 0, { deadline });
				if (!live()) return;
				const best = parseBestLine(baseline);
				if (best && (best.score.mate ?? 0) > 0 && isLegalMove(branch.fen, best.uci, context.variant)) {
					request.publish(branch.fen, branch.context, {
						uci: best.uci,
						pv: best.pv,
						evaluation: best.score,
						depth: baseline.depth,
						source: "full",
						cpLoss: 0
					});
					continue;
				}
				const lines = baseline.multiPv;
				const expected = Math.min(6, countLegalMoves(branch.fen, context.variant) ?? 6);
				if (!best || lines?.length !== expected || !complete(lines, lines.map((line) => line.uci), 6)) continue;
				const selected = await analyzeMadman(branch.fen, best, {
					depth: request.depth,
					budget,
					deadline,
					signal: request.signal,
					history: branch.context.history,
					variant: context.variant,
					expectedCount: expected
				}, analyze);
				if (!live()) return;
				if (selected && selected.chosenLine.depth >= 6) request.publish(branch.fen, branch.context, {
					...selected.chosenLine,
					source: "full",
					cpLoss: selected.cpLoss
				});
			} catch {
				request.signal.throwIfAborted();
			}
		}
	}
	var resultCache = new Map();
	var failureCooldown = new Map();
	function cacheKey(fen) {
		return toFourFieldFen(fen);
	}
	function copyResult(result) {
		return {
			...result,
			evaluation: { ...result.evaluation }
		};
	}
	function countPiecesOnBoard(fen) {
		if (!fen) return 32;
		const boardPart = fen.split(" ")[0] ?? "";
		let count = 0;
		for (const ch of boardPart) if (/[pnbrqkPNBRQK]/.test(ch)) count++;
		return count;
	}
	function isTablebaseEligible(fen) {
		if (!fen || typeof fen !== "string") return false;
		const boardPart = fen.split(" ")[0] ?? "";
		if ((boardPart.match(/\//g) || []).length !== 7) return false;
		if (!boardPart.includes("k") || !boardPart.includes("K")) return false;
		return countPiecesOnBoard(fen) <= 7;
	}
	async function lookupTablebase(fen, signal, timeoutMs = TABLEBASE_DEFAULT_TIMEOUT_MS) {
		if (signal?.aborted || !isTablebaseEligible(fen)) return null;
		const key = cacheKey(fen);
		const cached = resultCache.get(key);
		if (cached) {
			resultCache.delete(key);
			resultCache.set(key, cached);
			return copyResult(cached);
		}
		const retryAfter = failureCooldown.get(key);
		if (retryAfter !== void 0) {
			if (Date.now() < retryAfter) return null;
			failureCooldown.delete(key);
		}
		const controller = new AbortController();
		const timer = setTimeout(() => controller.abort(), timeoutMs);
		const onAbort = () => controller.abort();
		signal?.addEventListener("abort", onAbort, { once: true });
		try {
			const url = `${TABLEBASE_API_URL}?fen=${encodeURIComponent(fen)}`;
			const response = await fetch(url, { signal: controller.signal });
			if (!response.ok) {
				suppress(key);
				return null;
			}
			const data = await response.json();
			if (controller.signal.aborted || !data.moves || data.moves.length === 0) {
				if (!signal?.aborted) suppress(key);
				return null;
			}
			const best = data.moves[0];
			if (!best?.uci) {
				if (!signal?.aborted) suppress(key);
				return null;
			}
			const category = data.category ?? "unknown";
			const dtz = data.dtz ?? null;
			const dtm = data.dtm ?? null;
			const wdl = data.wdl;
			const whiteSign = fen.split(" ")[1] === "b" ? -1 : 1;
			const whiteCategory = whiteSign > 0 ? category : {
				win: "loss",
				loss: "win",
				"maybe-win": "maybe-loss",
				"maybe-loss": "maybe-win",
				"cursed-win": "blessed-loss",
				"blessed-loss": "cursed-win"
			}[category] ?? category;
			let evaluation = {};
			let displayEval = `Tablebase ${whiteCategory}`;
			if (best.checkmate) {
				evaluation = { mate: 1 };
				displayEval = `${mateToDisplay(whiteSign)} (Checkmate)`;
			} else if ((category === "win" || category === "loss") && dtm !== null && Number.isFinite(dtm)) {
				const mate = Math.max(1, Math.ceil(Math.abs(dtm) / 2)) * (category === "win" ? 1 : -1);
				evaluation = { mate };
				displayEval = `${mateToDisplay(mate * whiteSign)} (Tablebase)`;
			} else if (category === "draw") {
				evaluation = { cp: 0 };
				displayEval = "0.00 (Tablebase Draw)";
			} else if (category === "win" || category === "loss") evaluation = { cp: category === "win" ? 1e3 : -1e3 };
			const result = {
				success: true,
				category,
				dtz,
				dtm,
				...wdl !== void 0 ? { wdl } : {},
				bestMove: best.uci,
				pv: best.uci,
				evaluation,
				displayEval
			};
			resultCache.delete(key);
			resultCache.set(key, copyResult(result));
			trim(resultCache);
			return result;
		} catch {
			if (!signal?.aborted) suppress(key);
			return null;
		} finally {
			clearTimeout(timer);
			signal?.removeEventListener("abort", onAbort);
		}
	}
	function suppress(key) {
		failureCooldown.set(key, Date.now() + TABLEBASE_FAILURE_COOLDOWN_MS);
		if (failureCooldown.size > 256) {
			const oldest = failureCooldown.keys().next().value;
			if (oldest !== void 0) failureCooldown.delete(oldest);
		}
	}
	function trim(cache) {
		while (cache.size > 256) {
			const oldest = cache.keys().next().value;
			if (oldest === void 0) return;
			cache.delete(oldest);
		}
	}
	function selectThrottledMove(lines, options) {
		if (!lines || lines.length === 0) return {
			uci: "",
			rank: 1,
			cpLoss: 0,
			shieldApplied: false,
			pv: "",
			evaluation: {}
		};
		const bestLine = lines[0];
		const bestUci = bestLine.uci;
		if (!options.targetElo || options.targetElo <= 0 || options.targetElo >= 3200 || lines.length === 1) return {
			uci: bestUci,
			rank: 1,
			cpLoss: 0,
			shieldApplied: false,
			pv: bestLine.pv,
			evaluation: bestLine.evaluation
		};
		const { targetElo, blunderShield, randomFn = Math.random } = options;
		const bestScore = evaluationToCentipawns(bestLine.evaluation);
		const normalizedElo = Math.min(1, Math.max(0, (targetElo - 800) / (MAX_THROTTLED_ELO - 800)));
		const temperature = Math.max(1, Math.round(160 * (1 - normalizedElo)));
		const maxAllowedCpLoss = blunderShield ? Math.min(150, Math.max(10, Math.round((1 - normalizedElo) * 150))) : 400;
		let shieldTriggered = false;
		const eligibleCandidates = [];
		for (let i = 0; i < lines.length; i++) {
			const line = lines[i];
			if (!line.uci) continue;
			const score = evaluationToCentipawns(line.evaluation);
			const cpLoss = Math.max(0, bestScore - score);
			if (blunderShield && i > 0) {
				if (typeof line.evaluation.mate === "number" && line.evaluation.mate < 0) {
					shieldTriggered = true;
					continue;
				}
				if (cpLoss > maxAllowedCpLoss) {
					shieldTriggered = true;
					continue;
				}
			}
			const weight = Math.exp(-cpLoss / temperature);
			eligibleCandidates.push({
				line,
				rank: i + 1,
				cpLoss,
				weight
			});
		}
		if (eligibleCandidates.length === 0) return {
			uci: bestUci,
			rank: 1,
			cpLoss: 0,
			shieldApplied: shieldTriggered,
			pv: bestLine.pv,
			evaluation: bestLine.evaluation
		};
		const totalWeight = eligibleCandidates.reduce((acc, c) => acc + c.weight, 0);
		const r = randomFn() * totalWeight;
		let running = 0;
		for (const candidate of eligibleCandidates) {
			running += candidate.weight;
			if (r <= running) return {
				uci: candidate.line.uci,
				rank: candidate.rank,
				cpLoss: candidate.cpLoss,
				shieldApplied: shieldTriggered,
				pv: candidate.line.pv,
				evaluation: candidate.line.evaluation
			};
		}
		return {
			uci: bestUci,
			rank: 1,
			cpLoss: 0,
			shieldApplied: shieldTriggered,
			pv: bestLine.pv,
			evaluation: bestLine.evaluation
		};
	}
	function sampleExGaussian(mu, sigma, tau, randomFn = Math.random) {
		const u1 = Math.max(1e-7, randomFn());
		const u2 = Math.max(1e-7, randomFn());
		const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
		const normal = mu + Math.max(0, sigma) * z;
		const u3 = Math.max(1e-7, randomFn());
		const exponential = -Math.max(0, tau) * Math.log(u3);
		return Math.max(0, normal + exponential);
	}
	function computeShannonEntropy(candidateCentipawns) {
		if (!candidateCentipawns || candidateCentipawns.length <= 1) return 0;
		const validScores = candidateCentipawns.filter((s) => Number.isFinite(s));
		if (validScores.length <= 1) return 0;
		const T = 75;
		const maxScore = Math.max(...validScores);
		const exponentials = validScores.map((score) => Math.exp((score - maxScore) / T));
		const sumExp = exponentials.reduce((acc, val) => acc + val, 0);
		if (sumExp <= 0) return 0;
		const probabilities = exponentials.map((exp) => exp / sumExp);
		let entropy = 0;
		for (const p of probabilities) if (p > 1e-7) entropy -= p * Math.log(p);
		const maxEntropy = Math.log(validScores.length);
		return maxEntropy > 0 ? Math.min(1, Math.max(0, entropy / maxEntropy)) : 0;
	}
	function dynamicHumanBaseMs(options) {
		const { searchBudgetMs, remainingMs, ply, isBook = false, randomFn = Math.random } = options;
		if (isBook) {
			const jitter = .85 + .35 * randomFn();
			if (remainingMs !== null && remainingMs < 15e3) return Math.max(25, Math.round(90 * jitter));
			return Math.round(160 * jitter);
		}
		if (remainingMs === null) return searchBudgetMs;
		if (remainingMs <= 15e3) return Math.min(searchBudgetMs, Math.max(40, Math.round(remainingMs / 60)));
		const clockBoost = Math.min(1800, Math.round((remainingMs - 15e3) / 300));
		const phaseScale = ply !== null && ply <= 6 ? .55 : ply !== null && ply <= 16 ? .85 : 1;
		const paced = Math.max(searchBudgetMs, Math.round((searchBudgetMs + clockBoost) * phaseScale));
		return Math.min(paced, Math.max(searchBudgetMs, Math.floor(remainingMs / 35)));
	}
	function calculateMoveDelay(options) {
		const { baseTimeMs, remainingMs, legalMovesCount, candidateScores, previousDelayMs, randomFn } = options;
		const movesCount = legalMovesCount ?? 20;
		if (movesCount <= 1) {
			const mu = Math.min(120, Math.max(25, baseTimeMs * .25));
			return boundDelay(sampleExGaussian(mu, mu * .2, mu * .15, randomFn), remainingMs, baseTimeMs);
		}
		const branchingFactor = Math.min(1, Math.max(0, Math.log(Math.max(1, movesCount)) / Math.log(35)));
		const complexity = .55 * (candidateScores ? computeShannonEntropy(candidateScores) : .5) + .45 * branchingFactor;
		const baseMu = baseTimeMs * (.35 + .45 * complexity);
		return boundDelay(sampleExGaussian(typeof previousDelayMs === "number" && Number.isFinite(previousDelayMs) && previousDelayMs > 0 ? .85 * baseMu + .15 * Math.min(previousDelayMs, baseTimeMs * 1.5) : baseMu, baseTimeMs * (.1 + .15 * complexity), baseTimeMs * (.2 + .6 * complexity), randomFn), remainingMs, baseTimeMs);
	}
	function sampleCriticalPauseMs(options) {
		const { remainingMs, legalMovesCount, candidateScores, evalDeltaCp = 0, ply, isBook = false, randomFn = Math.random } = options;
		if (remainingMs === null || remainingMs <= 25e3 || isBook || (legalMovesCount ?? 20) <= 3) return 0;
		const entropy = candidateScores ? computeShannonEntropy(candidateScores) : .4;
		const swing = typeof evalDeltaCp === "number" && Number.isFinite(evalDeltaCp) ? Math.abs(evalDeltaCp) : 0;
		const tension = Math.min(1, .55 * entropy + Math.min(.45, swing / 220));
		const phaseFactor = ply !== null && ply <= 6 ? .4 : 1;
		const triggerChance = (.04 + .16 * tension) * phaseFactor;
		if (randomFn() >= triggerChance) return 0;
		const rawPause = (1100 + 2600 * tension) * (.45 + .75 * randomFn());
		const clockCap = Math.floor(remainingMs / 16);
		return Math.max(0, Math.min(Math.round(rawPause), clockCap));
	}
	function boundDelay(delay, remainingMs, baseTimeMs) {
		let bounded = Math.max(25, delay);
		if (remainingMs !== null && remainingMs > 0) {
			const clockCeiling = Math.max(25, Math.floor(remainingMs / 25));
			bounded = Math.min(bounded, clockCeiling);
		}
		const maxCeiling = Math.max(100, baseTimeMs * 3);
		bounded = Math.min(bounded, maxCeiling);
		return Math.round(bounded);
	}
	function confirmSiteMove(request, adapter, timeout = 1e3) {
		const expectedFen = canonicalFen(request.expectedFen, request.variant);
		if (request.signal.aborted || !expectedFen || request.expectedPly !== null && (!Number.isInteger(request.expectedPly) || request.expectedPly < 0)) return Promise.resolve({ status: "failed" });
		return new Promise((resolve) => {
			let done = false;
			let unsubscribe;
			let timer;
			const finish = (result) => {
				if (done) return;
				done = true;
				if (unsubscribe) {
					try {
						unsubscribe();
					} catch {}
					unsubscribe = void 0;
				}
				if (timer !== void 0) clearTimeout(timer);
				request.signal.removeEventListener("abort", onAbort);
				resolve(result);
			};
			const check = () => {
				if (done) return;
				try {
					const current = adapter.read();
					if (current.kind !== "game") return;
					const snapshot = current.snapshot;
					if (snapshot.identity !== request.identity) {
						finish({ status: "failed" });
						return;
					}
					const source = snapshot.confirmationSource;
					if (source !== "controller-local" && source !== "site-accepted") {
						finish({ status: "failed" });
						return;
					}
					const observed = request.expectedPly === null ? snapshot.fen : snapshot.confirmedFens?.[request.expectedPly];
					if (typeof observed !== "string") return;
					if (canonicalFen(observed, request.variant) !== expectedFen) {
						if (request.expectedPly !== null) finish({ status: "failed" });
						return;
					}
					finish(source === "site-accepted" ? {
						status: "confirmed",
						source
					} : {
						status: "locally-applied",
						source
					});
				} catch {
					finish({ status: "failed" });
				}
			};
			const onAbort = () => {
				check();
				finish({ status: "failed" });
			};
			request.signal.addEventListener("abort", onAbort, { once: true });
			try {
				const stop = adapter.subscribe(check);
				if (done) try {
					stop();
				} catch {}
				else unsubscribe = stop;
			} catch {
				finish({ status: "failed" });
			}
			if (done) return;
			timer = setTimeout(() => finish({ status: "failed" }), Math.max(0, timeout));
			check();
			if (request.signal.aborted && !done) onAbort();
		});
	}
	var revision = 0;
	var active = null;
	var processed = null;
	var anticipatedPonder = null;
	var armedPremove = null;
	var madmanPremoves = new MadmanPremoveCache();
	var madmanSettingsKey = () => JSON.stringify([
		BotState.madmanMode,
		BotState.premove,
		BotState.botPower,
		BotState.moveTime,
		BotState.openingBook,
		BotState.ponderEnabled
	]);
	var pendingConfirmation = null;
	var retryTimer = null;
	var retryIdentity = null;
	var lastEvalRecord = null;
	var lastMoveDelayMs = null;
	var lastTurnEvalCp = null;
	var retryCounts = new Map();
	var suggestionFen = null;
	function resetRecovery() {
		if (retryTimer !== null) clearTimeout(retryTimer);
		retryTimer = null;
		retryIdentity = null;
		lastMoveDelayMs = null;
		lastTurnEvalCp = null;
		retryCounts.clear();
		madmanPremoves.clear();
		armedPremove = null;
	}
	var confirmationSettledListeners = new Set();
	function delayMs(ms, signal) {
		return new Promise((resolve) => {
			if (signal?.aborted) return resolve();
			const onAbort = () => {
				clearTimeout(timer);
				resolve();
			};
			const timer = setTimeout(() => {
				signal?.removeEventListener("abort", onAbort);
				resolve();
			}, ms);
			signal?.addEventListener("abort", onAbort, { once: true });
		});
	}
	function scoreForWhite(score, sideToMove) {
		if (sideToMove !== "b") return score;
		return {
			...typeof score.cp === "number" ? { cp: -score.cp } : {},
			...typeof score.mate === "number" ? { mate: -score.mate } : {}
		};
	}
	function matchingSnapshot(site, identity, fen) {
		const read = site.read();
		if (read.kind !== "game" || read.snapshot.identity !== identity || read.snapshot.fen !== fen || read.snapshot.phase !== "live") return null;
		return read.snapshot;
	}
	function isMoveConfirmationPending(identity) {
		return pendingConfirmation?.identity === identity && !pendingConfirmation.requestController.signal.aborted;
	}
	function onMoveConfirmationSettled(listener) {
		confirmationSettledListeners.add(listener);
		return () => confirmationSettledListeners.delete(listener);
	}
	function cancelAnalysis(preservePonderFen) {
		revision++;
		if (retryTimer !== null) clearTimeout(retryTimer);
		retryTimer = null;
		active?.abort();
		active = null;
		processed = null;
		if (!preservePonderFen) {
			armedPremove = null;
			madmanPremoves.clear();
		} else madmanPremoves.preserve(preservePonderFen);
		if (pendingConfirmation) pendingConfirmation.requestController.abort();
		pendingConfirmation = null;
		if (!anticipatedPonder || anticipatedPonder.fromFen !== preservePonderFen) anticipatedPonder = null;
		cancelPonder(preservePonderFen);
		cancelPendingMove();
	}
	function searchBudget(snapshot, fen) {
		const configured = Math.max(25, BotState.moveTime);
		const baseBudget = snapshot.remainingMs === null ? configured : Math.max(1, Math.floor(Math.min(configured, snapshot.remainingMs / 40) - 12));
		if (BotState.timingMode === "fixed" || !fen) return baseBudget;
		if (countLegalMoves(fen, snapshot.variant) === 1) return Math.max(25, Math.min(baseBudget, Math.round(baseBudget * .2)));
		return baseBudget;
	}
	function requestPly(snapshot) {
		return snapshot.history ? snapshot.history.moves.length + 1 : null;
	}
	function requestHistory(snapshot) {
		return snapshot.history ? {
			startFen: snapshot.history.startFen,
			moves: [...snapshot.history.moves]
		} : void 0;
	}
	async function scheduleAnalysis(kind, fen) {
		const site = getSite();
		if (!BotState.hackEnabled || !site) return;
		const read = site.read();
		if (read.kind !== "game") return;
		const snapshot = read.snapshot;
		if (retryIdentity !== snapshot.identity) {
			resetRecovery();
			retryIdentity = snapshot.identity;
			lastEvalRecord = null;
		}
		if (snapshot.phase !== "live" || snapshot.fen !== fen) return;
		if (kind === "main" && snapshot.sideToMove !== snapshot.playerColor) return;
		if (kind === "main" && !snapshot.inputReady) return;
		if (processed?.kind === kind && processed.fen === fen && processed.identity === snapshot.identity) return;
		active?.abort();
		if (kind !== "main" && !BotState.ponderEnabled && !BotState.premove) {
			cancelPonder();
			anticipatedPonder = null;
			processed = {
				kind,
				fen,
				identity: snapshot.identity
			};
			return;
		}
		cancelPonder(fen);
		const id = ++revision;
		const ctrl = new AbortController();
		processed = {
			kind,
			fen,
			identity: snapshot.identity
		};
		const inputRevision = getMoveRevision();
		const identity = snapshot.identity;
		let moveDispatched = false;
		const retryKey = `${fen}|${snapshot.history?.startFen ?? ""}|${snapshot.history?.moves.join(" ") ?? ""}`;
		const positionIsCurrent = () => id === revision && !ctrl.signal.aborted && !!BotState.hackEnabled && !!matchingSnapshot(site, identity, fen);
		const current = () => positionIsCurrent() && inputRevision === getMoveRevision();
		if (!current()) return;
		active = ctrl;
		try {
			const started = performance.now();
			const budget = kind === "main" ? searchBudget(snapshot, fen) : BotState.premove ? 0 : Math.max(25, BotState.moveTime);
			BotState.statusInfo = kind === "main" ? "Analyzing..." : "Pondering...";
			ui.updateDisplay();
			const history = requestHistory(snapshot);
			const madman = Boolean(BotState.madmanMode);
			const madmanContext = {
				identity,
				settings: madmanSettingsKey(),
				history,
				variant: snapshot.variant
			};
			if (!madman || !BotState.premove) madmanPremoves.clear();
			if (kind !== "main" && madman && BotState.premove) {
				await prepareMadmanPremoves(fen, madmanContext, {
					captureMoves: madmanPremoves.captureHints(fen, madmanContext),
					depth: BotState.botPower,
					budget: BotState.moveTime,
					signal: ctrl.signal,
					current: () => current() && madmanSettingsKey() === madmanContext.settings,
					publish: (target, context, entry) => {
						if (current() && madmanSettingsKey() === madmanContext.settings) madmanPremoves.put(fen, target, context, entry);
					}
				});
				return;
			}
			let madmanLoss = 0;
			let madmanVerified = false;
			const primaryBudget = madman && kind === "main" && budget >= 80 ? Math.max(1, Math.floor(budget * .65)) : budget;
			const anticipated = anticipatedPonder;
			if (kind !== "main") {
				anticipatedPonder = null;
				if (!madman && !BotState.premove && anticipated?.fromFen === fen && ponderPosition(anticipated.targetFen, BotState.botPower, anticipated.history, snapshot.variant)) return;
			} else anticipatedPonder = null;
			const isStandard = getVariantDefinition(snapshot.variant)?.id === "standard";
			const suggestedBookMove = isStandard && kind === "main" && BotState.openingBook ? lookupBookMove(fen, madman ? "hyper-aggressive" : BotState.openingStyle) : null;
			const bookMove = madman ? null : suggestedBookMove;
			let premoveHit = false;
			let premoveMove = null;
			let madmanPremove = null;
			if (kind === "main" && madman && BotState.premove) {
				madmanPremove = madmanPremoves.take(fen, madmanContext);
				if (madmanPremove) {
					premoveHit = true;
					premoveMove = madmanPremove.uci;
					madmanLoss = madmanPremove.cpLoss ?? 0;
				}
			}
			if (kind === "main" && !madman && BotState.premove && armedPremove) {
				const key = fenKey(fen);
				const replyUci = armedPremove.byExpectedFen.get(key);
				armedPremove = null;
				if (replyUci && isLegalMove(fen, replyUci, snapshot.variant)) {
					premoveHit = true;
					premoveMove = replyUci;
				}
			} else if (kind === "main") armedPremove = null;
			let result;
			let best = null;
			let isTablebase = false;
			let tbDisplay = "";
			const searchEngine = BotState.engine;
			const allowSpeculativeOpponentPremove = BotState.targetElo <= 0 || BotState.targetElo >= 2200;
			const baseArmedEntries = kind !== "main" && !madman && BotState.premove && allowSpeculativeOpponentPremove && armedPremove ? Array.from(armedPremove.byExpectedFen.entries()) : [];
			const mergeOpponentPremove = (lines) => {
				if (!allowSpeculativeOpponentPremove) return;
				const armed = selectOpponentTurnPremove(fen, lines, snapshot.variant);
				if (!armed) return;
				const merged = new Map(baseArmedEntries);
				for (const [k, v] of armed.byExpectedFen) merged.set(k, v);
				armedPremove = { byExpectedFen: merged };
			};
			if (premoveHit && premoveMove) {
				result = {
					success: true,
					bestmove: premoveMove,
					depth: madmanPremove?.depth ?? 99,
					pv: madmanPremove?.pv ?? premoveMove,
					evaluation: madmanPremove?.evaluation ?? {}
				};
				best = {
					uci: premoveMove,
					pv: madmanPremove?.pv ?? premoveMove,
					score: madmanPremove?.evaluation ?? {}
				};
			} else if (bookMove) {
				result = {
					success: true,
					bestmove: bookMove,
					depth: 99,
					pv: bookMove,
					evaluation: { cp: 20 }
				};
				best = {
					uci: bookMove,
					pv: bookMove,
					score: { cp: 20 }
				};
			} else {
				const isTbEligible = isStandard && kind === "main" && hasLegalMoves(fen, snapshot.variant) !== false && isTablebaseEligible(fen);
				let tbResult = null;
				const remainingMs = snapshot.remainingMs;
				const slackMs = remainingMs !== void 0 && remainingMs !== null ? Math.min(3e3, Math.max(200, Math.floor(remainingMs / 20))) : void 0;
				const requestedMultiPv = madman ? 6 : kind === "main" ? BotState.premove ? 3 : void 0 : BotState.premove ? 6 : void 0;
				const requestedDepth = kind !== "main" && BotState.premove ? 8 : BotState.botPower;
				const legalMoves = requestedMultiPv ? countLegalMoves(fen, snapshot.variant) ?? void 0 : void 0;
				const onDepth = kind !== "main" && !madman && BotState.premove ? (depth, lines) => {
					if (depth >= 4) mergeOpponentPremove(lines);
				} : void 0;
				if (isTbEligible) {
					const tbTimeout = Math.min(1500, Math.max(100, Math.floor((snapshot.remainingMs ?? 6e4) / 4)));
					const lookupController = new AbortController();
					const analysisController = new AbortController();
					const abortBranches = () => {
						lookupController.abort();
						analysisController.abort();
					};
					ctrl.signal.addEventListener("abort", abortBranches, { once: true });
					if (ctrl.signal.aborted) abortBranches();
					const tbPromise = lookupTablebase(fen, lookupController.signal, tbTimeout).catch(() => null);
					const analysisPromise = getAnalysis(fen, BotState.botPower, primaryBudget, analysisController.signal, history, slackMs, snapshot.variant, requestedMultiPv, legalMoves, onDepth);
					try {
						const winner = await Promise.any([tbPromise.then((tb) => {
							if (!tb?.success) throw new Error("Tablebase unavailable");
							return {
								kind: "tb",
								tb
							};
						}), analysisPromise.then((analysis) => {
							const line = parseBestLine(analysis);
							if (!line) throw new Error("Engine returned no legal move");
							return {
								kind: "analysis",
								analysis,
								line
							};
						})]).catch((error) => {
							if (error instanceof AggregateError && error.errors[1] instanceof Error) throw error.errors[1];
							throw error;
						});
						if (winner.kind === "tb") {
							tbResult = winner.tb;
							result = {
								success: true,
								bestmove: tbResult.bestMove,
								depth: 99,
								pv: tbResult.pv,
								evaluation: tbResult.evaluation
							};
						} else {
							result = winner.analysis;
							best = winner.line;
						}
					} finally {
						abortBranches();
						ctrl.signal.removeEventListener("abort", abortBranches);
					}
				} else result = await getAnalysis(fen, requestedDepth, primaryBudget, ctrl.signal, history, slackMs, snapshot.variant, requestedMultiPv, legalMoves, onDepth);
				if (!current()) return;
				if (tbResult?.success) {
					isTablebase = true;
					tbDisplay = tbResult.displayEval;
					best = {
						uci: tbResult.bestMove,
						pv: tbResult.pv,
						score: tbResult.evaluation
					};
				} else {
					best = best ?? parseBestLine(result);
					if (!best) {
						if (result.bestmove === "(none)" && hasLegalMoves(fen, snapshot.variant) === false) {
							BotState.statusInfo = "Terminal position";
							ui.updateDisplay();
							return;
						}
						throw new Error("Engine returned no legal move");
					}
				}
			}
			if (kind !== "main") {
				if (!madman && BotState.premove && result.multiPv && result.multiPv.length > 0 && result.depth >= 4) mergeOpponentPremove(result.multiPv);
				const predicted = predictFen(fen, best.uci, snapshot.variant);
				if (predicted) {
					const predictedHistory = history ? {
						...history,
						moves: [...history.moves, best.uci]
					} : void 0;
					ponderPosition(predicted, BotState.botPower, predictedHistory, snapshot.variant);
				}
				return;
			}
			if (madman && !isTablebase && !premoveHit) {
				const selection = await analyzeMadman(fen, best, {
					depth: BotState.botPower,
					budget,
					deadline: started + budget,
					signal: ctrl.signal,
					history,
					variant: snapshot.variant,
					bookMove: suggestedBookMove,
					expectedCount: Math.min(6, countLegalMoves(fen, snapshot.variant) ?? 6)
				});
				if (!current()) return;
				if (selection) {
					best.uci = selection.chosenLine.uci;
					best.pv = selection.chosenLine.pv;
					best.score = selection.chosenLine.evaluation;
					best.multiPv = selection.lines;
					madmanLoss = selection.cpLoss;
					madmanVerified = selection.verifiedOffer;
				}
			}
			if (!madman && !bookMove && !isTablebase && best.multiPv && best.multiPv.length > 1 && BotState.targetElo > 0 && BotState.targetElo < 3200) {
				const throttled = selectThrottledMove(best.multiPv, {
					targetElo: BotState.targetElo,
					blunderShield: !!BotState.blunderShield,
					sideToMove: snapshot.sideToMove
				});
				if (throttled.uci && throttled.uci !== best.uci) {
					best.uci = throttled.uci;
					best.pv = throttled.pv;
					best.score = throttled.evaluation;
					const chosenIndex = best.multiPv.findIndex((line) => line.uci === throttled.uci);
					if (chosenIndex > 0) {
						const chosen = best.multiPv[chosenIndex];
						best.multiPv = [chosen, ...best.multiPv.filter((_, idx) => idx !== chosenIndex)];
					}
				}
			}
			if (!madman && BotState.premove && !premoveHit && !isTablebase && best.multiPv && best.multiPv.length > 0) {
				const chainResult = selectOwnTurnChainPremove(fen, BotState.targetElo > 0 && BotState.targetElo < 3200 && Boolean(BotState.blunderShield) ? [best.multiPv[0]] : best.multiPv, snapshot.variant);
				if (chainResult.bestMoveUci && chainResult.bestMoveUci !== best.uci) {
					best.uci = chainResult.bestMoveUci;
					const matchingPv = best.multiPv.find((line) => line.uci === chainResult.bestMoveUci);
					if (matchingPv) {
						best.pv = matchingPv.pv;
						best.score = matchingPv.evaluation;
					}
				}
				if (chainResult.armed) armedPremove = chainResult.armed;
			}
			const currentPosition = matchingSnapshot(site, identity, fen);
			const nextFen = predictFen(fen, best.uci, snapshot.variant);
			if ((!snapshot.variant || Boolean(parseRules(snapshot.variant))) && !nextFen || fen.split(" ")[1] !== snapshot.playerColor) throw new Error("Engine move failed position validation");
			if (!madman && BotState.premove && !premoveHit && !isTablebase && !armedPremove && bookMove && isStandard && nextFen) {
				const bookArmed = selectBookPremoveReplies(nextFen, BotState.openingStyle);
				if (bookArmed) armedPremove = bookArmed;
			}
			const pvMoves = best.pv.split(/\s+/);
			const predictedReply = pvMoves[0] === best.uci ? pvMoves[1] : void 0;
			const targetFen = predictedReply && nextFen ? predictFen(nextFen, predictedReply, snapshot.variant) : null;
			if (!madman && !BotState.premove && isStandard && BotState.ponderEnabled && targetFen && nextFen) anticipatedPonder = {
				fromFen: nextFen,
				targetFen,
				...history ? { history: {
					...history,
					moves: [
						...history.moves,
						best.uci,
						predictedReply
					]
				} } : {}
			};
			suggestionFen = fen;
			BotState.bestMove = best.uci;
			BotState.principalVariation = best.pv;
			if (best.multiPv && best.multiPv.length > 0) BotState.multiPvLines = best.multiPv.map((line) => ({
				...line,
				evaluation: scoreForWhite(line.evaluation, snapshot.sideToMove)
			}));
			else if (!premoveHit) BotState.multiPvLines = [];
			if (!premoveHit || madmanPremove) BotState.currentEvaluation = bookMove ? "Book" : isTablebase ? tbDisplay : scoreToDisplay(scoreForWhite(best.score, snapshot.sideToMove));
			if (!bookMove && (typeof best.score.cp === "number" || typeof best.score.mate === "number")) {
				const whiteScore = scoreForWhite(best.score, snapshot.sideToMove);
				let numEval = 0;
				if (typeof whiteScore.mate === "number") numEval = whiteScore.mate > 0 ? 10 : -10;
				else if (typeof whiteScore.cp === "number") numEval = whiteScore.cp / 100;
				const plyKey = snapshot.history ? `${snapshot.history.moves.length}` : fen;
				const currentHistory = BotState.evalHistory ?? [];
				if (lastEvalRecord?.identity === identity && lastEvalRecord.plyKey === plyKey && currentHistory.length > 0) BotState.evalHistory = [...currentHistory.slice(0, -1), numEval];
				else {
					BotState.evalHistory = [...currentHistory, numEval].slice(-40);
					lastEvalRecord = {
						identity,
						plyKey
					};
				}
			}
			BotState.statusInfo = premoveHit ? `Ready · Premove · ${Math.round(performance.now() - started)} ms` : bookMove ? `Ready · Book · ${Math.round(performance.now() - started)} ms` : isTablebase ? `Ready · Tablebase · ${Math.round(performance.now() - started)} ms` : `Ready · D${result.depth} · ${Math.round(performance.now() - started)} ms · ${engineLabel(searchEngine)}`;
			if (madman && !isTablebase) BotState.statusInfo += ` · Madman${madmanPremove ? ` · ${madmanPremove.source}` : ""}${madmanLoss > 0 ? ` · -${Math.round(madmanLoss)} cp` : ""}${madmanVerified ? " · bait checked" : ""}`;
			if (best.multiPv && best.multiPv.length > 0) drawMultiPvArrows(best.multiPv);
			else {
				clearArrows();
				drawArrow(best.uci.slice(0, 2), best.uci.slice(2, 4), "rgba(100,255,100,0.7)", 3);
			}
			ui.updateDisplay();
			if (!BotState.autoMove || !current() || !currentPosition?.inputReady) return;
			const whiteScore = !bookMove ? scoreForWhite(best.score, snapshot.sideToMove) : null;
			const whiteEvalCp = typeof whiteScore?.mate === "number" ? whiteScore.mate > 0 ? 1e3 : -1e3 : whiteScore?.cp ?? null;
			const evalDeltaCp = whiteEvalCp !== null && lastTurnEvalCp !== null ? Math.abs(whiteEvalCp - lastTurnEvalCp) : null;
			if (whiteEvalCp !== null) lastTurnEvalCp = whiteEvalCp;
			const isInstant = premoveHit;
			if (!isInstant && !(madman && BotState.premove) && BotState.timingMode === "dynamic") {
				const candidateScores = best.multiPv?.map((line) => {
					if (typeof line.evaluation.mate === "number") return line.evaluation.mate > 0 ? 1e3 : -1e3;
					return line.evaluation.cp ?? 0;
				});
				const legalMovesCount = countLegalMoves(fen, snapshot.variant);
				const ply = requestPly(snapshot);
				const delay = calculateMoveDelay({
					baseTimeMs: dynamicHumanBaseMs({
						searchBudgetMs: budget,
						remainingMs: snapshot.remainingMs,
						ply,
						isBook: Boolean(bookMove)
					}),
					remainingMs: snapshot.remainingMs,
					legalMovesCount,
					candidateScores,
					previousDelayMs: lastMoveDelayMs
				}) + sampleCriticalPauseMs({
					remainingMs: snapshot.remainingMs,
					legalMovesCount,
					candidateScores,
					evalDeltaCp,
					ply,
					isBook: Boolean(bookMove)
				});
				lastMoveDelayMs = delay;
				const elapsed = performance.now() - started;
				const remainingWait = Math.max(0, delay - elapsed);
				if (remainingWait > 0) {
					await delayMs(remainingWait, ctrl.signal);
					if (!current()) return;
				}
			}
			const execution = await executeConfirmedMove({
				site,
				snapshot,
				identity,
				fen,
				uci: best.uci,
				nextFen,
				madman: madman && BotState.premove && retryIdentity === identity && madmanSettingsKey() === madmanContext.settings ? {
					best,
					context: madmanContext
				} : void 0,
				parentSignal: ctrl.signal,
				onDispatch: () => {
					moveDispatched = true;
				},
				isCurrent: () => current() && matchingSnapshot(site, identity, fen)?.inputReady === true
			});
			const initiated = execution.initiated;
			if (execution.observed.status !== "failed") {
				BotState.recoveryAction = null;
				const premoveTag = isInstant ? " · premove" : "";
				ui.log(formatMove(fen, best.uci, snapshot.variant) + premoveTag, "move");
			} else if (positionIsCurrent()) {
				anticipatedPonder = null;
				clearArrows();
				clearRecommendation();
				if (inputRevision !== getMoveRevision()) {
					BotState.recoveryAction = "resume";
					BotState.statusInfo = "Paused after board interaction";
				} else {
					BotState.recoveryAction = "retry";
					BotState.statusInfo = initiated ? "Move was not confirmed" : "Move input failed";
					if (!initiated && !moveDispatched && BotState.autoRetry && BotState.hackEnabled) triggerAutoRetry(fen, identity, retryKey, id);
				}
				ui.updateDisplay();
			}
		} catch (error) {
			if (!current() || ctrl.signal.aborted) return;
			clearArrows();
			clearRecommendation();
			BotState.recoveryAction = "retry";
			BotState.statusInfo = error instanceof Error ? error.message : "Engine failed";
			if (!moveDispatched && BotState.autoRetry && BotState.hackEnabled) triggerAutoRetry(fen, identity, retryKey, id);
			ui.updateDisplay();
		} finally {
			if (active === ctrl) active = null;
		}
	}
	function triggerAutoRetry(failedFen, identity, key, failedRevision) {
		const count = retryCounts.get(key) ?? 0;
		if (count >= 2) {
			BotState.statusInfo += " · automatic retries exhausted";
			return;
		}
		retryCounts.set(key, count + 1);
		if (retryTimer !== null) clearTimeout(retryTimer);
		retryTimer = setTimeout(() => {
			retryTimer = null;
			if (revision !== failedRevision || retryIdentity !== identity || !BotState.autoRetry || !BotState.hackEnabled || BotState.recoveryAction !== "retry") return;
			const site = getSite();
			if (!site || !matchingSnapshot(site, identity, failedFen)?.inputReady) return;
			if (processed?.fen === failedFen && processed.identity === identity) processed = null;
			BotState.recoveryAction = null;
			scheduleAnalysis("main", failedFen);
		}, 300 * 2 ** count);
	}
	async function executeConfirmedMove(params) {
		const requestController = new AbortController();
		const abortRequest = () => requestController.abort();
		params.parentSignal?.addEventListener("abort", abortRequest, { once: true });
		let dispatched = false;
		const moveRequest = {
			identity: params.identity,
			fromFen: params.fen,
			uci: params.uci,
			expectedFen: params.nextFen ?? params.fen,
			expectedPly: requestPly(params.snapshot),
			variant: params.snapshot.variant,
			onDispatch: () => {
				dispatched = true;
				params.onDispatch?.();
			},
			signal: requestController.signal,
			isCurrent: params.isCurrent
		};
		pendingConfirmation = {
			identity: params.identity,
			requestController
		};
		const confirmation = confirmSiteMove(moveRequest, params.site);
		let initiated = false;
		let observed = { status: "failed" };
		try {
			initiated = await params.site.submitMove(moveRequest);
			if (!initiated && !dispatched) requestController.abort();
			else {
				observed = await confirmation;
				if (observed.status !== "failed" && params.madman) madmanPremoves.seed(params.fen, params.madman.best, params.madman.context);
			}
		} finally {
			params.parentSignal?.removeEventListener("abort", abortRequest);
			requestController.abort();
			if (pendingConfirmation?.requestController === requestController) {
				pendingConfirmation = null;
				for (const listener of [...confirmationSettledListeners]) try {
					listener();
				} catch (error) {
					console.error("Confirmation listener failed.", error);
				}
			}
		}
		return {
			initiated,
			observed
		};
	}
	async function submitSuggestedMove(uci) {
		if (!BotState.hackEnabled || pendingConfirmation) return false;
		const site = getSite();
		if (!site) return false;
		const read = site.read();
		if (read.kind !== "game") return false;
		const snapshot = read.snapshot;
		if (snapshot.phase !== "live" || snapshot.sideToMove !== snapshot.playerColor || !snapshot.inputReady) return false;
		if (!snapshot.fen || snapshot.fen.split(" ")[1] !== snapshot.playerColor) return false;
		if (snapshot.fen !== suggestionFen) return false;
		const targetUci = (uci && uci !== "-" ? uci : null) ?? (BotState.bestMove !== "-" ? BotState.bestMove : null);
		if (!targetUci) return false;
		const nextFen = predictFen(snapshot.fen, targetUci, snapshot.variant);
		if (!nextFen && !snapshot.variant) return false;
		const identity = snapshot.identity;
		const { observed } = await executeConfirmedMove({
			site,
			snapshot,
			identity,
			fen: snapshot.fen,
			uci: targetUci,
			nextFen,
			isCurrent: () => BotState.hackEnabled && matchingSnapshot(site, identity, snapshot.fen)?.inputReady === true
		});
		if (observed.status !== "failed") {
			BotState.recoveryAction = null;
			ui.log(`${formatMove(snapshot.fen, targetUci, snapshot.variant)} · manual`, "move");
			ui.updateDisplay();
			return true;
		}
		return false;
	}
	function formatPhaseKey(snapshot, currentIdentity) {
		return `phase:${snapshot.identity === currentIdentity ? snapshot.phase : `${snapshot.gameId}:${snapshot.phase}`}`;
	}
	var BotController = class {
		isActive = false;
		lastFenSeen = "";
		cleanupBoardInput = null;
		cleanupSite = null;
		cleanupConfirmation = null;
		interval = null;
		generation = 0;
		reportGeneration = 0;
		engineWarmGeneration = 0;
		warmedEngine = null;
		automaticReportSuppressed = false;
		ready = false;
		waitingKey = null;
		identity = null;
		board = null;
		interruptedFen = null;
		previousInputReady = null;
		site = null;
		init() {
			if (this.cleanupSite) return;
			this.site = getSite();
			if (!this.site) return;
			this.cleanupConfirmation = onMoveConfirmationSettled(() => this.tick());
			this.cleanupSite = this.site.subscribe(() => {
				const read = readSite();
				if (read.kind !== "game" || read.snapshot.phase !== "finished") this.invalidateReport();
				this.syncBoard(read);
				this.tick();
			});
			this.syncBoard();
		}
		syncBoard(read = readSite()) {
			if (read.kind !== "game") {
				if (this.board) attachToBoard(null);
				this.board = null;
				return;
			}
			const snapshot = read.snapshot;
			if (snapshot.board !== this.board) {
				attachToBoard(snapshot.board);
				this.board = snapshot.board;
			}
			setBoardOrientation(snapshot.orientation);
		}
		listenForLifecycle() {
			if (this.interval) return;
			this.cleanupBoardInput = onBoardInput(() => this.pauseForBoardInput());
			this.interval = setInterval(() => this.tick(), 1e3);
		}
		setEnabled(enabled) {
			BotState.hackEnabled = enabled;
			Settings.save();
			if (enabled) {
				this.init();
				this.start();
			} else {
				this.stop();
				this.init();
			}
		}
		markEngineWarmed(engine) {
			this.warmedEngine = engine;
		}
		async warmSelectedEngine(logSwitch) {
			const targetEngine = BotState.engine;
			const warmGen = ++this.engineWarmGeneration;
			await warmEngine();
			if (warmGen !== this.engineWarmGeneration || BotState.engine !== targetEngine) return;
			const changed = this.warmedEngine !== targetEngine;
			this.warmedEngine = targetEngine;
			if (logSwitch && changed) ui.log?.(`Switched engine to ${engineDisplayName(targetEngine)}`, "engine");
		}
		async start() {
			this.init();
			if (!BotState.hackEnabled) {
				await this.warmSelectedEngine(false);
				return;
			}
			if (this.isActive) return;
			this.invalidateReport();
			resetRecovery();
			this.isActive = true;
			const generation = ++this.generation;
			const engineName = engineLabel(BotState.engine);
			BotState.statusInfo = `Loading ${engineName}...`;
			ui.updateDisplay();
			try {
				await this.warmSelectedEngine(this.warmedEngine !== null);
				if (!this.isActive || generation !== this.generation || !BotState.hackEnabled) return;
				this.ready = true;
				BotState.recoveryAction = null;
				this.listenForLifecycle();
				this.tick();
			} catch (error) {
				if (generation !== this.generation) return;
				this.stop();
				BotState.hackEnabled = false;
				BotState.statusInfo = error instanceof Error ? error.message : `Could not initialize ${engineName}`;
				BotState.recoveryAction = "retry";
				ui.updateDisplay();
			}
		}
		stop() {
			this.invalidateReport();
			resetRecovery();
			this.generation++;
			this.isActive = false;
			this.ready = false;
			if (this.interval) clearInterval(this.interval);
			this.interval = null;
			this.cleanupBoardInput?.();
			this.cleanupBoardInput = null;
			this.cleanupSite?.();
			this.cleanupSite = null;
			this.cleanupConfirmation?.();
			this.cleanupConfirmation = null;
			cancelAnalysis();
			this.site?.cancelInput();
			clearArrows();
			if (this.board) attachToBoard(null);
			this.board = null;
			this.lastFenSeen = "";
			this.waitingKey = null;
			this.interruptedFen = null;
			this.previousInputReady = null;
			clearRecommendation();
			BotState.recoveryAction = null;
			BotState.statusInfo = "Bot disabled";
			ui.updateDisplay();
		}
		refreshSettings() {
			this.invalidateReport();
			resetRecovery();
			cancelAnalysis();
			if (BotState.recoveryAction === "retry") BotState.recoveryAction = null;
			this.lastFenSeen = "";
			const engineChanged = this.warmedEngine !== BotState.engine;
			if (!this.isActive || engineChanged) this.warmSelectedEngine(engineChanged).catch(() => {});
			this.tick();
		}
		recover() {
			const action = BotState.recoveryAction;
			if (!action) return;
			if (action === "retry") {
				resetEngine();
				resetRecovery();
			}
			this.interruptedFen = null;
			this.lastFenSeen = "";
			BotState.recoveryAction = null;
			BotState.statusInfo = "Resuming...";
			ui.updateDisplay();
			if (!this.isActive) {
				BotState.hackEnabled = true;
				Settings.save();
				this.init();
				this.start();
				return;
			}
			this.tick();
		}
		cancelReport() {
			this.automaticReportSuppressed = true;
			this.invalidateReport();
		}
		invalidateReport() {
			this.reportGeneration++;
			cancelGameReport();
		}
		async generateReport(force = true) {
			const read = readSite();
			if (read.kind !== "game" || read.snapshot.phase !== "finished") return;
			if (!force && (this.automaticReportSuppressed || gameReportSignal.value.error)) return;
			if (force) this.automaticReportSuppressed = false;
			const snapshot = read.snapshot;
			gameHistoryTracker.updateFromSnapshot(snapshot);
			const generation = this.reportGeneration;
			const isEligible = () => {
				const current = readSite();
				return generation === this.reportGeneration && current.kind === "game" && current.snapshot.identity === snapshot.identity && current.snapshot.phase === "finished";
			};
			await runGameReport(gameHistoryTracker.getMoves(), gameHistoryTracker.getStartFen(), snapshot.gameId, BotState.reportDepth, force, {
				variant: snapshot.variant,
				engine: BotState.reportEngine,
				isEligible
			});
		}
		cancelSiteWork() {
			cancelAnalysis();
			this.site?.cancelInput();
		}
		playSuggestedMove(uci) {
			return submitSuggestedMove(uci);
		}
		pauseForBoardInput() {
			if (!this.isActive || !this.ready || !BotState.hackEnabled || !BotState.autoMove) return;
			const read = readSite();
			this.interruptedFen = read.kind === "game" ? read.snapshot.fen : "";
			this.cancelSiteWork();
			clearArrows();
			clearRecommendation();
			BotState.recoveryAction = "resume";
			BotState.statusInfo = "Paused after board interaction";
			ui.updateDisplay();
		}
		clearForUnavailable(read) {
			const waitingKey = `${read.kind}:${read.reason}`;
			if (this.identity && isMoveConfirmationPending(this.identity)) return;
			if (this.waitingKey === waitingKey) return;
			this.waitingKey = waitingKey;
			this.invalidateReport();
			this.cancelSiteWork();
			clearArrows();
			if (this.board) attachToBoard(null);
			this.board = null;
			this.lastFenSeen = "";
			this.interruptedFen = null;
			this.previousInputReady = null;
			clearRecommendation();
			BotState.recoveryAction = null;
			BotState.statusInfo = read.reason;
			ui.updateDisplay();
		}
		handlePhase(snapshot) {
			if (snapshot.phase === "live") return false;
			const phaseKey = formatPhaseKey(snapshot, this.identity);
			if (this.waitingKey !== phaseKey) {
				this.waitingKey = phaseKey;
				this.cancelSiteWork();
				clearArrows();
				clearRecommendation();
				this.lastFenSeen = "";
				this.interruptedFen = null;
				this.previousInputReady = snapshot.inputReady;
				BotState.recoveryAction = null;
				BotState.statusInfo = snapshot.phase === "replay" ? "Replay mode" : "Game finished";
				ui.updateDisplay();
			}
			if (snapshot.phase === "finished" && BotState.gameReport) this.generateReport(false);
			return true;
		}
		tick() {
			const read = readSite();
			this.syncBoard(read);
			if (read.kind !== "game") {
				this.clearForUnavailable(read);
				return;
			}
			const snapshot = read.snapshot;
			if (snapshot.identity !== this.identity) {
				const hadIdentity = this.identity !== null;
				this.cancelSiteWork();
				if (hadIdentity) resetEngine();
				this.invalidateReport();
				resetGameReport();
				this.automaticReportSuppressed = false;
				BotState.evalHistory = [];
				this.identity = snapshot.identity;
				this.lastFenSeen = "";
				this.waitingKey = null;
				this.interruptedFen = null;
				this.previousInputReady = null;
				clearRecommendation();
				BotState.recoveryAction = null;
				ui.clearConsole();
				gameHistoryTracker.reset(snapshot.gameId, snapshot.history?.startFen, performance.now(), snapshot.variant);
			}
			if (snapshot.phase !== "replay") gameHistoryTracker.updateFromSnapshot(snapshot);
			if (this.handlePhase(snapshot)) return;
			if (!this.isActive || !this.ready || !BotState.hackEnabled) {
				ui.updateDisplay();
				return;
			}
			this.invalidateReport();
			if (snapshot.identity === this.identity && snapshot.fen !== this.lastFenSeen && isMoveConfirmationPending(snapshot.identity)) return;
			this.waitingKey = null;
			const ourTurn = snapshot.sideToMove === snapshot.playerColor;
			const readinessRestored = this.previousInputReady === false && snapshot.inputReady && ourTurn;
			this.previousInputReady = snapshot.inputReady;
			if (readinessRestored && snapshot.sideToMove === snapshot.playerColor && snapshot.fen === this.lastFenSeen) cancelAnalysis(snapshot.fen);
			if (this.interruptedFen !== null) {
				if (!snapshot.fen || snapshot.fen === this.interruptedFen) return;
				this.interruptedFen = null;
				BotState.recoveryAction = null;
			}
			if (!snapshot.fen) return;
			const positionChanged = snapshot.fen !== this.lastFenSeen;
			if (!positionChanged && !readinessRestored) return;
			if (positionChanged) cancelAnalysis(snapshot.fen);
			clearArrows();
			this.lastFenSeen = snapshot.fen;
			BotState.recoveryAction = null;
			if (ourTurn && !snapshot.inputReady) {
				BotState.statusInfo = "Waiting for board";
				ui.updateDisplay();
				return;
			}
			BotState.statusInfo = ourTurn ? "Analyzing..." : "Waiting for opponent";
			ui.updateDisplay();
			scheduleAnalysis(ourTurn ? "main" : "ponder", snapshot.fen);
		}
	};
	var controller = new BotController();
	function registerMenuCommands(actions) {
		const register = typeof GM_registerMenuCommand === "function" ? GM_registerMenuCommand : typeof window !== "undefined" && typeof window.GM_registerMenuCommand === "function" ? window.GM_registerMenuCommand : null;
		if (register) {
			register("♟ Toggle Ghost Mode", () => {
				toggleGhostMode(actions);
			});
			register("♟ Toggle Bot Automation", () => {
				actions.setEnabled(!BotState.hackEnabled);
			});
		}
	}
	var scbActive = false;
	async function init() {
		if (scbActive) return;
		scbActive = true;
		try {
			BotState.onUpdateDisplay = () => ui.updateDisplay();
			const site = getSite();
			await waitForDocumentBody();
			const actions = {
				setEnabled: (enabled) => controller.setEnabled(enabled),
				refreshSettings: () => controller.refreshSettings(),
				recover: () => controller.recover(),
				generateReport: () => {
					controller.generateReport();
				},
				cancelReport: () => controller.cancelReport(),
				playMove: (uci) => {
					controller.playSuggestedMove?.(uci);
				}
			};
			await buildUI(actions);
			flushSettingsOnUnload();
			registerMenuCommands(actions);
			registerHotkeys(actions);
			controller.init();
			if (!site) {
				BotState.statusInfo = "Unsupported site";
				ui.updateDisplay();
				return;
			}
			const initialEngine = BotState.engine;
			const engineName = engineLabel(initialEngine);
			if (!BotState.hackEnabled) {
				BotState.statusInfo = `Preparing ${engineName}...`;
				ui.updateDisplay();
			}
			warmEngine().then(() => {
				controller.markEngineWarmed?.(initialEngine);
				if (BotState.hackEnabled) return;
				BotState.statusInfo = "Ready";
				ui.updateDisplay();
			}, (error) => {
				if (BotState.hackEnabled) return;
				BotState.statusInfo = error instanceof Error ? `${engineName} warmup failed: ${error.message}` : `${engineName} warmup failed`;
				ui.updateDisplay();
			});
		} catch (error) {
			scbActive = false;
			BotState.statusInfo = error instanceof Error ? error.message : "Initialization failed";
			BotState.recoveryAction = "retry";
			ui.updateDisplay();
		}
	}
	function waitForDocumentBody() {
		if (typeof document === "undefined" || document.body || document.readyState !== "loading") return Promise.resolve();
		return new Promise((resolve) => document.addEventListener("DOMContentLoaded", () => resolve(), { once: true }));
	}
	function registerHotkeys(actions) {
		if (typeof window === "undefined" || typeof window.addEventListener !== "function") return;
		window.addEventListener("keydown", (event) => {
			const target = event.target;
			if (target instanceof Element && target.closest("input, textarea, select, button, a, [contenteditable=\"\"], [contenteditable=\"true\"]")) return;
			if (event.ctrlKey || event.metaKey) return;
			const lower = event.key.toLowerCase();
			if (event.altKey && !event.shiftKey) {
				if (lower === "g") {
					event.preventDefault();
					toggleGhostMode(actions);
				} else if (lower === "a") {
					event.preventDefault();
					BotState.autoMove = !BotState.autoMove;
					Settings.save();
					actions.refreshSettings();
				}
				return;
			}
			if (event.altKey || event.shiftKey || !BotState.hackEnabled || BotState.autoMove) return;
			if (target && isBotOwnedNode(target)) return;
			if (event.code === "Space") {
				event.preventDefault();
				actions.playMove();
			} else if (event.key === "1" || event.key === "2" || event.key === "3") {
				const candidate = BotState.multiPvLines?.[Number(event.key) - 1];
				if (!candidate) return;
				event.preventDefault();
				actions.playMove(candidate.uci);
			}
		});
	}
	init();
})();
