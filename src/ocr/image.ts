export interface PreparedImage {
  blob: Blob;
  w: number;
  h: number;
}

/**
 * Shrinks a photo to at most `maxSide` pixels on its long side and re-encodes it as JPEG.
 * The browser applies the camera's EXIF rotation when it decodes the image.
 */
export async function prepareImage(file: Blob, maxSide = 2048, quality = 0.85): Promise<PreparedImage> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * scale));
    const h = Math.max(1, Math.round(img.naturalHeight * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('canvas unavailable');
    ctx.drawImage(img, 0, 0, w, h);
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('could not encode the photo'))), 'image/jpeg', quality),
    );
    canvas.width = 0;
    canvas.height = 0;
    return { blob, w, h };
  } finally {
    URL.revokeObjectURL(url);
  }
}
