import { jsPDF } from 'jspdf';
import { autoTable } from 'jspdf-autotable';
import { formatTimestampDDMMYYYYHHMM } from '../domain/formatters';
import type { SearchExportData } from '../odex/searchExport';

export interface GeneratedPdf {
  blob: Blob;
  filename: string;
  pageCount: number;
  save: () => void;
}

function sanitizePdfText(value: string): string {
  return value
    .replace(/₹/g, 'Rs.')
    .replace(/[\r\t]+/g, ' ')
    .replace(/[^\n\x20-\x7E\xA0-\xFF–—‘’“”•…€™]/gu, '?');
}

export function toGeneratedPdf(blob: Blob, filename: string, pageCount: number): GeneratedPdf {
  const safeName = filename.replace(/[/\\:*?"<>|]+/g, '_');
  return {
    blob,
    filename: safeName,
    pageCount,
    save: () => {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = safeName;
      a.rel = 'noopener';
      a.style.display = 'none';
      const parent = document.body ?? document.documentElement;
      parent?.appendChild(a);
      try {
        a.click();
      } finally {
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 10000);
      }
    },
  };
}

/** Renders ODeX search results as a vertical (portrait) real-text PDF editable in Adobe Acrobat. */
export function renderSearchTableToPdf(data: SearchExportData, filename: string): GeneratedPdf {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
  const pageW = doc.internal.pageSize.getWidth();
  const margin = 10;
  const width = pageW - margin * 2;

  let y = margin;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11.5);
  doc.setTextColor(15, 41, 66);
  doc.text(sanitizePdfText(data.title || 'eVGM Search Results'), margin, y, { baseline: 'top' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  doc.text(`Generated: ${formatTimestampDDMMYYYYHHMM()}`, pageW - margin, y + 0.5, {
    align: 'right',
    baseline: 'top',
  });
  y += 6;

  if (data.subtitle) {
    const subLines: string[] = doc.splitTextToSize(sanitizePdfText(data.subtitle), width);
    doc.setFontSize(8);
    doc.setTextColor(51, 65, 85);
    doc.text(subLines, margin, y, { baseline: 'top' });
    y += subLines.length * 3.8 + 1.5;
  }

  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.3);
  doc.line(margin, y, pageW - margin, y);
  y += 3;

  const colCount = Math.max(data.headers.length, data.rows[0]?.length ?? 0);
  const fontSize = colCount > 10 ? 6.5 : 7.5;

  autoTable(doc, {
    startY: y,
    margin,
    theme: 'grid',
    showHead: 'everyPage',
    head: data.headers.length > 0 ? [data.headers.map(sanitizePdfText)] : undefined,
    body: data.rows.map((row) => row.map(sanitizePdfText)),
    styles: {
      font: 'helvetica',
      fontSize,
      textColor: [15, 23, 42],
      lineColor: [203, 213, 225],
      lineWidth: 0.2,
      cellPadding: 1.5,
      overflow: 'linebreak',
      valign: 'middle',
    },
    headStyles: {
      fillColor: [15, 41, 66],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
  });

  const finalY = (doc as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y;
  if (data.entryInfo) {
    const infoY = finalY + 4;
    if (infoY + 5 > doc.internal.pageSize.getHeight() - margin) {
      doc.addPage();
      doc.text(sanitizePdfText(data.entryInfo), margin, margin, { baseline: 'top' });
    } else {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(71, 85, 105);
      doc.text(sanitizePdfText(data.entryInfo), margin, infoY, { baseline: 'top' });
    }
  }

  return toGeneratedPdf(doc.output('blob'), filename, doc.getNumberOfPages());
}
