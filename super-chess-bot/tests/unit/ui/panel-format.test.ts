import { describe, expect, it } from 'vite-plus/test';
import { BotState } from '../../../src/app/state.js';
import { uciSequenceToSan } from '../../../src/chess/notation.js';
import { gameReportSignal, resetGameReport } from '../../../src/game/report/analyzer.js';
import { REPORT_DEPTH_MAX, REPORT_DEPTH_MIN } from '../../../src/settings/schema.js';
import { EvalTrendGraph, formatTrendValue } from '../../../src/ui/components/eval-trend-graph.js';
import { atDepthLimit, GameReportPanel, stepReportDepth } from '../../../src/ui/components/game-report-panel.js';
import { getHostPosition, registerHostLayout, setHostHidden, setHostPosition } from '../../../src/ui/host-layout.js';
import { clampedPanelPosition, updatePanelSetting } from '../../../src/ui/panel.js';
import {
  getStatusTone,
  isErrorStatus,
  isRoutineStatus,
  isWorkingStatus,
  setupProblem,
} from '../../../src/ui/status.js';

describe('eval trend headline', () => {
  it('never renders a signed zero', () => {
    // `(-0.04).toFixed(1)` is "-0.0", which reads as a rendering bug rather than an even score.
    expect(formatTrendValue(-0.04)).toBe('0.0');
    expect(formatTrendValue(-0.001)).toBe('0.0');
    expect(formatTrendValue(0)).toBe('0.0');
  });

  it('keeps the sign for a real value in either direction', () => {
    expect(formatTrendValue(0.5)).toBe('+0.5');
    expect(formatTrendValue(-0.7)).toBe('-0.7');
    expect(formatTrendValue(1.25)).toBe('+1.3');
  });
});

describe('report depth stepper bounds', () => {
  it('moves one step inside the range', () => {
    expect(stepReportDepth(18, 1)).toBe(19);
    expect(stepReportDepth(18, -1)).toBe(17);
  });

  it('never offers a value the settings schema would reject', () => {
    expect(stepReportDepth(REPORT_DEPTH_MAX, 1)).toBe(REPORT_DEPTH_MAX);
    expect(stepReportDepth(REPORT_DEPTH_MIN, -1)).toBe(REPORT_DEPTH_MIN);
    expect(stepReportDepth(99, 1)).toBe(REPORT_DEPTH_MAX);
    expect(stepReportDepth(-5, -1)).toBe(REPORT_DEPTH_MIN);
  });

  it('reports which direction is unavailable', () => {
    expect(atDepthLimit(REPORT_DEPTH_MIN, -1)).toBe(true);
    expect(atDepthLimit(REPORT_DEPTH_MIN, 1)).toBe(false);
    expect(atDepthLimit(REPORT_DEPTH_MAX, 1)).toBe(true);
    expect(atDepthLimit(REPORT_DEPTH_MAX, -1)).toBe(false);
    expect(atDepthLimit(18, 1)).toBe(false);
    expect(atDepthLimit(18, -1)).toBe(false);
  });
});

describe('report progress state', () => {
  it('exposes an error string so the panel can offer a retry instead of looking idle', () => {
    resetGameReport();
    expect(gameReportSignal.value.error).toBeNull();

    gameReportSignal.value = {
      running: false,
      done: false,
      analyzed: 0,
      total: 40,
      report: null,
      error: 'Report analysis failed: engine down',
    };

    expect(gameReportSignal.value.error).toContain('engine down');
    // The state is not "done", so the action button still offers a regeneration.
    expect(gameReportSignal.value.done).toBe(false);
    resetGameReport();
    expect(gameReportSignal.value.error).toBeNull();
  });
});

describe('eval trend graph label', () => {
  it('labels subtitle as turns rather than plies', () => {
    const vnode = EvalTrendGraph({ history: [0.2, 0.4] });
    expect(JSON.stringify(vnode)).toContain('" turns"');
    expect(JSON.stringify(vnode)).not.toContain('plies');
  });

  it('renders cleanly from the very first evaluated turn instead of staying hidden', () => {
    const single = EvalTrendGraph({ history: [0.6] });
    expect(single).not.toBeNull();
    expect(JSON.stringify(single)).toContain('" turn"');
    expect(JSON.stringify(single)).toContain('+0.6');
  });
});

describe('PV UCI sequence to SAN formatting', () => {
  const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  const AFTER_E4_FEN = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';

  it('formats full PV UCI sequences into SAN with move numbers when White starts', () => {
    expect(uciSequenceToSan(START_FEN, 'e2e4 e7e5 g1f3 b8c6')).toBe('1. e4 e5 2. Nf3 Nc6');
  });

  it('formats full PV UCI sequences into SAN with move numbers when Black starts', () => {
    expect(uciSequenceToSan(AFTER_E4_FEN, 'e7e5 g1f3 b8c6')).toBe('1... e5 2. Nf3 Nc6');
  });

  it('handles invalid or empty or hyphen sequences gracefully', () => {
    expect(uciSequenceToSan(START_FEN, '-')).toBe('-');
    expect(uciSequenceToSan(START_FEN, '')).toBe('');
    expect(uciSequenceToSan('not a fen', 'e2e4 e7e5')).toBe('e2e4 e7e5');
  });
});

describe('settings actions', () => {
  it('updates gameReport setting in BotState and storage', () => {
    updatePanelSetting('gameReport', false);
    expect(BotState.gameReport).toBe(false);

    updatePanelSetting('gameReport', true);
    expect(BotState.gameReport).toBe(true);
  });

  it('updates premove setting in BotState and storage', () => {
    updatePanelSetting('premove', false);
    expect(BotState.premove).toBe(false);

    updatePanelSetting('premove', true);
    expect(BotState.premove).toBe(true);
  });

  it('updates reportEngine setting cleanly without triggering live search refresh', () => {
    let refreshed = false;
    BotState.engine = 'stockfish';
    updatePanelSetting('reportEngine', 'julia', {
      refreshSettings: () => {
        refreshed = true;
      },
    });
    expect(BotState.reportEngine).toBe('julia');
    expect(BotState.engine).toBe('stockfish');
    expect(refreshed).toBe(false);
  });
});

describe('game report header engine switcher', () => {
  it('renders Stockfish 19, Julia 1.1 report engine toggles, and optional interactive review button', () => {
    const vnode = GameReportPanel({
      reportDepth: 18,
      reportEngine: 'julia',
      onDepthChange: () => {},
      onGenerate: () => {},
      onCancel: () => {},
      onOpenExternal: () => {},
      canGenerate: true,
    });
    const json = JSON.stringify(vnode);
    expect(json).toContain('SF 19');
    expect(json).toContain('Julia 1.1');
    expect(json).toContain('Open interactive review');
    expect(json).toContain('"aria-pressed":true');
  });
});

describe('status classification and tone mapping', () => {
  it('identifies routine, error, and working statuses correctly', () => {
    expect(isRoutineStatus('Ready · D10 · 42 ms · Julia')).toBe(true);
    expect(isRoutineStatus('Ready')).toBe(true);
    expect(isRoutineStatus('Preparing Julia...')).toBe(true);
    expect(isRoutineStatus('Loading Julia...')).toBe(true);
    expect(isWorkingStatus('Preparing Julia...')).toBe(true);
    expect(isWorkingStatus('Loading Julia...')).toBe(true);
    expect(isRoutineStatus('Stockfish worker crashed')).toBe(false);
    expect(isErrorStatus('Stockfish worker crashed')).toBe(true);
    expect(isErrorStatus('Engine returned no legal move')).toBe(true);
    expect(isWorkingStatus('Analyzing position...')).toBe(true);
    expect(setupProblem('Chess.com controller not captured')).toBe(true);
    expect(setupProblem('Ready')).toBe(false);
  });

  it('determines structured status tones accurately', () => {
    expect(getStatusTone('Stockfish worker crashed', true)).toBe('error');
    expect(getStatusTone('Analyzing move', true)).toBe('working');
    expect(getStatusTone('Ready', true)).toBe('ready');
    expect(getStatusTone('Ready', false)).toBe('idle');
  });

  it('never derives a panel position from a hidden or docked host', () => {
    const viewport = { width: 1000, height: 800 };
    // Ghost Mode hides the host, so its rect collapses to zero: no placement, so the
    // saved position cannot be overwritten with clamped corner coordinates.
    expect(clampedPanelPosition({ left: 0, top: 0, width: 0, height: 0 }, viewport, false)).toBeNull();
    expect(clampedPanelPosition({ left: 100, top: 100, width: 300, height: 200 }, viewport, true)).toBeNull();
    // A visible off-screen panel is clamped back inside the viewport.
    expect(clampedPanelPosition({ left: 5000, top: -50, width: 300, height: 200 }, viewport, false)).toEqual({
      left: 692,
      top: 8,
    });
  });

  it('tracks panel layout and ghost visibility inside closed shadow styles without mutating host attributes', () => {
    const hostStyle: Record<string, string> = {};
    const host = { style: hostStyle } as unknown as HTMLElement;
    const styleEl = { textContent: '' } as unknown as HTMLStyleElement;

    registerHostLayout(host, styleEl, { top: '20px', left: '', hidden: false });
    expect(styleEl.textContent).toBe(':host { top: 20px; right: 20px; }');
    expect(hostStyle).toEqual({});

    setHostPosition(host, '48px', '64px');
    expect(styleEl.textContent).toBe(':host { top: 64px; right: auto; left: 48px; }');
    expect(getHostPosition(host)).toEqual({ top: '64px', left: '48px' });
    expect(hostStyle).toEqual({});

    setHostHidden(host, true);
    expect(styleEl.textContent).toContain('display: none;');
    setHostHidden(host, false);
    expect(styleEl.textContent).not.toContain('display: none;');
    expect(hostStyle).toEqual({});
  });
});
