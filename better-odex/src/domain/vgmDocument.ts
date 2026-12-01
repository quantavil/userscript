import { CARGO_TYPE_DOC_LABEL, CONTAINER_SIZES, CONTAINER_TYPES } from './constants';
import {
  formatDateDDMMYYYY,
  formatWeight,
  hasMatchingMethodBreakdown,
  normalizeTime24Hour,
  summarizeContainerSizes,
} from './formatters';
import type { CustomerRecord, VgmBatch, VgmContainerRow, WeighbridgeRecord } from './types';

export type Rgb = [number, number, number];

export const VGM_THEME = {
  navyHex: '1F3864',
  navyRgb: [31, 56, 100] as Rgb,
  blueHex: '215F9A',
  blueRgb: [33, 95, 154] as Rgb,
  zebraHex: 'D9E2F3',
  zebraRgb: [217, 226, 243] as Rgb,
  totalFillHex: 'E8EFF7',
  totalFillRgb: [232, 239, 247] as Rgb,
  whiteHex: 'FFFFFF',
  whiteRgb: [255, 255, 255] as Rgb,
  inkHex: '000000',
  inkRgb: [0, 0, 0] as Rgb,
  declInkHex: '333333',
  declInkRgb: [51, 51, 51] as Rgb,
  mutedHex: '666666',
  mutedRgb: [102, 102, 102] as Rgb,
  borderHex: '1E293B',
  borderRgb: [30, 41, 59] as Rgb,
} as const;

const VGM_TITLE = 'INFORMATION ABOUT VERIFIED GROSS MASS OF CONTAINER (VGM)';
const VGM_DECLARATION_TITLE = 'DECLARATION & SIGNATURE';
const VGM_DECLARATION_TEXT =
  'I/We hereby declare that the VGM information provided above is accurate and has been obtained using an approved weighing method as per SOLAS regulations.';
const VGM_REMARKS_TITLE = 'Remarks:';
const VGM_REMARKS_TEXT =
  '** Shippers not having IEC/CIN No. may provide PAN (Company) or Aadhaar / Passport No. (Individual).';

export const VGM_PARTICULARS_HEADERS: [string, string, string] = ['Sr.No', 'Details of Information', 'Particulars'];
export const VGM_PARTICULARS_COL_WEIGHTS = [0.075, 0.525, 0.4] as const;

const VGM_MULTI_HEADERS = [
  'S.R. No',
  'Booking No',
  'Container Number',
  'Size',
  'Max. Permissible Weight (CSC Plate)',
  'Container Tare Weight',
  'Cargo Weight (KG)',
  'Verified Gross Mass (KG)',
  'Date of Weighing',
  'Weighing Slip No.',
] as const;

export const VGM_MULTI_COL_WEIGHTS = [0.048, 0.129, 0.124, 0.07, 0.102, 0.091, 0.091, 0.097, 0.151, 0.097] as const;

interface VgmContainerDetailSection {
  sectionTitle: string;
  headers: readonly string[];
  rows: string[][];
  vgmColIndex: number;
  totalCargoLabel: string;
  totalCargoValue: string;
}

export interface VgmDocumentModel {
  mode: 'single' | 'multi';
  title: string;
  particulars: Array<[string, string, string]>;
  containerDetails?: VgmContainerDetailSection;
  mandatoryNote: string;
  declarationTitle: string;
  declarationText: string;
  signature: {
    authorizedOfficial: string;
    shipperName: string;
    dateStr: string;
    methodLabel: string;
    remarksTitle: string;
    remarksText: string;
    footerText: string;
  };
}

function parseNum(value: string | undefined): number {
  return Number((value ?? '').replace(/,/g, '').trim()) || 0;
}

function formatTotalKg(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(2);
}

function weighbridgeLine(weighbridge: WeighbridgeRecord | null): string {
  return [weighbridge?.regNo, weighbridge?.name, weighbridge?.address].filter(Boolean).join(', ') || '-';
}

function sizeShortLabel(row: VgmContainerRow): string {
  const size = row.containerSize === '1X20' ? "20'" : row.containerSize === '1X40' ? "40'" : row.containerSize || '';
  const type = row.containerType || '';
  return [size, type].filter(Boolean).join(' ') || '-';
}

function summarizeCargoTypes(rows: VgmContainerRow[]): string {
  const labels = Array.from(
    new Set(rows.map((r) => CARGO_TYPE_DOC_LABEL[r.cargoType] || r.cargoType).filter(Boolean)),
  );
  return labels.join(' / ') || 'Normal';
}

export function buildVgmDocumentModel(
  mode: 'single' | 'multi',
  batch: VgmBatch,
  customer: CustomerRecord | null,
  weighbridge: WeighbridgeRecord | null,
  targetRow?: VgmContainerRow,
): VgmDocumentModel {
  const bookingNo = (batch.bookingNo ?? '').trim().toUpperCase() || '-';
  const shipperName = (customer?.name ?? '').trim();
  const shipperRegLabel = `Shipper Registration / License No (${customer?.regType || 'IEC No / CIN No'}) **`;
  const shipperRegNo = (customer?.regNo ?? '').trim();
  const authorizedOfficial = (customer?.authorizedOfficial ?? '').trim();
  const contactNo = (customer?.contactNo ?? '').trim();
  const wbText = weighbridgeLine(weighbridge);
  const dateStr = formatDateDDMMYYYY();

  if (mode === 'single') {
    const row = targetRow ?? batch.rows[0];
    const methodSummary =
      batch.method === '2' ? 'Method-2 (Calculated: Cargo + Tare)' : 'Method-1 (Weighed Packed Container)';
    const breakdown =
      row && hasMatchingMethodBreakdown(row)
        ? `\n${formatWeight(row.cargoWt)} + ${formatWeight(row.tareWt)} = ${formatWeight(row.vgmWt)}`
        : '';

    const particulars: Array<[string, string, string]> = [
      ['1*', 'Booking No.', bookingNo],
      ['1A*', 'Name of the Shipper', shipperName || '-'],
      ['2*', shipperRegLabel, shipperRegNo || '-'],
      ['3*', 'Name & Designation of Authorized Official of Shipper', authorizedOfficial || '-'],
      ['4*', '24 x 7 Contact Details of Authorized Official of Shipper', contactNo || '-'],
      ['4A*', 'Container No.', (row?.containerNo ?? '').trim().toUpperCase() || '-'],
      [
        '5*',
        'Container Size (TEU / FEU / Others)',
        row
          ? `1 x ${CONTAINER_SIZES[row.containerSize] || row.containerSize} (${CONTAINER_TYPES[row.containerType] || row.containerType})`
          : '-',
      ],
      ['6*', 'Maximum Permissible Weight of Container as per CSC Plate', row ? formatWeight(row.cscMaxWt) : '-'],
      ['7*', 'Weighbridge Registration No & Address of Weighbridge', wbText],
      ['8*', 'Weighing Method (Method-1 / Method-2)', `${methodSummary}${breakdown}`],
      ['9*', 'Verified Gross Mass of the Container (KG / MT / LBS)', row ? formatWeight(row.vgmWt) : '-'],
      ['10*', 'Date & Time of Weighing', normalizeTime24Hour(row?.weighingDateTime ?? '') || '-'],
      ['11*', 'Weighing Slip No.', row?.weighBridgeSlip || '-'],
      [
        '12*',
        'Type (Normal / Reefer / Hazardous / Others)',
        row ? CARGO_TYPE_DOC_LABEL[row.cargoType] || row.cargoType || 'Normal' : 'Normal',
      ],
      [
        '13*',
        'If Hazardous, UN No, IMDG Class',
        row?.cargoType === 'HAZ' ? `UN No: ${row.unNo || '-'} / IMDG: ${row.imdgClass || '-'}` : 'N.A.',
      ],
    ];

    return {
      mode: 'single',
      title: VGM_TITLE,
      particulars,
      mandatoryNote: '* Mandatory Fields',
      declarationTitle: VGM_DECLARATION_TITLE,
      declarationText: VGM_DECLARATION_TEXT,
      signature: {
        authorizedOfficial,
        shipperName,
        dateStr,
        methodLabel: methodSummary,
        remarksTitle: VGM_REMARKS_TITLE,
        remarksText: VGM_REMARKS_TEXT,
        footerText: (customer?.footerText ?? '').trim(),
      },
    };
  }

  const totalCargo = batch.rows.reduce((sum, r) => sum + parseNum(r.cargoWt), 0);
  const totalVgm = batch.rows.reduce((sum, r) => sum + parseNum(r.vgmWt), 0);
  const methodShort = batch.method === '2' ? 'Method-2' : 'Method-1';
  const methodDesc = batch.method === '2' ? 'Method-2 (Calculated VGM)' : 'Method-1 (Weighed Packed Container)';
  const hazSummary = batch.rows
    .filter((r) => r.cargoType === 'HAZ')
    .map((r) => `${r.containerNo || 'Row'}: UN ${r.unNo || '-'} / IMDG ${r.imdgClass || '-'}`)
    .join('; ');

  const particulars: Array<[string, string, string]> = [
    ['1*', 'Name of the Shipper', shipperName || '-'],
    ['2*', shipperRegLabel, shipperRegNo || '-'],
    ['3*', 'Name & Designation of Authorized Official of Shipper', authorizedOfficial || '-'],
    ['4*', '24 x 7 Contact Details of Authorized Official of Shipper', contactNo || '-'],
    ['5*', 'Container Size (TEU / FEU / Others)', `${summarizeContainerSizes(batch.rows)} (Total: ${batch.rows.length})`],
    ['6*', 'Maximum Permissible Weight of Container as per CSC Plate', 'AS PER DETAIL'],
    ['7*', 'Weighbridge Registration No & Address of Weighbridge', wbText],
    ['8*', 'Weighing Method (Method-1 / Method-2)', methodShort],
    [
      '9*',
      'Verified Gross Mass of the Container (KG / MT / LBS)',
      totalVgm > 0 ? `AS PER DETAIL (Total: ${formatTotalKg(totalVgm)} KG)` : 'AS PER DETAIL',
    ],
    ['10*', 'Date & Time of Weighing', 'AS PER DETAIL'],
    ['11*', 'Weighing Slip No.', 'AS PER DETAIL'],
    ['12*', 'Type (Normal / Reefer / Hazardous / Others)', summarizeCargoTypes(batch.rows)],
    ['13*', 'If Hazardous, UN No, IMDG Class', hazSummary || 'N.A.'],
  ];

  const containerRows = batch.rows.map((r, idx) => [
    String(idx + 1),
    bookingNo,
    (r.containerNo ?? '').trim().toUpperCase() || '-',
    sizeShortLabel(r),
    r.cscMaxWt || '-',
    r.tareWt || '-',
    r.cargoWt || '-',
    r.vgmWt || '-',
    normalizeTime24Hour(r.weighingDateTime ?? '') || '-',
    r.weighBridgeSlip || '-',
  ]);

  return {
    mode: 'multi',
    title: VGM_TITLE,
    particulars,
    containerDetails: {
      sectionTitle: 'VGM CONTAINER DETAILS (KG)',
      headers: VGM_MULTI_HEADERS,
      rows: containerRows,
      vgmColIndex: 7,
      totalCargoLabel: 'Total Cargo Weight:',
      totalCargoValue: `${formatTotalKg(totalCargo)} KG`,
    },
    mandatoryNote: '* Mandatory Fields',
    declarationTitle: VGM_DECLARATION_TITLE,
    declarationText: VGM_DECLARATION_TEXT,
    signature: {
      authorizedOfficial,
      shipperName,
      dateStr,
      methodLabel: methodDesc,
      remarksTitle: VGM_REMARKS_TITLE,
      remarksText: VGM_REMARKS_TEXT,
      footerText: (customer?.footerText ?? '').trim(),
    },
  };
}
