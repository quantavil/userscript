import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';

const dependencies = vi.hoisted(() => ({
  warm: vi.fn(),
  buildUI: vi.fn(),
  updateDisplay: vi.fn(),
  controllerInit: vi.fn(),
  controller: {} as Record<string, unknown>,
  site: { id: 'lichess' },
  state: {
    hackEnabled: 0,
    statusInfo: 'Bot disabled',
    onUpdateDisplay: undefined as ((playingAs: number) => void) | undefined,
  },
}));

vi.mock('../../../src/app/controller.js', () => ({
  controller: Object.assign(dependencies.controller, { init: dependencies.controllerInit }),
}));
vi.mock('../../../src/engine/service.js', () => ({ warmEngine: dependencies.warm }));
vi.mock('../../../src/app/state.js', () => ({ BotState: dependencies.state }));
vi.mock('../../../src/sites/registry.js', () => ({
  getSite: () => dependencies.site,
}));
vi.mock('../../../src/ui/mount.js', () => ({
  buildUI: dependencies.buildUI,
  ui: { updateDisplay: dependencies.updateDisplay },
}));

describe('userscript startup', () => {
  beforeEach(() => {
    vi.resetModules();
    dependencies.warm.mockReset().mockResolvedValue(undefined);
    dependencies.buildUI.mockReset().mockResolvedValue(undefined);
    dependencies.updateDisplay.mockReset();
    dependencies.controllerInit.mockReset();
    Object.assign(dependencies.state, {
      hackEnabled: 0,
      statusInfo: 'Bot disabled',
      onUpdateDisplay: undefined,
    });
  });

  it('mounts on the Lichess lobby, prewarms the engine, and never waits for a Chess.com board selector', async () => {
    await import('../../../src/main.js');

    await vi.waitFor(() => expect(dependencies.warm).toHaveBeenCalledOnce());
    expect(dependencies.buildUI).toHaveBeenCalledBefore(dependencies.warm);
    expect(dependencies.buildUI).toHaveBeenCalledWith(expect.any(Object));
    expect(dependencies.state.hackEnabled).toBe(0);
    await vi.waitFor(() => expect(dependencies.state.statusInfo).toBe('Ready'));
    await vi.waitFor(() => expect(dependencies.controllerInit).toHaveBeenCalledOnce());
  });

  it('waits for the document body when the userscript starts at document-start', async () => {
    let ready: (() => void) | undefined;
    vi.stubGlobal('document', {
      body: null,
      readyState: 'loading',
      addEventListener: (_event: string, callback: () => void) => {
        ready = callback;
      },
    });

    await import('../../../src/main.js');
    expect(dependencies.buildUI).not.toHaveBeenCalled();
    expect(dependencies.warm).not.toHaveBeenCalled();

    ready?.();
    await vi.waitFor(() => expect(dependencies.buildUI).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(dependencies.warm).toHaveBeenCalledOnce());
  });
});

describe('audit regressions', () => {
  it('ignores play hotkeys typed while a bot panel control has focus', async () => {
    vi.resetModules();
    vi.unstubAllGlobals();
    const playMove = vi.fn();
    let keydown: ((event: unknown) => void) | undefined;
    class FakeElement {
      closest() {
        return null;
      }
    }
    vi.stubGlobal('Element', FakeElement);
    vi.stubGlobal('Node', FakeElement);
    vi.stubGlobal('window', {
      addEventListener: (type: string, listener: (event: unknown) => void) => {
        if (type === 'keydown') keydown = listener;
      },
    });
    dependencies.warm.mockReset().mockResolvedValue(undefined);
    dependencies.buildUI.mockReset().mockResolvedValue(undefined);
    Object.assign(dependencies.controller, { playSuggestedMove: playMove });
    Object.assign(dependencies.state, { hackEnabled: 1, autoMove: false });
    await import('../../../src/main.js');
    await vi.waitFor(() => expect(keydown).toBeDefined());
    const { markBotNode } = await import('../../../src/board/ownership.js');
    const panelHost = new FakeElement();
    markBotNode(panelHost as unknown as Node);
    const press = (target: unknown) => keydown?.({ target, code: 'Space', key: ' ', preventDefault: vi.fn() });

    press(panelHost);
    expect(playMove).not.toHaveBeenCalled();
    press(new FakeElement());
    expect(playMove).toHaveBeenCalledOnce();
    vi.unstubAllGlobals();
  });
});
