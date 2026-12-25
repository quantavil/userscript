# AGENT — github-filter

## Overview
A userscript for advanced GitHub repository search from any page: filter panel, saved presets and a hide list. TypeScript + Preact + `vite-plugin-monkey`, entry `src/index.ts`, built to `dist/github-filter.user.js`.

## Structure
```
src/
├── index.ts       # One observer for navigation/re-renders, Alt+Shift+F, menu commands
├── config.ts      # Keys, selectors, field schema, presets, limits
├── query.ts       # Pure: FormState <-> query/URL, page prefill, warnings, slider math, hide matcher
├── scanner.ts     # Marks result rows matching the hide list
├── storage.ts     # GM storage with localStorage fallback, presets, button preference
├── ui.tsx         # mountApp(): shadow host, floating button, hidden-results notice, dialog
├── controls.tsx   # Field, SmoothSlider, DatePicker
├── styles.ts      # PANEL_CSS (shadow root) and PAGE_CSS (document)
├── icons.tsx      # Octicon paths and <Icon>
└── *.test.ts(x)
```

## Load-bearing decisions
- **No dependency on GitHub's markup for the UI.** The host is a child of `<html>` with a shadow root: Turbo only swaps `<body>`, and page CSS cannot leak in. Do not move the launcher back into GitHub's sidebar or header; that was fragile and only existed on `/search`. The only GitHub selector left is `RESULTS_LIST`, for the hide list.
- **Keydown stops at the shadow host.** Events leave a shadow root retargeted to the host, so GitHub's single-key hotkeys would fire while typing.
- **GitHub repository search syntax (verified live, Dec 2026).** `(a OR b)` returns wrong results, so `OR` is emitted bare (old parenthesised URLs still parse). A bare `OR` combines correctly with qualifiers but is ignored next to other plain words. More than 5 operators returns zero results. `queryWarnings` covers the last two.
- **The field schema drives everything.** Add a qualifier in `TEXT_FIELDS` / `CHOICE_FIELDS` and it is rendered, compiled and parsed. Language values split on commas only (names have spaces).
- **Hidden rows use a data attribute**, which survives React rewriting `className`. `scanResults` is stateless.
- **`DateRange.days`** keeps “last N days” presets relative.
- **CSS order.** Media queries sit after the base rules they override; at equal specificity an earlier media block is silently dead.

## Dependencies & Setup
- Package manager: `bun`
- Runtime: `preact` 11.2 (the only dependency)
- `bun install`, `bun run build`, `bun run dev`, `bun run test`, `bun run tsc`, `bun run lint`, `bun run knip`, `bun run check`
- GM grants: `GM_getValue`, `GM_setValue`, `GM_registerMenuCommand`. Keys use the `ghf:` prefix.
- Toolchain: `vite-plus` 1.7.0, `vite-plugin-monkey` 8.1.1, TypeScript 7.0, Biome 2.6.8, happy-dom 21, Knip 6.
