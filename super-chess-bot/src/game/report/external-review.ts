export const EXTERNAL_REVIEW_BASE_URL = 'https://quantavil.github.io/chess-review/';
const MAX_COMPRESSED_TOKEN_CHARS = 16_384;

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function compressDeflateRaw(text: string): Promise<string | null> {
  if (typeof CompressionStream === 'undefined') return null;
  try {
    const encoded = new TextEncoder().encode(text);
    const copy = new Uint8Array(new ArrayBuffer(encoded.byteLength));
    copy.set(encoded);
    const stream = new CompressionStream('deflate-raw');
    const writer = stream.writable.getWriter();
    const reader = stream.readable.getReader();
    const chunks: Uint8Array[] = [];

    const writeDone = writer
      .write(copy)
      .then(() => writer.close())
      .catch(() => null);

    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      chunks.push(value);
    }
    await writeDone;

    const merged = new Uint8Array(total);
    let offset = 0;
    for (const part of chunks) {
      merged.set(part, offset);
      offset += part.byteLength;
    }
    const token = toBase64Url(merged);
    return token.length > 0 && token.length <= MAX_COMPRESSED_TOKEN_CHARS ? token : null;
  } catch {
    return null;
  }
}

export interface ExternalReviewUrlOptions {
  baseUrl?: string;
  side?: 'White' | 'Black' | null;
}

/**
 * Builds a `#/import?...` URL for the external static chess-review app.
 * Prefers deflate-raw base64url compression in the URL fragment so full PGNs stay compact and never
 * leave the browser in HTTP requests; falls back to URL-encoded `pgn=` when CompressionStream is absent.
 */
export async function buildExternalReviewUrl(pgn: string, options: ExternalReviewUrlOptions = {}): Promise<string> {
  const trimmed = pgn.trim();
  if (!trimmed) {
    throw new Error('Cannot build an external review URL from an empty PGN.');
  }

  const base = options.baseUrl ?? EXTERNAL_REVIEW_BASE_URL;
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  const params = new URLSearchParams();
  const compressed = await compressDeflateRaw(trimmed);

  if (compressed) {
    params.set('z', compressed);
  } else {
    params.set('pgn', trimmed);
  }

  if (options.side) {
    params.set('u', options.side);
  }

  return `${normalizedBase}#/import?${params.toString()}`;
}
