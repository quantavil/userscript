/** Run `scan` now and again whenever nodes matching `selector` enter or leave the page. */
export function watchDom(selector: string, scan: () => void): void {
  scan();
  new MutationObserver((mutations) => {
    const relevant = (node: Node) =>
      node instanceof Element &&
      (node.matches(selector) || node.querySelector(selector));
    if (
      mutations.some((m) => [...m.addedNodes, ...m.removedNodes].some(relevant))
    )
      scan();
  }).observe(document.body, { childList: true, subtree: true });
}

/** Set `element` to `text`, wrapping the first case-insensitive match of `query` in <mark>. */
export function highlight(element: Element, text: string, query: string): void {
  const start = query ? text.toLowerCase().indexOf(query.toLowerCase()) : -1;
  if (start < 0) {
    element.textContent = text;
    return;
  }
  const mark = element.ownerDocument.createElement("mark");
  mark.textContent = text.slice(start, start + query.length);
  element.replaceChildren(
    text.slice(0, start),
    mark,
    text.slice(start + query.length),
  );
}

let ids = 0;
/** A page-unique id for wiring ARIA references. */
export const uid = (prefix: string): string => `${prefix}-${++ids}`;

/** A stroked 24px icon, built without innerHTML for Trusted Types pages. */
export function icon(path: string): SVGSVGElement {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  const shape = document.createElementNS(ns, "path");
  shape.setAttribute("d", path);
  svg.append(shape);
  return svg;
}
