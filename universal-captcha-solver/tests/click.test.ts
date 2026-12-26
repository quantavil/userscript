import { afterEach, describe, expect, test } from 'bun:test';
import { humanClick, MIN_CLICK_GAP_MS, timing } from '../src/dom/click.ts';

afterEach(() => {
  timing.scale = 0;
  document.body.innerHTML = '';
});

describe('humanClick', () => {
  test('keeps consecutive presses at least the minimum gap apart, however fast the caller clicks', async () => {
    timing.scale = 1;
    document.body.innerHTML = '<button id="a">A</button><button id="b">B</button>';
    const a = document.querySelector('#a') as HTMLButtonElement;
    const b = document.querySelector('#b') as HTMLButtonElement;
    const downs: number[] = [];
    a.addEventListener('pointerdown', () => downs.push(performance.now()));
    b.addEventListener('pointerdown', () => downs.push(performance.now()));
    await humanClick(a);
    await humanClick(b);
    expect(downs).toHaveLength(2);
    const [first, second] = downs;
    if (first === undefined || second === undefined) throw new Error('missing pointerdown');
    expect(second - first).toBeGreaterThanOrEqual(MIN_CLICK_GAP_MS);
  });

  test('sends a full pointer/mouse press with screen coordinates and detail 1, still untrusted', async () => {
    timing.scale = 0;
    document.body.innerHTML = '<button id="a">A</button>';
    const el = document.querySelector('#a') as HTMLButtonElement;
    el.getBoundingClientRect = () =>
      ({ left: 10, top: 20, width: 100, height: 40, right: 110, bottom: 60, x: 10, y: 20 }) as DOMRect;
    const seen: { type: string; detail: number; dx: number; trusted: boolean }[] = [];
    const types = [
      'pointerover',
      'mouseover',
      'pointermove',
      'mousemove',
      'pointerdown',
      'mousedown',
      'pointerup',
      'mouseup',
      'click',
    ];
    for (const type of types) {
      el.addEventListener(type, (e) => {
        const m = e as MouseEvent;
        seen.push({ type, detail: m.detail, dx: m.screenX - m.clientX, trusted: e.isTrusted });
      });
    }
    await humanClick(el);
    const order = seen.map((s) => s.type);
    expect(order.indexOf('pointerdown')).toBeGreaterThanOrEqual(0);
    expect(order.indexOf('pointerdown')).toBeLessThan(order.indexOf('mousedown'));
    expect(order.indexOf('mousedown')).toBeLessThan(order.indexOf('pointerup'));
    expect(order.at(-1)).toBe('click');
    expect(seen.every((s) => !s.trusted)).toBe(true);
    expect(seen.find((s) => s.type === 'click')?.detail).toBe(1);
    expect(new Set(seen.map((s) => s.dx))).toEqual(new Set([window.screenX || 0]));
  });
});
