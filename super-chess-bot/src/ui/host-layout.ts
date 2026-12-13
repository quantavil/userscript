import type { PanelPosition } from '../chess/types.js';

interface HostLayoutState {
  styleEl: HTMLStyleElement;
  top: string;
  left: string;
  right: string;
  hidden: boolean;
}

const hostLayouts = new WeakMap<HTMLElement, HostLayoutState>();

function applyLayout(state: HostLayoutState): void {
  const parts = [`top: ${state.top};`, `right: ${state.right};`];
  if (state.left) parts.push(`left: ${state.left};`);
  if (state.hidden) parts.push('display: none;');
  const next = `:host { ${parts.join(' ')} }`;
  if (state.styleEl.textContent !== next) {
    state.styleEl.textContent = next;
  }
}

export function registerHostLayout(
  host: HTMLElement,
  styleEl: HTMLStyleElement,
  initial?: { top?: string; left?: string; hidden?: boolean },
): void {
  const top = initial?.top || '20px';
  const left = initial?.left || '';
  const right = left ? 'auto' : '20px';
  const hidden = Boolean(initial?.hidden);
  const state: HostLayoutState = { styleEl, top, left, right, hidden };
  hostLayouts.set(host, state);
  applyLayout(state);
}

export function setHostPosition(host: HTMLElement, left: string, top: string): void {
  const state = hostLayouts.get(host);
  if (state) {
    if (state.left === left && state.top === top && state.right === 'auto') return;
    state.left = left;
    state.top = top;
    state.right = 'auto';
    applyLayout(state);
    return;
  }
  if (host.style.left !== left) host.style.left = left;
  if (host.style.top !== top) host.style.top = top;
  if (host.style.right !== 'auto') host.style.right = 'auto';
}

export function setHostHidden(host: HTMLElement, hidden: boolean): void {
  const state = hostLayouts.get(host);
  if (state) {
    if (state.hidden === hidden) return;
    state.hidden = hidden;
    applyLayout(state);
    return;
  }
  const nextDisplay = hidden ? 'none' : '';
  if (host.style.display !== nextDisplay) host.style.display = nextDisplay;
}

export function getHostPosition(host: HTMLElement | null | undefined): PanelPosition | null {
  if (!host) return null;
  const state = hostLayouts.get(host);
  if (state) return { top: state.top, left: state.left };
  return { top: host.style.top, left: host.style.left };
}
