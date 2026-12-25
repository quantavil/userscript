# AGENTS.md — universal-preview

Project-specific guidance for `universal-preview`.

## Scope & Architecture

- **General-first, empty `src/rules.ts`:** `SITE_RULES` in `src/rules.ts` is kept empty (`[]`) by default. Only add a declarative `SiteRule` (`id`, `hostPattern`, `cardSelector`, `wrapSelector`, `previewAttrs`) if a specific site genuinely cannot be handled by static or adaptive hover detection in `src/detect.ts` + `src/pool.ts`.
- **Preview-only scope:** Do not add tag filtering, keyword blocklists, ad removal, or autopaging/infinite scroll here.
- **Pure extraction vs. runtime pool:** Keep `src/detect.ts` pure (testable with `jsdom`) with O(N) bottom-up `WeakMap` grid scanning and candidate scoring; keep `IntersectionObserver`, `HTMLVideoElement` lifecycle and adaptive hover probing isolated in `src/pool.ts`.
- **Card nodes get recycled:** Never assume a card or wrap still holds the clip it did. Cache per card, drop the cache through `pool.invalidate(node)` on mutations, and key failures by clip URL, not by element.
- **SPA routes:** Use `navigation.currententrychange` / `popstate` / `hashchange` plus an `href` comparison in `scan()`. Do not patch `history`: the userscript sandbox never sees the page's calls.
- **Settings writes (`src/main.ts`):** Start every write from `loadSettings()`, or a stale tab overwrites other tabs' sites.
- **Settings panel & Trusted Types (`src/settings-ui.ts`):** Build the Shadow DOM `<dialog closedby="any">` top-right panel / mobile bottom sheet strictly via `document.createElement` / `createElementNS` / `textContent` (zero `innerHTML`); keep the light-dismiss fallback. `src/pool.ts` handles `SecurityPolicyViolationEvent.effectiveDirective` and the `NotAllowedError` gesture unlock.
- **Storage (`src/storage.ts`):** Store versioned settings (`schemaVersion: 2`, migrating `v1`) in `GM_getValue`/`GM_setValue` keyed by `normalizeHost`.
- **Decoder safety (`src/pool.ts`):** Create owned `<video>` elements cleanly with PiP/RemotePlayback/AirPlay disabled, avoid racing empty-`src` `load()` errors across recycled nodes, restore native `<video>` properties on stop, gate new owned players against active host `<video>` decoders (`HOST_VIDEO_CEILING`), and stop all previews while a video with sound plays outside the cards.

## Verification

Run `bun run check` (`tsc --noEmit && bun test && vp check && knip && vp build`) before committing any change. Note: keep `jsdom` pinned at `31.0.1` until Bun supports `jsdom@31.3.0`'s `undici.interceptors.decompress`.
