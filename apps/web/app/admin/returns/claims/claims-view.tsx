'use client';

import Link from 'next/link';
import { useState } from 'react';
import {
  type SupplierClaimGroup,
  type SupplierClaimGroupsOverview,
  type SupplierClaimResponse,
} from '@jogylink/shared';
import {
  Button,
  DataTable,
  EmptyState,
  FormField,
  Modal,
  type DataTableColumn,
} from '@jogylink/ui';
import { ApiError, callApi } from '../../../../lib/client-api';
import { formatRs } from '../../../../lib/format';

export interface ClaimsViewProps {
  initialOverview: SupplierClaimGroupsOverview;
  initialClaims: SupplierClaimResponse[];
}

export function ClaimsView({ initialOverview, initialClaims }: ClaimsViewProps) {
  const [groups, setGroups] = useState<SupplierClaimGroup[]>(initialOverview.groups);
  const [claims, setClaims] = useState<SupplierClaimResponse[]>(initialClaims);
  const [creatingSupplierId, setCreatingSupplierId] = useState<string | null>(null);
  const [pageError, setPageError] = useState<string | null>(null);

  const [resolvingClaim, setResolvingClaim] = useState<SupplierClaimResponse | null>(null);
  const [outcomeStatus, setOutcomeStatus] = useState<'recovered' | 'partial' | 'rejected'>(
    'recovered',
  );
  const [recoveredDraft, setRecoveredDraft] = useState('');
  const [outcomeNote, setOutcomeNote] = useState('');
  const [modalError, setModalError] = useState<string | null>(null);
  const [savingOutcome, setSavingOutcome] = useState(false);

  async function handleCreateClaim(group: SupplierClaimGroup) {
    setPageError(null);
    setCreatingSupplierId(group.supplierId);
    try {
      const triggerReason = group.triggerReasons[0] ?? 'manual';
      const created = await callApi<SupplierClaimResponse>('POST', '/returns/claims', {
        supplierId: group.supplierId,
        returnIds: group.returnIds,
        triggerReason,
      });
      setGroups((prev) => prev.filter((g) => g.supplierId !== group.supplierId));
      setClaims((prev) => [created, ...prev]);
    } catch (err) {
      setPageError(
        err instanceof ApiError && err.message
          ? err.message
          : 'Could not create the supplier claim. Refresh and try again.',
      );
    } finally {
      setCreatingSupplierId(null);
    }
  }

  function openResolveModal(claim: SupplierClaimResponse) {
    setResolvingClaim(claim);
    setOutcomeStatus('recovered');
    setRecoveredDraft(claim.totalClaimedCost.toFixed(2));
    setOutcomeNote('');
    setModalError(null);
  }

  function changeOutcomeStatus(next: 'recovered' | 'partial' | 'rejected') {
    setOutcomeStatus(next);
    setModalError(null);
    if (!resolvingClaim) return;
    if (next === 'recovered') setRecoveredDraft(resolvingClaim.totalClaimedCost.toFixed(2));
    else if (next === 'rejected') setRecoveredDraft('0.00');
  }

  async function handleResolveClaim() {
    if (!resolvingClaim) return;
    setModalError(null);

    const parsedRecovered = Number(recoveredDraft);
    if (Number.isNaN(parsedRecovered) || parsedRecovered < 0) {
      setModalError('Enter a valid non-negative rupee amount.');
      return;
    }
    if (outcomeStatus === 'partial') {
      if (parsedRecovered <= 0 || parsedRecovered >= resolvingClaim.totalClaimedCost) {
        setModalError(
          `Enter a partial amount greater than Rs 0.00 and less than ${formatRs(resolvingClaim.totalClaimedCost)}.`,
        );
        return;
      }
    }
    if (!outcomeNote.trim()) {
      setModalError('Record a short note from your phone call with the supplier.');
      return;
    }

    setSavingOutcome(true);
    try {
      const updated = await callApi<SupplierClaimResponse>(
        'PATCH',
        `/returns/claims/${resolvingClaim.id}/resolve`,
        {
          status: outcomeStatus,
          recoveredAmount:
            outcomeStatus === 'recovered'
              ? resolvingClaim.totalClaimedCost
              : outcomeStatus === 'rejected'
                ? 0
                : parsedRecovered,
          outcomeNote: outcomeNote.trim(),
        },
      );
      setClaims((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
      setResolvingClaim(null);
    } catch (err) {
      setModalError(
        err instanceof ApiError && err.message
          ? err.message
          : 'Could not save the claim outcome. Try again.',
      );
    } finally {
      setSavingOutcome(false);
    }
  }

  const parsedDraft = Number(recoveredDraft);
  const previewLoss =
    resolvingClaim && !Number.isNaN(parsedDraft)
      ? Math.max(
          0,
          resolvingClaim.totalClaimedCost -
            parsedRecoveredOrFixed(outcomeStatus, resolvingClaim.totalClaimedCost, parsedDraft),
        )
      : 0;

  const claimColumns: readonly DataTableColumn<SupplierClaimResponse>[] = [
    {
      id: 'supplier',
      header: 'Supplier',
      sortValue: (c) => c.supplierName ?? c.supplierId,
      cell: (c) => (
        <div>
          <p className="font-semibold text-charcoal">{c.supplierName ?? c.supplierId}</p>
          <p className="text-caption text-stone">{c.returnCount} returns grouped</p>
        </div>
      ),
    },
    {
      id: 'claimed',
      header: 'Claimed cost',
      sortValue: (c) => c.totalClaimedCost,
      className: 'tabular-nums',
      cell: (c) => (
        <div>
          <span>{formatRs(c.totalClaimedCost)}</span>
          {c.isCostEstimated ? <span className="ml-1 text-caption text-stone">(Est.)</span> : null}
        </div>
      ),
    },
    {
      id: 'recovered',
      header: 'Recovered',
      sortValue: (c) => c.recoveredAmount,
      className: 'tabular-nums',
      cell: (c) => (c.status === 'claimed' ? '—' : formatRs(c.recoveredAmount)),
    },
    {
      id: 'loss',
      header: 'Posted loss',
      sortValue: (c) => c.lossAmount,
      className: 'tabular-nums',
      cell: (c) =>
        c.status === 'claimed' ? (
          '—'
        ) : (
          <span className={c.lossAmount > 0 ? 'font-semibold text-alarm' : 'text-safe'}>
            {formatRs(c.lossAmount)}
          </span>
        ),
    },
    {
      id: 'status',
      header: 'Status & outcome',
      sortValue: (c) => c.status,
      cell: (c) => (
        <div>
          <span
            className={[
              'inline-block rounded-control px-2 py-0.5 text-caption font-semibold capitalize',
              c.status === 'recovered'
                ? 'bg-safe/15 text-safe'
                : c.status === 'rejected'
                  ? 'bg-alarm/15 text-alarm'
                  : c.status === 'partial'
                    ? 'bg-act/15 text-act'
                    : 'bg-watch text-charcoal',
            ].join(' ')}
          >
            {c.status}
          </span>
          {c.outcomeNote ? <p className="mt-1 text-caption text-stone">{c.outcomeNote}</p> : null}
        </div>
      ),
    },
    {
      id: 'action',
      header: 'Action',
      cell: (c) =>
        c.status === 'claimed' ? (
          <Button variant="secondary" onClick={() => openResolveModal(c)}>
            Record outcome
          </Button>
        ) : (
          <span className="text-caption text-stone">Quarantine cleared</span>
        ),
    },
  ];

  return (
    <main className="mx-auto max-w-6xl px-4 py-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-h1 font-bold text-charcoal">Supplier claims</h1>
          <p className="mt-1 text-body text-stone">
            Telephone the supplier when value or age triggers fire, then log the agreed outcome so
            unrecovered losses are posted accurately.
          </p>
        </div>
        <Link
          href="/admin/returns"
          className="inline-flex h-9 items-center rounded-control border border-charcoal bg-white px-4 text-body font-semibold text-charcoal hover:bg-cream"
        >
          Back to returns
        </Link>
      </div>

      {pageError ? (
        <p
          role="alert"
          className="mt-4 rounded-card bg-alarm/10 p-4 text-body font-semibold text-alarm"
        >
          {pageError}
        </p>
      ) : null}

      {initialOverview.unlinkedReturnCount > 0 ? (
        <div
          role="status"
          className="mt-6 rounded-card border border-watch bg-watch/20 p-4 text-body text-charcoal"
        >
          <p className="font-semibold">
            Waiting for supplier data (M2): {initialOverview.unlinkedReturnCount}{' '}
            {initialOverview.unlinkedReturnCount === 1 ? 'return' : 'returns'} (
            {formatRs(initialOverview.unlinkedClaimCost)})
          </p>
          <p className="mt-1 text-caption text-stone">
            These returns are recorded in quarantine without a supplier link yet and will group here
            once batch and supplier records are connected.
          </p>
        </div>
      ) : null}

      <section className="mt-8">
        <h2 className="text-h2 font-semibold text-charcoal">Returns awaiting supplier claim</h2>
        <div className="mt-4">
          {groups.length === 0 ? (
            <EmptyState
              compact
              headingLevel="h3"
              title="No ungrouped supplier returns"
              description="New returns linked to a supplier will group here automatically until claimed."
            />
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {groups.map((group) => (
                <article
                  key={group.supplierId}
                  className="flex flex-col justify-between gap-4 rounded-card border border-sand bg-white p-5 shadow-level-1"
                >
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-h3 font-semibold text-charcoal">{group.supplierName}</h3>
                      {group.triggered ? (
                        <span className="rounded-control bg-act px-2.5 py-0.5 text-caption font-semibold text-white">
                          Call supplier now ({group.triggerReasons.join(' & ')} trigger)
                        </span>
                      ) : (
                        <span className="rounded-control bg-cream px-2.5 py-0.5 text-caption font-semibold text-stone">
                          Accumulating
                        </span>
                      )}
                    </div>

                    <p className="mt-2 text-h2 font-bold tabular-nums text-charcoal">
                      {formatRs(group.totalClaimCost)}
                    </p>
                    <p className="text-caption text-stone">
                      {group.returnCount} {group.returnCount === 1 ? 'return' : 'returns'} · Oldest:{' '}
                      {group.oldestReturnDays} {group.oldestReturnDays === 1 ? 'day' : 'days'} ago
                    </p>

                    {group.isCostEstimated ? (
                      <p className="mt-2 rounded-control bg-watch/30 px-2.5 py-1 text-caption font-semibold text-charcoal">
                        Estimated from wholesale credit (batch purchase cost not recorded yet)
                      </p>
                    ) : null}
                  </div>

                  <div>
                    <Button
                      loading={creatingSupplierId === group.supplierId}
                      loadingLabel="Creating claim…"
                      onClick={() => void handleCreateClaim(group)}
                    >
                      Log supplier claim
                    </Button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      </section>

      <section className="mt-10">
        <h2 className="text-h2 font-semibold text-charcoal">Claim history & outcomes</h2>
        <div className="mt-4">
          {claims.length === 0 ? (
            <EmptyState
              compact
              headingLevel="h3"
              title="No supplier claims logged yet"
              description="Once you group returns and telephone a supplier, the claim and its outcome appear here."
            />
          ) : (
            <DataTable
              caption="Supplier claims"
              columns={claimColumns}
              rows={claims}
              getRowKey={(c) => c.id}
            />
          )}
        </div>
      </section>

      <Modal
        open={resolvingClaim !== null}
        onOpenChange={(open) => {
          if (!open && !savingOutcome) setResolvingClaim(null);
        }}
        title="Record supplier claim outcome"
        description={
          resolvingClaim
            ? `${resolvingClaim.supplierName ?? resolvingClaim.supplierId} · Claimed cost: ${formatRs(resolvingClaim.totalClaimedCost)}`
            : undefined
        }
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => setResolvingClaim(null)}
              {...(savingOutcome
                ? { disabled: true as const, disabledReason: 'Saving outcome…' }
                : { disabled: false as const })}
            >
              Cancel
            </Button>
            <Button loading={savingOutcome} onClick={() => void handleResolveClaim()}>
              Save outcome
            </Button>
          </>
        }
      >
        {resolvingClaim ? (
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Claim outcome">
              {(
                [
                  { id: 'recovered', label: 'Recovered in full' },
                  { id: 'partial', label: 'Partial recovery' },
                  { id: 'rejected', label: 'Rejected by supplier' },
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
                label="Recovered value (Rs)"
                required
                inputMode="decimal"
                value={recoveredDraft}
                onChange={(e) => setRecoveredDraft(e.target.value)}
                helperText={`Must be between Rs 0.01 and ${formatRs(resolvingClaim.totalClaimedCost - 0.01)}`}
              />
            ) : null}

            <div className="rounded-card bg-cream p-3 text-body text-charcoal">
              Net unrecovered loss to post:{' '}
              <span className="font-bold tabular-nums text-alarm">{formatRs(previewLoss)}</span>
            </div>

            <FormField
              label="Call outcome note"
              required
              value={outcomeNote}
              onChange={(e) => setOutcomeNote(e.target.value)}
              placeholder="e.g. Producer agreed to replace 10 packs on Friday delivery"
              error={modalError ?? undefined}
            />
          </div>
        ) : null}
      </Modal>
    </main>
  );
}

function parsedRecoveredOrFixed(
  status: 'recovered' | 'partial' | 'rejected',
  total: number,
  draft: number,
): number {
  if (status === 'recovered') return total;
  if (status === 'rejected') return 0;
  return draft;
}
