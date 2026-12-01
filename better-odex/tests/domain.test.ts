import { describe, expect, it } from 'bun:test';
import {
  cloneRowForNewContainer,
  computeBatchTotals,
  normalizeBatchState,
  patchContainerRow,
  removeContainerRow,
} from '../src/domain/batch';
import { SAMPLE_CUSTOMER, SAMPLE_WEIGHBRIDGE } from '../src/domain/constants';
import {
  buildWeighingTimestamp,
  doesAddressOverflow3x35,
  formatWeight,
  hasMatchingMethodBreakdown,
  normalizeTime24Hour,
  parseTime24Input,
  parseWeighingTimestamp,
  parseWeight,
  sanitizeContainerNo,
  splitAddressLines,
  summarizeContainerSizes,
} from '../src/domain/formatters';
import type { VgmBatch } from '../src/domain/types';
import {
  isIso6346CheckDigitValid,
  isOverCscLimit,
  isValidContainerNo,
  validateBatchForAction,
  validateRowForSubmission,
} from '../src/domain/validators';
import { buildVgmDocumentModel } from '../src/domain/vgmDocument';

describe('domain validators & formatters', () => {
  it('parses weights safely with commas and rejects NaN', () => {
    expect(parseWeight('8,710')).toBe(8710);
    expect(parseWeight(' 12,345.5 ')).toBe(12345.5);
    expect(Number.isNaN(parseWeight('8,710abc'))).toBe(true);
    expect(Number.isNaN(parseWeight(''))).toBe(true);
    expect(formatWeight('8,710')).toBe('8710 Kgs');
    expect(isOverCscLimit('33,000', '32,500')).toBe(true);
    expect(isOverCscLimit('8,710', '32500')).toBe(false);
  });

  it('sanitizes spaced pasted container numbers without early truncation', () => {
    expect(sanitizeContainerNo(' txgu  8834456 ')).toBe('TXGU8834456');
    expect(isValidContainerNo('TXGU8834456')).toBe(true);
    expect(isValidContainerNo('12345678901')).toBe(false);
    expect(isIso6346CheckDigitValid('MSKU3883180')).toBe(false);
    expect(isIso6346CheckDigitValid('CSQU3054383')).toBe(true);
  });

  it('requires UN No and IMDG Class for HAZ cargo and validates all multi rows', () => {
    const hazRow = cloneRowForNewContainer({
      id: '1',
      containerNo: 'TXGU8834456',
      containerSize: '1X40',
      containerType: 'HC',
      cargoType: 'HAZ',
      cscMaxWt: '32500',
      cargoWt: '',
      tareWt: '',
      vgmWt: '8710',
      weighBridgeSlip: '57884',
      weighingDateTime: '19-11-2026 16:11',
      unNo: '',
      imdgClass: '',
      status: 'pending',
    });
    hazRow.containerNo = 'TXGU8834456';
    hazRow.vgmWt = '8710';

    const rowErrors = validateRowForSubmission(hazRow, '1', 1);
    expect(rowErrors.some((e) => e.includes('UN No.'))).toBe(true);
    expect(rowErrors.some((e) => e.includes('IMDG Class'))).toBe(true);

    const batch: VgmBatch = {
      shippingLineId: '12',
      shippingLineName: 'MSC',
      bookingNo: 'EBKG195',
      customerId: SAMPLE_CUSTOMER.id,
      weighbridgeId: SAMPLE_WEIGHBRIDGE.id,
      method: '1',
      activeIndex: 0,
      rows: [
        { ...hazRow, cargoType: 'GEN', vgmWt: '8,710' },
        { ...hazRow, id: '2', containerNo: '', vgmWt: 'bad-weight' },
      ],
    };

    const singleReport = validateBatchForAction(batch, SAMPLE_CUSTOMER, SAMPLE_WEIGHBRIDGE, 'single');
    expect(singleReport.errors).toEqual([]);
    expect(singleReport.warnings.some((w) => w.includes('sample placeholder'))).toBe(true);

    const multiReport = validateBatchForAction(batch, SAMPLE_CUSTOMER, SAMPLE_WEIGHBRIDGE, 'multi');
    expect(multiReport.errors.some((e) => e.includes('Container #2'))).toBe(true);
  });

  it('wraps weighbridge addresses into 3x35 lines and detects overflow', () => {
    const addr = 'ANSHIKA DHARAM KANTA, SECTOR-5, IIE SIDCUL PANTNAGAR, RUDRAPUR';
    const lines = splitAddressLines(addr);
    expect(lines[0].length).toBeLessThanOrEqual(35);
    expect(lines[1].length).toBeLessThanOrEqual(35);
    expect(lines[2].length).toBeLessThanOrEqual(35);
    expect(doesAddressOverflow3x35('A'.repeat(120))).toBe(true);
  });

  it('summarizes container sizes and detects matching breakdown cleanly', () => {
    const r1 = {
      id: '1',
      containerNo: 'TXGU8834456',
      containerSize: '1X40',
      containerType: 'HC',
      cargoType: 'GEN',
      cscMaxWt: '32500',
      cargoWt: '5010',
      tareWt: '3700',
      vgmWt: '8710',
      weighBridgeSlip: '57884',
      weighingDateTime: '19-11-2026 16:11',
      unNo: '',
      imdgClass: '',
      status: 'pending' as const,
    };
    expect(hasMatchingMethodBreakdown(r1)).toBe(true);
    expect(hasMatchingMethodBreakdown({ ...r1, cargoWt: '5000' })).toBe(false);
    expect(hasMatchingMethodBreakdown({ ...r1, cargoWt: '5010.04' })).toBe(false);
    expect(summarizeContainerSizes([r1, r1])).toBe("2 X 40' HC");
  });

  it('converts AM/PM timestamps to 24-hour clock, parses typed 24-hr input, and rejects invalid dates', () => {
    expect(normalizeTime24Hour('19-11-2026 04:11 PM')).toBe('19-11-2026 16:11');
    expect(normalizeTime24Hour('19-11-2026 12:05 AM')).toBe('19-11-2026 00:05');
    expect(normalizeTime24Hour('19-11-2026 12:30 PM')).toBe('19-11-2026 12:30');
    expect(normalizeTime24Hour('19/11/2026 4:05:09 pm')).toBe('19/11/2026 16:05:09');
    expect(normalizeTime24Hour('19-11-2026 16:11')).toBe('19-11-2026 16:11');

    expect(parseTime24Input('1430')).toBe('14:30');
    expect(parseTime24Input('930')).toBe('09:30');
    expect(parseTime24Input('4:11 PM')).toBe('16:11');
    expect(parseTime24Input('25:00')).toBeNull();
    expect(parseTime24Input('12:99')).toBeNull();
    expect(parseTime24Input('')).toBe('');

    expect(parseWeighingTimestamp('29-11-2026 04:11 PM')).toEqual({
      isoDate: '2026-11-29',
      hour: '16',
      minute: '11',
    });
    expect(parseWeighingTimestamp('2026-11-30T14:30')).toEqual({
      isoDate: '2026-11-30',
      hour: '14',
      minute: '30',
    });
    expect(parseWeighingTimestamp('31-02-2026 10:00').isoDate).toBe('');
    expect(buildWeighingTimestamp('2026-11-29', '00', '03')).toBe('29-11-2026 00:03');
    expect(buildWeighingTimestamp('2026-02-31', '10', '00')).toBe('');
    expect(buildWeighingTimestamp('', '16', '11')).toBe('');
  });

  it('validates Method-2 sum mismatch, clamps negative activeIndex, and warns on duplicate containers', () => {
    const base = normalizeBatchState(null).rows[0];
    const row = { ...base, containerNo: 'CSQU3054383', cargoWt: '5000', tareWt: '3700', vgmWt: '9000' };
    expect(validateRowForSubmission(row, '2').some((e) => e.includes('Cargo + Tare'))).toBe(true);
    expect(
      validateRowForSubmission({ ...row, weighingDateTime: '29-11-2026 25:00' }, '1').some((e) =>
        e.includes('Weighing Date & Time'),
      ),
    ).toBe(true);

    const batch: VgmBatch = {
      shippingLineId: '12',
      shippingLineName: 'MSC',
      bookingNo: 'EBKG1',
      customerId: SAMPLE_CUSTOMER.id,
      weighbridgeId: SAMPLE_WEIGHBRIDGE.id,
      method: '1',
      activeIndex: -1,
      rows: [
        { ...row, vgmWt: '8700' },
        { ...row, id: 'r2', vgmWt: '8700' },
      ],
    };
    const single = validateBatchForAction(batch, SAMPLE_CUSTOMER, SAMPLE_WEIGHBRIDGE, 'single');
    expect(single.errors).toEqual([]);

    const multi = validateBatchForAction(batch, SAMPLE_CUSTOMER, SAMPLE_WEIGHBRIDGE, 'multi');
    expect(multi.warnings.some((w) => w.includes('Duplicate container number CSQU3054383'))).toBe(true);
  });

  it('builds consistent 45ft/53ft short size labels and hides 0 KG cargo total when cargo weights are absent', () => {
    const base = normalizeBatchState(null).rows[0];
    const batch: VgmBatch = {
      shippingLineId: '12',
      shippingLineName: 'MSC',
      bookingNo: 'EBKG1',
      customerId: SAMPLE_CUSTOMER.id,
      weighbridgeId: SAMPLE_WEIGHBRIDGE.id,
      method: '1',
      activeIndex: 0,
      rows: [
        { ...base, containerNo: 'CSQU3054383', containerSize: '1X45', containerType: 'GPC', vgmWt: '9000' },
      ],
    };
    const model = buildVgmDocumentModel('multi', batch, SAMPLE_CUSTOMER, SAMPLE_WEIGHBRIDGE);
    expect(model.containerDetails?.rows[0][3]).toBe("45' GP");
    expect(model.containerDetails?.totalCargoValue).toBe('-');
  });
});

describe('batch state helpers', () => {
  it('auto-sums only when both cargo and tare > 0 and resets filled on edit', () => {
    const row = normalizeBatchState(null).rows[0];
    row.status = 'filled';
    row.vgmWt = '8710';

    const partial = patchContainerRow(row, { cargoWt: '5010' });
    expect(partial.vgmWt).toBe('8710');
    expect(partial.status).toBe('pending');

    const summed = patchContainerRow(partial, { tareWt: '3700' });
    expect(summed.vgmWt).toBe('8710');
  });

  it('shifts activeIndex correctly when deleting rows above it', () => {
    const b0 = normalizeBatchState(null);
    const r1 = { ...b0.rows[0], id: 'r1', containerNo: 'AAAA1111111' };
    const r2 = { ...b0.rows[0], id: 'r2', containerNo: 'BBBB2222222' };
    const r3 = { ...b0.rows[0], id: 'r3', containerNo: 'CCCC3333333' };
    const next = removeContainerRow({ ...b0, rows: [r1, r2, r3], activeIndex: 2 }, 0);
    expect(next.activeIndex).toBe(1);
    expect(next.rows[next.activeIndex].containerNo).toBe('CCCC3333333');
    expect(computeBatchTotals([{ ...r1, vgmWt: '8,710' }, { ...r2, vgmWt: '9000' }]).totalVgm).toBe(17710);
  });

  it('clears weight, container number, and slip when duplicating container specs', () => {
    const src = {
      id: '1',
      containerNo: 'TXGU8834456',
      containerSize: '1X40',
      containerType: 'HC',
      cargoType: 'GEN',
      cscMaxWt: '32500',
      cargoWt: '5010',
      tareWt: '3700',
      vgmWt: '8710',
      weighBridgeSlip: '57884',
      weighingDateTime: '19-11-2026 16:11',
      unNo: '',
      imdgClass: '',
      status: 'done' as const,
    };
    const cloned = cloneRowForNewContainer(src);
    expect(cloned.containerNo).toBe('');
    expect(cloned.vgmWt).toBe('');
    expect(cloned.cargoWt).toBe('');
    expect(cloned.tareWt).toBe('');
    expect(cloned.weighBridgeSlip).toBe('');
    expect(cloned.status).toBe('pending');
    expect(cloned.containerSize).toBe('1X40');
    expect(cloned.cscMaxWt).toBe('32500');
  });

  it('normalizes malformed row entries safely without crashing', () => {
    const messy = normalizeBatchState({
      rows: [null as unknown as VgmBatch['rows'][0], { containerNo: undefined as unknown as string, status: 'done' }],
    });
    expect(messy.rows.length).toBe(2);
    expect(messy.rows[0].containerNo).toBe('');
    expect(messy.rows[1].status).toBe('done');
  });
});
