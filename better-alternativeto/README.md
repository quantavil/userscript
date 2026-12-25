# Better AlternativeTo

[![GitHub](https://img.shields.io/badge/GitHub-quantavil%2Fuserscript-181717?logo=github&logoColor=white)](https://github.com/quantavil/userscript)

Userscript for [alternativeto.net](https://alternativeto.net). Puts an app's real
links on its card, pins a compact filter bar to the top of the page, and moves
dark mode out of the hamburger menu.

## What it changes

**Links on the cards.** Every app card gains a row of chips: 🌐 Website, ❯ GitHub
and ⬇ App Stores (Play, iOS, Steam, F-Droid, Flathub, …). More than one social
account is folded into a **+N social** button. Cards on listing, search,
category and home pages all get them.

**Is the project alive?** The GitHub chip shows how long ago the last push was
(`· 3d`, `· 8mo`), in amber after a year, or `archived`.

**A filter bar that stays put**, on pages that have the site's toolbar:

- a text filter over the apps on the page (`ai docker` needs both words,
  `-windows` excludes); press `/` to jump to it
- a **likes range** (min / max)
- **Has website** and **Has source** toggles
- **Sort** (Rank, Likes, Popular, Added, Views)
- **Compact** view where the site offers it, remembered across pages
- chips for the facets in the URL, each removable with one click
- a **Filters ▾** button that shows the site's own facet panel, which stays open
  while you pick facets

The search, likes range and toggles are kept in `sessionStorage`, so they
survive paging and are cleared when the tab closes. They filter the rendered
page; the site's facets and sort work server-side over the whole listing.

**Dark mode in the header.** A ☾ / ☀ button next to Sign In on every page,
driving the same `localStorage.theme` and `<html data-theme>` the site uses.

## Install

```bash
bun install
bun run build
```

Then add `dist/better-alternativeto.user.js` to Tampermonkey / Violentmonkey.

```bash
bun run check   # typecheck, tests, lint/format, knip, build
```

## How the links are fetched

AlternativeTo is a Next.js app-router site. Requesting an app page with an
`RSC: 1` header returns the flight payload (about 110KB against 430KB of HTML),
which contains `"externalLinks":[{name,url,type}]` and the repo's last push.

Fetches are lazy (an `IntersectionObserver` fires when a card scrolls near the
viewport), capped at 4 in flight, deduplicated, and cached in `localStorage`
under `bat:v2:<slug>` for 7 days; expired entries are swept on load. A failed
fetch is not cached and shows a retry button.

## Notes

- The likes range and text filter apply to the apps on the current page, not the
  whole listing — AlternativeTo has no server-side likes filter. Pair them with
  **Sort: Likes** to range over the top of the list.
- The last-push date is the one AlternativeTo last recorded, not a live GitHub
  lookup.
- Nothing depends on the site's CSS class names, which are content-hashed per
  build. Everything is keyed off `data-testid` and `aria-label` attributes.
- Colours come from the site's own CSS custom properties, so both themes work.
