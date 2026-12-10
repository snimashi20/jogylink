import { Slot } from 'expo-router';
import { SyncProvider } from '../../src/sync/runtime';

/**
 * Everything behind the sign-in wall lives in this folder. M2-M6 screens go here.
 *
 * M6's `SyncProvider` opens the device database and starts the sync engine here rather than in
 * the root layout: uploading needs the worker's token, and a signed-out phone has nothing to
 * send. It also installs the outbox-backed billing repository, so sales are written to disk
 * before any screen reports them saved.
 */
export default function AppLayout() {
  return (
    <SyncProvider>
      <Slot />
    </SyncProvider>
  );
}
