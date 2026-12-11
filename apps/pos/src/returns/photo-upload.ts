import { File } from 'expo-file-system';
import { authorizedFetch } from '../auth';
import type { PosRepository } from '../storage/repository';
import { sha256Hex } from './photo-controller';

type PhotoStore = Pick<
  PosRepository,
  'getReturnsAwaitingPhoto' | 'markPhotoUploaded' | 'requeueReturn'
>;

function encodeBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

async function errorMessage(res: Response): Promise<string> {
  const text = await res.text();
  try {
    const body = JSON.parse(text) as { message?: string | string[] };
    if (Array.isArray(body.message)) return body.message.join(', ');
    if (typeof body.message === 'string' && body.message.trim()) return body.message;
  } catch {
    // The body was not JSON.
  }
  return text.trim() || `Photo upload failed (${res.status})`;
}

/**
 * Sends each accepted return's picture to the office. The file stays on the phone until the
 * server confirms the bytes match the hash taken when the photo was captured.
 */
export async function uploadPendingReturnPhotos(
  repository: PhotoStore,
  options: {
    syncNow: () => Promise<unknown>;
    /** When the server was restarted and no longer has the return, send the return again once. */
    requeueOnMissing: boolean;
    throwOnFailure: boolean;
  },
): Promise<void> {
  const pending = await repository.getReturnsAwaitingPhoto();
  for (const item of pending) {
    const file = new File(item.photoPath);
    if (!file.exists) continue;
    const bytes = new Uint8Array(await file.bytes());
    if (sha256Hex(bytes) !== item.photoSha256) continue;

    const sent = await postPhoto(item.uuid, bytes);
    if (sent.status === 404 && options.requeueOnMissing) {
      await repository.requeueReturn(item.uuid);
      await options.syncNow();
      const again = await postPhoto(item.uuid, bytes);
      if (again.ok) {
        await repository.markPhotoUploaded(item.uuid);
        continue;
      }
      if (options.throwOnFailure) throw new Error(await errorMessage(again));
      continue;
    }
    if (!sent.ok) {
      if (options.throwOnFailure) throw new Error(await errorMessage(sent));
      continue;
    }
    await repository.markPhotoUploaded(item.uuid);
  }
}

function postPhoto(uuid: string, bytes: Uint8Array): Promise<Response> {
  return authorizedFetch(`/returns/${uuid}/photo-bytes`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ imageBase64: encodeBase64(bytes) }),
  });
}
