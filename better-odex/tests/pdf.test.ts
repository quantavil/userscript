import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { IGNORE_NORMALIZE_ATTR } from '../src/domain/constants';
import type { CustomerRecord, VgmBatch, WeighbridgeRecord } from '../src/domain/types';
import { renderElementToPdf } from '../src/pdf/engine';
import { buildMultiVgmElement, buildMultiVgmHtml, buildSingleVgmHtml } from '../src/pdf/templates';

const CUST: CustomerRecord = {
  id: 'c1',
  name: 'DELTA ELECTRONICS INDIA PRIVATE LIMITED',
  regType: 'IEC No',
  regNo: '0508083010',
  authorizedOfficial: 'BHARAT ARORA - MANAGER',
  contactNo: '9897042267',
  footerText: 'Regd Office: Chennai',
  logoDataUrl: 'data:image/png;base64,AAA',
  sealDataUrl: 'data:image/png;base64,BBB',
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

describe('PDF templates & 2 MB step-down engine', () => {
  let prevDoc: unknown;
  let prevWin: unknown;

  beforeEach(() => {
    const win = new Window({ url: 'https://in.odexglobal.com/' });
    prevDoc = globalThis.document;
    prevWin = globalThis.window;
    Object.assign(globalThis, { document: win.document, window: win });
  });

  afterEach(() => {
    Object.assign(globalThis, { document: prevDoc, window: prevWin });
  });

  it('gates cargo+tare breakdown strictly on exact sum match & orders multi rows 7->8', () => {
    const htmlMatch = buildSingleVgmHtml(BATCH, BATCH.rows[0], CUST, WB);
    expect(htmlMatch).toContain('5010 Kgs + 3700 Kgs = 8710 Kgs');
    expect(htmlMatch).toContain('max-width:100%;max-height:76px');

    const mismatchRow = { ...BATCH.rows[0], cargoWt: '5000' };
    const htmlMismatch = buildSingleVgmHtml(BATCH, mismatchRow, CUST, WB);
    expect(htmlMismatch).not.toContain('5000 Kgs + 3700 Kgs');

    const multiHtml = buildMultiVgmHtml(BATCH, CUST, WB);
    const idx7 = multiHtml.indexOf('7* Weighbridge');
    const idx8 = multiHtml.indexOf('8* Method');
    expect(idx7).toBeGreaterThan(-1);
    expect(idx8).toBeGreaterThan(idx7);

    const el = buildMultiVgmElement(BATCH, CUST, WB);
    expect(el.getAttribute(IGNORE_NORMALIZE_ATTR)).toBe('1');
    el.remove();
  });

  it('captures DOM once and steps quality/scale down until under 2 MB budget', async () => {
    let captureCount = 0;
    const attempts: number[] = [];

    const mockCanvas = { width: 1000, height: 1400 } as HTMLCanvasElement;
    const el = globalThis.document.createElement('div');

    const result = await renderElementToPdf(
      {
        element: el,
        filename: 'test.pdf',
        orientation: 'portrait',
        widthPx: 780,
        maxBytes: 1_900_000,
      },
      {
        captureCanvas: async () => {
          captureCount += 1;
          return mockCanvas;
        },
        scaleCanvas: (src, factor) =>
          ({
            width: Math.round(src.width * factor),
            height: Math.round(src.height * factor),
          }) as HTMLCanvasElement,
        buildPdfFromCanvas: (canvas, _orientation, quality) => {
          attempts.push(quality);
          const size = canvas.width < 900 && quality <= 0.74 ? 1_200_000 : 2_400_000;
          return {
            blob: new Blob([new Uint8Array(size)], { type: 'application/pdf' }),
            pageCount: 1,
          };
        },
      },
    );

    expect(captureCount).toBe(1);
    expect(attempts).toEqual([0.92, 0.8, 0.74]);
    expect(result.blob.size).toBe(1_200_000);
  });

  it('throws clear error if PDF remains > 2 MB at maximum compression', async () => {
    const el = globalThis.document.createElement('div');
    await expect(
      renderElementToPdf(
        {
          element: el,
          filename: 'huge.pdf',
          orientation: 'portrait',
          widthPx: 780,
          maxBytes: 1_900_000,
        },
        {
          captureCanvas: async () => ({ width: 1000, height: 1400 }) as HTMLCanvasElement,
          scaleCanvas: () => ({ width: 640, height: 896 }) as HTMLCanvasElement,
          buildPdfFromCanvas: () => ({
            blob: new Blob([new Uint8Array(2_100_000)], { type: 'application/pdf' }),
            pageCount: 1,
          }),
        },
      ),
    ).rejects.toThrow("exceeds ODeX's 2 MB upload limit");
  });
});
