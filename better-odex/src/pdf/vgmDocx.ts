import {
  AlignmentType,
  BorderStyle,
  convertMillimetersToTwip,
  Document,
  ImageRun,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableLayoutType,
  TableRow,
  TextRun,
  VerticalAlign,
  WidthType,
} from 'docx';
import { sanitizeDocText } from '../domain/formatters';
import type { CustomerRecord, VgmBatch, VgmContainerRow, WeighbridgeRecord } from '../domain/types';
import {
  buildVgmDocumentModel,
  VGM_MULTI_COL_WEIGHTS,
  VGM_PARTICULARS_COL_WEIGHTS,
  VGM_PARTICULARS_HEADERS,
  VGM_THEME,
  type VgmDocumentModel,
} from '../domain/vgmDocument';
import { type GeneratedPdf, toGeneratedPdf } from './engine';

const MARGIN_MM = 12;
const PAGE_W_MM = 210;
const PAGE_H_MM = 297;
const CONTENT_W_TWIPS = convertMillimetersToTwip(PAGE_W_MM - MARGIN_MM * 2);
const MARGIN_TWIPS = convertMillimetersToTwip(MARGIN_MM);
const FONT_FAMILY = 'Arial';

type DocxImageType = 'png' | 'jpg' | 'gif' | 'bmp';

interface DecodedDataImage {
  type: DocxImageType;
  data: Uint8Array;
  width: number;
  height: number;
}

function mmToPx(mm: number): number {
  return (mm * 96) / 25.4;
}

function readUint16BE(bytes: Uint8Array, offset: number): number {
  return (bytes[offset] << 8) | bytes[offset + 1];
}

function readUint16LE(bytes: Uint8Array, offset: number): number {
  return bytes[offset] | (bytes[offset + 1] << 8);
}

function readUint32BE(bytes: Uint8Array, offset: number): number {
  return ((bytes[offset] << 24) | (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3]) >>> 0;
}

function readUint32LE(bytes: Uint8Array, offset: number): number {
  return (bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16) | (bytes[offset + 3] << 24)) >>> 0;
}

function readImageDimensions(type: DocxImageType, bytes: Uint8Array): { width: number; height: number } {
  if (type === 'png' && bytes.length >= 24 && bytes[0] === 0x89 && bytes[1] === 0x50) {
    return { width: readUint32BE(bytes, 16), height: readUint32BE(bytes, 20) };
  }
  if (type === 'gif' && bytes.length >= 10) {
    return { width: readUint16LE(bytes, 6), height: readUint16LE(bytes, 8) };
  }
  if (type === 'bmp' && bytes.length >= 26) {
    return { width: Math.abs(readUint32LE(bytes, 18) | 0), height: Math.abs(readUint32LE(bytes, 22) | 0) };
  }
  if (type === 'jpg' && bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let i = 2;
    while (i + 3 < bytes.length) {
      while (i < bytes.length && bytes[i] !== 0xff) i += 1;
      while (i < bytes.length && bytes[i] === 0xff) i += 1;
      if (i >= bytes.length) break;
      const marker = bytes[i];
      i += 1;
      if (marker === 0xd8 || marker === 0xd9 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        continue;
      }
      if (marker === 0xda) break;
      const isSof = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
      if (isSof && i + 6 < bytes.length) {
        return { height: readUint16BE(bytes, i + 3), width: readUint16BE(bytes, i + 5) };
      }
      if (i + 1 >= bytes.length) break;
      const segLen = readUint16BE(bytes, i);
      if (segLen < 2) break;
      i += segLen;
    }
  }
  return { width: 120, height: 48 };
}

function decodeDataUrlImage(dataUrl: string | undefined): DecodedDataImage | null {
  if (!dataUrl) return null;
  const match = dataUrl.match(/^data:image\/(png|jpe?g|gif|bmp);base64,([A-Za-z0-9+/=]+)$/i);
  if (!match) return null;
  const rawType = match[1].toLowerCase();
  const type: DocxImageType = rawType === 'jpeg' || rawType === 'jpg' ? 'jpg' : (rawType as DocxImageType);
  try {
    const bin = atob(match[2]);
    const data = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) {
      data[i] = bin.charCodeAt(i);
    }
    const { width, height } = readImageDimensions(type, data);
    if (width <= 0 || height <= 0) return null;
    return { type, data, width, height };
  } catch {
    return null;
  }
}

function fitImagePx(img: DecodedDataImage, maxWMm: number, maxHMm: number): { width: number; height: number } {
  const maxW = mmToPx(maxWMm);
  const maxH = mmToPx(maxHMm);
  const scale = Math.min(maxW / img.width, maxH / img.height);
  return {
    width: Math.max(1, Math.round(img.width * scale)),
    height: Math.max(1, Math.round(img.height * scale)),
  };
}

function cellBorders(color = VGM_THEME.borderHex) {
  const side = { style: BorderStyle.SINGLE, size: 4, color };
  return { top: side, bottom: side, left: side, right: side };
}

function distributeColTwips(weights: readonly number[]): number[] {
  const widths = weights.map((w) => Math.round(CONTENT_W_TWIPS * w));
  const diff = CONTENT_W_TWIPS - widths.reduce((sum, w) => sum + w, 0);
  if (widths.length > 0 && diff !== 0) {
    widths[widths.length - 1] += diff;
  }
  return widths;
}

function run(
  text: string,
  opts?: { sizePt?: number; bold?: boolean; italics?: boolean; color?: string },
): TextRun {
  return new TextRun({
    text: sanitizeDocText(text),
    font: FONT_FAMILY,
    size: Math.round((opts?.sizePt ?? 8.5) * 2),
    bold: opts?.bold ?? false,
    italics: opts?.italics ?? false,
    color: opts?.color ?? VGM_THEME.inkHex,
  });
}

function multiLineParagraphs(
  value: string,
  opts: {
    sizePt?: number;
    bold?: boolean;
    italics?: boolean;
    color?: string;
    align?: (typeof AlignmentType)[keyof typeof AlignmentType];
  },
): Paragraph[] {
  const lines = (value || '-').split('\n');
  return lines.map(
    (line) =>
      new Paragraph({
        alignment: opts.align ?? AlignmentType.LEFT,
        spacing: { before: 0, after: 0, line: 220 },
        children: [run(line, opts)],
      }),
  );
}

function buildDocxFromModel(model: VgmDocumentModel, customer: CustomerRecord | null): Document {
  const children: Array<Paragraph | Table> = [];
  const logoImg = decodeDataUrlImage(customer?.logoDataUrl);
  const sealImg = decodeDataUrlImage(customer?.sealDataUrl);

  if (logoImg) {
    const dim = fitImagePx(logoImg, (PAGE_W_MM - MARGIN_MM * 2) * 0.55, 18);
    children.push(
      new Paragraph({
        alignment: AlignmentType.LEFT,
        spacing: { before: 0, after: 100 },
        children: [
          new ImageRun({
            type: logoImg.type,
            data: logoImg.data,
            transformation: dim,
          }),
        ],
      }),
    );
  } else {
    children.push(
      new Paragraph({
        spacing: { before: convertMillimetersToTwip(6), after: 0, line: 20, lineRule: 'exact' },
        children: [],
      }),
    );
  }

  // Title with Navy underline rule
  children.push(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 40, after: 140 },
      border: {
        bottom: { style: BorderStyle.SINGLE, size: 12, space: 4, color: VGM_THEME.navyHex },
      },
      children: [run(model.title, { sizePt: 11, bold: true, color: VGM_THEME.blueHex })],
    }),
  );

  // Table 1: Particulars (Sr.No | Details of Information | Particulars)
  const partColTwips = distributeColTwips(VGM_PARTICULARS_COL_WEIGHTS);
  const partMargin = { top: 70, bottom: 70, left: 100, right: 100 };

  const particularsRows: TableRow[] = [
    new TableRow({
      tableHeader: true,
      cantSplit: true,
      children: VGM_PARTICULARS_HEADERS.map((header, colIdx) =>
        new TableCell({
          width: { size: partColTwips[colIdx], type: WidthType.DXA },
          margins: { top: 85, bottom: 85, left: 100, right: 100 },
          shading: { type: ShadingType.CLEAR, color: 'auto', fill: VGM_THEME.navyHex },
          borders: cellBorders(),
          verticalAlign: VerticalAlign.CENTER,
          children: [
            new Paragraph({
              alignment: colIdx === 0 ? AlignmentType.CENTER : AlignmentType.LEFT,
              spacing: { before: 0, after: 0 },
              children: [run(header, { sizePt: 8.5, bold: true, color: VGM_THEME.whiteHex })],
            }),
          ],
        }),
      ),
    }),
    ...model.particulars.map((row, rowIdx) => {
      const fill = rowIdx % 2 === 1 ? VGM_THEME.zebraHex : VGM_THEME.whiteHex;
      return new TableRow({
        cantSplit: true,
        children: row.map((val, colIdx) =>
          new TableCell({
            width: { size: partColTwips[colIdx], type: WidthType.DXA },
            margins: partMargin,
            shading: { type: ShadingType.CLEAR, color: 'auto', fill },
            borders: cellBorders(),
            verticalAlign: VerticalAlign.CENTER,
            children: multiLineParagraphs(val || '-', {
              sizePt: 8.5,
              bold: colIdx === 2,
              align: colIdx === 0 ? AlignmentType.CENTER : AlignmentType.LEFT,
            }),
          }),
        ),
      });
    }),
  ];

  children.push(
    new Table({
      width: { size: CONTENT_W_TWIPS, type: WidthType.DXA },
      layout: TableLayoutType.FIXED,
      columnWidths: partColTwips,
      rows: particularsRows,
    }),
  );

  // Table 2 (Multi VGM only): VGM CONTAINER DETAILS (KG)
  if (model.containerDetails) {
    const details = model.containerDetails;
    const multiColTwips = distributeColTwips(VGM_MULTI_COL_WEIGHTS);
    const multiMargin = { top: 60, bottom: 60, left: 45, right: 45 };

    children.push(
      new Paragraph({
        spacing: { before: 160, after: 70 },
        children: [run(details.sectionTitle, { sizePt: 9.5, bold: true, color: VGM_THEME.navyHex })],
      }),
    );

    const totalLeftWidth = multiColTwips.slice(0, 7).reduce((a, b) => a + b, 0);
    const totalRightWidth = multiColTwips.slice(7).reduce((a, b) => a + b, 0);

    const containerRows: TableRow[] = [
      new TableRow({
        tableHeader: true,
        cantSplit: true,
        children: details.headers.map((header, colIdx) =>
          new TableCell({
            width: { size: multiColTwips[colIdx], type: WidthType.DXA },
            margins: { top: 75, bottom: 75, left: 45, right: 45 },
            shading: { type: ShadingType.CLEAR, color: 'auto', fill: VGM_THEME.blueHex },
            borders: cellBorders(),
            verticalAlign: VerticalAlign.CENTER,
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { before: 0, after: 0, line: 210 },
                children: [run(header, { sizePt: 7, bold: true, color: VGM_THEME.whiteHex })],
              }),
            ],
          }),
        ),
      }),
      ...details.rows.map(
        (row) =>
          new TableRow({
            cantSplit: true,
            children: row.map((val, colIdx) =>
              new TableCell({
                width: { size: multiColTwips[colIdx], type: WidthType.DXA },
                margins: multiMargin,
                shading: { type: ShadingType.CLEAR, color: 'auto', fill: VGM_THEME.whiteHex },
                borders: cellBorders(),
                verticalAlign: VerticalAlign.CENTER,
                children: multiLineParagraphs(val || '-', {
                  sizePt: 7.4,
                  bold: colIdx === details.vgmColIndex,
                  align: AlignmentType.CENTER,
                }),
              }),
            ),
          }),
      ),
      new TableRow({
        cantSplit: true,
        children: [
          new TableCell({
            columnSpan: 7,
            width: { size: totalLeftWidth, type: WidthType.DXA },
            margins: { top: 75, bottom: 75, left: 80, right: 80 },
            shading: { type: ShadingType.CLEAR, color: 'auto', fill: VGM_THEME.totalFillHex },
            borders: cellBorders(),
            verticalAlign: VerticalAlign.CENTER,
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                spacing: { before: 0, after: 0 },
                children: [run(details.totalCargoLabel, { sizePt: 8, bold: true, color: VGM_THEME.inkHex })],
              }),
            ],
          }),
          new TableCell({
            columnSpan: 3,
            width: { size: totalRightWidth, type: WidthType.DXA },
            margins: { top: 75, bottom: 75, left: 80, right: 80 },
            shading: { type: ShadingType.CLEAR, color: 'auto', fill: VGM_THEME.totalFillHex },
            borders: cellBorders(),
            verticalAlign: VerticalAlign.CENTER,
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { before: 0, after: 0 },
                children: [run(details.totalCargoValue, { sizePt: 8, bold: true, color: VGM_THEME.navyHex })],
              }),
            ],
          }),
        ],
      }),
    ];

    children.push(
      new Table({
        width: { size: CONTENT_W_TWIPS, type: WidthType.DXA },
        layout: TableLayoutType.FIXED,
        columnWidths: multiColTwips,
        rows: containerRows,
      }),
    );
  }

  // Mandatory footnote + Declaration divider + Declaration text
  children.push(
    new Paragraph({
      spacing: { before: 80, after: 80 },
      children: [run(model.mandatoryNote, { sizePt: 7.8, italics: true, color: VGM_THEME.mutedHex })],
    }),
    new Paragraph({
      spacing: { before: 60, after: 50 },
      border: {
        top: { style: BorderStyle.SINGLE, size: 6, space: 4, color: VGM_THEME.navyHex },
      },
      children: [run(model.declarationTitle, { sizePt: 9.5, bold: true, color: VGM_THEME.navyHex })],
    }),
    new Paragraph({
      spacing: { before: 0, after: 110 },
      children: [run(model.declarationText, { sizePt: 8.2, italics: true, color: VGM_THEME.declInkHex })],
    }),
  );

  // 2-column Signature Box matching PDF
  const sig = model.signature;
  const halfTwips = Math.round(CONTENT_W_TWIPS / 2);
  const halfMm = (PAGE_W_MM - MARGIN_MM * 2) / 2;

  const leftCellChildren: Paragraph[] = [
    new Paragraph({
      spacing: { before: 0, after: 40 },
      children: [run('Authorized Signatory:', { sizePt: 8.5, bold: true, color: VGM_THEME.inkHex })],
    }),
  ];

  if (sealImg) {
    const dim = fitImagePx(sealImg, halfMm - 12, 12.5);
    leftCellChildren.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { before: 40, after: 30 },
        border: {
          bottom: { style: BorderStyle.SINGLE, size: 4, space: 2, color: VGM_THEME.inkHex },
        },
        children: [
          new ImageRun({
            type: sealImg.type,
            data: sealImg.data,
            transformation: dim,
          }),
        ],
      }),
    );
  } else {
    leftCellChildren.push(
      new Paragraph({
        spacing: { before: 420, after: 30 },
        border: {
          bottom: { style: BorderStyle.SINGLE, size: 4, space: 1, color: VGM_THEME.inkHex },
        },
        children: [],
      }),
    );
  }

  leftCellChildren.push(
    new Paragraph({
      spacing: { before: 40, after: 20 },
      children: [run(`Name: ${sig.authorizedOfficial}`, { sizePt: 8.2, bold: true, color: VGM_THEME.inkHex })],
    }),
    new Paragraph({
      spacing: { before: 0, after: 20 },
      children: [run(`For: ${sig.shipperName}`, { sizePt: 7.8, color: VGM_THEME.declInkHex })],
    }),
    new Paragraph({
      spacing: { before: 0, after: 0 },
      children: [run(`Date: ${sig.dateStr}`, { sizePt: 7.8, color: VGM_THEME.declInkHex })],
    }),
  );

  const rightCellChildren: Paragraph[] = [
    new Paragraph({
      spacing: { before: 0, after: 30 },
      children: [run('Weighing Method Used:', { sizePt: 8.5, bold: true, color: VGM_THEME.inkHex })],
    }),
    new Paragraph({
      spacing: { before: 0, after: 140 },
      children: [run(sig.methodLabel, { sizePt: 8.2, color: VGM_THEME.inkHex })],
    }),
    new Paragraph({
      spacing: { before: 0, after: 20 },
      children: [run(sig.remarksTitle, { sizePt: 7.5, bold: true, color: VGM_THEME.mutedHex })],
    }),
    new Paragraph({
      spacing: { before: 0, after: 0 },
      children: [run(sig.remarksText, { sizePt: 7.2, color: VGM_THEME.mutedHex })],
    }),
  ];

  children.push(
    new Table({
      width: { size: CONTENT_W_TWIPS, type: WidthType.DXA },
      layout: TableLayoutType.FIXED,
      columnWidths: [halfTwips, halfTwips],
      rows: [
        new TableRow({
          cantSplit: true,
          children: [
            new TableCell({
              width: { size: halfTwips, type: WidthType.DXA },
              margins: { top: 80, bottom: 80, left: 130, right: 130 },
              borders: cellBorders(),
              verticalAlign: VerticalAlign.TOP,
              children: leftCellChildren,
            }),
            new TableCell({
              width: { size: halfTwips, type: WidthType.DXA },
              margins: { top: 80, bottom: 80, left: 130, right: 130 },
              borders: cellBorders(),
              verticalAlign: VerticalAlign.TOP,
              children: rightCellChildren,
            }),
          ],
        }),
      ],
    }),
  );

  if (sig.footerText) {
    const footerParagraphs = multiLineParagraphs(sig.footerText, { sizePt: 7.5, color: VGM_THEME.mutedHex });
    footerParagraphs[0] = new Paragraph({
      alignment: AlignmentType.LEFT,
      spacing: { before: 90, after: 0, line: 220 },
      children: [run(sig.footerText.split('\n')[0] || '', { sizePt: 7.5, color: VGM_THEME.mutedHex })],
    });
    children.push(...footerParagraphs);
  }

  return new Document({
    sections: [
      {
        properties: {
          page: {
            size: {
              width: convertMillimetersToTwip(PAGE_W_MM),
              height: convertMillimetersToTwip(PAGE_H_MM),
            },
            margin: {
              top: MARGIN_TWIPS,
              right: MARGIN_TWIPS,
              bottom: MARGIN_TWIPS,
              left: MARGIN_TWIPS,
            },
          },
        },
        children,
      },
    ],
  });
}

export async function generateVgmDocx(
  mode: 'single' | 'multi',
  batch: VgmBatch,
  row: VgmContainerRow | undefined,
  customer: CustomerRecord | null,
  weighbridge: WeighbridgeRecord | null,
  filename: string,
): Promise<GeneratedPdf> {
  const model = buildVgmDocumentModel(mode, batch, customer, weighbridge, row);
  const doc = buildDocxFromModel(model, customer);
  const blob = await Packer.toBlob(doc);
  return toGeneratedPdf(blob, filename, 1);
}
