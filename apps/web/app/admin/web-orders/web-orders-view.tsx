'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import {
  isDispatched,
  nextCodCashStep,
  type CodCashStatus,
  type CodCashSummaryResponse,
  WEB_ORDER_STATUSES,
  WEB_ORDER_TRANSITIONS,
  type WebOrderResponse,
  type WebOrderStatus,
} from '@jogylink/shared';
import { Button, DataTable, OrderTracker, type DataTableColumn } from '@jogylink/ui';
import { BUSINESS_TIMEZONE } from '../../../lib/date-range';
import { formatRs } from '../../../lib/format';
import { ORDER_STEPS, PAYMENT_LABELS, trackerFor } from '../../../lib/order-tracking';
import { ACTION_LABELS, isNegative, STATUS_LABELS } from '../../../lib/web-order-labels';
import { CodCashDialog, COD_CASH_ACTIONS } from './cod-cash-dialog';
import { CourierEditDialog } from './courier-edit-dialog';
import { OrderProblems } from './order-problems';
import { StatusChangeDialog } from './status-change-dialog';

type Props = {
  orders: WebOrderResponse[];
  total: number;
  status?: WebOrderStatus;
  /** Where the cash-on-delivery money is. Left out when it could not be loaded. */
  codCash?: CodCashSummaryResponse;
};

/**
 * The owner's view of the payment. PAYMENT_LABELS is written for the customer, where collected
 * and remitted both read "Paid in cash"; the owner needs to know whether Jogy has the cash yet.
 */
export function ownerPaymentLabel(o: Pick<WebOrderResponse, 'paymentStatus'>): string {
  switch (o.paymentStatus) {
    case 'awaiting_collection':
      return 'Cash on delivery: not collected yet';
    case 'collected':
      return 'Cash collected by the courier, not yet paid to Jogy';
    case 'remitted':
      return 'Cash on delivery: paid to Jogy';
    default:
      return PAYMENT_LABELS[o.paymentStatus];
  }
}

function CashStat({ label, orders, amount }: { label: string; orders: number; amount: number }) {
  return (
    <div className="rounded-card border border-sand bg-white p-4 shadow-level-1">
      <p className="text-caption font-semibold text-stone">{label}</p>
      <p className="mt-1 text-h3 font-bold tabular-nums text-charcoal">{formatRs(amount)}</p>
      <p className="text-caption text-stone">
        {orders} {orders === 1 ? 'order' : 'orders'}
      </p>
    </div>
  );
}

const dateTime = (d: Date) =>
  d.toLocaleString('en-GB', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: BUSINESS_TIMEZONE,
  });

/** Screen A8. The list on top; the chosen order with its next steps below. */
export function WebOrdersView({ orders, total, status, codCash }: Props) {
  const router = useRouter();
  const [selectedId, setSelectedId] = useState<string | null>(orders[0]?.id ?? null);
  const [moving, setMoving] = useState<WebOrderStatus | null>(null);
  const [editingCourier, setEditingCourier] = useState(false);
  const [cashStep, setCashStep] = useState<CodCashStatus | null>(null);
  const [notice, setNotice] = useState('');
  const selected = orders.find((o) => o.id === selectedId) ?? null;

  // A list that arrives (or refreshes) with rows while nothing is chosen: choose the newest.
  useEffect(() => {
    if (selectedId === null && orders[0]) setSelectedId(orders[0].id);
  }, [orders, selectedId]);

  const columns: DataTableColumn<WebOrderResponse>[] = [
    {
      id: 'order',
      header: 'Order',
      sortValue: (o) => o.orderNumber,
      cell: (o) => (
        <Button
          variant="text"
          aria-pressed={o.id === selectedId}
          onClick={() => setSelectedId(o.id)}
        >
          {o.orderNumber}
        </Button>
      ),
    },
    {
      id: 'placed',
      header: 'Placed',
      sortValue: (o) => o.createdAt,
      cell: (o) => dateTime(o.createdAt),
    },
    { id: 'customer', header: 'Customer', cell: (o) => `${o.customerName}, ${o.city}` },
    {
      id: 'total',
      header: 'Total',
      sortValue: (o) => o.total,
      className: 'text-right tabular-nums',
      cell: (o) => formatRs(o.total),
    },
    { id: 'payment', header: 'Payment', cell: (o) => ownerPaymentLabel(o) },
    { id: 'status', header: 'Status', cell: (o) => STATUS_LABELS[o.status] },
  ];

  return (
    <main className="mx-auto max-w-6xl px-4 py-8">
      <h1 className="text-h1 font-bold">Website orders</h1>
      <Link
        href="/admin/payhere-reconciliation"
        className="text-body font-semibold text-brand underline"
      >
        Review PayHere payments
      </Link>
      <p className="mt-1 text-body text-stone">
        {total} {total === 1 ? 'order' : 'orders'}
        {status ? ` that are ${STATUS_LABELS[status].toLowerCase()}` : ''}. Choose an order to move
        it on.
        {total > orders.length && ` Showing the newest ${orders.length}.`}
      </p>
      <p role="status" className="mt-2 text-body font-semibold text-charcoal">
        {notice}
      </p>

      {codCash && (
        <section aria-label="Cash on delivery" className="mt-4 grid gap-3 sm:grid-cols-3">
          <CashStat
            label="COD cash to collect"
            orders={codCash.toCollect.orders}
            amount={codCash.toCollect.amount}
          />
          <CashStat
            label="Courier owes Jogy"
            orders={codCash.courierOwes.orders}
            amount={codCash.courierOwes.amount}
          />
          <CashStat
            label="COD cash paid to Jogy"
            orders={codCash.remitted.orders}
            amount={codCash.remitted.amount}
          />
        </section>
      )}

      <nav aria-label="Filter by status" className="mt-4 flex flex-wrap gap-2">
        {[undefined, ...WEB_ORDER_STATUSES].map((s) => {
          const current = s === status;
          return (
            <Link
              key={s ?? 'all'}
              href={s ? `/admin/web-orders?status=${s}` : '/admin/web-orders'}
              aria-current={current ? 'page' : undefined}
              className={[
                'rounded-full border px-3 py-1 text-caption font-semibold',
                current ? 'border-brand bg-brand text-white' : 'border-sand bg-white text-charcoal',
              ].join(' ')}
            >
              {s ? STATUS_LABELS[s] : 'All'}
            </Link>
          );
        })}
      </nav>

      <div className="mt-4">
        <DataTable
          caption="Website orders"
          columns={columns}
          rows={orders}
          getRowKey={(o) => o.id}
          pageSize={20}
          emptyMessage={
            status ? `No ${STATUS_LABELS[status].toLowerCase()} orders.` : 'No website orders yet.'
          }
        />
      </div>

      {selected && (
        <section
          aria-labelledby="selected-heading"
          className="mt-6 rounded-card border border-sand bg-white p-6 shadow-level-1"
        >
          <h2 id="selected-heading" className="text-h2 font-semibold">
            Order {selected.orderNumber}
          </h2>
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
      )}
    </main>
  );
}
