'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { ClipboardList, PackageX, Phone, RotateCcw } from 'lucide-react';
import {
  RETURN_REASONS,
  type ReturnListResponse,
  type ReturnReason,
  type ReturnResponse,
  type SupplierClaimResponse,
} from '@jogylink/shared';
import { Button, EmptyState, FormField, Modal, type DataTableColumn } from '@jogylink/ui';
import { ApiError, callApi } from '../../../lib/client-api';
import { formatRs } from '../../../lib/format';
import { Avatar, PageHeader, Pill, StatTile } from '../_components/page-header';
import { RowButton } from '../_components/row-button';

const CLAIM_RESULT_LABELS: Record<ReturnResponse['claimStatus'], string> = {
  awaiting: 'Awaiting claim',
  claimed: 'On claim',
  recovered: 'Claimed in full',
  rejected: 'Not claimed',
  partial: 'Part claimed',
};

const CLAIM_TONE: Record<ReturnResponse['claimStatus'], 'gold' | 'brand' | 'safe' | 'alarm'> = {
  awaiting: 'gold',
  claimed: 'brand',
  recovered: 'safe',
  rejected: 'alarm',
  partial: 'gold',
};

interface ReturnSummary {
  awaitingClaimCount: number;
  quarantineCount: number;
}

function claimCost(row: ReturnResponse): number {
  return row.unitCostSnapshot ?? row.creditAmount;
}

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
  const [outcomeRow, setOutcomeRow] = useState<ReturnResponse | null>(null);
  const [outcomeStatus, setOutcomeStatus] = useState<'recovered' | 'partial' | 'rejected'>(
    'recovered',
  );
  const [recoveredDraft, setRecoveredDraft] = useState('');
  const [outcomeNote, setOutcomeNote] = useState('');
  const [outcomeError, setOutcomeError] = useState<string | null>(null);
  const [savingOutcome, setSavingOutcome] = useState(false);
  const [claims, setClaims] = useState<readonly SupplierClaimResponse[]>([]);
  const [summary, setSummary] = useState<ReturnSummary | null>(null);

  const pageSize = data.pageSize;
  const claimsById = useMemo(() => {
    const byId = new Map<string, SupplierClaimResponse>();
    for (const claim of claims) byId.set(claim.id, claim);
    return byId;
  }, [claims]);

  /** The rupees the supplier actually paid for this one return, once a result is saved. */
  function savedRecovered(row: ReturnResponse): number | null {
    if (!row.claimId) return null;
    const claim = claimsById.get(row.claimId);
    if (!claim || claim.status === 'claimed' || claim.returnCount !== 1) return null;
    return claim.recoveredAmount;
  }

  async function loadSummary() {
    try {
      const value = await callApi<Partial<ReturnSummary>>('GET', '/returns/summary');
      if (
        value &&
        typeof value.awaitingClaimCount === 'number' &&
        typeof value.quarantineCount === 'number'
      ) {
        setSummary({
          awaitingClaimCount: value.awaitingClaimCount,
          quarantineCount: value.quarantineCount,
        });
      }
    } catch {
      // The tiles fall back to the rows already on screen.
    }
  }

  async function loadClaims() {
    try {
      const rows = await callApi<SupplierClaimResponse[]>('GET', '/returns/claims');
      setClaims(Array.isArray(rows) ? rows : []);
    } catch {
      // The return list still shows. The saved part amount appears on the next successful load.
    }
  }

  async function fetchReturns(
    nextPage: number,
    nextReason: 'all' | ReturnReason,
    nextAwaitingOnly: boolean,
    silent = false,
  ) {
    if (!silent) setLoading(true);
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

  useEffect(() => {
    function refresh() {
      void fetchReturns(data.page, reasonFilter, awaitingOnly, true);
      void loadClaims();
      void loadSummary();
    }
    refresh();
    const timer = setInterval(refresh, 4000);
    window.addEventListener('focus', refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', refresh);
    };
  }, [awaitingOnly, data.page, pageSize, reasonFilter]);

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

  function openOutcome(row: ReturnResponse) {
    const initial =
      row.claimStatus === 'rejected' || row.claimStatus === 'partial' || row.claimStatus === 'recovered'
        ? row.claimStatus
        : 'recovered';
    const saved = savedRecovered(row);
    setOutcomeRow(row);
    setOutcomeStatus(initial);
    setRecoveredDraft(
      initial === 'rejected'
        ? '0.00'
        : initial === 'partial' && saved != null
          ? saved.toFixed(2)
          : claimCost(row).toFixed(2),
    );
    setOutcomeNote('');
    setOutcomeError(null);
  }

  function changeOutcomeStatus(next: 'recovered' | 'partial' | 'rejected') {
    setOutcomeStatus(next);
    setOutcomeError(null);
    if (!outcomeRow) return;
    if (next === 'recovered') setRecoveredDraft(claimCost(outcomeRow).toFixed(2));
    else if (next === 'rejected') setRecoveredDraft('0.00');
    else if (next === 'partial') {
      const saved = savedRecovered(outcomeRow);
      const total = claimCost(outcomeRow);
      if (saved != null && saved > 0 && saved < total) setRecoveredDraft(saved.toFixed(2));
    }
  }

  async function saveOutcome() {
    if (!outcomeRow) return;
    const total = claimCost(outcomeRow);
    const parsedRecovered = Number(recoveredDraft);
    if (Number.isNaN(parsedRecovered) || parsedRecovered < 0) {
      setOutcomeError('Enter a valid rupee amount.');
      return;
    }
    if (outcomeStatus === 'partial' && (parsedRecovered <= 0 || parsedRecovered >= total)) {
      setOutcomeError(
        `Enter a part greater than Rs 0.00 and less than ${formatRs(total)}.`,
      );
      return;
    }
    if (!outcomeNote.trim()) {
      setOutcomeError('Write a short note about what the supplier said.');
      return;
    }

    setSavingOutcome(true);
    setOutcomeError(null);
    try {
      await callApi('PATCH', `/returns/${outcomeRow.id}/outcome`, {
        status: outcomeStatus,
        recoveredAmount:
          outcomeStatus === 'recovered' ? total : outcomeStatus === 'rejected' ? 0 : parsedRecovered,
        outcomeNote: outcomeNote.trim(),
      });
      setOutcomeRow(null);
      await Promise.all([
        fetchReturns(data.page, reasonFilter, awaitingOnly, true),
        loadClaims(),
      ]);
    } catch (err) {
      setOutcomeError(
        err instanceof ApiError && err.message
          ? err.message
          : 'Could not save the claim result. Try again.',
      );
    } finally {
      setSavingOutcome(false);
    }
  }

  const columns: readonly DataTableColumn<ReturnResponse>[] = [
    {
      id: 'item',
      header: 'Shop & product',
      cell: (r) => (
        <div className="flex items-center gap-3">
          <Avatar name={r.shopName} />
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
        </div>
      ),
    },
    {
      id: 'reason',
      header: 'Reason',
      cell: (r) => (
        <div>
          <Pill tone="muted">{REASON_LABELS[r.reason]}</Pill>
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
      header: 'Claim result',
      cell: (r) => {
        const decided =
          r.claimStatus === 'recovered' ||
          r.claimStatus === 'rejected' ||
          r.claimStatus === 'partial';
        return (
          <div className="flex flex-col items-end gap-2">
            <div className="flex flex-wrap justify-end gap-2">
              <Pill tone={CLAIM_TONE[r.claimStatus]}>{CLAIM_RESULT_LABELS[r.claimStatus]}</Pill>
              {r.quarantineActive ? <Pill tone="alarm">In quarantine</Pill> : null}
            </div>
            {r.claimStatus === 'partial' && savedRecovered(r) != null ? (
              <span className="text-caption font-semibold text-charcoal">
                Got {formatRs(savedRecovered(r) ?? 0)} of {formatRs(claimCost(r))}
              </span>
            ) : null}
            <div className="flex flex-wrap justify-end gap-2">
              <RowButton onClick={() => openOutcome(r)}>
                {decided ? 'Change result' : 'Set result'}
              </RowButton>
              {r.photoUrl ? (
                <RowButton onClick={() => setPhotoModalRow(r)}>View photo</RowButton>
              ) : (
                <span className="text-caption text-stone">Photo pending sync</span>
              )}
            </div>
          </div>
        );
      },
    },
  ];

  const hasFilters = reasonFilter !== 'all' || awaitingOnly;
  const awaitingCount =
    summary?.awaitingClaimCount ??
    data.items.filter((row) => row.claimStatus === 'awaiting').length;
  const quarantineCount =
    summary?.quarantineCount ?? data.items.filter((row) => row.quarantineActive).length;
  const firstRow = data.total === 0 ? 0 : (data.page - 1) * data.pageSize + 1;
  const lastRow = Math.min(data.page * data.pageSize, data.total);

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-8">
      <PageHeader
        eyebrow="Inventory"
        title="Returns"
        description="Shops hand goods back on the van. The shop is credited at once. The supplier claim is settled here, after the call."
        action={
          <Link
            href="/admin/returns/claims"
            className="inline-flex h-9 items-center gap-1.5 rounded-control bg-gold px-3 text-body font-semibold text-charcoal shadow-level-2 hover:brightness-95"
          >
            <ClipboardList aria-hidden className="size-4" /> Supplier claims
          </Link>
        }
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <StatTile
          icon={<RotateCcw />}
          label="Recorded"
          value={data.total}
          hint={hasFilters ? 'Matching these filters' : 'From the van'}
        />
        <StatTile
          icon={<Phone />}
          label="Awaiting claim"
          value={awaitingCount}
          hint={awaitingCount === 0 ? 'Nothing left to call' : 'Still to call the supplier'}
        />
        <StatTile
          icon={<PackageX />}
          label="In quarantine"
          value={quarantineCount}
          hint="Kept off the sellable shelf"
        />
      </div>

      {loadError ? (
        <p
          role="alert"
          className="rounded-control border border-alarm/30 bg-alarm/5 px-3 py-2 text-body text-alarm"
        >
          {loadError}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-2 rounded-card border border-sand bg-white p-3 shadow-level-1">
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

      {!loading && data.total === 0 && !hasFilters ? (
        <EmptyState
          title="No returns recorded yet"
          description="When the worker captures whole or partial returns on the POS, they sync here automatically with photo evidence."
        />
      ) : loading && data.items.length === 0 ? (
        <p className="rounded-card border border-sand bg-white p-8 text-center text-body text-stone">
          Loading returns…
        </p>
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
        <div className="overflow-x-auto rounded-card border border-sand bg-white shadow-level-1">
          <table className="w-full text-left text-body">
            <caption className="sr-only">Recorded shop returns</caption>
            <thead className="border-b border-sand bg-cream text-caption font-semibold tracking-wide text-stone uppercase">
              <tr>
                {columns.map((column) => (
                  <th
                    key={column.id}
                    scope="col"
                    className={`px-4 py-3 ${column.id === 'status' ? 'text-right' : ''}`}
                  >
                    {column.header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.items.map((row) => (
                <tr
                  key={row.id}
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
            aria-label="Recorded shop returns pagination"
            className="flex items-center justify-between gap-3 border-t border-sand px-4 py-3 text-caption text-stone"
          >
            <p>
              Showing {firstRow}–{lastRow} of {data.total}
            </p>
            <div className="flex gap-2">
              <Button
                variant="secondary"
                onClick={() => void fetchReturns(data.page - 1, reasonFilter, awaitingOnly)}
                {...(data.page <= 1
                  ? { disabled: true as const, disabledReason: 'Already on the first page' }
                  : { disabled: false as const })}
              >
                Previous
              </Button>
              <Button
                variant="secondary"
                onClick={() => void fetchReturns(data.page + 1, reasonFilter, awaitingOnly)}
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

      <section aria-label="What the two amounts mean" className="grid gap-4 sm:grid-cols-2">
        <div className="rounded-card border border-sand bg-white p-5 shadow-level-1">
          <p className="flex items-center gap-2 text-h3 font-semibold">
            <RotateCcw aria-hidden className="size-5 text-brand" /> Shop credit
          </p>
          <p className="mt-2 text-body text-stone">
            Credited to the shop as soon as the return reaches the office. It reduces what the shop
            owes. A rejected claim does not take this back.
          </p>
        </div>
        <div className="rounded-card border border-sand bg-white p-5 shadow-level-1">
          <p className="flex items-center gap-2 text-h3 font-semibold">
            <Phone aria-hidden className="size-5 text-brand" /> Supplier claim
          </p>
          <p className="mt-2 text-body text-stone">
            The amount to ask the supplier, at the batch purchase cost. After the call, record
            claimed in full, not claimed, or only part claimed.
          </p>
        </div>
      </section>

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

      <Modal
        open={outcomeRow !== null}
        onOpenChange={(open) => {
          if (!open && !savingOutcome) setOutcomeRow(null);
        }}
        title="Claim result"
        description={
          outcomeRow
            ? `${outcomeRow.shopName} · ${outcomeRow.productName} · Claim cost ${formatRs(claimCost(outcomeRow))}`
            : undefined
        }
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => setOutcomeRow(null)}
              {...(savingOutcome
                ? { disabled: true as const, disabledReason: 'Saving the claim result…' }
                : { disabled: false as const })}
            >
              Cancel
            </Button>
            <Button loading={savingOutcome} onClick={() => void saveOutcome()}>
              Save result
            </Button>
          </>
        }
      >
        {outcomeRow ? (
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Claim result">
              {(
                [
                  { id: 'recovered', label: 'Claimed in full' },
                  { id: 'rejected', label: 'Not claimed' },
                  { id: 'partial', label: 'Part claimed' },
                ] as const
              ).map((opt) => {
                const active = outcomeStatus === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => changeOutcomeStatus(opt.id)}
                    className={[
                      'h-9 rounded-control border px-3 text-body font-semibold',
                      active
                        ? 'border-charcoal bg-charcoal text-white'
                        : 'border-sand bg-white text-charcoal hover:bg-cream',
                    ].join(' ')}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
            {outcomeStatus === 'partial' ? (
              <FormField
                label="Amount the supplier paid (Rs)"
                required
                inputMode="decimal"
                value={recoveredDraft}
                onChange={(e) => setRecoveredDraft(e.target.value)}
                helperText={`Greater than Rs 0.00 and less than ${formatRs(claimCost(outcomeRow))}`}
              />
            ) : null}
            <FormField
              label="Note"
              required
              value={outcomeNote}
              onChange={(e) => setOutcomeNote(e.target.value)}
              placeholder="What the supplier agreed"
              error={outcomeError ?? undefined}
            />
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
