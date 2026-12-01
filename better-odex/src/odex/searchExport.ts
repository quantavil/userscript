import { normalizeTime24Hour } from '../domain/formatters';

export interface SearchExportData {
  title: string;
  subtitle: string;
  entryInfo: string;
  headers: string[];
  rows: string[][];
}

function cleanText(raw: string | null | undefined): string {
  return normalizeTime24Hour((raw ?? '').replace(/\s+/g, ' ').trim());
}

function isCheckboxHeaderCell(cell: Element | undefined): boolean {
  if (!cell) return false;
  if (cell.querySelector('input[type="checkbox"]')) return true;
  return (cell.textContent ?? '').trim() === '';
}

function extractRowCells(row: Element, skipFirstColumn: boolean): string[] {
  const cells = Array.from(row.children);
  const slice = skipFirstColumn ? cells.slice(1) : cells;
  return slice.map((cell) => cleanText(cell.textContent));
}

/**
 * Extracts structured table headers, rows, and metadata from `#vgmSerachTable`
 * so the search report renders as real, selectable/editable PDF text.
 */
export function extractSearchExportData(doc: Document = document): SearchExportData {
  const table = doc.getElementById('vgmSerachTable') as HTMLTableElement | null;
  if (!table) {
    throw new Error('Search results table (#vgmSerachTable) was not found on this page.');
  }

  const headerRows = Array.from(table.querySelectorAll('thead tr')).filter((tr) => !tr.classList.contains('border0'));
  const headRow = headerRows[headerRows.length - 1] ?? table.querySelector('tr') ?? undefined;
  const bodyRows = Array.from(table.querySelectorAll('tbody tr'));

  const firstHeadCell = headRow?.children[0];
  const firstBodyCell = bodyRows[0]?.children[0];
  const skipFirstColumn =
    isCheckboxHeaderCell(firstHeadCell) || Boolean(firstBodyCell?.querySelector('input[type="checkbox"]'));

  const headers = headRow ? extractRowCells(headRow, skipFirstColumn) : [];
  const rows = bodyRows
    .map((tr) => extractRowCells(tr, skipFirstColumn))
    .filter((cells) => cells.some((cell) => cell !== ''));

  return {
    title: cleanText(doc.querySelector('h1.title')?.textContent) || 'eVGM Search Results',
    subtitle: cleanText(doc.querySelector('#srchAdvDtlsId')?.textContent),
    entryInfo: cleanText(doc.getElementById('vgmSerachTable_info')?.textContent),
    headers,
    rows,
  };
}
