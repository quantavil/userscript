import { describe, expect, it, vi } from 'vite-plus/test';
import { installLichessControllerBridge } from '../../../src/sites/lichess/bridge.js';

describe('Lichess round controller bridge', () => {
  it('wraps only the round page initializer and captures its returned controller', async () => {
    const controller = { marker: 'round-controller' };
    const loadEsm = vi.fn(async (name: string, options: { init?: unknown }) => {
      expect(name).toBe('round');
      expect(options.init).toEqual({ game: 'round-init' });
      return controller;
    });
    const loadEsmPage = vi.fn(async () => 'original-loader');
    const roundData = { innerHTML: JSON.stringify({ game: 'round-init' }), remove: vi.fn() };
    const page = {
      document: {
        getElementById: (id: string) => (id === 'g8LJsOfh' ? roundData : null),
      },
    } as unknown as Window & { site?: Record<string, unknown> };
    const captured = vi.fn();

    expect(installLichessControllerBridge(page, captured)).toBe(true);
    page.site = {};
    page.site.asset = Object.freeze({ loadEsm, loadEsmPage, marker: 'preserved' });

    const asset = page.site.asset as {
      loadEsmPage: (name: string, dataId: string) => Promise<unknown>;
      marker: string;
    };
    expect(asset.marker).toBe('preserved');
    await asset.loadEsmPage('round', 'g8LJsOfh');

    expect(loadEsm).toHaveBeenCalledOnce();
    expect(loadEsmPage).not.toHaveBeenCalled();
    expect(roundData.remove).toHaveBeenCalledOnce();
    expect(captured).toHaveBeenCalledWith(controller);
  });

  it('leaves non-round page modules on Lichess original loader', async () => {
    const originalResult = { name: 'analysis' };
    const loadEsm = vi.fn();
    const loadEsmPage = vi.fn(async () => originalResult);
    const page = {
      document: { getElementById: () => null },
    } as unknown as Window & { site?: Record<string, unknown> };
    const captured = vi.fn();

    installLichessControllerBridge(page, captured);
    page.site = {};
    page.site.asset = Object.freeze({ loadEsm, loadEsmPage });

    await expect(
      (page.site.asset as { loadEsmPage: (name: string) => Promise<unknown> }).loadEsmPage('analyse'),
    ).resolves.toBe(originalResult);
    expect(loadEsmPage).toHaveBeenCalledWith('analyse');
    expect(loadEsm).not.toHaveBeenCalled();
    expect(captured).not.toHaveBeenCalled();
  });

  it('captures the controller when Lichess invokes loadEsm directly', async () => {
    const controller = { marker: 'direct-round-controller' };
    const loadEsm = vi.fn(async () => controller);
    const page = {
      document: { getElementById: () => null },
    } as unknown as Window & { site?: Record<string, unknown> };
    const captured = vi.fn();

    installLichessControllerBridge(page, captured);
    page.site = {};
    page.site.asset = Object.freeze({ loadEsm, loadEsmPage: vi.fn() });

    await (page.site.asset as { loadEsm: (name: string, options: unknown) => Promise<unknown> }).loadEsm('round', {
      init: {},
    });
    expect(loadEsm).toHaveBeenCalledOnce();
    expect(captured).toHaveBeenCalledWith(controller);
  });

  it('falls back to original loadEsmPage if init data parsing throws', async () => {
    const originalResult = { fallback: 'round-original' };
    const loadEsm = vi.fn();
    const loadEsmPage = vi.fn(async () => originalResult);
    const brokenData = { innerHTML: '{invalid json', remove: vi.fn() };
    const page = {
      document: {
        getElementById: (id: string) => (id === 'g8LJsOfh' ? brokenData : null),
      },
    } as unknown as Window & { site?: Record<string, unknown> };
    const captured = vi.fn();

    installLichessControllerBridge(page, captured);
    page.site = {};
    page.site.asset = Object.freeze({ loadEsm, loadEsmPage });

    const asset = page.site.asset as { loadEsmPage: (name: string, dataId: string) => Promise<unknown> };
    await expect(asset.loadEsmPage('round', 'g8LJsOfh')).resolves.toBe(originalResult);
    expect(loadEsmPage).toHaveBeenCalledWith('round', 'g8LJsOfh');
    expect(brokenData.remove).not.toHaveBeenCalled();
    expect(captured).not.toHaveBeenCalled();
  });

  it('cloaks wrapped loadEsm and loadEsmPage methods as native code', () => {
    const loadEsm = vi.fn(async () => ({}));
    const loadEsmPage = vi.fn(async () => ({}));
    const page = {
      document: { getElementById: () => null },
    } as unknown as Window & { site?: Record<string, unknown> };

    installLichessControllerBridge(page, vi.fn());
    page.site = {};
    page.site.asset = Object.freeze({ loadEsm, loadEsmPage });

    const asset = page.site.asset as { loadEsm: () => unknown; loadEsmPage: () => unknown };
    expect(Function.prototype.toString.call(asset.loadEsm)).toContain('[native code]');
    expect(Function.prototype.toString.call(asset.loadEsmPage)).toContain('[native code]');
    expect(Object.isFrozen(asset)).toBe(true);
    expect(Object.hasOwn(asset, 'loadEsm')).toBe(true);
    expect(Object.hasOwn(asset, 'loadEsmPage')).toBe(true);
  });
});
