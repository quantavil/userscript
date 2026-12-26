/** One test per bug found in the 2.6.0 audit (each failed against 2.5.0), and for the UI fixes after it. */
import { afterEach, describe, expect, test } from 'bun:test';
import * as v from 'valibot';
import { type SiteRule, SiteRuleSchema } from '../src/config/schema.ts';
import { createStore, type KV } from '../src/config/store.ts';
import { cancelPick, pickElement } from '../src/dom/picker.ts';
import { tileSources } from '../src/dom/tiles.ts';
import { watchCaptcha } from '../src/dom/watch.ts';
import { type Http, HttpError, type HttpRequest } from '../src/net/http.ts';
import { createProviders } from '../src/providers/index.ts';
import { normalizeAnswer } from '../src/solver/answer.ts';
import { createController } from '../src/solver/controller.ts';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const image = { mime: 'image/png', base64: 'AAAA' };
const cfg = (model: string) => ({ apiKey: 'KEY', model, baseUrl: '' });

afterEach(() => {
  document.body.innerHTML = '';
});

test('a page that keeps animating cannot starve captcha detection', async () => {
  document.body.innerHTML = '<div id="spin"></div>';
  const spin = document.querySelector('#spin') as HTMLElement;
  let n = 0;
  const seen: string[] = [];
  const watch = watchCaptcha(
    () => '#cap',
    (_el, reason) => seen.push(reason),
    50,
  );
  await sleep(80);
  const anim = setInterval(() => spin.setAttribute('style', `left:${n++}px`), 10);
  document.body.insertAdjacentHTML('beforeend', '<img id="cap" src="a.png">');
  await sleep(300);
  clearInterval(anim);
  watch.stop();
  expect(seen).toContain('found');
});

test('an SVG captcha redrawn in place counts as a new challenge', async () => {
  document.body.innerHTML = '<svg id="cap"><path d="M0 0"></path></svg>';
  const seen: string[] = [];
  const watch = watchCaptcha(
    () => '#cap',
    (_el, reason) => seen.push(reason),
    10,
  );
  await sleep(40);
  (document.querySelector('#cap') as Element).innerHTML = '<path d="M9 9"></path>';
  await sleep(40);
  watch.stop();
  expect(seen).toEqual(['found', 'changed']);
});

function controllerFor(rule: Record<string, unknown>, extra: { now?: () => number; onAsk?: () => void } = {}) {
  const data = new Map<string, unknown>();
  const kv: KV = {
    get: <T>(k: string, d: T) => (data.has(k) ? (data.get(k) as T) : d),
    set: (k, value) => void data.set(k, structuredClone(value)),
    keys: () => [...data.keys()],
  };
  const store = createStore(kv);
  store.setApiKey('gemini', 'k');
  store.saveSite('example.com', v.parse(SiteRuleSchema, rule));
  const registry = createProviders(async () => ({ status: 200, text: '' }));
  registry.gemini.complete = async () => {
    extra.onAsk?.();
    return '{"tiles":[1]}';
  };
  const ctl = createController({
    store,
    registry,
    capture: async () => ({ mime: 'image/png', base64: '', width: 1, height: 1, refetched: false }),
    location: () => ({ hostname: 'example.com', host: 'example.com', pathname: '/' }),
    clickDelay: () => 0,
    now: extra.now,
  });
  ctl.rematch();
  return { ctl, store };
}

const GRID = { kind: 'grid', captcha: '#cap', instruction: '#task', submit: '#verify', auto: false };

test('the round cap still applies when each round takes longer than 30 s', async () => {
  document.body.innerHTML = '<p id="task">Select buses</p><img id="cap" src="a.png"><button id="verify"></button>';
  let t = 1_000_000;
  let asks = 0;
  const { ctl } = controllerFor(GRID, {
    now: () => t,
    onAsk: () => {
      asks++;
      t += 45_000; // a slow model, or several "click until none left" passes
    },
  });
  for (let i = 0; i < 5; i++) {
    (document.querySelector('#cap') as HTMLImageElement).src = `round${i}.png`;
    await ctl.solve('auto');
    t += 1_000;
  }
  ctl.stop();
  expect(asks).toBe(3);
  expect(ctl.status.value.text).toMatch(/Gave up/);
});

test('picture mode stays reachable while the audio version is showing (so the widget stays up)', async () => {
  document.body.innerHTML = '<audio id="clip" src="c.mp3"></audio><button id="back"></button>';
  const { ctl } = controllerFor({
    ...GRID,
    auto: true,
    audioSource: '#clip',
    audioInput: '#heard',
    imageButton: '#back',
  });
  let switched = 0;
  document.querySelector('#back')?.addEventListener('click', () => switched++);
  ctl.start();
  await sleep(200);
  ctl.stop();
  expect(ctl.present.value).toBe(true);
  expect(switched).toBe(0); // never automatically: the user may have chosen audio by hand
  await ctl.solve('manual'); // what the widget's switch button and Solve do
  expect(switched).toBe(1);
});

test('Stop abandons a grid run, and the grid stays untouched until Solve', async () => {
  document.body.innerHTML = '<p id="task">Select buses</p><img id="cap" src="a.png"><button id="verify"></button>';
  let asks = 0;
  const { ctl } = controllerFor(GRID, { onAsk: () => asks++ });
  let pressed = 0;
  document.querySelector('#verify')?.addEventListener('click', () => pressed++);

  const run = ctl.solve('auto');
  ctl.cancel();
  await run;
  expect(ctl.status.value).toMatchObject({ phase: 'idle', text: 'Stopped' });
  expect(pressed).toBe(0);

  const before = asks;
  (document.querySelector('#cap') as HTMLImageElement).src = 'b.png'; // e.g. a tile swapping after our click
  await ctl.solve('auto');
  expect(asks).toBe(before);

  await ctl.solve('manual');
  ctl.stop();
  expect(asks).toBe(before + 1);
});

test('an empty selector is reported as missing before it is reported as invalid', () => {
  const parsed = v.safeParse(SiteRuleSchema, { captcha: '', input: '#i' });
  expect(parsed.issues?.[0]?.message).toStartWith('Required');
});

test('starting a second pick cancels the first and restores the cursor', async () => {
  document.documentElement.style.cursor = '';
  const first = pickElement('one');
  const second = pickElement('two');
  cancelPick();
  expect(await Promise.race([first, sleep(20).then(() => 'still open')])).toBeNull();
  await second;
  expect(document.documentElement.style.cursor).toBe('');
});

test('a maximum below the default minimum length means "at most", not "fail every answer"', () => {
  const rule = v.parse(SiteRuleSchema, { captcha: '#c', input: '#i', maxLength: 2 }) as SiteRule;
  expect(normalizeAnswer('7q', rule)).toBe('7q');
  expect(() => normalizeAnswer('7qx', rule)).toThrow(/longer than 2/);
});

test('a colon inside an "any characters" captcha is kept; a "The answer is:" preface is not', () => {
  const rule = v.parse(SiteRuleSchema, { captcha: '#c', input: '#i', charset: 'any' }) as SiteRule;
  expect(normalizeAnswer('ab:cd', rule)).toBe('ab:cd');
  expect(normalizeAnswer('The answer is: ab:cd', rule)).toBe('ab:cd');
});

test('background URLs containing parentheses or quotes are read whole', () => {
  // happy-dom drops such values, so hand over what a browser computes.
  const real = globalThis.getComputedStyle;
  const read = (backgroundImage: string) => {
    globalThis.getComputedStyle = (() => ({ backgroundImage })) as unknown as typeof getComputedStyle;
    try {
      return tileSources(document.createElement('div'))[0]?.url;
    } finally {
      globalThis.getComputedStyle = real;
    }
  };
  expect(read('url("https://x.test/a(1).png")')).toBe('https://x.test/a(1).png');
  expect(read('linear-gradient(red, blue), url("data:image/svg+xml,<svg a=\\"rgb(0,0,0)\\"/>")')).toContain(
    'rgb(0,0,0)',
  );
  expect(read('none')).toBeUndefined();
});

// biome-ignore lint/suspicious/noExplicitAny: request bodies are asserted on field by field
type Json = any;

describe('provider request parameters', () => {
  function server(accept: (body: Record<string, Json>) => string | null, ok: string) {
    const bodies: Record<string, Json>[] = [];
    const http: Http = async (req: HttpRequest) => {
      const body = JSON.parse(String(req.body));
      bodies.push(body);
      const error = accept(body);
      if (error) throw new HttpError(error, 400);
      return { status: 200, text: ok };
    };
    return { http, bodies };
  }
  const gemini = JSON.stringify({ candidates: [{ content: { parts: [{ text: 'AB12' }] } }] });

  test('Gemini: no deprecated temperature, and room for thought tokens', async () => {
    const { http, bodies } = server(() => null, gemini);
    await createProviders(http).gemini.complete(cfg('gemini-helium'), { image, prompt: 'p' });
    const g = bodies[0]?.generationConfig;
    expect(g.temperature).toBeUndefined();
    expect(g.maxOutputTokens).toBeGreaterThanOrEqual(2048);
    expect(g.thinkingConfig).toEqual({ thinkingLevel: 'minimal' });
  });

  test('Gemini: a model without "minimal" thinking gets "low", and that is remembered', async () => {
    const { http, bodies } = server(
      (b) =>
        b.generationConfig.thinkingConfig?.thinkingLevel === 'minimal' ? 'Thinking level is not supported' : null,
      gemini,
    );
    const p = createProviders(http).gemini;
    await p.complete(cfg('gemini-3.8-flash'), { image, prompt: 'p' });
    await p.complete(cfg('gemini-3.8-flash'), { image, prompt: 'p' });
    expect(bodies.map((b) => b.generationConfig.thinkingConfig?.thinkingLevel)).toEqual(['minimal', 'low', 'low']);
  });

  test('OpenAI-compatible: works with models that reject max_tokens and temperature', async () => {
    const { http } = server(
      (b) => ('max_tokens' in b || 'temperature' in b ? "Unsupported parameter: 'max_tokens'" : null),
      JSON.stringify({ choices: [{ message: { content: 'AB12' } }] }),
    );
    const p = createProviders(http).openai;
    const custom = { ...cfg('gpt-5'), baseUrl: 'https://api.openai.com/v1' };
    expect(await p.complete(custom, { image, prompt: 'p' })).toBe('AB12');
  });
});
