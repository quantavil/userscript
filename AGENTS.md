# AGENTS.md

General conventions and engineering patterns for `~/Documents/userscript`.

## Toolchain & Structure

- **Runtime & Build:** Use `bun` with TypeScript and Vite (`vite-plugin-monkey` / `vite-plus`); build bundles to `<project>/dist/`.
- **License:** `GPL-3.0-or-later` everywhere (`package.json`, `vite.config.ts`, `LICENSE`, `@license` header).
- **Project Isolation:** Keep each subproject self-contained with its own `package.json`, tests, `README.md`, and local `AGENTS.md`. Do not log per-project changelogs here.

## Engineering Patterns

- **DOM & UI Isolation:** Mount injected UI inside Shadow DOM using `document.createElement` / `createElementNS` / `textContent` (avoid `innerHTML` for Trusted Types CSP safety). Prefer native `<dialog>` / bottom-sheet patterns over blocking host pages.
- **Observers & SPAs:** Filter `MutationObserver` scopes and ignore self-owned elements (`dataset` markers) to prevent feedback loops; hook `popstate`/`hashchange`/`history` cleanly on SPAs and tear down listeners/timers on disable.
- **Persistence:** Prefer `GM_getValue` / `GM_setValue` with `localStorage` fallback and versioned schemas normalized cleanly.
- **Verification:** Run `bun run check` (typecheck, `bun test`, lint/format, `bunx knip`, and `build`) before committing.
