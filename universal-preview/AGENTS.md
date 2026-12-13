# AGENTS.md — universal-preview

Engineering constraints & patterns:

- **Detection vs. Runtime:** Keep pure DOM/URL extraction (`src/detect.ts`) decoupled from `IntersectionObserver` / `<video>` / hover lifecycle (`src/pool.ts`). Keep `src/rules.ts` (`SITE_RULES`) empty unless general detection cannot cover a site.
- **UI & CSP Safety:** Build Shadow DOM `<dialog>` UI purely with DOM APIs (no `innerHTML`); check `effectiveDirective` on `securitypolicyviolation` and unlock `NotAllowedError` via user gesture listeners.
- **Media Cleanup:** Never recycle `<video>` elements across synchronous `stop()`/`start()` ticks (avoids stale empty-`src` `MediaError` code 4), restore mutated host video properties on teardown, and gate new players against active host `<video>` elements.
- **Verification:** Keep `jsdom` pinned at `31.0.1` for Bun compatibility; run `bun run check` and `bunx knip` before committing.
