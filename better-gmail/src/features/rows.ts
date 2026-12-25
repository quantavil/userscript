import { element } from '../core/dom';
import { showNotice } from '../core/notice';
import { selectors } from '../selectors';
import { findCode } from './code';

type Copy = (value: string) => Promise<void>;
const enhancedTargets = new WeakSet<HTMLElement>();

function copyTarget(
  target: HTMLElement,
  label: string,
  done: string,
  value: () => string,
  copy: Copy,
): void {
  target.classList.add('bgm-copy-target');
  target.tabIndex = 0;
  target.setAttribute('role', 'button');
  target.setAttribute('aria-label', `Copy ${label}: ${value()}`);
  if (enhancedTargets.has(target)) return;
  enhancedTargets.add(target);
  target.addEventListener('mousedown', (event) => event.stopPropagation());
  const activate = (event: Event): void => {
    event.preventDefault();
    event.stopPropagation();
    const text = value();
    if (!text) return;
    void copy(text).then(
      () => showNotice(done),
      () => showNotice('Copy failed'),
    );
  };
  target.addEventListener('click', activate);
  target.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') activate(event);
  });
}

function senderColor(address: string): string {
  let hash = 2166136261;
  for (const char of address.toLowerCase()) {
    hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  }
  // Fixed OKLCH lightness keeps every hue equally visible on light and dark themes.
  return `oklch(62% 0.15 ${(hash >>> 0) % 360})`;
}

// Gmail titles the page "<view> - <your address> - Gmail".
function ownAddress(): string {
  return /(\S+@\S+) - [^-]*$/.exec(document.title)?.[1]?.toLowerCase() ?? '';
}

// In a conversation, the person worth naming is the latest unread one, never yourself.
function otherSender(row: HTMLElement): HTMLElement | undefined {
  const own = ownAddress();
  const others = Array.from(row.querySelectorAll<HTMLElement>(selectors.visibleSender)).filter(
    (sender) => sender.getAttribute('email')?.toLowerCase() !== own,
  );
  return others.filter((sender) => sender.matches(selectors.unreadSender)).at(-1) ?? others.at(-1);
}

function addressOf(row: HTMLElement): string {
  return otherSender(row)?.getAttribute('email')?.trim() ?? '';
}

function codeOf(row: HTMLElement): string | null {
  const subject = row.querySelector(selectors.subject)?.textContent ?? '';
  const snippet = row.querySelector(selectors.snippet)?.textContent ?? '';
  return findCode(`${subject} ${snippet}`);
}

function enhanceAddress(row: HTMLElement, copy: Copy): void {
  const address = addressOf(row);
  const color = address ? senderColor(address) : '';
  if (row.style.getPropertyValue('--bgm-sender-color') !== color) {
    if (color) row.style.setProperty('--bgm-sender-color', color);
    else row.style.removeProperty('--bgm-sender-color');
  }
  const container = row.querySelector<HTMLElement>(selectors.senderContainer);
  if (!container) return;
  let line = container.querySelector<HTMLElement>('.bgm-address-line');
  container.classList.toggle('bgm-sender-container', !!address);
  container.parentElement?.classList.toggle('bgm-sender-cell', !!address);
  if (!address) {
    line?.remove();
    return;
  }
  if (!line) {
    line = element('span', 'bgm-address-line');
    line.append(element('span', 'bgm-sender-address'));
    container.append(line);
  }
  const text = line.firstElementChild as HTMLElement;
  if (text.textContent !== address) text.textContent = address;
  copyTarget(text, 'sender address', 'Address copied', () => addressOf(row), copy);
}

function enhanceCode(row: HTMLElement, copy: Copy): void {
  const subject = row.querySelector<HTMLElement>(selectors.subject);
  let chip = row.querySelector<HTMLElement>('.bgm-code');
  const code = codeOf(row);
  if (!code || !subject) {
    chip?.remove();
    return;
  }
  if (!chip) {
    chip = element('span', 'bgm-code');
    subject.before(chip);
  }
  const label = `Copy ${code}`;
  if (chip.textContent !== label) chip.textContent = label;
  copyTarget(chip, 'verification code', 'Code copied', () => codeOf(row) ?? '', copy);
}

export function enhanceRows(root: ParentNode, copy: Copy): void {
  const rows =
    root instanceof HTMLElement && root.matches(selectors.row)
      ? [root]
      : root.querySelectorAll<HTMLElement>(selectors.row);
  for (const row of rows) {
    row.classList.add('bgm-enhanced-row');
    enhanceAddress(row, copy);
    enhanceCode(row, copy);
  }
}
