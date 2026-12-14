import { describe, expect, it } from 'bun:test';
import { strToU8, zipSync } from 'fflate';
import type { CustomerRecord, VgmBatch, VgmContainerRow, WeighbridgeRecord } from '../src/domain/types';
import { applyParsedVgm, parseVgmDocument } from '../src/domain/vgmImport';
import { parseWordXml, readDocxText } from '../src/pdf/docxRead';
import { generateVgmDocx } from '../src/pdf/vgmDocx';

const CUST: CustomerRecord = {
  id: 'c1',
  name: 'ACME EXPORTS PVT LTD',
  regType: 'IEC No',
  regNo: '0123456789',
  authorizedOfficial: 'RAHUL SHARMA - MANAGER',
  contactNo: '9800000000',
  footerText: '',
};
const WB: WeighbridgeRecord = {
  id: 'w1',
  regNo: 'WB-1',
  name: 'RIVER ROAD KANTA & FREIGHT',
  address: 'NEAR MILL GATE SAMPLE CITY 244713',
};

function row(overrides: Partial<VgmContainerRow>): VgmContainerRow {
  return {
    id: 'r',
    containerNo: 'BMOU2850772',
    containerSize: '1X20',
    containerType: 'GPC',
    cargoType: 'GEN',
    cscMaxWt: '30480',
    cargoWt: '21530',
    tareWt: '2220',
    vgmWt: '23750',
    weighBridgeSlip: '111921',
    weighingDateTime: '12-12-2026 09:45',
    unNo: '',
    imdgClass: '',
    status: 'pending',
    ...overrides,
  };
}

const BATCH: VgmBatch = {
  shippingLineId: '12',
  shippingLineName: 'MSC',
  bookingNo: 'ebkg 195',
  customerId: 'c1',
  weighbridgeId: 'w1',
  method: '2',
  activeIndex: 0,
  rows: [
    row({}),
    row({ id: 'r2', containerNo: 'CRSU1180310', cargoWt: '21600', tareWt: '2210', vgmWt: '23810', weighBridgeSlip: '112046' }),
  ],
};

const xml = (s: string) => s.replace(/&/g, '&amp;');
const cell = (text: string) => `<w:tc><w:tcPr><w:tcW w:w="1000"/></w:tcPr>${text.split('\n').map((l) => `<w:p><w:pPr/><w:r><w:t xml:space="preserve">${xml(l)}</w:t></w:r></w:p>`).join('')}</w:tc>`;
const tr = (...cells: string[]) => `<w:tr>${cells.map(cell).join('')}</w:tr>`;
const tbl = (...rows: string[]) => `<w:tbl><w:tblPr/>${rows.join('')}</w:tbl>`;

/** Mimics a sheet typed by hand in Word: no booking row, date-only weighing, "HD" container type. */
function manualDocx(): Uint8Array {
  const body =
    '<w:p><w:r><w:t>INFORMATION ABOUT VERIFIED GROSS MASS OF CONTAINER (VGM)</w:t></w:r></w:p>' +
    tbl(
      tr('Sr.No', 'Details of Information', 'Particulars'),
      tr('1*', 'Name of the Shipper', 'SAMPLE TRADERS'),
      tr('2*', 'Shipper Registration / License No (IEC No / CIN No)', '0123456789'),
      tr('5*', 'Container Size (TEU / FUE / Others)', '2 x 20’ HD'),
      tr('6*', 'Maximum Permissible Weight of Container as per CSC Plate', 'AS PER DETAIL'),
      tr('7*', 'Weighbridge Registration No & Address of Weighbridge', 'RIVER ROAD KANTA&FREIGHT\nNEAR MILL GATE SAMPLE CITY 244713'),
      tr('8*', 'Weighing Method (Method-1 / Method-2)', 'Method- 1'),
      tr('12*', 'Type (Normal / Reefer / Hazardous / Others)', 'Normal'),
    ) +
    '<w:p><w:r><w:t>VGM CONTAINER DETAILS (KG)</w:t></w:r></w:p>' +
    tbl(
      tr('S.R.No', 'Booking No', 'Container Number', 'Size', 'Max. Permissible Weight (CSC Plate)', 'Container Tare Weight', 'Cargo Weight \n(KG)', 'Verified Gross Mass (KG)', 'Date of Weighing', 'Weighing Slip No.'),
      tr('1', 'del/0366/2627', 'BMOU2850772', '20’', '30,480', '2220', '21530', '23750', '12-12-2026', '111921'),
      tr('2', 'DEL/0366/2627', 'CRSU1180310', '20’', '30480', '2210', '21600', '23810', '14/12/2026', '112046'),
    ) +
    tbl(tr('Total Cargo Weight:', '43130 KG'));
  const documentXml = `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}</w:body></w:document>`;
  return zipSync({ 'word/document.xml': strToU8(documentXml) });
}

describe('VGM DOCX import', () => {
  it('round-trips a multi-container sheet exported by this tool', async () => {
    const file = await generateVgmDocx('multi', BATCH, undefined, CUST, WB, 'multi.docx');
    const parsed = parseVgmDocument(readDocxText(new Uint8Array(await file.blob.arrayBuffer())));

    expect(parsed.bookingNo).toBe('EBKG 195');
    expect(parsed.method).toBe('2');
    expect(parsed.shipperName).toBe(CUST.name);
    expect(parsed.rows.map((r) => r.containerNo)).toEqual(['BMOU2850772', 'CRSU1180310']);
    expect(parsed.rows[1]).toMatchObject({
      containerSize: '1X20',
      containerType: 'GPC',
      cscMaxWt: '30480',
      cargoWt: '21600',
      tareWt: '2210',
      vgmWt: '23810',
      weighBridgeSlip: '112046',
      weighingDateTime: '12-12-2026 09:45',
    });

    const applied = applyParsedVgm({ ...BATCH, customerId: '', weighbridgeId: '' }, parsed, [CUST], [WB]);
    expect(applied.batch.customerId).toBe('c1');
    expect(applied.batch.weighbridgeId).toBe('w1');
    expect(applied.warnings).toEqual([]);
  });

  it('round-trips a single-container sheet, including the cargo + tare breakdown', async () => {
    const file = await generateVgmDocx('single', BATCH, BATCH.rows[0], CUST, WB, 'single.docx');
    const parsed = parseVgmDocument(readDocxText(new Uint8Array(await file.blob.arrayBuffer())));

    expect(parsed.rows).toHaveLength(1);
    expect(parsed.bookingNo).toBe('EBKG 195');
    expect(parsed.method).toBe('2');
    expect(parsed.rows[0]).toMatchObject({
      containerNo: 'BMOU2850772',
      containerSize: '1X20',
      containerType: 'GPC',
      cscMaxWt: '30480',
      cargoWt: '21530',
      tareWt: '2220',
      vgmWt: '23750',
      weighBridgeSlip: '111921',
      weighingDateTime: '12-12-2026 09:45',
    });
  });

  it('reads a hand-made Word sheet: per-row bookings, date-only weighing, aliases and thousands separators', () => {
    const parsed = parseVgmDocument(readDocxText(manualDocx()));

    expect(parsed.bookingNo).toBe('DEL/0366/2627');
    expect(parsed.method).toBe('1');
    expect(parsed.weighbridgeText).toContain('RIVER ROAD KANTA&FREIGHT');
    expect(parsed.rows).toHaveLength(2);
    expect(parsed.rows[0]).toMatchObject({
      containerNo: 'BMOU2850772',
      containerSize: '1X20',
      containerType: 'GPC',
      cscMaxWt: '30480',
      cargoWt: '21530',
      tareWt: '2220',
      vgmWt: '23750',
      weighingDateTime: '12-12-2026',
    });
    expect(parsed.rows[1].weighingDateTime).toBe('14-12-2026');
    expect(parsed.warnings.some((w) => w.includes('"HD"'))).toBe(true);
    expect(parsed.warnings.some((w) => w.includes('no time for 2'))).toBe(true);

    const applied = applyParsedVgm(
      { ...BATCH, customerId: 'keep', weighbridgeId: '' },
      parsed,
      [{ ...CUST, id: 'c9', name: 'Sample Traders', regNo: '0123456789' }],
      [WB],
    );
    // "&" spacing differs between the sheet and the master record; matching ignores punctuation.
    expect(applied.batch.weighbridgeId).toBe('w1');
    expect(applied.batch.customerId).toBe('c9');
    expect(applied.batch.activeIndex).toBe(0);
    expect(applied.batch.shippingLineId).toBe('12');
  });

  it('keeps the current selection and warns when the shipper or weighbridge is unknown', () => {
    const parsed = parseVgmDocument(readDocxText(manualDocx()));
    const other = { ...CUST, name: 'OTHER CO', regNo: '9999999999' };
    const applied = applyParsedVgm({ ...BATCH, customerId: 'keep', weighbridgeId: 'keepwb' }, parsed, [other], []);
    expect(applied.batch.customerId).toBe('keep');
    expect(applied.batch.weighbridgeId).toBe('keepwb');
    expect(applied.warnings.some((w) => w.includes('SAMPLE TRADERS'))).toBe(true);
    expect(applied.warnings.some((w) => w.includes('not in Weighbridges'))).toBe(true);
  });

  it('rejects files that are not usable Word sheets with a readable message', () => {
    expect(() => readDocxText(strToU8('plain text, not a zip'))).toThrow('not a .docx');
    expect(() => readDocxText(zipSync({ 'readme.txt': strToU8('x') }))).toThrow('no readable document body');
    const empty = zipSync({ 'word/document.xml': strToU8('<w:document><w:body><w:p><w:r><w:t>hello</w:t></w:r></w:p></w:body></w:document>') });
    expect(() => parseVgmDocument(readDocxText(empty))).toThrow('No containers were found');
  });

  it('decodes XML entities and ignores nested-table structure when reading cells', () => {
    const content = parseWordXml(
      `<w:body>${tbl(`<w:tr><w:tc><w:p><w:r><w:t>A &amp; B &#x41;</w:t></w:r></w:p>${tbl(tr('inner'))}</w:tc><w:tc><w:p><w:r><w:t>2</w:t></w:r></w:p></w:tc></w:tr>`)}</w:body>`,
    );
    expect(content.tables).toHaveLength(1);
    expect(content.tables[0]).toHaveLength(1);
    expect(content.tables[0][0]).toEqual(['A & B A\ninner', '2']);
  });
});
