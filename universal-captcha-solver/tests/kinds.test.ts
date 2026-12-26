/** The captcha types added in 2.7.0: text questions, click-on-picture and rotate. */
import { afterEach, describe, expect, test } from 'bun:test';
import * as v from 'valibot';
import { SiteRuleSchema } from '../src/config/schema.ts';
import { createStore, type KV } from '../src/config/store.ts';
import { rotationOf, turnBetween } from '../src/dom/angle.ts';
import type { Http, HttpRequest } from '../src/net/http.ts';
import { createProviders } from '../src/providers/index.ts';
import type { CompleteInput } from '../src/providers/types.ts';
import { buildPrompt, normalizeAnswer } from '../src/solver/answer.ts';
import { createController } from '../src/solver/controller.ts';
import { parsePoints } from '../src/solver/points.ts';

afterEach(() => {
  document.body.innerHTML = '';
});

const QUESTION = v.parse(SiteRuleSchema, { kind: 'question', captcha: '#q', input: '#a' });

async function solve(rule: Record<string, unknown>, reply: string) {
  const data = new Map<string, unknown>();
  const kv: KV = {
    get: <T>(k: string, d: T) => (data.has(k) ? (data.get(k) as T) : d),
    set: (k, value) => void data.set(k, structuredClone(value)),
    keys: () => [...data.keys()],
  };
  const store = createStore(kv);
  store.setApiKey('gemini', 'k');
  store.saveSite('example.com', v.parse(SiteRuleSchema, { auto: false, ...rule }));
  const registry = createProviders(async () => ({ status: 200, text: '' }));
  const asked: CompleteInput[] = [];
  registry.gemini.complete = async (_cfg, input) => {
    asked.push(input);
    return reply;
  };
  const angles: number[][] = [];
  const sampleSizes: number[] = [];
  const captured: Element[] = [];
  const shot = { mime: 'image/png' as const, base64: '', width: 1, height: 1, refetched: false };
  const sampleShot = { ...shot, base64: 'U0FNUExFUw==' };
  const ctl = createController({
    store,
    registry,
    capture: async (el) => {
      captured.push(el);
      return shot;
    },
    captureTiles: async (tiles) => {
      sampleSizes.push(tiles.length);
      return sampleShot;
    },
    captureRotations: async (_el, list) => {
      angles.push(list);
      return shot;
    },
    location: () => ({ hostname: 'example.com', host: 'example.com', pathname: '/' }),
    clickDelay: () => 0,
  });
  ctl.rematch();
  await ctl.solve('manual');
  ctl.stop();
  return { status: ctl.status.value, asked, angles, sampleSizes, captured };
}

describe('question written as text', () => {
  test('sends the question without a picture and types the answer', async () => {
    document.body.innerHTML = '<label id="q">What day is  today?</label><input id="a">';
    const { status, asked } = await solve({ kind: 'question', captcha: '#q', input: '#a' }, 'Friday.');
    expect(asked[0]?.image).toBeUndefined();
    expect(asked[0]?.prompt).toContain('What day is today?');
    expect((document.querySelector('#a') as HTMLInputElement).value).toBe('Friday');
    expect(status.phase).toBe('solved');
  });

  test('short and multi-word answers are not held to the image-captcha rules', () => {
    expect(normalizeAnswer('7', QUESTION)).toBe('7');
    expect(normalizeAnswer('The answer is: "New York"', QUESTION)).toBe('New York');
    expect(buildPrompt(QUESTION, 'Q?')).toContain('Question: Q?');
  });
});

/** happy-dom has no layout or image loading: give pictures a size and mark them loaded. */
function render(selector: string, loaded = true): void {
  for (const el of document.querySelectorAll(selector)) {
    el.getBoundingClientRect = () => ({ left: 0, top: 0, width: 30, height: 30, right: 30, bottom: 30 }) as DOMRect;
    Object.defineProperties(el, {
      complete: { value: loaded, configurable: true },
      naturalWidth: { value: loaded ? 30 : 0, configurable: true },
    });
  }
}

describe('click on the picture', () => {
  test('clicks each spot in order, scaled to the element', async () => {
    document.body.innerHTML = '<div><img id="cap" src="a.png"></div>';
    const img = document.querySelector('#cap') as HTMLImageElement;
    img.getBoundingClientRect = () => ({ left: 10, top: 20, width: 200, height: 100 }) as DOMRect;
    const original = document.elementsFromPoint;
    document.elementsFromPoint = () => [img];
    const clicks: [number, number][] = [];
    img.addEventListener('click', (e) => clicks.push([(e as MouseEvent).clientX, (e as MouseEvent).clientY]));
    const { status, asked } = await solve(
      { kind: 'click', captcha: '#cap' },
      '{"points":[{"x":500,"y":500},{"x":0,"y":1000}]}',
    );
    document.elementsFromPoint = original;
    expect(asked[0]?.json).toBe('points');
    expect(clicks).toEqual([
      [110, 70],
      [10, 120],
    ]);
    expect(status.text).toBe('Clicked 2 spots');
  });

  test('does not click through something covering the picture', async () => {
    document.body.innerHTML = '<div><img id="cap" src="a.png"></div><button id="ad">Buy</button>';
    const original = document.elementsFromPoint;
    const ad = document.querySelector('#ad') as Element;
    document.elementsFromPoint = () => [ad];
    let bought = 0;
    ad.addEventListener('click', () => bought++);
    const { status } = await solve({ kind: 'click', captcha: '#cap' }, '{"points":[{"x":1,"y":1}]}');
    document.elementsFromPoint = original;
    expect(bought).toBe(0);
    expect(status.text).toBe('Something is covering the captcha');
  });

  test('sends the sample strip with the picture and asks for the matches in order', async () => {
    document.body.innerHTML =
      '<div><img id="cap" src="a.png"><div id="tips"><img class="sm" src="1.png"><img class="sm" src="2.png"><img class="sm" src="3.png"></div></div>';
    const img = document.querySelector('#cap') as HTMLImageElement;
    img.getBoundingClientRect = () => ({ left: 10, top: 20, width: 200, height: 100 }) as DOMRect;
    render('.sm');
    const { status, asked, sampleSizes } = await solve(
      { kind: 'click', captcha: '#cap', samples: '.sm' },
      '{"points":[{"x":500,"y":500}]}',
    );
    expect(sampleSizes).toEqual([3]);
    expect(asked[0]?.samples?.base64).toBe('U0FNUExFUw==');
    expect(asked[0]?.prompt).toContain('Two pictures are attached');
    expect(status.phase).toBe('solved');
  });

  test('a missing sample selector aborts before asking the model', async () => {
    document.body.innerHTML = '<div><img id="cap" src="a.png"></div>';
    const { status, asked, sampleSizes } = await solve(
      { kind: 'click', captcha: '#cap', samples: '.missing' },
      '{"points":[{"x":1,"y":1}]}',
    );
    expect(asked).toHaveLength(0);
    expect(sampleSizes).toEqual([]);
    expect(status.phase).toBe('error');
    expect(status.text).toContain('Sample images not found');
  });

  const clickRule = { kind: 'click', captcha: '#cap', samples: '.sm' };
  const page = (samples: string) => {
    document.body.innerHTML = `<div><img id="cap" src="a.png">${samples}</div>`;
    const img = document.querySelector('#cap') as HTMLImageElement;
    img.getBoundingClientRect = () => ({ left: 10, top: 20, width: 200, height: 100 }) as DOMRect;
  };
  const spot = '{"points":[{"x":500,"y":500}]}';

  test('a selector naming the box of samples splits it into its pictures', async () => {
    page('<div class="sm"><img src="1.png"><img src="2.png"><img src="3.png"></div>');
    render('.sm, .sm img');
    const { sampleSizes } = await solve(clickRule, spot);
    expect(sampleSizes).toEqual([3]);
  });

  test('a box with one visible picture captures that picture, not the wrapper', async () => {
    page('<div class="sm"><img id="only" src="1.png"><img src="old.png"></div>');
    render('.sm, #only');
    const { sampleSizes, captured } = await solve(clickRule, spot);
    expect(sampleSizes).toEqual([]);
    expect(captured.map((el) => el.id)).toEqual(['cap', 'only']);
  });

  test('hidden sample elements are left out of the strip', async () => {
    page('<img class="sm" src="1.png"><img class="sm" src="2.png"><img class="sm" src="old.png">');
    render('.sm:not([src="old.png"])');
    const { sampleSizes } = await solve(clickRule, spot);
    expect(sampleSizes).toEqual([2]);
  });

  test('samples that have not loaded are not sent as blanks', async () => {
    page('<img class="sm" src="1.png"><img class="sm" src="2.png">');
    render('.sm', false);
    const { status, asked } = await solve(clickRule, spot);
    expect(asked).toHaveLength(0);
    expect(status.text).toContain('Sample images not found or not loaded');
  });

  test('several samples that are not pictures are refused, not drawn as empty cells', async () => {
    page('<span class="sm">cat</span><span class="sm">dog</span>');
    render('.sm');
    const { status, asked } = await solve(clickRule, spot);
    expect(asked).toHaveLength(0);
    expect(status.text).toContain('must be <img>');
  });

  test('rejects replies that are not spots inside the picture', () => {
    expect(() => parsePoints('{"points":[]}')).toThrow('nothing to click');
    expect(() => parsePoints('{"points":[{"x":1200,"y":1}]}')).toThrow('outside');
    expect(() => parsePoints('left corner')).toThrow('Expected JSON');
  });
});

describe('rotate', () => {
  function turner(step: number) {
    document.body.innerHTML = '<img id="cap" src="a.png"><button id="turn"></button>';
    const img = document.querySelector('#cap') as HTMLImageElement;
    let angle = 0;
    let presses = 0;
    document.querySelector('#turn')?.addEventListener('click', () => {
      presses++;
      angle += step;
      img.style.transform = `rotate(${angle}deg)`;
    });
    return { img, presses: () => presses };
  }

  test('learns the step, offers every position and presses up to the chosen one', async () => {
    const { img, presses } = turner(-45);
    const { status, angles } = await solve({ kind: 'rotate', captcha: '#cap', turnButton: '#turn' }, '{"tiles":[4]}');
    expect(angles[0]).toEqual([315, 270, 225, 180, 135, 90, 45, 0]);
    expect(presses()).toBe(4);
    expect(rotationOf(img)).toBe(180);
    expect(status.text).toBe('Turned 4 steps');
  });

  test('says so when the button does not turn anything it can measure', async () => {
    turner(0);
    const { status } = await solve({ kind: 'rotate', captcha: '#cap', turnButton: '#turn' }, '{"tiles":[1]}');
    expect(status.phase).toBe('error');
    expect(status.text).toContain('did not turn');
  }, 10_000);

  test('angles wrap', () => {
    expect(turnBetween(345, 0)).toBe(15);
    expect(turnBetween(0, 345)).toBe(-15);
  });
});

test('each type requires exactly what it uses', () => {
  const ok = (rule: object) => v.safeParse(SiteRuleSchema, rule).success;
  expect(ok({ kind: 'click', captcha: '#c' })).toBe(true);
  expect(ok({ kind: 'question', captcha: '#c' })).toBe(false);
  expect(ok({ kind: 'rotate', captcha: '#c' })).toBe(false);
  expect(ok({ kind: 'rotate', captcha: '#c', turnButton: '#t' })).toBe(true);
});

test('a Gemini request for a text question carries no picture', async () => {
  const sent: HttpRequest[] = [];
  const http: Http = async (req) => {
    sent.push(req);
    return { status: 200, text: '{"candidates":[{"content":{"parts":[{"text":"x"}]}}]}' };
  };
  await createProviders(http).gemini.complete(
    { apiKey: 'k', model: 'gemini-3.5-flash-lite', baseUrl: '' },
    { prompt: 'q' },
  );
  expect(JSON.parse(sent[0]?.body as string).contents[0].parts).toEqual([{ text: 'q' }]);
});
