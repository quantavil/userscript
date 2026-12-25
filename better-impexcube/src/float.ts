import {
  autoUpdate,
  computePosition,
  flip,
  offset,
  shift,
  size,
} from "@floating-ui/dom";

/**
 * Keep `floating` attached below `reference` until the returned cleanup runs.
 * `width` sizes it from the reference width, never past the viewport.
 */
export function anchor(
  reference: Element,
  floating: HTMLElement,
  width?: (referenceWidth: number) => number,
): () => void {
  const middleware = [offset(4), flip(), shift({ padding: 8 })];
  if (width)
    middleware.push(
      size({
        padding: 8,
        apply({ rects, availableWidth, elements }) {
          elements.floating.style.width = `${Math.min(width(rects.reference.width), availableWidth)}px`;
        },
      }),
    );
  return autoUpdate(reference, floating, () => {
    void computePosition(reference, floating, {
      strategy: "fixed",
      placement: "bottom-start",
      middleware,
    }).then(({ x, y }) => {
      Object.assign(floating.style, { left: `${x}px`, top: `${y}px` });
    });
  });
}
