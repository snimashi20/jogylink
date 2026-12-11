import type { PhotoCaptureAdapter, RawCapturedImage } from './photo-controller';

/**
 * Low-level OS camera + persistent filesystem port.
 *
 * Kept separate from React Native / Expo module imports so Vitest can test every permission,
 * cancellation, persistence, and byte-identity invariant in plain Node.
 */
export interface PosCameraDriver {
  hasCameraPermission(): Promise<boolean>;
  requestCameraPermission(): Promise<boolean>;
  /**
   * Opens the native camera, writes the compressed JPEG (`0 < quality <= 1`) to a temporary cache
   * URI, and returns `null` when the worker cancels.
   */
  takeCompressedJpeg(quality: number): Promise<{ tempUri: string } | null>;
  /**
   * Copies the compressed camera file verbatim (zero re-encoding) into persistent app document
   * storage so Android's cache cleaner can never evict an unsynced offline return photo, then reads
   * the exact binary bytes of that persisted destination file.
   */
  persistAndReadBytes(
    tempUri: string,
    fileName: string,
  ): Promise<{ persistentUri: string; bytes: Uint8Array }>;
  /** Best-effort removal of the temporary camera cache copy once persisted to document storage. */
  deleteTempFileBestEffort(tempUri: string): Promise<void>;
}

export interface PersistedCameraAdapterOptions {
  driver: PosCameraDriver;
  /**
   * JPEG compression ratio applied ONCE by the native camera (`0 < quality <= 1`).
   * Defaults to `0.7` (~150–350 KB per photo for rural 3G sync while keeping batch codes legible).
   */
  quality?: number;
  now?: () => Date;
  generateFileId?: () => string;
}

const DEFAULT_JPEG_QUALITY = 0.7;

function defaultFileId(now: Date): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${now.getTime()}-${rand}`;
}

/**
 * Builds M7's byte-exact `PhotoCaptureAdapter`:
 *  1. Ensures camera permission is granted (requesting it on first use).
 *  2. Captures a compressed JPEG once via the native camera.
 *  3. Copies the compressed file verbatim into persistent document storage (`return-photos/`).
 *  4. Reads the exact bytes of that persisted file so the capture-time SHA-256 and the post-sync
 *     upload read the exact same file bytes with zero recompression in between.
 */
export function createPersistedCameraAdapter(
  options: PersistedCameraAdapterOptions,
): PhotoCaptureAdapter {
  const quality = options.quality ?? DEFAULT_JPEG_QUALITY;
  if (!(quality > 0 && quality <= 1)) {
    throw new RangeError(`Camera JPEG quality must be in (0, 1], got ${quality}`);
  }

  const nowFn = options.now ?? (() => new Date());

  return {
    async captureAndCompress(): Promise<RawCapturedImage | null> {
      let granted = await options.driver.hasCameraPermission();
      if (!granted) {
        granted = await options.driver.requestCameraPermission();
      }
      if (!granted) {
        throw new Error(
          'Camera permission is turned off. Allow camera access in Android Settings to photograph return evidence.',
        );
      }

      const shot = await options.driver.takeCompressedJpeg(quality);
      if (!shot) return null;

      const capturedAt = nowFn();
      const fileId = options.generateFileId ? options.generateFileId() : defaultFileId(capturedAt);
      const fileName = `return-${fileId}.jpg`;

      const { persistentUri, bytes } = await options.driver.persistAndReadBytes(
        shot.tempUri,
        fileName,
      );

      if (shot.tempUri !== persistentUri) {
        try {
          await options.driver.deleteTempFileBestEffort(shot.tempUri);
        } catch {
          // Non-fatal: the persisted evidence file is already safely written.
        }
      }

      if (bytes.byteLength === 0) {
        throw new Error('Captured photo file was empty. Please retake the photo.');
      }

      return {
        uri: persistentUri,
        bytes,
        capturedAt,
      };
    },
  };
}
