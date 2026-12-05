import {
  PhotoUploadSignatureResponseSchema,
  type AttachReturnPhoto,
  type PhotoUploadSignatureResponse,
} from '@jogylink/shared';
import { sha256Hex } from './photo-controller';

/**
 * Row returned by M6's `PosRepository.getReturnsAwaitingPhoto()`.
 * Only includes returns whose JSON event has ALREADY been confirmed (`accepted`) by `/sync`.
 */
export interface PendingReturnPhoto {
  uuid: string;
  photoPath: string;
  photoSha256: string;
}

/** M6 photo-queue repository methods (M7 never touches SQLite or NetInfo directly). */
export interface ReturnPhotoQueueRepository {
  getReturnsAwaitingPhoto(): Promise<readonly PendingReturnPhoto[]>;
  markPhotoUploaded(uuid: string, remoteUrl: string): Promise<void>;
}

export interface ReturnPhotoUploadApi {
  requestUploadSignature(returnUuid: string, token: string): Promise<PhotoUploadSignatureResponse>;
  uploadToCloudinary(params: {
    signature: PhotoUploadSignatureResponse;
    bytes: Uint8Array;
  }): Promise<AttachReturnPhoto>;
  attachVerifiedPhoto(returnUuid: string, body: AttachReturnPhoto, token: string): Promise<void>;
}

export class UnauthorizedPhotoSyncError extends Error {
  constructor() {
    super('Session expired during photo upload');
  }
}

export function createReturnPhotoUploadApi(
  apiBaseUrl: string,
  fetchImpl: typeof fetch = fetch,
): ReturnPhotoUploadApi {
  return {
    async requestUploadSignature(returnUuid, token) {
      const res = await fetchImpl(`${apiBaseUrl}/returns/${returnUuid}/photo-upload-signature`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401) throw new UnauthorizedPhotoSyncError();
      if (!res.ok) throw new Error(`Could not obtain photo upload token (HTTP ${res.status})`);
      return PhotoUploadSignatureResponseSchema.parse(await res.json());
    },

    async uploadToCloudinary({ signature, bytes }) {
      const form = new FormData();
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      form.append('file', new Blob([copy], { type: 'image/jpeg' }), `${signature.publicId}.jpg`);
      form.append('api_key', signature.apiKey);
      form.append('timestamp', String(signature.timestamp));
      form.append('folder', signature.folder);
      form.append('public_id', signature.publicId);
      form.append('overwrite', String(signature.overwrite));
      form.append('signature', signature.signature);

      const res = await fetchImpl(
        `https://api.cloudinary.com/v1_1/${signature.cloudName}/image/upload`,
        { method: 'POST', body: form },
      );
      if (!res.ok) throw new Error(`Cloudinary upload failed (HTTP ${res.status})`);
      const data = (await res.json()) as { public_id?: unknown; secure_url?: unknown };
      if (typeof data.public_id !== 'string' || typeof data.secure_url !== 'string') {
        throw new Error('Unexpected response from Cloudinary');
      }
      return { publicId: data.public_id, secureUrl: data.secure_url };
    },

    async attachVerifiedPhoto(returnUuid, body, token) {
      const res = await fetchImpl(`${apiBaseUrl}/returns/${returnUuid}/photo`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      });
      if (res.status === 401) throw new UnauthorizedPhotoSyncError();
      if (!res.ok) throw new Error(`Server rejected uploaded photo (HTTP ${res.status})`);
    },
  };
}

export interface PhotoSyncWorkerOptions {
  repository: ReturnPhotoQueueRepository;
  api: ReturnPhotoUploadApi;
  readFileBytes: (photoPath: string) => Promise<Uint8Array>;
  getToken: () => string | null;
  onUnauthorized?: () => Promise<void>;
}

export interface PhotoSyncBatchResult {
  uploaded: string[];
  failed: Array<{ uuid: string; reason: string }>;
}

/**
 * Post-sync photo uploader invoked from M6's `onSyncCompleted` hook.
 */
export class ReturnPhotoSyncWorker {
  private running = false;

  constructor(private readonly options: PhotoSyncWorkerOptions) {}

  async flushPendingPhotos(): Promise<PhotoSyncBatchResult> {
    if (this.running) return { uploaded: [], failed: [] };

    const token = this.options.getToken();
    if (!token) return { uploaded: [], failed: [] };

    this.running = true;
    const uploaded: string[] = [];
    const failed: Array<{ uuid: string; reason: string }> = [];

    try {
      const pending = await this.options.repository.getReturnsAwaitingPhoto();

      for (const item of pending) {
        try {
          const bytes = await this.options.readFileBytes(item.photoPath);
          const localHash = sha256Hex(bytes);
          if (localHash !== item.photoSha256) {
            failed.push({
              uuid: item.uuid,
              reason: 'Local photo file no longer matches its capture-time SHA-256 hash',
            });
            continue;
          }

          const sig = await this.options.api.requestUploadSignature(item.uuid, token);
          const uploadedAsset = await this.options.api.uploadToCloudinary({
            signature: sig,
            bytes,
          });
          await this.options.api.attachVerifiedPhoto(item.uuid, uploadedAsset, token);
          await this.options.repository.markPhotoUploaded(item.uuid, uploadedAsset.secureUrl);
          uploaded.push(item.uuid);
        } catch (err) {
          if (err instanceof UnauthorizedPhotoSyncError) {
            await this.options.onUnauthorized?.();
            failed.push({ uuid: item.uuid, reason: err.message });
            break;
          }
          failed.push({
            uuid: item.uuid,
            reason: err instanceof Error ? err.message : 'Photo upload failed',
          });
        }
      }

      return { uploaded, failed };
    } finally {
      this.running = false;
    }
  }
}
