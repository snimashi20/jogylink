import { describe, expect, it, vi } from 'vitest';
import { sha256Hex } from '../src/returns/photo-controller';
import {
  ReturnPhotoSyncWorker,
  UnauthorizedPhotoSyncError,
  type PendingReturnPhoto,
} from '../src/returns/photo-sync-worker';

const BYTES_1 = new Uint8Array([0xff, 0xd8, 0x01, 0x02, 0xff, 0xd9]);
const BYTES_2 = new Uint8Array([0xff, 0xd8, 0x03, 0x04, 0xff, 0xd9]);

describe('ReturnPhotoSyncWorker (post-sync Cloudinary uploader)', () => {
  it('uploads synced return photos via signed tokens, verifies local SHA-256, and marks them uploaded', async () => {
    const queue: PendingReturnPhoto[] = [
      { uuid: 'ret-1', photoPath: 'file:///p1.jpg', photoSha256: sha256Hex(BYTES_1) },
      { uuid: 'ret-2', photoPath: 'file:///p2.jpg', photoSha256: sha256Hex(BYTES_2) },
    ];
    const marked: Array<{ uuid: string; url: string }> = [];

    const worker = new ReturnPhotoSyncWorker({
      repository: {
        getReturnsAwaitingPhoto: async () => queue,
        markPhotoUploaded: async (uuid, url) => void marked.push({ uuid, url }),
      },
      api: {
        requestUploadSignature: vi.fn(async (uuid) => ({
          cloudName: 'jogy',
          apiKey: 'key',
          timestamp: 1700000000,
          folder: 'jogylink/returns',
          publicId: `return_${uuid}`,
          overwrite: false as const,
          signature: 'sig',
        })),
        uploadToCloudinary: vi.fn(async ({ signature }) => ({
          publicId: `${signature.folder}/${signature.publicId}`,
          secureUrl: `https://res.cloudinary.com/jogy/image/upload/v1/${signature.folder}/${signature.publicId}.jpg`,
        })),
        attachVerifiedPhoto: vi.fn(async () => undefined),
      },
      readFileBytes: async (path) => (path.endsWith('p1.jpg') ? BYTES_1 : BYTES_2),
      getToken: () => 'jwt-token',
    });

    const result = await worker.flushPendingPhotos();
    expect(result).toEqual({ uploaded: ['ret-1', 'ret-2'], failed: [] });
    expect(marked).toHaveLength(2);
  });

  it('refuses to upload tampered local files and stops cleanly on 401 unauthorized', async () => {
    const onUnauthorized = vi.fn(async () => undefined);
    const worker = new ReturnPhotoSyncWorker({
      repository: {
        getReturnsAwaitingPhoto: async () => [
          { uuid: 'tampered', photoPath: 'file:///bad.jpg', photoSha256: '0'.repeat(64) },
          { uuid: 'expired-auth', photoPath: 'file:///p1.jpg', photoSha256: sha256Hex(BYTES_1) },
          { uuid: 'never-reached', photoPath: 'file:///p2.jpg', photoSha256: sha256Hex(BYTES_2) },
        ],
        markPhotoUploaded: async () => undefined,
      },
      api: {
        requestUploadSignature: async () => {
          throw new UnauthorizedPhotoSyncError();
        },
        uploadToCloudinary: async () => ({ publicId: 'x', secureUrl: 'https://x' }),
        attachVerifiedPhoto: async () => undefined,
      },
      readFileBytes: async () => BYTES_1,
      getToken: () => 'stale-token',
      onUnauthorized,
    });

    const result = await worker.flushPendingPhotos();
    expect(result.uploaded).toEqual([]);
    expect(result.failed).toHaveLength(2);
    expect(result.failed[0]?.uuid).toBe('tampered');
    expect(result.failed[1]?.uuid).toBe('expired-auth');
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });
});
