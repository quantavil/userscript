import { selectors } from '../selectors';

const own =
  '.bgm-copy-notice, .bgm-address-line, .bgm-code, .bgm-reveal, .bgm-print-frame, .bgm-print-button';

// Changed inbox rows are refreshed one by one; any other change refreshes the open
// thread once per frame.
export function observeUpdates(
  updateRow: (row: HTMLElement) => void,
  updatePage: () => void = () => {},
): () => void {
  const rows = new Set<HTMLElement>();
  let pageChanged = false;
  let frame: number | undefined;
  const observer = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      const target =
        mutation.target instanceof Element ? mutation.target : mutation.target.parentElement;
      if (!target || target.closest(own)) continue;
      const changed = [...mutation.addedNodes, ...mutation.removedNodes];
      if (changed.length && changed.every((node) => node instanceof Element && node.matches(own)))
        continue;
      const row = target.closest<HTMLElement>(selectors.row);
      if (row) {
        // Gmail updates this selection announcement for every selected row.
        if (!target.closest('.afn')) rows.add(row);
        continue;
      }
      pageChanged = true;
      for (const node of mutation.addedNodes) {
        if (!(node instanceof Element)) continue;
        if (node.matches(selectors.row)) rows.add(node as HTMLElement);
        for (const added of node.querySelectorAll<HTMLElement>(selectors.row)) rows.add(added);
      }
    }
    if (frame !== undefined || (!rows.size && !pageChanged)) return;
    frame = requestAnimationFrame(() => {
      frame = undefined;
      for (const row of rows) if (row.isConnected) updateRow(row);
      rows.clear();
      if (pageChanged) updatePage();
      pageChanged = false;
    });
  });
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true,
    attributeFilter: ['email'],
  });
  return () => {
    observer.disconnect();
    if (frame !== undefined) cancelAnimationFrame(frame);
  };
}
