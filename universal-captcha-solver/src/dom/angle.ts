/** How far an element is turned by CSS, in degrees (0–360), counting the wrappers around it. */
export function rotationOf(el: Element): number {
  let total = 0;
  let node: Element | null = el;
  for (let depth = 0; node && depth < 3; depth++, node = node.parentElement) {
    const style = getComputedStyle(node);
    total += matrixAngle(style.transform) + cssAngle(style.getPropertyValue('rotate'));
  }
  return wrap(Math.round(total * 10) / 10);
}

export const wrap = (deg: number) => ((deg % 360) + 360) % 360;
/** The shortest way from one angle to another, -180 to 180. */
export const turnBetween = (from: number, to: number) => wrap(to - from + 180) - 180;

const UNITS: Record<string, number> = { deg: 1, grad: 0.9, rad: 180 / Math.PI, turn: 360 };

function cssAngle(value: string): number {
  const [, n, unit] = /(-?[\d.]+)(deg|grad|rad|turn)\s*$/.exec(value) ?? [];
  return n && unit ? Number(n) * (UNITS[unit] as number) : 0;
}

/** Computed `transform` is a matrix; a plain `rotate()` is accepted too. */
function matrixAngle(transform: string): number {
  if (transform.startsWith('matrix')) {
    const [a, b] = transform
      .slice(transform.indexOf('(') + 1)
      .split(',')
      .map(Number);
    return (Math.atan2(b ?? 0, a ?? 1) * 180) / Math.PI;
  }
  const inner = /rotate\(([^)]*)\)/.exec(transform)?.[1];
  return inner ? cssAngle(inner) : 0;
}
