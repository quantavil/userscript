# Universal Preview

Lightweight, general, preview-only userscript for desktop and mobile browsers that automatically plays muted, inline (`playsinline`) video previews as cards enter the viewport—with adaptive static & hover discovery and zero site-specific rules.

## Features

- **O(N) Intelligent Grid Detector:** Detects repeating sibling grids (`>= 2` cards) and multi-column masonry grids (`>= 3` matching cards) via bottom-up `WeakMap` ancestor counting, plus a structural thumbnail-grid fallback for hover-injected tube sites (`src/rules.ts` kept empty by default).
- **Rich Source Extraction & Ranking:**
  - Hydrates existing or lazy native `<video data-src>` / `<source data-src>` elements without duplicating players, while skipping main players (`video[controls]`).
  - Extracts `.mp4` / `.webm` / `.m4v` / `.mov` / `.ogv` URLs across `data-*`, non-`data-*` (`mediabook`, `preview`, `vsrc`), JSON-escaped (`\/`, `\u002F`), and inline `onmouseover`/`onmouseenter` handler attributes, plus extensionless CDN URLs on high-confidence preview keys.
  - Scores candidates with cached `video.canPlayType()` support and lightweight/mobile-friendly clip preferences.
  - Hugs the tightest visual thumbnail container around non-avatar media (avoiding `<picture>` and titles) and inserts overlays right after the thumbnail so corner duration/HD badges remain intact.
- **Adaptive Hover-Probe Auto-Discovery:** On thumbnail grids without static preview URLs, hovers one centered visible card for ~600 ms; if the site injects a `<video>` or preview URL, enables viewport-driven hover previewing. Up to 3 cards are tried before the page is treated as a static gallery. Cards added later (infinite scroll) are picked up.
- **Viewport-Center Ranking & Decoder Hygiene:**
  - Ranks candidates by visibility ratio, viewport-center proximity, and active-slot hysteresis (default **3 on touch devices**, **6 on desktop**, configurable 1–12).
  - Pauses every preview while a video with sound is playing elsewhere on the page, when the tab is hidden, or when Data Saver is on.
  - Follows recycled and re-rendered cards, so a virtualized list never shows the previous card's clip.
  - Unlocks after a user gesture on strict `NotAllowedError` browsers, disables PiP/AirPlay/RemotePlayback, releases decoders on stop, and hands the site's own videos back as it found them.
- **Settings Panel:** Trusted-Types-safe Shadow DOM `<dialog>`, top-right on desktop and a bottom sheet at `<=640px`. A live status line says what previews are doing and why. Switches for this site, all sites and hover-only sites, a clip-limit slider, and a **Troubleshooting** section (card outlines and debug report).
- **Shortcuts:** `Alt+Shift+P` opens the panel; the userscript menu has **Preview settings** and **Toggle previews on this site**. Changes apply to other open tabs immediately.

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
3. Open any video grid site, press `Alt+Shift+P` (or use the userscript menu) and switch on **Previews on this site** (or **On for all sites**).
