import { IGNORE_NORMALIZE_ATTR, SEARCH_FILTER_ROW_SELECTOR } from '../domain/constants';
import { normalizeTime24Hour } from '../domain/formatters';

export interface SearchExportPrep {
  element: HTMLElement;
  widthPx: number;
  subtitle: string;
  rowCount: number;
  cleanup: () => void;
}

function isCheckboxHeaderCell(cell: Element | undefined): boolean {
  if (!cell) return false;
  if (cell.querySelector('input[type="checkbox"]')) return true;
  return (cell.textContent ?? '').trim() === '';
}

function stripCheckboxColumn(table: HTMLTableElement): void {
  const firstHeadCell = table.querySelector('thead tr:first-child th, thead tr:first-child td') ?? undefined;
  const firstBodyCell = table.querySelector('tbody tr:first-child td') ?? undefined;
  if (!isCheckboxHeaderCell(firstHeadCell) && !firstBodyCell?.querySelector('input[type="checkbox"]')) {
    return;
  }

  for (const tr of Array.from(table.querySelectorAll('tr'))) {
    const first = tr.children[0];
    if (!first) continue;
    // Preserve full-width empty-state cells (<td colspan="N">No matching records</td>).
    if (tr.children.length === 1 && first.hasAttribute('colspan')) continue;
    first.remove();
  }
}

function normalizeCloneTimestamps24Hour(doc: Document, root: HTMLElement): void {
  const walker = doc.createTreeWalker(root, 4 /* NodeFilter.SHOW_TEXT */);
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const val = node.nodeValue;
    if (!val) continue;
    const next = normalizeTime24Hour(val);
    if (next !== val) node.nodeValue = next;
  }
}

/**
 * Builds an offscreen copy of the ODeX Search page (navbar, title, filter summary,
 * full unclipped `#vgmSerachTable` with 24-hour times, and entry count) for `modern-screenshot`.
 */
export function prepareSearchExportElement(doc: Document = document): SearchExportPrep {
  const origTable = doc.getElementById('vgmSerachTable') as HTMLTableElement | null;
  if (!origTable) {
    throw new Error('Search results table (#vgmSerachTable) was not found on this page.');
  }

  const clone = origTable.cloneNode(true) as HTMLTableElement;
  clone.removeAttribute('id');
  clone.setAttribute('data-search-export-table', '1');
  for (const row of Array.from(clone.querySelectorAll(SEARCH_FILTER_ROW_SELECTOR))) {
    row.remove();
  }
  stripCheckboxColumn(clone);
  normalizeCloneTimestamps24Hour(doc, clone);

  const host = doc.createElement('div');
  host.setAttribute(IGNORE_NORMALIZE_ATTR, '1');
  host.style.cssText = [
    'position:fixed',
    'left:-10000px',
    'top:0',
    'width:max-content',
    'min-width:1220px',
    'background:#ffffff',
    'padding:20px 24px',
    'box-sizing:border-box',
    'z-index:-1',
    'pointer-events:none',
  ].join(';');

  const copy = (selector: string): HTMLElement | null => {
    const el = doc.querySelector(selector)?.cloneNode(true) as HTMLElement | undefined;
    el?.removeAttribute('id');
    if (el) normalizeCloneTimestamps24Hour(doc, el);
    return el ?? null;
  };
  const navbar = copy('.navbar');
  if (navbar) navbar.style.position = 'static';

  const titleEl = copy('h1.title');
  const subtitleEl = copy('#srchAdvDtlsId');
  const heading = doc.createElement('div');
  heading.style.cssText = 'display:flex;justify-content:space-between;align-items:center;gap:12px;margin:22px 0 12px;';
  heading.append(...[titleEl, subtitleEl].filter((el) => el !== null));

  clone.style.width = '100%';
  clone.style.whiteSpace = 'nowrap';

  host.append(...[navbar, heading, clone, copy('#vgmSerachTable_info')].filter((el) => el !== null));
  doc.body.appendChild(host);

  const widthPx = Math.max(origTable.scrollWidth + 48, clone.scrollWidth + 48, host.scrollWidth, 1220);
  host.style.width = `${widthPx}px`;

  return {
    element: host,
    widthPx,
    subtitle: (subtitleEl?.textContent ?? '').replace(/\s+/g, ' ').trim(),
    rowCount: clone.querySelectorAll('tbody tr').length,
    cleanup: () => host.remove(),
  };
}
