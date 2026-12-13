# AGENTS.md — universal-preview

Project-specific guidance for `universal-preview`.

## Scope & Architecture

- **General-first, empty `src/rules.ts`:** `SITE_RULES` in `src/rules.ts` is kept empty (`[]`) by default. Only add a declarative `SiteRule` (`id`, `hostPattern`, `cardSelector`, `wrapSelector`, `previewAttrs`) if a specific site genuinely cannot be handled by static or adaptive hover detection in `src/detect.ts` + `src/pool.ts`.
- **Preview-only scope:** Do not add tag filtering, keyword blocklists, ad removal, or autopaging/infinite scroll here.
- **Pure extraction vs. runtime pool:** Keep `src/detect.ts` pure (testable with `jsdom`) with O(N) bottom-up `WeakMap` grid scanning and candidate scoring; keep `IntersectionObserver`, `HTMLVideoElement` lifecycle, SPA URL tracking, and adaptive hover probing isolated in `src/pool.ts`.
- **Top-right inspector & Trusted Types (`src/settings-ui.ts`, `src/pool.ts`):** Build the Shadow DOM `<dialog closedby="any">` top-right inspector drawer / mobile bottom sheet strictly via `document.createElement` / `createElementNS` / `textContent` (zero `innerHTML`); support light-dismiss fallback, `@starting-style` + `allow-discrete` transitions, `SecurityPolicyViolationEvent.effectiveDirective`, and `NotAllowedError` user-gesture unlock cleanly.
- **Storage (`src/storage.ts`):** Store versioned settings (`schemaVersion: 2`, migrating `v1`) in `GM_getValue`/`GM_setValue` keyed by `normalizeHost`.
- **Decoder safety (`src/pool.ts`):** Create owned `<video>` elements cleanly with PiP/RemotePlayback/AirPlay disabled, avoid racing empty-`src` `load()` errors across recycled nodes, restore native `<video>` properties on stop, and gate new owned players against active host `<video>` decoders (`HOST_VIDEO_CEILING`).

## Verification

Run `bun run check` (`tsc --noEmit && bun test && vp check && knip && vp build`) and `bunx knip` before committing any change. Note: keep `jsdom` pinned at `31.0.1` until Bun supports `jsdom@31.3.0`'s `undici.interceptors.decompress`.
