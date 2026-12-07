'use client';

import { useState } from 'react';
import type { ReorderLine } from '@jogylink/shared';
import {
  AlertPanel,
  MetricCard,
  StageChip,
  SupplierCallCard,
  type AlertPanelRow,
  type SupplierCallResult,
} from '../../../components/m3';

/** M3's components with sample data, for the team gallery at /dev/components. */

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const raised = new Date('2027-03-01T00:00:00Z');

const ROWS: AlertPanelRow[] = [
  {
    id: id(1),
    stage: 'watch',
    daysRemaining: 38,
    raisedAt: raised,
    description: 'Aluwa Pack 12 · batch AL-12-270417-S · 24 units',
    action: { label: 'Sell first' },
  },
  {
    id: id(2),
    stage: 'blocked',
    daysRemaining: -1,
    raisedAt: raised,
    description: 'Athirasa Pack 10 · batch AT-10-270309-S · 9 units',
    action: { label: 'Return / write-off' },
  },
  {
    id: id(3),
    stage: 'act_now',
    daysRemaining: 12,
    raisedAt: raised,
    description: 'Kokis 200g · batch KK-200-270331-S · 18 units',
    action: { label: 'Discount / Return' },
  },
  {
    id: id(4),
    stage: null,
    daysRemaining: null,
    raisedAt: raised,
    description: 'Cashew Fudge 250g · 0 left (reorder at 200)',
    action: { label: 'Reorder', href: '#' },
  },
];

function line(n: number, name: string, extra: Partial<ReorderLine>): ReorderLine {
  return {
    productId: id(n),
    productName: name,
    eligibleOnHand: 42,
    confirmedInbound: 0,
    commitments: 0,
    inventoryPosition: 42,
    avgDailySales: 10,
    historyStatus: 'sufficient',
    leadTimeDays: 5,
    safetyStock: 20,
    reorderPoint: 70,
    reorderPointSource: 'computed',
    computedReorderPoint: 70,
    suggestedQty: 100,
    supplierId: id(900),
    supplierName: 'Ruhunu Sweets (Matara)',
    alternatives: [],
    ...extra,
  };
}

export function M3Gallery() {
  const [logged, setLogged] = useState<SupplierCallResult | null>(null);
  const today = new Date().toISOString().slice(0, 10);

  return (
    <section className="rounded-card border border-sand bg-white p-5 shadow-level-1">
      <h2 className="text-h2 font-semibold">M3 — expiry, alerts and reordering</h2>
      <p className="mt-1 text-caption text-stone">
        Stage chips are a stand-in until M2&apos;s C2 Status Chip lands.
      </p>

      <div className="mt-4 flex flex-wrap gap-2">
        <StageChip stage="safe" daysRemaining={84} />
        <StageChip stage="watch" daysRemaining={38} />
        <StageChip stage="act_now" daysRemaining={12} />
        <StageChip stage="blocked" daysRemaining={-1} />
      </div>

      <div className="mt-6 grid gap-4 md:grid-cols-3">
        <MetricCard
          label="C7 — Items expiring soon"
          value="Rs 23,400.00"
          detail="14 batches at cost"
          comparison={{ text: 'Rs 4,200 more than last week', direction: 'up', goodWhen: 'down' }}
          href="#"
        />
        <MetricCard
          label="Wastage this month"
          value="Rs 3,150.00"
          comparison={{ text: 'Rs 900 less than last month', direction: 'down', goodWhen: 'down' }}
        />
        <MetricCard
          label="Open purchase orders"
          value="6"
          comparison={{ text: 'Same as last week', direction: 'flat' }}
        />
      </div>

      <div className="mt-6">
        <AlertPanel title="C8 — Items expiring soon" rows={ROWS} viewAllHref="#" limit={4} />
      </div>

      <div className="mt-6">
        <SupplierCallCard
          today={today}
          group={{
            supplierId: id(900),
            supplierName: 'Ruhunu Sweets (Matara)',
            lines: [
              line(1, 'Kalu Dodol 250g', {}),
              line(2, 'Aluwa Pack 12', {
                inventoryPosition: 35,
                reorderPoint: 60,
                suggestedQty: 60,
              }),
            ],
          }}
          supplier={{
            phone: '077-123 4567',
            deliveryMethod: 'courier',
            leadTimeDays: 5,
            returnTerms: 'Replacement only',
            qualityRating: 4,
          }}
          onLogCall={(r) => setLogged(r)}
        />
        {logged ? (
          <pre className="mt-3 overflow-auto rounded-control bg-cream p-3 text-caption">
            {JSON.stringify(logged, null, 2)}
          </pre>
        ) : null}
      </div>
    </section>
  );
}
