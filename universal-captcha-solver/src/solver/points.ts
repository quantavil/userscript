import { AnswerError, stripReasoning } from './answer.ts';

/** More than this is a model listing things rather than answering. */
const MAX_POINTS = 12;

/** A spot in the picture, as fractions of its width and height. */
export interface Spot {
  x: number;
  y: number;
}

export function buildPointPrompt(instruction: string, hint = '', hasSamples = false): string {
  return [
    'This is a click CAPTCHA. The instructions are written or drawn in the image, or given as the task below.',
    instruction ? `Task: ${instruction}` : '',
    hasSamples
      ? 'Two pictures are attached: first the captcha picture with the targets scattered across it, then a strip of the sample items, numbered 1, 2, 3… from left to right. Each sample has exactly one match in the captcha picture; click the matches in sample order.'
      : '',
    // Without the count, a small model sometimes stops one short.
    'When they show a row of sample icons, characters or words, count the samples first: every sample has exactly one match in the picture, and the matches are clicked in the order of the samples, left to right.',
    'Find every spot that has to be clicked, in the order it has to be clicked.',
    'Reply with ONLY JSON, no explanation: {"points":[{"x":0,"y":0}]} with the centre of each spot as integers from 0 to 1000 across the whole captcha picture (x from the left edge, y from the top edge).',
    hint,
  ]
    .filter(Boolean)
    .join(' ');
}

/** Turns a model reply into spots, or throws AnswerError. */
export function parsePoints(raw: string): Spot[] {
  const text = stripReasoning(raw);
  const from = text.indexOf('{');
  let list: unknown;
  try {
    list = (JSON.parse(text.slice(from, text.lastIndexOf('}') + 1)) as { points?: unknown }).points;
  } catch {
    throw new AnswerError(`Expected JSON points, got "${text.slice(0, 40)}"`);
  }
  if (!Array.isArray(list) || !list.length) throw new AnswerError('The model found nothing to click');
  if (list.length > MAX_POINTS) throw new AnswerError(`The model named ${list.length} spots`);
  return list.map((p) => {
    const { x, y } = (p ?? {}) as { x?: unknown; y?: unknown };
    const ok = (n: unknown): n is number => typeof n === 'number' && n >= 0 && n <= 1000;
    if (!ok(x) || !ok(y)) throw new AnswerError('The model gave a spot outside the picture');
    return { x: x / 1000, y: y / 1000 };
  });
}

/** The pictures are numbered like a grid, so the reply reuses the grid's `{"tiles":[n]}`. */
export function buildRotatePrompt(count: number, hint = ''): string {
  return [
    `The image shows the same picture at ${count} different rotations, in cells numbered 1 to ${count}.`,
    'Pick the one cell where the subject is standing upright, the right way up.',
    'Reply with ONLY JSON, no explanation: {"tiles":[n]} with that single cell number.',
    hint,
  ]
    .filter(Boolean)
    .join(' ');
}
