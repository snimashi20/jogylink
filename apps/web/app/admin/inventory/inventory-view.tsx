'use client';

import { useState } from 'react';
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
import { Button, DataTable, EmptyState, type DataTableColumn } from '@jogylink/ui';
import { MetricCard, STAGE_STYLE, StageChip } from '../../../components/m3';
import { ApiError, callApi } from '../../../lib/client-api';
import { formatRs } from '../../../lib/format';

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
        <div>
          <p className="font-semibold text-charcoal">{r.productName}</p>
          <p className="text-caption text-stone">
            {r.sku} · batch {r.batchCode}
          </p>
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

  return (
    <main className="mx-auto max-w-6xl px-4 py-8">
      <h1 className="text-h1 font-bold text-charcoal">Inventory</h1>
      <p className="mt-1 text-body text-stone">
        Every batch in stock and how close it is to its expiry date. Sellable stock only in the
        totals below (store and lorry).
      </p>

      <section
        aria-label="Stock by expiry stage"
        className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
      >
        {summary.stages.map((s) => (
          <MetricCard
            key={s.stage}
            label={STAGE_STYLE[s.stage].label}
            value={`${s.units.toLocaleString('en-US')} units`}
            detail={
              s.batches === 0
                ? 'No batches'
                : `${s.batches} ${s.batches === 1 ? 'batch' : 'batches'} · ${formatRs(s.valueAtCost)} at cost` +
                  (s.batchesWithoutCost > 0 ? ` (${s.batchesWithoutCost} without cost)` : '')
            }
          />
        ))}
      </section>

      <div className="mt-8 flex flex-wrap items-end gap-3">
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
          className="mt-4 rounded-card bg-alarm/10 p-4 text-body font-semibold text-alarm"
        >
          {error}
        </p>
      ) : null}

      <div className="mt-6">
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
          <DataTable
            caption="Batches in stock"
            columns={columns}
            rows={data.items}
            getRowKey={(r) => `${r.batchId}:${r.location}`}
            loading={loading}
            pagination={{
              page: data.page,
              pageSize: data.pageSize,
              totalRows: data.total,
              onPageChange: (next) => void load({ stage, location, q: query, page: next }),
            }}
          />
        )}
      </div>
    </main>
  );
}
