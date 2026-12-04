import { createContext, useContext, useEffect, type ReactNode } from 'react';
import type { PhotoCaptureAdapter } from './photo-controller';
import type { ReturnPhotoSyncWorker } from './photo-sync-worker';
import type { PosReturnProductOption, PosReturnRepositoryPort } from './return-form-controller';

export interface PosReturnsRuntime {
  repository: PosReturnRepositoryPort;
  photoAdapter: PhotoCaptureAdapter;
  getCachedProducts: (shopId: string) => Promise<readonly PosReturnProductOption[]>;
  generateUuid: () => string;
  photoSyncWorker?: ReturnPhotoSyncWorker;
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
  }, [runtime]);

  return <PosReturnsContext.Provider value={runtime}>{children}</PosReturnsContext.Provider>;
}

export function usePosReturnsRuntime(): PosReturnsRuntime | null {
  return useContext(PosReturnsContext);
}
