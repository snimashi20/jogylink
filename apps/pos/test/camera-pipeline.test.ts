import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { createPersistedCameraAdapter, type PosCameraDriver } from '../src/returns/camera-pipeline';
import { PhotoCaptureController } from '../src/returns/photo-controller';
import {
  createReturnPhotoUploadApi,
  encodeBase64,
  ReturnPhotoSyncWorker,
} from '../src/returns/photo-sync-worker';
import {
  ReturnFormController,
  type PosReturnProductOption,
  type PosReturnSubmission,
} from '../src/returns/return-form-controller';

const SHOP_ID = '11111111-1111-4111-8111-111111111111';
const PRODUCT: PosReturnProductOption = {
  id: '22222222-2222-4222-8222-222222222222',
  sku: 'KD-250',
  name: 'Kalu Dodol 250g',
  unitType: 'piece',
  wholesalePriceCents: 15_000,
};

describe('createPersistedCameraAdapter & end-to-end byte-identical upload pipeline', () => {
  it('requests camera permission when not yet granted and surfaces a clear error when denied', async () => {
    const deniedDriver: PosCameraDriver = {
      hasCameraPermission: vi.fn(async () => false),
      requestCameraPermission: vi.fn(async () => false),
      takeCompressedJpeg: vi.fn(async () => null),
      persistAndReadBytes: vi.fn(),
      deleteTempFileBestEffort: vi.fn(),
    };

    const adapter = createPersistedCameraAdapter({ driver: deniedDriver });
    await expect(adapter.captureAndCompress()).rejects.toThrow(/Camera permission is turned off/);
    expect(deniedDriver.requestCameraPermission).toHaveBeenCalledTimes(1);
    expect(deniedDriver.takeCompressedJpeg).not.toHaveBeenCalled();
  });

  it('returns null cleanly without creating files when the worker cancels the camera', async () => {
    const driver: PosCameraDriver = {
      hasCameraPermission: async () => true,
      requestCameraPermission: async () => true,
      takeCompressedJpeg: async () => null,
      persistAndReadBytes: vi.fn(),
      deleteTempFileBestEffort: vi.fn(),
    };

    const adapter = createPersistedCameraAdapter({ driver });
    await expect(adapter.captureAndCompress()).resolves.toBeNull();
    expect(driver.persistAndReadBytes).not.toHaveBeenCalled();
  });

  it('persists compressed JPEG bytes once and preserves byte-for-byte SHA-256 identity through Cloudinary Data-URI upload', async () => {
    // Non-ASCII binary JPEG byte sequence covering 0x00..0xff edge cases (length 259 -> non-multiple of 3 for Base64 padding)
    const originalJpegBytes = new Uint8Array(259);
    originalJpegBytes[0] = 0xff;
    originalJpegBytes[1] = 0xd8;
    for (let i = 2; i < 257; i += 1) {
      originalJpegBytes[i] = (i * 73) & 0xff;
    }
    originalJpegBytes[257] = 0xff;
    originalJpegBytes[258] = 0xd9;

    // Verify pure Base64 encoder matches Node Buffer base64 across padding boundaries
    expect(encodeBase64(originalJpegBytes)).toBe(Buffer.from(originalJpegBytes).toString('base64'));
    expect(encodeBase64(originalJpegBytes.subarray(0, 258))).toBe(
      Buffer.from(originalJpegBytes.subarray(0, 258)).toString('base64'),
    );
    expect(encodeBase64(originalJpegBytes.subarray(0, 257))).toBe(
      Buffer.from(originalJpegBytes.subarray(0, 257)).toString('base64'),
    );

    const disk = new Map<string, Uint8Array>();
    const tempUri = 'file:///cache/ImagePicker/camera-shot-tmp.jpg';
    disk.set(tempUri, originalJpegBytes);

    const driver: PosCameraDriver = {
      hasCameraPermission: async () => false,
      requestCameraPermission: async () => true,
      takeCompressedJpeg: vi.fn(async (quality) => {
        expect(quality).toBe(0.7);
        return { tempUri };
      }),
      persistAndReadBytes: async (srcUri, fileName) => {
        const src = disk.get(srcUri);
        if (!src) throw new Error('Missing temp camera file');
        const persistentUri = `file:///documents/return-photos/${fileName}`;
        const copy = new Uint8Array(src);
        disk.set(persistentUri, copy);
        return { persistentUri, bytes: new Uint8Array(copy) };
      },
      deleteTempFileBestEffort: async (uri) => {
        disk.delete(uri);
      },
    };

    const capturedAt = new Date('2026-12-07T10:15:00.000Z');
    const adapter = createPersistedCameraAdapter({
      driver,
      now: () => capturedAt,
      generateFileId: () => 'fixed-id',
    });

    // 1. Capture via C14 PhotoCaptureController
    const photoController = new PhotoCaptureController({ adapter });
    const capturedPhoto = await photoController.capture();
    expect(capturedPhoto).not.toBeNull();
    // Temp cache file was cleaned up; persistent file remains in document directory
    expect(disk.has(tempUri)).toBe(false);
    expect(disk.has('file:///documents/return-photos/return-fixed-id.jpg')).toBe(true);

    // 2. Save offline return via ReturnFormController
    const savedSubmissions: PosReturnSubmission[] = [];
    const formController = new ReturnFormController({
      mode: 'whole',
      shopId: SHOP_ID,
      products: [PRODUCT],
      repository: { saveReturn: async (sub) => void savedSubmissions.push(sub) },
      generateUuid: () => '77777777-7777-4777-8777-777777777777',
    });
    formController.setQuantityReturned(3);
    formController.setReason('damaged');
    formController.setPhoto(capturedPhoto);

    const submitted = await formController.submit({
      status: 'signed',
      signerName: 'Sunil Gamage',
    });
    expect(submitted).not.toBeNull();

    // 3. Post-sync upload via createReturnPhotoUploadApi + ReturnPhotoSyncWorker
    let cloudinaryReceivedBytes: Uint8Array | null = null;
    const fakeFetch: typeof fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/photo-upload-signature')) {
        return new Response(
          JSON.stringify({
            cloudName: 'jogylink',
            apiKey: '123456',
            timestamp: 1765102500,
            folder: 'jogylink/returns',
            publicId: `return_${submitted!.uuid}`,
            overwrite: false,
            signature: 'signed-sha1',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      if (url === 'https://api.cloudinary.com/v1_1/jogylink/image/upload') {
        const form = init?.body as FormData;
        const fileField = form.get('file');
        expect(typeof fileField).toBe('string');
        const prefix = 'data:image/jpeg;base64,';
        expect((fileField as string).startsWith(prefix)).toBe(true);
        const b64 = (fileField as string).slice(prefix.length);
        cloudinaryReceivedBytes = new Uint8Array(Buffer.from(b64, 'base64'));
        return new Response(
          JSON.stringify({
            public_id: `jogylink/returns/return_${submitted!.uuid}`,
            secure_url: `https://res.cloudinary.com/jogylink/image/upload/v1/jogylink/returns/return_${submitted!.uuid}.jpg`,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      if (url.endsWith('/photo')) {
        // Server hashes the exact bytes Cloudinary received using Node's crypto SHA-256
        const serverVerifiedSha256 = createHash('sha256')
          .update(cloudinaryReceivedBytes!)
          .digest('hex');
        expect(serverVerifiedSha256).toBe(submitted!.photoSha256);
        return new Response(null, { status: 201 });
      }

      throw new Error(`Unexpected URL ${url}`);
    }) as typeof fetch;

    const markedUrls: string[] = [];
    const worker = new ReturnPhotoSyncWorker({
      repository: {
        getReturnsAwaitingPhoto: async () => [
          {
            uuid: submitted!.uuid,
            photoPath: submitted!.photoPath,
            photoSha256: submitted!.photoSha256,
          },
        ],
        markPhotoUploaded: async (_uuid, url) => void markedUrls.push(url),
      },
      api: createReturnPhotoUploadApi('http://10.0.2.2:8003/api', fakeFetch),
      readFileBytes: async (path) => {
        const bytes = disk.get(path);
        if (!bytes) throw new Error(`File missing at ${path}`);
        return new Uint8Array(bytes);
      },
      getToken: () => 'worker-jwt',
      onPhotoUploaded: async (path) => {
        disk.delete(path);
      },
    });

    const syncResult = await worker.flushPendingPhotos();
    expect(syncResult).toEqual({ uploaded: [submitted!.uuid], failed: [] });
    expect(cloudinaryReceivedBytes).toEqual(originalJpegBytes);
    expect(markedUrls).toHaveLength(1);
    // Persisted local JPEG cleaned up after server confirmed SHA-256
    expect(disk.has(submitted!.photoPath)).toBe(false);
  });
});
