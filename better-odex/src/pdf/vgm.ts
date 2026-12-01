import { jsPDF } from 'jspdf';
import { autoTable, type CellInput, type Styles } from 'jspdf-autotable';
import { PDF_SAFE_BUDGET_BYTES } from '../domain/constants';
import { sanitizeDocText } from '../domain/formatters';
import type { CustomerRecord, VgmBatch, VgmContainerRow, WeighbridgeRecord } from '../domain/types';
import {
  buildVgmDocumentModel,
  type Rgb,
  VGM_MULTI_COL_WEIGHTS,
  VGM_PARTICULARS_COL_WEIGHTS,
  VGM_PARTICULARS_HEADERS,
  VGM_THEME,
  type VgmDocumentModel,
} from '../domain/vgmDocument';
import { type GeneratedPdf, toGeneratedPdf } from './engine';

const MARGIN = 12;
const LETTERHEAD_GAP = 22;

/** The built-in PDF fonts only cover Latin text; anything else would print as garbage. */
function printable(value: string): string {
  const text = sanitizeDocText(value);
  const bad = text.match(/[^\n\x20-\x7E\xA0-\xFF–—‘’“”•…€™]/u);
  if (bad) throw new Error(`The PDF font cannot print "${bad[0]}". Please replace it and try again.`);
  return text;
}

function cleanCell(cell: CellInput): CellInput {
  if (typeof cell === 'string') return printable(cell);
  if (cell && typeof cell === 'object' && 'content' in cell) {
    return { ...cell, content: printable(String(cell.content)) };
  }
  return cell;
}

function renderVgmPdfModel(model: VgmDocumentModel, customer: CustomerRecord | null): jsPDF {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const width = pageW - MARGIN * 2;

  const fitImage = (dataUrl: string, maxW: number, maxH: number) => {
    const img = doc.getImageProperties(dataUrl);
    const scale = Math.min(maxW / img.width, maxH / img.height);
    return { w: img.width * scale, h: img.height * scale };
  };

  const write = (
    text: string,
    x: number,
    y: number,
    sizePt: number,
    opts?: { bold?: boolean; italic?: boolean; color?: Rgb; align?: 'left' | 'center' | 'right'; maxWidth?: number },
  ) => {
    const style = opts?.bold && opts?.italic ? 'bolditalic' : opts?.bold ? 'bold' : opts?.italic ? 'italic' : 'normal';
    doc.setFont('helvetica', style);
    doc.setFontSize(sizePt);
    doc.setTextColor(...(opts?.color ?? VGM_THEME.inkRgb));
    doc.text(printable(text), x, y, { align: opts?.align ?? 'left', baseline: 'top', maxWidth: opts?.maxWidth });
  };

  let y = MARGIN;
  if (customer?.logoDataUrl) {
    const { w, h } = fitImage(customer.logoDataUrl, width * 0.55, 18);
    doc.addImage(customer.logoDataUrl, MARGIN, y, w, h, undefined, 'FAST');
    y += h + 3;
  } else {
    y = LETTERHEAD_GAP; // Reserve top space for pre-printed company letterhead
  }

  write(model.title, pageW / 2, y, 11, { bold: true, color: VGM_THEME.blueRgb, align: 'center' });
  y += 5.5;
  doc.setDrawColor(...VGM_THEME.navyRgb);
  doc.setLineWidth(0.5);
  doc.line(MARGIN, y, pageW - MARGIN, y);
  y += 3.5;

  autoTable(doc, {
    startY: y,
    margin: { left: MARGIN, right: MARGIN, top: MARGIN, bottom: MARGIN },
    theme: 'grid',
    rowPageBreak: 'avoid',
    head: [[...VGM_PARTICULARS_HEADERS]],
    body: model.particulars.map(([sr, label, value]) => [printable(sr), printable(label), printable(value || '-')]),
    styles: {
      font: 'helvetica',
      fontSize: 8.5,
      textColor: VGM_THEME.inkRgb,
      lineColor: VGM_THEME.borderRgb,
      lineWidth: 0.18,
      valign: 'middle',
      cellPadding: { top: 1.4, bottom: 1.4, left: 2.2, right: 2.2 },
    },
    headStyles: {
      fillColor: VGM_THEME.navyRgb,
      textColor: VGM_THEME.whiteRgb,
      fontStyle: 'bold',
      halign: 'left',
      cellPadding: { top: 1.8, bottom: 1.8, left: 2.2, right: 2.2 },
    },
    didParseCell: (hookData) => {
      if (hookData.section === 'head' && hookData.column.index === 0) {
        hookData.cell.styles.halign = 'center';
      }
      if (hookData.section === 'body') {
        hookData.cell.styles.fillColor = hookData.row.index % 2 === 1 ? VGM_THEME.zebraRgb : VGM_THEME.whiteRgb;
        if (hookData.column.index === 0) {
          hookData.cell.styles.halign = 'center';
          hookData.cell.styles.fontStyle = 'normal';
        } else if (hookData.column.index === 1) {
          hookData.cell.styles.fontStyle = 'normal';
        } else if (hookData.column.index === 2) {
          hookData.cell.styles.fontStyle = 'bold';
        }
      }
    },
    columnStyles: {
      0: { cellWidth: width * VGM_PARTICULARS_COL_WEIGHTS[0] },
      1: { cellWidth: width * VGM_PARTICULARS_COL_WEIGHTS[1] },
      2: { cellWidth: width * VGM_PARTICULARS_COL_WEIGHTS[2] },
    },
  });

  let cursorY = (doc as jsPDF & { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;

  if (model.containerDetails) {
    const details = model.containerDetails;
    const sectionY = cursorY + 4;
    write(details.sectionTitle, MARGIN, sectionY, 9.5, { bold: true, color: VGM_THEME.navyRgb });

    const containerBody: CellInput[][] = [
      ...details.rows.map((row) =>
        row.map((val, colIdx) =>
          colIdx === details.vgmColIndex ? { content: val, styles: { fontStyle: 'bold' as const } } : val,
        ),
      ),
      [
        {
          content: details.totalCargoLabel,
          colSpan: 7,
          styles: {
            fillColor: VGM_THEME.totalFillRgb,
            halign: 'right' as const,
            fontStyle: 'bold' as const,
            textColor: VGM_THEME.inkRgb,
          },
        },
        {
          content: details.totalCargoValue,
          colSpan: 3,
          styles: {
            fillColor: VGM_THEME.totalFillRgb,
            halign: 'center' as const,
            fontStyle: 'bold' as const,
            textColor: VGM_THEME.navyRgb,
          },
        },
      ],
    ];

    const columnStyles: Record<number, Partial<Styles>> = {};
    for (let i = 0; i < VGM_MULTI_COL_WEIGHTS.length; i += 1) {
      columnStyles[i] = { cellWidth: width * VGM_MULTI_COL_WEIGHTS[i] };
    }

    autoTable(doc, {
      startY: sectionY + 4.5,
      margin: { left: MARGIN, right: MARGIN, top: MARGIN, bottom: MARGIN },
      theme: 'grid',
      showHead: 'everyPage',
      rowPageBreak: 'avoid',
      head: [[...details.headers]],
      body: containerBody.map((r) => r.map(cleanCell)),
      styles: {
        font: 'helvetica',
        fontSize: 7.4,
        textColor: VGM_THEME.inkRgb,
        lineColor: VGM_THEME.borderRgb,
        lineWidth: 0.18,
        halign: 'center',
        valign: 'middle',
        cellPadding: { top: 1.3, bottom: 1.3, left: 0.8, right: 0.8 },
      },
      headStyles: {
        fillColor: VGM_THEME.blueRgb,
        textColor: VGM_THEME.whiteRgb,
        fontStyle: 'bold',
        fontSize: 7,
        halign: 'center',
        valign: 'middle',
        cellPadding: { top: 1.5, bottom: 1.5, left: 0.8, right: 0.8 },
      },
      columnStyles,
    });

    cursorY = (doc as jsPDF & { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;
  }

  const sig = model.signature;
  const halfW = width / 2;
  const padX = 3.5;
  const colTextW = halfW - padX * 2;
  const lineStep = (sizePt: number) => sizePt * 0.42;

  const measureLines = (text: string, sizePt: number, maxWidth: number, bold = false): string[] => {
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(sizePt);
    return doc.splitTextToSize(printable(text), maxWidth) as string[];
  };

  const declLines = measureLines(model.declarationText, 8.2, width);
  const declH = Math.max(8.5, declLines.length * lineStep(8.2) + 1.5);

  const nameLines = measureLines(`Name: ${sig.authorizedOfficial}`, 8.2, colTextW, true);
  const forLines = measureLines(`For: ${sig.shipperName}`, 7.8, colTextW);
  const methodLines = measureLines(sig.methodLabel, 8.2, colTextW);
  const remarksLines = measureLines(sig.remarksText, 7.2, colTextW);

  const sigLineOffset = 19.5;
  const leftBottomOffset =
    sigLineOffset +
    1.5 +
    nameLines.length * lineStep(8.2) +
    0.8 +
    forLines.length * lineStep(7.8) +
    0.8 +
    lineStep(7.8) +
    1.5;
  const rightBottomOffset =
    6.8 + methodLines.length * lineStep(8.2) + 2.5 + 3.5 + remarksLines.length * lineStep(7.2) + 2;
  const boxH = Math.max(33, leftBottomOffset, rightBottomOffset);

  const regLines = sig.footerText ? measureLines(sig.footerText, 7.5, width) : [];
  const neededH = 12 + declH + boxH + (regLines.length ? 4 + regLines.length * 3.4 : 0);

  let fy = cursorY + 2.5;
  if (fy + neededH > pageH - MARGIN) {
    doc.addPage();
    fy = MARGIN;
  }

  write(model.mandatoryNote, MARGIN, fy, 7.8, { italic: true, color: VGM_THEME.mutedRgb });
  fy += 5;

  doc.setDrawColor(...VGM_THEME.navyRgb);
  doc.setLineWidth(0.35);
  doc.line(MARGIN, fy, pageW - MARGIN, fy);
  fy += 2.5;

  write(model.declarationTitle, MARGIN, fy, 9.5, { bold: true, color: VGM_THEME.navyRgb });
  fy += 4.5;

  write(model.declarationText, MARGIN, fy, 8.2, { italic: true, color: VGM_THEME.declInkRgb, maxWidth: width });
  fy += declH;

  const rightX = MARGIN + halfW;
  doc.setDrawColor(...VGM_THEME.borderRgb);
  doc.setLineWidth(0.22);
  doc.rect(MARGIN, fy, width, boxH);
  doc.line(rightX, fy, rightX, fy + boxH);

  write('Authorized Signatory:', MARGIN + padX, fy + 2.5, 8.5, { bold: true, color: VGM_THEME.inkRgb });

  const sigLineY = fy + sigLineOffset;
  if (customer?.sealDataUrl) {
    const seal = fitImage(customer.sealDataUrl, colTextW - 4, 12.5);
    doc.addImage(
      customer.sealDataUrl,
      MARGIN + (halfW - seal.w) / 2,
      sigLineY - seal.h - 0.8,
      seal.w,
      seal.h,
      undefined,
      'FAST',
    );
  }
  doc.setDrawColor(...VGM_THEME.inkRgb);
  doc.setLineWidth(0.2);
  doc.line(MARGIN + padX, sigLineY, rightX - padX, sigLineY);

  let leftY = sigLineY + 1.5;
  write(`Name: ${sig.authorizedOfficial}`, MARGIN + padX, leftY, 8.2, {
    bold: true,
    color: VGM_THEME.inkRgb,
    maxWidth: colTextW,
  });
  leftY += nameLines.length * lineStep(8.2) + 0.8;
  write(`For: ${sig.shipperName}`, MARGIN + padX, leftY, 7.8, {
    color: VGM_THEME.declInkRgb,
    maxWidth: colTextW,
  });
  leftY += forLines.length * lineStep(7.8) + 0.8;
  write(`Date: ${sig.dateStr}`, MARGIN + padX, leftY, 7.8, { color: VGM_THEME.declInkRgb });

  let rightY = fy + 2.5;
  write('Weighing Method Used:', rightX + padX, rightY, 8.5, { bold: true, color: VGM_THEME.inkRgb });
  rightY += 4.3;
  write(sig.methodLabel, rightX + padX, rightY, 8.2, {
    color: VGM_THEME.inkRgb,
    maxWidth: colTextW,
  });
  rightY += methodLines.length * lineStep(8.2) + 2.5;

  write(sig.remarksTitle, rightX + padX, rightY, 7.5, { bold: true, color: VGM_THEME.mutedRgb });
  rightY += 3.5;
  write(sig.remarksText, rightX + padX, rightY, 7.2, {
    color: VGM_THEME.mutedRgb,
    maxWidth: colTextW,
  });

  if (regLines.length) {
    let ry = fy + boxH + 3;
    for (const line of regLines) {
      write(line, MARGIN, ry, 7.5, { color: VGM_THEME.mutedRgb });
      ry += 3.3;
    }
  }

  return doc;
}

export function buildSingleVgmDoc(
  batch: VgmBatch,
  row: VgmContainerRow,
  customer: CustomerRecord | null,
  weighbridge: WeighbridgeRecord | null,
): jsPDF {
  return renderVgmPdfModel(buildVgmDocumentModel('single', batch, customer, weighbridge, row), customer);
}

export function buildMultiVgmDoc(
  batch: VgmBatch,
  customer: CustomerRecord | null,
  weighbridge: WeighbridgeRecord | null,
): jsPDF {
  return renderVgmPdfModel(buildVgmDocumentModel('multi', batch, customer, weighbridge), customer);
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
