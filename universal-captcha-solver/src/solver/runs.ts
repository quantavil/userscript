import type { SiteRule } from '../config/schema.ts';
import { rotationOf, turnBetween, wrap } from '../dom/angle.ts';
import { humanClick, pageElementAt, pause, pointIn, timing, typeInto, waitFor } from '../dom/click.ts';
import { isTextField } from '../dom/fill.ts';
import { backgroundUrl, tileOpacity, tileSignature, tileSources, tilesLoaded } from '../dom/tiles.ts';
import type { CapturedImage, captureAudio, captureImage, captureRotations, captureTiles } from '../image/capture.ts';
import type { Provider, ProviderConfig } from '../providers/types.ts';
import { abortError, parseUrl } from '../util.ts';
import { AnswerError } from './answer.ts';
import { normalizeSpoken } from './audio.ts';
import { sleep, withRetry } from './errors.ts';
import { buildGridPrompt, parseGridAnswer, resolveGridSize } from './grid.ts';
import { buildPointPrompt, buildRotatePrompt, parsePoints } from './points.ts';

/** Everything a grid or audio run needs; built per solve by the controller. */
export interface RunContext {
  rule: SiteRule;
  provider: Provider;
  cfg: ProviderConfig;
  signal: AbortSignal;
  /** False once a newer run superseded this one. */
  current: () => boolean;
  capture: typeof captureImage;
  captureTiles: typeof captureTiles;
  captureAudio: typeof captureAudio;
  captureRotations: typeof captureRotations;
  /** Pause between tile clicks. */
  clickDelay: () => number;
  /** Called once per model request (stats). */
  onRequest: () => void;
}
export interface RunResult {
  answer: string;
  warning?: string;
}

/** "Click until there are none left" grids. After this many re-checks, press the button anyway. */
export const MAX_DYNAMIC_PASSES = 6;
/** English wording of reCAPTCHA's dynamic grids; only lengthens how long we watch for swaps. */
const DYNAMIC_WORDING = /none left|no more|until there are none/i;

const q = (sel: string) => (sel ? document.querySelector(sel) : null);
const textOf = (el: Element | null) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();

async function pressSubmit(ctx: RunContext): Promise<void> {
  if (!ctx.rule.submit) return;
  await pause(250, 650, ctx.signal);
  if (!ctx.current()) throw abortError();
  const button = q(ctx.rule.submit);
  if (button) await humanClick(button, { signal: ctx.signal });
}

/**
 * After clicking, decides whether the grid is the "replace the tile" kind and, if so, waits for
 * the new pictures. Static grids only add a selection mark, so nothing changes within the window
 * and the answer stands. Dynamic grids fade the clicked tile out and load a new picture into it.
 */
export async function waitForReplacement(
  clicked: Element[],
  before: string[],
  expectDynamic: boolean,
  signal?: AbortSignal,
): Promise<boolean> {
  const changed = (t: Element, i: number) => !t.isConnected || tileSignature(t) !== before[i];
  const started = await waitFor(
    () => clicked.some((t, i) => changed(t, i) || (t.isConnected && tileOpacity(t) < 0.95)),
    expectDynamic ? 3000 : 1200,
    signal,
  );
  if (!started) return false;
  await waitFor(
    () =>
      clicked.every((t, i) => changed(t, i)) &&
      tilesLoaded(clicked.filter((t) => t.isConnected)) &&
      clicked.every((t) => !t.isConnected || tileOpacity(t) >= 0.95),
    9000,
    signal,
  );
  await pause(250, 450, signal);
  return true;
}

/**
 * Image grid: send the numbered grid with the challenge text, click the tiles the model names,
 * re-check replaced tiles until the model finds none, then press the blue button.
 */
export async function runGrid(ctx: RunContext, el: Element): Promise<RunResult> {
  const { rule, provider, cfg, signal } = ctx;
  const check = () => {
    if (!ctx.current()) throw abortError();
  };
  const queryTiles = () => (rule.tiles ? [...document.querySelectorAll(rule.tiles)] : []);

  let tiles = queryTiles();
  const size = resolveGridSize(rule.gridSize, tiles.length);
  const total = size * size;
  if (rule.tiles && tiles.length !== total) {
    throw new Error(`Found ${tiles.length} tiles, expected ${total} (${size}x${size}). Check the tiles selector`);
  }
  if (rule.compose && !tiles.length) throw new Error('Building the picture from tiles needs a tiles selector');
  const instruction = textOf(q(rule.instruction));
  if (!instruction && !rule.hint) throw new Error('No challenge text: set the instruction selector or a hint');
  const prompt = buildGridPrompt(size, instruction, rule.hint);

  const ask = async (image: Awaited<ReturnType<typeof captureTiles>>) => {
    ctx.onRequest();
    const raw = await withRetry(() => provider.complete(cfg, { image, prompt, json: 'tiles', signal }), { signal });
    check();
    return parseGridAnswer(raw, total);
  };

  const first = rule.compose
    ? await ctx.captureTiles(tiles, { signal })
    : await ctx.capture(el, { signal, grid: size });
  let picks = await ask(first);

  // Without a tiles selector, click the centre of each cell over the captcha image.
  const cell = (n: number) => {
    const r = el.getBoundingClientRect();
    const w = r.width / size;
    const h = r.height / size;
    return { left: r.left + ((n - 1) % size) * w, top: r.top + Math.floor((n - 1) / size) * h, width: w, height: h };
  };
  const expectDynamic = DYNAMIC_WORDING.test(instruction);
  const clickedAll = new Set<number>();
  let passes = 0;

  await pause(300, 800, signal); // a person looks before clicking
  for (;;) {
    passes++;
    const before = picks.map((n) => (tiles[n - 1] ? tileSignature(tiles[n - 1] as Element) : ''));
    for (const [i, n] of picks.entries()) {
      if (i > 0) {
        const delay = ctx.clickDelay();
        await pause(delay, delay * 1.4, signal);
      }
      check();
      const tile = tiles[n - 1];
      if (tile) {
        await humanClick(tile, { signal });
      } else {
        const at = pointIn(cell(n));
        const target = pageElementAt(at);
        if (!target) throw new Error(`Nothing clickable at tile ${n}`);
        await humanClick(target, { at, signal });
      }
      clickedAll.add(n);
    }
    // Replacement detection needs real tile elements; by-position grids are treated as static.
    if (!picks.length || !tiles.length || passes >= MAX_DYNAMIC_PASSES) break;
    const clicked = picks.map((n) => tiles[n - 1] as Element);
    if (!(await waitForReplacement(clicked, before, expectDynamic, signal))) break;
    check();
    tiles = queryTiles();
    if (tiles.length !== total) break;
    picks = await ask(await ctx.captureTiles(tiles, { signal }));
  }

  await pressSubmit(ctx);
  const list = [...clickedAll].sort((a, b) => a - b);
  const answer = list.length ? `Tiles ${list.join(', ')}` : 'No matching tiles';
  return {
    answer: passes > 1 ? `${answer} (${passes} passes)` : answer,
    warning: refetchWarning(first),
  };
}

const refetchWarning = (image: { refetched: boolean }) =>
  image.refetched ? 'Image was re-downloaded; it may differ from the one shown' : undefined;

const isRendered = (el: Element) => {
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
};

/** The sample pictures in order: what the selector matches, or the pictures inside the one box it matches. */
function sampleItems(selector: string): Element[] {
  const found = [...document.querySelectorAll(selector)].filter(isRendered);
  const [box, ...others] = found;
  if (!box || others.length) return found;
  const inside = tileSources(box)
    .map((s) => s.el)
    .filter(isRendered);
  return inside.length > 1 || (inside.length === 1 && !backgroundUrl(box)) ? inside : found;
}

/** One picture is sent as it is; separate ones become a numbered strip, so their order is explicit. */
async function captureSamples({ rule, signal, ...ctx }: RunContext): Promise<CapturedImage | undefined> {
  if (!rule.samples) return undefined;
  // They can render after the captcha does, and drawing one early would send a blank.
  const items = await waitFor(
    () => {
      const els = sampleItems(rule.samples);
      return els.length && tilesLoaded(els) ? els : null;
    },
    5000,
    signal,
  );
  if (!items) throw new Error('Sample images not found or not loaded. Check the samples selector');
  const [only, ...others] = items;
  if (only && !others.length) return ctx.capture(only, { signal });
  if (items.some((el) => !tileSources(el).length)) throw new Error('Sample images must be <img> or CSS pictures');
  return ctx.captureTiles(items, { signal });
}

/** Click-on-picture captchas: the model says where, in order, and we click there. */
export async function runClick(ctx: RunContext, el: Element): Promise<RunResult> {
  const { rule, provider, cfg, signal } = ctx;
  const image = await ctx.capture(el, { signal });
  const samples = await captureSamples(ctx);
  const prompt = buildPointPrompt(textOf(q(rule.instruction)), rule.hint, Boolean(samples));
  ctx.onRequest();
  const raw = await withRetry(() => provider.complete(cfg, { image, samples, prompt, json: 'points', signal }), {
    signal,
  });
  if (!ctx.current()) throw abortError();
  const spots = parsePoints(raw);

  el.scrollIntoView?.({ block: 'nearest', inline: 'nearest' }); // a point off screen can't be clicked
  await pause(300, 800, signal);
  for (const [i, spot] of spots.entries()) {
    if (i > 0) {
      const delay = ctx.clickDelay();
      await pause(delay, delay * 1.4, signal);
    }
    if (!ctx.current()) throw abortError();
    const r = el.getBoundingClientRect();
    const at = { x: r.left + spot.x * r.width, y: r.top + spot.y * r.height };
    const target = pageElementAt(at) ?? el;
    // Markers and canvases laid over the picture are its siblings; anything further off is not the captcha.
    if (!(el.parentElement ?? el).contains(target)) throw new Error('Something is covering the captcha');
    await humanClick(target, { at, signal });
  }

  await pressSubmit(ctx);
  return {
    answer: `Clicked ${spots.length} ${spots.length === 1 ? 'spot' : 'spots'}`,
    warning: refetchWarning({ refetched: image.refetched || Boolean(samples?.refetched) }),
  };
}

/** Waits for the picture to turn away from `from` and come to rest (sites often animate it). */
async function restingAngle(el: Element, from: number, signal: AbortSignal): Promise<number | null> {
  const moved = () => Math.abs(turnBetween(from, rotationOf(el))) > 1;
  if (!(await waitFor(moved, 3000, signal))) return null;
  let last = rotationOf(el);
  for (let i = 0; i < 25; i++) {
    await sleep(80 * timing.scale, signal);
    const now = rotationOf(el);
    if (now === last) break;
    last = now;
  }
  return last;
}

/**
 * "Turn the picture upright": press the turn button once to learn the step, show the model every
 * position it can be turned to, then press the button until it reaches the chosen one.
 */
export async function runRotate(ctx: RunContext, el: Element): Promise<RunResult> {
  const { rule, provider, cfg, signal } = ctx;
  const check = () => {
    if (!ctx.current()) throw abortError();
  };
  const button = q(rule.turnButton);
  if (!button) throw new Error('Turn button not found. Check its selector');

  const before = rotationOf(el);
  await humanClick(button, { signal });
  const first = await restingAngle(el, before, signal);
  check();
  if (first === null) throw new Error('The button did not turn the picture in a way the solver can measure');
  const step = turnBetween(before, first);
  const count = Math.round(360 / Math.abs(step));
  if (count < 2 || count > 72 || Math.abs(count * Math.abs(step) - 360) > 2) {
    throw new Error(`Unsupported turn step of ${Math.round(Math.abs(step))} degrees`);
  }

  const angles = Array.from({ length: count }, (_, i) => wrap(first + i * step));
  const image = await ctx.captureRotations(el, angles, { signal });
  ctx.onRequest();
  const prompt = buildRotatePrompt(count, rule.hint);
  const raw = await withRetry(() => provider.complete(cfg, { image, prompt, json: 'tiles', signal }), { signal });
  check();
  const [pick, ...others] = parseGridAnswer(raw, count);
  if (pick === undefined || others.length) throw new AnswerError('The model did not choose one position');

  for (let i = 1; i < pick; i++) {
    const delay = ctx.clickDelay();
    await pause(delay, delay * 1.4, signal);
    check();
    const from = rotationOf(el);
    await humanClick(button, { signal });
    if ((await restingAngle(el, from, signal)) === null) throw new Error('The picture stopped turning');
  }

  await pressSubmit(ctx);
  return { answer: `Turned ${pick} ${pick === 1 ? 'step' : 'steps'}`, warning: refetchWarning(image) };
}

/** The clip's URL from an <audio>, <source> or download link. */
export function audioUrl(el: Element): string {
  if (el instanceof HTMLAudioElement) return el.currentSrc || el.src || el.querySelector('source')?.src || '';
  if (el instanceof HTMLSourceElement) return el.src;
  if (el instanceof HTMLAnchorElement) return el.href;
  const raw = el.getAttribute('src') ?? el.getAttribute('href') ?? '';
  return raw ? (parseUrl(raw)?.href ?? '') : '';
}

/**
 * Audio: switch the challenge to audio if needed, download the clip, transcribe it with the
 * speech-to-text model, type what was heard and press the button.
 */
export async function runAudio(ctx: RunContext): Promise<RunResult> {
  const { rule, provider, cfg, signal } = ctx;
  const findClip = () => {
    const el = q(rule.audioSource);
    const url = el ? audioUrl(el) : '';
    return url ? url : null;
  };

  let url = findClip();
  if (!url) {
    const button = q(rule.audioButton);
    if (!button) throw new Error('Audio button not found. Check the audio button selector');
    await pause(300, 800, signal);
    await humanClick(button, { signal });
    url = await waitFor(findClip, 8000, signal);
    if (!url) throw new Error('No audio challenge appeared. The site may be refusing audio for your network');
  }
  if (!ctx.current()) throw abortError();

  const audio = await ctx.captureAudio(url, { signal });
  ctx.onRequest();
  const raw = await withRetry(() => provider.transcribe(cfg, { audio, signal }), { signal });
  if (!ctx.current()) throw abortError();
  const answer = normalizeSpoken(raw);

  const input = q(rule.audioInput);
  if (!isTextField(input)) throw new Error('Audio answer box not found');
  await pause(400, 1100, signal); // "listening" before typing
  await typeInto(input, answer, signal);
  await pressSubmit(ctx);
  return { answer };
}

/** Image mode while the audio version is showing: go back to pictures and wait for the grid. */
export async function switchToImages(rule: SiteRule, signal: AbortSignal): Promise<Element | null> {
  const button = q(rule.imageButton);
  if (!button) return null;
  await humanClick(button, { signal });
  return waitFor(() => q(rule.captcha), 8000, signal);
}
