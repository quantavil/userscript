import { CONTAINER_SIZE_SHORT, CONTAINER_TYPE_SHORT } from './constants';
import type { VgmContainerRow } from './types';

/** Parses user weight strings safely, stripping grouping commas and rejecting NaN/Infinity. */
export function parseWeight(raw: string): number {
  const cleaned = raw.trim().replace(/,/g, '');
  if (!cleaned) return Number.NaN;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : Number.NaN;
}

export function sanitizeContainerNo(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 11);
}

export function formatDateDDMMYYYY(date = new Date()): string {
  const d = String(date.getDate()).padStart(2, '0');
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const y = date.getFullYear();
  return `${d}-${m}-${y}`;
}

export function formatTimestampDDMMYYYYHHMM(date = new Date()): string {
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${formatDateDDMMYYYY(date)} ${hh}:${mm}`;
}

/** Converts any 12-hour AM/PM time tokens inside a string to 24-hour HH:MM(:SS) format. */
export function normalizeTime24Hour(raw: string): string {
  return raw.replace(
    /\b(1[0-2]|0?[1-9]):([0-5]\d)(?::([0-5]\d))?\s*(a\.?m\.?|p\.?m\.?)(?!\w)/gi,
    (_, hourStr: string, min: string, sec: string | undefined, meridiem: string) => {
      let hour = Number(hourStr);
      const isPm = meridiem.toLowerCase().startsWith('p');
      if (isPm && hour < 12) hour += 12;
      if (!isPm && hour === 12) hour = 0;
      const hh = String(hour).padStart(2, '0');
      return sec !== undefined ? `${hh}:${min}:${sec}` : `${hh}:${min}`;
    },
  );
}

/** Extracts HTML date-input ISO value (`YYYY-MM-DD`) and 24-hour `HH`/`MM` from `DD-MM-YYYY HH:MM`. */
export function parseWeighingTimestamp(raw: string): { isoDate: string; hour: string; minute: string } {
  const clean = normalizeTime24Hour(raw).trim();
  if (!clean) return { isoDate: '', hour: '', minute: '' };

  let isoDate = '';
  const dmy = clean.match(/\b(\d{2})[-/](\d{2})[-/](\d{4})\b/);
  if (dmy) {
    isoDate = `${dmy[3]}-${dmy[2]}-${dmy[1]}`;
  } else {
    const ymd = clean.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
    if (ymd) isoDate = `${ymd[1]}-${ymd[2]}-${ymd[3]}`;
  }

  const time = clean.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/);
  const hour = time ? String(Number(time[1])).padStart(2, '0') : '';
  const minute = time ? time[2] : '';
  return { isoDate, hour, minute };
}

/** Builds an ODeX `DD-MM-YYYY HH:MM` (24-hour) timestamp from calendar ISO date and hour/minute parts. */
export function buildWeighingTimestamp(isoDate: string, hour: string, minute: string): string {
  const m = isoDate.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return '';
  const hh = /^\d{1,2}$/.test(hour) ? String(Math.min(23, Math.max(0, Number(hour)))).padStart(2, '0') : '00';
  const mm = /^\d{1,2}$/.test(minute) ? String(Math.min(59, Math.max(0, Number(minute)))).padStart(2, '0') : '00';
  return `${m[3]}-${m[2]}-${m[1]} ${hh}:${mm}`;
}

export function formatWeight(val: string): string {
  const num = parseWeight(val);
  if (!Number.isFinite(num) || num <= 0) return '';
  return `${Number.isInteger(num) ? String(num) : num.toFixed(2)} Kgs`;
}

export function hasMatchingMethodBreakdown(row: Pick<VgmContainerRow, 'cargoWt' | 'tareWt' | 'vgmWt'>): boolean {
  const cargo = parseWeight(row.cargoWt);
  const tare = parseWeight(row.tareWt);
  const vgm = parseWeight(row.vgmWt);
  if (!(cargo > 0 && tare > 0 && vgm > 0)) return false;
  return Math.abs(cargo + tare - vgm) < 0.05;
}

export function summarizeContainerSizes(rows: VgmContainerRow[]): string {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const sizeLabel = CONTAINER_SIZE_SHORT[row.containerSize] || row.containerSize;
    const typeLabel = CONTAINER_TYPE_SHORT[row.containerType] || row.containerType;
    const key = `${sizeLabel} ${typeLabel}`.trim();
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return Array.from(counts.entries())
    .map(([label, count]) => `${count} X ${label}`)
    .join(', ');
}

function wrapTo35Chunks(address: string): string[] {
  const clean = address.trim().replace(/\s+/g, ' ');
  if (!clean) return [];

  const chunks: string[] = [];
  let remaining = clean;
  while (remaining.length > 0 && chunks.length < 4) {
    if (remaining.length <= 35) {
      chunks.push(remaining);
      remaining = '';
      break;
    }
    let splitAt = remaining.lastIndexOf(' ', 35);
    if (splitAt < 10) splitAt = 35;
    chunks.push(remaining.slice(0, splitAt).trim());
    remaining = remaining.slice(splitAt).trim();
  }
  return chunks;
}

/** Splits a weighbridge address into 3 ODeX-compatible lines (<= 35 chars each). */
export function splitAddressLines(address: string): [string, string, string] {
  const chunks = wrapTo35Chunks(address);
  return [chunks[0] ?? '', chunks[1] ?? '', chunks[2] ?? ''];
}

export function doesAddressOverflow3x35(address: string): boolean {
  const clean = address.trim().replace(/\s+/g, ' ');
  if (!clean) return false;
  const [l1, l2, l3] = splitAddressLines(clean);
  const reconstructed = [l1, l2, l3].filter(Boolean).join(' ');
  return clean.replace(/\s+/g, '').length > reconstructed.replace(/\s+/g, '').length;
}
