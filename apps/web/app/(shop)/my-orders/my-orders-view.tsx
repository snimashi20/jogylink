'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Button } from '@jogylink/ui';
import { formatRs } from '../../../lib/format';
import { forgetAll, listOrders, readDetails, type SavedOrder } from '../../../lib/my-orders';
import { STATUS_LABELS } from '../../../lib/web-order-labels';
import { lookUpOrders, type OrderLookup } from './actions';

const LINK =
  'font-semibold text-primary underline outline-offset-2 focus-visible:outline-2 focus-visible:outline-ring';

const placedOn = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

/** W8 — the orders THIS device placed, with their live status. No login. */
export function MyOrdersView() {
  const [orders, setOrders] = useState<SavedOrder[] | null>(null);
  const [hasDetails, setHasDetails] = useState(false);
  const [lookups, setLookups] = useState<Map<string, OrderLookup> | null>(null);
  const [message, setMessage] = useState('');

  useEffect(() => {
    const saved = listOrders();
    setOrders(saved);
    setHasDetails(readDetails() !== null);
    if (saved.length === 0) return;
    lookUpOrders(saved.map((o) => o.trackingToken))
      .then((found) => setLookups(new Map(found.map((l) => [l.token, l]))))
      // The server could not be reached: show the saved orders anyway, without a status.
      .catch(() => setLookups(new Map()));
  }, []);

  function forget() {
    forgetAll();
    setOrders([]);
    setHasDetails(false);
    setLookups(null);
    setMessage('This device no longer remembers your orders or delivery details.');
  }

  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-8">
      <h1 className="text-h1 font-bold text-foreground">My orders on this device</h1>
      <p className="mt-2 rounded-card border border-border bg-card p-4 text-body text-foreground">
        Orders are saved on this device only. Use the link in your SMS on another phone.
      </p>

      <p role="status" aria-live="polite" className="mt-4 min-h-6 text-body text-foreground">
        {message}
      </p>

      {orders === null ? (
        <p className="text-body text-muted-foreground">Loading your orders…</p>
      ) : orders.length === 0 ? (
        <section className="rounded-card border border-border bg-card p-6">
          <h2 className="text-h3 font-semibold text-foreground">No orders on this device yet</h2>
          <p className="mt-2 text-body text-muted-foreground">
            Orders you place on this phone or computer will show here.{' '}
            <Link href="/catalogue" className={LINK}>
              Browse our products
            </Link>
          </p>
        </section>
      ) : (
        <ul className="flex flex-col gap-4">
          {orders.map((o) => (
            <OrderItem
              key={o.trackingToken}
              order={o}
              lookup={lookups?.get(o.trackingToken)}
              loading={lookups === null}
            />
          ))}
        </ul>
      )}

      {orders !== null && (orders.length > 0 || hasDetails) && (
        <div className="mt-8">
          <Button variant="secondary" size="web" onClick={forget}>
            Forget this device
          </Button>
          <p className="mt-2 text-caption text-muted-foreground">
            Clears the saved orders and any saved delivery details from this browser. Your orders
            themselves are not cancelled.
          </p>
        </div>
      )}
    </main>
  );
}

function OrderItem({
  order,
  lookup,
  loading,
}: {
  order: SavedOrder;
  lookup: OrderLookup | undefined;
  loading: boolean;
}) {
  const status = loading
    ? 'Checking…'
    : lookup?.kind === 'ok'
      ? STATUS_LABELS[lookup.status]
      : lookup?.kind === 'not-found'
        ? 'We could not find this order'
        : 'Status not available right now';

  return (
    <li className="rounded-card border border-border bg-card p-4">
      <article aria-label={`Order ${order.orderNumber}`}>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-h3 font-semibold text-foreground">{order.orderNumber}</h2>
          <p className="text-caption text-muted-foreground">Placed {placedOn(order.placedAt)}</p>
        </div>
        <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-body">
          <dt className="text-muted-foreground">Status</dt>
          <dd className="font-semibold text-foreground">{status}</dd>
          {lookup?.kind === 'ok' && (
            <>
              <dt className="text-muted-foreground">Total</dt>
              <dd className="tabular-nums text-foreground">{formatRs(lookup.total)}</dd>
            </>
          )}
        </dl>
        {/* No "Order again": the tracking answer has no items, and we will not guess them. */}
        <Link href={`/track/${order.trackingToken}`} className={`mt-3 inline-block ${LINK}`}>
          Track
          <span className="sr-only"> order {order.orderNumber}</span>
        </Link>
      </article>
    </li>
  );
}
