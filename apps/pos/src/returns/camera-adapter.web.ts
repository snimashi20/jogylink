import type { PhotoCaptureAdapter } from './photo-controller';

/** A data URL is saved in SQLite with the return, so it survives a browser reload. */
export function createExpoPhotoCaptureAdapter(): PhotoCaptureAdapter {
  return {
    async captureAndCompress() {
      const file = await new Promise<File | null>((resolve) => {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = 'image/*';
        input.setAttribute('capture', 'environment');
        input.onchange = () => resolve(input.files?.[0] ?? null);
        input.addEventListener('cancel', () => resolve(null), { once: true });
        input.click();
      });
      if (!file) return null;
      const bitmap = await createImageBitmap(file);
      try {
        const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(bitmap.width * scale));
        canvas.height = Math.max(1, Math.round(bitmap.height * scale));
        const context = canvas.getContext('2d');
        if (!context) throw new Error('This browser cannot prepare return photos.');
        context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        const uri = canvas.toDataURL('image/jpeg', 0.7);
        return { uri, bytes: await readPersistedReturnPhotoBytes(uri), capturedAt: new Date() };
      } finally {
        bitmap.close();
      }
    },
  };
}

export async function readPersistedReturnPhotoBytes(photoPath: string): Promise<Uint8Array> {
  if (!photoPath.startsWith('data:image/jpeg;base64,')) {
    throw new Error('The saved browser return photo is invalid.');
  }
  const decoded = atob(photoPath.slice('data:image/jpeg;base64,'.length));
  return Uint8Array.from(decoded, (character) => character.charCodeAt(0));
}

export async function deletePersistedReturnPhotoBestEffort(_photoPath: string): Promise<void> {
  // The bytes belong to the SQLite record; there is no separate filesystem copy to delete.
}
