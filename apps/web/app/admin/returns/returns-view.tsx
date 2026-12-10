'use client';

import Link from 'next/link';
import { useState } from 'react';
import {
  RETURN_REASONS,
  type ReturnListResponse,
  type ReturnReason,
  type ReturnResponse,
} from '@jogylink/shared';
import { Button, DataTable, EmptyState, Modal, type DataTableColumn } from '@jogylink/ui';
import { ApiError, callApi } from '../../../lib/client-api';
import { formatRs } from '../../../lib/format';

const REASON_LABELS: Record<ReturnReason, string> = {
  expired: 'Expired',
  damaged: 'Damaged',
  quality: 'Quality',
  other: 'Other',
};

function formatQuantity(row: ReturnResponse): string {
  if (row.returnUnit === 'weight') {
    return `${row.qtyReturned} g (loose)`;
  }
  if (row.isPartial && row.unitsPerPack) {
    return `${row.qtyReturned} / ${row.unitsPerPack} pcs (partial)`;
  }
  return `${row.qtyReturned} ${row.qtyReturned === 1 ? 'pack' : 'packs'}`;
}

function formatDateTime(value: Date | string): string {
  const date = value instanceof Date ? value : new Date(value);
  return date.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Colombo',
  });
}

export interface ReturnsViewProps {
  initialReturns: ReturnListResponse;
}

export function ReturnsView({ initialReturns }: ReturnsViewProps) {
  const [data, setData] = useState<ReturnListResponse>(initialReturns);
  const [reasonFilter, setReasonFilter] = useState<'all' | ReturnReason>('all');
  const [awaitingOnly, setAwaitingOnly] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [photoModalRow, setPhotoModalRow] = useState<ReturnResponse | null>(null);

  const pageSize = data.pageSize;

  async function fetchReturns(
    nextPage: number,
    nextReason: 'all' | ReturnReason,
    nextAwaitingOnly: boolean,
  ) {
    setLoading(true);
    setLoadError(null);
    const params = new URLSearchParams({
      page: String(nextPage),
      pageSize: String(pageSize),
    });
    if (nextReason !== 'all') params.set('reason', nextReason);
    if (nextAwaitingOnly) params.set('awaitingClaimOnly', 'true');

    try {
      const res = await callApi<ReturnListResponse>('GET', `/returns?${params.toString()}`);
      setData(res);
    } catch (err) {
      setLoadError(
        err instanceof ApiError && err.message
          ? err.message
          : 'Could not load returns from the server. Try again.',
      );
    } finally {
      setLoading(false);
    }
  }

  function applyReason(nextReason: 'all' | ReturnReason) {
    setReasonFilter(nextReason);
    void fetchReturns(1, nextReason, awaitingOnly);
  }

  function toggleAwaiting() {
    const next = !awaitingOnly;
    setAwaitingOnly(next);
    void fetchReturns(1, reasonFilter, next);
  }

  function clearFilters() {
    setReasonFilter('all');
    setAwaitingOnly(false);
    void fetchReturns(1, 'all', false);
  }

  const columns: readonly DataTableColumn<ReturnResponse>[] = [
    {
      id: 'item',
      header: 'Shop & product',
      cell: (r) => (
        <div>
          <p className="font-semibold text-charcoal">{r.shopName}</p>
          <p className="text-caption text-stone">
            {r.productName} · {formatQuantity(r)}
          </p>
          <p className="text-caption text-stone">
            {r.signatureReceived
              ? `Signed by: ${r.signerName}`
              : `Unsigned (${r.signatureRefusedReason})`}
          </p>
        </div>
      ),
    },
    {
      id: 'reason',
      header: 'Reason',
      cell: (r) => (
        <div>
          <span className="inline-block rounded-control bg-cream px-2 py-0.5 text-caption font-semibold text-charcoal">
            {REASON_LABELS[r.reason]}
          </span>
          {r.note ? <p className="mt-1 text-caption text-stone">{r.note}</p> : null}
        </div>
      ),
    },
    {
      id: 'credit',
      header: 'Shop credit',
      className: 'tabular-nums',
      cell: (r) => formatRs(r.creditAmount),
    },
    {
      id: 'cost',
      header: 'Claim cost',
      className: 'tabular-nums',
      cell: (r) => (
        <div>
          <span>{formatRs(r.unitCostSnapshot ?? r.creditAmount)}</span>
          {r.isCostEstimated ? (
            <span
              className="ml-1 text-caption text-stone"
              title="Estimated from wholesale credit until batch purchase cost is recorded"
            >
              (Est.)
            </span>
          ) : null}
        </div>
      ),
    },
    {
      id: 'timestamps',
      header: 'Captured / Received',
      cell: (r) => (
        <div className="text-caption">
          <p className="text-charcoal">Van: {formatDateTime(r.returnedAt)}</p>
          <p className="text-stone">Server: {formatDateTime(r.receivedAt)}</p>
        </div>
      ),
    },
    {
      id: 'status',
      header: 'Quarantine & evidence',
      cell: (r) => (
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={[
              'rounded-control px-2 py-0.5 text-caption font-semibold',
              r.claimId ? 'bg-info/15 text-info' : 'bg-watch text-charcoal',
            ].join(' ')}
          >
            {r.claimId ? 'On claim' : 'Awaiting claim'}
          </span>
          {r.quarantineActive ? (
            <span className="rounded-control bg-alarm/10 px-2 py-0.5 text-caption font-semibold text-alarm">
              In quarantine
            </span>
          ) : null}
          {r.photoUrl ? (
            <Button variant="text" onClick={() => setPhotoModalRow(r)}>
              View photo
            </Button>
          ) : (
            <span className="text-caption text-stone">Photo pending sync</span>
          )}
        </div>
      ),
    },
  ];

  const hasFilters = reasonFilter !== 'all' || awaitingOnly;

  return (
    <main className="mx-auto max-w-6xl px-4 py-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-h1 font-bold text-charcoal">Returns</h1>
          <p className="mt-1 text-body text-stone">
            Whole-pack, partial-pack, and loose-weight returns captured from shops, kept separate
            from sellable inventory.
          </p>
        </div>
        <Link
          href="/admin/returns/claims"
          className="inline-flex h-9 items-center rounded-control bg-brand px-4 text-body font-semibold text-white hover:bg-brand-deep"
        >
          Supplier claims
        </Link>
      </div>

      {loadError ? (
        <p
          role="alert"
          className="mt-4 rounded-card bg-alarm/10 p-4 text-body font-semibold text-alarm"
        >
          {loadError}
        </p>
      ) : null}

      <div className="mt-6 flex flex-wrap items-center gap-2">
        {(['all', ...RETURN_REASONS] as const).map((key) => {
          const active = reasonFilter === key;
          return (
            <button
              key={key}
              type="button"
              aria-pressed={active}
              onClick={() => applyReason(key)}
              className={[
                'h-9 rounded-control border px-3 text-body font-semibold transition-colors',
                active
                  ? 'border-charcoal bg-charcoal text-white'
                  : 'border-sand bg-white text-charcoal hover:bg-cream',
              ].join(' ')}
            >
              {key === 'all' ? 'All reasons' : REASON_LABELS[key]}
            </button>
          );
        })}

        <button
          type="button"
          aria-pressed={awaitingOnly}
          onClick={toggleAwaiting}
          className={[
            'h-9 rounded-control border px-3 text-body font-semibold transition-colors',
            awaitingOnly
              ? 'border-brand bg-brand/10 text-brand-deep'
              : 'border-sand bg-white text-charcoal hover:bg-cream',
          ].join(' ')}
        >
          Awaiting claim only
        </button>
      </div>

      <div className="mt-6">
        {!loading && data.total === 0 && !hasFilters ? (
          <EmptyState
            title="No returns recorded yet"
            description="When the worker captures whole or partial returns on the POS, they sync here automatically with photo evidence."
          />
        ) : !loading && data.items.length === 0 && hasFilters ? (
          <EmptyState
            title="No returns match these filters"
            description="Clear your filters to see all recorded shop returns."
            action={
              <Button variant="secondary" onClick={clearFilters}>
                Clear filters
              </Button>
            }
          />
        ) : (
          <DataTable
            caption="Recorded shop returns"
            columns={columns}
            rows={data.items}
            getRowKey={(r) => r.id}
            loading={loading}
            pagination={{
              page: data.page,
              pageSize: data.pageSize,
              totalRows: data.total,
              onPageChange: (nextPage) => void fetchReturns(nextPage, reasonFilter, awaitingOnly),
            }}
          />
        )}
      </div>

      <Modal
        open={photoModalRow !== null}
        onOpenChange={(open) => {
          if (!open) setPhotoModalRow(null);
        }}
        title={photoModalRow ? `Evidence photo · ${photoModalRow.productName}` : 'Evidence photo'}
        description={
          photoModalRow
            ? `${photoModalRow.shopName} · Van capture: ${formatDateTime(photoModalRow.returnedAt)}`
            : undefined
        }
        footer={
          <Button variant="secondary" onClick={() => setPhotoModalRow(null)}>
            Close
          </Button>
        }
      >
        {photoModalRow?.photoUrl ? (
          <div className="flex flex-col gap-3">
            <img
              src={photoModalRow.photoUrl}
              alt={`Return evidence for ${photoModalRow.productName}`}
              className="max-h-96 w-full rounded-card bg-cream object-contain"
            />
            {photoModalRow.photoSha256 ? (
              <p className="break-all text-caption text-stone">
                Verified SHA-256: <code className="font-mono">{photoModalRow.photoSha256}</code>
              </p>
            ) : null}
          </div>
        ) : null}
      </Modal>
    </main>
  );
}
