/**
 * Floating "Reels" button. Own shadow root so Reddit's CSS can't touch it.
 */

import { ICONS } from '../reel/icons';

const CSS = `
:host { all: initial; }
button {
  position: fixed;
  right: calc(16px + env(safe-area-inset-right, 0px));
  bottom: calc(20px + env(safe-area-inset-bottom, 0px));
  top: auto;
  left: auto;
  z-index: 2147483000;
  width: 56px;
  height: 56px;
  border-radius: 999px;
  border: 0;
  background: #ff4500;
  color: #fff;
  display: flex;
  align-items: center;
  justify-content: center;
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.35);
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
  transition: transform 0.15s ease;
}
button:active { transform: scale(0.92); }
button:focus-visible { outline: 3px solid #fff; outline-offset: 2px; }
button svg { width: 28px; height: 28px; }
.tip {
  position: fixed;
  right: calc(16px + env(safe-area-inset-right, 0px));
  bottom: calc(86px + env(safe-area-inset-bottom, 0px));
  z-index: 2147483000;
  padding: 8px 12px;
  border-radius: 10px;
  background: #1e1f24;
  color: #fff;
  font: 600 13px/1.3 system-ui, sans-serif;
}
.tip:empty { display: none; }
@media (prefers-reduced-motion: reduce) {
  button { transition: none; }
}
@media (pointer: fine) and (min-width: 900px) {
  button { bottom: 28px; right: 28px; }
}
`;

export function createFab(onClick: () => void): HTMLElement {
  const host = document.createElement('div');
  host.id = 'rr-fab-host';
  const shadow = host.attachShadow({ mode: 'open' });
  const style = document.createElement('style');
  style.textContent = CSS;
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.setAttribute('aria-label', 'Open reels');
  btn.title = 'Reels';
  btn.innerHTML = ICONS.reel;
  btn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    onClick();
  });
  const tip = document.createElement('div');
  tip.className = 'tip';
  tip.setAttribute('role', 'status');
  shadow.append(style, btn, tip);
  return host;
}

/** A short note next to the button, for when tapping it can't do anything. */
export function flashFab(host: HTMLElement | null, message: string): void {
  const tip = host?.shadowRoot?.querySelector('.tip');
  if (!tip) return;
  tip.textContent = message;
  setTimeout(() => {
    tip.textContent = '';
  }, 2000);
}
