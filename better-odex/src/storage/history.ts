import { normalizeBatchState } from '../domain/batch';
import { MAX_HISTORY_ENTRIES, STORAGE_KEYS } from '../domain/constants';
import { formatTimestampDDMMYYYYHHMM, normalizeTime24Hour } from '../domain/formatters';
import type { HistoryAction, HistoryEntry } from '../domain/types';

export type NewHistoryEntryInput = Omit<HistoryEntry, 'id' | 'timestamp'> & {
  id?: string;
  timestamp?: string;
};

const VALID_ACTIONS = new Set<HistoryAction>(['fill', 'pdf-single', 'pdf-multi', 'docx-single', 'docx-multi', 'search-pdf']);

function normalizeEntry(raw: unknown): HistoryEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const rec = raw as Partial<HistoryEntry>;
  if (typeof rec.id !== 'string' || !rec.id.trim()) return null;
  if (!rec.action || !VALID_ACTIONS.has(rec.action)) return null;

  return {
    id: rec.id,
    timestamp:
      typeof rec.timestamp === 'string' && rec.timestamp.trim()
        ? normalizeTime24Hour(rec.timestamp.trim())
        : formatTimestampDDMMYYYYHHMM(),
    action: rec.action,
    bookingNo: typeof rec.bookingNo === 'string' ? rec.bookingNo : '',
    shippingLineName: typeof rec.shippingLineName === 'string' ? rec.shippingLineName : '',
    customerName: typeof rec.customerName === 'string' ? rec.customerName : '',
    weighbridgeName: typeof rec.weighbridgeName === 'string' ? rec.weighbridgeName : '',
    containers: Array.isArray(rec.containers)
      ? rec.containers.filter((c): c is string => typeof c === 'string' && c.trim() !== '')
      : [],
    totalVgmKg: typeof rec.totalVgmKg === 'number' && Number.isFinite(rec.totalVgmKg) ? rec.totalVgmKg : 0,
    pdfFilename: typeof rec.pdfFilename === 'string' && rec.pdfFilename.trim() ? rec.pdfFilename : undefined,
    batchSnapshot: rec.batchSnapshot ? normalizeBatchState(rec.batchSnapshot) : undefined,
  };
}

function writeHistory(entries: HistoryEntry[]): void {
  try {
    localStorage.setItem(STORAGE_KEYS.history, JSON.stringify(entries));
  } catch {
    // Ignore storage quota or private-mode errors.
  }
}

export function loadHistory(): HistoryEntry[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.history);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const entries: HistoryEntry[] = [];
    for (const item of parsed) {
      if (entries.length >= MAX_HISTORY_ENTRIES) break;
      try {
        const entry = normalizeEntry(item);
        if (entry) entries.push(entry);
      } catch {
        // Skip single corrupted entry rather than losing all history.
      }
    }
    return entries;
  } catch {
    return [];
  }
}

export function appendHistoryEntry(input: NewHistoryEntryInput): HistoryEntry[] {
  const entry: HistoryEntry = {
    id: input.id ?? `hist_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    timestamp: input.timestamp ? normalizeTime24Hour(input.timestamp) : formatTimestampDDMMYYYYHHMM(),
    action: input.action,
    bookingNo: input.bookingNo,
    shippingLineName: input.shippingLineName,
    customerName: input.customerName,
    weighbridgeName: input.weighbridgeName,
    containers: input.containers.filter((c) => c.trim() !== ''),
    totalVgmKg: Number.isFinite(input.totalVgmKg) ? Number(input.totalVgmKg.toFixed(2)) : 0,
    pdfFilename: input.pdfFilename,
    batchSnapshot: input.batchSnapshot ? normalizeBatchState(input.batchSnapshot) : undefined,
  };

  const next = [entry, ...loadHistory()].slice(0, MAX_HISTORY_ENTRIES);
  writeHistory(next);
  return next;
}

export function deleteHistoryEntry(id: string): HistoryEntry[] {
  const next = loadHistory().filter((entry) => entry.id !== id);
  writeHistory(next);
  return next;
}

export function clearHistory(): HistoryEntry[] {
  try {
    localStorage.removeItem(STORAGE_KEYS.history);
  } catch {
    writeHistory([]);
  }
  return [];
}
