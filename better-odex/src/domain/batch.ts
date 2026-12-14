import { formatTimestampDDMMYYYYHHMM, parseWeight } from './formatters';
import type { VgmBatch, VgmContainerRow } from './types';

export function createEmptyRow(overrides: Partial<VgmContainerRow> = {}): VgmContainerRow {
  return {
    id: `row_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    containerNo: '',
    containerSize: '1X40',
    containerType: 'HC',
    cargoType: 'GEN',
    cscMaxWt: '32500',
    cargoWt: '',
    tareWt: '',
    vgmWt: '',
    weighBridgeSlip: '',
    weighingDateTime: formatTimestampDDMMYYYYHHMM(),
    unNo: '',
    imdgClass: '',
    status: 'pending',
    ...overrides,
  };
}

/** Clones shared container specifications while clearing per-container identifiers, weights, and weighbridge slip. */
export function cloneRowForNewContainer(source: VgmContainerRow): VgmContainerRow {
  return createEmptyRow({
    containerSize: source.containerSize,
    containerType: source.containerType,
    cargoType: source.cargoType,
    cscMaxWt: source.cscMaxWt,
    unNo: source.cargoType === 'HAZ' ? source.unNo : '',
    imdgClass: source.cargoType === 'HAZ' ? source.imdgClass : '',
    weighingDateTime: formatTimestampDDMMYYYYHHMM(),
    status: 'pending',
  });
}

/** True once the operator has keyed anything meaningful into a row (used to guard destructive replacement). */
export function rowHasData(row: VgmContainerRow): boolean {
  return Boolean(row.containerNo || row.vgmWt || row.weighBridgeSlip);
}

export function clampActiveIndex(index: number, length: number): number {
  if (length <= 0) return 0;
  return Math.max(0, Math.min(index, length - 1));
}

export function computeBatchTotals(rows: VgmContainerRow[]): {
  count: number;
  totalCargo: number;
  totalTare: number;
  totalVgm: number;
} {
  let totalCargo = 0;
  let totalTare = 0;
  let totalVgm = 0;
  for (const r of rows) {
    const c = parseWeight(r.cargoWt);
    const t = parseWeight(r.tareWt);
    const v = parseWeight(r.vgmWt);
    if (c > 0) totalCargo += c;
    if (t > 0) totalTare += t;
    if (v > 0) totalVgm += v;
  }
  return {
    count: rows.length,
    totalCargo: Number(totalCargo.toFixed(2)),
    totalTare: Number(totalTare.toFixed(2)),
    totalVgm: Number(totalVgm.toFixed(2)),
  };
}

export function findNextPendingIndex(rows: VgmContainerRow[]): number {
  const idx = rows.findIndex((r) => r.status === 'pending');
  return Math.max(idx, 0);
}

export function patchContainerRow(row: VgmContainerRow, patch: Partial<VgmContainerRow>): VgmContainerRow {
  const next: VgmContainerRow = { ...row, ...patch };
  if ('tareWt' in patch || 'cargoWt' in patch) {
    const t = parseWeight(next.tareWt);
    const c = parseWeight(next.cargoWt);
    // Only auto-calculate when both positive weights are provided; never clobber weighed VGM on partial input.
    if (t > 0 && c > 0) {
      next.vgmWt = String(Number((t + c).toFixed(2)));
    }
  }
  if (!('status' in patch) && row.status === 'filled') {
    next.status = 'pending';
  }
  return next;
}

export function removeContainerRow(batch: VgmBatch, indexToRemove: number): VgmBatch {
  if (batch.rows.length <= 1) return batch;
  const rows = batch.rows.filter((_, idx) => idx !== indexToRemove);
  let activeIndex = batch.activeIndex;
  if (indexToRemove < activeIndex) {
    activeIndex -= 1;
  }
  activeIndex = clampActiveIndex(activeIndex, rows.length);
  return { ...batch, rows, activeIndex };
}

export function resetFilledStatuses(rows: VgmContainerRow[]): VgmContainerRow[] {
  return rows.map((row) => (row.status === 'filled' ? { ...row, status: 'pending' } : row));
}

function asStr(val: unknown, fallback = ''): string {
  return typeof val === 'string' ? val : fallback;
}

export function normalizeBatchState(raw: Partial<VgmBatch> | null | undefined): VgmBatch {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.rows) || raw.rows.length === 0) {
    return {
      shippingLineId: '',
      shippingLineName: '',
      bookingNo: '',
      customerId: '',
      weighbridgeId: '',
      method: '1',
      activeIndex: 0,
      rows: [createEmptyRow()],
    };
  }
  const rows: VgmContainerRow[] = raw.rows.map((item) => {
    const r = item && typeof item === 'object' ? (item as Partial<VgmContainerRow>) : {};
    const defaults = createEmptyRow();
    return {
      id: asStr(r.id, defaults.id) || defaults.id,
      containerNo: asStr(r.containerNo),
      containerSize: asStr(r.containerSize, defaults.containerSize) || defaults.containerSize,
      containerType: asStr(r.containerType, defaults.containerType) || defaults.containerType,
      cargoType: asStr(r.cargoType, defaults.cargoType) || defaults.cargoType,
      cscMaxWt: asStr(r.cscMaxWt, defaults.cscMaxWt),
      cargoWt: asStr(r.cargoWt),
      tareWt: asStr(r.tareWt),
      vgmWt: asStr(r.vgmWt),
      weighBridgeSlip: asStr(r.weighBridgeSlip),
      weighingDateTime: asStr(r.weighingDateTime, defaults.weighingDateTime),
      unNo: asStr(r.unNo),
      imdgClass: asStr(r.imdgClass),
      status: r.status === 'done' || r.status === 'filled' ? r.status : 'pending',
    };
  });
  return {
    shippingLineId: asStr(raw.shippingLineId),
    shippingLineName: asStr(raw.shippingLineName),
    bookingNo: asStr(raw.bookingNo),
    customerId: asStr(raw.customerId),
    weighbridgeId: asStr(raw.weighbridgeId),
    method: raw.method === '2' ? '2' : '1',
    activeIndex: clampActiveIndex(typeof raw.activeIndex === 'number' && Number.isFinite(raw.activeIndex) ? raw.activeIndex : 0, rows.length),
    rows,
  };
}
