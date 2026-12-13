import { Window } from 'happy-dom';

export interface MockOdexConfig {
  encVgmId?: string;
  method2Acc?: 'ACTIVE' | 'INACTIVE';
  registeredShipper?: { name: string; id: string; docTp: string; docNo: string };
  grossWtDelayMs?: number;
  grossWtResult?: {
    encVgmWbId: string;
    totWt: string;
    cntnrSize: string;
    cntnrTp: string;
    cargoTp: string;
    cscPlateMaxWtLimit: string;
    weighBridgeRegNo: string;
    weighBridgeAddrLn1: string;
    weighBridgeAddrLn2: string;
    weighBridgeAddrLn3: string;
    weighBridgeSlipNo: string;
    weighBridgeWtTs: string;
  } | null;
  checkBkgCopyId?: string | null;
  isWbDataOnlyForLine?: boolean;
  isBookLineReq?: boolean;
  isVslMndtry?: boolean;
  rejectOversizeAtBytes?: number;
}

export function createMockOdexNewVgmDom(config: MockOdexConfig = {}) {
  const win = new Window({ url: 'https://in.odexglobal.com/newPyrVGM.do' });
  const doc = win.document as unknown as Document;

  doc.body.innerHTML = `
    <input type="hidden" id="encVgmId" value="${config.encVgmId ?? ''}" />
    <input type="hidden" id="encVgmWbId" value="" />
    <input type="hidden" id="shipperId" value="27854" />
    <select id="bnfId">
      <option value="">Select</option>
      <option value="85">EVERGREEN LINE</option>
      <option value="12">MSC AGENCY INDIA PVT LTD</option>
    </select>
    <div id="bookLinField" style="display:none"><select id="bookLinId"><option value="">Select</option></select></div>
    <select id="vesselNm" class="vslFiled"><option value="">Select</option></select>
    <input type="text" id="bookNo" value="" />
    <input type="radio" id="self" name="shipperType" value="S" checked />
    <input type="radio" id="others" name="shipperType" value="O" />
    <select id="shipperNm"></select>
    <input type="text" id="shipperNm1" value="SELF SHIPPER" readonly />
    <select id="shipRegTP" disabled>
      <option value="">Select</option>
      <option value="IEC No">IEC No</option>
      <option value="PAN No">PAN No</option>
      <option value="CIN No">CIN No</option>
    </select>
    <input type="text" id="shipRegNo" value="2991000376" readonly />
    <input type="text" id="authPrsnNm" value="" />
    <input type="text" id="authPrsnDesg" value="" />
    <input type="text" id="authPrsnCntctNo" value="" />

    <input type="text" id="cntnrNo" value="" />
    <select id="cntnrSize">
      <option value="">Select</option>
      <option value="1X20">20'</option>
      <option value="1X40">40'</option>
      <option value="1X45">45'</option>
    </select>
    <select id="cntnrTp">
      <option value="GPC">GPC</option>
      <option value="HC">HC</option>
    </select>
    <select id="cargoTp">
      <option value="GEN">GEN</option>
      <option value="HAZ">HAZ</option>
    </select>
    <input type="text" id="unNo1" value="" />
    <select id="imoNo1"><option value="">Select</option><option value="3">3</option></select>
    <input type="text" id="cscPlateMaxWtLimit" value="" readonly />
    <input type="radio" id="vgmEvalMethod1" name="evalMethod" value="M1" checked />
    <input type="radio" id="vgmEvalMethod2" name="evalMethod" value="M2" disabled />
    <input type="text" id="cargoWt" value="" readonly />
    <input type="text" id="tareWt" value="" readonly />
    <input type="text" id="totWt" value="" />

    <input type="text" id="weighBridgeRegNo" value="" readonly />
    <input type="text" id="weighBridgeAddrLn1" value="" readonly />
    <input type="text" id="weighBridgeAddrLn2" value="" readonly />
    <input type="text" id="weighBridgeAddrLn3" value="" readonly />
    <input type="text" id="weighBridgeSlipNo" value="" readonly />
    <input type="text" id="weighBridgeWtTs" value="" readonly />

    <button type="button" id="attachmentDiv">Add Attachment</button>
    <table>
      <tbody id="table-bodyAttch"></tbody>
      <tbody style="display:none">
        <tr id="attachmentRowId">
          <td><select id="ref_attTitle0"><option value="">Select</option><option value="AUTH_LETTER">Auth</option><option value="WT_DECLARATION">Weight Decl</option></select></td>
          <td>
            <input type="hidden" id="ref_encAttDtlsId0" value="" />
            <input type="hidden" id="ref_encTempAttDtlsId0" value="" />
            <input type="file" id="ref_attFile0" />
          </td>
        </tr>
      </tbody>
    </table>
  `;

  // Simulate ODeX <select id="cntnrSize"> custom .readOnly flag on fresh page.
  const cntnrSizeEl = doc.getElementById('cntnrSize') as unknown as { readOnly: boolean };
  cntnrSizeEl.readOnly = true;

  const w = doc.defaultView as unknown as Record<string, unknown> & {
    dwr: { engine: { _batches: Record<string, unknown>; _batchesLength: number; _batchQueue: unknown[] } };
    addAttachment: (flag?: string) => void;
    setTPShipperId: () => void;
    getShipperDocsById: () => void;
    isWbDataOnly: boolean;
    isbookLineReq: boolean;
    isVslMndtry: boolean;
  };
  w.dwr = { engine: { _batches: {}, _batchesLength: 0, _batchQueue: [] } };
  const startBatch = (id: string) => {
    w.dwr.engine._batches[id] = {};
    w.dwr.engine._batchesLength += 1;
  };
  const endBatch = (id: string) => {
    delete w.dwr.engine._batches[id];
    w.dwr.engine._batchesLength = Math.max(0, w.dwr.engine._batchesLength - 1);
  };
  w.isWbDataOnly = true;
  w.isbookLineReq = false;
  w.isVslMndtry = false;

  let attCount = 0;
  const maxAttachBytes = config.rejectOversizeAtBytes ?? 2_000_000;

  w.addAttachment = () => {
    const idx = attCount++;
    const tr = doc.createElement('tr');
    tr.id = `attachmentRowId${idx}`;
    tr.innerHTML = `
      <td><select id="attTitle${idx}"><option value="">Select</option><option value="AUTH_LETTER">Auth</option><option value="WT_DECLARATION">Weight Decl</option></select></td>
      <td>
        <input type="hidden" id="encAttDtlsId${idx}" value="" />
        <input type="hidden" id="encTempAttDtlsId${idx}" value="" />
        <input type="file" id="attFile${idx}" />
      </td>
    `;
    const fileInput = tr.querySelector(`#attFile${idx}`) as HTMLInputElement;
    fileInput.addEventListener('change', () => {
      const f = fileInput.files?.[0];
      if (!f || f.size > maxAttachBytes || !f.name.toLowerCase().endsWith('.pdf')) {
        fileInput.value = '';
        fileInput.files = new win.DataTransfer().files;
      }
    });
    doc.getElementById('table-bodyAttch')?.appendChild(tr);
  };
  doc.getElementById('attachmentDiv')?.addEventListener('click', () => w.addAttachment('true'));

  // Simulate Shipping Line selection -> fillVgmVesselDrpDown + getVgmBnfConfig
  doc.getElementById('bnfId')?.addEventListener('change', () => {
    startBatch('bnf');
    setTimeout(() => {
      const wbOnly = config.isWbDataOnlyForLine ?? false;
      w.isWbDataOnly = wbOnly;
      w.isbookLineReq = Boolean(config.isBookLineReq);
      w.isVslMndtry = Boolean(config.isVslMndtry);
      if (config.isBookLineReq) {
        const bf = doc.getElementById('bookLinField');
        if (bf) bf.style.display = 'block';
      }
      if (config.isVslMndtry) {
        doc.getElementById('vesselNm')?.classList.add('required');
      }
      (doc.getElementById('cntnrSize') as unknown as { readOnly: boolean }).readOnly = wbOnly;
      for (const id of [
        'cscPlateMaxWtLimit',
        'weighBridgeRegNo',
        'weighBridgeAddrLn1',
        'weighBridgeAddrLn2',
        'weighBridgeAddrLn3',
        'weighBridgeSlipNo',
        'weighBridgeWtTs',
      ]) {
        const el = doc.getElementById(id) as HTMLInputElement | null;
        if (el) el.readOnly = wbOnly;
      }
      endBatch('bnf');
    }, 15);
  });

  // Simulate Booking No -> checkBkgExists possibly modifying #encVgmId
  doc.getElementById('bookNo')?.addEventListener('change', () => {
    if (!config.checkBkgCopyId) return;
    startBatch('bkg');
    setTimeout(() => {
      const encEl = doc.getElementById('encVgmId') as HTMLInputElement;
      encEl.value = config.checkBkgCopyId ?? '';
      endBatch('bkg');
    }, 15);
  });

  // Simulate Third Party click -> getShipperByShipperType
  doc.getElementById('others')?.addEventListener('click', () => {
    const sel = doc.getElementById('shipperNm') as HTMLSelectElement;
    sel.innerHTML = '';
    if (config.registeredShipper) {
      const opt = doc.createElement('option');
      opt.value = config.registeredShipper.id;
      opt.textContent = config.registeredShipper.name;
      sel.appendChild(opt);
    }
    (doc.getElementById('shipperId') as HTMLInputElement).value = '';
    (doc.getElementById('shipperNm1') as HTMLInputElement).value = '';
    (doc.getElementById('shipperNm1') as HTMLInputElement).readOnly = false;
  });

  w.setTPShipperId = () => {
    const nm1 = (doc.getElementById('shipperNm1') as HTMLInputElement).value;
    const sel = doc.getElementById('shipperNm') as HTMLSelectElement;
    const match = Array.from(sel.options).find((o) => o.textContent === nm1);
    (doc.getElementById('shipperId') as HTMLInputElement).value = match ? match.value : '';
  };

  w.getShipperDocsById = () => {
    startBatch('shipper');
    setTimeout(() => {
      const sid = (doc.getElementById('shipperId') as HTMLInputElement).value;
      const m1 = doc.getElementById('vgmEvalMethod1') as HTMLInputElement;
      const m2 = doc.getElementById('vgmEvalMethod2') as HTMLInputElement;
      const regTp = doc.getElementById('shipRegTP') as HTMLSelectElement;
      const regNo = doc.getElementById('shipRegNo') as HTMLInputElement;
      const cargoEl = doc.getElementById('cargoWt') as HTMLInputElement;
      const tareEl = doc.getElementById('tareWt') as HTMLInputElement;

      if (sid && config.registeredShipper) {
        regTp.value = config.registeredShipper.docTp;
        regNo.value = config.registeredShipper.docNo;
        regTp.disabled = true;
        regNo.readOnly = true;
        if (config.method2Acc === 'ACTIVE') {
          m2.disabled = false;
        } else {
          m1.checked = true;
          m2.disabled = true;
        }
      } else {
        regTp.disabled = false;
        regNo.readOnly = false;
        if (config.method2Acc === 'ACTIVE') {
          m2.disabled = false;
        } else {
          m1.checked = true;
          m2.disabled = true;
        }
      }
      cargoEl.readOnly = true;
      tareEl.readOnly = true;
      cargoEl.value = '';
      tareEl.value = '';
      endBatch('shipper');
    }, 15);
  };

  // Simulate #cntnrNo change -> getGrossWt
  doc.getElementById('cntnrNo')?.addEventListener('change', () => {
    startBatch('gross');
    setTimeout(() => {
      const res = config.grossWtResult;
      if (res) {
        (doc.getElementById('encVgmWbId') as HTMLInputElement).value = res.encVgmWbId;
        (doc.getElementById('totWt') as HTMLInputElement).value = res.totWt;
        (doc.getElementById('cntnrSize') as HTMLSelectElement).value = res.cntnrSize;
        (doc.getElementById('cntnrTp') as HTMLSelectElement).value = res.cntnrTp;
        (doc.getElementById('cargoTp') as HTMLSelectElement).value = res.cargoTp;
        (doc.getElementById('cscPlateMaxWtLimit') as HTMLInputElement).value = res.cscPlateMaxWtLimit;
        (doc.getElementById('weighBridgeRegNo') as HTMLInputElement).value = res.weighBridgeRegNo;
        (doc.getElementById('weighBridgeAddrLn1') as HTMLInputElement).value = res.weighBridgeAddrLn1;
        (doc.getElementById('weighBridgeAddrLn2') as HTMLInputElement).value = res.weighBridgeAddrLn2;
        (doc.getElementById('weighBridgeAddrLn3') as HTMLInputElement).value = res.weighBridgeAddrLn3;
        (doc.getElementById('weighBridgeSlipNo') as HTMLInputElement).value = res.weighBridgeSlipNo;
        (doc.getElementById('weighBridgeWtTs') as HTMLInputElement).value = res.weighBridgeWtTs;

        // ODeX enableDisableAfterVBCall locks all WB & weight fields
        for (const id of [
          'totWt',
          'cargoWt',
          'tareWt',
          'weighBridgeRegNo',
          'weighBridgeAddrLn1',
          'weighBridgeAddrLn2',
          'weighBridgeAddrLn3',
          'weighBridgeSlipNo',
          'weighBridgeWtTs',
        ]) {
          const el = doc.getElementById(id) as HTMLInputElement | null;
          if (el) el.readOnly = true;
        }
        (doc.getElementById('vgmEvalMethod1') as HTMLInputElement).disabled = true;
        (doc.getElementById('vgmEvalMethod2') as HTMLInputElement).disabled = true;
      }
      endBatch('gross');
    }, config.grossWtDelayMs ?? 20);
  });

  return { win, doc };
}
