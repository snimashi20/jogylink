/**
 * M6 — the sign-out guard.
 *
 * `AuthController` asks this before it signs anybody out (see `guardSignOut` in
 * `src/auth/index.ts`). Returning a sentence blocks the sign-out and shows it; null allows it.
 *
 * Why it exists: signing out clears the session, and the next worker to sign in on the same
 * handheld would be looking at a queue of somebody else's sales. Worse, the usual reason a
 * worker signs out is that something is wrong — which is exactly when a morning's unsent sales
 * are at their most vulnerable. Nothing is deleted either way; the guard only refuses to let the
 * screen pretend the work is finished.
 *
 * The reader is registered by `SyncProvider` once the device store is open, and cleared when it
 * goes away. No reader means no device store, so there is nothing we can promise is unsent and
 * the sign-out is allowed.
 */

import { describeUnsentBlock } from '../screens/sync-status-text';

type UnsentCountReader = () => Promise<number>;

let readUnsentCount: UnsentCountReader | null = null;

export function setUnsentCountReader(reader: UnsentCountReader | null): void {
  readUnsentCount = reader;
}

/** The message that blocks signing out, or null to allow it. */
export async function guardSignOut(): Promise<string | null> {
  if (!readUnsentCount) return null;

  let unsent: number;
  try {
    unsent = await readUnsentCount();
  } catch {
    /*
     * The count could not be read. Allowing the sign-out is the safer of the two mistakes: the
     * events are still on the disk either way, and refusing on a failed read would strand a
     * worker who cannot sign out and cannot be helped from here.
     */
    return null;
  }

  // One source for the wording, shared with the sync status screen.
  return describeUnsentBlock(unsent);
}
