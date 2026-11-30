import { jsPDF } from 'jspdf';
import { autoTable, type CellInput, type Styles } from 'jspdf-autotable';
import { CARGO_TYPE_DOC_LABEL, CONTAINER_SIZES, CONTAINER_TYPES, PDF_SAFE_BUDGET_BYTES } from '../domain/constants';
import {
  formatDateDDMMYYYY,
  formatWeight,
  hasMatchingMethodBreakdown,
  summarizeContainerSizes,
} from '../domain/formatters';
import type { CustomerRecord, VgmBatch, VgmContainerRow, WeighbridgeRecord } from '../domain/types';
import { type GeneratedPdf, toGeneratedPdf } from './engine';

const INK: [number, number, number] = [15, 23, 42];
const LINE: [number, number, number] = [30, 41, 59];
const HEAD_FILL: [number, number, number] = [241, 245, 249];
const MARGIN = 12;
const LETTERHEAD_GAP = 30;
const TITLE = 'INFORMATION ABOUT VERIFIED GROSS MASS OF CONTAINER';

/** The built-in PDF fonts only cover Latin text; anything else would print as garbage. */
function printable(value: string): string {
  const text = value.replace(/₹/g, 'Rs.').replace(/\r|\t/g, ' ');
  const bad = text.match(/[^\n\x20-\x7E\xA0-\xFF–—‘’“”•…€™]/u);
  if (bad) throw new Error(`The PDF font cannot print "${bad[0]}". Please replace it and try again.`);
  return text;
}

/** Page, header and footer shared by both layouts. `px` converts the design's pixel sizes to millimetres. */
function createSheet(orientation: 'portrait' | 'landscape', designWidthPx: number, customer: CustomerRecord | null) {
  const doc = new jsPDF({ orientation, unit: 'mm', format: 'a4', compress: true });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const width = pageW - MARGIN * 2;
  const px = (n: number) => (n * (pageW - 14)) / designWidthPx;
  const pt = (n: number) => (px(n) * 72) / 25.4;
  doc.setTextColor(...INK);
  doc.setDrawColor(...LINE);

  const write = (text: string, x: number, y: number, size: number, bold = false, align: 'left' | 'center' = 'left') => {
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(pt(size));
    doc.text(printable(text), x, y, { align, baseline: 'top' });
  };

  const fitImage = (dataUrl: string, maxW: number, maxH: number) => {
    const img = doc.getImageProperties(dataUrl);
    const scale = Math.min(px(1), maxW / img.width, maxH / img.height);
    return { w: img.width * scale, h: img.height * scale };
  };

  const header = (compact: boolean): number => {
    let y = MARGIN;
    if (customer?.logoDataUrl) {
      const { w, h } = fitImage(customer.logoDataUrl, width, px(compact ? 76 : 86));
      doc.addImage(customer.logoDataUrl, MARGIN, y, w, h, undefined, 'FAST');
      y += h + px(8);
    } else {
      y = LETTERHEAD_GAP; // left blank so a letterhead can be placed by hand afterwards
    }
    write(TITLE, pageW / 2, y, 13, true, 'center');
    y += px(21);
    doc.setLineWidth(px(2));
    doc.line(MARGIN, y, pageW - MARGIN, y);
    return y + px(10);
  };

  const footer = (tableEndY: number, compact: boolean) => {
    const size = compact ? 10 : 10.5;
    const step = px(size * 1.4);
    const remarks = [
      'Remarks:',
      '* Indicates mandatory fields.',
      '** Shippers not having IEC No. or CIN No. may provide:',
      '    Company – PAN No.',
      '    Individuals / Indian National – Aadhaar No. / Passport No.',
    ];
    const seal = customer?.sealDataUrl
      ? fitImage(customer.sealDataUrl, px(compact ? 190 : 175), px(compact ? 84 : 74))
      : { w: 0, h: px(48) };
    const sealW = px(225);
    doc.setFontSize(pt(8.5));
    const regLines: string[] = customer?.footerText.trim()
      ? doc.splitTextToSize(printable(customer.footerText.trim()), width)
      : [];
    const blockH = Math.max(step * (remarks.length + 1) + px(6), seal.h + px(4) + step);
    const regH = regLines.length ? px(15) + regLines.length * px(11) : 0;

    let y = tableEndY + px(compact ? 12 : 14);
    if (y + blockH + regH > pageH - MARGIN) {
      doc.addPage();
      y = MARGIN;
    }
    const bottom = y + blockH;

    let ty = bottom - step * (remarks.length + 1) - px(6);
    write(`Date: ${formatDateDDMMYYYY()}`, MARGIN, ty, size, true);
    ty += step + px(6);
    remarks.forEach((line, i) => {
      write(line, MARGIN, ty + i * step, size, i === 0);
    });

    const sealX = pageW - MARGIN - sealW;
    const lineY = bottom - step;
    if (customer?.sealDataUrl) {
      doc.addImage(customer.sealDataUrl, sealX + (sealW - seal.w) / 2, lineY - px(4) - seal.h, seal.w, seal.h, undefined, 'FAST');
    }
    doc.setLineWidth(px(1));
    doc.line(sealX, lineY, sealX + sealW, lineY);
    write('Signature & Seal of Authorized Official', sealX + sealW / 2, lineY + px(4), size, true, 'center');

    if (regLines.length) {
      const ry = bottom + px(10);
      doc.line(MARGIN, ry, pageW - MARGIN, ry);
      regLines.forEach((line, i) => {
        write(line, MARGIN, ry + px(5) + i * px(11), 8.5);
      });
    }
  };

  const table = (opts: {
    startY: number;
    size: number;
    head?: string[];
    body: CellInput[][];
    columnStyles?: Record<number, Partial<Styles>>;
    center?: boolean;
  }): number => {
    const clean = (cell: CellInput): CellInput =>
      typeof cell === 'string'
        ? printable(cell)
        : cell && typeof cell === 'object' && 'content' in cell
          ? { ...cell, content: printable(String(cell.content)) }
          : cell;
    autoTable(doc, {
      startY: opts.startY,
      margin: MARGIN,
      theme: 'grid',
      rowPageBreak: 'avoid',
      head: opts.head ? [opts.head] : undefined,
      body: opts.body.map((row) => row.map(clean)),
      styles: {
        font: 'helvetica',
        fontStyle: 'bold',
        fontSize: pt(opts.size),
        textColor: INK,
        lineColor: LINE,
        lineWidth: px(1),
        cellPadding: { top: px(4), bottom: px(4), left: px(7), right: px(7) },
        halign: opts.center ? 'center' : 'left',
      },
      headStyles: { fillColor: HEAD_FILL },
      columnStyles: opts.columnStyles,
    });
    return (doc as jsPDF & { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;
  };

  return { doc, px, width, header, footer, table };
}

function weighbridgeLine(weighbridge: WeighbridgeRecord | null): string {
  return [weighbridge?.regNo, weighbridge?.name, weighbridge?.address].filter(Boolean).join(', ') || '-';
}

export function buildSingleVgmDoc(
  batch: VgmBatch,
  row: VgmContainerRow,
  customer: CustomerRecord | null,
  weighbridge: WeighbridgeRecord | null,
): jsPDF {
  const sheet = createSheet('portrait', 780, customer);
  const authDisplay = [customer?.authorizedOfficial.trim(), customer?.contactNo.trim()].filter(Boolean).join(' | ');
  const method =
    batch.method === '2' ? 'Method-2 (Calculated: Cargo + Tare)' : 'Method-1 (Weighed Packed Container)';
  const breakdown = hasMatchingMethodBreakdown(row)
    ? `\n${formatWeight(row.cargoWt)} + ${formatWeight(row.tareWt)} = ${formatWeight(row.vgmWt)}`
    : '';

  const rows: Array<[string, string, string]> = [
    ['1*', 'Booking No.', batch.bookingNo.trim().toUpperCase()],
    ['1A*', 'Name of the Shipper', customer?.name ?? ''],
    ['2*', `Shipper Registration (${customer?.regType || 'IEC No'}) **`, customer?.regNo ?? ''],
    ['3*', 'Name, Designation & 24x7 Contact of Authorized Official', authDisplay],
    ['4*', 'Container No.', row.containerNo.trim().toUpperCase()],
    [
      '5*',
      'Container Size & Type (TEU / FEU / Other)',
      `1 x ${CONTAINER_SIZES[row.containerSize] || row.containerSize} — ${CONTAINER_TYPES[row.containerType] || row.containerType}`,
    ],
    ['6*', 'Maximum permissible weight of container as per CSC plate', formatWeight(row.cscMaxWt)],
    ['7*', 'Verified Gross Mass Weight (VGM)', formatWeight(row.vgmWt)],
    ['8*', 'Weighing Method (SOLAS Method-1 / Method-2)', method + breakdown],
    ['9*', 'Date & Time of Weighing', row.weighingDateTime],
    ['10*', 'Weighing Slip No.', row.weighBridgeSlip],
    ['11*', 'Weighbridge Registration No., Name & Address', weighbridgeLine(weighbridge)],
    ['12', 'Cargo Type (Normal / Reefer / Hazardous / Others)', CARGO_TYPE_DOC_LABEL[row.cargoType] || row.cargoType],
    ['13', 'If Hazardous, UN No. & IMDG Class', row.cargoType === 'HAZ' ? `UN No: ${row.unNo || '-'} / IMDG: ${row.imdgClass || '-'}` : 'NA'],
  ];

  const endY = sheet.table({
    startY: sheet.header(true),
    size: 11,
    head: ['Sr.', 'Details of Information', 'Particulars'],
    body: rows.map(([num, label, value]) => [num, label, value || '-']),
    columnStyles: { 0: { cellWidth: sheet.px(48), halign: 'center' }, 1: { cellWidth: sheet.width * 0.44 } },
  });
  sheet.footer(endY, true);
  return sheet.doc;
}

export function buildMultiVgmDoc(
  batch: VgmBatch,
  customer: CustomerRecord | null,
  weighbridge: WeighbridgeRecord | null,
): jsPDF {
  const sheet = createSheet('landscape', 1040, customer);
  const totalVgm = batch.rows.reduce((sum, r) => sum + (Number(r.vgmWt.replace(/,/g, '')) || 0), 0);
  const firstRow = batch.rows[0];
  const method =
    batch.method === '2'
      ? 'Method-2 (Calculated: Cargo Wt. + Tare Cont. Wt.)'
      : batch.rows.some(hasMatchingMethodBreakdown)
        ? 'Method-1 (Weighed Packed Container — Cargo Wt. + Tare Cont. Wt. breakdown below)'
        : 'Method-1 (Weighed Packed Container)';
  const hazSummary = batch.rows
    .filter((r) => r.cargoType === 'HAZ')
    .map((r) => `${r.containerNo || 'Row'}: UN ${r.unNo || '-'} / IMDG ${r.imdgClass || '-'}`)
    .join('; ');
  const wide = (content: string): CellInput => ({ content, colSpan: 3 });

  const summaryEndY = sheet.table({
    startY: sheet.header(false),
    size: 11,
    body: [
      ['1* Booking No.', batch.bookingNo.trim().toUpperCase() || '-', `2* Shipper Reg. (${customer?.regType || 'IEC No'}) **`, customer?.regNo || '-'],
      ['1A* Shipper Name', wide(customer?.name || '-')],
      ['3* Authorized Official', customer?.authorizedOfficial || '-', '4* 24x7 Contact No.', customer?.contactNo || '-'],
      [
        '5* Container Summary',
        `${summarizeContainerSizes(batch.rows)} (Total: ${batch.rows.length})`,
        '6* Total Batch VGM',
        `${Number.isInteger(totalVgm) ? totalVgm : totalVgm.toFixed(2)} Kgs`,
      ],
      ['7* Weighbridge', wide(weighbridgeLine(weighbridge))],
      ['8* Method', wide(method)],
      [
        '9 Cargo Type',
        firstRow ? CARGO_TYPE_DOC_LABEL[firstRow.cargoType] || firstRow.cargoType : 'Normal',
        '10 If Hazardous',
        hazSummary || 'NA',
      ],
    ],
    columnStyles: {
      0: { cellWidth: sheet.width * 0.18 },
      1: { cellWidth: sheet.width * 0.32 },
      2: { cellWidth: sheet.width * 0.2 },
      3: { cellWidth: sheet.width * 0.3 },
    },
  });

  const endY = sheet.table({
    startY: summaryEndY + sheet.px(10),
    size: 10.5,
    center: true,
    head: [
      'Sr.',
      'Container No.',
      'Size & Type',
      'CSC Max (Kg)',
      'Cargo Wt (Kg)',
      'Tare Wt (Kg)',
      'VGM Weight (Kg)',
      'Slip No.',
      'Weighing Date & Time',
    ],
    body: batch.rows.map((r, idx) => [
      String(idx + 1),
      r.containerNo.trim().toUpperCase() || '-',
      `${CONTAINER_SIZES[r.containerSize] || r.containerSize} ${r.containerType}`,
      r.cscMaxWt || '-',
      r.cargoWt || '-',
      r.tareWt || '-',
      r.vgmWt || '-',
      r.weighBridgeSlip || '-',
      r.weighingDateTime || '-',
    ]),
    columnStyles: { 0: { cellWidth: sheet.px(36) } },
  });
  sheet.footer(endY, false);
  return sheet.doc;
}

/** Wraps a VGM document, enforcing ODeX's 2 MB upload limit (only the images can make it large). */
export function finishVgmPdf(doc: jsPDF, filename: string): GeneratedPdf {
  const blob = doc.output('blob');
  if (blob.size > PDF_SAFE_BUDGET_BYTES) {
    throw new Error(
      `Generated PDF (${(blob.size / 1_000_000).toFixed(2)} MB) exceeds ODeX's 2 MB upload limit. Try a smaller letterhead or seal image.`,
    );
  }
  return toGeneratedPdf(blob, filename, doc.getNumberOfPages());
}
