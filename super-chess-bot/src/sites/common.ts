/**
 * @license GPL-3.0-or-later
 *
 * Super Chess Bot - Shared site adapter helpers
 */

export function isObject(value: unknown): value is Record<PropertyKey, unknown> {
  return (typeof value === 'object' && value !== null) || typeof value === 'function';
}

const cloakedFunctions = new WeakSet<object>();

/**
 * Wrap a host or controller method in a `Proxy` so `Function.prototype.toString()` reports
 * `[native code]` and `.name` / `.length` mirror the underlying function instead of exposing
 * wrapper source text to page inspection scripts.
 */
export function cloakFunction<F extends (...args: never[]) => unknown>(
  original: F,
  handler: (this: ThisParameterType<F>, original: F, ...args: Parameters<F>) => ReturnType<F>,
): F {
  if (cloakedFunctions.has(original)) return original;
  const proxy = new Proxy(original, {
    apply(target, thisArg, argArray) {
      return handler.call(thisArg as ThisParameterType<F>, target, ...(argArray as Parameters<F>));
    },
  });
  cloakedFunctions.add(proxy);
  return proxy;
}

export function isVisibleBoard(board: HTMLElement): boolean {
  try {
    if (board.isConnected === false) return false;
    const view = board.ownerDocument?.defaultView;
    const style =
      view?.getComputedStyle(board) ?? (typeof getComputedStyle === 'function' ? getComputedStyle(board) : null);
    if (style?.display === 'none' || style?.visibility === 'hidden' || style?.visibility === 'collapse') return false;
    if (typeof board.getClientRects === 'function' && board.getClientRects().length === 0) return false;
    const rect = board.getBoundingClientRect?.();
    return !rect || (rect.width > 0 && rect.height > 0);
  } catch {
    return false;
  }
}
