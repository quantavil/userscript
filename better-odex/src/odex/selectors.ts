import type { AuthPersonDefaults, OdexPageContext, ShippingLineOption } from '../domain/types';

export interface OdexWindow extends Window {
  isWbDataOnly?: boolean;
  isbookLineReq?: boolean;
  isVslMndtry?: boolean;
  dwr?: {
    engine?: {
      _batches?: unknown[] | Record<string, unknown>;
      _batchesLength?: number;
      _batchQueue?: unknown[];
    };
  };
  jQuery?: (el: Element) => { trigger: (ev: string) => void };
  $?: (el: Element) => { trigger: (ev: string) => void };
  setTPShipperId?: () => void;
  getShipperDocsById?: () => void;
  addAttachment?: (flag: string) => void;
  calTotWt?: () => void;
}

export function isNewVgmPage(
  loc: Location | undefined = typeof window !== 'undefined' ? window.location : undefined,
  doc: Document = document,
): boolean {
  const path = loc?.pathname ?? '';
  if (
    path.includes('newPyrVGM.do') ||
    path.includes('editPyrVGM.do') ||
    path.includes('copyPyrVGM.do') ||
    path.includes('savePyrVGM.do')
  ) {
    return true;
  }
  return Boolean(doc.getElementById('cntnrNo') && doc.getElementById('bnfId'));
}

export function isSearchVgmPage(
  loc: Location | undefined = typeof window !== 'undefined' ? window.location : undefined,
  doc: Document = document,
): boolean {
  if (loc?.pathname.includes('loadPyrVGMRequest.do')) return true;
  return Boolean(doc.getElementById('vgmSerachTable'));
}

export function readDomAuthPerson(doc: Document = document): AuthPersonDefaults {
  const name = (doc.getElementById('authPrsnNm') as HTMLInputElement | null)?.value?.trim() ?? '';
  const designation = (doc.getElementById('authPrsnDesg') as HTMLInputElement | null)?.value?.trim() ?? '';
  const contactNo = (doc.getElementById('authPrsnCntctNo') as HTMLInputElement | null)?.value?.trim() ?? '';
  return { name, designation, contactNo };
}

export function getOdexShippingLines(doc: Document = document): ShippingLineOption[] {
  const sel = doc.getElementById('bnfId') as HTMLSelectElement | null;
  if (!sel) return [];
  const options: ShippingLineOption[] = [];
  for (const opt of Array.from(sel.options)) {
    const val = opt.value?.trim();
    const label = opt.textContent?.trim();
    if (val && label && val !== '' && label.toLowerCase() !== 'select') {
      options.push({ value: val, label });
    }
  }
  return options;
}

/**
 * Enumerates active attachment row indices in `#table-bodyAttch` (ignoring `#attachmentRowId` template
 * which uses `ref_attFile0`), handling index gaps left when earlier rows are deleted.
 */
export function findAttachmentRowIndices(doc: Document = document): number[] {
  const tbody = doc.getElementById('table-bodyAttch');
  if (!tbody) return [];
  const seen = new Set<number>();
  const inputs = tbody.querySelectorAll('input[id^="attFile"], input[id^="encAttDtlsId"]');
  for (const el of Array.from(inputs)) {
    const match = el.id.match(/^(?:attFile|encAttDtlsId)(\d+)$/);
    if (match) {
      seen.add(Number(match[1]));
    }
  }
  return Array.from(seen).sort((a, b) => a - b);
}

export function hasAuthLetterAttachment(doc: Document = document): boolean {
  for (const idx of findAttachmentRowIndices(doc)) {
    const titleEl = doc.getElementById(`attTitle${idx}`) as HTMLSelectElement | null;
    if (titleEl?.value.trim() !== 'AUTH_LETTER') continue;
    const encId = (doc.getElementById(`encAttDtlsId${idx}`) as HTMLInputElement | null)?.value?.trim() ?? '';
    const tempId = (doc.getElementById(`encTempAttDtlsId${idx}`) as HTMLInputElement | null)?.value?.trim() ?? '';
    const fileEl = doc.getElementById(`attFile${idx}`) as HTMLInputElement | null;
    if (encId || tempId || (fileEl?.files && fileEl.files.length > 0) || fileEl?.value?.trim()) {
      return true;
    }
  }
  return false;
}

function isElementVisible(el: HTMLElement | null): boolean {
  if (!el) return false;
  return el.style.display !== 'none' && !el.hidden;
}

export function readOdexPageContext(
  doc: Document = document,
  loc: Location | undefined = doc.defaultView?.location,
): OdexPageContext {
  const win = doc.defaultView as OdexWindow | null;
  const encVgmId = (doc.getElementById('encVgmId') as HTMLInputElement | null)?.value?.trim() ?? '';
  const encVgmWbId = (doc.getElementById('encVgmWbId') as HTMLInputElement | null)?.value?.trim() ?? '';
  const bnfId = (doc.getElementById('bnfId') as HTMLSelectElement | null)?.value?.trim() ?? '';
  const bookLinField = doc.getElementById('bookLinField');
  const bookLinId = (doc.getElementById('bookLinId') as HTMLSelectElement | null)?.value?.trim() ?? '';
  const vesselNm = (doc.getElementById('vesselNm') as HTMLSelectElement | HTMLInputElement | null)?.value?.trim() ?? '';
  const wbRegEl = doc.getElementById('weighBridgeRegNo') as HTMLInputElement | null;
  const method2El = doc.getElementById('vgmEvalMethod2') as HTMLInputElement | null;
  const othersEl = doc.getElementById('others') as HTMLInputElement | null;
  const shipperId = (doc.getElementById('shipperId') as HTMLInputElement | null)?.value?.trim() ?? '';

  return {
    isNewVgm: isNewVgmPage(loc, doc),
    isSearchVgm: isSearchVgmPage(loc, doc),
    encVgmId,
    encVgmWbId,
    bnfId,
    isWbDataOnly: Boolean(win?.isWbDataOnly === true || wbRegEl?.readOnly),
    isBookLineReq: Boolean(win?.isbookLineReq === true || isElementVisible(bookLinField)),
    bookLinId,
    isVslMndtry: Boolean(win?.isVslMndtry === true || doc.querySelector('.vslFiled.required')),
    vesselNm,
    method2Enabled: Boolean(method2El && !method2El.disabled),
    thirdPartyChecked: Boolean(othersEl?.checked),
    shipperId,
    hasAuthLetter: hasAuthLetterAttachment(doc),
  };
}
