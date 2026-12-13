/**
 * Ex-Gaussian reaction time distribution and Shannon entropy model.
 * Models human cognitive latency:
 * - Normal component N(mu, sigma^2): sensory & motor execution baseline.
 * - Exponential component Exp(1/tau): cognitive decision & search complexity.
 * - Shannon entropy H over candidate move evaluations: measures position ambiguity/indecision.
 */

export function sampleExGaussian(mu: number, sigma: number, tau: number, randomFn: () => number = Math.random): number {
  // Box-Muller transform for Gaussian component
  const u1 = Math.max(1e-7, randomFn());
  const u2 = Math.max(1e-7, randomFn());
  const z = Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
  const normal = mu + Math.max(0, sigma) * z;

  // Exponential component (mean tau)
  const u3 = Math.max(1e-7, randomFn());
  const exponential = -Math.max(0, tau) * Math.log(u3);

  return Math.max(0, normal + exponential);
}

/**
 * Computes normalized Shannon entropy H in [0, 1] over centipawn scores of candidate moves.
 * When one move is vastly superior, H -> 0 (forced/obvious choice).
 * When candidate moves have nearly identical evaluations, H -> 1 (high decision dilemma).
 */
import {
  ENTROPY_TEMPERATURE_CP,
  FORCED_MOVE_MAX_DELAY_MS,
  MAX_DELAY_BUDGET_MULTIPLIER,
  MIN_HUMAN_DELAY_MS,
} from './config.js';

export function computeShannonEntropy(candidateCentipawns: number[]): number {
  if (!candidateCentipawns || candidateCentipawns.length <= 1) return 0;

  const validScores = candidateCentipawns.filter((s) => Number.isFinite(s));
  if (validScores.length <= 1) return 0;

  // Temperature parameter T in centipawns: controls softmax sharpness
  const T = ENTROPY_TEMPERATURE_CP;

  const maxScore = Math.max(...validScores);

  // Softmax with numerical stability
  const exponentials = validScores.map((score) => Math.exp((score - maxScore) / T));
  const sumExp = exponentials.reduce((acc, val) => acc + val, 0);
  if (sumExp <= 0) return 0;

  const probabilities = exponentials.map((exp) => exp / sumExp);

  // Shannon entropy: H = - sum(p * ln(p))
  let entropy = 0;
  for (const p of probabilities) {
    if (p > 1e-7) {
      entropy -= p * Math.log(p);
    }
  }

  // Normalize by max possible entropy ln(N)
  const maxEntropy = Math.log(validScores.length);
  return maxEntropy > 0 ? Math.min(1, Math.max(0, entropy / maxEntropy)) : 0;
}

export interface MoveDelayOptions {
  baseTimeMs: number;
  remainingMs: number | null;
  legalMovesCount: number | null;
  candidateScores?: number[];
  previousDelayMs?: number | null;
  randomFn?: () => number;
}

export interface DynamicBaseOptions {
  searchBudgetMs: number;
  remainingMs: number | null;
  ply: number | null;
  isBook?: boolean;
  randomFn?: () => number;
}

/**
 * Decouples human response pacing from short CPU search budgets (`moveTime`) using remaining clock,
 * game phase (`ply`), and subtle opening-rhythm variation without slowing down low-clock scrambles.
 */
export function dynamicHumanBaseMs(options: DynamicBaseOptions): number {
  const { searchBudgetMs, remainingMs, ply, isBook = false, randomFn = Math.random } = options;
  if (isBook) {
    const jitter = 0.85 + 0.35 * randomFn();
    if (remainingMs !== null && remainingMs < 15_000) {
      return Math.max(MIN_HUMAN_DELAY_MS, Math.round(90 * jitter));
    }
    return Math.round(160 * jitter);
  }
  if (remainingMs === null) return searchBudgetMs;
  if (remainingMs <= 15_000) {
    return Math.min(searchBudgetMs, Math.max(40, Math.round(remainingMs / 60)));
  }

  const clockBoost = Math.min(1800, Math.round((remainingMs - 15_000) / 300));
  const phaseScale = ply !== null && ply <= 6 ? 0.55 : ply !== null && ply <= 16 ? 0.85 : 1.0;
  const paced = Math.max(searchBudgetMs, Math.round((searchBudgetMs + clockBoost) * phaseScale));
  return Math.min(paced, Math.max(searchBudgetMs, Math.floor(remainingMs / 35)));
}

/**
 * Calculates a realistic human move delay using Ex-Gaussian distribution scaled by
 * branching factor, Shannon entropy over top candidate moves, and previous-turn momentum.
 */
export function calculateMoveDelay(options: MoveDelayOptions): number {
  const { baseTimeMs, remainingMs, legalMovesCount, candidateScores, previousDelayMs, randomFn } = options;
  const movesCount = legalMovesCount ?? 20;

  // Forced move (only 1 legal move)
  if (movesCount <= 1) {
    const mu = Math.min(FORCED_MOVE_MAX_DELAY_MS, Math.max(MIN_HUMAN_DELAY_MS, baseTimeMs * 0.25));
    const sigma = mu * 0.2;
    const tau = mu * 0.15;
    const sample = sampleExGaussian(mu, sigma, tau, randomFn);
    return boundDelay(sample, remainingMs, baseTimeMs);
  }

  // Branching factor normalized in [0, 1] relative to typical 35-ply branching
  const branchingFactor = Math.min(1, Math.max(0, Math.log(Math.max(1, movesCount)) / Math.log(35)));

  // Shannon entropy over candidate evaluations
  const entropy = candidateScores ? computeShannonEntropy(candidateScores) : 0.5;

  // Composite complexity factor C in [0, 1]
  const complexity = 0.55 * entropy + 0.45 * branchingFactor;

  // Scale Ex-Gaussian parameters with complexity, adding subtle temporal momentum when available.
  const baseMu = baseTimeMs * (0.35 + 0.45 * complexity);
  const mu =
    typeof previousDelayMs === 'number' && Number.isFinite(previousDelayMs) && previousDelayMs > 0
      ? 0.85 * baseMu + 0.15 * Math.min(previousDelayMs, baseTimeMs * 1.5)
      : baseMu;
  // sigma: motor variability
  const sigma = baseTimeMs * (0.1 + 0.15 * complexity);
  // tau: cognitive struggle exponential tail
  const tau = baseTimeMs * (0.2 + 0.6 * complexity);

  const sample = sampleExGaussian(mu, sigma, tau, randomFn);
  return boundDelay(sample, remainingMs, baseTimeMs);
}

export interface CriticalPauseOptions {
  remainingMs: number | null;
  legalMovesCount: number | null;
  candidateScores?: number[];
  evalDeltaCp?: number | null;
  ply: number | null;
  isBook?: boolean;
  randomFn?: () => number;
}

/**
 * Generates occasional heavy-tail critical-moment pauses on tense middlegame/endgame turns
 * when sufficient clock headroom exists, breaking uniform Ex-Gaussian cadence.
 */
export function sampleCriticalPauseMs(options: CriticalPauseOptions): number {
  const {
    remainingMs,
    legalMovesCount,
    candidateScores,
    evalDeltaCp = 0,
    ply,
    isBook = false,
    randomFn = Math.random,
  } = options;
  if (remainingMs === null || remainingMs <= 25_000 || isBook || (legalMovesCount ?? 20) <= 3) return 0;

  const entropy = candidateScores ? computeShannonEntropy(candidateScores) : 0.4;
  const swing = typeof evalDeltaCp === 'number' && Number.isFinite(evalDeltaCp) ? Math.abs(evalDeltaCp) : 0;
  const tension = Math.min(1, 0.55 * entropy + Math.min(0.45, swing / 220));
  const phaseFactor = ply !== null && ply <= 6 ? 0.4 : 1;
  const triggerChance = (0.04 + 0.16 * tension) * phaseFactor;
  if (randomFn() >= triggerChance) return 0;

  const rawPause = (1100 + 2600 * tension) * (0.45 + 0.75 * randomFn());
  const clockCap = Math.floor(remainingMs / 16);
  return Math.max(0, Math.min(Math.round(rawPause), clockCap));
}

function boundDelay(delay: number, remainingMs: number | null, baseTimeMs: number): number {
  let bounded = Math.max(MIN_HUMAN_DELAY_MS, delay);

  // Strict clock safety: never exceed a reasonable fraction of remaining time
  if (remainingMs !== null && remainingMs > 0) {
    const clockCeiling = Math.max(MIN_HUMAN_DELAY_MS, Math.floor(remainingMs / 25));
    bounded = Math.min(bounded, clockCeiling);
  }

  // Cap at 3x base budget to prevent runaway delay
  const maxCeiling = Math.max(100, baseTimeMs * MAX_DELAY_BUDGET_MULTIPLIER);
  bounded = Math.min(bounded, maxCeiling);

  return Math.round(bounded);
}
