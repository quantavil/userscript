# Super Chess Bot repository guidance

## Current release

- Version 13.1.0 adds dual-engine support (`Stockfish 19` default + patched `Julia 1.0 WASM` via `engine/julia.wasm` with `wasm32::simd128` forward inference reaching `875–911 kN/s` and `2866 ± 67` MLE UCI_Elo on 120 games @ `2800–3100`, `MultiPV`, `UCI_Chess960`, `searchmoves`, `ponder`/`ponderhit`, terminal `mate 0`/`cp 0`, and cooperative `MessageChannel` depth/PV-leg stepping), a manual-first Game Report (`gameReport` defaults `false`, stored under `scb_settings_v2` without legacy migration) with an independent per-report engine toggle (`reportEngine`), an **Open interactive review ↗** deep-link button (`src/game/report/external-review.ts`) redirecting via deflate-compressed `#/import?z=...` hash fragments to `https://quantavil.github.io/chess-review/` (`quantavil/chess-review`), strict single-comment terminal PGN formatting in `buildPgn` (`src/game/pgn.ts`), continuous manual-play mode (`autoMove: false` never pauses on board clicks + clickable Play/Multi-PV buttons + `Space` / `1-3` / `Alt+A` / `Alt+G` hotkeys), single-turn `EvalTrendGraph` visibility (`premoveHit` numeric evals included), Activity log engine-switch confirmation (`Switched engine to ...`), and premove soundness fixes (defended-capture filter in `populateRecaptureFallbacks`, `depth >= 4` gating + clean replacement on opponent-turn Multi-Branch premoves, mate preservation on own-turn chain steering, and `blunderShield` protection when `targetElo` throttling is active). Keep package.json and both generated userscript headers aligned.
- Release verification: 506 tests across 38 suites (plus 12 Cargo tests), Biome (`2.6.10`), strict TypeScript, Knip (`6.55.0`), Vite+ (`1.10.0`), `stockfish@19.0.2`, and all four production builds (`bundle`, `chesscom`, and `.min` variants). Benchmarks are Node 26 V8 WASM observations, not calibrated live premove coverage.

## Stack, builds, and license

- Use Bun for package installation, scripts, and tests. Run `bun install --frozen-lockfile` and `bun run check` from this directory.
- Keep the production outputs: `dist/bundle.user.js` + `dist/bundle.min.user.js` for Chess.com and Lichess, and `dist/chesscom.user.js` + `dist/chesscom.min.user.js` for Chess.com alone.
- Keep package metadata, userscript headers, and `LICENSE` at GPL-3.0-or-later. Preserve version-pinned Stockfish and Julia (`engine/julia.wasm`) resource URLs and SHA-256 hashes when changing engine resources. `engine/julia/` contains the MIT-licensed Rust source for the optional Julia 1.0 WASM engine (patched for `MultiPV`, `UCI_Chess960`, `searchmoves`, `ponder`/`ponderhit`, terminal `mate 0`/`cp 0`, and cooperative `MessageChannel` depth stepping).
- There is no hosted CI for this project. `.github/workflows/super-chess-bot.yml` was removed on 2026-10-13 after both of its runs failed; `bun run check` must be run locally before committing.

## Architecture boundaries

See [docs/architecture.md](docs/architecture.md) for the responsibility map. Keep browser-specific controller access and submission inside `sites/`; keep chess rules and notation browser-independent; keep engine search independent of UI and move submission. App commands own automation lifecycle, reporting eligibility, and recovery. UI actions dispatch commands through the app.

Use one owned engine worker at a time. Validate current session and position before applying a result. Keep move confirmation provenance explicit and wait for the requested ply. Never describe Chess.com controller-local FEN/SAN observation as server acceptance; do not add direct socket writes or fabricate acknowledgement events.

## Supported runtime

- The current supported game scope is standard player games on Chess.com and Lichess (including Chess960). Automation starts disabled.
- UCI castling encoding depends on the engine mode: an orthodox engine is sent the king-destination square, while a `UCI_Chess960 true` engine expects king-takes-rook. Both directions of that conversion live in `chess/position.ts` (`makeEngineUci` / `parseEngineUci`), so replay, history recording and PGN export agree with each other.
- PyChess has been removed from runtime, tests, host matches and userscript metadata. Old handoffs and browser records mentioning PyChess are historical and are not support claims.
- Non-standard and fairy variants are not supported. Fairy-Stockfish is completely removed.
- Chess.com positions are controller-local observations. Lichess positions come from validated site-owned round steps. See [docs/support-matrix.md](docs/support-matrix.md).

## Behavior constraints

- Preferences are described exactly once, in the `SETTING_SPECS` field table in `settings/schema.ts`. It drives the defaults, the persisted schema, the live store, what `Settings.save` writes, and what the panel reads and writes. Add a preference there, never to a second list. Flag preferences are real booleans, and `SettingsData` is derived from `BotState` so the two views cannot drift.
- Persist settings on `pagehide`/`beforeunload` through `debounce`'s `flush`; a trailing write that is still pending when the page goes away would otherwise be lost.
- Tablebase lookup is standard-chess only, limited to eligible positions with at most seven pieces. Keep the in-memory cache bounded at 256 entries and keyed by the first four FEN fields, because Syzygy is indexed on the position and not on the move counters. Keep DTZ separate from DTM, never format DTZ as mate, and never compare one move's DTM against another's DTZ. A decided position with no exact DTM reports a capped centipawn score so an empty evaluation is never read as no score. Hold a failed lookup out of the network for a cooldown instead of retrying once per ply. Race tablebase with local search without delaying a usable local result. Failed or unusable local results must leave a viable lookup running.
- Preserve a per-turn clock baseline across ticking snapshots. Use clock delta plus a known increment when available; otherwise estimate elapsed time from wall time.
- Preserve exact terminal UCI evaluations when `bestmove (none)` has no PV: mate zero is a loss for the side to move, cp zero is a terminal draw. Do not fabricate equality when the engine supplies no score. Regression coverage includes the supplied 52-ply checkmate game.
- Reports are local estimates, `gameReport` auto-start defaults `false`, and the report card includes a per-report engine switcher (`reportEngine`: `stockfish` | `julia`). Reports are permitted only when the adapter reports a finished game, and never without an adapter at all. Default depth is 18 and the allowed depth is 10–26. The report searches to depth: it passes a zero time budget so the engine runs `go depth N` with no `movetime`, and it requests a single Multi-PV line because it reads only each position's evaluation. Surface a failed pass as a retryable error instead of returning silently to idle. Cancel report work when its session becomes ineligible. Ongoing-game replay is ineligible; explicit cancellation suppresses automatic regeneration until manual generation or a new game.
- Automatic recovery is limited to two retries per session-position. Do not automatically repeat a move after a transport dispatch attempt with an uncertain outcome.
- Normal-mode premove engine (introduced in v12.0.0) combines own-turn recapture-chain steering, opening book replies, and an opponent-turn Multi-Branch Ponder Table (up to 6 candidate branches). Entries are keyed by 3-field FEN (`fenKey`), and all candidate replies are validated for legality via `chessops`. When `premove` is enabled, hits dispatch with 0 ms delay. Opponent-turn search runs depth-only (`budget = 0`) up to depth 8 to progressively arm candidate branches. On unexpected moves or toggling premove off, the table clears immediately and falls back to standard search.
- Closed Shadow DOM is UI encapsulation only. Ghost Mode hides the panel and overlays for streaming; never promise zero detectability or invisibility.
- Preserve historical benchmark records as observations from their recorded builds. They do not establish calibrated Elo or current site support.

## Verification

`bun run check` runs Biome, strict TypeScript, Knip, Vitest, and both production builds. Keep tests at observable adapter, app, engine, history, settings, UCI, and pure-display boundaries; the project has no DOM test environment, so render helpers expose their formatting and bounds as pure functions. Browser verification is manual and is not part of the move loop.

The completed [premove plan](docs/superpowers/plans/2026-10-14-hybrid-premove-engine.md), [implementation plan](docs/superpowers/plans/2026-10-13-reliability-and-architecture.md), and [execution ledger](docs/superpowers/plans/2026-10-13-execution-ledger.md) record the refactor, review corrections, and verification limits (428 tests across 34 suites passed).

## Madman · max aggression

### Ownership and settings

- `madmanMode` is a persisted boolean declared once in SETTING_SPECS, default false. The panel label is exactly `Madman · max aggression`; keep documentation and both built userscripts aligned.
- `engine/madman.ts` owns legal proposals, geometric/PV pressure ranking, the estimated cp envelope. `engine/madman-search.ts` owns bounded restricted discovery and optional capture probes. The scheduler owns lifecycle, current-position checks, submission and observed-move continuation seeding.
- Madman owns final selection while enabled. It bypasses target-Elo error sampling and therefore its Blunder shield; do not silently add either selector after Madman. A tablebase result that wins the existing race remains authoritative.

### Search and selection contracts

- Baseline MultiPV is six, bounded by legal-move availability. At budgets >=80 ms, allocate 65% to baseline search. Extra proposals are limited to four, including an optional hyper-aggressive book suggestion; all require engine evaluation before dispatch.
- Extra candidates are searched together with the original engine move. Require a complete distinct same-depth batch at depth >=6, exact finite scores, anchor stability within the same 120 cp threshold and compliance with the original/batch reference envelope. Incomplete, mixed, shallow or unknown comparisons retain the authoritative engine move. A newer positive mate takes priority over older completed snapshots.
- Maximum estimated concession is 120 cp on every turn. There is no 50 cp rule, cooldown or risk tracker. Anchor drift checks also use the 120 cp constant; there is no second centipawn risk threshold. Search estimates are experimental, not strength guarantees.
- Pressure includes attacks into the enemy king zone, cheaper-piece attacks on valuable targets, pawn contact, checks and the next two legal own-move positions of a searched PV. Geometry is style preference, not proof of threats. Do not revive a retreat veto, queen-count trade penalty, pseudo-cliff or sigmoid safety guarantee.
- Optional capture probes require a turn allocation >=400 ms and remaining time, search only legal captures of the selected offer and use depth <=10. “Bait checked” requires depth >=6 and at least 100 cp improvement for the original mover. Convert the opponent-root score; keep the selected root score unchanged. This annotation is not a calibrated human-error prediction.
- Optional searches use positive movetime, validated searchMoves, the session AbortSignal and one absolute performance.now deadline. Check expiration again after queue/setup delay, stop gracefully, and retain a usable result on optional failure. One worker only. Stop/drain overhead may exceed the allocation.
- UCI bound/unscored PVs must not inherit an older exact evaluation at a new move/depth. Final bestmove evaluation must belong to that move. Preserve current positive mate evidence even if MultiPV comes from an older complete iteration.

### Madman premoves

- `engine/madman-premove.ts` owns a separate bounded cache (six predicted branches, four extra offered-piece capture branches, and one independently seeded attack continuation; at most eleven entries), context matching, evidence priority and serialized branch preparation. Preserve normal `ArmedPremoveMap` behavior separately.
- With Madman and Premove enabled, seed only the chosen legal PV continuation after submitted movement is observed, before confirmation-settled listeners run. `planned` entries have unknown branch concession (`null`) and no borrowed root evaluation. They are intentionally speculative, not full selections.
- After observed own movement, retain legal capture hints for the moved piece in root/history/session/settings/variant scope, even if the chosen PV has no continuation. Pass those hints to opponent-clock preparation; add up to four missing capture branches before the ordinary six. Continue capture preparation on optional prediction failure. Clear hints with the cache, and never infer captures from another session or history.
- Opponent-clock preparation predicts six replies at depth 3. Immediately publish legal `prediction` PV replies with unknown concession and empty evaluation, without overriding selected `planned` attacks. Per branch, publish an aggressive `seed` choice from a complete distinct exact-scored same-depth depth-3 comparison of up to three moves. Then merge four attacking proposals, compare at depth 4, and publish complete `fast` selections. Both use the existing pressure ranking and 120 cp allowance; neither proves a global loss bound.
- After breadth, refine each branch with a six-line baseline and existing analyzeMadman discovery under an 80–250 ms branch allocation. Publish ordinary `full` entries only from completed depth >=6 baselines/selections; an authoritative positive mate is an explicit exception. Source priority is full > fast > seed > planned > prediction; never let a weaker stage overwrite a stronger one, or a nonmating result overwrite a known positive mate. Current authoritative positive mates are accepted even if the corresponding MultiPV snapshot is older/incomplete.
- Each speculative prediction/fast search has an 80 ms absolute deadline; full refinement has one shared allocation deadline. Keep one worker and propagate cancellation. A completed cache hit dispatches without awaiting speculative worker drain or another selection. A miss uses foreground Madman. Skip synthetic timing waits whenever Madman and Premove are both on.
- Cache entries require session identity, full canonical FEN including en passant/draw counters, exact history context, relevant settings and legal UCI. Preserve compatible cache entries across controller position changes; clear unexpected positions, new sessions, mode/settings changes and consumed tables. Snapshot history arrays to avoid later mutation.
- Existing unchecked book dispatch, normal chain steering and lowest-value recapture fallbacks remain bypassed. Planned selected-attack and empty-branch prediction continuations are explicit accepted exceptions to requiring a fresh own-turn comparison for every move. Keep unknown concession distinct from zero.
- Coverage, aggression quality and strength remain uncalibrated. The 70% hit-rate objective is not a guarantee. “No intentional delay” is not zero browser/transport latency. Keep adapter confirmation provenance and uncertain-dispatch recovery unchanged.

### Verification and references

- Run `bun run check` locally before committing; preserve both dist outputs. Cover mate/score provenance, incomplete batches, both colors, castling/promotion, deadline/setup expiration, optional failures, cancellation and setting interactions.
- Design: docs/superpowers/specs/2026-10-15-madman-design.md. Implementation/review ledger: docs/superpowers/plans/2026-10-15-madman-mode-pipeline.md. Observations: docs/madman-verification.md. Premove research/design: docs/madman-improvement-research.md.
- Do not claim calibrated strength, human-trap probability, aggression frequency or live browser latency from the native smoke test.
