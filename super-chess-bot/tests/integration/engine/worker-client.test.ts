import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { createJuliaWorkerSource } from '../../../src/engine/julia-worker.js';
import { UciClient, type UciWorkerLike } from '../../../src/engine/uci-client.js';

const NativeURL = URL;

class BrowserWorker {
  static workers: BrowserWorker[] = [];
  static peak = 0;
  onmessage: ((event: MessageEvent<string>) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  terminated = false;
  commands: string[] = [];
  constructor() {
    BrowserWorker.workers.push(this);
    BrowserWorker.peak = Math.max(BrowserWorker.peak, BrowserWorker.workers.filter((w) => !w.terminated).length);
  }
  postMessage(command: string) {
    this.commands.push(command);
    if (command === 'uci') queueMicrotask(() => this.onmessage?.({ data: 'uciok' } as MessageEvent<string>));
    if (command === 'isready') queueMicrotask(() => this.onmessage?.({ data: 'readyok' } as MessageEvent<string>));
    if (command.startsWith('go '))
      queueMicrotask(() => this.onmessage?.({ data: 'bestmove e2e4' } as MessageEvent<string>));
  }
  terminate() {
    this.terminated = true;
  }
}

async function setup() {
  vi.resetModules();
  BrowserWorker.workers = [];
  BrowserWorker.peak = 0;
  vi.stubGlobal('Worker', BrowserWorker);
  class ResourceURL extends NativeURL {
    static override createObjectURL = () => 'blob:resource';
    static override revokeObjectURL = vi.fn();
  }
  vi.stubGlobal('URL', ResourceURL);
  vi.stubGlobal('GM_getResourceText', () => '/* source */');
  vi.stubGlobal('GM_getResourceURL', () => 'data:application/wasm;base64,AA==');
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) }));
  return (await import('../../../src/engine/worker-client.js')).engineWorker;
}

/** Each owned worker holds exactly two object URLs: the worker script and its WASM payload. */
const OBJECT_URLS_PER_WORKER = 2;

afterEach(() => vi.unstubAllGlobals());

describe('single engine ownership', () => {
  it('terminates replaced workers and releases their resource URLs across Chess960 switches', async () => {
    const engine = await setup();
    await engine.warm();
    // warm + three switches means four owned workers were created and three were replaced.
    const created = 4;
    await engine.ensureEngine(true);
    await engine.ensureEngine(false);
    await engine.ensureEngine(true);
    expect(BrowserWorker.workers.filter((worker) => !worker.terminated)).toHaveLength(1);
    expect(BrowserWorker.peak).toBe(1);
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes((created - 1) * OBJECT_URLS_PER_WORKER);
  });
  it('skips a ponder whose Chess960 mode does not match the owned worker', async () => {
    const engine = await setup();
    await engine.warm();
    const startFen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
    // The owned worker is orthodox here: a Chess960 ponder would emit king-takes-rook
    // castling UCI the caller cannot use, so it must not start at all.
    expect(engine.ponder(startFen, 10, undefined, 'chess960')).toBe(false);
    expect(BrowserWorker.workers[0]?.commands.some((command) => command.startsWith('go ponder'))).toBe(false);
    expect(engine.ponder(startFen, 10)).toBe(true);
  });
  it('rejects a superseded initialization and prevents its late fetch from creating a worker', async () => {
    const engine = await setup();
    let release!: (response: Response) => void;
    let markBodyRead!: () => void;
    const bodyRead = new Promise<void>((resolve) => {
      markBodyRead = resolve;
    });
    vi.mocked(fetch).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = resolve;
        }) as Promise<Response>,
    );
    const old = engine.warm();
    const rejected = expect(old).rejects.toThrow(/disposed/);
    // Wait for the first worker to exist before forcing a replacement.
    await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    await engine.ensureEngine(true);
    await rejected;

    // The superseded setup resolves only now, after its abort signal is already set. Resolving
    // the body read is the observable point at which the aborted continuation resumes.
    release(
      Object.assign(new Response(new ArrayBuffer(8)), {
        arrayBuffer: async () => {
          markBodyRead();
          return new ArrayBuffer(8);
        },
      }),
    );
    await bodyRead;
    await Promise.resolve();

    expect(BrowserWorker.workers).toHaveLength(1);
    expect(BrowserWorker.peak).toBe(1);
    // The late result must not adopt the replacement either.
    expect(BrowserWorker.workers[0]?.terminated).toBe(false);
  });
  it('rejects stale callers instead of analyzing on a replacement engine', async () => {
    const engine = await setup();
    const old = engine.ensureEngine(true);
    const rejected = expect(old).rejects.toThrow(/disposed|replaced/);
    await engine.ensureEngine(false);
    await rejected;
  });
});

describe('canonical variant engine selection', () => {
  const fen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

  it('normalizes standard aliases without modifying engine options', async () => {
    const engine = await setup();

    await engine.analyze(fen, 10, 50, undefined, undefined, 0, 'fromPosition');
    expect(BrowserWorker.workers[0]?.commands).toContain('setoption name UCI_Chess960 value false');
    expect(BrowserWorker.workers[0]?.commands).not.toContain('setoption name UCI_Variant');
  });

  it('recreates one owned worker as Chess960 changes and returns to standard', async () => {
    const engine = await setup();

    await engine.analyze(fen, 10, 50, undefined, undefined, 0, 'standard');
    const standardWorker = BrowserWorker.workers[0];
    expect(standardWorker?.commands).toContain('setoption name UCI_Chess960 value false');

    await engine.analyze(fen, 10, 50, undefined, undefined, 0, 'chess960');
    const chess960Worker = BrowserWorker.workers[1];
    expect(standardWorker?.terminated).toBe(true);
    expect(chess960Worker?.commands).toContain('setoption name UCI_Chess960 value true');

    await engine.analyze(fen, 10, 50, undefined, undefined, 0, 'standard');
    const resumedStandardWorker = BrowserWorker.workers[2];
    expect(chess960Worker?.terminated).toBe(true);
    expect(resumedStandardWorker?.commands).toContain('setoption name UCI_Chess960 value false');
    expect(BrowserWorker.workers.filter((worker) => !worker.terminated)).toHaveLength(1);
    expect(BrowserWorker.peak).toBe(1);
  });

  it('rejects unsupported variants before creating or switching workers', async () => {
    const engine = await setup();

    await expect(engine.analyze(fen, 10, 50, undefined, undefined, 0, 'antichess')).rejects.toThrow(/unknown variant/i);
    expect(BrowserWorker.workers).toHaveLength(0);

    await engine.analyze(fen, 10, 50, undefined, undefined, 0, 'standard');
    const standardWorker = BrowserWorker.workers[0];
    await expect(engine.analyze(fen, 10, 50, undefined, undefined, 0, 'crazyhouse')).rejects.toThrow(
      /unknown variant/i,
    );
    expect(BrowserWorker.workers).toHaveLength(1);
    expect(BrowserWorker.workers[0]).toBe(standardWorker);
    expect(standardWorker?.terminated).toBe(false);
  });

  it('switches cleanly between Stockfish and Julia workers and revokes replaced URLs', async () => {
    const engine = await setup();
    const { settingsModel } = await import('../../../src/settings/model.js');
    const getResourceUrl = vi.fn((name: string) => `data:application/wasm;base64,${name}`);
    vi.stubGlobal('GM_getResourceURL', getResourceUrl);

    await engine.analyze(fen, 10, 50, undefined, undefined, 0, 'standard');
    const sfWorker = BrowserWorker.workers[0];
    expect(getResourceUrl).toHaveBeenLastCalledWith('stockfish.wasm');

    settingsModel.engine = 'julia';
    await engine.analyze(fen, 10, 50, undefined, undefined, 0, 'standard');
    const juliaWorker = BrowserWorker.workers[1];
    expect(sfWorker?.terminated).toBe(true);
    expect(juliaWorker?.terminated).toBe(false);
    expect(getResourceUrl).toHaveBeenLastCalledWith('julia.wasm');
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(OBJECT_URLS_PER_WORKER);

    settingsModel.engine = 'stockfish';
    await engine.warm();
    expect(juliaWorker?.terminated).toBe(true);
    expect(getResourceUrl).toHaveBeenLastCalledWith('stockfish.wasm');
    expect(BrowserWorker.workers.filter((worker) => !worker.terminated)).toHaveLength(1);
    expect(BrowserWorker.peak).toBe(1);
  });
});

describe('Julia WASM worker integration', () => {
  it('runs MultiPV=3, searchmoves, Chess960, and cooperative ponder stop through UciClient', async () => {
    const wasmPath = fileURLToPath(new URL('../../../engine/julia.wasm', import.meta.url));
    const wasmBuffer = readFileSync(wasmPath);

    function createNodeJuliaWorker(chess960 = false, onMessage?: (line: string) => void): UciClient {
      const factory = (): UciWorkerLike => {
        const selfObj: {
          location: { hash: string };
          onmessage: ((event: { data: string }) => void) | null;
          postMessage: (data: string) => void;
          close: () => void;
        } = {
          location: { hash: '#blob:julia.wasm' },
          onmessage: null,
          postMessage: (data: string) => {
            onMessage?.(data);
            adapter.onmessage?.({ data } as MessageEvent<string>);
          },
          close: () => {},
        };
        const adapter: UciWorkerLike = {
          onmessage: null,
          onerror: null,
          postMessage(command: string) {
            selfObj.onmessage?.({ data: command });
          },
          terminate() {
            selfObj.close();
          },
        };
        const localFetch = async () =>
          ({
            ok: true,
            status: 200,
            arrayBuffer: async () =>
              wasmBuffer.buffer.slice(wasmBuffer.byteOffset, wasmBuffer.byteOffset + wasmBuffer.byteLength),
          }) as Response;
        const run = new Function('self', 'fetch', createJuliaWorkerSource());
        run(selfObj, localFetch);
        return adapter;
      };
      return new UciClient(factory, { chess960, engineName: 'Julia' });
    }

    let cancelOnDepth6: (() => void) | null = null;
    const stdClient = createNodeJuliaWorker(false, (line) => {
      if (line.startsWith('info depth 6 ')) {
        cancelOnDepth6?.();
      }
    });
    const startFen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
    const multiPvRes = await stdClient.analyze(startFen, 3, 500, undefined, undefined, undefined, 3);
    expect(multiPvRes.success).toBe(true);
    expect(multiPvRes.multiPv).toHaveLength(3);

    const restrictedRes = await stdClient.analyze(
      startFen,
      3,
      500,
      undefined,
      undefined,
      undefined,
      1,
      undefined,
      undefined,
      { searchMoves: ['a2a3', 'h2h3'] },
    );
    expect(restrictedRes.success).toBe(true);
    expect(['a2a3', 'h2h3']).toContain(restrictedRes.bestmove);

    // Cooperative mid-search stop during ponder without killing worker.
    cancelOnDepth6 = () => {
      cancelOnDepth6 = null;
      stdClient.cancelPonder();
    };
    const ponderPromise = stdClient.ponder(startFen, 20);
    expect(ponderPromise).not.toBeNull();
    await expect(ponderPromise).rejects.toThrow(/aborted/i);
    // Worker stays reusable after cooperative stop.
    const postStopRes = await stdClient.analyze(startFen, 3, 500, undefined, undefined, undefined, 1);
    expect(postStopRes.success).toBe(true);
    stdClient.dispose();

    const frcClient = createNodeJuliaWorker(true);
    const frcRes = await frcClient.analyze(
      'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBB1KR1 w GQkq - 0 1',
      3,
      500,
      undefined,
      undefined,
      undefined,
      3,
    );
    expect(frcRes.success).toBe(true);
    expect(frcRes.multiPv).toHaveLength(3);
    frcClient.dispose();
  });
});
