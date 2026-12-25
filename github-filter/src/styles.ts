import { HIDDEN_ATTR, OPEN_ATTR } from './config';

/** Stylesheet for the shadow root: the dock and the panel. */
export const PANEL_CSS = `
/* GitHub Primer tokens keep the panel native in light, dark and auto themes. */
:host {
  --ghf-bg: var(--bgColor-default, #0d1117);
  --ghf-card: var(--bgColor-muted, #151b23);
  --ghf-sunken: var(--bgColor-inset, #010409);
  --ghf-fg: var(--fgColor-default, #f0f6fc);
  --ghf-muted: var(--fgColor-muted, #9198a1);
  --ghf-accent: var(--fgColor-accent, #4493f8);
  --ghf-accent-subtle: var(--bgColor-accent-muted, rgba(56, 139, 253, 0.1));
  --ghf-danger: var(--fgColor-danger, #f85149);
  --ghf-danger-subtle: var(--bgColor-danger-muted, rgba(248, 81, 73, 0.1));
  --ghf-border: var(--borderColor-default, #3d444d);
  --ghf-hairline: var(--borderColor-muted, rgba(61, 68, 77, 0.7));
  --ghf-control-border: var(--control-borderColor-rest, #3d444d);
  --ghf-btn-bg: var(--button-default-bgColor-rest, #212830);
  --ghf-btn-hover: var(--button-default-bgColor-hover, #262c36);
  --ghf-primary: var(--button-primary-bgColor-rest, #238636);
  --ghf-primary-hover: var(--button-primary-bgColor-hover, #29903b);
  --ghf-primary-fg: var(--button-primary-fgColor-rest, #ffffff);
  --ghf-neutral: var(--bgColor-neutral-muted, rgba(101, 108, 118, 0.2));
  --ghf-focus: var(--focus-outlineColor, #1f6feb);
  --ghf-font: var(--fontStack-system, -apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans", Helvetica, Arial, sans-serif);
  --ghf-mono: var(--fontStack-monospace, ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, monospace);
  --ghf-shadow: var(--shadow-floating-large, 0 0 0 1px #3d444d, 0 24px 48px 0 #010409);
  --ghf-radius: 8px;
  --ghf-radius-sm: 6px;
  --ghf-radius-pill: 999px;
  font-family: var(--ghf-font);
}

*, *::before, *::after { box-sizing: border-box; }
svg { fill: currentColor; flex-shrink: 0; }

/* Panel: a right drawer on desktop, a bottom sheet on phones. */
dialog {
  position: fixed;
  top: 0; right: 0; bottom: 0; left: auto;
  width: min(440px, 100vw);
  height: 100dvh;
  max-height: 100dvh;
  margin: 0; padding: 0;
  border: 0; border-left: 1px solid var(--ghf-border);
  background: var(--ghf-bg);
  color: var(--ghf-fg);
  font-family: var(--ghf-font);
  font-size: 14px; line-height: 1.5;
  accent-color: var(--ghf-accent);
  box-shadow: var(--ghf-shadow);
  overflow: hidden;
  overscroll-behavior: contain;
  transform: translateX(100%);
  opacity: 0;
  transition:
    transform .22s cubic-bezier(0.16, 1, 0.3, 1),
    opacity .18s ease,
    display .22s allow-discrete,
    overlay .22s allow-discrete;
}
dialog[open] { transform: translateX(0); opacity: 1; }
@starting-style { dialog[open] { transform: translateX(100%); opacity: 0; } }

dialog::backdrop {
  overflow: hidden;
  overscroll-behavior: contain;
  background: var(--overlay-backdrop-bgColor, rgba(1, 4, 9, 0.5));
  opacity: 0;
  cursor: pointer;
  pointer-events: auto;
  transition: opacity .2s ease, display .22s allow-discrete, overlay .22s allow-discrete;
}
dialog[open]::backdrop { opacity: 1; }
@starting-style { dialog[open]::backdrop { opacity: 0; } }


.ghf-drag-handle { display: none; }

/* ------------------------------- shell ---------------------------------- */

.ghf-form { display: flex; flex-direction: column; height: 100%; min-height: 0; }

.ghf-head {
  flex: 0 0 auto;
  padding: 12px 16px;
  border-bottom: 1px solid var(--ghf-hairline);
}
.ghf-titlebar { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.ghf-brand { display: flex; align-items: center; gap: 8px; min-width: 0; }
.ghf-brand h2 {
  margin: 0; color: var(--ghf-fg);
  font-size: 14px; font-weight: 600; line-height: 21px;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.ghf-brand-icon {
  display: inline-flex; align-items: center; justify-content: center;
  width: 24px; height: 24px; border-radius: var(--ghf-radius-sm);
  background: var(--ghf-accent-subtle); color: var(--ghf-accent);
}
.ghf-pill {
  min-width: 18px; height: 18px; padding: 0 6px; border-radius: var(--ghf-radius-pill);
  background: var(--ghf-accent-subtle); color: var(--ghf-accent);
  font-size: 11px; font-weight: 600; font-variant-numeric: tabular-nums;
  display: inline-flex; align-items: center; justify-content: center;
}
.ghf-icon-btn {
  display: inline-flex; align-items: center; justify-content: center;
  width: 32px; height: 32px; padding: 0;
  border: 1px solid transparent; border-radius: var(--ghf-radius-sm);
  background: transparent; color: var(--ghf-muted); cursor: pointer;
  transition: background .12s, color .12s;
}
@media (hover: hover) {
  .ghf-icon-btn:hover { background: var(--ghf-neutral); color: var(--ghf-fg); }
}

/* Scrollable body and Primer-style cards. */
.ghf-body > * { flex-shrink: 0; }
.ghf-body {
  flex: 1 1 auto; min-height: 0;
  overflow-y: auto; overscroll-behavior: contain;
  padding: 12px 16px 16px;
  display: flex; flex-direction: column; gap: 10px;
  scrollbar-width: thin; scrollbar-color: var(--ghf-border) transparent;
  -webkit-overflow-scrolling: touch;
}
.ghf-card {
  padding: 12px;
  border: 1px solid var(--ghf-border);
  border-radius: var(--ghf-radius);
  background: var(--ghf-card);
}
.ghf-card-head {
  display: flex; align-items: center; justify-content: space-between;
  gap: 8px; margin-bottom: 8px;
}
.ghf-card-title {
  display: flex; align-items: center; gap: 6px; margin: 0 0 8px;
  color: var(--ghf-fg); font-size: 12px; font-weight: 600; line-height: 18px;
}
.ghf-card-head .ghf-card-title { margin: 0; }
.ghf-card-title svg { color: var(--ghf-muted); }

/* ------------------------------- fields --------------------------------- */

.ghf-fields { display: flex; flex-direction: column; gap: 10px; }
.ghf-field { display: flex; flex-direction: column; gap: 4px; }
.ghf-label { color: var(--ghf-fg); font-size: 12px; font-weight: 500; line-height: 18px; }
.ghf-input-wrap {
  display: flex; align-items: center; width: 100%;
  border: 1px solid var(--ghf-control-border);
  border-radius: var(--ghf-radius-sm);
  background: var(--ghf-bg);
  transition: border-color .12s, box-shadow .12s;
}
.ghf-input-wrap:focus-within {
  border-color: var(--ghf-accent);
  box-shadow: 0 0 0 3px var(--ghf-accent-subtle);
}
.ghf-input {
  flex: 1; min-width: 0; height: 32px;
  padding: 0 10px; border: 0; outline: 0;
  background: transparent; color: var(--ghf-fg);
  font: inherit; font-size: 14px;
}
.ghf-input::placeholder { color: var(--ghf-muted); opacity: 1; }
.ghf-clear-btn {
  display: inline-flex; align-items: center; justify-content: center;
  width: 24px; height: 24px; margin-right: 4px; padding: 0;
  border: 0; border-radius: 4px;
  background: transparent; color: var(--ghf-muted); cursor: pointer;
}
@media (hover: hover) {
  .ghf-clear-btn:hover { background: var(--ghf-neutral); color: var(--ghf-fg); }
}

/* Quick chips */
.ghf-chips { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px; }
.ghf-chip {
  display: inline-flex; align-items: center;
  height: 24px; padding: 0 9px;
  border: 1px solid var(--ghf-border); border-radius: var(--ghf-radius-pill);
  background: var(--ghf-sunken); color: var(--ghf-muted);
  font: inherit; font-size: 12px; font-weight: 500;
  cursor: pointer; transition: border-color .1s, color .1s, background .1s;
}
.ghf-chip[aria-pressed="true"] {
  border-color: var(--ghf-accent); background: var(--ghf-accent-subtle);
  color: var(--ghf-accent); font-weight: 600;
}
@media (hover: hover) {
  .ghf-chip:hover { border-color: var(--ghf-accent); color: var(--ghf-fg); }
}

/* ------------------------------- sliders -------------------------------- */

.ghf-slider-row { margin-top: 8px; }
.ghf-slider-row:first-of-type { margin-top: 0; }
.ghf-slider-header {
  display: flex; align-items: center; justify-content: space-between;
  gap: 8px; margin-bottom: 2px;
}
.ghf-slider-title-group { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; min-width: 0; }
.ghf-slider-title {
  display: flex; align-items: center; gap: 5px;
  color: var(--ghf-fg); font-size: 12px; font-weight: 600;
}
.ghf-slider-title svg { color: var(--ghf-muted); }
.ghf-mini-chips { display: inline-flex; align-items: center; gap: 4px; flex-wrap: wrap; }
.ghf-mini-chip {
  display: inline-flex; align-items: center;
  height: 22px; padding: 0 7px;
  border: 1px solid var(--ghf-border); border-radius: var(--ghf-radius-pill);
  background: var(--ghf-sunken); color: var(--ghf-muted);
  font: inherit; font-size: 11px; font-weight: 500;
  cursor: pointer; transition: border-color .1s, color .1s, background .1s;
}
.ghf-mini-chip.ghf-mini-chip-active {
  border-color: var(--ghf-accent); background: var(--ghf-accent-subtle);
  color: var(--ghf-accent); font-weight: 600;
}
@media (hover: hover) {
  .ghf-mini-chip:hover { border-color: var(--ghf-accent); color: var(--ghf-fg); }
}
.ghf-slider-readout-group { display: flex; align-items: center; gap: 4px; flex-shrink: 0; }
.ghf-readout {
  padding: 1px 6px;
  border: 1px solid var(--ghf-border); border-radius: var(--ghf-radius-sm);
  background: var(--ghf-sunken); color: var(--ghf-fg);
  font-family: var(--ghf-mono); font-size: 11px; line-height: 18px;
  white-space: nowrap;
}
.ghf-slider {
  position: relative; height: 28px; margin: 0 8px;
  cursor: pointer; touch-action: none; user-select: none;
}
.ghf-slider-track {
  position: absolute; left: 0; right: 0; top: 11px; height: 6px;
  border-radius: 999px;
  background: var(--ghf-hairline);
  border: 1px solid var(--ghf-border);
  pointer-events: none;
}
.ghf-slider-fill {
  position: absolute; top: 0; bottom: 0;
  border-radius: 999px; background: var(--ghf-accent); pointer-events: none;
}
.ghf-slider-thumb {
  position: absolute; top: 6px;
  width: 16px; height: 16px; margin-left: -8px;
  border-radius: 50%;
  background: #ffffff; border: 2px solid var(--ghf-accent);
  box-shadow: 0 1px 4px rgba(1, 4, 9, 0.45);
  cursor: grab; outline: none; touch-action: none;
  transition: transform .1s, box-shadow .1s, border-color .1s;
}
.ghf-slider-thumb:focus-visible,
.ghf-slider-thumb.ghf-thumb-active {
  cursor: grabbing; transform: scale(1.2);
  border-color: var(--ghf-accent); background: #ffffff;
  box-shadow: 0 0 0 4px var(--ghf-accent-subtle), 0 2px 8px rgba(1, 4, 9, 0.5);
  outline: 2px solid var(--ghf-focus); outline-offset: 2px;
}
@media (hover: hover) {
  .ghf-slider-thumb:hover {
    transform: scale(1.15);
    box-shadow: 0 0 0 3px var(--ghf-accent-subtle), 0 2px 6px rgba(1, 4, 9, 0.5);
  }
}

/* -------------------------------- dates --------------------------------- */

.ghf-dates {
  display: grid; grid-template-columns: 1fr 14px 1fr; align-items: center;
  gap: 6px; margin-top: 4px;
}
.ghf-date {
  width: 100%; height: 32px; padding: 0 8px;
  border: 1px solid var(--ghf-control-border); border-radius: var(--ghf-radius-sm);
  background: var(--ghf-bg); color: var(--ghf-fg);
  font: inherit; font-size: 13px; outline: 0;
}
.ghf-date:focus {
  border-color: var(--ghf-accent);
  box-shadow: 0 0 0 3px var(--ghf-accent-subtle);
}
.ghf-date-sep { text-align: center; color: var(--ghf-muted); font-size: 11px; }

/* ------------------------------- presets -------------------------------- */

.ghf-preset-chips { display: flex; flex-wrap: wrap; gap: 6px; }
.ghf-preset-chip-item {
  display: inline-flex; align-items: center; max-width: 100%;
  border: 1px solid var(--ghf-border); border-radius: var(--ghf-radius-pill);
  background: var(--ghf-sunken); overflow: hidden;
  transition: border-color .1s;
}
@media (hover: hover) {
  .ghf-preset-chip-item:hover { border-color: var(--ghf-accent); }
}
.ghf-preset-apply-btn {
  display: inline-block; min-width: 0; max-width: 240px;
  height: 28px; padding: 0 9px;
  border: 0; background: transparent; color: var(--ghf-fg);
  font: inherit; font-size: 12px; font-weight: 500;
  cursor: pointer; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
@media (hover: hover) {
  .ghf-preset-apply-btn:hover { color: var(--ghf-accent); }
}
.ghf-preset-run-btn {
  display: inline-flex; align-items: center; justify-content: center;
  width: 26px; height: 28px; border: 0; border-left: 1px solid var(--ghf-border);
  background: transparent; color: var(--ghf-muted); cursor: pointer;
}
.ghf-preset-del-btn {
  display: inline-flex; align-items: center; justify-content: center;
  padding: 0 7px; height: 28px;
  border: 0; border-left: 1px solid var(--ghf-border);
  background: transparent; color: var(--ghf-muted); cursor: pointer;
}
@media (hover: hover) {
  .ghf-preset-run-btn:hover { color: var(--ghf-accent); background: var(--ghf-accent-subtle); }
  .ghf-preset-del-btn:hover { color: var(--ghf-danger); background: var(--ghf-danger-subtle); }
}
.ghf-del-confirm { font-size: 9px; font-weight: 700; color: var(--ghf-danger); text-transform: uppercase; }
.ghf-preset-save-row { display: flex; gap: 8px; align-items: center; }
/* --------------------------- footer & query ------------------------------ */

.ghf-foot {
  flex: 0 0 auto;
  display: flex; flex-direction: column; gap: 8px;
  padding: 12px 16px;
  border-top: 1px solid var(--ghf-border);
  background: var(--ghf-card);
}
/* ------------------------------- actions -------------------------------- */

.ghf-actions { display: grid; grid-template-columns: 96px 1fr; gap: 8px; }
.ghf-btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 5px;
  height: 32px; padding: 0 12px;
  border: 1px solid var(--ghf-border); border-radius: var(--ghf-radius-sm);
  background: var(--ghf-btn-bg); color: var(--ghf-fg);
  font: inherit; font-size: 13px; font-weight: 500;
  cursor: pointer; transition: background .1s, border-color .1s;
}
@media (hover: hover) {
  .ghf-btn:hover { background: var(--ghf-btn-hover); }
}
.ghf-btn-primary {
  border-color: var(--ghf-primary); background: var(--ghf-primary);
  color: var(--ghf-primary-fg); font-weight: 600;
}
@media (hover: hover) {
  .ghf-btn-primary:hover { border-color: var(--ghf-primary-hover); background: var(--ghf-primary-hover); }
}
.ghf-btn:disabled { opacity: 0.5; cursor: not-allowed; }

/* Focus rings for every interactive control, not just inputs. */
:focus-visible {
  outline: 2px solid var(--ghf-focus, var(--focus-outlineColor, #1f6feb));
  outline-offset: 2px;
}
.ghf-input:focus-visible, dialog:focus-visible { outline: none; }

/* ------------------------------- selects -------------------------------- */

.ghf-select {
  height: 30px; padding: 0 6px;
  border: 1px solid var(--ghf-control-border); border-radius: var(--ghf-radius-sm);
  background: var(--ghf-btn-bg); color: var(--ghf-fg);
  font: inherit; font-size: 12px; cursor: pointer;
}
.ghf-pair { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }

/* -------------------------------- footer extras -------------------------- */

.ghf-saved { margin: 6px 0 0; color: var(--fgColor-success, #3fb950); font-size: 12px; }
.ghf-warning {
  margin: 0; padding: 6px 8px;
  border: 1px solid var(--borderColor-attention-muted, rgba(187, 128, 9, 0.4)); border-radius: var(--ghf-radius-sm);
  background: var(--bgColor-attention-muted, rgba(187, 128, 9, 0.15)); color: var(--ghf-fg);
  font-size: 12px; line-height: 17px;
}
.ghf-tape-box {
  display: flex; align-items: flex-start; gap: 6px;
  padding: 4px 4px 4px 8px;
  border: 1px solid var(--ghf-border); border-radius: var(--ghf-radius-sm);
  background: var(--ghf-sunken);
}
.ghf-tape-chips {
  flex: 1; min-width: 0;
  display: flex; flex-wrap: wrap; align-items: center; gap: 4px;
  min-height: 28px; max-height: 76px; overflow-y: auto; scrollbar-width: thin;
}
.ghf-tape-chip {
  display: inline-flex; align-items: center; gap: 4px; max-width: 100%;
  min-height: 20px; padding: 0 3px 0 6px; overflow-wrap: anywhere;
  border: 1px solid var(--ghf-border); border-radius: var(--ghf-radius-sm);
  background: var(--ghf-card); color: var(--ghf-fg);
  font-family: var(--ghf-mono); font-size: 11px;
}
.ghf-tape-chip-x {
  display: inline-flex; align-items: center; justify-content: center;
  width: 16px; height: 16px; flex-shrink: 0; padding: 0;
  border: 0; border-radius: 50%;
  background: transparent; color: var(--ghf-muted); cursor: pointer;
}
@media (hover: hover) {
  .ghf-tape-chip-x:hover { background: var(--ghf-danger-subtle); color: var(--ghf-danger); }
}
.ghf-tape-empty { color: var(--ghf-muted); font-size: 12px; }
.ghf-tape-hide { display: flex; align-items: center; gap: 5px; color: var(--ghf-muted); font-size: 11px; }
.ghf-tape-hide b { color: var(--ghf-fg); font-weight: 600; }
.ghf-btn:disabled, .ghf-icon-btn:disabled, .ghf-preset-run-btn:disabled { opacity: 0.5; cursor: not-allowed; }

/* -------------------------------- dock ----------------------------------- */

.ghf-dock {
  position: fixed; z-index: 100;
  right: calc(16px + env(safe-area-inset-right, 0px));
  bottom: calc(16px + env(safe-area-inset-bottom, 0px));
  display: flex; align-items: center; gap: 8px;
  color: var(--ghf-fg); font-size: 13px; line-height: 20px;
}
.ghf-notice, .ghf-fab {
  border: 1px solid var(--ghf-border); border-radius: var(--ghf-radius-pill);
  background: var(--ghf-btn-bg); color: var(--ghf-fg);
  box-shadow: var(--shadow-resting-medium, 0 3px 6px rgba(1, 4, 9, 0.3));
}
.ghf-notice { display: flex; align-items: center; gap: 8px; padding: 6px 12px; }
.ghf-link {
  padding: 0; border: 0; background: none; color: var(--ghf-accent);
  font: inherit; font-weight: 600; cursor: pointer;
}
.ghf-fab {
  position: relative; display: inline-flex; align-items: center; justify-content: center;
  width: 40px; height: 40px; padding: 0; cursor: pointer;
  color: var(--ghf-accent); transition: transform .12s, border-color .12s;
}
.ghf-fab-badge {
  position: absolute; top: -5px; right: -5px;
  min-width: 17px; height: 17px; padding: 0 4px;
  border-radius: var(--ghf-radius-pill);
  background: var(--bgColor-accent-emphasis, #1f6feb); color: #ffffff;
  font-size: 10px; font-weight: 700; line-height: 17px;
}
@media (hover: hover) {
  .ghf-fab:hover { transform: translateY(-2px); border-color: var(--ghf-accent); }
}

.ghf-sr-only {
  position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px;
  overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0;
}

/* Overrides last: same specificity as the base rules, so order decides. */
@media (max-width: 767px) {
  dialog {
    top: auto; bottom: 0; left: 0; right: 0;
    width: 100%; max-width: 100vw;
    height: 85dvh; max-height: 88dvh;
    margin: 0;
    border-left: none; border-top: 1px solid var(--ghf-border);
    border-radius: 16px 16px 0 0;
    box-shadow: 0 -8px 32px rgba(1, 4, 9, 0.28);
    transform: translateY(100%);
    opacity: 0;
  }
  dialog[open] { transform: translateY(0); opacity: 1; }
  @starting-style { dialog[open] { transform: translateY(100%); opacity: 0; } }

  .ghf-drag-handle {
    display: block;
    width: 36px; height: 4px;
    margin: 2px auto 6px;
    border-radius: 999px;
    background: var(--ghf-border);
  }

  /* 16px stops iOS Safari from zooming the viewport on focus. */
  .ghf-input,
  .ghf-date,
  .ghf-select {
    font-size: 16px;
  }

  .ghf-head { padding: 6px 16px 8px; }
  .ghf-body {
    padding-left: max(16px, env(safe-area-inset-left, 0px));
    padding-right: max(16px, env(safe-area-inset-right, 0px));
  }
  .ghf-foot {
    padding-left: max(16px, env(safe-area-inset-left, 0px));
    padding-right: max(16px, env(safe-area-inset-right, 0px));
    padding-bottom: calc(12px + env(safe-area-inset-bottom, 0px));
  }
}

/* Coarse pointers (tablets and touch laptops) get real touch targets regardless of width. */
@media (pointer: coarse) {
  .ghf-input,
  .ghf-date,
  .ghf-select { height: 36px; }
  .ghf-clear-btn { width: 30px; height: 30px; }
  .ghf-icon-btn { width: 36px; height: 36px; }
  .ghf-chip { height: 30px; padding: 0 11px; font-size: 12px; }
  .ghf-mini-chip { height: 28px; padding: 0 8px; font-size: 11.5px; }
  .ghf-btn { height: 38px; font-size: 13.5px; }
  .ghf-preset-chip-item,
  .ghf-preset-apply-btn,
  .ghf-preset-run-btn,
  .ghf-preset-del-btn { height: 36px; }
  .ghf-preset-run-btn { width: 34px; }
  .ghf-preset-del-btn { width: 30px; padding: 0 7px; }
  .ghf-slider { height: 38px; margin: 0 10px; }
  .ghf-slider-track { top: 16px; height: 6px; }
  .ghf-slider-thumb {
    top: 6px; width: 20px; height: 20px; margin-left: -10px;
  }
  .ghf-slider-thumb::before {
    content: '';
    position: absolute;
    top: -12px; left: -12px; right: -12px; bottom: -12px;
    border-radius: 50%;
  }
  .ghf-tape-chip { min-height: 26px; }
  .ghf-tape-chip-x { width: 22px; height: 22px; }
  .ghf-fab { width: 46px; height: 46px; }
}

@media (forced-colors: active) {
  dialog, .ghf-card, .ghf-input-wrap, .ghf-tape-box { border-color: CanvasText; }
  .ghf-btn, .ghf-chip, .ghf-mini-chip, .ghf-fab { border-color: ButtonText; }
}
@media print { :host { display: none; } }
@media (prefers-reduced-motion: reduce) {
  *, dialog::backdrop { transition-duration: 0.01ms !important; }
}
`;

/** The only rules that have to reach GitHub's own page. */
export const PAGE_CSS = `
[${HIDDEN_ATTR}] { display: none !important; }
html[${OPEN_ATTR}] { overflow: hidden; }
`;
