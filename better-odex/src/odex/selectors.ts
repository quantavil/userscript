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
  calTotWt?: () => void;
}

const SEARCH_PATHS = ['loadPyrVGMRequest.do', 'searchPyrVGMRequest.do'];
const NEW_PATHS = ['newPyrVGM.do', 'editPyrVGM.do', 'copyPyrVGM.do', 'savePyrVGM.do'];

function isSearchPath(path: string): boolean {
  return SEARCH_PATHS.some((p) => path.includes(p));
}

export function isNewVgmPage(
  loc: Location | undefined = typeof window !== 'undefined' ? window.location : undefined,
  doc: Document = document,
): boolean {
  const path = loc?.pathname ?? '';
  // The search page also carries cntnrNo/bnfId in its filter form, so a search route or results table wins over form paths.
  if (isSearchPath(path) || doc.getElementById('vgmSerachTable')) return false;
  if (NEW_PATHS.some((p) => path.includes(p))) return true;
  return Boolean(doc.getElementById('cntnrNo') && doc.getElementById('bnfId'));
}

export function isSearchVgmPage(
  loc: Location | undefined = typeof window !== 'undefined' ? window.location : undefined,
  doc: Document = document,
): boolean {
  if (isSearchPath(loc?.pathname ?? '')) return true;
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
function findAttachmentRowIndices(doc: Document = document): number[] {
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

function isElementVisible(doc: Document, el: HTMLElement | null): boolean {
  if (!el || el.hidden || el.style.display === 'none') return false;
  const computed = doc.defaultView?.getComputedStyle?.(el);
  if (computed && (computed.display === 'none' || computed.visibility === 'hidden')) return false;
  return true;
}

export function readOdexPageContext(doc: Document = document): OdexPageContext {
  const win = doc.defaultView as OdexWindow | null;
  const encVgmId = (doc.getElementById('encVgmId') as HTMLInputElement | null)?.value?.trim() ?? '';
  const bookLinField = doc.getElementById('bookLinField');
  const bookLinId = (doc.getElementById('bookLinId') as HTMLSelectElement | null)?.value?.trim() ?? '';
  const vesselNm = (doc.getElementById('vesselNm') as HTMLSelectElement | HTMLInputElement | null)?.value?.trim() ?? '';
  const method2El = doc.getElementById('vgmEvalMethod2') as HTMLInputElement | null;
  const othersEl = doc.getElementById('others') as HTMLInputElement | null;
  const shipperId = (doc.getElementById('shipperId') as HTMLInputElement | null)?.value?.trim() ?? '';

  return {
    encVgmId,
    isBookLineReq: Boolean(win?.isbookLineReq === true || isElementVisible(doc, bookLinField)),
    bookLinId,
    isVslMndtry: Boolean(win?.isVslMndtry === true || doc.querySelector('.vslFiled.required')),
    vesselNm,
    method2Enabled: Boolean(method2El && !method2El.disabled),
    thirdPartyChecked: Boolean(othersEl?.checked),
    shipperId,
    hasAuthLetter: hasAuthLetterAttachment(doc),
  };
}
