# AGENTS.md — universal-preview

- **Empty `src/rules.ts`:** Keep `SITE_RULES = []` by default; prefer general detection in `src/detect.ts` + adaptive hover probing in `src/pool.ts`.
- **Preview-only scope:** No tag filtering, blocklists, ad removal, or autopaging.
- **Trusted Types & CSP:** Keep `src/settings-ui.ts` DOM-only (no `innerHTML`), handle `effectiveDirective` `media-src` blocks and user-gesture `NotAllowedError` unlock cleanly.
- **Decoder safety:** Reuse no stale `<video>` across stops, clean up streams (`pause()`, `removeAttribute('src')`, `load()`, `remove()`), and respect `HOST_VIDEO_CEILING`.
- **Tests / Check:** Keep `jsdom` pinned at `31.0.1` for Bun compatibility and run `bun run check` + `bunx knip` before committing.
