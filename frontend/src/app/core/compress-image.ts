/** Phone photos are several megabytes. Shrink them before they leave the device. */
export const IMAGE_UPLOAD_LIMIT = 250 * 1024;

export async function compressImageForUpload(file: File): Promise<File> {
  if (!file.type.startsWith('image/') || file.type === 'image/svg+xml') return file;
  if (file.size <= IMAGE_UPLOAD_LIMIT) return file;
  if (typeof createImageBitmap !== 'function') return file;

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    return file;
  }
  try {
    const edge = Math.max(bitmap.width, bitmap.height) || 1;
    const fitted = Math.min(1, 1600 / edge);
    let width = Math.max(1, Math.round(bitmap.width * fitted));
    let height = Math.max(1, Math.round(bitmap.height * fitted));
    let quality = 0.82;
    let best: Blob | null = null;
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const blob = await jpegBlob(bitmap, width, height, quality);
      if (!blob) return file;
      best = blob;
      if (blob.size <= IMAGE_UPLOAD_LIMIT) break;
      if (quality > 0.5) {
        quality = Math.round((quality - 0.12) * 100) / 100;
      } else {
        width = Math.max(320, Math.round(width * 0.75));
        height = Math.max(320, Math.round(height * 0.75));
        quality = 0.68;
      }
    }
    if (!best || best.size >= file.size) return file;
    const stem = file.name.replace(/\.[^.]+$/, '') || 'photo';
    return new File([best], `${stem}.jpg`, { type: 'image/jpeg', lastModified: Date.now() });
  } finally {
    bitmap.close?.();
  }
}

function jpegBlob(
  source: CanvasImageSource,
  width: number,
  height: number,
  quality: number,
): Promise<Blob | null> {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) return Promise.resolve(null);
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, width, height);
  context.drawImage(source, 0, 0, width, height);
  return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob), 'image/jpeg', quality));
}
