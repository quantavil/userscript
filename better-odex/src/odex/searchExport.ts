import { IGNORE_NORMALIZE_ATTR } from '../domain/constants';

export interface SearchExportPrep {
  element: HTMLElement;
  widthPx: number;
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
    if (first) first.remove();
  }
}

/**
 * Builds an offscreen copy of the search page without its controls, with the full
 * `#vgmSerachTable` at natural unclipped width.
 */
export function prepareSearchExportElement(doc: Document = document): SearchExportPrep {
  const origTable = doc.getElementById('vgmSerachTable') as HTMLTableElement | null;
  if (!origTable) {
    throw new Error('Search results table (#vgmSerachTable) was not found on this page.');
  }

  const clone = origTable.cloneNode(true) as HTMLTableElement;
  // The id stays: ODeX's table styles are keyed on it, and the original comes first in the document.
  clone.setAttribute('data-search-export-table', '1');
  // Drop DataTables search filter row if present
  for (const row of Array.from(clone.querySelectorAll('thead tr.border0'))) {
    row.remove();
  }
  stripCheckboxColumn(clone);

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
    'color:#0f172a',
    'font-family:Arial,Helvetica,sans-serif',
    'box-sizing:border-box',
    'z-index:-1',
    'pointer-events:none',
  ].join(';');

  // Same pieces as on screen, styled by ODeX's own CSS: navbar, title + "Results For", table, entry count.
  const copy = (selector: string): HTMLElement | null => {
    const el = doc.querySelector(selector)?.cloneNode(true) as HTMLElement | undefined;
    el?.removeAttribute('id');
    return el ?? null;
  };
  const navbar = copy('.navbar');
  if (navbar) navbar.style.position = 'static';

  const heading = doc.createElement('div');
  heading.style.cssText = 'display:flex;justify-content:space-between;align-items:center;gap:12px;';
  heading.append(...[copy('h1.title'), copy('#srchAdvDtlsId')].filter((el) => el !== null));

  clone.style.width = '100%';
  clone.style.whiteSpace = 'nowrap';

  host.append(...[navbar, heading, clone, copy('#vgmSerachTable_info')].filter((el) => el !== null));
  doc.body.appendChild(host);

  const widthPx = Math.max(origTable.scrollWidth + 48, clone.scrollWidth + 48, host.scrollWidth, 1220);
  host.style.width = `${widthPx}px`;

  return {
    element: host,
    widthPx,
    cleanup: () => host.remove(),
  };
}
