import type { SiteRule } from '../config/schema.ts';

export class AnswerError extends Error {
  override name = 'AnswerError';
}

type Shape = Pick<SiteRule, 'kind' | 'charset' | 'caseMode' | 'minLength' | 'maxLength' | 'hint'>;

const CHARSET_NAME = {
  alnum: 'letters and digits only',
  alpha: 'letters only',
  digits: 'digits only',
  any: '',
} as const;

export function buildPrompt(rule: Shape, question = ''): string {
  if (rule.kind === 'question') {
    return [
      'This is a CAPTCHA question meant to tell people from scripts.',
      'Reply with ONLY the answer, as short as possible: one word or number, no explanation.',
      `Question: ${question}`,
      rule.hint,
    ]
      .filter(Boolean)
      .join(' ');
  }
  if (rule.kind === 'math') {
    return [
      'The image shows a simple arithmetic CAPTCHA.',
      'Compute it and reply with ONLY the final number: no words, no equals sign, no explanation.',
      rule.hint,
    ]
      .filter(Boolean)
      .join(' ');
  }
  const parts = [
    'You are an OCR engine reading a distorted-text CAPTCHA.',
    'Transcribe the characters exactly as they appear. Reply with ONLY those characters: no spaces, quotes, punctuation or explanation.',
  ];
  if (CHARSET_NAME[rule.charset]) parts.push(`The answer contains ${CHARSET_NAME[rule.charset]}.`);
  if (rule.maxLength && rule.maxLength === rule.minLength)
    parts.push(`It is exactly ${rule.maxLength} characters long.`);
  else if (rule.maxLength) parts.push(`It is ${minLengthOf(rule)} to ${rule.maxLength} characters long.`);
  if (rule.hint) parts.push(rule.hint);
  return parts.join(' ');
}

const ALLOWED: Record<SiteRule['charset'], RegExp> = {
  alnum: /[^A-Za-z0-9]/g,
  alpha: /[^A-Za-z]/g,
  digits: /[^0-9]/g,
  any: /\s/g,
};

/** Drops leaked reasoning and code fences from a model reply. An unclosed <think> is a failure. */
export function stripReasoning(raw: string): string {
  const text = raw.replace(/<think>[\s\S]*?<\/think>/gi, '');
  if (/<think>/i.test(text)) throw new AnswerError('Model returned reasoning instead of an answer');
  return text.replace(/```[a-z]*/gi, '').trim();
}

/** The shortest acceptable answer. A maximum set below the default minimum means "at most". */
const minLengthOf = (rule: Shape) => (rule.maxLength && rule.minLength > rule.maxLength ? 1 : rule.minLength);

/** Turns a model reply into a fillable answer, or throws AnswerError. */
export function normalizeAnswer(raw: string, rule: Shape): string {
  const text = stripReasoning(raw);

  // Models sometimes preface the answer; the answer is the last non-empty line.
  const lines = text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  // …or on the same line: "The answer is: K3PZ". The part after the last colon is the answer.
  // With "anything" allowed a colon may be part of the captcha, so only one followed by a space counts.
  const preface = rule.charset === 'any' || rule.kind === 'question' ? /:\s+|：\s*/ : /[:：]/;
  const last = (lines.at(-1) ?? '').split(preface).at(-1)?.trim() ?? '';
  if (!last) throw new AnswerError('Empty answer');

  if (rule.kind === 'math') {
    const nums = last.match(/-?\d+(?:\.\d+)?/g);
    const n = nums?.at(-1);
    if (!n) throw new AnswerError(`Could not read a number from "${last.slice(0, 40)}"`);
    return n;
  }

  // A question's answer is a word or a phrase, so the character and minimum-length rules don't apply.
  const free = rule.kind === 'question';
  let answer = free ? last.replace(/^["'“]+|["'”.!]+$/g, '').trim() : last.replace(ALLOWED[rule.charset], '');
  if (!answer) throw new AnswerError('Empty answer');
  if (rule.caseMode === 'upper') answer = answer.toUpperCase();
  else if (rule.caseMode === 'lower') answer = answer.toLowerCase();

  const min = minLengthOf(rule);
  if (!free && answer.length < min) {
    throw new AnswerError(`Answer "${answer}" is shorter than ${min} characters`);
  }
  if (rule.maxLength && answer.length > rule.maxLength) {
    throw new AnswerError(`Answer "${answer}" is longer than ${rule.maxLength} characters`);
  }
  return answer;
}
