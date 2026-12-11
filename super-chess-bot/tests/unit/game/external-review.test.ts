import { describe, expect, it } from 'vite-plus/test';
import { buildExternalReviewUrl, EXTERNAL_REVIEW_BASE_URL } from '../../../src/game/report/external-review.js';

const SAMPLE_PGN = `[Event "Live Chess"]
[Site "Chess.com"]
[White "White"]
[Black "Black"]
[Result "1-0"]

1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 1-0`;

describe('external review deep-link builder', () => {
  it('encodes compressed PGN and player side into the #/import fragment', async () => {
    const url = await buildExternalReviewUrl(SAMPLE_PGN, { side: 'White' });
    expect(url.startsWith(`${EXTERNAL_REVIEW_BASE_URL}#/import?`)).toBe(true);

    const hashQuery = url.split('#/import?')[1] ?? '';
    const params = new URLSearchParams(hashQuery);
    expect(params.get('u')).toBe('White');

    const compressedToken = params.get('z');
    if (compressedToken) {
      expect(compressedToken).toMatch(/^[A-Za-z0-9_-]+$/);
      expect(params.get('pgn')).toBeNull();
    } else {
      expect(params.get('pgn')).toBe(SAMPLE_PGN);
    }
  });

  it('rejects an empty PGN', async () => {
    await expect(buildExternalReviewUrl('   ')).rejects.toThrow(/empty PGN/);
  });

  it('falls back to plain encoded PGN when CompressionStream is unavailable', async () => {
    const original = globalThis.CompressionStream;
    (globalThis as unknown as { CompressionStream?: unknown }).CompressionStream = undefined;
    try {
      const url = await buildExternalReviewUrl(SAMPLE_PGN, {
        baseUrl: 'https://example.test/chess-review',
        side: 'Black',
      });
      expect(url.startsWith('https://example.test/chess-review/#/import?')).toBe(true);
      const params = new URLSearchParams(url.split('#/import?')[1] ?? '');
      expect(params.get('pgn')).toBe(SAMPLE_PGN);
      expect(params.get('u')).toBe('Black');
      expect(params.get('z')).toBeNull();
    } finally {
      (globalThis as unknown as { CompressionStream?: unknown }).CompressionStream = original;
    }
  });
});
