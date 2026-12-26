import { toBase64 } from '../util.ts';

/**
 * The slice of Firefox's promise-based `browser` API this extension uses. Typed by hand to avoid
 * a types dependency for ~10 calls.
 */
export interface Port {
  name: string;
  postMessage(msg: unknown): void;
  disconnect(): void;
  onMessage: { addListener(fn: (msg: never) => void): void };
  onDisconnect: { addListener(fn: () => void): void };
}
type StorageChange = { oldValue?: unknown; newValue?: unknown };

export interface ExtApi {
  runtime: {
    connect(info: { name: string }): Port;
    onConnect: { addListener(fn: (port: Port) => void): void };
    onMessage: {
      addListener(
        fn: (msg: unknown, sender: unknown, sendResponse: (res: unknown) => void) => boolean | undefined,
      ): void;
    };
  };
  storage: {
    local: { get(keys: null): Promise<Record<string, unknown>>; set(items: Record<string, unknown>): Promise<void> };
    onChanged: { addListener(fn: (changes: Record<string, StorageChange>, area: string) => void): void };
  };
  tabs: {
    query(q: { active: boolean; currentWindow: boolean }): Promise<{ id?: number; url?: string }[]>;
    sendMessage(tabId: number, msg: unknown, opts: { frameId: number }): Promise<unknown>;
  };
  permissions: {
    contains(p: { origins: string[] }): Promise<boolean>;
    request(p: { origins: string[] }): Promise<boolean>;
  };
}

export const ext = (globalThis as unknown as { browser: ExtApi }).browser;

export const HTTP_PORT = 'ucs-http';
export const MENU_MESSAGE = 'ucs-menu';

/** Binary crosses the message port as base64. */
export interface WireFile {
  b64: string;
  type: string;
  name?: string;
}
export type WireBody =
  { kind: 'text'; text: string } | { kind: 'form'; parts: { name: string; text?: string; file?: WireFile }[] };

export interface WireRequest {
  method: string;
  url: string;
  headers?: Record<string, string>;
  body?: WireBody;
  blob: boolean;
  timeout: number;
}
export type WireResponse =
  | { ok: true; status: number; text: string; headers: string; blob?: WireFile }
  | { ok: false; error: 'network' | 'timeout'; message: string };

export async function toWire(blob: Blob, name?: string): Promise<WireFile> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  return { b64: toBase64(bytes), type: blob.type, name };
}

export function fromWire(f: WireFile): Blob {
  const bin = atob(f.b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: f.type });
}
