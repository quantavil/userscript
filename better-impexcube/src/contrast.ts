import { watchDom } from "./dom";

/**
 * Legacy ImpexCube pages hard-code text colours (inline, by class, per page) that
 * vanish on the dark theme. Rather than chase each rule, measure what is painted
 * and mark unreadable text; site-style.css recolours whatever is marked.
 */
type Colour = [number, number, number, number];

/** Below this the text is effectively unreadable; muted-but-legible text is left alone. */
const minimum = 3;
const pageColour: Colour = [20, 22, 27, 1];
const fields =
  "input:not([type=hidden], [type=checkbox], [type=radio], [type=image], [type=file], [type=range], [type=color]), textarea, select";
// Report previews are white documents and keep their own colours.
const ignored =
  "script, style, noscript, option, svg *, .MSRS-RVC *, [id*=_oReportDiv], [id*=_oReportDiv] *";

function parse(value: string): Colour | null {
  const parts = value.startsWith("rgb") ? value.match(/[\d.]+/g) : null;
  if (!parts || parts.length < 3) return null;
  const [r, g, b, a = 1] = parts.map(Number);
  return [r, g, b, a];
}

const mix = (top: Colour, under: Colour): Colour => [
  top[0] * top[3] + under[0] * (1 - top[3]),
  top[1] * top[3] + under[1] * (1 - top[3]),
  top[2] * top[3] + under[2] * (1 - top[3]),
  1,
];

function luminance([r, g, b]: Colour): number {
  const linear = (channel: number) => {
    const v = channel / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

/** The colour painted behind `element`, or null when an image makes it unknowable. */
function backdrop(
  element: Element,
  cache: Map<Element, Colour | null>,
): Colour | null {
  const known = cache.get(element);
  if (known !== undefined) return known;
  const style = getComputedStyle(element);
  const own = parse(style.backgroundColor);
  let result: Colour | null = null;
  if (!style.backgroundImage || style.backgroundImage === "none") {
    if (own && own[3] >= 1) result = own;
    else {
      const under = element.parentElement
        ? backdrop(element.parentElement, cache)
        : pageColour;
      result = under && own ? mix(own, under) : under;
    }
  }
  cache.set(element, result);
  return result;
}

const hasText = (element: Element) =>
  element.matches(fields) ||
  Array.from(element.childNodes).some(
    (node) => node.nodeType === 3 && node.textContent?.trim(),
  );

export function markUnreadable(root: ParentNode): void {
  const cache = new Map<Element, Colour | null>();
  for (const element of root.querySelectorAll<HTMLElement>("*")) {
    if (
      element.dataset.bicInk ||
      // A focused field shows focus colours, not the ones it rests in.
      element === element.ownerDocument.activeElement ||
      !hasText(element) ||
      element.matches(ignored)
    )
      continue;
    const style = getComputedStyle(element);
    const text = parse(style.webkitTextFillColor || style.color);
    const behind = text && backdrop(element, cache);
    if (!text || !behind) continue;
    const back = luminance(behind);
    const front = luminance(mix(text, behind));
    const ratio =
      (Math.max(front, back) + 0.05) / (Math.min(front, back) + 0.05);
    if (ratio < minimum)
      element.dataset.bicInk = back < 0.18 ? "light" : "dark";
  }
}

export function installContrastGuard(): void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  // Throttled, not debounced: a page that never stops changing still gets checked.
  const schedule = () => {
    if (timer !== undefined) return;
    timer = setTimeout(() => {
      timer = undefined;
      markUnreadable(document.body);
    }, 250);
  };
  watchDom("*", schedule);
  // Late stylesheets, leaving a field and script-driven restyles add no nodes.
  window.addEventListener("load", schedule);
  document.addEventListener("focusout", schedule);
  document.addEventListener("change", schedule);
}
