'use client';

import Link from 'next/link';
import { useState } from 'react';
import { BellRing, Boxes, Clock, ShieldAlert, Store } from 'lucide-react';
import {
  ExpiryStageSchema,
  STOCK_LOCATIONS,
  type ExpiryBatchListResponse,
  type ExpiryBlockReason,
  type ExpiryBatchRow,
  type ExpirySummaryResponse,
  type ExpiryStage,
  type StockLocation,
} from '@jogylink/shared';
import { Button, EmptyState, type DataTableColumn } from '@jogylink/ui';
import { STAGE_STYLE, StageChip } from '../../../components/m3';
import { ApiError, callApi } from '../../../lib/client-api';
import { formatRs } from '../../../lib/format';
import { Avatar, PageHeader, StatTile } from '../_components/page-header';

/** A4 — inventory by batch, with the expiry stage of each batch. */
const LOCATION_LABEL: Record<StockLocation, string> = {
  STORE: 'Store',
  LORRY: 'Lorry',
  'LORRY-QUARANTINE': 'Lorry quarantine',
  QUARANTINE: 'Quarantine',
  DISPOSED: 'Disposed',
};

const BLOCK_REASON: Record<ExpiryBlockReason, string> = {
  held: 'On hold',
  expired: 'Expired',
  near_expiry: 'Too close to expiry to sell',
  non_sellable_location: 'Not in a place that can sell',
};

const formatDate = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });

export interface InventoryViewProps {
  summary: ExpirySummaryResponse;
  initialBatches: ExpiryBatchListResponse;
}

export function InventoryView({ summary, initialBatches }: InventoryViewProps) {
  const [data, setData] = useState(initialBatches);
  const [stage, setStage] = useState<ExpiryStage | 'all'>('all');
  const [location, setLocation] = useState<StockLocation | 'all'>('all');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function load(next: {
    stage: ExpiryStage | 'all';
    location: StockLocation | 'all';
    q: string;
    page: number;
  }) {
    setLoading(true);
    setError(null);
    const params = new URLSearchParams({
      page: String(next.page),
      pageSize: String(data.pageSize),
    });
    if (next.stage !== 'all') params.set('stage', next.stage);
    if (next.location !== 'all') params.set('location', next.location);
    if (next.q.trim()) params.set('q', next.q.trim());
    try {
      setData(await callApi<ExpiryBatchListResponse>('GET', `/expiry/batches?${params}`));
    } catch (err) {
      setError(
        err instanceof ApiError && err.message
          ? err.message
          : 'Could not load the inventory. Try again.',
      );
    } finally {
      setLoading(false);
    }
  }

  const filtered = stage !== 'all' || location !== 'all' || query.trim() !== '';

  const columns: readonly DataTableColumn<ExpiryBatchRow>[] = [
    {
      id: 'product',
      header: 'Product & batch',
      cell: (r) => (
        <div className="flex items-center gap-3">
          <Avatar name={r.productName} />
          <div>
            <p className="font-semibold text-charcoal">{r.productName}</p>
            <p className="text-caption text-stone">
              {r.sku} · batch {r.batchCode}
            </p>
          </div>
        </div>
      ),
    },
    { id: 'location', header: 'Where', cell: (r) => LOCATION_LABEL[r.location] },
    {
      id: 'expiry',
      header: 'Expires',
      cell: (r) => (
        <div>
          <p>{formatDate(r.expiryDate)}</p>
          <StageChip stage={r.stage} daysRemaining={r.daysRemaining} />
          {r.reason ? (
            <p className="mt-1 text-caption text-stone">{BLOCK_REASON[r.reason]}</p>
          ) : null}
        </div>
      ),
    },
    {
      id: 'qty',
      header: 'On hand',
      className: 'tabular-nums',
      cell: (r) => (
        <div>
          <p>{r.qtyOnHand}</p>
          {r.available !== r.qtyOnHand ? (
            <p className="text-caption text-stone">{r.available} available</p>
          ) : null}
        </div>
      ),
    },
    {
      id: 'value',
      header: 'Value at cost',
      className: 'tabular-nums',
      cell: (r) =>
        r.valueAtCost === null ? (
          <span className="text-stone" title="Cost is recorded when goods are received">
            No cost yet
          </span>
        ) : (
          formatRs(r.valueAtCost)
        ),
    },
  ];

  const stageIcon: Record<ExpiryStage, typeof Boxes> = {
    blocked: ShieldAlert,
    act_now: BellRing,
    watch: Clock,
    safe: Store,
  };
  const firstRow = data.total === 0 ? 0 : (data.page - 1) * data.pageSize + 1;
  const lastRow = Math.min(data.page * data.pageSize, data.total);

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-8">
      <PageHeader
        eyebrow="Inventory"
        title="Stock"
        description="Every batch in stock and how close it is to its expiry date. The numbers count sellable stock in the store and on the lorry."
        action={
          <Link
            href="/admin/alerts/expiry"
            className="inline-flex h-9 items-center gap-1.5 rounded-control bg-gold px-3 text-body font-semibold text-charcoal shadow-level-2 hover:brightness-95"
          >
            <BellRing aria-hidden className="size-4" /> Expiry alerts
          </Link>
        }
      />

      <section aria-label="Stock by expiry stage" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {summary.stages.map((s) => {
          const Icon = stageIcon[s.stage];
          return (
            <StatTile
              key={s.stage}
              icon={<Icon />}
              label={STAGE_STYLE[s.stage].label}
              value={`${s.units.toLocaleString('en-US')} units`}
              hint={
                s.batches === 0
                  ? 'No batches'
                  : `${s.batches} ${s.batches === 1 ? 'batch' : 'batches'} · ${formatRs(s.valueAtCost)} at cost` +
                    (s.batchesWithoutCost > 0 ? ` (${s.batchesWithoutCost} without cost)` : '')
              }
            />
          );
        })}
      </section>

      <div className="flex flex-wrap items-end gap-3 rounded-card border border-sand bg-white p-3 shadow-level-1">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Filter by stage">
          {(['all', ...ExpiryStageSchema.options] as const).map((key) => (
            <button
              key={key}
              type="button"
              aria-pressed={stage === key}
              onClick={() => {
                setStage(key);
                void load({ stage: key, location, q: query, page: 1 });
              }}
              className={[
                'h-9 rounded-control border px-3 text-body font-semibold transition-colors',
                stage === key
                  ? 'border-charcoal bg-charcoal text-white'
                  : 'border-sand bg-white text-charcoal hover:bg-cream',
              ].join(' ')}
            >
              {key === 'all' ? 'All stages' : STAGE_STYLE[key].label}
            </button>
          ))}
        </div>

        <div className="flex flex-col gap-1">
          <label htmlFor="inventory-location" className="text-caption font-semibold text-charcoal">
            Location
          </label>
          <select
            id="inventory-location"
            value={location}
            onChange={(e) => {
              const next = e.target.value as StockLocation | 'all';
              setLocation(next);
              void load({ stage, location: next, q: query, page: 1 });
            }}
            className="h-9 rounded-control border border-sand bg-white px-2 text-body"
          >
            <option value="all">All locations</option>
            {STOCK_LOCATIONS.map((l) => (
              <option key={l} value={l}>
                {LOCATION_LABEL[l]}
              </option>
            ))}
          </select>
        </div>

        <form
          role="search"
          className="flex items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void load({ stage, location, q: query, page: 1 });
          }}
        >
          <div className="flex flex-col gap-1">
            <label htmlFor="inventory-search" className="text-caption font-semibold text-charcoal">
              Search product, SKU or batch
            </label>
            <input
              id="inventory-search"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="h-9 rounded-control border border-sand bg-white px-2 text-body"
            />
          </div>
          <Button type="submit" variant="secondary">
            Search
          </Button>
        </form>
      </div>

      {error ? (
        <p
          role="alert"
          className="rounded-control border border-alarm/30 bg-alarm/5 px-3 py-2 text-body text-alarm"
        >
          {error}
        </p>
      ) : null}

      {!loading && data.total === 0 ? (
        filtered ? (
          <EmptyState
            title="No batches match these filters"
            description="Clear the filters to see all stock."
            action={
              <Button
                variant="secondary"
                onClick={() => {
                  setStage('all');
                  setLocation('all');
                  setQuery('');
                  void load({ stage: 'all', location: 'all', q: '', page: 1 });
                }}
              >
                Clear filters
              </Button>
            }
          />
        ) : (
          <EmptyState
            title="No stock recorded yet"
            description="Batches appear here once goods are received into the store."
          />
        )
      ) : (
        <div className="overflow-x-auto rounded-card border border-sand bg-white shadow-level-1">
          <table className="w-full text-left text-body">
            <caption className="sr-only">Batches in stock</caption>
            <thead className="border-b border-sand bg-cream text-caption font-semibold tracking-wide text-stone uppercase">
              <tr>
                {columns.map((column) => (
                  <th key={column.id} scope="col" className="px-4 py-3">
                    {column.header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.items.map((row) => (
                <tr
                  key={`${row.batchId}:${row.location}`}
                  className="border-b border-sand transition-colors last:border-0 hover:bg-cream/60"
                >
                  {columns.map((column) => (
                    <td key={column.id} className="px-4 py-3 align-top">
                      {column.cell(row)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <nav
            aria-label="Batches in stock pagination"
            className="flex items-center justify-between gap-3 border-t border-sand px-4 py-3 text-caption text-stone"
          >
            <p>
              Showing {firstRow}–{lastRow} of {data.total}
            </p>
            <div className="flex gap-2">
              <Button
                variant="secondary"
                onClick={() => void load({ stage, location, q: query, page: data.page - 1 })}
                {...(data.page <= 1
                  ? { disabled: true as const, disabledReason: 'Already on the first page' }
                  : { disabled: false as const })}
              >
                Previous
              </Button>
              <Button
                variant="secondary"
                onClick={() => void load({ stage, location, q: query, page: data.page + 1 })}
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

      <section aria-label="Where stock sits" className="grid gap-4 sm:grid-cols-2">
        <div className="rounded-card border border-sand bg-white p-5 shadow-level-1">
          <p className="flex items-center gap-2 text-h3 font-semibold">
            <Store aria-hidden className="size-5 text-brand" /> Store and lorry
          </p>
          <p className="mt-2 text-body text-stone">
            These can be sold. Safe stock sells normally. Watch stock is sold first. Act now needs
            a discount or a return. Blocked stock cannot be billed.
          </p>
        </div>
        <div className="rounded-card border border-sand bg-white p-5 shadow-level-1">
          <p className="flex items-center gap-2 text-h3 font-semibold">
            <ShieldAlert aria-hidden className="size-5 text-brand" /> Quarantine and disposed
          </p>
          <p className="mt-2 text-body text-stone">
            Returned and held goods stay off the shelf. They are listed here so the quantity is
            visible, and they are not counted as stock you can sell.
          </p>
        </div>
      </section>
    </div>
  );
}
