import { jsPDF } from 'jspdf';
import { domToCanvas } from 'modern-screenshot';
import { EXCLUDE_FROM_PDF_SELECTOR, PDF_SAFE_BUDGET_BYTES } from '../domain/constants';

export interface PdfBuildOptions {
  element: HTMLElement;
  filename: string;
  orientation: 'portrait' | 'landscape';
  widthPx: number;
  filterExcluded?: boolean;
  /** Maximum output PDF byte size; set null to disable size compression loop (e.g. search reports). */
  maxBytes?: number | null;
}

export interface GeneratedPdf {
  blob: Blob;
  filename: string;
  pageCount: number;
  save: () => void;
}

export interface PdfRendererDeps {
  captureCanvas?: (element: HTMLElement, widthPx: number, scale: number, filterExcluded: boolean) => Promise<HTMLCanvasElement>;
  scaleCanvas?: (source: HTMLCanvasElement, factor: number) => HTMLCanvasElement;
  buildPdfFromCanvas?: (
    canvas: HTMLCanvasElement,
    orientation: 'portrait' | 'landscape',
    quality: number,
  ) => { blob: Blob; pageCount: number };
}

interface CompressionStep {
  scaleFactor: number;
  quality: number;
}

const COMPRESSION_LADDER: readonly CompressionStep[] = [
  { scaleFactor: 1, quality: 0.92 },
  { scaleFactor: 1, quality: 0.8 },
  { scaleFactor: 0.8, quality: 0.74 },
  { scaleFactor: 0.64, quality: 0.64 },
];

async function waitForImages(root: HTMLElement): Promise<void> {
  const imgs = Array.from(root.querySelectorAll('img'));
  await Promise.all(
    imgs.map(
      (img) =>
        new Promise<void>((resolve) => {
          if (img.complete && img.naturalWidth > 0) {
            if (typeof img.decode === 'function') {
              img.decode().then(resolve, resolve);
            } else {
              resolve();
            }
            return;
          }
          const done = () => resolve();
          img.addEventListener('load', done, { once: true });
          img.addEventListener('error', done, { once: true });
        }),
    ),
  );
}

function defaultScaleCanvas(source: HTMLCanvasElement, factor: number): HTMLCanvasElement {
  if (factor >= 0.999) return source;
  const scaled = document.createElement('canvas');
  scaled.width = Math.max(1, Math.round(source.width * factor));
  scaled.height = Math.max(1, Math.round(source.height * factor));
  const ctx = scaled.getContext('2d');
  if (!ctx) return source;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, scaled.width, scaled.height);
  ctx.drawImage(source, 0, 0, scaled.width, scaled.height);
  return scaled;
}

/**
 * Scans slightly above the nominal page break Y for an all-white horizontal band
 * so table rows or signatures are not sliced mid-line.
 */
function findSafeBreakY(canvas: HTMLCanvasElement, idealBottomY: number, startY: number): number {
  const minSlice = startY + Math.round((idealBottomY - startY) * 0.5);
  if (idealBottomY >= canvas.height) return canvas.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return idealBottomY;

  const lookback = Math.min(48, Math.max(0, idealBottomY - minSlice));
  if (lookback <= 2) return idealBottomY;

  try {
    const sampleY = idealBottomY - lookback;
    const data = ctx.getImageData(0, sampleY, canvas.width, lookback).data;
    const stride = Math.max(1, Math.floor(canvas.width / 80));
    for (let dy = lookback - 1; dy >= 0; dy--) {
      const rowOffset = dy * canvas.width * 4;
      let nonWhite = 0;
      let checked = 0;
      for (let x = 0; x < canvas.width; x += stride) {
        const px = rowOffset + x * 4;
        checked++;
        if (data[px] < 245 || data[px + 1] < 245 || data[px + 2] < 245) {
          nonWhite++;
          if (nonWhite > 2) break;
        }
      }
      if (checked > 0 && nonWhite <= 2) {
        return sampleY + dy;
      }
    }
  } catch {
    // Fallback cleanly when ImageData is unavailable (tainted canvas or mock).
  }
  return idealBottomY;
}

function defaultBuildPdfFromCanvas(
  canvas: HTMLCanvasElement,
  orientation: 'portrait' | 'landscape',
  quality: number,
): { blob: Blob; pageCount: number } {
  const pdf = new jsPDF({ orientation, unit: 'mm', format: 'a4', compress: true });
  const pageWidthMm = pdf.internal.pageSize.getWidth();
  const pageHeightMm = pdf.internal.pageSize.getHeight();
  const marginMm = 7;
  const printableWidthMm = pageWidthMm - marginMm * 2;
  const printableHeightMm = pageHeightMm - marginMm * 2;
  const pageHeightPx = Math.floor((canvas.width * printableHeightMm) / printableWidthMm);

  let yPx = 0;
  let pageCount = 0;
  while (yPx < canvas.height) {
    if (pageCount > 0) pdf.addPage();
    const idealEnd = Math.min(canvas.height, yPx + pageHeightPx);
    const endPx = findSafeBreakY(canvas, idealEnd, yPx);
    const sliceHeightPx = Math.max(1, endPx - yPx);

    const slice = document.createElement('canvas');
    slice.width = canvas.width;
    slice.height = sliceHeightPx;
    const ctx = slice.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, slice.width, slice.height);
      ctx.drawImage(canvas, 0, yPx, canvas.width, sliceHeightPx, 0, 0, canvas.width, sliceHeightPx);
    }

    const sliceHeightMm = (sliceHeightPx * printableWidthMm) / canvas.width;
    pdf.addImage(slice.toDataURL('image/jpeg', quality), 'JPEG', marginMm, marginMm, printableWidthMm, sliceHeightMm);

    // Explicitly release intermediate slice bitmap memory.
    slice.width = 0;
    slice.height = 0;

    yPx = endPx;
    pageCount += 1;
  }

  return {
    blob: pdf.output('blob'),
    pageCount,
  };
}

async function defaultCaptureCanvas(
  element: HTMLElement,
  widthPx: number,
  scale: number,
  filterExcluded: boolean,
): Promise<HTMLCanvasElement> {
  await waitForImages(element);
  return domToCanvas(element, {
    backgroundColor: '#ffffff',
    scale,
    width: widthPx,
    filter: filterExcluded
      ? (node) => !(node instanceof Element && node.matches(EXCLUDE_FROM_PDF_SELECTOR))
      : undefined,
  });
}

export async function renderElementToPdf(
  opts: PdfBuildOptions,
  deps: PdfRendererDeps = {},
): Promise<GeneratedPdf> {
  const captureCanvas = deps.captureCanvas ?? defaultCaptureCanvas;
  const scaleCanvas = deps.scaleCanvas ?? defaultScaleCanvas;
  const buildPdf = deps.buildPdfFromCanvas ?? defaultBuildPdfFromCanvas;
  const maxBytes = opts.maxBytes === undefined ? PDF_SAFE_BUDGET_BYTES : opts.maxBytes;

  const initialScale = Math.min(Math.max(window.devicePixelRatio || 2, 2), 2.5);
  const masterCanvas = await captureCanvas(opts.element, opts.widthPx, initialScale, Boolean(opts.filterExcluded));

  let bestResult: { blob: Blob; pageCount: number } | null = null;
  const steps = maxBytes === null ? [COMPRESSION_LADDER[0]] : COMPRESSION_LADDER;

  for (const step of steps) {
    const workingCanvas = step.scaleFactor < 1 ? scaleCanvas(masterCanvas, step.scaleFactor) : masterCanvas;
    try {
      const attempt = buildPdf(workingCanvas, opts.orientation, step.quality);
      bestResult = attempt;
      if (maxBytes === null || attempt.blob.size <= maxBytes) {
        break;
      }
    } finally {
      if (workingCanvas !== masterCanvas) {
        workingCanvas.width = 0;
        workingCanvas.height = 0;
      }
    }
  }

  masterCanvas.width = 0;
  masterCanvas.height = 0;

  if (!bestResult) {
    throw new Error('Failed to generate PDF document.');
  }
  if (maxBytes !== null && bestResult.blob.size > maxBytes) {
    throw new Error(
      `Generated PDF (${(bestResult.blob.size / 1_000_000).toFixed(2)} MB) exceeds ODeX's 2 MB upload limit even after compression. Try a smaller letterhead or seal image.`,
    );
  }

  const { blob, pageCount } = bestResult;
  return {
    blob,
    filename: opts.filename,
    pageCount,
    save: () => {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = opts.filename;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    },
  };
}
