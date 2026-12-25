const hints =
  /\botp\b|\bpass ?code\b|\bone[- ]time (?:password|pin|code)\b|\b(?:verification|security|log-?in|sign[- ]?in|confirmation|access|auth(?:entication)?) code\b|\b(?:your code|code is|code below|following code|enter (?:this|the) code)\b|\bis your [\w ]{0,20}code\b/gi;
// 4–8 digits or "123 456", not part of a longer token, price, date or order number.
const digits = /(?<![\w$₹€£#.,/]|\d[ -])(\d{3}[ -]\d{3}|\d{4,8})(?![\w%/:]|[.,-]\d| \d)/g;

/** The one-time code a subject and preview announce, or null when unsure. */
export function findCode(text: string): string | null {
  const announced = Array.from(text.matchAll(hints), (match) => match.index);
  if (!announced.length) return null;
  let best: string | null = null;
  let bestDistance = 80;
  for (const match of text.matchAll(digits)) {
    const code = match[1]!.replace(/\D/g, '');
    if (/^(?:19|20)\d\d$/.test(code)) continue;
    const distance = Math.min(...announced.map((index) => Math.abs(match.index - index)));
    if (distance < bestDistance) {
      best = code;
      bestDistance = distance;
    }
  }
  return best;
}
