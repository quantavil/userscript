import { IGNORE_NORMALIZE_ATTR } from '../domain/constants';
import { formatTimestampDDMMYYYYHHMM } from '../domain/formatters';

export interface SearchExportPrep {
  element: HTMLElement;
  widthPx: number;
  cleanup: () => void;
}

function escapeText(str: string): string {
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function collectFilterSummary(doc: Document): string {
  const parts: string[] = [];
  const resultsLbl = doc.querySelector('.results-for, .search-results-for')?.textContent?.trim();
  if (resultsLbl) {
    parts.push(resultsLbl.replace(/\s+/g, ' '));
  }
  const bookingEl = doc.getElementById('bookNo') as HTMLInputElement | null;
  const cntnrEl = doc.getElementById('cntnrNo') as HTMLInputElement | null;
  if (bookingEl?.value?.trim()) parts.push(`Booking: ${bookingEl.value.trim()}`);
  if (cntnrEl?.value?.trim()) parts.push(`Container: ${cntnrEl.value.trim()}`);
  const info = doc.getElementById('vgmSerachTable_info')?.textContent?.trim();
  if (info) parts.push(info.replace(/\s+/g, ' '));
  return parts.join('  |  ');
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
 * Builds an offscreen clean capture wrapper containing only the eVGM search heading,
 * filter/pagination summary, and the full `#vgmSerachTable` at natural unclipped width.
 */
export function prepareSearchExportElement(doc: Document = document): SearchExportPrep {
  const origTable = doc.getElementById('vgmSerachTable') as HTMLTableElement | null;
  if (!origTable) {
    throw new Error('Search results table (#vgmSerachTable) was not found on this page.');
  }

  const clone = origTable.cloneNode(true) as HTMLTableElement;
  clone.removeAttribute('id');
  clone.setAttribute('data-search-export-table', '1');
  // Drop DataTables search filter row if present
  for (const row of Array.from(clone.querySelectorAll('thead tr.border0'))) {
    row.remove();
  }
  stripCheckboxColumn(clone);

  const lengthSel = doc.querySelector<HTMLSelectElement>('select[name="vgmSerachTable_length"]');
  const pageLimitNote =
    lengthSel && lengthSel.value !== '-1'
      ? `Note: Showing current table page (${lengthSel.options[lengthSel.selectedIndex]?.textContent?.trim() || lengthSel.value} rows/page). Switch Show entries to "All" for complete multi-page exports.`
      : '';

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

  const summary = collectFilterSummary(doc);
  const header = doc.createElement('div');
  header.style.cssText = 'margin-bottom:12px;border-bottom:2px solid #0284c7;padding-bottom:8px;overflow-wrap:anywhere;';
  header.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:baseline;gap:12px;">
      <div style="font-size:17px;font-weight:700;color:#0f2942;">ODeX eVGM Search Report</div>
      <div style="font-size:11px;color:#475569;">Exported: ${escapeText(formatTimestampDDMMYYYYHHMM())}</div>
    </div>
    ${summary ? `<div style="margin-top:4px;font-size:11.5px;color:#334155;">${escapeText(summary)}</div>` : ''}
    ${pageLimitNote ? `<div style="margin-top:3px;font-size:10.5px;color:#9a3412;">${escapeText(pageLimitNote)}</div>` : ''}
  `;

  clone.style.cssText =
    'width:100%;border-collapse:collapse;font-size:11px;color:#0f172a;table-layout:auto;margin-top:6px;';
  for (const th of Array.from(clone.querySelectorAll('thead th'))) {
    (th as HTMLElement).style.cssText =
      'background:#f1f5f9;color:#0f172a;font-weight:700;border:1px solid #cbd5e1;padding:6px 8px;text-align:left;white-space:nowrap;';
  }
  for (const td of Array.from(clone.querySelectorAll('tbody td'))) {
    (td as HTMLElement).style.cssText =
      'border:1px solid #e2e8f0;padding:5px 8px;color:#0f172a;vertical-align:top;white-space:nowrap;';
  }

  // ODeX's own header bar, exactly as on screen.
  const navbar = doc.querySelector('.navbar')?.cloneNode(true) as HTMLElement | undefined;
  if (navbar) {
    navbar.style.position = 'static';
    host.appendChild(navbar);
  }
  host.appendChild(header);
  host.appendChild(clone);
  doc.body.appendChild(host);

  const widthPx = Math.max(origTable.scrollWidth + 48, clone.scrollWidth + 48, host.scrollWidth, 1220);
  host.style.width = `${widthPx}px`;

  return {
    element: host,
    widthPx,
    cleanup: () => host.remove(),
  };
}
