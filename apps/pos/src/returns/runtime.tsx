import { createContext, useContext, useEffect, type ReactNode } from 'react';
import type { PhotoCaptureAdapter } from './photo-controller';
import type { ReturnPhotoSyncWorker } from './photo-sync-worker';
import type { PosReturnProductOption, PosReturnRepositoryPort } from './return-form-controller';

export interface PosReturnShopOption {
  id: string;
  name: string;
}

export interface PosReturnsRuntime {
  repository: PosReturnRepositoryPort;
  photoAdapter: PhotoCaptureAdapter;
  /** Shops the server knows. Never the made-up billing catalog. */
  getShops: () => Promise<readonly PosReturnShopOption[]>;
  getCachedProducts: (shopId: string) => Promise<readonly PosReturnProductOption[]>;
  generateUuid: () => string;
  photoSyncWorker?: ReturnPhotoSyncWorker;
  /** Sends pictures that are still only on the phone, once their returns are on the server. */
  flushPendingPhotos?: () => Promise<void>;
}

const PosReturnsContext = createContext<PosReturnsRuntime | null>(null);

/**
 * Connects M7's POS return routes (`/returns/add` & `/returns/partial`) to M6's local SQLite
 * repository, the native camera adapter, and the post-sync photo upload worker once mounted in
 * the POS root layout.
 */
export function PosReturnsProvider({
  runtime,
  children,
}: {
  runtime: PosReturnsRuntime;
  children: ReactNode;
}) {
  useEffect(() => {
    void runtime.photoSyncWorker?.flushPendingPhotos();
    void runtime.flushPendingPhotos?.();
  }, [runtime]);

  return <PosReturnsContext.Provider value={runtime}>{children}</PosReturnsContext.Provider>;
}

export function usePosReturnsRuntime(): PosReturnsRuntime | null {
  return useContext(PosReturnsContext);
}
