import type { EngineKind, MultiPvLine } from '../chess/types.js';
import { getVariantDefinition } from '../chess/variants.js';
import { settingsModel } from '../settings/model.js';
import { engineLabel } from '../settings/schema.js';
import { createJuliaWorkerSource } from './julia-worker.js';
import {
  type AnalysisResult,
  type PositionHistory,
  type SearchOptions,
  UciClient,
  type UciWorkerLike,
} from './uci-client.js';

class ResourceWorker implements UciWorkerLike {
  constructor(
    private readonly worker: Worker,
    private readonly objectUrls: string[],
  ) {}

  get onmessage(): ((event: MessageEvent<string>) => void) | null {
    return this.worker.onmessage as ((event: MessageEvent<string>) => void) | null;
  }

  set onmessage(handler: ((event: MessageEvent<string>) => void) | null) {
    this.worker.onmessage = handler as ((this: Worker, ev: MessageEvent) => unknown) | null;
  }

  get onerror(): ((event: ErrorEvent) => void) | null {
    return this.worker.onerror;
  }

  set onerror(handler: ((event: ErrorEvent) => void) | null) {
    this.worker.onerror = handler as ((this: AbstractWorker, ev: ErrorEvent) => unknown) | null;
  }

  postMessage(command: string): void {
    this.worker.postMessage(command);
  }

  terminate(): void {
    this.worker.terminate();
    for (const objectUrl of this.objectUrls) URL.revokeObjectURL(objectUrl);
  }
}

async function createResourceWorker(
  label: string,
  resolveJsSource: () => string,
  wasmResourceName: string,
  signal: AbortSignal,
): Promise<UciWorkerLike> {
  if (typeof Worker === 'undefined') {
    throw new Error(`${label} requires browser Web Worker support`);
  }
  if (typeof Blob === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
    throw new Error(`${label} worker resources are unavailable in this browser`);
  }
  if (typeof GM_getResourceURL !== 'function') {
    throw new Error(`${label} resources are missing; check userscript @resource permissions`);
  }

  const source = resolveJsSource();
  const wasmUrl = GM_getResourceURL(wasmResourceName);
  if (typeof source !== 'string' || source.length === 0 || typeof wasmUrl !== 'string' || wasmUrl.length === 0) {
    throw new Error(`${label} JavaScript or WASM resource could not be loaded`);
  }

  let wasmObjectUrl: string | undefined;
  let workerObjectUrl: string | undefined;
  try {
    const response = await fetch(wasmUrl, { signal });
    if (!response.ok) throw new Error(`WASM resource request failed with status ${response.status}`);
    const wasm = await response.arrayBuffer();
    if (signal.aborted) throw new DOMException('Worker setup aborted', 'AbortError');

    wasmObjectUrl = URL.createObjectURL(new Blob([wasm], { type: 'application/wasm' }));
    workerObjectUrl = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
    const workerUrl = `${workerObjectUrl}#${encodeURIComponent(wasmObjectUrl)}`;
    return new ResourceWorker(new Worker(workerUrl), [workerObjectUrl, wasmObjectUrl]);
  } catch (error) {
    if (workerObjectUrl) URL.revokeObjectURL(workerObjectUrl);
    if (wasmObjectUrl) URL.revokeObjectURL(wasmObjectUrl);
    const detail = error instanceof Error ? `: ${error.message}` : '';
    throw new Error(`${label} worker could not start${detail}`);
  }
}

function createStockfishWorker(signal: AbortSignal): Promise<UciWorkerLike> {
  if (typeof Worker === 'undefined') {
    return Promise.reject(new Error('Stockfish requires browser Web Worker support'));
  }
  if (typeof GM_getResourceText !== 'function') {
    return Promise.reject(new Error('Stockfish resources are missing; check userscript @resource permissions'));
  }
  return createResourceWorker('Stockfish', () => GM_getResourceText('stockfish.js'), 'stockfish.wasm', signal);
}

function createJuliaWorker(signal: AbortSignal): Promise<UciWorkerLike> {
  return createResourceWorker('Julia', createJuliaWorkerSource, 'julia.wasm', signal);
}

function workerFactoryFor(kind: EngineKind): (signal: AbortSignal) => Promise<UciWorkerLike> {
  return kind === 'julia' ? createJuliaWorker : createStockfishWorker;
}

class EngineWorkerClient {
  private currentChess960 = false;
  private currentEngine: EngineKind = settingsModel.engine;
  private client = new UciClient(workerFactoryFor(this.currentEngine), {
    engineName: engineLabel(this.currentEngine),
  });

  async ensureEngine(chess960 = false, engineKind: EngineKind = settingsModel.engine): Promise<UciClient> {
    if (this.currentChess960 !== chess960 || this.currentEngine !== engineKind) {
      this.cancelPonder();
      this.client.dispose();
      this.currentChess960 = chess960;
      this.currentEngine = engineKind;
      this.client = new UciClient(workerFactoryFor(engineKind), {
        chess960,
        engineName: engineLabel(engineKind),
      });
    }
    const client = this.client;
    await client.warm();
    if (client !== this.client) {
      throw new Error('Engine request was replaced');
    }
    return client;
  }

  async warm(engineKind: EngineKind = settingsModel.engine): Promise<void> {
    await this.ensureEngine(this.currentChess960, engineKind);
  }

  async analyze(
    fen: string,
    depth: number,
    timeLimit: number,
    signal?: AbortSignal,
    history?: PositionHistory,
    slackMs?: number,
    variant?: string,
    multiPv?: number,
    legalMoves?: number,
    onDepthComplete?: (depth: number, lines: MultiPvLine[]) => void,
    options?: SearchOptions,
  ): Promise<AnalysisResult> {
    if (signal?.aborted) throw new DOMException('Search aborted', 'AbortError');
    const definition = getVariantDefinition(variant);
    if (!definition) throw new Error(`Unknown variant: ${variant}`);
    // UciClient promotes an exact match or cancels a miss before queuing search.
    const client = await this.ensureEngine(definition.chess960, options?.engine ?? settingsModel.engine);
    return client.analyze(
      fen,
      depth,
      timeLimit,
      signal,
      history,
      slackMs,
      multiPv,
      legalMoves,
      onDepthComplete,
      options,
    );
  }

  ponder(fen: string, depth: number, history?: PositionHistory, variant?: string): boolean {
    if (!fen || this.client.busy || this.currentEngine !== settingsModel.engine) return false;
    // Pondering is synchronous and speculative: never run it on a worker configured for
    // the other castling mode, whose UCI castling form the caller would reject. The next
    // foreground analyze() switches clients, so skipping here only loses a speculation.
    const definition = getVariantDefinition(variant);
    if (!definition || definition.chess960 !== this.currentChess960) return false;
    const promise = this.client.ponder(fen, depth, undefined, history);
    if (!promise) return false;
    void promise.catch(() => {
      // A canceled or failed speculative search is handled by the next turn.
    });
    return true;
  }

  cancelPonder(preserveFen?: string): void {
    this.client.cancelPonder(preserveFen);
  }

  reset(): void {
    this.cancelPonder();
    this.client.reset();
  }
}

export const engineWorker = new EngineWorkerClient();
