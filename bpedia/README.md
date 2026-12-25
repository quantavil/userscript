# Babepedia Advanced Filter & Badges

Filters, sorts and badges the performers on Babepedia list pages: Top 100, search results, birthdays, Babegrid and the home page.

## Features

- **Stats strip** along the bottom of each photo: age, cup size, natural (teal) or implants (amber tag), nationality, and the height, favorites or rating you are sorting by. Hover for details.
- **Filters:** name or alias, porn star or not, breasts, age, height, rating, favorites, nationality, ethnicity, cup, hair, eyes, acts.
- **Sort** by rating, favorites, age, height or name.
- **Rate-limit safe:** profiles for cards on screen are fetched first, the rest only when a filter or sort needs them, slowly and one at a time. If Babepedia asks for a pause, the script waits and shows a countdown.
- **Cached** on your device, so each profile is fetched once and refreshed after 90 days. Opening a profile page also saves it.
- **Backup:** export and import under Settings, for example to copy the cache to another computer. Import keeps the newer copy of each profile and also reads 2.x backups.
- Press **F** to open the panel, **Esc** to close it. Follows the site's lightswitch.

The first filter on a new 100-card list takes about three minutes while profiles load. Matches appear as they arrive.

## Install

```bash
bun install
bun run build
```

Then open `dist/bpedia-filter.user.js` in Violentmonkey or Tampermonkey.

## Develop

`bun run dev` serves a live-reloading build; `bun run check` runs all checks.

## License

GPL-3.0-or-later
