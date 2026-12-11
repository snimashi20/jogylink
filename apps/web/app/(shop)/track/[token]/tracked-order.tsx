'use client';

import { ExternalLink } from 'lucide-react';
import type { WebOrderTrackResponse } from '@jogylink/shared';
import { OrderTracker } from '@jogylink/ui';
import { BUSINESS_TIMEZONE } from '../../../../lib/date-range';
import { formatRs } from '../../../../lib/format';
import { ORDER_STEPS, PAYMENT_LABELS, trackerFor } from '../../../../lib/order-tracking';

/**
 * The order card on W7. A client component only because the shared UI package is client-side;
 * it receives plain data from the server page and does no fetching of its own.
 */
export function TrackedOrder({ order }: { order: WebOrderTrackResponse }) {
  const tracker = trackerFor(order.status);
  return (
    <section
      aria-labelledby="order-heading"
      className="mt-6 rounded-card border border-border bg-card p-6 shadow-level-1"
    >
      <h2 id="order-heading" className="text-h3 font-semibold text-foreground">
        Order {order.orderNumber}
      </h2>
      <p className="mt-1 text-caption text-muted-foreground">
        Last updated{' '}
        {order.updatedAt.toLocaleString('en-GB', {
          dateStyle: 'medium',
          timeStyle: 'short',
          timeZone: BUSINESS_TIMEZONE,
        })}
      </p>

      <OrderTracker className="mt-6" steps={ORDER_STEPS} {...tracker} />

      <dl className="mt-6 grid gap-4 sm:grid-cols-2">
        <div>
          <dt className="text-caption font-semibold text-muted-foreground">Payment</dt>
          <dd className="text-body text-foreground">{PAYMENT_LABELS[order.paymentStatus]}</dd>
        </div>
        <div>
          <dt className="text-caption font-semibold text-muted-foreground">Total</dt>
          <dd className="text-body font-semibold text-foreground tabular-nums">
            {formatRs(order.total)}
          </dd>
        </div>
        {order.courierName && (
          <div className="sm:col-span-2">
            <dt className="text-caption font-semibold text-muted-foreground">Courier</dt>
            <dd className="text-body text-foreground">
              {order.courierName}
              {order.trackingNumber && <>, tracking number {order.trackingNumber}</>}
              {order.courierTrackingUrl && (
                <a
                  href={order.courierTrackingUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="ml-2 inline-flex items-center gap-1 font-semibold text-accent-foreground underline underline-offset-2"
                >
                  Track with {order.courierName}
                  <ExternalLink className="h-4 w-4" aria-hidden="true" />
                  <span className="sr-only">(opens in a new tab)</span>
                </a>
              )}
            </dd>
          </div>
        )}
      </dl>
    </section>
  );
}
