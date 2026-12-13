import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { countPiecesOnBoard, isTablebaseEligible } from '../../../src/engine/tablebase.js';

let lookupTablebase: typeof import('../../../src/engine/tablebase.js').lookupTablebase;

describe('syzygy tablebase client', () => {
  beforeEach(async () => {
    vi.resetModules();
    ({ lookupTablebase } = await import('../../../src/engine/tablebase.js'));
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('piece counting and eligibility', () => {
    it('counts pieces on board accurately', () => {
      expect(countPiecesOnBoard('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1')).toBe(32);
      expect(countPiecesOnBoard('8/8/8/8/4k3/8/4K3/4Q3 w - - 0 1')).toBe(3);
      expect(countPiecesOnBoard('4k3/8/8/8/8/8/8/4K3 w - - 0 1')).toBe(2);
      expect(countPiecesOnBoard('')).toBe(32);
    });

    it('identifies tablebase eligibility for <= 7 pieces with valid kings', () => {
      // 32 pieces -> false
      expect(isTablebaseEligible('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1')).toBe(false);
      // 3 pieces -> true
      expect(isTablebaseEligible('8/8/8/8/4k3/8/4K3/4Q3 w - - 0 1')).toBe(true);
      // Exactly 7 pieces -> true
      expect(isTablebaseEligible('8/8/1k1p4/2p2p2/3P4/4B3/4K3/8 w - - 0 1')).toBe(true);
      // 8 pieces -> false
      expect(isTablebaseEligible('8/8/1k1p1p2/2p2p2/3P4/4B3/4K3/8 w - - 0 1')).toBe(false);
      // Missing white king -> false
      expect(isTablebaseEligible('8/8/8/8/4k3/8/8/4Q3 w - - 0 1')).toBe(false);
      // Missing black king -> false
      expect(isTablebaseEligible('8/8/8/8/8/8/4K3/4Q3 w - - 0 1')).toBe(false);
      // Malformed FEN without 7 slashes -> false
      expect(isTablebaseEligible('invalid fen string')).toBe(false);
    });
  });

  describe('lookupTablebase network queries', () => {
    it('returns null immediately for ineligible positions without calling fetch', async () => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch');
      const result = await lookupTablebase('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1');
      expect(result).toBeNull();
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('parses valid tablebase API responses correctly', async () => {
      const mockResponse = {
        category: 'win',
        dtz: 6,
        dtm: 4,
        moves: [
          { uci: 'e1e2', category: 'loss', dtz: -5, dtm: -3 }, // winning move for player
          { uci: 'e1d1', category: 'draw', dtz: 0, dtm: 0 },
        ],
      };

      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(JSON.stringify(mockResponse), { status: 200 }));

      const result = await lookupTablebase('8/8/8/8/4k3/8/4K3/4Q3 w - - 0 1');
      expect(result).not.toBeNull();
      expect(result?.success).toBe(true);
      expect(result?.category).toBe('win');
      expect(result?.bestMove).toBe('e1e2');
      expect(result?.evaluation.mate).toBe(2);
      expect(result?.displayEval).toContain('+M2');
    });

    it('handles network errors gracefully by returning null', async () => {
      vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new Error('Network error'));
      const result = await lookupTablebase('8/8/8/8/4k3/8/4K3/4Q3 w - - 0 1');
      expect(result).toBeNull();
    });

    it('handles HTTP error status by returning null', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('Not found', { status: 404 }));
      const result = await lookupTablebase('8/8/8/8/4k3/8/4K3/4Q3 w - - 0 1');
      expect(result).toBeNull();
    });
  });
});

describe('tablebase reliability', () => {
  const fen = '8/8/8/8/4k3/8/4K3/4Q3 w - - 0 1';

  /** Distinct, legal 3-piece positions: the White queen anywhere, the White king on the first rank. */
  function distinctPositions(count: number): string[] {
    const out: string[] = [];
    for (let queen = 0; queen < 64 && out.length < count; queen++) {
      for (let king = 0; king < 8 && out.length < count; king++) {
        if (Math.floor(queen / 8) === 0 && queen % 8 === king) continue;
        const ranks: string[] = [];
        for (let rank = 7; rank >= 0; rank--) {
          let row = '';
          for (let file = 7; file >= 0; file--) {
            if (rank === 0 && file === king) row += 'K';
            else if (rank === 7 && file === 4) row += 'k';
            else if (rank === Math.floor(queen / 8) && file === queen % 8) row += 'Q';
            else row += '1';
          }
          ranks.push(row);
        }
        out.push(`${ranks.join('/')} w - - 0 1`);
      }
    }
    return out;
  }
  beforeEach(async () => {
    vi.resetModules();
    ({ lookupTablebase } = await import('../../../src/engine/tablebase.js'));
  });
  afterEach(() => vi.restoreAllMocks());
  function respond(category = 'win', dtm: number | null = null) {
    return new Response(
      JSON.stringify({
        category,
        dtz: 18,
        dtm,
        moves: [{ uci: 'e1e2', category: 'loss', dtz: -17 }],
      }),
    );
  }
  it.each(['win', 'loss', 'maybe-win', 'maybe-loss', 'cursed-win', 'blessed-loss', 'unknown'])(
    'reports the outcome for %s with DTZ only, without inventing a mate distance',
    async (category) => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValue(respond(category));
      const result = await lookupTablebase(fen);
      expect(result?.evaluation.mate).toBeUndefined();
      expect(result?.displayEval.toLowerCase()).toContain(category);
      expect(result?.dtz).toBe(18);
      expect(result?.dtm).toBeNull();
      // A decided outcome must not read as "no score", but an undecided one has no cp score either.
      const decided = category === 'win' || category === 'loss';
      expect(result?.evaluation.cp).toBe(decided ? (category === 'win' ? 1000 : -1000) : undefined);
    },
  );
  it('formats the display from White POV for a Black-to-move win, keeping evaluation side-to-move POV', async () => {
    const blackFen = fen.replace(' w ', ' b ');
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(respond('win', 4));
    const result = await lookupTablebase(blackFen);
    // Selection logic keeps the side-to-move score...
    expect(result?.evaluation.mate).toBe(2);
    // ...but the verbatim display is White POV, like every other evaluation path.
    expect(result?.displayEval).toContain('-M2');
  });
  it('formats a decided Black-to-move outcome without DTM as a White-POV loss', async () => {
    const blackFen = fen.replace(' w ', ' b ');
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(respond('win'));
    const result = await lookupTablebase(blackFen);
    expect(result?.evaluation.cp).toBe(1000);
    expect(result?.displayEval).toBe('Tablebase loss');
  });
  it('does not fetch for an already-aborted request, even after caching', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(respond());
    await lookupTablebase(fen);
    const controller = new AbortController();
    controller.abort();
    expect(await lookupTablebase(fen, controller.signal)).toBeNull();
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it('reuses a position across move counters, which Syzygy does not index on', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => respond());
    await lookupTablebase(fen);
    await lookupTablebase(fen);
    // Same board, side, castling and ep target: only the counters differ.
    await lookupTablebase(fen.replace('0 1', '99 1'));
    await lookupTablebase(fen.replace('0 1', '0 2'));
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it('still distinguishes genuinely different positions', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => respond());
    await lookupTablebase(fen);
    await lookupTablebase(fen.replace(' w ', ' b '));
    await lookupTablebase(fen.replace('4Q3', '4R3'));
    expect(fetch).toHaveBeenCalledTimes(3);
  });
  it('holds a rate-limited position out of the network until the cooldown passes', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('rate limited', { status: 429 }));
    expect(await lookupTablebase(fen)).toBeNull();
    expect(await lookupTablebase(fen)).toBeNull();
    expect(await lookupTablebase(fen)).toBeNull();
    // A 429 must not turn into one request per ply.
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it('holds a network-failed position out of the network until the cooldown passes', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Network error'));
    expect(await lookupTablebase(fen)).toBeNull();
    expect(await lookupTablebase(fen)).toBeNull();
    expect(await lookupTablebase(fen)).toBeNull();
    // A rejected fetch must not turn into one request per ply either.
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it('holds a timed-out position out of the network until the cooldown passes', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(
      (_url: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
        }),
    );
    expect(await lookupTablebase(fen, undefined, 10)).toBeNull();
    expect(await lookupTablebase(fen, undefined, 10)).toBeNull();
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it('holds a position with a malformed payload out of the network until the cooldown passes', async () => {
    const fetch = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(JSON.stringify({ moves: [] }), { status: 200 }));
    expect(await lookupTablebase(fen)).toBeNull();
    expect(await lookupTablebase(fen)).toBeNull();
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it('bounds and evicts cached results instead of growing with every position', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => respond());
    // More distinct positions than the cache holds, so the earliest entries must be dropped.
    const boards = distinctPositions(320);
    expect(new Set(boards).size).toBe(boards.length);
    for (const board of boards) await lookupTablebase(board);
    expect(fetch).toHaveBeenCalledTimes(boards.length);

    // The most recent entry is still cached; the first one has long since been evicted.
    expect(await lookupTablebase(boards.at(-1) as string)).not.toBeNull();
    expect(fetch).toHaveBeenCalledTimes(boards.length);
    expect(await lookupTablebase(boards[0])).not.toBeNull();
    expect(fetch).toHaveBeenCalledTimes(boards.length + 1);
  });

  it('keeps a recently reused position cached in preference to a colder one', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => respond());
    const [first, ...rest] = distinctPositions(300);
    for (const board of rest) await lookupTablebase(board);
    // Re-read the coldest entry, which makes it the most recent again.
    await lookupTablebase(first as string);
    for (const board of distinctPositions(300).slice(1)) await lookupTablebase(board);
    expect(await lookupTablebase(first as string)).not.toBeNull();
    // It was touched, so it survived the second pass of insertions.
    expect(fetch).toHaveBeenCalledTimes(600);
  });
});

describe('tablebase late cancellation', () => {
  afterEach(() => vi.restoreAllMocks());
  it('does not return or cache a response that arrives after cancellation', async () => {
    vi.resetModules();
    const { lookupTablebase } = await import('../../../src/engine/tablebase.js');
    const fen = '8/8/8/8/4k3/8/4K3/4Q3 w - - 0 1';
    let release!: (response: Response) => void;
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    );
    const controller = new AbortController();
    const request = lookupTablebase(fen, controller.signal);
    controller.abort();
    release(
      new Response(
        JSON.stringify({
          category: 'win',
          dtz: 3,
          moves: [{ uci: 'e1e2', dtz: -2, category: 'loss' }],
        }),
      ),
    );
    expect(await request).toBeNull();
    fetch.mockResolvedValueOnce(new Response('fail', { status: 503 }));
    expect(await lookupTablebase(fen)).toBeNull();
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});
