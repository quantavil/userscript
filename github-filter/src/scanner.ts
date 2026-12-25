import { HIDDEN_ATTR, isSearchPath, PARAM, RESULTS_LIST } from './config';
import { buildHideMatcher } from './query';

/** GitHub's own row controls (“Star”, “Sponsor”) must not match a hide word. */
const CONTROLS = 'button, a[href^="/login"]';

/** Row text walked node by node: no layout reflow, and element boundaries stay word boundaries. */
function rowText(row: Element): string {
  const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
  let text = '';
  while (walker.nextNode()) {
    if (!walker.currentNode.parentElement?.closest(CONTROLS)) text += `${walker.currentNode.nodeValue} `;
  }
  return text;
}

/**
 * Hides result rows matching the `ghf_hide` words and returns how many matched.
 * Stateless, so it is safe to run again after any re-render. `reveal` counts
 * matches without hiding them.
 */
export function scanResults(reveal = false): number {
  const list = isSearchPath(location.pathname) ? document.querySelector(RESULTS_LIST) : null;
  if (!list) return 0;

  const matcher = buildHideMatcher(new URLSearchParams(location.search).get(PARAM.hide) ?? '');
  let matched = 0;
  for (const row of list.children) {
    const match = Boolean(matcher?.test(rowText(row)));
    if (match) matched += 1;
    row.toggleAttribute(HIDDEN_ATTR, match && !reveal);
  }
  return matched;
}
