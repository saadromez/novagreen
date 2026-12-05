/**
 * Converts browser-selected image files (JPEG, PNG, HEIC, etc.) into space-saving WebP
 * before upload. Non-image files (such as PDFs) are returned unchanged.
 */
export async function optimizeUploadFileToWebp(
  file: File,
  options?: { maxDimension?: number; quality?: number }
): Promise<File> {
  if (!file.type.startsWith('image/')) {
    return file;
  }

  const maxDim = options?.maxDimension ?? 1600;
  const quality = options?.quality ?? 0.82;

  try {
    const objectUrl = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Failed to decode image'));
        el.src = objectUrl;
      });

      const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
      const targetWidth = Math.max(1, Math.round(img.naturalWidth * scale));
      const targetHeight = Math.max(1, Math.round(img.naturalHeight * scale));

      const canvas = document.createElement('canvas');
      canvas.width = targetWidth;
      canvas.height = targetHeight;
      const ctx = canvas.getContext('2d');
      if (!ctx) return file;

      ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

      const webpBlob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((blob) => resolve(blob), 'image/webp', quality)
      );
      if (!webpBlob) return file;

      const baseName = file.name.replace(/\.[^/.]+$/, '') || 'document';
      return new File([webpBlob], `${baseName}.webp`, {
        type: 'image/webp',
        lastModified: Date.now(),
      });
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  } catch {
    return file;
  }
}
