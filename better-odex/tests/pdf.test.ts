import { describe, expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import type { jsPDF } from 'jspdf';
import type { CustomerRecord, VgmBatch, WeighbridgeRecord } from '../src/domain/types';
import { buildVgmDocumentModel } from '../src/domain/vgmDocument';
import { toGeneratedPdf } from '../src/pdf/engine';
import { buildMultiVgmDoc, buildSingleVgmDoc, finishVgmPdf } from '../src/pdf/vgm';
import { generateVgmDocx } from '../src/pdf/vgmDocx';

async function unzipBlobEntries(blob: Blob): Promise<Record<string, Uint8Array>> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out: Record<string, Uint8Array> = {};
  const td = new TextDecoder();

  // Locate End of Central Directory (PK\x05\x06) to read exact compressed sizes safely even when data descriptors are set.
  let eocd = -1;
  for (let i = bytes.length - 22; i >= 0; i -= 1) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('Invalid ZIP: missing EOCD');
  const cdOffset = view.getUint32(eocd + 16, true);
  const entryCount = view.getUint16(eocd + 10, true);

  let pos = cdOffset;
  for (let i = 0; i < entryCount; i += 1) {
    if (view.getUint32(pos, true) !== 0x02014b50) break;
    const method = view.getUint16(pos + 10, true);
    const compSize = view.getUint32(pos + 20, true);
    const nameLen = view.getUint16(pos + 28, true);
    const extraLen = view.getUint16(pos + 30, true);
    const commentLen = view.getUint16(pos + 32, true);
    const localOff = view.getUint32(pos + 42, true);
    const name = td.decode(bytes.subarray(pos + 46, pos + 46 + nameLen));
    pos += 46 + nameLen + extraLen + commentLen;

    const lNameLen = view.getUint16(localOff + 26, true);
    const lExtraLen = view.getUint16(localOff + 28, true);
    const dataStart = localOff + 30 + lNameLen + lExtraLen;
    const slice = bytes.subarray(dataStart, dataStart + compSize);
    if (method === 0) {
      out[name] = slice;
    } else if (method === 8) {
      const ds = new DecompressionStream('deflate-raw');
      const stream = new Blob([new Uint8Array(slice)]).stream().pipeThrough(ds);
      out[name] = new Uint8Array(await new Response(stream).arrayBuffer());
    }
  }
  return out;
}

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

describe('VGM PDFs & DOCXs', () => {
  it('writes real text and shows cargo+tare only on an exact sum match', () => {
    const match = textOf(buildSingleVgmDoc(BATCH, BATCH.rows[0], CUST, WB));
    expect(match).toContain('(TXGU8834456) Tj');
    expect(match).toContain('5010 Kgs + 3700 Kgs = 8710 Kgs');
    expect(match).toContain('DECLARATION & SIGNATURE');
    expect(match).toContain('Authorized Signatory:');

    const mismatch = textOf(buildSingleVgmDoc(BATCH, { ...BATCH.rows[0], cargoWt: '5000' }, CUST, WB));
    expect(mismatch).not.toContain('5000 Kgs + 3700 Kgs');

    const longSignatory = buildSingleVgmDoc(
      BATCH,
      BATCH.rows[0],
      {
        ...CUST,
        name: 'VERY LONG INTERNATIONAL EXPORTS AND LOGISTICS PRIVATE LIMITED INDIA UNIT II',
        authorizedOfficial: 'MR. VERY LONG AUTHORIZED SIGNATORY NAME - SENIOR EXPORT OPERATIONS MANAGER\u202F',
      },
      WB,
    );
    expect(longSignatory.getNumberOfPages()).toBeGreaterThanOrEqual(1);
  });

  it('builds portrait multi-VGM PDF with corporate blue layout, 24-hour clock, total cargo row, and flows long batches', () => {
    const amPmBatch: VgmBatch = {
      ...BATCH,
      rows: [{ ...BATCH.rows[0], weighingDateTime: '19-11-2026 04:11 PM' }],
    };
    const multiDoc = buildMultiVgmDoc(amPmBatch, CUST, WB);
    expect(multiDoc.internal.pageSize.getHeight()).toBeGreaterThan(multiDoc.internal.pageSize.getWidth());

    const multi = textOf(multiDoc);
    expect(multi).toContain('INFORMATION ABOUT VERIFIED GROSS MASS OF CONTAINER \\(VGM\\)');
    expect(multi).toContain('VGM CONTAINER DETAILS \\(KG\\)');
    expect(multi).toContain('Total Cargo Weight:');
    expect(multi).toContain('5010 KG');
    expect(multi).toContain('DECLARATION & SIGNATURE');
    expect(multi).toContain('19-11-2026 16:11');
    expect(multi).not.toContain('PM');

    const rows = Array.from({ length: 60 }, (_, i) => ({ ...BATCH.rows[0], id: String(i) }));
    const pdf = finishVgmPdf(buildMultiVgmDoc({ ...BATCH, rows }, CUST, WB), 'x.pdf');
    expect(pdf.pageCount).toBeGreaterThan(1);
    expect(pdf.blob.size).toBeLessThan(200_000);
  });

  it('generates identical single and multi DOCX files with navy/blue theme, portrait A4, 24-hour times, and embedded images', async () => {
    const multiBatch: VgmBatch = {
      ...BATCH,
      rows: [
        BATCH.rows[0],
        {
          ...BATCH.rows[0],
          id: '2',
          containerNo: 'MSKU1234567',
          containerSize: '1X45',
          cargoWt: '6000',
          vgmWt: '9700',
          weighBridgeSlip: '57885',
          weighingDateTime: '19-11-2026 11:30 PM',
        },
      ],
    };
    const multiCust: CustomerRecord = { ...CUST, footerText: 'Line 1 Office\nLine 2 Factory' };

    const singleFile = await generateVgmDocx('single', multiBatch, multiBatch.rows[0], multiCust, WB, 'single.docx');
    const multiFile = await generateVgmDocx('multi', multiBatch, undefined, multiCust, WB, 'multi.docx');

    expect(singleFile.filename).toBe('single.docx');
    expect(multiFile.filename).toBe('multi.docx');

    const decodeXml = (s: string) =>
      s
        .replaceAll('&amp;', '&')
        .replaceAll('&apos;', "'")
        .replaceAll('&quot;', '"')
        .replaceAll('&lt;', '<')
        .replaceAll('&gt;', '>');
    const singleFiles = await unzipBlobEntries(singleFile.blob);
    const singleXmlRaw = new TextDecoder().decode(singleFiles['word/document.xml']);
    const singleXml = decodeXml(singleXmlRaw);
    const singleModel = buildVgmDocumentModel('single', multiBatch, CUST, WB, multiBatch.rows[0]);
    for (const [, label, val] of singleModel.particulars) {
      expect(singleXml).toContain(label);
      expect(singleXml).toContain(val.split('\n')[0]);
    }
    expect(singleXml).not.toContain('VGM CONTAINER DETAILS (KG)');

    const multiFiles = await unzipBlobEntries(multiFile.blob);
    const multiXmlRaw = new TextDecoder().decode(multiFiles['word/document.xml']);
    const multiXml = decodeXml(multiXmlRaw);

    // Embedded logo + seal images
    expect(Object.keys(multiFiles).some((k) => k.startsWith('word/media/'))).toBe(true);
    // Corporate palette colors & structural parity with multi PDF
    expect(multiXmlRaw).toContain('1F3864');
    expect(multiXmlRaw).toContain('215F9A');
    expect(multiXmlRaw).toContain('D9E2F3');
    expect(multiXmlRaw).toContain('E8EFF7');
    expect(multiXml).toContain('VGM CONTAINER DETAILS (KG)');
    expect(multiXml).toContain('Total Cargo Weight:');
    expect(multiXml).toContain('11010 KG');
    expect(multiXml).toContain('DECLARATION & SIGNATURE');
    expect(multiXml).toContain('19-11-2026 23:30');
    expect(multiXml).not.toContain('11:30 PM');
    expect(multiXml).toContain("45' HC");
    expect(multiXml).toContain('Line 1 Office');
    expect(multiXml).toContain('Line 2 Factory');

    // Same model fields as PDF
    const multiModel = buildVgmDocumentModel('multi', multiBatch, multiCust, WB);
    for (const [, label, val] of multiModel.particulars) {
      expect(multiXml).toContain(label);
      expect(multiXml).toContain(val);
    }
  });

  it('emits VGM PDFs with portrait A4 MediaBox and built-in selectable Helvetica text', async () => {
    const pdf = finishVgmPdf(buildMultiVgmDoc(BATCH, CUST, WB), 'VGM_MULTI.pdf');
    expect(pdf.pageCount).toBe(1);
    const bytes = new Uint8Array(await pdf.blob.arrayBuffer());
    const raw = new TextDecoder('latin1').decode(bytes);
    expect(raw).toMatch(/\/MediaBox \[0 0 595\.2\d* 841\.8\d*\]/);
    expect(raw).toContain('/BaseFont /Helvetica');
  });

  it('rejects characters the built-in font would garble', () => {
    expect(() => buildSingleVgmDoc(BATCH, BATCH.rows[0], { ...CUST, name: 'शर्मा' }, WB)).toThrow('cannot print');
  });

  it('sanitizes filenames and attaches download anchor to document.body when saving', () => {
    const win = new Window({ url: 'https://in.odexglobal.com/' });
    const prevDoc = globalThis.document;
    const prevCreateUrl = URL.createObjectURL;
    globalThis.document = win.document as unknown as Document;

    let clicked = false;
    let wasAttachedDuringClick = false;
    const origCreate = win.document.createElement.bind(win.document);
    win.document.createElement = ((tag: string) => {
      const el = origCreate(tag);
      if (tag === 'a') {
        el.click = () => {
          clicked = true;
          wasAttachedDuringClick = el.parentNode === win.document.body;
        };
      }
      return el;
    }) as typeof win.document.createElement;
    URL.createObjectURL = () => 'blob:mock';

    try {
      const pdf = toGeneratedPdf(new Blob(['%PDF'], { type: 'application/pdf' }), 'VGM_EXP/26/101.pdf', 1);
      expect(pdf.filename).toBe('VGM_EXP_26_101.pdf');
      pdf.save();
      expect(clicked).toBe(true);
      expect(wasAttachedDuringClick).toBe(true);
      expect(win.document.body.querySelector('a')).toBeNull();
    } finally {
      globalThis.document = prevDoc;
      URL.createObjectURL = prevCreateUrl;
    }
  });
});
