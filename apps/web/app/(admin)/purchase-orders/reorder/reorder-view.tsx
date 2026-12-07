'use client';

import Link from 'next/link';
import { useState } from 'react';
import type {
  PurchaseOrderResponse,
  ReorderListResponse,
  ReorderSupplierGroup,
  ReorderUnplannedReason,
  StockAlertResponse,
} from '@jogylink/shared';
import { EmptyState } from '@jogylink/ui';
import {
  SupplierCallCard,
  type SupplierCallDetails,
  type SupplierCallResult,
} from '../../../../components/m3';
import { CallFlowError, placeOrderFromCall } from '../../../../lib/reorder-flow';

const UNPLANNED_TEXT: Record<ReorderUnplannedReason, string> = {
  insufficient_history: 'Not enough sales history yet to work out when to reorder',
  no_preferred_supplier: 'No preferred supplier recorded, so there is no lead time to plan with',
};

/**
 * Supplier contact details, by supplier id.
 * TODO(M2): fill this from M2's supplier API once it is on `main`. Until then no phone number is
 * known, and a card shows "no phone number" instead of a Call button.
 */
export type SupplierDirectory = Readonly<Record<string, SupplierCallDetails>>;

export interface ReorderViewProps {
  data: ReorderListResponse;
  /** Open reorder alerts, so a placed order can mark the alerts it answers. */
  openAlerts: readonly StockAlertResponse[];
  suppliers?: SupplierDirectory;
}

interface Placed {
  purchaseOrder: PurchaseOrderResponse;
  alertsNotMarked: number;
}

const groupKey = (g: ReorderSupplierGroup) => g.supplierId ?? 'none';

export function ReorderView({ data, openAlerts, suppliers = {} }: ReorderViewProps) {
  const [placed, setPlaced] = useState<Record<string, Placed>>({});
  const [drafts, setDrafts] = useState<Record<string, PurchaseOrderResponse>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState<string | null>(null);

  async function logCall(key: string, result: SupplierCallResult) {
    setSaving(key);
    setErrors((e) => ({ ...e, [key]: '' }));
    try {
      const done = await placeOrderFromCall(result, openAlerts, drafts[key]);
      setPlaced((p) => ({
        ...p,
        [key]: { purchaseOrder: done.purchaseOrder, alertsNotMarked: done.alertsNotMarked },
      }));
    } catch (err) {
      if (err instanceof CallFlowError && err.purchaseOrder) {
        const draft = err.purchaseOrder;
        setDrafts((d) => ({ ...d, [key]: draft }));
      }
      setErrors((e) => ({
        ...e,
        [key]:
          err instanceof Error && err.message ? err.message : 'Could not save the call. Try again.',
      }));
    } finally {
      setSaving(null);
    }
  }

  const noLines = data.groups.length === 0;

  return (
    <main className="mx-auto max-w-6xl px-4 py-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-h1 font-bold text-charcoal">Reorder</h1>
          <p className="mt-1 text-body text-stone">
            What to order today, grouped by supplier. Phone the supplier, then log what was agreed.
            Based on {data.daysOfHistory} of the last {data.windowDays} days of sales.
          </p>
        </div>
        <Link
          href="/purchase-orders"
          className="inline-flex h-9 items-center rounded-control border border-charcoal bg-white px-3 text-body font-semibold text-charcoal hover:bg-cream"
        >
          Purchase orders
        </Link>
      </div>

      {noLines ? (
        <div className="mt-6">
          <EmptyState
            title="Nothing to reorder"
            description="Every product is above its reorder point, counting stock already on order."
          />
        </div>
      ) : (
        <div className="mt-6 grid gap-6 lg:grid-cols-2">
          {data.groups.map((group) => {
            const key = groupKey(group);
            const result = placed[key];
            if (result) return <PlacedNotice key={key} group={group} placed={result} />;
            if (!group.supplierId) return <NoSupplierNotice key={key} group={group} />;
            return (
              <SupplierCallCard
                key={key}
                group={group}
                supplier={suppliers[group.supplierId] ?? { phone: null }}
                today={data.today}
                saving={saving === key}
                error={errors[key] || null}
                onLogCall={(r) => logCall(key, r)}
              />
            );
          })}
        </div>
      )}

      {data.unplanned.length > 0 ? (
        <section
          aria-labelledby="unplanned-heading"
          className="mt-8 rounded-card border border-sand bg-white p-5"
        >
          <h2 id="unplanned-heading" className="text-h3 font-bold text-charcoal">
            Not checked ({data.unplanned.length})
          </h2>
          <p className="mt-1 text-caption text-stone">
            These products could not be planned, so they will not appear above.
          </p>
          <ul className="mt-3 divide-y divide-sand">
            {data.unplanned.map((u) => (
              <li key={u.productId} className="py-2 text-body">
                <span className="font-semibold text-charcoal">{u.productName}</span>
                <span className="text-stone"> — {UNPLANNED_TEXT[u.reason]}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </main>
  );
}

function PlacedNotice({ group, placed }: { group: ReorderSupplierGroup; placed: Placed }) {
  const po = placed.purchaseOrder;
  const cancelled = po.status === 'cancelled';
  return (
    <section
      aria-label={`${group.supplierName ?? 'Supplier'} call logged`}
      className="rounded-card border border-sand bg-white p-5 shadow-level-1"
    >
      <h2 className="text-h3 font-bold text-charcoal">{group.supplierName}</h2>
      {cancelled ? (
        <p role="status" className="mt-2 text-body text-charcoal">
          <strong>{po.poNumber}</strong> was cancelled: the supplier cannot supply. The reorder
          alert stays open, so you can try another supplier.
        </p>
      ) : (
        <p role="status" className="mt-2 text-body text-charcoal">
          <span className="font-semibold text-safe">✓ Order placed.</span>{' '}
          <strong>{po.poNumber}</strong> is confirmed
          {po.expectedDate ? `, delivery expected ${po.expectedDate}` : ''}.
        </p>
      )}
      {placed.alertsNotMarked > 0 ? (
        <p role="alert" className="mt-2 text-caption font-semibold text-alarm">
          {placed.alertsNotMarked} reorder alert{placed.alertsNotMarked === 1 ? '' : 's'} could not
          be marked as answered. Mark {placed.alertsNotMarked === 1 ? 'it' : 'them'} from the alerts
          list.
        </p>
      ) : null}
      <Link
        href="/purchase-orders"
        className="mt-3 inline-block text-body font-semibold text-brand-deep hover:underline"
      >
        View purchase orders
      </Link>
    </section>
  );
}

function NoSupplierNotice({ group }: { group: ReorderSupplierGroup }) {
  return (
    <section
      aria-label="Products with no supplier"
      className="rounded-card border border-watch bg-white p-5 shadow-level-1"
    >
      <h2 className="text-h3 font-bold text-charcoal">No supplier recorded</h2>
      <p className="mt-1 text-body text-stone">
        Choose a supplier for these products first, then they can be ordered.
      </p>
      <ul className="mt-3 divide-y divide-sand">
        {group.lines.map((l) => (
          <li key={l.productId} className="py-2 text-body text-charcoal">
            {l.productName} · {l.inventoryPosition} left (reorder at {l.reorderPoint})
          </li>
        ))}
      </ul>
    </section>
  );
}
