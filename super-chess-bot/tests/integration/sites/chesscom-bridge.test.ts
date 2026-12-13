import { describe, expect, it, vi } from 'vite-plus/test';
import { installChesscomControllerBridge } from '../../../src/sites/chesscom/bridge.js';

function boardPrototype() {
  return {
    init(this: { game?: unknown }, ..._args: unknown[]) {
      return this.game;
    },
    createGame(this: { game?: unknown }, ..._args: unknown[]) {
      this.game = { marker: 'created-controller' };
    },
  };
}

function makePage({
  constructorPrototype = boardPrototype(),
  boards = [],
}: {
  constructorPrototype?: object;
  boards?: { game?: unknown }[];
} = {}) {
  const defineMock = vi.fn();
  const registry = {
    define: defineMock,
    get: (name: string) => (name === 'wc-chess-board' ? { prototype: constructorPrototype } : undefined),
  };
  const page = {
    customElements: registry,
    document: { querySelectorAll: () => boards },
  } as unknown as Window & { customElements: CustomElementRegistry };
  return { page, defineMock };
}

describe('Chess.com board controller bridge', () => {
  it('captures the controller returned by the board init method', () => {
    const controller = { marker: 'init-controller' };
    const proto = boardPrototype();
    const { page } = makePage({ constructorPrototype: proto });
    const captured = vi.fn();

    expect(installChesscomControllerBridge(page, captured)).toBe(true);
    const owner = { game: controller };
    const result = (proto as { init: (this: { game?: unknown }) => unknown }).init.call(owner);

    expect(result).toBe(controller);
    // The owning board element travels with the capture so the adapter can scope
    // the controller to its board.
    expect(captured).toHaveBeenCalledWith(controller, owner);
  });

  it('captures the game installed by createGame', () => {
    const proto = boardPrototype();
    const { page } = makePage({ constructorPrototype: proto });
    const captured = vi.fn();

    installChesscomControllerBridge(page, captured);
    const owner: { game?: unknown } = {};
    (proto as { createGame: (this: { game?: unknown }) => void }).createGame.call(owner);

    expect(captured).toHaveBeenCalledWith({ marker: 'created-controller' }, owner);
  });

  it('intercepts later wc-chess-board definitions', () => {
    const { page, defineMock } = makePage({ constructorPrototype: {} });
    const captured = vi.fn();

    installChesscomControllerBridge(page, captured);
    const lateProto = boardPrototype();
    const lateConstructor = { prototype: lateProto };
    page.customElements.define('wc-chess-board', lateConstructor as unknown as CustomElementConstructor);

    const controller = { marker: 'late-controller' };
    const owner = { game: controller };
    (lateProto as { init: (this: { game?: unknown }) => unknown }).init.call(owner);

    expect(defineMock).toHaveBeenCalledOnce();
    expect(captured).toHaveBeenCalledWith(controller, owner);
  });

  it('leaves other custom element definitions alone', () => {
    const { page } = makePage();
    const captured = vi.fn();

    installChesscomControllerBridge(page, captured);
    const otherProto = boardPrototype();
    page.customElements.define('other-element', {
      prototype: otherProto,
    } as unknown as CustomElementConstructor);
    (otherProto as { init: (this: { game?: unknown }) => unknown }).init.call({
      game: { marker: 'other' },
    });

    expect(captured).not.toHaveBeenCalled();
  });

  it('sweeps an already-hydrated board on late installs', () => {
    const controller = { marker: 'hydrated-controller', getFEN: () => 'fen' };
    const board = { game: controller };
    const { page } = makePage({ boards: [board] });
    const captured = vi.fn();

    expect(installChesscomControllerBridge(page, captured)).toBe(true);

    expect(captured).toHaveBeenCalledWith(controller, board);
  });

  it('cloaks wrapped define and prototype methods as native code', () => {
    const proto = boardPrototype();
    const { page } = makePage({ constructorPrototype: proto });
    installChesscomControllerBridge(page, vi.fn());

    expect(Function.prototype.toString.call(page.customElements.define)).toContain('[native code]');
    expect(Function.prototype.toString.call((proto as { init: () => unknown }).init)).toContain('[native code]');
    expect(Function.prototype.toString.call((proto as { createGame: () => unknown }).createGame)).toContain(
      '[native code]',
    );
  });
});
