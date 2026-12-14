import { normalizeTime24Hour, parseWeight, splitAddressLines } from '../domain/formatters';
import type {
  AuthPersonDefaults,
  CustomerRecord,
  OdexFillResult,
  VgmContainerRow,
  VgmMethod,
  WeighbridgeRecord,
} from '../domain/types';
import { normalizeKey } from '../domain/validators';
import { hasAuthLetterAttachment, type OdexWindow } from './selectors';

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

function trySetInput(
  doc: Document,
  id: string,
  label: string,
  value: string,
  result: OdexFillResult,
  options?: { dispatchChange?: boolean; normalizeNumericCompare?: boolean; optional?: boolean },
): boolean {
  const el = doc.getElementById(id) as HTMLInputElement | HTMLTextAreaElement | null;
  if (!el) {
    if (!options?.optional) result.failed.push(`${label} (#${id} missing)`);
    return false;
  }

  const current = el.value ?? '';
  // Programmatic `.value` writes bypass the field's `maxlength`; clip so ODeX never receives an over-long value.
  const maxLen = el.maxLength;
  const desired = maxLen > 0 && value.length > maxLen ? value.slice(0, maxLen) : value;
  const clipped = desired.length < value.length;
  if (el.disabled || ('readOnly' in el && el.readOnly)) {
    const matches = options?.normalizeNumericCompare
      ? Math.abs(parseWeight(current) - parseWeight(desired)) < 0.01
      : normalizeKey(current) === normalizeKey(desired);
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
  if (clipped) result.warnings.push(`${label} was longer than ODeX allows (${maxLen} chars) and was shortened.`);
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
    if (desiredVal && normalizeKey(currentVal) !== normalizeKey(desiredVal)) {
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

export interface FillOdexOptions {
  doc?: Document;
  shippingLineId: string;
  bookingNo: string;
  method: VgmMethod;
  customer: CustomerRecord;
  weighbridge: WeighbridgeRecord;
  authDefaults: AuthPersonDefaults;
  row: VgmContainerRow;
  allowOverwriteSaved?: boolean;
}

/**
 * Fills ODeX `newPyrVGM.do` sequentially following ODeX's DWR lifecycle:
 * 1) Saved-form guard (#encVgmId)
 * 2) Shipping Line (#bnfId -> fillVgmVesselDrpDown / getVgmBnfConfig DWR)
 * 3) Booking No (#bookNo -> checkBkgExists DWR + copy guard)
 * 4) Shipper Type (#others -> getShipperByShipperType -> getShipperDocsById DWR)
 * 5) Container No (#cntnrNo -> getGrossWt DWR; e-Weighbridge encVgmWbId wins)
 * 6) Remaining unlocked container, method/weights, and weighbridge fields.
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
    if (bookEl && normalizeKey(bookEl.value) !== normalizeKey(upperBook)) {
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
  if (othersRadio && !othersRadio.disabled && !othersRadio.checked) {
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
  // Some ODeX layouts prefill the Authorized Person from the login profile and omit these inputs; that is not a failure.
  trySetInput(doc, 'authPrsnNm', 'Authorised Person Name', auth.name, result, { optional: true });
  trySetInput(doc, 'authPrsnDesg', 'Designation', auth.designation, result, { optional: true });
  trySetInput(doc, 'authPrsnCntctNo', '24x7 Contact No', auth.contact, result, { optional: true });

  // Phase 4: Container No -> getGrossWt() DWR.
  const cleanCntnr = options.row.containerNo.trim().toUpperCase();
  const cntnrEl = doc.getElementById('cntnrNo') as HTMLInputElement | null;
  if (cntnrEl && normalizeKey(cntnrEl.value) !== normalizeKey(cleanCntnr)) {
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
  // An integrated e-Weighbridge supplies its own identity; keep it rather than overwrite with the master record.
  const wbNameEl = doc.getElementById('weighBridgeNm') as HTMLInputElement | null;
  if (!(result.encVgmWbIdMatched && wbNameEl?.value.trim())) {
    trySetInput(doc, 'weighBridgeNm', 'Weighbridge Name', options.weighbridge.name.trim(), result);
  }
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

  result.ok = result.failed.length === 0 && !result.abortedReason;
  return result;
}

export function openFreshNewVgm(win: Window = window): void {
  win.location.assign('/newPyrVGM.do');
}
