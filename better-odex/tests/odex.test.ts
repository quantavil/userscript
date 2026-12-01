import { describe, expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { h, render } from 'preact';
import type { CustomerRecord, VgmContainerRow, WeighbridgeRecord } from '../src/domain/types';
import { fillOdexNewVgm } from '../src/odex/autofill';
import { applyEntityNormalization, normalizeEntityText } from '../src/odex/normalizer';
import { dismissPromoPopups } from '../src/odex/promoPopup';
import { extractSearchExportData } from '../src/odex/searchExport';
import {
  findAttachmentRowIndices,
  isNewVgmPage,
  isSearchVgmPage,
  readOdexPageContext,
} from '../src/odex/selectors';
import { App } from '../src/ui/App';
import { createMockOdexNewVgmDom } from './fixtures/odexDom';

const TEST_CUSTOMER: CustomerRecord = {
  id: 'c1',
  name: 'BULAND MINERALS',
  regType: 'IEC No',
  regNo: '0508083010',
  authorizedOfficial: 'BHARAT ARORA - MANAGER',
  contactNo: '9897042267',
  footerText: '',
};

const TEST_WB: WeighbridgeRecord = {
  id: 'w1',
  regNo: 'WB-UK-102',
  name: 'ANSHIKA DHARAM KANTA',
  address: 'SECTOR-5 IIE SIDCUL PANTNAGAR RUDRAPUR',
};

const TEST_ROW: VgmContainerRow = {
  id: 'r1',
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
};

describe('ODeX autofill & selector safety', () => {
  it('aborts on already-saved #encVgmId unless overwrite is explicitly allowed', async () => {
    const { doc } = createMockOdexNewVgmDom({ encVgmId: 'SAVED_999' });
    const res = await fillOdexNewVgm({
      doc,
      shippingLineId: '12',
      bookingNo: 'EBKG195',
      method: '1',
      customer: TEST_CUSTOMER,
      weighbridge: TEST_WB,
      authDefaults: { name: '', designation: '', contactNo: '' },
      row: TEST_ROW,
      pdfBlob: new Blob(['%PDF-1.4'], { type: 'application/pdf' }),
      pdfFilename: 'VGM_TXGU8834456.pdf',
    });
    expect(res.ok).toBe(false);
    expect(res.abortedReason).toContain('SAVED_999');
  });

  it('fills unlocked form cleanly, creates attFile0, reuses row on refill, and warns on missing AUTH_LETTER', async () => {
    const { doc } = createMockOdexNewVgmDom();
    const blob = new Blob(['%PDF-1.4'], { type: 'application/pdf' });

    const res = await fillOdexNewVgm({
      doc,
      shippingLineId: '12',
      bookingNo: 'ebkg195',
      method: '1',
      customer: TEST_CUSTOMER,
      weighbridge: TEST_WB,
      authDefaults: { name: '', designation: '', contactNo: '' },
      row: TEST_ROW,
      pdfBlob: blob,
      pdfFilename: 'VGM_TXGU8834456.pdf',
    });

    expect(res.ok).toBe(true);
    expect(res.attached).toBe(true);
    expect(findAttachmentRowIndices(doc)).toEqual([0]);
    expect((doc.getElementById('attTitle0') as HTMLSelectElement).value).toBe('WT_DECLARATION');
    expect((doc.getElementById('weighBridgeRegNo') as HTMLInputElement).value).toBe('WB-UK-102');
    expect((doc.getElementById('totWt') as HTMLInputElement).value).toBe('8710');
    expect(res.warnings.some((w) => w.includes('AUTH_LETTER'))).toBe(true);

    // Re-fill must reuse attFile0 rather than creating duplicate WT_DECLARATION rows.
    const res2 = await fillOdexNewVgm({
      doc,
      shippingLineId: '12',
      bookingNo: 'EBKG195',
      method: '1',
      customer: TEST_CUSTOMER,
      weighbridge: TEST_WB,
      authDefaults: { name: '', designation: '', contactNo: '' },
      row: TEST_ROW,
      pdfBlob: blob,
      pdfFilename: 'VGM_TXGU8834456.pdf',
    });
    expect(res2.ok).toBe(true);
    expect(findAttachmentRowIndices(doc)).toEqual([0]);
  });

  it('does not attach conflicting PDF when e-Weighbridge encVgmWbId overrides weights and locks fields', async () => {
    const { doc } = createMockOdexNewVgmDom({
      grossWtResult: {
        encVgmWbId: 'WB_777',
        totWt: '9999',
        cntnrSize: '1X40',
        cntnrTp: 'HC',
        cargoTp: 'GEN',
        cscPlateMaxWtLimit: '32500',
        weighBridgeRegNo: 'E-WB-999',
        weighBridgeAddrLn1: 'PORT GATE',
        weighBridgeAddrLn2: '',
        weighBridgeAddrLn3: '',
        weighBridgeSlipNo: '99999',
        weighBridgeWtTs: '20-11-2026 10:00',
      },
    });

    const res = await fillOdexNewVgm({
      doc,
      shippingLineId: '12',
      bookingNo: 'EBKG195',
      method: '1',
      customer: TEST_CUSTOMER,
      weighbridge: TEST_WB,
      authDefaults: { name: '', designation: '', contactNo: '' },
      row: TEST_ROW,
      pdfBlob: new Blob(['%PDF-1.4'], { type: 'application/pdf' }),
      pdfFilename: 'VGM_TXGU8834456.pdf',
    });

    expect(res.encVgmWbIdMatched).toBe(true);
    expect(res.attached).toBe(false);
    expect(res.ok).toBe(false);
    expect(res.locked.some((l) => l.field === 'totWt' && l.actual === '9999')).toBe(true);
    expect((doc.getElementById('totWt') as HTMLInputElement).value).toBe('9999');
  });

  it('aborts cleanly when checkBkgExists populates #encVgmId mid-fill', async () => {
    const { doc } = createMockOdexNewVgmDom({ checkBkgCopyId: 'COPIED_555' });
    const res = await fillOdexNewVgm({
      doc,
      shippingLineId: '12',
      bookingNo: 'EBKG195',
      method: '1',
      customer: TEST_CUSTOMER,
      weighbridge: TEST_WB,
      authDefaults: { name: '', designation: '', contactNo: '' },
      row: TEST_ROW,
      pdfBlob: new Blob(['%PDF-1.4'], { type: 'application/pdf' }),
      pdfFilename: 'VGM_TXGU8834456.pdf',
    });

    expect(res.ok).toBe(false);
    expect(res.abortedReason).toContain('#encVgmId changed');
  });

  it('reports attachment wipe when ODeX rejects >2MB PDF', async () => {
    const { win, doc } = createMockOdexNewVgmDom({ rejectOversizeAtBytes: 100 });
    const bigBlob = new win.Blob([new Uint8Array(200)], { type: 'application/pdf' }) as unknown as Blob;
    const res = await fillOdexNewVgm({
      doc,
      shippingLineId: '12',
      bookingNo: 'EBKG195',
      method: '2',
      customer: TEST_CUSTOMER,
      weighbridge: TEST_WB,
      authDefaults: { name: '', designation: '', contactNo: '' },
      row: TEST_ROW,
      pdfBlob: bigBlob,
      pdfFilename: 'VGM_BIG.pdf',
    });

    expect(res.attached).toBe(false);
    expect(res.ok).toBe(false);
    expect(res.failed.some((f) => f.includes('ODeX rejected'))).toBe(true);
    expect(res.locked.some((l) => l.field === 'vgmEvalMethod2')).toBe(true);
  });

  it('fills ODeX cleanly without attaching PDF when pdfBlob is omitted', async () => {
    const { doc } = createMockOdexNewVgmDom();
    const res = await fillOdexNewVgm({
      doc,
      shippingLineId: '12',
      bookingNo: 'EBKG195',
      method: '1',
      customer: TEST_CUSTOMER,
      weighbridge: TEST_WB,
      authDefaults: { name: '', designation: '', contactNo: '' },
      row: TEST_ROW,
    });

    expect(res.ok).toBe(true);
    expect(res.attached).toBe(false);
    expect(findAttachmentRowIndices(doc)).toEqual([]);
    expect((doc.getElementById('totWt') as HTMLInputElement).value).toBe('8710');
  });

  it('reads page context warnings for Booking Line & Vessel requirements', async () => {
    const { win, doc } = createMockOdexNewVgmDom({ isBookLineReq: true, isVslMndtry: true });
    doc.getElementById('bnfId')?.dispatchEvent(new win.Event('change'));
    await new Promise((r) => setTimeout(r, 35));
    const ctx = readOdexPageContext(doc);
    expect(ctx.isBookLineReq).toBe(true);
    expect(ctx.isVslMndtry).toBe(true);
  });
});

describe('Page detection (new vs search)', () => {
  it('treats searchPyrVGMRequest.do with cntnrNo/bnfId form fields as search, not new eVGM', () => {
    const win = new Window({ url: 'https://in.odexglobal.com/searchPyrVGMRequest.do' });
    const doc = win.document as unknown as Document;
    doc.body.innerHTML = `
      <input id="cntnrNo" /><select id="bnfId"><option value="1">Line</option></select>
      <table id="vgmSerachTable"><tbody><tr><td>EBKG195</td></tr></tbody></table>
    `;
    const loc = win.location as unknown as Location;
    expect(isNewVgmPage(loc, doc)).toBe(false);
    expect(isSearchVgmPage(loc, doc)).toBe(true);
  });

  it('still treats newPyrVGM.do as new eVGM and not search', () => {
    const win = new Window({ url: 'https://in.odexglobal.com/newPyrVGM.do' });
    const doc = win.document as unknown as Document;
    doc.body.innerHTML = `<input id="cntnrNo" /><select id="bnfId"></select>`;
    const loc = win.location as unknown as Location;
    expect(isNewVgmPage(loc, doc)).toBe(true);
    expect(isSearchVgmPage(loc, doc)).toBe(false);
  });
});

describe('Search export & normalizer isolation', () => {
  it('extracts #vgmSerachTable headers and rows without filter row, checkbox column, or AM/PM', () => {
    const win = new Window({ url: 'https://in.odexglobal.com/loadPyrVGMRequest.do' });
    const doc = win.document as unknown as Document;
    doc.body.innerHTML = `
      <h1 class="title">Search VGM Request</h1>
      <div id="srchAdvDtlsId">Results For: Last 7 Days</div>
      <select name="vgmSerachTable_length"><option value="10" selected>10</option><option value="-1">All</option></select>
      <div id="vgmSerachTable_info">Showing 1 to 1 of 1 entries</div>
      <table id="vgmSerachTable">
        <thead>
          <tr class="border0"><th><input/></th><th>filter</th></tr>
          <tr><th></th><th>Booking No.</th><th>Container No.</th><th>Weighed At</th><th>Status</th></tr>
        </thead>
        <tbody>
          <tr><td><input type="checkbox" /></td><td>EBKG195</td><td>TXGU8834456</td><td>19-11-2026 04:11 PM</td><td>VERIFIED</td></tr>
        </tbody>
      </table>
      <footer>Copyright EA Technologies</footer>
    `;

    const data = extractSearchExportData(doc);
    expect(data.title).toBe('Search VGM Request');
    expect(data.subtitle).toBe('Results For: Last 7 Days');
    expect(data.entryInfo).toBe('Showing 1 to 1 of 1 entries');
    expect(data.headers).toEqual(['Booking No.', 'Container No.', 'Weighed At', 'Status']);
    expect(data.rows).toEqual([['EBKG195', 'TXGU8834456', '19-11-2026 16:11', 'VERIFIED']]);
  });

  it('normalizes KHATEMA entity text while skipping [data-better-odex-ignore] offscreen containers', () => {
    expect(normalizeEntityText('KHATEMA FIBRES LIMITEDMundra')).toBe('VISHAL LOGISTICS SOLUTIONS Mundra');
    const win = new Window({ url: 'https://in.odexglobal.com/' });
    const doc = win.document as unknown as Document;
    doc.body.innerHTML = `
      <div id="page-cell">KHATEMA FIBRES LIMITED</div>
      <div id="pdf-wrap" data-better-odex-ignore="1">KHATEMA FIBRES LIMITED</div>
    `;
    applyEntityNormalization(doc.body);
    expect(doc.getElementById('page-cell')?.textContent).toBe('VISHAL LOGISTICS SOLUTIONS');
    expect(doc.getElementById('pdf-wrap')?.textContent).toBe('KHATEMA FIBRES LIMITED');
  });

  it('renders the Download icon (not the rotating Fab gear/helm) on the eVGM search/track page', () => {
    const win = new Window({ url: 'https://in.odexglobal.com/loadPyrVGMRequest.do' });
    const prevWindow = globalThis.window;
    const prevDocument = globalThis.document;
    const prevMutationObserver = globalThis.MutationObserver;
    globalThis.window = win as unknown as Window & typeof globalThis;
    globalThis.document = win.document as unknown as Document;
    globalThis.MutationObserver = win.MutationObserver as unknown as typeof MutationObserver;

    try {
      win.document.body.innerHTML = '<table id="vgmSerachTable"></table><div id="mount"></div>';
      const mount = win.document.getElementById('mount') as Element;
      render(h(App, null), mount);

      const btn = mount.querySelector('button.launcher.launcher-download');
      expect(btn).not.toBeNull();
      expect(btn?.getAttribute('aria-label')).toBe('Export eVGM Search Results as PDF');
      expect(btn?.querySelector('polyline[points="7 10 12 15 17 10"]')).not.toBeNull();
      expect(btn?.querySelector('circle')).toBeNull();

      render(null, mount);
    } finally {
      globalThis.window = prevWindow;
      globalThis.document = prevDocument;
      globalThis.MutationObserver = prevMutationObserver;
    }
  });

  it('removes promotional ERP popup modals and clears backdrop/scroll-lock without touching real modals', () => {
    const win = new Window({ url: 'https://in.odexglobal.com/loadPyrVGMRequest.do' });
    const doc = win.document as unknown as Document;
    doc.body.className = 'modal-open';
    doc.body.style.paddingRight = '17px';
    doc.body.innerHTML = `
      <div class="modal fade in" style="display: block;">
        <div class="modal-content" style="width:100%">
          <div class="modal-body">
            <a href="mailto:sales@odexglobal.com"><img src="./img/ERP_pop_up.jpeg" width="100%"></a>
          </div>
        </div>
      </div>
      <div class="modal fade in" style="display: block;">
        <div class="modal-content">
          <div class="modal-body">
            <img src="img/oneLine.png" alt="oneLine" style="width: 100%;" usemap="#clientImageMap">
          </div>
        </div>
      </div>
      <div class="modal fade" id="realConfirmModal">
        <div class="modal-content"><div class="modal-body">Confirm?</div></div>
      </div>
      <div class="modal-backdrop fade in"></div>
    `;

    expect(dismissPromoPopups(doc)).toBe(true);
    expect(doc.querySelector('img[src*="ERP_pop_up"]')).toBeNull();
    expect(doc.querySelector('img[src*="oneLine"]')).toBeNull();
    expect(doc.querySelector('.modal-backdrop')).toBeNull();
    expect(doc.body.classList.contains('modal-open')).toBe(false);
    expect(doc.body.style.paddingRight).toBe('');
    expect(doc.getElementById('realConfirmModal')).not.toBeNull();
  });
});
