import { toCents } from '@jogylink/shared';
import { uuid } from 'expo';
import { getPosBillingRepository } from '../billing/repository';
import { openDeviceDatabase } from '../storage/device';
import { createPosRepository, type PosRepository } from '../storage/repository';
import { createExpoPhotoCaptureAdapter } from './camera-adapter';
import type { PosReturnProductOption } from './return-form-controller';
import type { PosReturnsRuntime } from './runtime';

let storage: Promise<PosRepository> | null = null;

/** Opens the device database on first use; a failed open is retried on the next call. */
function openStorage(): Promise<PosRepository> {
  storage ??= openDeviceDatabase()
    .then((db) => createPosRepository(db))
    .catch((error: unknown) => {
      storage = null;
      throw error;
    });
  return storage;
}

async function getCachedProducts(): Promise<readonly PosReturnProductOption[]> {
  const cached = await (await openStorage()).getProducts();
  if (cached.length > 0 || !__DEV__) return cached;

  // Development only: nothing has synced yet, so use the demo van catalog billing shows.
  const demo = await getPosBillingRepository().getSellableVanCatalog();
  return demo.map((item) => ({
    id: item.productId,
    sku: item.sku,
    name: item.name,
    unitType: 'piece' as const,
    wholesalePriceCents: toCents(item.wholesalePrice),
    batchId: item.batchId,
    batchCode: item.batchCode,
  }));
}

/**
 * The runtime the POS app mounts. No `photoSyncWorker` yet: M6's repository does not offer
 * `getReturnsAwaitingPhoto` / `markPhotoUploaded`, so photos stay on the device.
 */
export const deviceReturnsRuntime: PosReturnsRuntime = {
  repository: {
    async saveReturn(ret) {
      await (await openStorage()).saveReturn(ret);
    },
  },
  photoAdapter: createExpoPhotoCaptureAdapter(),
  getCachedProducts,
  generateUuid: () => uuid.v4(),
};
