# Super Chess Bot

Version **13.1.1** — adds manual play assist (`Play` button, clickable Multi-PV rows, hotkeys), compressed PGN redirect to [`quantavil.github.io/chess-review/`](https://quantavil.github.io/chess-review/), selectable **Julia 1.1 WASM** (`388 KiB`) dual-engine support alongside **Stockfish 19 Lite**.

A GPL-3.0-or-later browser userscript for local chess analysis and move automation in standard player games on Chess.com and Lichess.

[![Multi-site install](https://img.shields.io/badge/Install-bundle.user.js-success?logo=tampermonkey)](dist/bundle.user.js)
[![Multi-site minified](https://img.shields.io/badge/Install-bundle.min.user.js-brightgreen?logo=tampermonkey)](dist/bundle.min.user.js)
[![Chess.com install](https://img.shields.io/badge/Install-chesscom.user.js-orange?logo=chess.com)](dist/chesscom.user.js)
[![Chess.com minified](https://img.shields.io/badge/Install-chesscom.min.user.js-yellow?logo=chess.com)](dist/chesscom.min.user.js)
[![License](https://img.shields.io/badge/License-GPL--3.0--or--later-blue.svg)](LICENSE)

## What it does

- Offers **Madman · max aggression**, an optional aggression-first policy with attacking candidate discovery and occasional evaluation concessions up to 120 cp.
- Runs Stockfish 19 Lite or Julia 1.1 locally in a Web Worker for standard chess and Chess960 games (selectable in the panel).
- Reads and submits standard moves through each site's controller integration (or assists manual play when `Auto move` is off, with clickable **Play** / Multi-PV lines and `Space` / `1`–`3` / `Alt+A` / `Alt+G` hotkeys). Automation starts disabled.
- FEN-keyed premoves with no intentional delay: normal mode combines recapture chains, book replies and six opponent branches; Madman prepares early attacks and up to four additional captures of offered pieces.
- Shows up to three Multi-PV engine lines with colored arrows, persistent across plies, optional opening-book choices, and a local scoresheet with PGN export.
- Offers an on-demand post-game report (`Auto game report` defaults off) with an independent engine toggle (**SF 19** / **Julia 1.1**) in the report card header, plus an **Open interactive review ↗** button that redirects with the current game's compressed PGN in a URL hash (`#/import?z=...`) to [`quantavil.github.io/chess-review/`](https://quantavil.github.io/chess-review/) for a full move-by-move review (_Brilliant / Great / Mistake / Blunder_, eval graph, tactics, and mistake puzzles). Its local search runs to depth — depth 18 by default, settable from 10 to 26 — and only starts when requested or when auto-report is enabled on a finished game.
- Queries the Lichess Syzygy service for eligible standard positions with up to seven pieces. Lookups race local search, use a 256-entry in-memory cache keyed by full FEN, and keep DTZ (distance to zeroing) separate from DTM (distance to mate). The first usable result wins; a valid local search result returns without tablebase grace time.
- Provides Ghost Mode for streaming. It hides the panel and board overlays; the closed Shadow DOM only encapsulates panel UI and does not promise undetectability.

The completed [premove plan](docs/superpowers/plans/2026-10-14-hybrid-premove-engine.md), [refactor plan](docs/superpowers/plans/2026-10-13-reliability-and-architecture.md), and [execution ledger](docs/superpowers/plans/2026-10-13-execution-ledger.md) record the changes and verification.

See the [support matrix](docs/support-matrix.md) for site scope and move-observation limits, and the [architecture notes](docs/architecture.md) for module responsibilities.

## Install

1. Install Tampermonkey or Violentmonkey.
2. Install [the multi-site bundle](dist/bundle.user.js) ([minified](dist/bundle.min.user.js)) for Chess.com and Lichess, or [the Chess.com build](dist/chesscom.user.js) ([minified](dist/chesscom.min.user.js)) for Chess.com only.
3. Open a standard player game, wait for **Ready**, then enable automation.

For Lichess, configure the userscript manager to inject into the page context. In Violentmonkey, enable **Settings → Advanced → Synchronous page mode** and reload the page.

> [!WARNING]
> **Mobile Firefox & Lichess CSP**: Firefox for Android does not support synchronous `webRequestBlocking`, preventing userscript managers from patching CSP headers or nonces. Because Lichess enforces a strict nonce-based `<meta>` Content Security Policy, userscript managers on Firefox for Android cannot inject into the required page context and will report _"Could not inject script"_ (or fail to capture the round controller).
>
> **Mobile recommendations:**
> - **Chromium-based mobile browsers**: Use a browser with extension support like Kiwi Browser, Lemur, or Cromite, where Violentmonkey or Tampermonkey can inject normally.
> - **Chess.com**: Works on mobile browsers without this restriction, as Chess.com does not enforce the same meta CSP.
> - **Firefox Nightly / Fennec / Mull**: If `about:config` is accessible, toggling `security.csp.enable` to `false` disables CSP enforcement globally.

## Engine & Benchmarks

Super Chess Bot supports **two single-threaded WASM engines** selectable from the panel (`Stockfish 19` default, or `Julia 1.1`):

1. **Stockfish 19 Lite (`stockfish-19-lite-single`, default):** `~1.8 MB` `.wasm` + `28 KB` `.js` (`nn-61e7af4bb97d.nnue`), loaded via SHA-256-pinned `@resource` directives from `unpkg.com`. Strongest overall (>3190 `UCI_Elo` scale).
2. **Julia 1.1 (`anandh8x/julia` `v1.1.0` WASM `+simd128`):** `388.2 KiB` (`397,513 B`) `wasm32-unknown-unknown` (`+simd128`) binary ([`engine/julia.wasm`](engine/julia.wasm)) using the v1.1 retrained **984-byte** fractal-synthesized neural evaluation model (`julia_984b.jnet`; optional `512 B` `q4` model in crate) with native `wasm32::simd128` inference (`forward_wasm_simd128`), loaded via a SHA-256-pinned `@resource` from this repository. Patched in [`engine/julia/`](engine/julia) to add `MultiPV`, `UCI_Chess960`, `searchmoves`, `ponder`/`ponderhit`, terminal `mate 0`/`cp 0` reporting, and cooperative `MessageChannel` depth/MultiPV-leg stepping for mid-search `stop`, alongside upstream v1.1.0 search/cache fixes (`insufficient_material`, `stalemate` ordering, `EvalCache`/`PawnCache` key bit, singular verification PV guard).

- **How engines are loaded (not embedded inline):** Neither `.user.js` bundle embeds a WASM binary inline. [metadata.ts](src/userscript/metadata.ts) pins `stockfish.js`, `stockfish.wasm`, and `julia.wasm` via Tampermonkey/Violentmonkey `@resource` directives with `#sha256=` integrity hashes. On install, the userscript manager downloads and caches them locally; [worker-client.ts](src/engine/worker-client.ts) resolves them via `GM_getResourceText` / `GM_getResourceURL`, wraps them in `Blob` URLs, and runs the selected engine in a single-threaded Web Worker (no `SharedArrayBuffer` / COOP+COEP headers required). Switching engines logs `Switched engine to Julia 1.1` / `Stockfish 19` in the Activity log once warmup completes, and searched move statuses append the active engine label.

### Side-by-Side Comparison (`1T` Single-Threaded WASM, `Hash=16MB`, Node 26 V8)

| Metric / Feature                               | Stockfish 19 Lite (`stockfish-19-lite-single`, default)           | Julia 1.1 (`anandh8x/julia` `v1.1.0` WASM `+simd128`)                                            |
| ---------------------------------------------- | ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| **WASM / Payload Size**                        | `~1.8 MB` `.wasm` + `28 KB` `.js`                                 | **`388.2 KiB`** (`397,513 B`) `.wasm` (`wasm32-unknown-unknown`) + inline worker                 |
| **Neural Model**                               | Embedded `nn-61e7af4bb97d.nnue` (~1 MB) + incremental accumulator | **984 B** (`julia_984b.jnet` v1.1) fractal net + WASM SIMD128 (`i32x4_dot_i16x8`)                |
| **Cold Startup (`uci` → `readyok`)**           | `197.4 ms` (`MPV=1`) / `195.1 ms` (`MPV=3`)                       | **`38.5–39.0 ms`** (`21.3 ms` in-process; **~5× faster**)                                        |
| **Search Throughput (10-pos avg)**             | `386.6 kN/s` (`MPV=1`) / `479.0 kN/s` (`MPV=3`)                   | **`645.7 kN/s`** (`MPV=1`) / **`707.4 kN/s`** (`MPV=3`) (`+simd128` kernel)                      |
| **Avg Time to `depth 12` (10 pos)**            | **`51.2 ms`** (`MPV=1`) / **`145.0 ms`** (`MPV=3`)                | `171.4 ms` (`MPV=1`) / `308.3 ms` (`MPV=3`)                                                      |
| **Avg Depth @ `500 ms` (10 pos)**              | **`16.4`** (`MPV=1`) / **`14.7`** (`MPV=3`)                       | `14.4` (`MPV=1`) / `13.1` (`MPV=3`)                                                              |
| **Depth @ `100 ms` (10 pos)**                  | **`12–16`** (`MPV=1`) / **`10–14`** (`MPV=3`)                     | `9–13` (`MPV=1`) / `7–13` (`MPV=3`)                                                              |
| **Playing Strength (`100 ms/mv`)**             | **> 3190** (`11–1–0` vs `UCI_Elo=3190`; est. `~3350–3550+`)       | **`2832 ± 68`** (`120`g vs SF19 `UCI_Elo=2800–3100`; `30–24–66`, `35.0%`)                        |
| **Head-to-Head (`100 ms/mv`)**                 | **8–1–1** (`MPV=1`) & **10–0–0** (`MPV=3`)                        | **1–1–8** (`MPV=1`) & **0–0–10** (`MPV=3`)                                                       |
| **`MultiPV` / `UCI_Chess960` / `searchmoves`** | Native support (`MultiPV` `1..256`)                               | Added in [`engine/julia/`](engine/julia) (`MultiPV` `1..256`)                                    |
| **Cooperative mid-search `stop`**              | Emscripten Asyncify                                               | `MessageChannel` depth & Multi-PV leg stepping ([`julia-worker.ts`](src/engine/julia-worker.ts)) |
| **License**                                    | GPL-3.0                                                           | MIT (engine crate) / GPL-3.0-or-later (userscript)                                               |

- **Choose Stockfish 19 Lite (default)** for maximum strength (~500+ Elo stronger at `100 ms/move`), deeper tactical search, and incremental NNUE eval.
- **Choose Julia 1.1 WASM** for a ~4.7× smaller WASM download (`388.2 KiB` vs `~1.8 MB`), ~5× faster cold startup, ~2832 UCI_Elo strength at `~646–707 kN/s` (`+simd128`), or experimenting with a 984-byte fractal neural evaluator while keeping Multi-PV, Chess960, and Madman compatibility.

## Madman · max aggression

Enable **Madman · max aggression** below **Blunder shield** in the panel. It defaults off and remembers your choice. The selected engine (`Stockfish 19` or `Julia 1.1`) remains the search engine; Madman changes candidate discovery and final selection to favor attacking positions. Quiet moves can qualify when their searched continuation builds sustained pressure.

### How a turn works

1. **Establish a baseline.** Search up to six MultiPV lines. With a turn allocation of at least 80 ms, baseline search receives 65% of the allocation, reserving the rest for discovery. Below 80 ms, use the baseline alone.
2. **Measure attacking pressure.** Legally replay each candidate. Count geometric attacks into the enemy king's surrounding squares, attacks by cheaper pieces on more valuable targets, pawn contact and checks. Also sample pressure after our next two moves in the legal searched PV. These style points rank candidates; they do not change engine centipawn scores or prove a tactic.
3. **Apply the risk envelope.** Allow an estimated concession of up to 120 cp against the best analyzed candidate. The same 120 cp ceiling applies every turn, with no cooldown. Preserve known winning mates and exact tablebase results. Incomplete, unknown, mixed-depth or shallow baseline comparisons retain the engine move.
4. **Discover additional moves.** Rank legal moves outside the baseline by immediate attacking features and propose up to four. An enabled opening book can contribute a hyper-aggressive suggestion, but it must be searched. Re-evaluate the proposals alongside the original engine move in one restricted search, using up to 75% of the time still available. Require a complete same-depth batch at depth six or deeper, a stable baseline evaluation and compliance with the risk envelope before replacing the existing choice.
5. **Optionally check bait.** At turn allocations of at least 400 ms, remaining time can probe legal captures of the selected offered piece, to depth ten at most. “Bait checked” requires at least depth six and an estimated improvement of 100 cp for us if the opponent takes the offer. The probe uses the opponent's score perspective correctly; it annotates the selected move and does not inflate its root evaluation or predict human behavior.
6. **Validate and submit.** Recheck the current game and position, display the chosen PV/evaluation, and use the existing site adapter and move-confirmation path. Failed optional work falls back to a usable result; cancellation discards stale work.

The 120 cp limit and style weights are experimental tuning, not guarantees of soundness or preserved engine strength. Optional searches share the turn deadline, but feature computation, graceful worker stop/drain and browser scheduling can exceed the search allocation. No full-game aggression, sacrifice-quality or strength benchmark has been established. The [verification record](docs/madman-verification.md) includes unit/integration checks and a small native-engine smoke test.

### Interaction with other controls

| Control           | While Madman is enabled                                                                                                                                                                             |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Target Elo        | Deliberate weaker-move sampling is bypassed; Madman owns final selection.                                                                                                                           |
| Blunder shield    | The Elo shield is bypassed; Madman's own risk and mate rules apply.                                                                                                                                 |
| Opening book      | Hyper-aggressive book suggestions require engine evaluation; instant book dispatch is suspended.                                                                                                    |
| Premove           | Enables early attacking replies, six predicted branches plus up to four offered-piece capture branches, and deeper upgrades. Valid cache hits dispatch without another search or intentional delay. |
| Background ponder | Madman premove preparation runs on the opponent's clock when Premove is on, even if Background ponder is off. With Premove off, background analysis can still run.                                  |
| Tablebases        | A tablebase result that wins the existing race remains authoritative.                                                                                                                               |

### Madman premoves

Turn on the existing **Premove** control alongside Madman. The goal is maximum aggression and speed. Replies become available in stages:

1. **Planned:** after our move is observed, arm the selected attack's legal PV continuation immediately. Also retain legal ways the opponent can capture the piece we just offered, even if the PV is short.
2. **Prediction:** the opponent-turn depth-three search predicts six moves. Reuse its legal reply continuations immediately to fill empty branches. Their concession is unknown; they cannot replace our already planned attack.
3. **Seed:** each branch's existing three-candidate depth-three search immediately selects an aggressive reply with the same 120 cp allowance. This adds no engine search.
4. **Fast:** compare those candidates plus four extra attacking proposals at depth four and publish the selected attack. Add up to four omitted captures of our offered piece and prepare their replies first, so accepting bait can trigger an immediate punishment. A capture branch is prepared even if ordinary prediction fails. Each speculative search slice has an 80 ms deadline; worker draining can add overhead.
5. **Full:** after breadth, upgrade branches using the six-line Madman baseline and optional attacking discovery, with 80–250 ms allocated per branch.

The cache holds up to eleven entries: six ordinary branches, four additional captures and the independently planned continuation. Priority is full > fast > seed > planned > prediction, with known winning mates protected. All evaluated stages rank attacks within the same estimated 120 cp allowance; there is no cooldown. Depth-three and depth-four search can miss defenses or stronger legal moves. Planned/prediction continuations have no fresh comparison and no claimed cp guarantee. These are deliberate aggression/speed tradeoffs.

The cache checks game identity, full canonical FEN including en passant and draw counters, history, relevant settings and legality. A hit submits through the normal site adapter after the opponent's move is observed; it does not queue a blind native site premove. A miss runs foreground Madman search. With Madman and Premove on, synthetic dynamic timing waits are skipped on both hits and misses. Cached dispatch does not wait for speculative worker drain.

Normal-mode book/recapture/PV premoves remain separate. Madman does not blindly recapture offered pieces. Coverage depends on the opponent's reply and how much preparation finishes; **70% is a target, not a measured hit rate**. See the [research, measurements and trade-offs](docs/madman-improvement-research.md).

See the [design](docs/superpowers/specs/2026-10-15-madman-design.md) and [implementation plan](docs/superpowers/plans/2026-10-15-madman-mode-pipeline.md).

## Development

From this directory, run:

```sh
bun install --frozen-lockfile
bun run check
```

The check runs Biome, TypeScript, Knip, Vitest, and both production builds. Run it locally before committing; this project has no hosted CI.

The [browser verification notes](docs/browser-verification.md) record results from earlier builds, including PyChess-era runs. Treat those results as historical observations, not current platform support or calibrated Elo evidence.

## License

GPL-3.0-or-later. See [LICENSE](LICENSE) and the pinned engine resource notices in the generated userscript headers.
