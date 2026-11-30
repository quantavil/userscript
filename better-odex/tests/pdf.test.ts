import { describe, expect, it } from 'bun:test';
import type { jsPDF } from 'jspdf';
import type { CustomerRecord, VgmBatch, WeighbridgeRecord } from '../src/domain/types';
import { buildMultiVgmDoc, buildSingleVgmDoc, finishVgmPdf } from '../src/pdf/vgm';

const CUST: CustomerRecord = {
  id: 'c1',
  name: 'DELTA ELECTRONICS INDIA PRIVATE LIMITED',
  regType: 'IEC No',
  regNo: '0508083010',
  authorizedOfficial: 'BHARAT ARORA - MANAGER',
  contactNo: '9897042267',
  footerText: 'Regd Office: Chennai',
  logoDataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC',
  sealDataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC',
};

const WB: WeighbridgeRecord = {
  id: 'w1',
  regNo: 'WB-01',
  name: 'ANSHIKA DHARAM KANTA',
  address: 'SECTOR 5 SIDCUL RUDRAPUR',
};

const BATCH: VgmBatch = {
  shippingLineId: '12',
  shippingLineName: 'MSC',
  bookingNo: 'EBKG19519591',
  customerId: 'c1',
  weighbridgeId: 'w1',
  method: '1',
  activeIndex: 0,
  rows: [
    {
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
      status: 'pending',
    },
  ],
};

// Page streams stay uncompressed until output(), so the drawn text can be asserted directly.
const textOf = (doc: jsPDF) => (doc.internal as unknown as { pages: string[][] }).pages.flat().join('\n');

describe('VGM PDFs', () => {
  it('writes real text and shows cargo+tare only on an exact sum match', () => {
    const match = textOf(buildSingleVgmDoc(BATCH, BATCH.rows[0], CUST, WB));
    expect(match).toContain('(TXGU8834456) Tj');
    expect(match).toContain('5010 Kgs + 3700 Kgs = 8710 Kgs');

    const mismatch = textOf(buildSingleVgmDoc(BATCH, { ...BATCH.rows[0], cargoWt: '5000' }, CUST, WB));
    expect(mismatch).not.toContain('5000 Kgs + 3700 Kgs');
  });

  it('orders multi rows 7->8 and flows long batches onto more pages', () => {
    const multi = textOf(buildMultiVgmDoc(BATCH, CUST, WB));
    expect(multi.indexOf('7* Weighbridge')).toBeGreaterThan(-1);
    expect(multi.indexOf('8* Method')).toBeGreaterThan(multi.indexOf('7* Weighbridge'));

    const rows = Array.from({ length: 60 }, (_, i) => ({ ...BATCH.rows[0], id: String(i) }));
    const pdf = finishVgmPdf(buildMultiVgmDoc({ ...BATCH, rows }, CUST, WB), 'x.pdf');
    expect(pdf.pageCount).toBeGreaterThan(1);
    expect(pdf.blob.size).toBeLessThan(200_000);
  });

  it('rejects characters the built-in font would garble', () => {
    expect(() => buildSingleVgmDoc(BATCH, BATCH.rows[0], { ...CUST, name: 'शर्मा' }, WB)).toThrow('cannot print');
  });
});
