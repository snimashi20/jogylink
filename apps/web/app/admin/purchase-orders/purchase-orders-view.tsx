'use client';

import Link from 'next/link';
import { useState } from 'react';
import {
  PO_STATUSES,
  type PoStatus,
  type PurchaseOrderListResponse,
  type PurchaseOrderResponse,
} from '@jogylink/shared';
import { Button, DataTable, EmptyState, Modal, type DataTableColumn } from '@jogylink/ui';
import { ApiError, callApi } from '../../../lib/client-api';
import { formatRs } from '../../../lib/format';

/** A11 — purchase orders. The tabs are the statuses; "Overdue" is confirmed orders past their date. */
const STATUS_LABEL: Record<PoStatus, string> = {
  draft: 'Draft',
  confirmed: 'Confirmed',
  partially_received: 'Part received',
  received: 'Received',
  closed: 'Closed',
  cancelled: 'Cancelled',
};

type Tab = 'all' | PoStatus;

const STATUS_CLASS: Record<PoStatus, string> = {
  draft: 'bg-cream text-charcoal',
  confirmed: 'bg-info/15 text-info',
  partially_received: 'bg-watch text-charcoal',
  received: 'bg-safe text-white',
  closed: 'bg-sand text-charcoal',
  cancelled: 'bg-alarm/10 text-alarm',
};

const formatDate = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });

function orderTotal(po: PurchaseOrderResponse): number | null {
  if (po.lines.some((l) => l.agreedUnitPrice === null)) return null;
  return po.lines.reduce((sum, l) => sum + l.orderedQty * (l.agreedUnitPrice ?? 0), 0);
}

export interface PurchaseOrdersViewProps {
  initialOrders: PurchaseOrderListResponse;
}

export function PurchaseOrdersView({ initialOrders }: PurchaseOrdersViewProps) {
  const [data, setData] = useState(initialOrders);
  const [tab, setTab] = useState<Tab>('all');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState<PurchaseOrderResponse | null>(null);
  const [reason, setReason] = useState('');
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function load(nextTab: Tab, page: number) {
    setLoading(true);
    setError(null);
    const params = new URLSearchParams({ page: String(page), pageSize: String(data.pageSize) });
    if (nextTab !== 'all') params.set('status', nextTab);
    try {
      setData(await callApi<PurchaseOrderListResponse>('GET', `/purchase-orders?${params}`));
    } catch (err) {
      setError(
        err instanceof ApiError && err.message
          ? err.message
          : 'Could not load purchase orders. Try again.',
      );
    } finally {
      setLoading(false);
    }
  }

  function chooseTab(next: Tab) {
    setTab(next);
    setOpenId(null);
    void load(next, 1);
  }

  async function close(po: PurchaseOrderResponse) {
    setBusy(true);
    setError(null);
    try {
      await callApi('POST', `/purchase-orders/${po.id}/close`, {});
      await load(tab, data.page);
    } catch (err) {
      setError(err instanceof ApiError && err.message ? err.message : 'Could not close the order.');
    } finally {
      setBusy(false);
    }
  }

  async function confirmCancel() {
    if (!cancelling) return;
    setBusy(true);
    setCancelError(null);
    try {
      await callApi('POST', `/purchase-orders/${cancelling.id}/cancel`, { reason });
      setCancelling(null);
      setReason('');
      await load(tab, data.page);
    } catch (err) {
      setCancelError(
        err instanceof ApiError && err.message ? err.message : 'Could not cancel the order.',
      );
    } finally {
      setBusy(false);
    }
  }

  const columns: readonly DataTableColumn<PurchaseOrderResponse>[] = [
    {
      id: 'po',
      header: 'Order',
      cell: (po) => (
        <div>
          <button
            type="button"
            aria-expanded={openId === po.id}
            onClick={() => setOpenId(openId === po.id ? null : po.id)}
            className="font-semibold text-charcoal underline-offset-2 hover:underline"
          >
            {po.poNumber}
          </button>
          <p className="text-caption text-stone">{po.supplierName}</p>
        </div>
      ),
    },
    {
      id: 'status',
      header: 'Status',
      cell: (po) => (
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`rounded-control px-2 py-0.5 text-caption font-semibold ${STATUS_CLASS[po.status]}`}
          >
            {STATUS_LABEL[po.status]}
          </span>
          {po.overdue ? (
            <span className="rounded-control bg-alarm px-2 py-0.5 text-caption font-semibold text-white">
              ▲ Overdue
            </span>
          ) : null}
        </div>
      ),
    },
    {
      id: 'items',
      header: 'Items',
      className: 'tabular-nums',
      cell: (po) => (
        <div>
          <p>
            {po.lines.length} {po.lines.length === 1 ? 'item' : 'items'}
          </p>
          {openId === po.id ? <LineList po={po} /> : null}
        </div>
      ),
    },
    {
      id: 'total',
      header: 'Total',
      className: 'tabular-nums',
      cell: (po) => {
        const total = orderTotal(po);
        return total === null ? (
          <span className="text-stone">Price not agreed</span>
        ) : (
          formatRs(total)
        );
      },
    },
    {
      id: 'expected',
      header: 'Expected',
      cell: (po) => (po.expectedDate ? formatDate(po.expectedDate) : '—'),
    },
    {
      id: 'actions',
      header: 'Actions',
      cell: (po) => (
        <div className="flex flex-wrap gap-2">
          {po.status === 'draft' || po.status === 'confirmed' ? (
            <Button variant="secondary" onClick={() => setCancelling(po)}>
              Cancel
            </Button>
          ) : null}
          {po.status === 'received' || po.status === 'partially_received' ? (
            <Button variant="secondary" loading={busy} onClick={() => void close(po)}>
              Close order
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  return (
    <main className="mx-auto max-w-6xl px-4 py-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-h1 font-bold text-charcoal">Purchase orders</h1>
          <p className="mt-1 text-body text-stone">
            Every order placed with a supplier. Orders are cancelled or closed, never deleted.
          </p>
        </div>
        <Link
          href="/admin/purchase-orders/reorder"
          className="inline-flex h-9 items-center rounded-control border border-charcoal bg-white px-3 text-body font-semibold text-charcoal hover:bg-cream"
        >
          What to reorder
        </Link>
      </div>

      {error ? (
        <p
          role="alert"
          className="mt-4 rounded-card bg-alarm/10 p-4 text-body font-semibold text-alarm"
        >
          {error}
        </p>
      ) : null}

      <div role="group" aria-label="Filter by status" className="mt-6 flex flex-wrap gap-2">
        {(['all', ...PO_STATUSES] as const).map((key) => (
          <button
            key={key}
            type="button"
            aria-pressed={tab === key}
            onClick={() => chooseTab(key)}
            className={[
              'h-9 rounded-control border px-3 text-body font-semibold transition-colors',
              tab === key
                ? 'border-charcoal bg-charcoal text-white'
                : 'border-sand bg-white text-charcoal hover:bg-cream',
            ].join(' ')}
          >
            {key === 'all' ? 'All' : STATUS_LABEL[key]}
          </button>
        ))}
      </div>

      <div className="mt-6">
        {!loading && data.total === 0 ? (
          <EmptyState
            title={
              tab === 'all'
                ? 'No purchase orders yet'
                : `No ${STATUS_LABEL[tab as PoStatus].toLowerCase()} orders`
            }
            description="Orders appear here after you phone a supplier from the reorder screen."
            action={
              <Link
                href="/admin/purchase-orders/reorder"
                className="inline-flex h-9 items-center rounded-control border border-charcoal bg-white px-3 text-body font-semibold text-charcoal hover:bg-cream"
              >
                What to reorder
              </Link>
            }
          />
        ) : (
          <DataTable
            caption="Purchase orders"
            columns={columns}
            rows={data.items}
            getRowKey={(po) => po.id}
            loading={loading}
            pagination={{
              page: data.page,
              pageSize: data.pageSize,
              totalRows: data.total,
              onPageChange: (next) => void load(tab, next),
            }}
          />
        )}
      </div>

      <Modal
        open={cancelling !== null}
        onOpenChange={(open) => {
          if (!open) {
            setCancelling(null);
            setReason('');
            setCancelError(null);
          }
        }}
        title={cancelling ? `Cancel ${cancelling.poNumber}?` : 'Cancel order'}
        description="The order stays in the list as cancelled. Say why, so the history is clear."
        footer={
          <>
            <Button variant="secondary" onClick={() => setCancelling(null)}>
              Keep order
            </Button>
            <Button variant="danger" loading={busy} onClick={() => void confirmCancel()}>
              Cancel order
            </Button>
          </>
        }
      >
        <label htmlFor="po-cancel-reason" className="text-body font-semibold text-charcoal">
          Reason
        </label>
        <textarea
          id="po-cancel-reason"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          rows={3}
          maxLength={240}
          className="mt-1 w-full rounded-control border border-sand p-2 text-body"
        />
        {cancelError ? (
          <p role="alert" className="mt-2 text-caption font-semibold text-alarm">
            {cancelError}
          </p>
        ) : null}
      </Modal>
    </main>
  );
}

function LineList({ po }: { po: PurchaseOrderResponse }) {
  return (
    <ul className="mt-2 space-y-1 text-caption text-stone">
      {po.lines.map((l) => (
        <li key={l.id}>
          {l.productName}: {l.receivedQty} of {l.orderedQty} received
          {l.agreedUnitPrice !== null ? ` · ${formatRs(l.agreedUnitPrice)} each` : ''}
          {l.overReceivedQty > 0 ? ` · ${l.overReceivedQty} extra received` : ''}
        </li>
      ))}
    </ul>
  );
}
