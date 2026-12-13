import { clampCap, MAX_CAP, MIN_CAP } from './storage';
import type { SettingsData } from './types';

const SVG_NS = 'http://www.w3.org/2000/svg';

const SHEET_CSS = `
:host {
  all: initial;
  color-scheme: dark;
  font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  --up-bg: #0f1218;
  --up-surface: #151a22;
  --up-surface-hover: #1b222c;
  --up-border: #232a37;
  --up-border-strong: #323c4e;
  --up-fg: #eef2f7;
  --up-muted: #8e9aaf;
  --up-accent: #0ea5e9;
  --up-accent-strong: #0284c7;
  --up-success: #22c55e;
}

* {
  box-sizing: border-box;
}

::selection {
  background: rgba(14, 165, 233, 0.28);
  color: var(--up-fg);
}

.drawer {
  position: fixed;
  inset: 0;
  margin: 12px 12px 12px auto;
  width: min(376px, calc(100vw - 24px));
  height: calc(100svh - 24px);
  max-height: 640px;
  padding: 0;
  border: 1px solid var(--up-border-strong);
  border-radius: 14px;
  background: var(--up-bg);
  color: var(--up-fg);
  box-shadow: 0 22px 60px rgba(0, 0, 0, 0.58), 0 4px 16px rgba(0, 0, 0, 0.36);
  display: grid;
  grid-template-rows: auto 1fr auto;
  overflow: hidden;
  overscroll-behavior: contain;
  opacity: 0;
  transition-property: opacity, transform, display, overlay;
  transition-duration: 0.22s;
  transition-timing-function: cubic-bezier(0.22, 1, 0.36, 1);
  transition-behavior: allow-discrete;
}

@media (prefers-reduced-motion: no-preference) {
  .drawer {
    transform: translateX(20px);
  }
}

.drawer:is([open]):where(:not([data-closing])) {
  opacity: 1;
}

@media (prefers-reduced-motion: no-preference) {
  .drawer:is([open]):where(:not([data-closing])) {
    transform: translateX(0);
  }
}

@starting-style {
  .drawer:is([open]):where(:not([data-closing])) {
    opacity: 0;
  }

  @media (prefers-reduced-motion: no-preference) {
    .drawer:is([open]):where(:not([data-closing])) {
      transform: translateX(20px);
    }
  }
}

.drawer::backdrop {
  background: rgba(7, 9, 13, 0);
  backdrop-filter: blur(2px);
  overscroll-behavior: contain;
  transition-property: background-color, display, overlay;
  transition-duration: 0.22s;
  transition-timing-function: cubic-bezier(0.22, 1, 0.36, 1);
  transition-behavior: allow-discrete;
}

.drawer:is([open]):where(:not([data-closing]))::backdrop {
  background: rgba(7, 9, 13, 0.44);
}

@starting-style {
  .drawer:is([open]):where(:not([data-closing]))::backdrop {
    background: rgba(7, 9, 13, 0);
  }
}

.drawer-fallback-open {
  opacity: 1 !important;
  transform: none !important;
}

.header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  padding: 16px 16px 14px;
  border-bottom: 1px solid var(--up-border);
  background: var(--up-surface);
}

.brand {
  display: flex;
  align-items: center;
  gap: 11px;
  min-width: 0;
}

.brand-mark {
  flex: 0 0 auto;
  width: 34px;
  height: 34px;
  border-radius: 10px;
  background: rgba(14, 165, 233, 0.14);
  border: 1px solid rgba(14, 165, 233, 0.28);
  color: #38bdf8;
  display: grid;
  place-items: center;
}

.heading-block {
  min-width: 0;
}

.title {
  margin: 0;
  font-size: 15px;
  font-weight: 650;
  letter-spacing: -0.015em;
  line-height: 1.25;
  color: var(--up-fg);
}

.sub {
  margin: 4px 0 0;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  font-size: 12px;
  line-height: 1.35;
  color: var(--up-muted);
  word-break: break-word;
}

.status-dot {
  width: 7px;
  height: 7px;
  border-radius: 999px;
  flex: 0 0 auto;
  background: #64748b;
}

.status-dot[data-active="true"] {
  background: var(--up-success);
  box-shadow: 0 0 0 3px rgba(34, 197, 94, 0.18);
}

.host-name {
  color: var(--up-fg);
  font-weight: 550;
}

.icon-btn {
  flex: 0 0 auto;
  width: 32px;
  height: 32px;
  border-radius: 8px;
  border: 1px solid var(--up-border-strong);
  background: transparent;
  color: var(--up-muted);
  display: grid;
  place-items: center;
  cursor: pointer;
  transition: background-color 0.15s ease, color 0.15s ease, border-color 0.15s ease;
}

.icon-btn:hover {
  background: var(--up-surface-hover);
  color: var(--up-fg);
}

.icon-btn:focus-visible,
.step-btn:focus-visible,
.btn:focus-visible,
.switch:focus-visible + .track {
  outline: 2px solid var(--up-accent);
  outline-offset: 2px;
}

.body {
  padding: 14px 16px;
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-width: thin;
  scrollbar-color: var(--up-border-strong) transparent;
}

.telemetry {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 9px 12px;
  margin-bottom: 12px;
  border-radius: 10px;
  border: 1px solid var(--up-border);
  background: var(--up-surface);
  font-size: 12px;
  color: var(--up-muted);
}

.telemetry-stat {
  display: flex;
  align-items: baseline;
  gap: 5px;
}

.telemetry-val {
  color: var(--up-fg);
  font-weight: 650;
  font-variant-numeric: tabular-nums;
}

.group {
  border: 1px solid var(--up-border);
  border-radius: 12px;
  background: var(--up-surface);
  overflow: hidden;
}

.row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  min-height: 54px;
  padding: 11px 13px;
  transition: background-color 0.14s ease;
}

label.row {
  cursor: pointer;
}

label.row:hover {
  background: var(--up-surface-hover);
}

.row + .row {
  border-top: 1px solid var(--up-border);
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
  width: 40px;
  height: 24px;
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
  background: #273040;
  border: 1px solid var(--up-border-strong);
  position: relative;
  transition: background-color 0.16s ease, border-color 0.16s ease;
}

.track::after {
  content: "";
  position: absolute;
  top: 2px;
  left: 2px;
  width: 18px;
  height: 18px;
  border-radius: 999px;
  background: #eef2f7;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.35);
  transition: transform 0.16s cubic-bezier(0.22, 1, 0.36, 1);
}

.switch:checked + .track {
  background: var(--up-accent-strong);
  border-color: var(--up-accent);
}

.switch:checked + .track::after {
  transform: translateX(16px);
}

.stepper {
  display: inline-flex;
  align-items: center;
  border: 1px solid var(--up-border-strong);
  border-radius: 9px;
  background: var(--up-bg);
  padding: 2px;
  gap: 2px;
}

.step-btn {
  width: 30px;
  height: 30px;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: var(--up-fg);
  display: grid;
  place-items: center;
  cursor: pointer;
  transition: background-color 0.14s ease, opacity 0.14s ease;
}

.step-btn:hover:not(:disabled) {
  background: var(--up-surface-hover);
}

.step-btn:disabled {
  opacity: 0.35;
  cursor: not-allowed;
}

.cap-val {
  min-width: 26px;
  text-align: center;
  font-size: 13.5px;
  font-weight: 650;
  font-variant-numeric: tabular-nums;
  color: var(--up-fg);
}

.footer {
  padding: 12px 16px 14px;
  border-top: 1px solid var(--up-border);
  background: var(--up-surface);
}

.actions {
  display: flex;
  gap: 8px;
}

.btn {
  flex: 1;
  min-height: 38px;
  padding: 0 12px;
  border-radius: 9px;
  border: 1px solid var(--up-border-strong);
  background: var(--up-bg);
  color: var(--up-fg);
  font-size: 13px;
  font-weight: 600;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  cursor: pointer;
  transition: background-color 0.15s ease, border-color 0.15s ease, transform 0.1s ease;
}

.btn:hover {
  background: var(--up-surface-hover);
}

.btn:active {
  transform: scale(0.985);
}

.btn-primary {
  flex: 1.45;
  background: var(--up-accent-strong);
  border-color: var(--up-accent);
  color: #f8fafc;
}

.btn-primary:hover {
  background: #0369a1;
}

.status {
  margin: 7px 0 0;
  font-size: 11.5px;
  line-height: 1.3;
  color: #38bdf8;
  min-height: 15px;
}

.sheet-handle {
  display: none;
}

@media (max-width: 640px) {
  .drawer {
    margin: auto 0 0;
    width: 100%;
    max-width: none;
    height: auto;
    max-height: 86svh;
    border-radius: 18px 18px 0 0;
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
    width: 36px;
    height: 4px;
    border-radius: 999px;
    background: var(--up-border-strong);
    margin: 8px auto 0;
  }

  .header {
    padding-top: 12px;
  }

  .footer {
    padding-bottom: calc(16px + env(safe-area-inset-bottom, 0px));
  }
}

@media (prefers-reduced-motion: reduce) {
  .drawer,
  .drawer::backdrop,
  .track,
  .track::after,
  .btn,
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
  getModeLabel: () => string;
  getStats?: () => { tracked: number; active: number };
  onToggleSite: (enabled: boolean) => void;
  onToggleGlobal: (enabled: boolean) => void;
  onToggleHoverProbe: (enabled: boolean) => void;
  onChangeCap: (isTouch: boolean, cap: number) => void;
  onToggleInspect: (enabled: boolean) => void;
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

function createIcon(size: number, paths: ReadonlyArray<string>, filled = false): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', filled ? 'currentColor' : 'none');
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
  play: () =>
    createIcon(18, [
      'M6 4.75a1.25 1.25 0 0 1 1.9-.1l.13.09 11.2 7.25a1.25 1.25 0 0 1 0 2.1L8 21.34a1.25 1.25 0 0 1-1.93-1.05V5.71c0-.36.1-.7.28-.96z',
    ]),
  close: () => createIcon(16, ['M18 6 6 18', 'm6 6 12 12']),
  minus: () => createIcon(14, ['M5 12h14']),
  plus: () => createIcon(14, ['M12 5v14', 'M5 12h14']),
  copy: () =>
    createIcon(15, [
      'M9 9h10a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2z',
      'M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1',
    ]),
  check: () => createIcon(15, ['m20 6-11 11-5-5']),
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

let supportsDisplayTransition: boolean | undefined;
function canTransitionDisplay(): boolean {
  if (supportsDisplayTransition !== undefined) return supportsDisplayTransition;
  if (
    typeof window === 'undefined' ||
    !window.CSS?.supports?.('transition-behavior', 'allow-discrete') ||
    !document.body
  ) {
    return false;
  }
  const probe = document.createElement('div');
  probe.style.cssText = 'transition: display 1s allow-discrete !important; display: block;';
  document.body.appendChild(probe);
  const initialDisplay = getComputedStyle(probe).display;
  probe.style.display = 'none';
  supportsDisplayTransition =
    initialDisplay === 'block' && getComputedStyle(probe).display === 'block';
  probe.remove();
  return supportsDisplayTransition;
}

function supportsTopLayerExit(): boolean {
  return (
    typeof window !== 'undefined' &&
    Boolean(window.CSS?.supports?.('overlay', 'auto')) &&
    canTransitionDisplay()
  );
}

export class SettingsSheet {
  private hostEl: (HTMLElement & { _upCleanup?: () => void }) | null = null;
  private statusTimer: number | null = null;
  private closing = false;
  private readonly deps: SettingsSheetDeps;

  constructor(deps: SettingsSheetDeps) {
    this.deps = deps;
  }

  open(): void {
    if (this.hostEl) {
      this.close();
      return;
    }
    this.closing = false;

    const s = this.deps.getSettings();
    let currentCap = s[this.deps.isTouch ? 'mobileCap' : 'desktopCap'];

    const hostEl = el('div') as HTMLElement & { _upCleanup?: () => void };
    hostEl.dataset.upHost = '1';
    const shadow = hostEl.attachShadow({ mode: 'open' });
    const style = el('style', { textContent: SHEET_CSS });

    const statusDot = el('span', {
      className: 'status-dot',
      'data-active': String(this.deps.isEnabled()),
    });
    const modeText = el('span', { className: 'mode-label', textContent: this.deps.getModeLabel() });
    const subEl = el('p', { className: 'sub' }, [
      statusDot,
      el('span', { className: 'host-name', textContent: this.deps.host }),
      el('span', { textContent: '·' }),
      modeText,
    ]);

    const closeBtn = el(
      'button',
      {
        className: 'icon-btn',
        type: 'button',
        'aria-label': 'Close settings',
        autofocus: true,
      },
      [ICONS.close()],
    );

    const header = el('div', {}, [
      el('div', { className: 'sheet-handle', 'aria-hidden': 'true' }),
      el('header', { className: 'header' }, [
        el('div', { className: 'brand' }, [
          el('div', { className: 'brand-mark' }, [ICONS.play()]),
          el('div', { className: 'heading-block' }, [
            el('h2', { className: 'title', textContent: 'Universal Preview' }),
            subEl,
          ]),
        ]),
        closeBtn,
      ]),
    ]);

    const activeVal = el('span', { className: 'telemetry-val', textContent: '0' });
    const trackedVal = el('span', { className: 'telemetry-val', textContent: '0' });
    const deviceVal = el('span', {
      className: 'telemetry-val',
      textContent: this.deps.isTouch ? 'Touch' : 'Desktop',
    });

    const syncTelemetry = (): void => {
      const enabled = this.deps.isEnabled();
      statusDot.dataset.active = String(enabled);
      modeText.textContent = this.deps.getModeLabel();
      const stats = this.deps.getStats?.() ?? { tracked: 0, active: 0 };
      activeVal.textContent = String(stats.active);
      trackedVal.textContent = String(stats.tracked);
    };
    syncTelemetry();

    const telemetryStrip = el('div', { className: 'telemetry' }, [
      el('div', { className: 'telemetry-stat' }, [
        el('span', { textContent: 'Playing' }),
        activeVal,
      ]),
      el('div', { className: 'telemetry-stat' }, [
        el('span', { textContent: 'Tracked' }),
        trackedVal,
      ]),
      el('div', { className: 'telemetry-stat' }, [
        el('span', { textContent: 'Profile' }),
        deviceVal,
      ]),
    ]);

    const makeSwitchRow = (
      id: string,
      title: string,
      desc: string,
      checked: boolean,
      onChange: (val: boolean) => void,
    ) => {
      const input = el('input', {
        id,
        className: 'switch',
        type: 'checkbox',
        role: 'switch',
        checked,
      });
      input.addEventListener('change', () => {
        onChange(input.checked);
        syncTelemetry();
      });
      return {
        input,
        row: el('label', { className: 'row', for: id }, [
          el('span', { className: 'row-copy' }, [
            el('span', { className: 'row-title', textContent: title }),
            el('span', { className: 'row-desc', textContent: desc }),
          ]),
          el('span', { className: 'switch-wrap' }, [input, el('span', { className: 'track' })]),
        ]),
      };
    };

    const siteToggle = makeSwitchRow(
      'up-enable',
      'Enable on this site',
      `Autoplay clips when scrolling ${this.deps.host}`,
      this.deps.isEnabled(),
      (val) => this.deps.onToggleSite(val),
    );
    const globalToggle = makeSwitchRow(
      'up-global',
      'Auto-enable everywhere',
      'Turn on by default for unconfigured websites',
      s.autoEnableAll,
      (val) => {
        this.deps.onToggleGlobal(val);
        siteToggle.input.checked = this.deps.isEnabled();
      },
    );
    const hoverToggle = makeSwitchRow(
      'up-hover',
      'Smart hover discovery',
      'Detect previews injected on pointer hover without site rules',
      s.hoverProbe,
      (val) => this.deps.onToggleHoverProbe(val),
    );
    const inspectToggle = makeSwitchRow(
      'up-inspect',
      'Inspect overlays',
      'Outline matched cards with OK, HOVER, CAP, or ERR badges',
      s.inspect,
      (val) => this.deps.onToggleInspect(val),
    );

    const capValEl = el('span', { className: 'cap-val', textContent: String(currentCap) });
    const decBtn = el(
      'button',
      {
        type: 'button',
        className: 'step-btn',
        'aria-label': 'Decrease simultaneous clips',
        disabled: currentCap <= MIN_CAP,
      },
      [ICONS.minus()],
    );
    const incBtn = el(
      'button',
      {
        type: 'button',
        className: 'step-btn',
        'aria-label': 'Increase simultaneous clips',
        disabled: currentCap >= MAX_CAP,
      },
      [ICONS.plus()],
    );

    const step = (delta: number): void => {
      const next = clampCap(currentCap + delta, currentCap);
      if (next === currentCap) return;
      currentCap = next;
      capValEl.textContent = String(currentCap);
      decBtn.disabled = currentCap <= MIN_CAP;
      incBtn.disabled = currentCap >= MAX_CAP;
      this.deps.onChangeCap(this.deps.isTouch, currentCap);
      syncTelemetry();
    };
    decBtn.addEventListener('click', () => step(-1));
    incBtn.addEventListener('click', () => step(1));

    const capRow = el('div', { className: 'row' }, [
      el('div', { className: 'row-copy' }, [
        el('span', { className: 'row-title', textContent: 'Active clip limit' }),
        el('span', {
          className: 'row-desc',
          textContent: `Max concurrent players (${this.deps.isTouch ? 'Mobile' : 'Desktop'})`,
        }),
      ]),
      el('div', { className: 'stepper' }, [decBtn, capValEl, incBtn]),
    ]);

    const body = el('div', { className: 'body' }, [
      telemetryStrip,
      el('div', { className: 'group' }, [
        siteToggle.row,
        globalToggle.row,
        hoverToggle.row,
        capRow,
        inspectToggle.row,
      ]),
    ]);

    const statusEl = el('p', { className: 'status', 'aria-live': 'polite' });
    const copyIconWrap = el('span', { style: 'display:inline-flex' }, [ICONS.copy()]);
    const reportLabel = el('span', { textContent: 'Copy Debug Report' });
    const reportBtn = el('button', { type: 'button', className: 'btn btn-primary' }, [
      copyIconWrap,
      reportLabel,
    ]);
    const doneBtn = el('button', { type: 'button', className: 'btn', textContent: 'Done' });

    reportBtn.addEventListener('click', async () => {
      const report = this.deps.buildReport();
      if (await copyText(report)) {
        statusEl.textContent = 'Debug report copied to clipboard.';
        copyIconWrap.replaceChildren(ICONS.check());
        reportLabel.textContent = 'Copied';
        if (this.statusTimer !== null) window.clearTimeout(this.statusTimer);
        this.statusTimer = window.setTimeout(() => {
          this.statusTimer = null;
          copyIconWrap.replaceChildren(ICONS.copy());
          reportLabel.textContent = 'Copy Debug Report';
          statusEl.textContent = '';
        }, 2200);
      } else {
        window.prompt('Copy debug report:', report);
      }
    });

    const footer = el('footer', { className: 'footer' }, [
      el('div', { className: 'actions' }, [reportBtn, doneBtn]),
      statusEl,
    ]);

    const drawer = el(
      'dialog',
      {
        className: 'drawer',
        closedby: 'any',
        'aria-modal': 'true',
        'aria-label': 'Universal Preview Settings',
      },
      [header, body, footer],
    );

    shadow.append(style, drawer);
    (document.body || document.documentElement).append(hostEl);
    this.hostEl = hostEl;

    const finalizeDetach = (): void => {
      if (this.hostEl !== hostEl) return;
      if (this.statusTimer !== null) {
        window.clearTimeout(this.statusTimer);
        this.statusTimer = null;
      }
      hostEl._upCleanup?.();
      hostEl.remove();
      this.hostEl = null;
      this.closing = false;
    };

    const requestClose = (): void => {
      if (this.closing || this.hostEl !== hostEl) return;
      this.closing = true;
      const canModal = typeof drawer.showModal === 'function';
      if (!canModal) {
        finalizeDetach();
        return;
      }
      if (!supportsTopLayerExit()) {
        drawer.setAttribute('data-closing', '');
        const anims =
          typeof drawer.getAnimations === 'function' ? drawer.getAnimations({ subtree: true }) : [];
        if (anims.length > 0) {
          void Promise.race([
            Promise.allSettled(anims.map((a) => a.finished)),
            new Promise((r) => window.setTimeout(r, 260)),
          ]).then(() => {
            if (typeof drawer.close === 'function' && drawer.open) drawer.close();
            finalizeDetach();
          });
          return;
        }
      }
      if (typeof drawer.close === 'function' && drawer.open) drawer.close();
      finalizeDetach();
    };

    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault();
        requestClose();
      }
    };

    drawer.addEventListener('cancel', (e) => {
      e.preventDefault();
      requestClose();
    });
    drawer.addEventListener('close', () => {
      finalizeDetach();
    });

    // Light-dismiss fallback for browsers without <dialog closedby="any"> (e.g. Safari).
    if (typeof HTMLDialogElement === 'function' && !('closedBy' in HTMLDialogElement.prototype)) {
      drawer.addEventListener('click', (e) => {
        if (e.target !== drawer || e.detail === 0) return;
        const rect = drawer.getBoundingClientRect();
        const inside =
          rect.top <= e.clientY &&
          e.clientY <= rect.bottom &&
          rect.left <= e.clientX &&
          e.clientX <= rect.right;
        if (!inside) requestClose();
      });
    }

    document.addEventListener('keydown', onKeyDown);
    hostEl._upCleanup = () => document.removeEventListener('keydown', onKeyDown);

    closeBtn.addEventListener('click', () => requestClose());
    doneBtn.addEventListener('click', () => requestClose());

    if (typeof drawer.showModal === 'function') {
      try {
        drawer.showModal();
      } catch {
        drawer.setAttribute('open', '');
        drawer.classList.add('drawer-fallback-open');
      }
    } else {
      drawer.setAttribute('open', '');
      drawer.classList.add('drawer-fallback-open');
    }
  }

  close(): void {
    if (!this.hostEl) return;
    if (this.statusTimer !== null) {
      window.clearTimeout(this.statusTimer);
      this.statusTimer = null;
    }
    const drawer = this.hostEl.shadowRoot?.querySelector('dialog');
    if (drawer && typeof drawer.close === 'function' && drawer.open) {
      drawer.close();
    }
    this.hostEl._upCleanup?.();
    this.hostEl.remove();
    this.hostEl = null;
    this.closing = false;
  }
}
