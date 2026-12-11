import { uuid } from 'expo';
import { authorizedFetch } from '../auth';
import { getLiveDevice } from '../sync/runtime';
import type { SyncRunResult } from '../sync/types';
import type { PosRepository } from '../storage/repository';
import { createExpoPhotoCaptureAdapter } from './camera-adapter';
import type { PosReturnProductOption } from './return-form-controller';
import { uploadPendingReturnPhotos } from './photo-upload';
import { refreshReturnCatalog } from './server-catalog';
import type { PosReturnShopOption, PosReturnsRuntime } from './runtime';

/** The sync engine opens the database. Returns wait for that one store instead of opening another. */
async function liveRepository(): Promise<{
  repository: PosRepository;
  syncNow: () => Promise<SyncRunResult>;
}> {
  const deadline = Date.now() + 8_000;
  while (Date.now() < deadline) {
    const live = getLiveDevice();
    if (live) return live;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error('The phone is not ready to save a return yet. Wait a moment and try again.');
}

async function loadCatalog(): Promise<PosRepository> {
  const { repository } = await liveRepository();
  try {
    await refreshReturnCatalog(repository, (path) => authorizedFetch(path));
  } catch {
    // Offline: the last successful copy is still in SQLite.
  }
  return repository;
}

async function getShops(): Promise<readonly PosReturnShopOption[]> {
  const shops = await (await loadCatalog()).getRouteList(new Date(0));
  return shops.map((shop) => ({ id: shop.id, name: shop.name }));
}

async function getCachedProducts(): Promise<readonly PosReturnProductOption[]> {
  const cached = await (await loadCatalog()).getProducts();
  return cached.map((product) => ({
    id: product.id,
    sku: product.sku,
    name: product.name,
    unitType: product.unitType,
    wholesalePriceCents: product.wholesalePriceCents,
  }));
}

/**
 * The runtime the POS app mounts. Saves go into the same outbox the sync engine uploads, and
 * the upload starts immediately so the admin returns page can show the return.
 */
export const deviceReturnsRuntime: PosReturnsRuntime = {
  repository: {
    async saveReturn(ret) {
      const live = await liveRepository();
      await live.repository.saveReturn(ret);
      const result = await live.syncNow();
      const refused = (await live.repository.getRejectedEvents()).find(
        (event) => event.uuid === ret.uuid,
      );
      if (refused) throw new Error(refused.reason);
      if (result.error) throw new Error(result.error);
      await uploadPendingReturnPhotos(live.repository, {
        syncNow: () => live.syncNow(),
        requeueOnMissing: true,
        throwOnFailure: true,
      });
    },
  },
  photoAdapter: createExpoPhotoCaptureAdapter(),
  getShops,
  getCachedProducts,
  generateUuid: () => uuid.v4(),
  flushPendingPhotos: async () => {
    const live = await liveRepository();
    try {
      await refreshReturnCatalog(live.repository, (path) => authorizedFetch(path));
    } catch {
      // Offline: the last shop list is still in SQLite.
    }
    await uploadPendingReturnPhotos(live.repository, {
      syncNow: () => live.syncNow(),
      // A missing return stays on the phone. Sending it again would put a wiped test return
      // back on the office list.
      requeueOnMissing: false,
      throwOnFailure: false,
    });
  },
};
