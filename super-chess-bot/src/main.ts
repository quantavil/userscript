import { controller } from './app/controller.js';
import { BotState } from './app/state.js';
import { isBotOwnedNode } from './board/ownership.js';
import { warmEngine } from './engine/service.js';
import { engineLabel } from './settings/schema.js';
import { flushSettingsOnUnload, Settings } from './settings/storage.js';
import { getSite } from './sites/registry.js';
import { buildUI, ui } from './ui/mount.js';
import { toggleGhostMode } from './ui/panel.js';
import { registerMenuCommands } from './userscript/menu.js';

let scbActive = false;

export function resetActiveStateForTesting(): void {
  scbActive = false;
}

async function init(): Promise<void> {
  if (scbActive) return;
  scbActive = true;
  try {
    BotState.onUpdateDisplay = () => ui.updateDisplay();
    const site = getSite();
    await waitForDocumentBody();
    const actions = {
      setEnabled: (enabled: boolean) => controller.setEnabled(enabled),
      refreshSettings: () => controller.refreshSettings(),
      recover: () => controller.recover(),
      generateReport: () => {
        void controller.generateReport();
      },
      cancelReport: () => controller.cancelReport(),
      playMove: (uci?: string) => {
        void controller.playSuggestedMove?.(uci);
      },
    };
    await buildUI(actions);
    flushSettingsOnUnload();
    registerMenuCommands(actions);
    registerHotkeys(actions);
    controller.init();
    // The unsupported-site status must be settled before any async work starts, or a later
    // warmup resolution would overwrite it and the panel would claim to be ready.
    if (!site) {
      BotState.statusInfo = 'Unsupported site';
      ui.updateDisplay();
      return;
    }
    const initialEngine = BotState.engine;
    const engineName = engineLabel(initialEngine);
    if (!BotState.hackEnabled) {
      BotState.statusInfo = `Preparing ${engineName}...`;
      ui.updateDisplay();
    }
    // Pay the WASM download and compilation cost before the game clock starts.
    void warmEngine().then(
      () => {
        controller.markEngineWarmed?.(initialEngine);
        if (BotState.hackEnabled) return;
        BotState.statusInfo = 'Ready';
        ui.updateDisplay();
      },
      (error: unknown) => {
        if (BotState.hackEnabled) return;
        BotState.statusInfo =
          error instanceof Error ? `${engineName} warmup failed: ${error.message}` : `${engineName} warmup failed`;
        ui.updateDisplay();
      },
    );
  } catch (error) {
    scbActive = false;
    BotState.statusInfo = error instanceof Error ? error.message : 'Initialization failed';
    BotState.recoveryAction = 'retry';
    ui.updateDisplay();
  }
}

function waitForDocumentBody(): Promise<void> {
  if (typeof document === 'undefined' || document.body || document.readyState !== 'loading') return Promise.resolve();
  return new Promise((resolve) => document.addEventListener('DOMContentLoaded', () => resolve(), { once: true }));
}

function registerHotkeys(actions: { refreshSettings: () => void; playMove: (uci?: string) => void }): void {
  if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
  window.addEventListener('keydown', (event) => {
    const target = event.target;
    if (
      target instanceof Element &&
      target.closest('input, textarea, select, button, a, [contenteditable=""], [contenteditable="true"]')
    ) {
      return;
    }
    if (event.ctrlKey || event.metaKey) return;

    const lower = event.key.toLowerCase();
    if (event.altKey && !event.shiftKey) {
      if (lower === 'g') {
        event.preventDefault();
        toggleGhostMode(actions);
      } else if (lower === 'a') {
        event.preventDefault();
        BotState.autoMove = !BotState.autoMove;
        Settings.save();
        actions.refreshSettings();
      }
      return;
    }
    if (event.altKey || event.shiftKey || !BotState.hackEnabled || BotState.autoMove) return;
    // The closed shadow root retargets panel keystrokes to its host, which the selector above cannot match.
    if (target && isBotOwnedNode(target as Node)) return;

    if (event.code === 'Space') {
      event.preventDefault();
      actions.playMove();
    } else if (event.key === '1' || event.key === '2' || event.key === '3') {
      const candidate = BotState.multiPvLines?.[Number(event.key) - 1];
      if (!candidate) return;
      event.preventDefault();
      actions.playMove(candidate.uci);
    }
  });
}

void init();
