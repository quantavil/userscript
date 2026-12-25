import { beforeEach, expect, test } from 'vite-plus/test';
import { ensurePrintButton } from './print-button';

beforeEach(() => {
  document.body.replaceChildren();
});

test('adds one print button beside the thread subject', () => {
  document.body.innerHTML =
    '<main role="main"><h2 class="hP">Shipment docs</h2><div class="adn"><div class="a3s"><p>Hello</p></div></div></main>';
  ensurePrintButton();
  ensurePrintButton();
  const buttons = document.querySelectorAll<HTMLButtonElement>('.bgm-print-button');
  expect(buttons).toHaveLength(1);
  expect(buttons[0]?.textContent).toBe('Print open');
  expect(buttons[0]?.getAttribute('aria-label')).toBe('Print expanded messages');
  expect(document.querySelector('h2')?.nextElementSibling).toBe(buttons[0]);
});

test('buttons the visible thread, not a cached one, beside Gmail print', () => {
  document.body.innerHTML =
    '<div><h2 class="hP">Cached</h2></div><main role="main"><div class="V8djrc"><div class="bHJ"><span>Print all</span></div><div><h2 class="hP">Open</h2></div></div></main>';
  ensurePrintButton();
  ensurePrintButton();
  expect(document.querySelectorAll('.bgm-print-button')).toHaveLength(1);
  expect(document.querySelector('.bHJ')?.firstElementChild?.className).toBe('bgm-print-button');
});

test('moves the one button into Gmail’s action bar when that bar appears late', () => {
  document.body.innerHTML =
    '<main role="main"><div class="V8djrc"><div><h2 class="hP">Open</h2></div></div></main>';
  ensurePrintButton();
  const header = document.querySelector('.V8djrc')!;
  const actions = document.createElement('div');
  actions.className = 'bHJ';
  header.prepend(actions);
  ensurePrintButton();
  expect(document.querySelectorAll('.bgm-print-button')).toHaveLength(1);
  expect(actions.querySelector('.bgm-print-button')).not.toBeNull();
});

test('reports when no expanded message remains', () => {
  document.body.innerHTML =
    '<main role="main"><h2 class="hP">Shipment docs</h2><div class="adn"><div class="a3s" style="display: none">Hidden</div></div></main>';
  ensurePrintButton();
  document.querySelector<HTMLButtonElement>('.bgm-print-button')?.click();
  expect(document.querySelector('.bgm-copy-notice')?.textContent).toBe('Open a message to print');
});
