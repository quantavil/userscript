# GitHub Filter

[![GitHub](https://img.shields.io/badge/GitHub-quantavil%2Fuserscript-181717?logo=github&logoColor=white)](https://github.com/quantavil/userscript)

Advanced repository search from **any GitHub page**. Press `Alt+Shift+F` or the round button in the corner: sliders for stars and forks, date pickers, owner, topic, license, saved presets and a hide list.

It uses GitHub's Primer colours, so it follows light, dark and auto themes. It lives in its own shadow root and does not depend on GitHub's page layout.

---

## What it does

### Filters instead of qualifier syntax

| Control | It searches |
|---|---|
| All of these words → `rust async` | `rust async` |
| Any of these words → `react, vue` | `react OR vue` |
| Owner or organisation → `sindresorhus` | `user:sindresorhus` |
| Language → `python, -html` | `language:python -language:html` |
| Language → `Jupyter Notebook` | `language:"Jupyter Notebook"` |
| Topic → `cli` / License → `mit` | `topic:cli license:mit` |
| Archived → Exclude | `archived:false` |
| Forked repos → Only forks | `fork:only` |
| Stars, 500 to 1k | `stars:500..1000` |
| Stars, lower thumb at 500 | `stars:>=500` |
| Forks, upper thumb at 100 | `forks:<=100` |
| Created, 2024-01-01 → 2024-06-30 | `created:2024-01-01..2024-06-30` |
| Pushed, `30d` | `pushed:>=` 30 days before today |

GitHub limits `OR` in repository search, and the panel warns about both cases:

- **Any of** is ignored when **All of** also has words. Use it with filters only.
- More than 5 `AND`/`OR`/`NOT` operators returns nothing.

### Starts from where you are

- On a results page the current URL is read back into the controls.
- On a topic page the topic is filled in.
- On a user or organisation profile the owner is filled in.

Unsent edits are kept if you close and reopen the panel on the same page.

### Presets

Name the current filters and press Save. Saving under an existing name updates it. Chips at the top load a preset, run it (`➔`) or delete it (click twice). `7d`, `30d` and `1y` stay relative to the day you run them.

### Hides noise

**Hide results containing** drops result rows mentioning any of the words (whole words, so `bot` leaves "robotics" alone). A notice next to the button says how many were hidden and can show them.

---

## Install

1. Install [Violentmonkey](https://violentmonkey.github.io/) or [Tampermonkey](https://www.tampermonkey.net/).
2. Build it (below), then open `dist/github-filter.user.js` in your userscript manager.

## Using it

| Action | How |
|---|---|
| Open / close | `Alt+Shift+F`, the corner button, or the userscript manager menu |
| Search | `Enter` in a filter field, or **Search** |
| Search in a new tab | `Ctrl+Enter` / `⌘+Enter` |
| Close | `Esc` or click outside |
| Hide the corner button | Userscript manager menu → **Show / hide floating button** |

On phones the panel opens as a bottom sheet with larger touch targets.

## Development

```bash
bun install
bun run build   # → dist/github-filter.user.js
bun run dev     # vite dev server
bun run test    # vitest
bun run tsc     # typecheck
bun run lint    # biome
bun run knip    # unused files/exports/dependencies
bun run check   # tsc + test + lint + knip + build
```

## Notes

Presets are kept in the userscript manager's storage. Presets from earlier versions in `localStorage` are picked up automatically; an old `repo` field becomes a `repo:` term.

## License

GPL-3.0-or-later
