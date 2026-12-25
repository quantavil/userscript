import { MAX_CAP, MIN_CAP } from './storage';
import type { SettingsData } from './types';

const SVG_NS = 'http://www.w3.org/2000/svg';
const REFRESH_MS = 500;

const SHEET_CSS = `
:host {
  all: initial;
  color-scheme: dark;
  font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  --up-bg: #0c0c0e;
  --up-band: #131316;
  --up-hover: #1a1a1f;
  --up-line: rgba(255, 255, 255, 0.09);
  --up-line-strong: rgba(255, 255, 255, 0.16);
  --up-fg: #f3f2ee;
  --up-muted: #919198;
  --up-accent: #f3f2ee;
  --up-accent-ink: #0c0c0e;
  --up-live: #22c55e;
  --up-focus: #ff6b2c;
}

* {
  box-sizing: border-box;
}

::selection {
  background: rgba(255, 107, 44, 0.28);
  color: var(--up-fg);
}

.drawer {
  position: fixed;
  inset: 0;
  margin: 16px 16px auto auto;
  width: min(352px, calc(100vw - 32px));
  height: fit-content;
  max-height: calc(100svh - 32px);
  padding: 0;
  border: 1px solid var(--up-line-strong);
  border-radius: 12px;
  background: var(--up-bg);
  color: var(--up-fg);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.06),
    0 24px 64px rgba(0, 0, 0, 0.68),
    0 4px 18px rgba(0, 0, 0, 0.44);
  display: grid;
  grid-template-rows: auto minmax(0, 1fr);
  overflow: hidden;
  overscroll-behavior: contain;
  opacity: 0;
  transition-property: opacity, transform;
  transition-duration: 0.2s;
  transition-timing-function: cubic-bezier(0.22, 1, 0.36, 1);
}

@media (prefers-reduced-motion: no-preference) {
  .drawer {
    transform: translateY(-6px) translateX(10px);
  }
}

.drawer:is([open]):where(:not([data-closing])) {
  opacity: 1;
}

@media (prefers-reduced-motion: no-preference) {
  .drawer:is([open]):where(:not([data-closing])) {
    transform: translateY(0) translateX(0);
  }
}

@starting-style {
  .drawer:is([open]):where(:not([data-closing])) {
    opacity: 0;
  }

  @media (prefers-reduced-motion: no-preference) {
    .drawer:is([open]):where(:not([data-closing])) {
      transform: translateY(-6px) translateX(10px);
    }
  }
}

.drawer::backdrop {
  background: rgba(5, 5, 7, 0);
  overscroll-behavior: contain;
  transition: background-color 0.2s cubic-bezier(0.22, 1, 0.36, 1);
}

.drawer:is([open]):where(:not([data-closing]))::backdrop {
  background: rgba(5, 5, 7, 0.38);
}

@starting-style {
  .drawer:is([open]):where(:not([data-closing]))::backdrop {
    background: rgba(5, 5, 7, 0);
  }
}

.sheet-handle {
  display: none;
}

.header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 16px 18px 14px;
  background: var(--up-band);
  border-bottom: 1px solid var(--up-line);
}

.heading-block {
  min-width: 0;
  flex: 1;
}

.title-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.title {
  margin: 0;
  font-size: 14.5px;
  font-weight: 650;
  letter-spacing: -0.015em;
  line-height: 1.2;
  color: var(--up-fg);
}

.status-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 7px;
  border-radius: 999px;
  border: 1px solid var(--up-line-strong);
  background: var(--up-bg);
  font-size: 11px;
  font-weight: 560;
  color: var(--up-muted);
}

.status-pill[data-active="true"] {
  color: var(--up-fg);
}

.status-dot {
  width: 6px;
  height: 6px;
  border-radius: 999px;
  background: #5c5c63;
}

.status-dot[data-active="true"] {
  background: var(--up-live);
}

.sub {
  margin: 5px 0 0;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  font-size: 12px;
  line-height: 1.35;
  color: var(--up-muted);
  word-break: break-word;
}

.host-name {
  color: var(--up-fg);
  font-weight: 550;
}

.icon-btn {
  flex: 0 0 auto;
  width: 30px;
  height: 30px;
  border-radius: 7px;
  border: 1px solid var(--up-line);
  background: transparent;
  color: var(--up-muted);
  display: grid;
  place-items: center;
  cursor: pointer;
  transition: background-color 0.14s ease, color 0.14s ease, border-color 0.14s ease;
}

.icon-btn:hover {
  background: var(--up-hover);
  border-color: var(--up-line-strong);
  color: var(--up-fg);
}

.icon-btn:focus-visible,
.btn:focus-visible,
.cap-range:focus-visible,
summary:focus-visible,
.switch:focus-visible + .track {
  outline: 2px solid var(--up-focus);
  outline-offset: 2px;
}

.body {
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-width: thin;
  scrollbar-color: var(--up-line-strong) transparent;
}

.status-line {
  margin: 0;
  padding: 10px 18px;
  border-bottom: 1px solid var(--up-line);
  font-size: 12px;
  line-height: 1.4;
  color: var(--up-muted);
  font-variant-numeric: tabular-nums;
}

.row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  padding: 13px 18px;
  transition: background-color 0.13s ease;
}

.row-stack {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 13px 18px;
}

.row-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

label.row {
  cursor: pointer;
}

label.row:hover {
  background: var(--up-hover);
}

.row + .row,
.row + .row-stack,
.row-stack + .row,
.row-stack + .row-stack {
  border-top: 1px solid var(--up-line);
}

.row-primary {
  background: rgba(255, 255, 255, 0.025);
}

.row-copy {
  min-width: 0;
  flex: 1;
}

.row-title {
  display: block;
  font-size: 13.5px;
  font-weight: 560;
  line-height: 1.3;
  color: var(--up-fg);
}

.row-desc {
  display: block;
  margin-top: 2px;
  font-size: 11.5px;
  line-height: 1.35;
  color: var(--up-muted);
}

.switch-wrap {
  position: relative;
  flex: 0 0 auto;
  width: 38px;
  height: 22px;
}

.switch {
  position: absolute;
  inset: 0;
  margin: 0;
  opacity: 0;
  cursor: pointer;
}

.track {
  display: block;
  width: 100%;
  height: 100%;
  border-radius: 999px;
  background: #242429;
  border: 1px solid var(--up-line-strong);
  position: relative;
  transition: background-color 0.16s ease, border-color 0.16s ease;
}

.track::after {
  content: "";
  position: absolute;
  top: 2px;
  left: 2px;
  width: 16px;
  height: 16px;
  border-radius: 999px;
  background: #a1a1aa;
  transition: transform 0.16s cubic-bezier(0.22, 1, 0.36, 1), background-color 0.16s ease;
}

.switch:checked + .track {
  background: var(--up-accent);
  border-color: var(--up-accent);
}

.switch:checked + .track::after {
  transform: translateX(16px);
  background: var(--up-accent-ink);
}

.cap-val {
  font-size: 13.5px;
  font-weight: 650;
  font-variant-numeric: tabular-nums;
}

.cap-range {
  width: 100%;
  margin: 0;
  accent-color: var(--up-accent);
  cursor: pointer;
}

.advanced {
  border-top: 1px solid var(--up-line);
  background: var(--up-band);
}

summary {
  padding: 12px 18px;
  font-size: 12px;
  font-weight: 600;
  color: var(--up-muted);
  cursor: pointer;
}

summary:hover {
  color: var(--up-fg);
}

.advanced .row {
  border-top: 1px solid var(--up-line);
}

.tools {
  padding: 4px 18px 14px;
}

.btn {
  width: 100%;
  min-height: 34px;
  border-radius: 8px;
  border: 1px solid var(--up-line-strong);
  background: transparent;
  color: var(--up-fg);
  font-size: 12.5px;
  font-weight: 600;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  cursor: pointer;
}

.btn:hover {
  background: var(--up-hover);
}

.hint {
  margin: 8px 0 0;
  font-size: 11px;
  color: var(--up-muted);
  text-align: center;
}

@media (max-width: 640px) {
  .drawer {
    margin: auto 0 0;
    width: 100%;
    max-width: none;
    max-height: 86svh;
    border-radius: 16px 16px 0 0;
    border-bottom: 0;
    border-left: 0;
    border-right: 0;
  }

  @media (prefers-reduced-motion: no-preference) {
    .drawer {
      transform: translateY(24px);
    }

    .drawer:is([open]):where(:not([data-closing])) {
      transform: translateY(0);
    }

    @starting-style {
      .drawer:is([open]):where(:not([data-closing])) {
        transform: translateY(24px);
      }
    }
  }

  .sheet-handle {
    display: block;
    width: 34px;
    height: 4px;
    border-radius: 999px;
    background: var(--up-line-strong);
    margin: 8px auto 0;
  }

  .header {
    padding-top: 10px;
  }

  .row,
  .row-stack {
    padding-top: 14px;
    padding-bottom: 14px;
  }

  .cap-range {
    height: 32px;
  }

  .tools {
    padding-bottom: calc(16px + env(safe-area-inset-bottom, 0px));
  }
}

@media (prefers-reduced-motion: reduce) {
  .drawer,
  .drawer::backdrop,
  .track,
  .track::after,
  .icon-btn {
    transition-duration: 0.08s;
  }
}
`;

export interface SettingsSheetDeps {
  host: string;
  isTouch: boolean;
  getSettings: () => SettingsData;
  isEnabled: () => boolean;
  /** One plain sentence on what previews are doing right now. */
  getStatus: () => string;
  onToggleSite: (enabled: boolean) => void;
  onChange: (patch: Partial<SettingsData>) => void;
  buildReport: () => string;
}

type ElemAttrs = Record<string, string | boolean | undefined>;

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: ElemAttrs = {},
  children: readonly (Node | string)[] = [],
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined) continue;
    if (k === 'className') {
      node.className = String(v);
    } else if (k === 'textContent') {
      node.textContent = String(v);
    } else if (k === 'checked' && node instanceof HTMLInputElement) {
      node.checked = Boolean(v);
    } else if (typeof v === 'boolean') {
      if (v) node.setAttribute(k, '');
    } else {
      node.setAttribute(k, v);
    }
  }
  for (const child of children) node.append(child);
  return node;
}

function createIcon(size: number, paths: ReadonlyArray<string>): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  for (const d of paths) {
    const p = document.createElementNS(SVG_NS, 'path');
    p.setAttribute('d', d);
    svg.append(p);
  }
  return svg;
}

const ICONS = {
  close: () => createIcon(15, ['M18 6 6 18', 'm6 6 12 12']),
  copy: () =>
    createIcon(14, [
      'M9 9h10a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2z',
      'M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1',
    ]),
};

function copyText(text: string): Promise<boolean> {
  try {
    if (typeof GM_setClipboard === 'function') {
      GM_setClipboard(text, 'text');
      return Promise.resolve(true);
    }
  } catch {
    // Fallback below.
  }
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    return navigator.clipboard
      .writeText(text)
      .then(() => true)
      .catch(() => false);
  }
  return Promise.resolve(false);
}

function switchRow(
  id: string,
  title: string,
  desc: string,
  onChange: (checked: boolean) => void,
): { input: HTMLInputElement; row: HTMLLabelElement } {
  const input = el('input', { id, className: 'switch', type: 'checkbox', role: 'switch' });
  input.addEventListener('change', () => onChange(input.checked));
  const row = el('label', { className: 'row', for: id }, [
    el('span', { className: 'row-copy' }, [
      el('span', { className: 'row-title', textContent: title }),
      el('span', { className: 'row-desc', textContent: desc }),
    ]),
    el('span', { className: 'switch-wrap' }, [input, el('span', { className: 'track' })]),
  ]);
  return { input, row };
}

export class SettingsSheet {
  private hostEl: HTMLElement | null = null;
  private timers: number[] = [];
  private readonly deps: SettingsSheetDeps;

  constructor(deps: SettingsSheetDeps) {
    this.deps = deps;
  }

  /** Opens the panel, or closes it when it is already open. */
  open(): void {
    if (this.hostEl) {
      this.close();
      return;
    }
    const { deps } = this;

    const hostEl = el('div');
    hostEl.dataset.upHost = '1';
    const shadow = hostEl.attachShadow({ mode: 'open' });
    // Keys pressed in the panel must not trigger the page's own shortcuts.
    for (const type of ['keydown', 'keyup', 'keypress']) {
      hostEl.addEventListener(type, (e) => e.stopPropagation());
    }

    const statusDot = el('span', { className: 'status-dot' });
    const statusState = el('span');
    const statusPill = el('span', { className: 'status-pill' }, [statusDot, statusState]);
    const closeBtn = el(
      'button',
      { className: 'icon-btn', type: 'button', 'aria-label': 'Close settings' },
      [ICONS.close()],
    );
    const header = el('div', {}, [
      el('div', { className: 'sheet-handle', 'aria-hidden': 'true' }),
      el('header', { className: 'header' }, [
        el('div', { className: 'heading-block' }, [
          el('div', { className: 'title-row' }, [
            el('h2', { className: 'title', textContent: 'Universal Preview' }),
            statusPill,
          ]),
          el('p', { className: 'sub' }, [
            el('span', { className: 'host-name', textContent: deps.host }),
          ]),
        ]),
        closeBtn,
      ]),
    ]);

    const statusLine = el('p', { className: 'status-line', 'aria-live': 'polite' });

    const change = (patch: Partial<SettingsData>): void => {
      deps.onChange(patch);
      refresh();
    };
    const site = switchRow(
      'up-enable',
      'Previews on this site',
      'Play muted clips as thumbnails scroll into view',
      (enabled) => {
        deps.onToggleSite(enabled);
        refresh();
      },
    );
    site.input.setAttribute('autofocus', '');
    const everywhere = switchRow(
      'up-global',
      'On for all sites',
      'Sites you switched off stay off',
      (autoEnableAll) => change({ autoEnableAll }),
    );
    const hover = switchRow(
      'up-hover',
      'Hover-only sites',
      'Simulate a hover when a page has no preview links',
      (hoverProbe) => change({ hoverProbe }),
    );
    const inspect = switchRow(
      'up-inspect',
      'Outline detected cards',
      'Tags each one OK, HOVER, CAP, NO-URL or ERR',
      (enabled) => change({ inspect: enabled }),
    );

    const capVal = el('span', { className: 'cap-val' });
    const capRange = el('input', {
      id: 'up-cap',
      className: 'cap-range',
      type: 'range',
      min: String(MIN_CAP),
      max: String(MAX_CAP),
      step: '1',
    });
    capRange.addEventListener('input', () => {
      const cap = Number(capRange.value);
      change(deps.isTouch ? { mobileCap: cap } : { desktopCap: cap });
    });
    const capRow = el('div', { className: 'row-stack' }, [
      el('div', { className: 'row-head' }, [
        el('label', { className: 'row-title', for: 'up-cap', textContent: 'Clips at once' }),
        capVal,
      ]),
      capRange,
    ]);

    const reportLabel = el('span', { textContent: 'Copy debug report' });
    const reportBtn = el('button', { type: 'button', className: 'btn' }, [
      ICONS.copy(),
      reportLabel,
    ]);
    reportBtn.addEventListener('click', async () => {
      const report = deps.buildReport();
      if (!(await copyText(report))) {
        window.prompt('Copy debug report:', report);
        return;
      }
      reportLabel.textContent = 'Copied';
      this.timers.push(
        window.setTimeout(() => {
          reportLabel.textContent = 'Copy debug report';
        }, 2000),
      );
    });

    const tools = el('div', { className: 'tools' }, [reportBtn]);
    if (!deps.isTouch) {
      tools.append(el('p', { className: 'hint', textContent: 'Alt+Shift+P opens this panel' }));
    }
    const advanced = el('details', { className: 'advanced' }, [
      el('summary', { textContent: 'Troubleshooting' }),
      inspect.row,
      tools,
    ]);

    const body = el('div', { className: 'body' }, [
      statusLine,
      site.row,
      capRow,
      everywhere.row,
      hover.row,
      advanced,
    ]);

    // Also picks up changes made by the menu command or by another tab.
    const refresh = (): void => {
      const settings = deps.getSettings();
      const enabled = deps.isEnabled();
      statusDot.dataset.active = statusPill.dataset.active = String(enabled);
      statusState.textContent = enabled ? 'On' : 'Off';
      const status = deps.getStatus();
      // Rewriting a live region makes screen readers repeat it.
      if (statusLine.textContent !== status) statusLine.textContent = status;
      site.input.checked = enabled;
      everywhere.input.checked = settings.autoEnableAll;
      hover.input.checked = settings.hoverProbe;
      inspect.input.checked = settings.inspect;
      const cap = settings[deps.isTouch ? 'mobileCap' : 'desktopCap'];
      capRange.value = capVal.textContent = String(cap);
    };
    refresh();
    this.timers.push(window.setInterval(refresh, REFRESH_MS));

    const drawer = el(
      'dialog',
      { className: 'drawer', closedby: 'any', 'aria-label': 'Universal Preview settings' },
      [header, body],
    );
    shadow.append(el('style', { textContent: SHEET_CSS }), drawer);
    (document.body || document.documentElement).append(hostEl);
    this.hostEl = hostEl;

    drawer.addEventListener('cancel', (e) => {
      e.preventDefault();
      this.dismiss();
    });
    drawer.addEventListener('close', () => {
      if (this.hostEl === hostEl) this.close();
    });
    closeBtn.addEventListener('click', () => this.dismiss());

    // Light-dismiss for browsers without <dialog closedby="any"> (e.g. Safari).
    if (typeof HTMLDialogElement === 'function' && !('closedBy' in HTMLDialogElement.prototype)) {
      drawer.addEventListener('click', (e) => {
        if (e.target !== drawer || e.detail === 0) return;
        const r = drawer.getBoundingClientRect();
        const inside =
          e.clientX >= r.left &&
          e.clientX <= r.right &&
          e.clientY >= r.top &&
          e.clientY <= r.bottom;
        if (!inside) this.dismiss();
      });
    }

    if (typeof drawer.showModal === 'function') {
      drawer.showModal();
    } else {
      drawer.setAttribute('open', '');
    }
  }

  /** Removes the panel immediately. */
  close(): void {
    const hostEl = this.hostEl;
    if (!hostEl) return;
    this.hostEl = null;
    for (const timer of this.timers) window.clearTimeout(timer);
    this.timers = [];
    const drawer = hostEl.shadowRoot?.querySelector('dialog');
    if (drawer?.open) drawer.close?.();
    hostEl.remove();
  }

  /** Plays the exit transition, then removes the panel. */
  private dismiss(): void {
    const hostEl = this.hostEl;
    const drawer = hostEl?.shadowRoot?.querySelector('dialog');
    if (!drawer) return;
    drawer.setAttribute('data-closing', '');
    const running = drawer.getAnimations?.({ subtree: true }) ?? [];
    void Promise.allSettled(running.map((a) => a.finished)).then(() => {
      if (this.hostEl === hostEl) this.close();
    });
  }
}
