import { describe, expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { h, render } from 'preact';
import type { CustomerRecord, VgmContainerRow, WeighbridgeRecord } from '../src/domain/types';
import { fillOdexNewVgm } from '../src/odex/autofill';
import { normalizeEntityText, startEntityNormalizer } from '../src/odex/normalizer';
import { dismissPromoPopups, startPromoPopupBlocker } from '../src/odex/promoPopup';
import { prepareSearchExportElement } from '../src/odex/searchExport';
import {
  isNewVgmPage,
  isSearchVgmPage,
  readOdexPageContext,
} from '../src/odex/selectors';
import { App } from '../src/ui/App';
import { ContainerForm } from '../src/ui/ContainerForm';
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
    });
    expect(res.ok).toBe(false);
    expect(res.abortedReason).toContain('SAVED_999');
  });

  it('fills unlocked form cleanly without attaching PDFs and warns on missing AUTH_LETTER', async () => {
    const { doc } = createMockOdexNewVgmDom();

    const res = await fillOdexNewVgm({
      doc,
      shippingLineId: '12',
      bookingNo: 'ebkg195',
      method: '1',
      customer: TEST_CUSTOMER,
      weighbridge: TEST_WB,
      authDefaults: { name: '', designation: '', contactNo: '' },
      row: TEST_ROW,
    });

    expect(res.ok).toBe(true);
    expect(doc.querySelectorAll('#table-bodyAttch tr').length).toBe(0);
    expect((doc.getElementById('weighBridgeRegNo') as HTMLInputElement).value).toBe('WB-UK-102');
    expect((doc.getElementById('weighBridgeNm') as HTMLInputElement).value).toBe('ANSHIKA DHARAM KANTA');
    expect((doc.getElementById('totWt') as HTMLInputElement).value).toBe('8710');
    expect(res.warnings.some((w) => w.includes('AUTH_LETTER'))).toBe(true);
  });

  it('does not fail when this ODeX layout has no Authorized Person inputs (profile-prefilled)', async () => {
    const { doc } = createMockOdexNewVgmDom();
    for (const id of ['authPrsnNm', 'authPrsnDesg', 'authPrsnCntctNo']) doc.getElementById(id)?.remove();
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
    expect(res.failed).toEqual([]);
    expect(res.ok).toBe(true);
  });

  it('clips values to the ODeX field maxlength instead of overflowing it', async () => {
    const { doc } = createMockOdexNewVgmDom();
    const res = await fillOdexNewVgm({
      doc,
      shippingLineId: '12',
      bookingNo: 'EBKG195',
      method: '1',
      customer: TEST_CUSTOMER,
      weighbridge: { ...TEST_WB, name: 'W'.repeat(120) },
      authDefaults: { name: '', designation: '', contactNo: '' },
      row: TEST_ROW,
    });
    expect((doc.getElementById('weighBridgeNm') as HTMLInputElement).value).toBe('W'.repeat(90));
    expect(res.warnings.some((w) => w.includes('Weighbridge Name') && w.includes('90'))).toBe(true);
  });

  it('reports locked fields when e-Weighbridge encVgmWbId overrides weights and locks fields', async () => {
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
    });

    expect(res.encVgmWbIdMatched).toBe(true);
    expect(res.ok).toBe(true);
    expect(res.locked.some((l) => l.field === 'totWt' && l.actual === '9999')).toBe(true);
    expect((doc.getElementById('totWt') as HTMLInputElement).value).toBe('9999');
  });

  it('keeps the e-Weighbridge name that ODeX supplied instead of overwriting it with the master record', async () => {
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
    doc.getElementById('cntnrNo')?.addEventListener('change', () => {
      setTimeout(() => {
        (doc.getElementById('weighBridgeNm') as HTMLInputElement).value = 'PORT E-WEIGHBRIDGE';
      }, 10);
    });

    await fillOdexNewVgm({
      doc,
      shippingLineId: '12',
      bookingNo: 'EBKG195',
      method: '1',
      customer: TEST_CUSTOMER,
      weighbridge: TEST_WB,
      authDefaults: { name: '', designation: '', contactNo: '' },
      row: TEST_ROW,
    });
    expect((doc.getElementById('weighBridgeNm') as HTMLInputElement).value).toBe('PORT E-WEIGHBRIDGE');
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
    });

    expect(res.ok).toBe(false);
    expect(res.abortedReason).toContain('#encVgmId changed');
  });

  it('tracks disabled Method 2 lock cleanly when ODeX disables vgmEvalMethod2', async () => {
    const { doc } = createMockOdexNewVgmDom();
    const res = await fillOdexNewVgm({
      doc,
      shippingLineId: '12',
      bookingNo: 'EBKG195',
      method: '2',
      customer: TEST_CUSTOMER,
      weighbridge: TEST_WB,
      authDefaults: { name: '', designation: '', contactNo: '' },
      row: TEST_ROW,
    });

    expect(res.ok).toBe(true);
    expect(res.locked.some((l) => l.field === 'vgmEvalMethod2')).toBe(true);
  });

  it('fills Method 2 cargo and tare weights when ODeX enables vgmEvalMethod2', async () => {
    const { doc } = createMockOdexNewVgmDom({ method2Acc: 'ACTIVE' });
    const res = await fillOdexNewVgm({
      doc,
      shippingLineId: '12',
      bookingNo: 'EBKG195',
      method: '2',
      customer: TEST_CUSTOMER,
      weighbridge: TEST_WB,
      authDefaults: { name: '', designation: '', contactNo: '' },
      row: TEST_ROW,
    });

    expect(res.ok).toBe(true);
    expect(res.filled).toContain('vgmEvalMethod2');
    expect((doc.getElementById('cargoWt') as HTMLInputElement).value).toBe('5010');
    expect((doc.getElementById('tareWt') as HTMLInputElement).value).toBe('3700');
    expect((doc.getElementById('totWt') as HTMLInputElement).value).toBe('8710');
  });

  it('pushes Booking Line & Vessel requirement warnings during autofill and reads context flags', async () => {
    const { doc } = createMockOdexNewVgmDom({ isBookLineReq: true, isVslMndtry: true });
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
    const ctx = readOdexPageContext(doc);
    expect(ctx.isBookLineReq).toBe(true);
    expect(ctx.isVslMndtry).toBe(true);
    expect(res.warnings.some((w) => w.includes('#bookLinId'))).toBe(true);
    expect(res.warnings.some((w) => w.includes('#vesselNm'))).toBe(true);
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

  it('treats savePyrVGM.do rendering #vgmSerachTable as search, not new eVGM', () => {
    const win = new Window({ url: 'https://in.odexglobal.com/savePyrVGM.do' });
    const doc = win.document as unknown as Document;
    doc.body.innerHTML = `<table id="vgmSerachTable"><tbody><tr><td>EBKG195</td></tr></tbody></table>`;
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
  it('builds an offscreen screenshot wrapper cloning navbar + table, stripping filter/checkboxes, and normalizing AM/PM to 24-hr', () => {
    const win = new Window({ url: 'https://in.odexglobal.com/loadPyrVGMRequest.do' });
    const doc = win.document as unknown as Document;
    doc.body.innerHTML = `
      <nav class="navbar">ODeX Top Bar</nav>
      <h1 class="title">Search eVGM Request</h1>
      <div id="srchAdvDtlsId">Results For: Last 7 Days</div>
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

    const prep = prepareSearchExportElement(doc);
    try {
      expect(prep.element.getAttribute('data-better-odex-ignore')).toBe('1');
      expect(prep.element.querySelector('#vgmSerachTable')).toBeNull();
      expect(prep.element.textContent).toContain('ODeX Top Bar');
      expect(prep.element.textContent).toContain('Search eVGM Request');
      expect(prep.element.textContent).toContain('19-11-2026 16:11');
      expect(prep.element.textContent).not.toContain('PM');
      expect(prep.element.querySelector('tr.border0')).toBeNull();
      expect(prep.element.querySelector('input[type="checkbox"]')).toBeNull();
      expect(prep.rowCount).toBe(1);
    } finally {
      prep.cleanup();
    }
    expect(doc.querySelector('[data-better-odex-ignore="1"]')).toBeNull();
  });

  it('preserves empty-state colspan row when stripping checkbox column on search export', () => {
    const win = new Window({ url: 'https://in.odexglobal.com/loadPyrVGMRequest.do' });
    const doc = win.document as unknown as Document;
    doc.body.innerHTML = `
      <table id="vgmSerachTable">
        <thead><tr><th></th><th>Booking No.</th></tr></thead>
        <tbody><tr><td colspan="2">No matching records found</td></tr></tbody>
      </table>
    `;
    const prep = prepareSearchExportElement(doc);
    try {
      expect(prep.element.querySelector('tbody td')?.textContent).toBe('No matching records found');
    } finally {
      prep.cleanup();
    }
  });

  it('normalizes KHATEMA entity text, dynamically added Text nodes, and data-refid updates while skipping ignored containers', async () => {
    expect(normalizeEntityText('KHATEMA FIBRES LIMITEDMundra')).toBe('VISHAL LOGISTICS SOLUTIONS Mundra');
    const win = new Window({ url: 'https://in.odexglobal.com/' });
    const prevDoc = globalThis.document;
    const prevMo = globalThis.MutationObserver;
    const prevNf = globalThis.NodeFilter;
    globalThis.document = win.document as unknown as Document;
    globalThis.MutationObserver = win.MutationObserver as unknown as typeof MutationObserver;
    globalThis.NodeFilter = win.NodeFilter as unknown as typeof NodeFilter;

    try {
      const doc = win.document as unknown as Document;
      doc.body.innerHTML = `
        <div id="page-cell">KHATEMA FIBRES LIMITED</div>
        <div id="dynamic-cell" data-refid="initial"></div>
        <div id="pdf-wrap" data-better-odex-ignore="1">KHATEMA FIBRES LIMITED</div>
      `;
      const stop = startEntityNormalizer();
      expect(doc.getElementById('page-cell')?.textContent).toBe('VISHAL LOGISTICS SOLUTIONS');
      expect(doc.getElementById('pdf-wrap')?.textContent).toBe('KHATEMA FIBRES LIMITED');

      const dyn = doc.getElementById('dynamic-cell')!;
      dyn.appendChild(doc.createTextNode('KHATEMA FIBRES LIMITED'));
      dyn.setAttribute('data-refid', 'KHATEMA FIBRES LIMITED');
      const directInput = doc.createElement('input');
      directInput.value = 'KHATEMA FIBRES LIMITED';
      doc.body.appendChild(directInput);
      await new Promise((r) => setTimeout(r, 20));
      stop();

      expect(dyn.textContent).toBe('VISHAL LOGISTICS SOLUTIONS');
      expect(dyn.getAttribute('data-refid')).toBe('VISHAL LOGISTICS SOLUTIONS');
      expect(directInput.value).toBe('VISHAL LOGISTICS SOLUTIONS');
    } finally {
      globalThis.document = prevDoc;
      globalThis.MutationObserver = prevMo;
      globalThis.NodeFilter = prevNf;
    }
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

  it('clears late body.modal-open attribute mutations after promo popup dismissal', async () => {
    const win = new Window({ url: 'https://in.odexglobal.com/loadPyrVGMRequest.do' });
    const prevMo = globalThis.MutationObserver;
    globalThis.MutationObserver = win.MutationObserver as unknown as typeof MutationObserver;
    try {
      const doc = win.document as unknown as Document;
      doc.body.innerHTML = `
        <div class="modal fade in"><div class="modal-body"><img src="img/ERP_pop_up.jpeg"></div></div>
      `;
      const stop = startPromoPopupBlocker(doc);
      doc.body.classList.add('modal-open');
      doc.body.style.paddingRight = '15px';
      await new Promise((r) => setTimeout(r, 20));
      stop();

      expect(doc.body.classList.contains('modal-open')).toBe(false);
      expect(doc.body.style.paddingRight).toBe('');
    } finally {
      globalThis.MutationObserver = prevMo;
    }
  });

  it('uses a typed 24-hr input (no time dropdowns), keeps selected date on clear, and propagates invalid times', async () => {
    const win = new Window({ url: 'https://in.odexglobal.com/newPyrVGM.do' });
    const prevWin = globalThis.window;
    const prevDoc = globalThis.document;
    globalThis.window = win as unknown as Window & typeof globalThis;
    globalThis.document = win.document as unknown as Document;

    try {
      const doc = win.document as unknown as Document;
      doc.body.innerHTML = '<div id="mount"></div>';
      const mount = doc.getElementById('mount')!;
      let currentRow: VgmContainerRow = { ...TEST_ROW, weighingDateTime: '29-11-2026 16:11' };

      const rerender = () =>
        render(
          h(ContainerForm, {
            row: currentRow,
            activeIndex: 0,
            method: '1',
            method2EnabledOnOdex: false,
            disabled: false,
            onUpdateRow: (_idx, patch) => {
              currentRow = { ...currentRow, ...patch };
              rerender();
            },
          }),
          mount,
        );
      rerender();

      expect(mount.querySelector('select[aria-label*="Hour"], select[aria-label*="Minute"]')).toBeNull();
      const dateInput = mount.querySelector('input[type="date"]') as HTMLInputElement;
      const timeInput = mount.querySelector('input[placeholder*="HH:MM"]') as HTMLInputElement;
      expect(dateInput.value).toBe('2026-11-29');
      expect(timeInput.value).toBe('16:11');

      timeInput.value = '';
      timeInput.dispatchEvent(new win.Event('input', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 10));
      expect(dateInput.value).toBe('2026-11-29');

      timeInput.value = '1430';
      timeInput.dispatchEvent(new win.Event('input', { bubbles: true }));
      timeInput.dispatchEvent(new win.Event('blur', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 10));
      expect(currentRow.weighingDateTime).toBe('29-11-2026 14:30');
      expect(timeInput.value).toBe('14:30');

      timeInput.value = '25:00';
      timeInput.dispatchEvent(new win.Event('input', { bubbles: true }));
      timeInput.dispatchEvent(new win.Event('blur', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 10));
      expect(currentRow.weighingDateTime).toBe('29-11-2026 25:00');
      expect(timeInput.classList.contains('invalid')).toBe(true);

      render(null, mount);
    } finally {
      globalThis.window = prevWin;
      globalThis.document = prevDoc;
    }
  });
});
