# AGENTS.md

Monorepo rules for `~/Documents/userscript`:

- **Toolchain:** Use `bun` with TypeScript + Vite (`vite-plugin-monkey`) / `vite-plus`; output bundles live in `<project>/dist/`.
- **License:** `GPL-3.0-or-later` everywhere (`package.json`, `vite.config.ts`, `LICENSE`, and userscript headers).
- **Isolation:** Keep each userscript self-contained with its own `package.json`, tests, `README.md`, and project-specific `AGENTS.md` (do not dump per-project changelogs here).
- **Verification:** Run project checks (`bun run check` or `bun test` + `bun run build`, plus `bunx knip` where configured) before committing.
