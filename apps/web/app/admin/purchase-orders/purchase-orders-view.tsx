'use client';

import Link from 'next/link';
import { useState } from 'react';
import { ClipboardList, Phone, TriangleAlert } from 'lucide-react';
import {
  PO_STATUSES,
  type PoStatus,
  type PurchaseOrderListResponse,
  type PurchaseOrderResponse,
} from '@jogylink/shared';
import { Button, EmptyState, Modal, type DataTableColumn } from '@jogylink/ui';
import { ApiError, callApi } from '../../../lib/client-api';
import { formatRs } from '../../../lib/format';
import { Avatar, PageHeader, Pill, StatTile } from '../_components/page-header';
import { RowButton } from '../_components/row-button';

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

const STATUS_TONE: Record<PoStatus, 'gold' | 'brand' | 'safe' | 'muted' | 'alarm'> = {
  draft: 'gold',
  confirmed: 'brand',
  partially_received: 'gold',
  received: 'safe',
  closed: 'muted',
  cancelled: 'alarm',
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
        <div className="flex items-center gap-3">
          <Avatar name={po.supplierName} />
          <div>
            <button
              type="button"
              aria-expanded={openId === po.id}
              onClick={() => setOpenId(openId === po.id ? null : po.id)}
              className="font-semibold whitespace-nowrap text-charcoal underline-offset-2 hover:underline"
            >
              {po.poNumber}
            </button>
            <p className="text-caption text-stone">{po.supplierName}</p>
          </div>
        </div>
      ),
    },
    {
      id: 'status',
      header: 'Status',
      cell: (po) => (
        <div className="flex flex-wrap items-center gap-2">
          <Pill tone={STATUS_TONE[po.status]}>{STATUS_LABEL[po.status]}</Pill>
          {po.overdue ? (
            <span className="rounded-full bg-alarm px-2.5 py-0.5 text-caption font-semibold text-white">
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
        <div className="flex flex-wrap justify-end gap-2">
          {po.status === 'draft' || po.status === 'confirmed' ? (
            <RowButton tone="danger" onClick={() => setCancelling(po)}>
              Cancel
            </RowButton>
          ) : null}
          {po.status === 'received' || po.status === 'partially_received' ? (
            <RowButton onClick={() => void close(po)} {...(busy ? { disabled: true as const, disabledReason: 'Saving the order…' } : { disabled: false as const })}>
              Close order
            </RowButton>
          ) : null}
        </div>
      ),
    },
  ];

  const overdueCount = data.items.filter((po) => po.overdue).length;
  const openCount = data.items.filter(
    (po) => po.status === 'draft' || po.status === 'confirmed' || po.status === 'partially_received',
  ).length;
  const firstRow = data.total === 0 ? 0 : (data.page - 1) * data.pageSize + 1;
  const lastRow = Math.min(data.page * data.pageSize, data.total);
  const reorderLink = () => (
    <Link
      href="/admin/purchase-orders/reorder"
      className="inline-flex h-9 items-center gap-1.5 rounded-control bg-gold px-3 text-body font-semibold text-charcoal shadow-level-2 hover:brightness-95"
    >
      <Phone aria-hidden className="size-4" /> What to reorder
    </Link>
  );

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-8">
      <PageHeader
        eyebrow="Inventory"
        title="Purchase orders"
        description="Every order placed with a supplier. Orders are cancelled or closed, never deleted."
        action={reorderLink()}
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <StatTile
          icon={<ClipboardList />}
          label="Orders"
          value={data.total}
          hint={tab === 'all' ? 'All statuses' : STATUS_LABEL[tab]}
        />
        <StatTile
          icon={<TriangleAlert />}
          label="Overdue"
          value={overdueCount}
          hint={overdueCount === 0 ? 'None are late' : 'Past the date'}
        />
        <StatTile
          icon={<Phone />}
          label="Still open"
          value={openCount}
          hint="Not finished yet"
        />
      </div>

      {error ? (
        <p
          role="alert"
          className="rounded-control border border-alarm/30 bg-alarm/5 px-3 py-2 text-body text-alarm"
        >
          {error}
        </p>
      ) : null}

      <div
        role="group"
        aria-label="Filter by status"
        className="flex flex-wrap gap-2 rounded-card border border-sand bg-white p-3 shadow-level-1"
      >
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

      {!loading && data.total === 0 ? (
        <EmptyState
          title={
            tab === 'all'
              ? 'No purchase orders yet'
              : `No ${STATUS_LABEL[tab as PoStatus].toLowerCase()} orders`
          }
          description="Orders appear here after you phone a supplier from the reorder screen."
          action={reorderLink()}
        />
      ) : (
        <div className="overflow-x-auto rounded-card border border-sand bg-white shadow-level-1">
          <table className="w-full text-left text-body">
            <caption className="sr-only">Purchase orders</caption>
            <thead className="border-b border-sand bg-cream text-caption font-semibold tracking-wide text-stone uppercase">
              <tr>
                {columns.map((column) => (
                  <th
                    key={column.id}
                    scope="col"
                    className={`px-4 py-3 ${column.id === 'actions' ? 'text-right' : ''}`}
                  >
                    {column.header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.items.map((po) => (
                <tr
                  key={po.id}
                  className="border-b border-sand transition-colors last:border-0 hover:bg-cream/60"
                >
                  {columns.map((column) => (
                    <td key={column.id} className="px-4 py-3 align-top">
                      {column.cell(po)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <nav
            aria-label="Purchase orders pagination"
            className="flex items-center justify-between gap-3 border-t border-sand px-4 py-3 text-caption text-stone"
          >
            <p>
              Showing {firstRow}–{lastRow} of {data.total}
            </p>
            <div className="flex gap-2">
              <Button
                variant="secondary"
                onClick={() => void load(tab, data.page - 1)}
                {...(data.page <= 1
                  ? { disabled: true as const, disabledReason: 'Already on the first page' }
                  : { disabled: false as const })}
              >
                Previous
              </Button>
              <Button
                variant="secondary"
                onClick={() => void load(tab, data.page + 1)}
                {...(lastRow >= data.total
                  ? { disabled: true as const, disabledReason: 'Already on the last page' }
                  : { disabled: false as const })}
              >
                Next
              </Button>
            </div>
          </nav>
        </div>
      )}

      <section aria-label="How orders are handled" className="grid gap-4 sm:grid-cols-2">
        <div className="rounded-card border border-sand bg-white p-5 shadow-level-1">
          <p className="flex items-center gap-2 text-h3 font-semibold">
            <Phone aria-hidden className="size-5 text-brand" /> Call before you order
          </p>
          <p className="mt-2 text-body text-stone">
            What to reorder groups the short stock by supplier. Phone them, agree the quantity and
            price, then the order appears in this list.
          </p>
        </div>
        <div className="rounded-card border border-sand bg-white p-5 shadow-level-1">
          <p className="flex items-center gap-2 text-h3 font-semibold">
            <ClipboardList aria-hidden className="size-5 text-brand" /> Close, do not delete
          </p>
          <p className="mt-2 text-body text-stone">
            Cancel an order that will not arrive, with a reason. Close it once the goods are in.
            The history stays, so the same order is never raised twice by mistake.
          </p>
        </div>
      </section>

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
    </div>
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
