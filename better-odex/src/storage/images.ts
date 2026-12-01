function canvasHasTransparency(ctx: CanvasRenderingContext2D, width: number, height: number): boolean {
  try {
    const data = ctx.getImageData(0, 0, width, height).data;
    for (let i = 3; i < data.length; i += 16) {
      if (data[i] < 250) return true;
    }
  } catch {
    // Ignore readback failure.
  }
  return false;
}

export async function compressImageFile(file: File, kind: 'logo' | 'seal' = 'seal'): Promise<string> {
  const maxWidth = kind === 'logo' ? 960 : 420;
  const maxHeight = 280;
  const rawUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error || new Error('Failed to read image'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Invalid image format'));
    el.src = rawUrl;
  });

  const scale = Math.min(1, maxWidth / Math.max(1, img.width), maxHeight / Math.max(1, img.height));
  const w = Math.max(1, Math.round(img.width * scale));
  const h = Math.max(1, Math.round(img.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not initialize canvas for image compression.');
  }

  ctx.drawImage(img, 0, 0, w, h);

  const mayHaveAlpha =
    file.type === 'image/png' ||
    file.type === 'image/webp' ||
    file.type === 'image/gif' ||
    /^data:image\/(png|webp|gif);/i.test(rawUrl) ||
    /\.(png|webp|gif)$/i.test(file.name);
  if (mayHaveAlpha && canvasHasTransparency(ctx, w, h)) {
    return canvas.toDataURL('image/png');
  }

  // Paint a white backdrop before JPEG encoding so transparent regions never turn solid black.
  ctx.globalCompositeOperation = 'destination-over';
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  return canvas.toDataURL('image/jpeg', 0.88);
}
