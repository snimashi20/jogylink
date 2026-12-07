import { useState } from 'react';
import { useLocalSearchParams } from 'expo-router';
import { SyncStatusScreen } from '../../src/screens/SyncStatusScreen';
import { useSync } from '../../src/sync/runtime';

/**
 * POS Sync status. Reached from the home screen, and from the message that blocks signing out
 * while something is still waiting to be sent.
 */
export default function SyncStatusRoute() {
  const sync = useSync();
  const params = useLocalSearchParams<{ blocked?: string }>();
  const [busy, setBusy] = useState(false);

  const run = async (work: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    try {
      await work();
    } finally {
      setBusy(false);
    }
  };

  return (
    <SyncStatusScreen
      status={sync.status}
      problem={sync.problem}
      state={sync.state}
      rejected={sync.rejected}
      busy={busy}
      notice={params.blocked ? 'Signing out is held until this is sent.' : null}
      onSyncNow={() => void run(() => sync.syncNow())}
      onRetryRejected={() => void run(() => sync.retryRejected())}
    />
  );
}
