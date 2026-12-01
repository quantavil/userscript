export type WorkspaceTab = 'entry' | 'history' | 'customers' | 'weighbridges';

export type HistoryAction = 'fill' | 'pdf-single' | 'pdf-multi' | 'docx-single' | 'docx-multi' | 'search-pdf';

export interface HistoryEntry {
  id: string;
  timestamp: string;
  action: HistoryAction;
  bookingNo: string;
  shippingLineName: string;
  customerName: string;
  weighbridgeName: string;
  containers: string[];
  totalVgmKg: number;
  pdfFilename?: string;
  attached?: boolean;
  batchSnapshot?: VgmBatch;
}

export type VgmMethod = '1' | '2';

export type VgmRowStatus = 'pending' | 'filled' | 'done';

export interface CustomerRecord {
  id: string;
  name: string;
  regType: string;
  regNo: string;
  authorizedOfficial: string;
  contactNo: string;
  footerText: string;
  logoDataUrl?: string;
  sealDataUrl?: string;
  isSample?: boolean;
}

export interface WeighbridgeRecord {
  id: string;
  regNo: string;
  name: string;
  address: string;
  isSample?: boolean;
}

export interface AuthPersonDefaults {
  name: string;
  designation: string;
  contactNo: string;
}

export interface VgmContainerRow {
  id: string;
  containerNo: string;
  containerSize: string;
  containerType: string;
  cargoType: string;
  cscMaxWt: string;
  cargoWt: string;
  tareWt: string;
  vgmWt: string;
  weighBridgeSlip: string;
  weighingDateTime: string;
  unNo: string;
  imdgClass: string;
  status: VgmRowStatus;
}

export interface VgmBatch {
  shippingLineId: string;
  shippingLineName: string;
  bookingNo: string;
  customerId: string;
  weighbridgeId: string;
  method: VgmMethod;
  activeIndex: number;
  rows: VgmContainerRow[];
}

export interface ShippingLineOption {
  value: string;
  label: string;
}

export interface StatusNotice {
  kind: 'ok' | 'err' | 'info' | 'warn';
  text: string;
}

export interface MastersBackupPayload {
  version: number;
  exportedAt: string;
  customers: CustomerRecord[];
  weighbridges: WeighbridgeRecord[];
}

export interface OdexPageContext {
  isNewVgm: boolean;
  isSearchVgm: boolean;
  encVgmId: string;
  encVgmWbId: string;
  bnfId: string;
  isWbDataOnly: boolean;
  isBookLineReq: boolean;
  bookLinId: string;
  isVslMndtry: boolean;
  vesselNm: string;
  method2Enabled: boolean;
  thirdPartyChecked: boolean;
  shipperId: string;
  hasAuthLetter: boolean;
}

export interface OdexLockedField {
  field: string;
  label: string;
  expected: string;
  actual: string;
}

export interface OdexFillResult {
  ok: boolean;
  abortedReason?: string;
  filled: string[];
  locked: OdexLockedField[];
  failed: string[];
  warnings: string[];
  attached: boolean;
  encVgmWbIdMatched: boolean;
}
