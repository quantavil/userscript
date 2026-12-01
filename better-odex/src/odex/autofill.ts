import { ODEX_ATTACH_MAX_BYTES, ODEX_TOTAL_ATTACH_MAX_BYTES } from '../domain/constants';
import { formatWeight, normalizeTime24Hour, parseWeight, splitAddressLines } from '../domain/formatters';
import type {
  AuthPersonDefaults,
  CustomerRecord,
  OdexFillResult,
  OdexLockedField,
  VgmContainerRow,
  VgmMethod,
  WeighbridgeRecord,
} from '../domain/types';
import {
  findAttachmentRowIndices,
  hasAuthLetterAttachment,
  type OdexWindow,
} from './selectors';

const DWR_TIMEOUT_MS = 8000;
const DWR_POLL_MS = 40;

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function activeDwrBatchCount(doc: Document): number {
  const win = doc.defaultView as OdexWindow | null;
  const engine = win?.dwr?.engine;
  if (!engine) return 0;
  const queueLen = Array.isArray(engine._batchQueue) ? engine._batchQueue.length : 0;
  if (typeof engine._batchesLength === 'number') {
    return engine._batchesLength + queueLen;
  }
  if (Array.isArray(engine._batches)) {
    return engine._batches.length + queueLen;
  }
  if (engine._batches && typeof engine._batches === 'object') {
    return Object.keys(engine._batches).length + queueLen;
  }
  return queueLen;
}

/**
 * Waits until active DWR requests drop to zero and optional predicate returns true,
 * or aborts if `timeoutMs` expires before settlement.
 */
async function waitForDwrSettle(
  doc: Document,
  isSettled: () => boolean = () => true,
  timeoutMs = DWR_TIMEOUT_MS,
): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (activeDwrBatchCount(doc) === 0 && isSettled()) {
      // Short confirmation tick so asynchronous post-callback DOM updates complete.
      await wait(45);
      if (activeDwrBatchCount(doc) === 0 && isSettled()) {
        return true;
      }
    }
    await wait(DWR_POLL_MS);
  }
  return false;
}

function triggerChosenUpdate(doc: Document, el: HTMLElement): void {
  const win = doc.defaultView as OdexWindow | null;
  try {
    const jq = win?.jQuery ?? win?.$;
    if (jq) {
      jq(el).trigger('chosen:updated');
    }
  } catch {
    // Ignore when Chosen/jQuery is absent.
  }
}

function dispatchDocEvent(doc: Document, target: EventTarget, name: string): void {
  const EventCtor = doc.defaultView?.Event ?? Event;
  target.dispatchEvent(new EventCtor(name, { bubbles: true }));
}

function normalizeCmp(val: string): string {
  return val.trim().replace(/\s+/g, ' ').toUpperCase();
}

function trySetInput(
  doc: Document,
  id: string,
  label: string,
  value: string,
  result: OdexFillResult,
  options?: { dispatchChange?: boolean; normalizeNumericCompare?: boolean },
): boolean {
  const el = doc.getElementById(id) as HTMLInputElement | HTMLTextAreaElement | null;
  if (!el) {
    result.failed.push(`${label} (#${id} missing)`);
    return false;
  }

  const desired = value;
  const current = el.value ?? '';
  if (el.disabled || ('readOnly' in el && el.readOnly)) {
    const matches = options?.normalizeNumericCompare
      ? Math.abs(parseWeight(current) - parseWeight(desired)) < 0.01
      : normalizeCmp(current) === normalizeCmp(desired);
    if (desired && !matches) {
      result.locked.push({ field: id, label, expected: desired, actual: current });
    }
    return false;
  }

  el.value = desired;
  dispatchDocEvent(doc, el, 'input');
  if (options?.dispatchChange !== false) {
    dispatchDocEvent(doc, el, 'change');
  }
  dispatchDocEvent(doc, el, 'blur');
  result.filled.push(id);
  return true;
}

function trySetSelect(
  doc: Document,
  id: string,
  label: string,
  value: string,
  result: OdexFillResult,
  options?: { dispatchChange?: boolean },
): boolean {
  const el = doc.getElementById(id) as HTMLSelectElement | null;
  if (!el) {
    result.failed.push(`${label} (#${id} missing)`);
    return false;
  }

  const targetLower = value.trim().toLowerCase();
  const matchedOption = Array.from(el.options).find(
    (o) =>
      o.value === value ||
      o.value.trim().toLowerCase() === targetLower ||
      o.textContent?.trim().toLowerCase() === targetLower,
  );
  const desiredVal = matchedOption ? matchedOption.value : value;
  const currentVal = el.value ?? '';

  if (el.disabled || (el as unknown as { readOnly?: boolean }).readOnly) {
    if (desiredVal && normalizeCmp(currentVal) !== normalizeCmp(desiredVal)) {
      result.locked.push({ field: id, label, expected: desiredVal, actual: currentVal });
    }
    return false;
  }

  if (!matchedOption && value) {
    result.failed.push(`${label} option "${value}" not available on ODeX`);
    return false;
  }

  el.value = desiredVal;
  triggerChosenUpdate(doc, el);
  if (options?.dispatchChange !== false) {
    dispatchDocEvent(doc, el, 'change');
  }
  result.filled.push(id);
  return true;
}

function resolveAuthorisedPerson(
  customer: CustomerRecord,
  authDefaults: AuthPersonDefaults,
): { name: string; designation: string; contact: string } {
  const parts = customer.authorizedOfficial
    .split(/\s+-\s+/)
    .map((p) => p.trim())
    .filter(Boolean);
  return {
    name: authDefaults.name.trim() || parts[0] || customer.authorizedOfficial.trim(),
    designation: authDefaults.designation.trim() || parts[1] || 'AUTHORIZED SIGNATORY',
    contact: authDefaults.contactNo.trim() || customer.contactNo.trim(),
  };
}

function checkFormStillSafe(doc: Document, initialEncVgmId: string, allowOverwriteSaved: boolean): string | null {
  const currentEncVgmId = (doc.getElementById('encVgmId') as HTMLInputElement | null)?.value?.trim() ?? '';
  if (currentEncVgmId && currentEncVgmId !== initialEncVgmId && !allowOverwriteSaved) {
    return 'ODeX loaded an existing saved/copied booking (#encVgmId changed). Abort autofill to prevent overwriting the wrong record.';
  }
  return null;
}

function hasRowWbConflict(
  doc: Document,
  row: VgmContainerRow,
  weighbridge: WeighbridgeRecord,
): OdexLockedField[] {
  const conflicts: OdexLockedField[] = [];
  const odexTot = (doc.getElementById('totWt') as HTMLInputElement | null)?.value?.trim() ?? '';
  const odexWbReg = (doc.getElementById('weighBridgeRegNo') as HTMLInputElement | null)?.value?.trim() ?? '';
  const odexSlip = (doc.getElementById('weighBridgeSlipNo') as HTMLInputElement | null)?.value?.trim() ?? '';

  const expectedVgm = parseWeight(row.vgmWt);
  const actualVgm = parseWeight(odexTot);
  if (Number.isFinite(expectedVgm) && Number.isFinite(actualVgm) && Math.abs(expectedVgm - actualVgm) > 0.05) {
    conflicts.push({
      field: 'totWt',
      label: 'Total VGM Weight (e-Weighbridge)',
      expected: formatWeight(row.vgmWt) || row.vgmWt,
      actual: `${actualVgm} Kgs`,
    });
  }
  if (odexWbReg && weighbridge.regNo && normalizeCmp(odexWbReg) !== normalizeCmp(weighbridge.regNo)) {
    conflicts.push({
      field: 'weighBridgeRegNo',
      label: 'Weighbridge Reg No (e-Weighbridge)',
      expected: weighbridge.regNo,
      actual: odexWbReg,
    });
  }
  if (odexSlip && row.weighBridgeSlip && normalizeCmp(odexSlip) !== normalizeCmp(row.weighBridgeSlip)) {
    conflicts.push({
      field: 'weighBridgeSlipNo',
      label: 'Weighbridge Slip No (e-Weighbridge)',
      expected: row.weighBridgeSlip,
      actual: odexSlip,
    });
  }
  return conflicts;
}

function attachPdfToOdex(
  doc: Document,
  pdfBlob: Blob,
  filename: string,
  result: OdexFillResult,
): boolean {
  if (pdfBlob.size > ODEX_ATTACH_MAX_BYTES) {
    result.failed.push(
      `PDF "${filename}" is ${(pdfBlob.size / 1_000_000).toFixed(2)} MB, exceeding ODeX's 2 MB per-file limit.`,
    );
    return false;
  }

  const indices = findAttachmentRowIndices(doc);
  let targetIdx: number | null = null;

  // 1) Reuse existing script-added WT_DECLARATION row or empty blank row before creating another row.
  for (const idx of indices) {
    const encId = (doc.getElementById(`encAttDtlsId${idx}`) as HTMLInputElement | null)?.value?.trim() ?? '';
    const tempId = (doc.getElementById(`encTempAttDtlsId${idx}`) as HTMLInputElement | null)?.value?.trim() ?? '';
    if (encId || tempId) continue;

    const titleEl = doc.getElementById(`attTitle${idx}`) as HTMLSelectElement | null;
    const fileEl = doc.getElementById(`attFile${idx}`) as HTMLInputElement | null;
    if (titleEl?.value === 'WT_DECLARATION') {
      targetIdx = idx;
      break;
    }
    if (titleEl && titleEl.value === '' && fileEl && !fileEl.value) {
      targetIdx = idx;
      break;
    }
  }

  // 2) Add a new attachment row via ODeX's addAttachment / #attachmentDiv click handler if needed.
  if (targetIdx === null) {
    const win = doc.defaultView as OdexWindow | null;
    const addBtn = doc.getElementById('attachmentDiv');
    if (addBtn) {
      addBtn.click();
    } else if (typeof win?.addAttachment === 'function') {
      win.addAttachment('true');
    }
    const afterIndices = findAttachmentRowIndices(doc);
    for (const idx of afterIndices) {
      if (!indices.includes(idx)) {
        targetIdx = idx;
      }
    }
    if (targetIdx === null && afterIndices.length > 0) {
      targetIdx = afterIndices[afterIndices.length - 1];
    }
  }

  if (targetIdx === null) {
    result.failed.push('Could not locate or add an ODeX attachment row (#table-bodyAttch).');
    return false;
  }

  const titleSelect = doc.getElementById(`attTitle${targetIdx}`) as HTMLSelectElement | null;
  const fileInput = doc.getElementById(`attFile${targetIdx}`) as HTMLInputElement | null;
  if (!titleSelect || !fileInput) {
    result.failed.push(`Attachment row #${targetIdx} inputs (attTitle${targetIdx}/attFile${targetIdx}) missing.`);
    return false;
  }

  titleSelect.value = 'WT_DECLARATION';
  dispatchDocEvent(doc, titleSelect, 'change');

  try {
    const FileCtor = doc.defaultView?.File ?? File;
    const DtCtor = doc.defaultView?.DataTransfer ?? DataTransfer;
    const file = new FileCtor([pdfBlob], filename, { type: 'application/pdf' });
    const dt = new DtCtor();
    dt.items.add(file);
    fileInput.files = dt.files;
    dispatchDocEvent(doc, fileInput, 'change');
  } catch (err) {
    result.failed.push(`Attachment assignment failed: ${err instanceof Error ? err.message : String(err)}`);
    return false;
  }

  if (fileInput.files?.length !== 1) {
    result.failed.push(
      `ODeX rejected "${filename}" (${(pdfBlob.size / 1024).toFixed(0)} KB). Verify PDF size <= 2 MB and extension.`,
    );
    return false;
  }

  // Warn if combined pending attachment sizes exceed ODeX's 4 MB total cap (validateFileSize).
  let totalPendingBytes = 0;
  for (const idx of findAttachmentRowIndices(doc)) {
    const encId = (doc.getElementById(`encAttDtlsId${idx}`) as HTMLInputElement | null)?.value?.trim() ?? '';
    const fEl = doc.getElementById(`attFile${idx}`) as HTMLInputElement | null;
    if (!encId && fEl?.files?.[0]) {
      totalPendingBytes += fEl.files[0].size;
    }
  }
  if (totalPendingBytes > ODEX_TOTAL_ATTACH_MAX_BYTES) {
    result.warnings.push(
      `Combined pending attachments (${(totalPendingBytes / 1_000_000).toFixed(2)} MB) exceed ODeX's 4 MB total cap.`,
    );
  }

  result.filled.push(`attFile${targetIdx}`);
  return true;
}

export interface FillOdexOptions {
  doc?: Document;
  shippingLineId: string;
  bookingNo: string;
  method: VgmMethod;
  customer: CustomerRecord;
  weighbridge: WeighbridgeRecord;
  authDefaults: AuthPersonDefaults;
  row: VgmContainerRow;
  pdfBlob?: Blob;
  pdfFilename?: string;
  allowOverwriteSaved?: boolean;
}

/**
 * Fills ODeX `newPyrVGM.do` sequentially following ODeX's DWR lifecycle:
 * 1) Saved-form guard (#encVgmId)
 * 2) Shipping Line (#bnfId -> fillVgmVesselDrpDown / getVgmBnfConfig DWR)
 * 3) Booking No (#bookNo -> checkBkgExists DWR + copy guard)
 * 4) Shipper Type (#others -> getShipperByShipperType -> getShipperDocsById DWR)
 * 5) Container No (#cntnrNo -> getGrossWt DWR; e-Weighbridge encVgmWbId wins)
 * 6) Remaining unlocked container, method/weights, weighbridge, and WT_DECLARATION PDF.
 * Never clicks Save or Send To Liner.
 */
export async function fillOdexNewVgm(options: FillOdexOptions): Promise<OdexFillResult> {
  const doc = options.doc ?? document;
  const win = doc.defaultView as OdexWindow | null;
  const result: OdexFillResult = {
    ok: false,
    filled: [],
    locked: [],
    failed: [],
    warnings: [],
    attached: false,
    encVgmWbIdMatched: false,
  };

  const initialEncVgmId = (doc.getElementById('encVgmId') as HTMLInputElement | null)?.value?.trim() ?? '';
  if (initialEncVgmId && !options.allowOverwriteSaved) {
    result.abortedReason = `This ODeX form already belongs to saved VGM (${initialEncVgmId}). Open a fresh New VGM or confirm overwrite first.`;
    return result;
  }

  // Phase 1: Shipping Line (before Booking No so checkBkgExists doesn't fire twice).
  const bnfEl = doc.getElementById('bnfId') as HTMLSelectElement | null;
  if (options.shippingLineId && bnfEl && bnfEl.value !== options.shippingLineId) {
    trySetSelect(doc, 'bnfId', 'Shipping Line', options.shippingLineId, result);
    const settled = await waitForDwrSettle(doc);
    if (!settled) {
      result.abortedReason = 'Timed out waiting for ODeX shipping line configuration DWR.';
      return result;
    }
  }

  const abortAfterBnf = checkFormStillSafe(doc, initialEncVgmId, Boolean(options.allowOverwriteSaved));
  if (abortAfterBnf) {
    result.abortedReason = abortAfterBnf;
    return result;
  }

  // Phase 2: Booking No (may invoke checkBkgExists -> user confirm copyPyrVGM.do).
  if (options.bookingNo.trim()) {
    const upperBook = options.bookingNo.trim().toUpperCase();
    const bookEl = doc.getElementById('bookNo') as HTMLInputElement | null;
    if (bookEl && normalizeCmp(bookEl.value) !== normalizeCmp(upperBook)) {
      trySetInput(doc, 'bookNo', 'Booking No', upperBook, result);
      const settled = await waitForDwrSettle(doc);
      if (!settled) {
        result.abortedReason = 'Timed out waiting for ODeX booking lookup (checkBkgExists).';
        return result;
      }
      const abortAfterBook = checkFormStillSafe(doc, initialEncVgmId, Boolean(options.allowOverwriteSaved));
      if (abortAfterBook) {
        result.abortedReason = abortAfterBook;
        return result;
      }
    }
  }

  // Phase 3: Third-Party Shipper (#others -> getShipperByShipperType -> getShipperDocsById).
  const othersRadio = doc.getElementById('others') as HTMLInputElement | null;
  if (othersRadio && !othersRadio.checked) {
    othersRadio.checked = true;
    othersRadio.click();
    dispatchDocEvent(doc, othersRadio, 'change');
    const settled = await waitForDwrSettle(doc);
    if (!settled) {
      result.abortedReason = 'Timed out loading ODeX third-party shipper list.';
      return result;
    }
  }

  trySetInput(doc, 'shipperNm1', 'Shipper Name', options.customer.name.trim(), result, {
    dispatchChange: false,
  });

  if (typeof win?.setTPShipperId === 'function') {
    win.setTPShipperId();
  }
  if (typeof win?.getShipperDocsById === 'function') {
    win.getShipperDocsById();
  } else {
    const shipperNm1 = doc.getElementById('shipperNm1');
    if (shipperNm1) dispatchDocEvent(doc, shipperNm1, 'change');
  }

  const shipperDocsSettled = await waitForDwrSettle(doc);
  if (!shipperDocsSettled) {
    result.abortedReason = 'Timed out waiting for ODeX shipper registration details (getShipperDocsById).';
    return result;
  }

  trySetSelect(doc, 'shipRegTP', 'Registration Type', options.customer.regType, result);
  trySetInput(doc, 'shipRegNo', 'Registration No', options.customer.regNo.trim(), result);

  const auth = resolveAuthorisedPerson(options.customer, options.authDefaults);
  trySetInput(doc, 'authPrsnNm', 'Authorised Person Name', auth.name, result);
  trySetInput(doc, 'authPrsnDesg', 'Designation', auth.designation, result);
  trySetInput(doc, 'authPrsnCntctNo', '24x7 Contact No', auth.contact, result);

  // Phase 4: Container No -> getGrossWt() DWR.
  const cleanCntnr = options.row.containerNo.trim().toUpperCase();
  const cntnrEl = doc.getElementById('cntnrNo') as HTMLInputElement | null;
  if (cntnrEl && normalizeCmp(cntnrEl.value) !== normalizeCmp(cleanCntnr)) {
    trySetInput(doc, 'cntnrNo', 'Container No', cleanCntnr, result);
    const grossSettled = await waitForDwrSettle(doc);
    if (!grossSettled) {
      result.abortedReason = 'Timed out waiting for ODeX container/weighbridge lookup (getGrossWt).';
      return result;
    }
  }

  const abortAfterCntnr = checkFormStillSafe(doc, initialEncVgmId, Boolean(options.allowOverwriteSaved));
  if (abortAfterCntnr) {
    result.abortedReason = abortAfterCntnr;
    return result;
  }

  // Phase 5: Evaluate integrated e-Weighbridge result (encVgmWbId).
  const encVgmWbId = (doc.getElementById('encVgmWbId') as HTMLInputElement | null)?.value?.trim() ?? '';
  result.encVgmWbIdMatched = encVgmWbId !== '';

  trySetSelect(doc, 'cntnrSize', 'Container Size', options.row.containerSize, result);
  trySetSelect(doc, 'cntnrTp', 'Container Type', options.row.containerType, result);
  trySetSelect(doc, 'cargoTp', 'Cargo Type', options.row.cargoType, result);
  if (options.row.cargoType === 'HAZ') {
    if (options.row.unNo.trim()) trySetInput(doc, 'unNo1', 'UN No', options.row.unNo.trim(), result);
    if (options.row.imdgClass.trim()) trySetSelect(doc, 'imoNo1', 'IMDG Class', options.row.imdgClass.trim(), result);
  }
  trySetInput(doc, 'cscPlateMaxWtLimit', 'CSC Max Weight', options.row.cscMaxWt.trim(), result, {
    normalizeNumericCompare: true,
  });

  // Method & Weight (after getShipperDocsById & getGrossWt completed!).
  const m1 = doc.getElementById('vgmEvalMethod1') as HTMLInputElement | null;
  const m2 = doc.getElementById('vgmEvalMethod2') as HTMLInputElement | null;
  if (options.method === '2') {
    if (m2 && !m2.disabled) {
      m2.checked = true;
      m2.click();
      dispatchDocEvent(doc, m2, 'change');
      trySetInput(doc, 'cargoWt', 'Cargo Weight', String(parseWeight(options.row.cargoWt) || options.row.cargoWt), result, {
        normalizeNumericCompare: true,
      });
      trySetInput(doc, 'tareWt', 'Tare Weight', String(parseWeight(options.row.tareWt) || options.row.tareWt), result, {
        normalizeNumericCompare: true,
      });
      if (typeof win?.calTotWt === 'function') {
        win.calTotWt();
      }
      result.filled.push('vgmEvalMethod2');
    } else {
      result.locked.push({
        field: 'vgmEvalMethod2',
        label: 'VGM Evaluation Method 2',
        expected: 'Method 2',
        actual: m2?.disabled ? 'Disabled by ODeX (Method 1 active)' : 'Unavailable',
      });
      if (m1 && !m1.disabled) {
        m1.checked = true;
        dispatchDocEvent(doc, m1, 'change');
      }
      const parsedVgm = parseWeight(options.row.vgmWt);
      trySetInput(doc, 'totWt', 'Total VGM Weight', Number.isFinite(parsedVgm) ? String(parsedVgm) : options.row.vgmWt, result, {
        normalizeNumericCompare: true,
      });
    }
  } else {
    if (m1 && !m1.disabled && !m1.checked) {
      m1.checked = true;
      m1.click();
      dispatchDocEvent(doc, m1, 'change');
    }
    const parsedVgm = parseWeight(options.row.vgmWt);
    trySetInput(doc, 'totWt', 'Total VGM Weight', Number.isFinite(parsedVgm) ? String(parsedVgm) : options.row.vgmWt, result, {
      normalizeNumericCompare: true,
    });
  }

  // Weighbridge details (never force-unlock when ODeX locks them).
  const [line1, line2, line3] = splitAddressLines(options.weighbridge.address);
  trySetInput(doc, 'weighBridgeRegNo', 'Weighbridge Reg No', options.weighbridge.regNo.trim(), result);
  trySetInput(doc, 'weighBridgeAddrLn1', 'Weighbridge Addr Line 1', line1, result);
  trySetInput(doc, 'weighBridgeAddrLn2', 'Weighbridge Addr Line 2', line2, result);
  trySetInput(doc, 'weighBridgeAddrLn3', 'Weighbridge Addr Line 3', line3, result);
  trySetInput(doc, 'weighBridgeSlipNo', 'Weighbridge Slip No', options.row.weighBridgeSlip.trim(), result);
  trySetInput(
    doc,
    'weighBridgeWtTs',
    'Weighing Date & Time',
    normalizeTime24Hour(options.row.weighingDateTime.trim()),
    result,
  );

  // Actionable ODeX requirement warnings
  if (win?.isbookLineReq && !((doc.getElementById('bookLinId') as HTMLSelectElement | null)?.value?.trim())) {
    result.warnings.push('Selected shipping line requires Booking Line (#bookLinId) to be chosen manually on ODeX.');
  }
  if (win?.isVslMndtry && !((doc.getElementById('vesselNm') as HTMLSelectElement | HTMLInputElement | null)?.value?.trim())) {
    result.warnings.push('Selected shipping line requires Vessel Name (#vesselNm) on ODeX.');
  }
  const shipperIdVal = (doc.getElementById('shipperId') as HTMLInputElement | null)?.value?.trim() ?? '';
  if (othersRadio?.checked && !shipperIdVal && !hasAuthLetterAttachment(doc)) {
    result.warnings.push(
      'Third-party shipper is unregistered on ODeX: attach an Authorization Letter (AUTH_LETTER) before Send To Liner.',
    );
  }

  // Phase 6: Optional attachment check — block attaching conflicting PDF if ODeX e-Weighbridge disagrees!
  const wbConflicts = result.encVgmWbIdMatched ? hasRowWbConflict(doc, options.row, options.weighbridge) : [];
  if (!options.pdfBlob || !options.pdfFilename) {
    result.attached = false;
  } else if (wbConflicts.length > 0) {
    result.warnings.push(
      `ODeX e-Weighbridge (${wbConflicts.map((c) => c.label).join(', ')}) disagrees with your roster row. Sync roster to ODeX values before attaching the Annexure-1 PDF.`,
    );
    result.attached = false;
  } else {
    result.attached = attachPdfToOdex(doc, options.pdfBlob, options.pdfFilename, result);
  }

  result.ok = result.failed.length === 0 && !result.abortedReason && wbConflicts.length === 0;
  return result;
}

export function openFreshNewVgm(win: Window = window): void {
  win.location.assign('/newPyrVGM.do');
}
