# Universal Preview

Lightweight, general, preview-only userscript for desktop and mobile browsers that automatically plays muted, inline (`playsinline`) video previews as cards enter the viewport—with adaptive static & hover discovery and zero site-specific rules.

## Features

- **O(N) Intelligent Grid Detector:** Detects repeating sibling grids (`>= 2` cards) and multi-column masonry grids (`>= 3` matching cards) via bottom-up `WeakMap` ancestor counting, plus a structural thumbnail-grid fallback for hover-injected tube sites (`src/rules.ts` kept empty by default).
- **Rich Source Extraction & Ranking:**
  - Hydrates existing or lazy native `<video data-src>` / `<source data-src>` elements without duplicating players, while skipping main players (`video[controls]`).
  - Extracts `.mp4` / `.webm` / `.m4v` / `.mov` / `.ogv` URLs across `data-*`, non-`data-*` (`mediabook`, `preview`, `vsrc`), JSON-escaped (`\/`, `\u002F`), and inline `onmouseover`/`onmouseenter` handler attributes, plus extensionless CDN URLs on high-confidence preview keys.
  - Scores candidates with cached `video.canPlayType()` support and lightweight/mobile-friendly clip preferences.
  - Hugs the tightest visual thumbnail container around non-avatar media (avoiding `<picture>` and titles) and inserts overlays right after the thumbnail so corner duration/HD badges remain intact.
- **Adaptive Hover-Probe Auto-Discovery:** On thumbnail grids without static preview URLs, safely probes one centered visible card for ~400 ms; if the site injects a `<video>` or preview URL on hover, enables viewport-driven hover previewing automatically, otherwise leaves static galleries alone.
- **Viewport-Center Ranking & Decoder Hygiene:**
  - Ranks candidates by visibility ratio, viewport-center proximity, and active-slot hysteresis (default **3 on mobile**, **6 on desktop**, configurable 1–12).
  - Unlocks gracefully after user gesture (`pointerdown`/`keydown`) on strict `NotAllowedError` browsers, scopes CSP violations via `effectiveDirective`, respects `saveData` and `document.hidden`, disables PiP/AirPlay/RemotePlayback, and releases decoders cleanly on `stop()`.
- **Top-Right Inspector & Bottom Sheet:** Trusted-Types-safe Shadow DOM `<dialog>` anchored cleanly to the top-right corner on desktop and a bottom sheet on mobile (`<=640px`), opened via **Preview settings** with live playing/tracked counts, **Active** / **Off** status pill, quick clip cap presets (`2` / `3` / `6` / `8`) + fine stepper, **Auto-enable everywhere**, **Smart hover discovery**, **Inspect overlays** (`OK`, `HOVER`, `CAP`, `NO-URL`, `CSP`, `AUTOPLAY`, `ERR`), and **Copy Debug Report**.

## Development

```bash
bun install        # install dependencies
bun test           # unit tests
bun run typecheck  # tsc --noEmit
bun run check      # typecheck, tests, vp check, knip, and build
bun run build      # writes dist/universal-preview.user.js
```

## Installation

1. Install [Violentmonkey](https://violentmonkey.github.io/) or [Tampermonkey](https://www.tampermonkey.net/).
2. Install `dist/universal-preview.user.js`.
3. Open any video grid site and open **Preview settings** from your userscript menu to enable that site (or turn on **Auto-enable on all websites**).
