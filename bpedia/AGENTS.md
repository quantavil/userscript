# AGENTS.md — bpedia

Userscript that filters, sorts and badges performer cards on Babepedia list pages. Stats come from each performer's profile page, because list pages carry only name, photo and sometimes a rating.

`bun run check` runs typecheck, tests, format/lint, knip and the build.

## Layout

| File             | Role                                                              |
| ---------------- | ----------------------------------------------------------------- |
| `src/main.ts`    | Finds cards, decides what to fetch next, applies filters and sort |
| `src/loader.ts`  | Paced one-at-a-time fetching and rate-limit pauses                |
| `src/parser.ts`  | Profile page → `Profile`                                          |
| `src/filters.ts` | Pure matching, sorting and tag logic                              |
| `src/cache.ts`   | GM storage, including conversion of 2.x entries                   |
| `src/ui/`        | Shadow DOM panel and card badges                                  |

## Site facts

- **Rate limit:** Cloudflare answers 429 with `Retry-After` (434 s seen) after a few dozen quick requests. Never raise concurrency, never retry before `Retry-After`, and test with seeded storage rather than real fetches where possible. 100 profiles at burst 8 plus one per 2 s loaded without a 429.
- **Cards:** `.thumbshot` is used for performers, galleries, OnlyFans accounts and sidebar entries. Performers are those linking to `/babe/`; skip `.menuthumb`.
- **Layouts:** most lists are CSS grid; search results are inline-block, so sorting turns them into flex rows.
- **Profile markup:** `.info-item` with `.label` and `.value`; nationality is the `fi-xx` flag class; the printed age stops at death.
- **Photos:** the caption is shifted 5px up over the line gap, so overlays are pinned to a wrapper around the `img` (`.bp-frame`), not placed after it.
- **Images:** jQuery Lazy loads them on `scroll`/`resize` only; dispatch `scroll` after moving or hiding cards.
- **Theme:** dark mode is `body.lightsoff`.
