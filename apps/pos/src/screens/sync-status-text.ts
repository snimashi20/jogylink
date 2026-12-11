import type { SyncPhase } from '../sync/types';

/**
 * The wording on the sync status screen, kept out of the component.
 *
 * These sentences are the screen: a worker decides whether their morning's work is safe from
 * them. Plain TypeScript so they are unit-tested, which the React Native screens are not (see
 * `vitest.config.mts`).
 */

/** What the engine is doing, in words a worker can act on. */
export function describePhase(phase: SyncPhase, pending: number): string {
  switch (phase) {
    case 'syncing':
      return 'Sending now…';
    case 'offline':
      return pending === 0
        ? 'No signal. Nothing is waiting.'
        : 'No signal yet. Saved on this phone.';
    case 'retrying':
      return 'Will try again by itself.';
    case 'idle':
      return pending === 0 ? 'Nothing is waiting.' : 'Waiting for the next attempt.';
  }
}

/** "Just now", "12 minutes ago", "Yesterday", "Never". */
export function describeWhen(when: Date | null, now: Date): string {
  if (!when) return 'Never';
  const minutes = Math.floor((now.getTime() - when.getTime()) / 60_000);
  if (minutes < 1) return 'Just now';
  if (minutes === 1) return '1 minute ago';
  if (minutes < 60) return `${minutes} minutes ago`;
  const hours = Math.floor(minutes / 60);
  if (hours === 1) return '1 hour ago';
  if (hours < 24) return `${hours} hours ago`;
  const days = Math.floor(hours / 24);
  return days === 1 ? 'Yesterday' : `${days} days ago`;
}

/** How long until the engine tries again, so the worker knows not to do anything. */
export function describeRetry(nextRetryAt: Date, now: Date): string {
  const seconds = Math.max(0, Math.round((nextRetryAt.getTime() - now.getTime()) / 1000));
  if (seconds <= 1) return 'in a moment';
  if (seconds < 60) return `in ${seconds} seconds`;
  const minutes = Math.round(seconds / 60);
  return minutes === 1 ? 'in about a minute' : `in about ${minutes} minutes`;
}

/** The worker's word for an event type, not the table's. */
export function describeType(type: string): string {
  switch (type) {
    case 'sale':
      return 'Sale';
    case 'payment':
      return 'Payment received';
    case 'return':
      return 'Return';
    default:
      return type;
  }
}

/** The sentence that blocks signing out, or null when there is nothing unsent. */
export function describeUnsentBlock(unsent: number): string | null {
  if (unsent <= 0) return null;
  return unsent === 1
    ? '1 sale has not reached the office yet. Open Sync status and wait for it to go up before signing out.'
    : `${unsent} items have not reached the office yet. Open Sync status and wait for them to go up before signing out.`;
}
