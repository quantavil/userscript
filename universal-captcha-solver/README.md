# <img src="icon.svg" width="32" height="32" alt=""> Universal Captcha Solver

[![GitHub](https://img.shields.io/badge/GitHub-quantavil%2Fuserscript-181717?logo=github&logoColor=white)](https://github.com/quantavil/userscript)

Browser userscript and Firefox extension that solves captchas using an AI vision or speech-to-text model you configure: Google Gemini, Groq, OpenRouter, or any OpenAI-compatible endpoint (OpenAI, Ollama, LM Studio, vLLM). Rules are configured per site, and accuracy depends on the model you choose.

## What it supports

| Type | How it works |
|---|---|
| Distorted text and arithmetic | Reads `<img>`, `<canvas>`, `<svg>`, or CSS background images and types the answer into a field. |
| Text questions | Reads a question written on the page (for example, "If tomorrow is Saturday, what day is today?") and types the answer. |
| Click on picture | Sends the image, gets ordered coordinates back, and clicks them in sequence. Optional *Sample images* (such as GeeTest's icon row) are attached alongside the picture. |
| Rotate | Presses a step button once to measure the CSS rotation step, sends all possible rotations as a numbered grid, and presses the button until it reaches the upright position. |
| Image grids (3x3 / 4x4) | Numbers the tiles, clicks matching ones, and handles both "click until none left" rounds and grids where each tile is its own picture (hCaptcha-style). |
| Audio (for grids) | Optional per-site choice (never an automatic fallback): switches to the audio challenge, transcribes the clip with a speech-to-text model, and types the result. |

**Not supported:**
- Token or behavioural captchas (Cloudflare Turnstile, reCAPTCHA v3, invisible scoring)
- Slider and jigsaw puzzles (GeeTest rejects script-made drags), Arkose / FunCAPTCHA, and drag challenges

**Limits of browser automation:** every click and keystroke is a synthetic DOM event (`isTrusted` is `false`), because a userscript cannot move the real cursor. Human-like pacing (curved cursor path, press hold, at least 0.5 s between clicks, uneven typing) does not change that, and other automation signals remain. Sites may still reject correct answers or refuse audio based on their own risk scoring.

## Install

### Userscript (any browser)
Install Tampermonkey or Violentmonkey, open the raw `dist/universal-solver.user.js`, and confirm installation. Updates are pulled from `main`.

### Firefox extension (Firefox 140+ desktop, 142+ Android)
No userscript manager is required; the toolbar button replaces the manager menu.

- **Temporary install:** open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on…**, and select `dist/firefox/manifest.json`. Firefox removes temporary add-ons on restart.
- **Persistent install:** release Firefox only accepts add-ons signed by Mozilla. Upload `dist/universal-solver-firefox.zip` to [addons.mozilla.org](https://addons.mozilla.org/developers/) as *On your own* (unlisted, automatically signed) and install the returned `.xpi`. AMO also requires source for bundled scripts: upload `universal-captcha-solver/`, where `bun install && bun run build` reproduces `dist/`. On Developer Edition, Nightly, or ESR, you can instead set `xpinstall.signatures.required` to `false` in `about:config` and install the zip directly.

Extension storage is separate from the userscript's. Move rules between them with **Backup → Export / Import** (API keys are never exported). If the toolbar popup shows **Allow access to websites**, enable the add-on's site permissions in `about:addons`.

### Quick start
1. Open **Settings → AI provider**, paste an API key, and click **Test with a sample captcha**.
2. On a page with a captcha, choose **Configure this page** and pick the captcha element and answer box.

## Setup guides

### Question, click, and rotate captchas
All three start with **Configure this page**:

- **Question:** click the question text, then the answer box.
- **Click on picture:** click the picture, then press `Esc` (or **Cancel**) when asked for an answer box. If the instruction sits outside the picture, pick it as *Challenge text* in the editor.
- **Rotate:** follow the click steps, then change *Captcha type* to *Turn the picture upright* and pick the **turn button**.

Each flow was tested once on its matching [2captcha demo page](https://2captcha.com/demo) using `gemini-3.5-flash-lite`. Those pages use one fixed puzzle each, so this verifies the workflow rather than overall model accuracy.

### reCAPTCHA v2
Add it from **Settings → Sites → reCAPTCHA v2**. (If you added the preset in 2.2, the button reads **Update reCAPTCHA v2** and keeps your on/off, auto, audio, and auto-tick settings.)

1. Tick "I'm not a robot" yourself, or enable auto-tick below.
2. When Google opens a challenge, the script runs inside the challenge frame:
   - **Pictures (default):** sends the numbered grid with the prompt and clicks the returned tiles. For "click until none left" rounds, it waits for replacement images, re-captures what is on screen, and repeats up to 6 passes before clicking Verify/Next/Skip.
   - **Audio:** clicks the headphones button, downloads the clip, transcribes it, types the words key by key, and clicks Verify.
3. Follow-up rounds (wrong answer or "Next") auto-solve up to **3 rounds**, then pause with "finish by hand". Clicking **Solve** continues.

Switch between pictures and audio with the 🖼 / 🔊 button in the widget or *Solve by* in the rule editor. If Google refuses audio for your network ("automated queries"), switch back to pictures.

**Auto-tick the checkbox** (off by default): edit the rule → *"I'm not a robot" checkbox* → *Tick it for me*. It waits until the checkbox is visible in an active tab, pauses 1–2.5 s, moves along a curve to a random point inside it, and presses for ~60–130 ms once per appearance. Because the click is synthetic, Google may serve more challenges than a real click.

### GeeTest-style icon click
GeeTest v4's icon challenge shows sample icons above a picture of scattered (often rotated) icons to click in order. Set *Captcha type* to **Click on the picture** and pick:

- Captcha image: `.geetest_bg`
- Sample images: `.geetest_ques_tips img` (picking one icon widens to the whole row)
- Challenge text (optional): `.geetest_text_tips`
- Submit button: `.geetest_submit`

Multiple sample elements are combined into one numbered strip; a single sample image is sent as it is. On the official demo (`gt4.geetest.com/demov4/icon-popup-en.html`), clicks passed only when pressed at least ~0.43 s apart, so the solver enforces a 0.5 s minimum gap between presses. In testing, a normal browser profile passed with correct picks, while headless or automation-flagged profiles hit GeeTest's risk block (`result:"forbidden"`) even with correct answers and real CDP input.

### hCaptcha grid (experimental)
Add it from **Settings → Sites → hCaptcha** (marked *beta*). Each tile is a separate image, so the grid is built from the on-screen tiles. Its selectors are not verified against the live widget; if you see "Found 0 tiles" or "No challenge text", re-pick them in the editor. Only the 3x3 "click each image containing…" type is supported.

### Other image grids (iframes)
The script runs inside frames (no `@noframes`), without registering menu commands. Inside a frame, the widget starts minimised at the top-right with its own saved position and mounts only when a matching captcha is present.

To configure one: click inside the frame to focus it, press `Alt+Shift+G`, and pick:
1. the grid image (or the container holding the tile images)
2. one tile (widens to all tiles; press `Esc` to click by position instead)
3. the "Select all…" challenge text
4. the Verify button

Keep the site pattern scoped to the frame's own page. Audio and checkbox selectors can be added in the rule editor.

## AI providers

| Provider | Default vision model | Default speech-to-text (audio) |
|---|---|---|
| Google Gemini | `gemini-3.5-flash-lite` | same model (native audio) |
| Groq | `qwen/qwen3.8-27b` | `whisper-large-v3-turbo` |
| OpenRouter | pick one | `openai/whisper-large-v3` |
| Custom endpoint | pick one | `whisper-1` (`/audio/transcriptions`) |

- **Custom endpoint** accepts any OpenAI-compatible `/v1` base URL (OpenAI, Ollama, LM Studio, vLLM); API keys are optional.
- **Audio** requires a transcription model, not text-to-speech.
- **Fetch list** loads models available to your key. Only OpenRouter reports image-input support, so other providers may include text-only models. Use **Other…** to type any model ID.
- **API keys** are never displayed again after saving. Paste a new key to replace it, or click **Remove**.
- **Structured output:** grid and point answers request enforced JSON where supported (Gemini `responseSchema`, OpenAI-style `response_format`). If an endpoint rejects optional fields (JSON mode, thinking level, `temperature`, `max_tokens`), they are dropped step by step and the working request shape is remembered for the page session.

## Other features
- Two-click picker with live selector preview, match counter, and `↑`/`↓` to widen or narrow the target
- Per-site options: submit button, charset, case, length, math mode, extra model hint
- Pattern scoping (`site.com`, `*.site.com`, `site.com/login`, `site.com/app/*`), most specific match wins
- Auto-solve circuit breaker, retries for `429`/5xx errors, and actionable error messages
- Per-site, per-model stats in **Settings → Sites**: tries, answered, errors, passes (green checkbox, including passes with no challenge), and average solve time
- Draggable dark-mode widget: click the answer to copy, or click **Stop** to cancel a running solve
- Keyboard shortcuts: `Alt+Shift+S` solve, `Alt+Shift+C` configure this page, `Alt+Shift+G` configure an image grid
- Rule export/import (API keys excluded) and cross-tab sync

## Development
```sh
bun install
bun run dev      # rebuild on change
bun run check    # typecheck + build + tests + biome + knip
bun run build    # outputs dist/universal-solver.user.js, dist/firefox/, dist/universal-solver-firefox.zip
```

Stack: Bun, TypeScript (strict), Preact + signals, Valibot, `@medv/finder`, Biome. See [AGENTS.md](AGENTS.md) for architecture notes.

## License
Copyright (C) quantavil. [GPL-3.0-or-later](LICENSE): you may use, modify, and share this project, and distributed derivatives must use the same license with source available. Versions up to 2.3.0 were released under MIT and remain MIT for anyone who already has them.
