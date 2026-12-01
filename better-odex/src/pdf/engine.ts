import { jsPDF } from 'jspdf';
import { domToCanvas } from 'modern-screenshot';

export interface GeneratedPdf {
  blob: Blob;
  filename: string;
  pageCount: number;
  save: () => void;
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

/**
 * Scans slightly above the nominal page break Y for an all-white horizontal band
 * so table rows are not sliced mid-line.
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

function buildPdfFromCanvas(canvas: HTMLCanvasElement): { blob: Blob; pageCount: number } {
  const pdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4', compress: true });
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
    pdf.addImage(slice.toDataURL('image/jpeg', 0.92), 'JPEG', marginMm, marginMm, printableWidthMm, sliceHeightMm);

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

/** Screenshot-based PDF used for ODeX's Search Results page so it matches the screen UI. */
export async function renderElementToPdf(element: HTMLElement, filename: string, widthPx: number): Promise<GeneratedPdf> {
  await waitForImages(element);
  const scale = Math.min(Math.max(window.devicePixelRatio || 2, 2), 2.5);
  const canvas = await domToCanvas(element, { backgroundColor: '#ffffff', scale, width: widthPx });
  const { blob, pageCount } = buildPdfFromCanvas(canvas);
  canvas.width = 0;
  canvas.height = 0;
  return toGeneratedPdf(blob, filename, pageCount);
}
