'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import {
  isDispatched,
  nextCodCashStep,
  type CodCashStatus,
  WEB_ORDER_TRANSITIONS,
  type WebOrderResponse,
  type WebOrderStatus,
} from '@jogylink/shared';
import { Button, OrderTracker } from '@jogylink/ui';
import { formatRs } from '../../../lib/format';
import { ORDER_STEPS, trackerFor } from '../../../lib/order-tracking';
import { ACTION_LABELS, isNegative, STATUS_LABELS } from '../../../lib/web-order-labels';
import { CodCashDialog, COD_CASH_ACTIONS } from './cod-cash-dialog';
import { CourierEditDialog } from './courier-edit-dialog';
import { OrderProblems } from './order-problems';
import { StatusChangeDialog } from './status-change-dialog';
import { dateTime, ownerPaymentLabel } from './web-order-format';

/**
 * Screen A8, one order: everything about it and its next steps, on its own page
 * (/admin/web-orders/<id>) so the owner does not scroll under the list to find it.
 */
export function OrderDetail({ order: selected }: { order: WebOrderResponse }) {
  const router = useRouter();
  const [moving, setMoving] = useState<WebOrderStatus | null>(null);
  const [editingCourier, setEditingCourier] = useState(false);
  const [cashStep, setCashStep] = useState<CodCashStatus | null>(null);
  const [notice, setNotice] = useState('');

  return (
    <main className="mx-auto max-w-6xl px-4 py-8">
      <Link href="/admin/web-orders" className="text-body font-semibold text-brand underline">
        ← All website orders
      </Link>
      <p role="status" className="mt-2 text-body font-semibold text-charcoal">
        {notice}
      </p>

      <section
        aria-labelledby="selected-heading"
        className="mt-2 rounded-card border border-sand bg-white p-6 shadow-level-1"
      >
        <h1 id="selected-heading" className="text-h1 font-bold">
          Order {selected.orderNumber}
        </h1>
        <p className="text-caption text-stone">Placed {dateTime(selected.createdAt)}</p>

        <OrderTracker className="mt-4" steps={ORDER_STEPS} {...trackerFor(selected.status)} />

        <div className="mt-6 grid gap-6 md:grid-cols-2">
          <dl className="flex flex-col gap-2 text-body">
            <div>
              <dt className="text-caption font-semibold text-stone">Deliver to</dt>
              <dd>
                {selected.customerName}, {selected.phone}
                <br />
                {selected.addressLine}, {selected.city}
              </dd>
            </div>
            {selected.note && (
              <div>
                <dt className="text-caption font-semibold text-stone">Customer note</dt>
                <dd>{selected.note}</dd>
              </div>
            )}
            <div>
              <dt className="text-caption font-semibold text-stone">Payment</dt>
              <dd>{ownerPaymentLabel(selected)}</dd>
            </div>
            {selected.courierName && (
              <div>
                <dt className="text-caption font-semibold text-stone">Courier</dt>
                <dd>
                  {selected.courierName}, {selected.trackingNumber}
                </dd>
              </div>
            )}
            {selected.statusReason && (
              <div>
                <dt className="text-caption font-semibold text-stone">
                  Why it is {STATUS_LABELS[selected.status].toLowerCase()}
                </dt>
                <dd>{selected.statusReason}</dd>
              </div>
            )}
          </dl>

          <div>
            <h3 className="text-caption font-semibold text-stone">Items</h3>
            <ul className="mt-1 flex flex-col gap-1 text-body">
              {selected.lines.map((l) => (
                <li key={l.productId} className="flex justify-between gap-4">
                  <span>
                    {l.productName} × {l.quantity}
                  </span>
                  <span className="tabular-nums">{formatRs(l.lineTotal)}</span>
                </li>
              ))}
              <li className="flex justify-between gap-4 text-stone">
                <span>Delivery</span>
                <span className="tabular-nums">{formatRs(selected.deliveryCharge)}</span>
              </li>
              <li className="flex justify-between gap-4 border-t border-sand pt-1 font-semibold">
                <span>Total</span>
                <span className="tabular-nums">{formatRs(selected.total)}</span>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-6 flex flex-wrap gap-3">
          {WEB_ORDER_TRANSITIONS[selected.status].length === 0 ? (
            <p className="text-body text-stone">
              This order is {STATUS_LABELS[selected.status].toLowerCase()}.
              {nextCodCashStep(selected)
                ? ' Record the cash when it comes in.'
                : ' Nothing more to do.'}
            </p>
          ) : (
            WEB_ORDER_TRANSITIONS[selected.status].map((next) => (
              <Button
                key={next}
                variant={isNegative(next) ? 'danger' : 'primary'}
                onClick={() => setMoving(next)}
              >
                {ACTION_LABELS[next]}
              </Button>
            ))
          )}
          {(() => {
            const step = nextCodCashStep(selected);
            return step ? (
              <Button variant="primary" onClick={() => setCashStep(step)}>
                {COD_CASH_ACTIONS[step]}
              </Button>
            ) : null;
          })()}
          {isDispatched(selected.status) && selected.courierName && (
            <Button variant="secondary" onClick={() => setEditingCourier(true)}>
              Edit courier details
            </Button>
          )}
        </div>

        <OrderProblems key={selected.id} order={selected} onNotice={setNotice} />

        {editingCourier && (
          <CourierEditDialog
            order={selected}
            onClose={() => setEditingCourier(false)}
            onDone={() => {
              setNotice(`Courier details saved for ${selected.orderNumber}.`);
              setEditingCourier(false);
              router.refresh();
            }}
          />
        )}

        {cashStep && (
          <CodCashDialog
            order={selected}
            to={cashStep}
            onClose={() => setCashStep(null)}
            onDone={() => {
              setNotice(
                cashStep === 'collected'
                  ? `Cash for ${selected.orderNumber} is marked as collected.`
                  : `Cash for ${selected.orderNumber} is marked as paid to Jogy.`,
              );
              setCashStep(null);
              router.refresh();
            }}
          />
        )}

        {moving && (
          <StatusChangeDialog
            order={selected}
            to={moving}
            onClose={() => setMoving(null)}
            onDone={() => {
              setNotice(`${selected.orderNumber} is now ${STATUS_LABELS[moving].toLowerCase()}.`);
              setMoving(null);
              router.refresh();
            }}
          />
        )}
      </section>
    </main>
  );
}
