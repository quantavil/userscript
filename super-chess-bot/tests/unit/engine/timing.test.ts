import { describe, expect, it } from 'vite-plus/test';
import {
  calculateMoveDelay,
  computeShannonEntropy,
  dynamicHumanBaseMs,
  sampleCriticalPauseMs,
  sampleExGaussian,
} from '../../../src/engine/timing.js';

describe('engine timing math & ex-gaussian distribution', () => {
  describe('sampleExGaussian', () => {
    it('generates non-negative latency samples', () => {
      for (let i = 0; i < 50; i++) {
        const sample = sampleExGaussian(100, 20, 50);
        expect(sample).toBeGreaterThanOrEqual(0);
      }
    });

    it('works deterministically with custom random function', () => {
      // Deterministic PRNG
      let seed = 0.5;
      const pseudoRandom = () => {
        seed = (seed * 9301 + 49297) % 233280;
        return seed / 233280;
      };

      const val1 = sampleExGaussian(200, 30, 40, pseudoRandom);
      seed = 0.5;
      const val2 = sampleExGaussian(200, 30, 40, pseudoRandom);
      expect(val1).toBeCloseTo(val2, 4);
    });

    it('handles zero parameters gracefully', () => {
      const sample = sampleExGaussian(0, 0, 0, () => 0.5);
      expect(sample).toBe(0);
    });
  });

  describe('computeShannonEntropy', () => {
    it('returns 0 for empty or single candidate evaluations', () => {
      expect(computeShannonEntropy([])).toBe(0);
      expect(computeShannonEntropy([50])).toBe(0);
    });

    it('returns near 1.0 (maximum entropy) when candidate moves have equal evaluations', () => {
      const entropy = computeShannonEntropy([100, 100, 100]);
      expect(entropy).toBeCloseTo(1.0, 2);
    });

    it('returns very low entropy when one move is overwhelmingly better', () => {
      const entropy = computeShannonEntropy([800, -300, -400]);
      expect(entropy).toBeLessThan(0.05);
    });

    it('handles invalid or non-finite numbers safely', () => {
      expect(computeShannonEntropy([Number.NaN, Number.POSITIVE_INFINITY])).toBe(0);
      const entropy = computeShannonEntropy([50, 50, Number.NaN]);
      expect(entropy).toBeCloseTo(1.0, 2);
    });
  });

  describe('calculateMoveDelay', () => {
    it('produces quick responses on forced moves (1 legal move)', () => {
      const delay = calculateMoveDelay({
        baseTimeMs: 1000,
        remainingMs: 60000,
        legalMovesCount: 1,
        randomFn: () => 0.5,
      });

      // On a forced move with base 1000ms, should be capped tightly (< 300ms)
      expect(delay).toBeLessThan(300);
      expect(delay).toBeGreaterThanOrEqual(25);
    });

    it('scales move delay higher on complex positions with high entropy and branching', () => {
      const forced = calculateMoveDelay({
        baseTimeMs: 500,
        remainingMs: 60000,
        legalMovesCount: 1,
        randomFn: () => 0.5,
      });

      const complex = calculateMoveDelay({
        baseTimeMs: 500,
        remainingMs: 60000,
        legalMovesCount: 30,
        candidateScores: [50, 50, 48], // high entropy
        randomFn: () => 0.5,
      });

      expect(complex).toBeGreaterThan(forced);
    });

    it('strictly respects low remaining clock times', () => {
      // With only 1000ms left on clock, remainingMs/25 = 40ms ceiling
      const delay = calculateMoveDelay({
        baseTimeMs: 500,
        remainingMs: 1000,
        legalMovesCount: 20,
        randomFn: () => 0.5,
      });

      expect(delay).toBeLessThanOrEqual(40);
    });

    it('caps delay to avoid exceeding 3x base budget', () => {
      const delay = calculateMoveDelay({
        baseTimeMs: 100,
        remainingMs: 100000,
        legalMovesCount: 35,
        randomFn: () => 0.99, // high exponential tail
      });

      expect(delay).toBeLessThanOrEqual(300);
    });

    it('blends previous-turn latency into current delay when provided', () => {
      const unseeded = calculateMoveDelay({
        baseTimeMs: 500,
        remainingMs: 60000,
        legalMovesCount: 25,
        candidateScores: [40, 35, 30],
        randomFn: () => 0.5,
      });
      const smoothed = calculateMoveDelay({
        baseTimeMs: 500,
        remainingMs: 60000,
        legalMovesCount: 25,
        candidateScores: [40, 35, 30],
        previousDelayMs: 700,
        randomFn: () => 0.5,
      });

      expect(smoothed).toBeGreaterThan(unseeded);
    });
  });

  describe('dynamicHumanBaseMs', () => {
    it('scales pacing with remaining clock headroom and game phase while protecting low clocks', () => {
      expect(dynamicHumanBaseMs({ searchBudgetMs: 100, remainingMs: null, ply: 20 })).toBe(100);

      const opening = dynamicHumanBaseMs({ searchBudgetMs: 100, remainingMs: 300_000, ply: 4 });
      const middlegame = dynamicHumanBaseMs({ searchBudgetMs: 100, remainingMs: 300_000, ply: 24 });
      expect(middlegame).toBeGreaterThan(opening);
      expect(opening).toBeGreaterThan(100);

      const scramble = dynamicHumanBaseMs({ searchBudgetMs: 100, remainingMs: 4_000, ply: 40 });
      expect(scramble).toBeLessThanOrEqual(100);
    });

    it('uses bounded jittered pacing for opening book moves', () => {
      const slowBook = dynamicHumanBaseMs({
        searchBudgetMs: 100,
        remainingMs: 60_000,
        ply: 2,
        isBook: true,
        randomFn: () => 1,
      });
      const fastBook = dynamicHumanBaseMs({
        searchBudgetMs: 100,
        remainingMs: 60_000,
        ply: 2,
        isBook: true,
        randomFn: () => 0,
      });
      expect(slowBook).toBeGreaterThan(fastBook);
      expect(fastBook).toBeGreaterThanOrEqual(100);
    });
  });

  describe('sampleCriticalPauseMs', () => {
    it('returns zero for missing clocks, low clocks, book moves, or forced positions', () => {
      expect(sampleCriticalPauseMs({ remainingMs: null, legalMovesCount: 25, ply: 20, randomFn: () => 0 })).toBe(0);
      expect(sampleCriticalPauseMs({ remainingMs: 12_000, legalMovesCount: 25, ply: 20, randomFn: () => 0 })).toBe(0);
      expect(
        sampleCriticalPauseMs({
          remainingMs: 120_000,
          legalMovesCount: 25,
          ply: 20,
          isBook: true,
          randomFn: () => 0,
        }),
      ).toBe(0);
      expect(sampleCriticalPauseMs({ remainingMs: 120_000, legalMovesCount: 2, ply: 20, randomFn: () => 0 })).toBe(0);
    });

    it('produces bounded critical-moment pauses when tension triggers under clock headroom', () => {
      const pause = sampleCriticalPauseMs({
        remainingMs: 180_000,
        legalMovesCount: 28,
        candidateScores: [45, 42, 40],
        evalDeltaCp: 160,
        ply: 22,
        randomFn: () => 0.01,
      });
      expect(pause).toBeGreaterThanOrEqual(500);
      expect(pause).toBeLessThanOrEqual(Math.floor(180_000 / 16));
    });
  });
});
