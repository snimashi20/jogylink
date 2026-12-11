'use client';

import Link from 'next/link';
import {
  type CodCashSummaryResponse,
  WEB_ORDER_STATUSES,
  type WebOrderResponse,
  type WebOrderStatus,
} from '@jogylink/shared';
import { DataTable, type DataTableColumn } from '@jogylink/ui';
import { formatRs } from '../../../lib/format';
import { STATUS_LABELS } from '../../../lib/web-order-labels';
import { dateTime, ownerPaymentLabel } from './web-order-format';

// Kept here too, for code that imported it from the list.
export { ownerPaymentLabel } from './web-order-format';

type Props = {
  orders: WebOrderResponse[];
  total: number;
  status?: WebOrderStatus;
  /** Where the cash-on-delivery money is. Left out when it could not be loaded. */
  codCash?: CodCashSummaryResponse;
};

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

/** Screen A8, the list. Choosing an order opens its own page (order-detail.tsx). */
export function WebOrdersView({ orders, total, status, codCash }: Props) {
  const columns: DataTableColumn<WebOrderResponse>[] = [
    {
      id: 'order',
      header: 'Order',
      sortValue: (o) => o.orderNumber,
      cell: (o) => (
        <Link
          href={`/admin/web-orders/${o.id}`}
          className="font-semibold text-brand underline-offset-2 hover:underline"
        >
          {o.orderNumber}
        </Link>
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
        {status ? ` that are ${STATUS_LABELS[status].toLowerCase()}` : ''}. Choose an order to see
        it and move it on.
        {total > orders.length && ` Showing the newest ${orders.length}.`}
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
    </main>
  );
}
