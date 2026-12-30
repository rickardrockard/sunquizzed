import { Service } from '@angular/core';

/** The server makes pictures no wider or higher than this. */
const SIDE = 1600;

/**
 * Makes pictures smaller in the browser, so that a photo straight from a phone is not too large to
 * send. Whatever the browser can show becomes a JPEG, turned upright and without what described it.
 */
@Service()
export class Pictures {
  async shrink(file: Blob): Promise<Blob> {
    const url = URL.createObjectURL(file);
    try {
      const image = await load(url);
      const scale = Math.min(1, SIDE / Math.max(image.naturalWidth, image.naturalHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      const context = canvas.getContext('2d')!;
      // A JPEG has no transparency: white rather than black.
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      return await new Promise((resolve, reject) =>
        canvas.toBlob(
          (blob) => (blob ? resolve(blob) : reject(new Error('No picture'))),
          'image/jpeg',
          0.85,
        ),
      );
    } finally {
      URL.revokeObjectURL(url);
    }
  }
}

function load(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => (image.naturalWidth ? resolve(image) : reject(new Error('No size')));
    image.onerror = () => reject(new Error('Not a picture this browser can show'));
    image.src = url;
  });
}
