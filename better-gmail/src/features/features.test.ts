import { beforeEach, describe, expect, test, vi } from 'vite-plus/test';
import { enhanceRows } from './rows';

beforeEach(() => {
  document.body.replaceChildren();
});

describe('inbox enhancements', () => {
  test('clicking a replaced subject opens the row without copying', () => {
    document.body.innerHTML =
      '<table><tbody><tr class="zA"><td><div><span class="bog">Old subject</span></div></td></tr></tbody></table>';
    const copy = vi.fn().mockResolvedValue(undefined);
    const open = vi.fn();
    document.querySelector('tr')?.addEventListener('click', open);
    enhanceRows(document, copy);
    const replacement = document.createElement('span');
    replacement.className = 'bog';
    replacement.textContent = 'New subject';
    document.querySelector('.bog')?.replaceWith(replacement);
    enhanceRows(document, copy);
    replacement.click();
    expect(copy).not.toHaveBeenCalled();
    expect(open).toHaveBeenCalledTimes(1);
  });

  test('assigns stable sender colors and clears stale colors', () => {
    document.body.innerHTML =
      '<table><tbody><tr class="zA"><td><div class="yW"><span email="Ops@example.com">Ops</span></div></td><td><span class="bog">Subject</span></td></tr></tbody></table>';
    const row = document.querySelector('tr')!;
    const sender = document.querySelector('.yW [email]')!;
    enhanceRows(document, vi.fn());
    const color = row.style.getPropertyValue('--bgm-sender-color');
    expect(color).toMatch(/^oklch\(62% 0\.15 \d+\)$/);
    sender.setAttribute('email', 'ops@example.com');
    enhanceRows(document, vi.fn());
    expect(row.style.getPropertyValue('--bgm-sender-color')).toBe(color);
    sender.setAttribute('email', 'other@example.com');
    enhanceRows(document, vi.fn());
    expect(row.style.getPropertyValue('--bgm-sender-color')).not.toBe(color);
    sender.removeAttribute('email');
    enhanceRows(document, vi.fn());
    expect(row.style.getPropertyValue('--bgm-sender-color')).toBe('');
  });

  test('clears a stale color even while the subject is temporarily absent', () => {
    document.body.innerHTML =
      '<table><tbody><tr class="zA"><td><div class="yW"><span email="a@example.com">Sender</span></div><span class="bog">Subject</span></td></tr></tbody></table>';
    const row = document.querySelector('tr')!;
    enhanceRows(document, vi.fn());
    document.querySelector('.bog')!.remove();
    document.querySelector('.yW [email]')!.removeAttribute('email');
    enhanceRows(document, vi.fn());
    expect(row.style.getPropertyValue('--bgm-sender-color')).toBe('');
  });

  test('removes a stale address when Gmail removes the sender email', () => {
    document.body.innerHTML =
      '<table><tbody><tr class="zA"><td><span email="hidden@example.com" hidden></span><div class="yW"><span email="ops@example.com">Operations</span></div></td><td><span class="bog">Subject</span></td></tr></tbody></table>';
    const copy = vi.fn().mockResolvedValue(undefined);
    enhanceRows(document, copy);
    document.querySelector('.yW [email]')?.removeAttribute('email');
    enhanceRows(document, copy);
    expect(document.querySelector('.bgm-address-line')).toBeNull();
  });

  test('copies the current sender without turning the subject into a button', () => {
    document.body.innerHTML =
      '<table><tbody><tr class="zA"><td><div class="yW"><span email="ops@example.com">Operations</span></div></td><td><div><span class="bog">Invoice 123</span></div></td></tr></tbody></table>';
    const copy = vi.fn().mockResolvedValue(undefined);
    enhanceRows(document, copy);
    enhanceRows(document, copy);
    const subject = document.querySelector<HTMLElement>('.bog')!;
    const address = document.querySelector<HTMLElement>('.bgm-sender-address')!;
    expect(document.querySelector('.bgm-row-action')).toBeNull();
    expect(subject.getAttribute('role')).toBeNull();
    expect(address.getAttribute('role')).toBe('button');
    expect(subject.classList.contains('bgm-copy-target')).toBe(false);
    document.querySelector('.yW [email]')?.setAttribute('email', 'new@example.com');
    subject.click();
    address.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(copy).toHaveBeenCalledTimes(1);
    expect(copy).toHaveBeenCalledWith('new@example.com');
  });

  test('names the latest unread sender and never your own address', () => {
    document.title = 'Inbox - me@example.com - Gmail';
    document.body.innerHTML =
      '<table><tbody><tr class="zA"><td><div class="yW"><span class="zF" email="ann@example.com">Ann</span><span class="yP" email="bob@example.com">Bob</span><span email="me@example.com">me</span></div></td><td><span class="bog">Re: plan</span></td></tr><tr class="zA"><td><div class="yW"><span email="me@example.com">me</span></div></td><td><span class="bog">Sent note</span></td></tr></tbody></table>';
    enhanceRows(document, vi.fn());
    const lines = [...document.querySelectorAll('.bgm-sender-address')];
    expect(lines.map((line) => line.textContent)).toEqual(['ann@example.com']);
    document.title = '';
  });

  test('offers a one-time code from the subject or preview without opening the row', () => {
    document.body.innerHTML =
      '<table><tbody><tr class="zA"><td><div><span class="bog">Sign in</span><span class="y2"> - Your verification code is 482 913</span></div></td></tr></tbody></table>';
    const copy = vi.fn().mockResolvedValue(undefined);
    const open = vi.fn();
    document.querySelector('tr')!.addEventListener('click', open);
    enhanceRows(document, copy);
    enhanceRows(document, copy);
    const chips = document.querySelectorAll<HTMLElement>('.bgm-code');
    expect(chips).toHaveLength(1);
    chips[0]!.click();
    expect(copy).toHaveBeenCalledWith('482913');
    expect(open).not.toHaveBeenCalled();
    document.querySelector('.y2')!.textContent = ' - Welcome';
    enhanceRows(document, copy);
    expect(document.querySelector('.bgm-code')).toBeNull();
  });
});
