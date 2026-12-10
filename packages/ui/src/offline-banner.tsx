'use client';

import { CloudOff, Wifi } from 'lucide-react';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';

/**
 * C13 — Offline Banner (UI Design Guide, section 5).
 *
 * Says one thing, honestly: the browser has lost the network, so anything you do now may not
 * reach the server. On a van route or in a shop on mobile data this happens constantly, and a
 * page that silently fails is worse than one that says so.
 *
 * ## Scope: this is the WEB banner
 *
 * The POS app is React Native and cannot render DOM, so it does not use this. The POS has its
 * own sync status surface (`apps/pos/src/screens/SyncStatusScreen.tsx`), which can say far more
 * than this banner can — it knows the outbox depth and the last successful sync. The web admin
 * has no outbox: when it is offline, work is simply lost, which is why the wording here warns
 * rather than reassures.
 *
 * ## `navigator.onLine` is a weak signal, and the wording respects that
 *
 * `onLine === false` reliably means "no network". `onLine === true` only means the machine has
 * *an* interface up — a captive portal or a dead uplink still reports online. So the banner is
 * trusted to report trouble and never used to promise that saving will work.
 */

function subscribe(onChange: () => void): () => void {
  window.addEventListener('online', onChange);
  window.addEventListener('offline', onChange);
  return () => {
    window.removeEventListener('online', onChange);
    window.removeEventListener('offline', onChange);
  };
}

/**
 * Whether the browser currently has a network. Server-rendered as `true`: assuming online
 * means the first paint carries no banner, so a reader never sees a false "you are offline"
 * flash before hydration tells us otherwise.
 */
export function useOnlineStatus(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => navigator.onLine,
    () => true,
  );
}

export interface OfflineBannerProps {
  /**
   * Force the state, for tests and for a page that already tracks the network itself.
   * Left out, the banner watches the browser.
   */
  online?: boolean;
  /** Replaces the default offline wording. */
  message?: string;
  /**
   * How long to confirm "Back online" after the network returns, in ms. `0` hides the
   * confirmation entirely. The confirmation matters: without it, the banner vanishing is
   * ambiguous — the reader cannot tell recovery from a page that gave up.
   */
  reconnectedNoticeMs?: number;
  className?: string;
}

const DEFAULT_MESSAGE =
  'You are offline. You can keep reading, but anything you change may not be saved.';

export function OfflineBanner({
  online: controlled,
  message = DEFAULT_MESSAGE,
  reconnectedNoticeMs = 4000,
  className,
}: OfflineBannerProps) {
  const watched = useOnlineStatus();
  const online = controlled ?? watched;

  const [showReconnected, setShowReconnected] = useState(false);
  // Was offline at least once, so the first render while online stays silent.
  const hasBeenOffline = useRef(false);

  useEffect(() => {
    if (!online) {
      hasBeenOffline.current = true;
      setShowReconnected(false);
      return;
    }
    if (!hasBeenOffline.current || reconnectedNoticeMs <= 0) return;

    setShowReconnected(true);
    const timer = setTimeout(() => setShowReconnected(false), reconnectedNoticeMs);
    return () => clearTimeout(timer);
  }, [online, reconnectedNoticeMs]);

  const visible = !online || showReconnected;

  return (
    /*
     * The live region is always mounted, even with nothing in it. A region that appears at the
     * same moment as its text is often not announced at all: the screen reader has to be
     * watching the node before the text arrives.
     *
     * Polite, not assertive. Going offline is worth knowing, but cutting across someone
     * mid-sentence to say it is not: the banner stays on screen until it is true again.
     */
    <div role="status" aria-live="polite" className={className}>
      {visible ? (
        <div
          className={[
            'flex items-center gap-2 px-4 py-2 text-caption font-semibold',
            online ? 'bg-safe/10 text-safe' : 'bg-watch/20 text-charcoal',
          ].join(' ')}
        >
          <span aria-hidden="true" className="inline-flex shrink-0 items-center">
            {online ? <Wifi className="h-4 w-4" /> : <CloudOff className="h-4 w-4" />}
          </span>
          <span>{online ? 'Back online.' : message}</span>
        </div>
      ) : null}
    </div>
  );
}
