import { Directory, File, Paths } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import {
  createPersistedCameraAdapter,
  type PersistedCameraAdapterOptions,
  type PosCameraDriver,
} from './camera-pipeline';
import type { PhotoCaptureAdapter } from './photo-controller';

const RETURN_PHOTOS_DIR_NAME = 'return-photos';

function ensureReturnPhotosDirectory(): Directory {
  const dir = new Directory(Paths.document, RETURN_PHOTOS_DIR_NAME);
  dir.create({ intermediates: true, idempotent: true });
  return dir;
}

/**
 * Native Expo SDK 58 camera + persistent filesystem driver for Android POS devices.
 *
 *  - Compresses once during `ImagePicker.launchCameraAsync({ quality, exif: false })`.
 *  - Copies the resulting JPEG file verbatim into `Paths.document/return-photos/` (safe from OS
 *    cache eviction while the van is offline) and reads the exact bytes of that destination file.
 */
export function createExpoCameraDriver(): PosCameraDriver {
  return {
    async hasCameraPermission(): Promise<boolean> {
      const current = await ImagePicker.getCameraPermissionsAsync();
      return current.granted;
    },

    async requestCameraPermission(): Promise<boolean> {
      const requested = await ImagePicker.requestCameraPermissionsAsync();
      return requested.granted;
    },

    async takeCompressedJpeg(quality: number): Promise<{ tempUri: string } | null> {
      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ['images'],
        quality,
        exif: false,
      });

      if (result.canceled) return null;
      const asset = result.assets[0];
      if (!asset?.uri) return null;
      return { tempUri: asset.uri };
    },

    async persistAndReadBytes(
      tempUri: string,
      fileName: string,
    ): Promise<{ persistentUri: string; bytes: Uint8Array }> {
      const targetDir = ensureReturnPhotosDirectory();
      const sourceFile = new File(tempUri);
      const destFile = new File(targetDir, fileName);

      if (destFile.exists) {
        destFile.delete();
      }
      await sourceFile.copy(destFile);

      const rawBytes = await destFile.bytes();
      return {
        persistentUri: destFile.uri,
        bytes: new Uint8Array(rawBytes),
      };
    },

    async deleteTempFileBestEffort(tempUri: string): Promise<void> {
      const tempFile = new File(tempUri);
      if (tempFile.exists) {
        tempFile.delete();
      }
    },
  };
}

/**
 * Ready-to-mount `PhotoCaptureAdapter` for `PosReturnsProvider` in the POS app.
 */
export function createExpoPhotoCaptureAdapter(
  options: Omit<PersistedCameraAdapterOptions, 'driver'> = {},
): PhotoCaptureAdapter {
  return createPersistedCameraAdapter({
    ...options,
    driver: createExpoCameraDriver(),
  });
}

/**
 * Reads the exact persisted JPEG bytes from `Paths.document/return-photos/...` for
 * `ReturnPhotoSyncWorkerOptions.readFileBytes`.
 */
export async function readPersistedReturnPhotoBytes(photoPath: string): Promise<Uint8Array> {
  const file = new File(photoPath);
  if (!file.exists) {
    throw new Error(`Persisted return photo was not found at ${photoPath}`);
  }
  return new Uint8Array(await file.bytes());
}

/**
 * Optional `ReturnPhotoSyncWorkerOptions.onPhotoUploaded` hook to reclaim device storage once the
 * server verifies the Cloudinary upload's SHA-256 and SQLite records the remote URL.
 */
export async function deletePersistedReturnPhotoBestEffort(photoPath: string): Promise<void> {
  const file = new File(photoPath);
  if (file.exists) {
    file.delete();
  }
}
