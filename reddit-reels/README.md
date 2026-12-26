# 📱 Reddit Reels

[![GitHub](https://img.shields.io/badge/GitHub-quantavil%2Fuserscript-181717?logo=github&logoColor=white)](https://github.com/quantavil/userscript)
[![Runtime: Bun](https://img.shields.io/badge/Runtime-Bun-f472b6?logo=bun&logoColor=white)](https://bun.sh/)
[![Build: Vite](https://img.shields.io/badge/Build-Vite%20%2B%20TypeScript-646cff?logo=vite&logoColor=white)](https://vitejs.dev/)

A mobile-first userscript (**Violentmonkey** / **Tampermonkey**; Microsoft Edge, Firefox, Vivaldi, Helium, Firefox Android, Safari/Orion) that turns any Reddit feed into a full-screen, swipeable reel: one post per screen, one stream with sound, Reddit video and RedGifs, native voting.

Tap the **Reels** button on a feed. The reel opens over Reddit; the phone's Back button (or ✕ / `Esc`) closes it and leaves you on the post you were watching.

---

## How it works (and why)

The reel is its **own full-screen view** (shadow DOM, own CSS), not a restyle of Reddit's page. Restyling Reddit's markup breaks whenever the markup differs per device, which is what happened in v2. Reddit's page stays underneath, hidden, as the **data source**.

| Piece | How |
|---|---|
| Posts | Read from Reddit's rendered `<shreddit-post>` attributes (title, author, score, media). |
| More posts | Same HTML endpoint Reddit's feed uses (`faceplate-partial[slot=load-after]`, e.g. `/svc/shreddit/community-more-posts/…?after=`). New pages are inserted into Reddit's real feed, so they are live posts. No `.json` API, no rate-limit traps. |
| Reddit video | Direct `packaged-media.redd.it` mp4 (has audio) when Reddit provides one (re-read when the slide opens, since Reddit fills it in late); otherwise the HLS stream through the full `hls.js` build (Reddit keeps audio in a separate playlist, which the light build can't play). Native HLS is only a last resort: Chrome claims support but fails Reddit's streams. If a source fails, the next one is tried. |
| Reddit "gifs" | Served as a silent mp4 (`preview.redd.it/…gif?format=mp4`), played directly. (Before 3.2 they went to the HLS player and failed, e.g. all of r/gifs.) |
| RedGifs | RedGifs API → mp4 → blob. The whole file downloads before it plays, so phones and clips over 15 s get the SD file (it has the audio too), and the next slide's file waits for the current one. Requests go through `GM_xmlhttpRequest` because Reddit's CSP blocks redgifs hosts and RedGifs blocks Reddit referrers. If that fails, the slide falls back to RedGifs' own player iframe, which always starts muted: tap the speaker inside it. |
| YouTube / Streamable | Their embed player, mounted only while the slide is on screen. |
| Audio | Sound is on unless you muted it (only the sound button and `M` change that). **One shared `<video>`** moved into the active slide: only one stream can exist, so no audio bleed. If the browser refuses audible autoplay, the video plays muted with **Tap for sound**; after one tap later slides have sound. |
| Voting | Clicks Reddit's own vote buttons inside the post, so auth and CSRF stay Reddit's. Logged out → a "log in" toast. |
| Loading errors | A failed next page shows "Couldn't load more" on the last slide; tap it to retry. |
| Text posts, polls, media posts | Full-height story: the title is sized by length, the body keeps Reddit's formatting (paragraphs, lists, quotes, links, spoilers) through an allow-list sanitizer. Long bodies fade out; **Read more** (or tapping the text) opens a scrollable reader sheet. Back or `Esc` closes it. The body never scrolls inside the slide, so a swipe always goes to the next post. |
| App nags | Mobile Reddit points post, user and subreddit links at `applink.reddit.com`, an App Link that launches the Reddit app. They are rewritten to `www.reddit.com` (tracking params dropped), and the header **Open App** button is hidden. |
| Comments | Opens Reddit's post page (new Reddit) in a new tab, so the reel keeps its place. |
| Memory | Only the active slide and its neighbours hold images/iframes; far slides are emptied. |
| Fitting the screen | Title and rail share one grid between the top bar and the seek bar, so they never overlap; safe areas (notch, gesture bar) are respected. On screens under 440 px tall the rail becomes a row, and under 600 px wide the title sits above it. Text cards and embedded players stop short of both. |
| Landscape | On a phone held sideways, video slides hide the close button, subreddit, title, rail and seek bar (opacity only, so swiping stays smooth). A tap brings them back for 3 s; they stay while paused. Rotating keeps the same slide in view. |
| Swiping | The slide switches only after the scroll settles, and live UI (seek bar, spinner, pulses) sits in a fixed layer above the track. Changing layout inside a scroll-snap track mid-swipe makes browsers snap back, which felt like "swipe twice". The scroller is also 1 px short of the screen: one that fills it takes over Android's toolbar, which then resizes every slide mid-swipe. |

## Controls

| Gesture / key | Action |
|---|---|
| Swipe up / down, `J` `K`, `↓` `↑` | Next / previous |
| Tap | Play / pause (first tap after a blocked autoplay turns sound on; a ▶ shows when the browser blocked autoplay entirely) |
| Double tap | Upvote |
| Hold a video | 2× speed until you let go |
| Auto-advance button (top right) / `A` | Go to the next post when a video ends (off by default, remembered) |
| `Enter` | Open the reader on a text post |
| Tap a long text post / **Read more** | Reader sheet (Back / `Esc` / ✕ closes it) |
| Rotate the phone (video) | Immersive: only the video; tap shows the controls for 3 s, the next tap plays/pauses |
| Drag the bottom bar | Seek |
| `←` `→` | Gallery image, or seek ±5 s |
| Space | Play / pause |
| `M` | Mute |
| `C` | Captions (Reddit videos that have them) |
| `F` / rail button | Fit ↔ fill screen |
| Back, ✕, `Esc` | Close |

Sound is on by default and a mute is remembered. Vertical videos fill the screen by default; others are letterboxed against black.

---

## Install

1. Install [Violentmonkey](https://violentmonkey.github.io/) (recommended) or [Tampermonkey](https://www.tampermonkey.net/).
2. Open [`dist/reddit-reels.user.js`](./dist/reddit-reels.user.js) and click **Install**.
3. Open a feed on `https://www.reddit.com/` and tap the orange button.

`hls.js` (full build) is loaded via `@require` from jsDelivr. `@connect` covers `api.redgifs.com` / `media.redgifs.com`; allow it when the manager asks.

---

## Project structure

```
src/
├── index.ts              # Entry
├── app.ts                # FAB on feed routes, open/close, Back button, comments in a new tab
├── store.ts              # Remembered switches (mute, auto-advance, hint seen)
├── core/route.ts         # Feed-route matcher + client-side navigation watcher
├── feed/
│   ├── extract.ts        # <shreddit-post> → Post (video/redgifs/embed/gallery/image/text/link)
│   ├── sanitize.ts       # Allow-list copy of a text post's markdown HTML
│   ├── source.ts         # Posts in the page + next pages via Reddit's load-after partial
│   ├── vote.ts           # Native vote buttons
│   └── types.ts
├── media/
│   ├── player.ts         # The one shared <video>: mp4 → HLS fallback chain, RedGifs blob, mute, captions
│   └── redgifs.ts        # Token, gif lookup, blob download (GM_xmlhttpRequest)
├── reel/
│   ├── reel.ts           # Overlay: snap track + fixed HUD, settle-based activation, gestures, keys, voting
│   ├── slide.ts          # Slide shell + mount/unmount of heavy content
│   ├── reel.css          # Shadow-root styles (mobile first, phone column on desktop)
│   └── icons.ts
├── page/declutter.ts     # App links → www.reddit.com, hide "Open App"
├── ui/fab.ts             # Floating Reels button (own shadow root)
└── utils.ts
tests/
├── fixtures/feed.html    # Real Reddit feed markup (video+mp4, video HLS-only, gallery, image, text, link)
├── fixtures/extras.html  # Real "gif" post (r/gifs) and formatted text post (r/tifu)
├── fixtures/server.ts    # Serves them + build + a fake load-after endpoint
├── unit/                 # Extractor, feed paging, routes, RedGifs/API retry, source choice
├── fixtures/tone.webm    # 1 s with audio, stands in for a RedGifs file
├── reel.spec.ts          # Playwright (Pixel 7): open, swipe, unmount, paging, Back, comments tab, keys
├── layout.spec.ts        # Controls on screen and apart at six phone sizes, every kind of slide
└── sound.spec.ts         # Sound on by default, mute remembered, blocked autoplay, RedGifs
```

## Development

```bash
bun install
bun run check            # everything below, in order
bun run typecheck        # strict TypeScript
bun run test:unit
bun run lint             # vite-plus: oxlint + oxfmt (`bun run format` fixes)
bun run knip             # unused files and exports
bun run build            # dist/reddit-reels.user.js (unminified, @license GPL-3.0-or-later)
bun run test:e2e         # needs the build; PW_CHROMIUM=/path/to/chromium to override the browser
```

The Playwright Chromium has no H.264 decoder, so e2e tests check sources, slides and lifecycle, not actual decoding. Playback with audio, RedGifs and voting are checked separately on live Reddit with the built script installed in Violentmonkey.

## Known limits

- Reddit answers 403 for many caption files; the captions button then dims.
- RedGifs clips over 15 s play the SD file on desktop too, because the whole file has to download first.
- RedGifs tokens are tied to the requesting network. Very flaky networks can make lookups fail; the slide then uses RedGifs' iframe player.
- Logged-out Reddit hides NSFW feeds and asks to log in for votes. The script does not bypass Reddit's age/NSFW gates: confirm once with Reddit's own "Yes, I'm over 18" button, or log in with NSFW enabled in your Reddit settings.
- Text bodies come from the feed's preview markup; very long posts may be cut where Reddit cuts the preview. **Comments** opens the full post.
- The reel reads what Reddit renders; if Reddit renames `<shreddit-post>` attributes, `feed/extract.ts` is the one place to update.

## License

[GPL-3.0-or-later](LICENSE)
