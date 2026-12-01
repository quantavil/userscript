import { clampActiveIndex } from './batch';
import { doesAddressOverflow3x35, parseWeighingTimestamp, parseWeight } from './formatters';
import type { CustomerRecord, VgmBatch, VgmContainerRow, WeighbridgeRecord } from './types';

export function isValidContainerNo(val: string): boolean {
  return /^[A-Z]{4}\d{7}$/.test(val.trim().toUpperCase());
}

function isoCharCode(ch: string): number {
  const code = ch.charCodeAt(0);
  if (code >= 48 && code <= 57) return code - 48;
  // ISO 6346 letter values: A=10, B=12..Z=38 (skipping multiples of 11: 11, 22, 33)
  const alphaIndex = code - 65;
  if (alphaIndex < 0 || alphaIndex > 25) return 0;
  let val = 10 + alphaIndex;
  if (val >= 11) val += 1;
  if (val >= 22) val += 1;
  if (val >= 33) val += 1;
  return val;
}

export function isIso6346CheckDigitValid(val: string): boolean {
  const norm = val.trim().toUpperCase();
  if (!isValidContainerNo(norm)) return false;
  let sum = 0;
  for (let i = 0; i < 10; i++) {
    sum += isoCharCode(norm[i]) * 2 ** i;
  }
  const expected = (sum % 11) % 10;
  return Number(norm[10]) === expected;
}

export function isOverCscLimit(vgmWt: string, cscMaxWt: string): boolean {
  const v = parseWeight(vgmWt);
  const m = parseWeight(cscMaxWt);
  return Number.isFinite(v) && Number.isFinite(m) && v > 0 && m > 0 && v > m;
}

export function normalizeKey(val: string): string {
  return val.trim().toUpperCase().replace(/\s+/g, ' ');
}

export function findDuplicateCustomer(
  customers: CustomerRecord[],
  name: string,
  regNo: string,
  excludeId?: string,
): CustomerRecord | undefined {
  const normName = normalizeKey(name);
  const normReg = normalizeKey(regNo);
  return customers.find(
    (c) =>
      c.id !== excludeId && (normalizeKey(c.name) === normName || (normReg !== '' && normalizeKey(c.regNo) === normReg)),
  );
}

export function validateRowForSubmission(row: VgmContainerRow, method: '1' | '2' = '1', rowNumber?: number): string[] {
  const prefix = rowNumber ? `Container #${rowNumber}: ` : '';
  const errors: string[] = [];

  if (!row.containerNo.trim()) {
    errors.push(`${prefix}Container No. is required.`);
  } else if (!isValidContainerNo(row.containerNo)) {
    errors.push(`${prefix}Container No. must be 4 letters + 7 digits (e.g., MSKU1234567).`);
  }

  const vgmNum = parseWeight(row.vgmWt);
  if (!Number.isFinite(vgmNum) || vgmNum <= 0) {
    errors.push(`${prefix}VGM Weight must be a valid positive number.`);
  } else if (isOverCscLimit(row.vgmWt, row.cscMaxWt)) {
    errors.push(`${prefix}VGM Weight (${row.vgmWt} kg) exceeds CSC Max Weight (${row.cscMaxWt} kg).`);
  }

  if (method === '2') {
    const cargoNum = parseWeight(row.cargoWt);
    const tareNum = parseWeight(row.tareWt);
    if (!Number.isFinite(cargoNum) || cargoNum <= 0) {
      errors.push(`${prefix}Method 2 requires a positive Cargo Weight.`);
    }
    if (!Number.isFinite(tareNum) || tareNum <= 0) {
      errors.push(`${prefix}Method 2 requires a positive Tare Weight.`);
    }
    if (
      Number.isFinite(cargoNum) &&
      cargoNum > 0 &&
      Number.isFinite(tareNum) &&
      tareNum > 0 &&
      Number.isFinite(vgmNum) &&
      vgmNum > 0 &&
      Math.abs(cargoNum + tareNum - vgmNum) >= 0.005
    ) {
      errors.push(`${prefix}Method 2 Cargo + Tare must equal VGM Weight.`);
    }
  }

  if (row.cargoType === 'HAZ') {
    if (!row.unNo.trim()) errors.push(`${prefix}UN No. is required for Hazardous (HAZ) cargo.`);
    if (!row.imdgClass.trim()) errors.push(`${prefix}IMDG Class is required for Hazardous (HAZ) cargo.`);
  }

  if (row.weighingDateTime.trim()) {
    const ts = parseWeighingTimestamp(row.weighingDateTime);
    if (!ts.isoDate || !ts.hour || !ts.minute) {
      errors.push(`${prefix}Weighing Date & Time must be a valid 24-hr DD-MM-YYYY HH:MM timestamp.`);
    }
  }

  return errors;
}

export interface BatchValidationReport {
  errors: string[];
  warnings: string[];
}

export function validateBatchForAction(
  batch: VgmBatch,
  customer: CustomerRecord | null,
  weighbridge: WeighbridgeRecord | null,
  mode: 'single' | 'multi',
  options?: { requireBooking?: boolean },
): BatchValidationReport {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!customer) {
    errors.push('Select a valid Customer / Shipper before proceeding.');
  } else if (customer.isSample) {
    warnings.push(`Selected customer "${customer.name}" is marked as sample placeholder data.`);
  }

  if (!weighbridge) {
    errors.push('Select a valid Weighbridge before proceeding.');
  } else {
    if (weighbridge.isSample) {
      warnings.push(`Selected weighbridge "${weighbridge.name}" is marked as sample placeholder data.`);
    }
    if (doesAddressOverflow3x35(weighbridge.address)) {
      warnings.push('Weighbridge address exceeds 3×35 chars and will be truncated on ODeX autofill.');
    }
  }

  if (options?.requireBooking && !batch.bookingNo.trim()) {
    errors.push('Booking No. is required.');
  }

  const safeIdx = clampActiveIndex(batch.activeIndex, batch.rows.length);
  const rowsToCheck =
    mode === 'multi'
      ? batch.rows.map((row, idx) => ({ row, num: idx + 1 }))
      : batch.rows[safeIdx]
        ? [{ row: batch.rows[safeIdx], num: undefined }]
        : [];

  if (rowsToCheck.length === 0) {
    errors.push('At least one container row is required.');
  }

  const seenContainers = new Set<string>();
  for (const { row, num } of rowsToCheck) {
    errors.push(...validateRowForSubmission(row, batch.method, num));
    const normContainer = row.containerNo.trim().toUpperCase();
    if (mode === 'multi' && normContainer) {
      if (seenContainers.has(normContainer)) {
        warnings.push(`Duplicate container number ${normContainer} in batch.`);
      }
      seenContainers.add(normContainer);
    }
    if (isValidContainerNo(row.containerNo) && !isIso6346CheckDigitValid(row.containerNo)) {
      const label = num ? `#${num} (${row.containerNo})` : row.containerNo;
      warnings.push(`ISO 6346 check digit mismatch on ${label}. Verify digits if unintended.`);
    }
  }

  return { errors, warnings };
}
