'use client';

import Link from 'next/link';
import { useState } from 'react';
import { ClipboardList, Phone, RotateCcw } from 'lucide-react';
import {
  type SupplierClaimGroup,
  type SupplierClaimGroupsOverview,
  type SupplierClaimResponse,
} from '@jogylink/shared';
import { Button, EmptyState, FormField, Modal, type DataTableColumn } from '@jogylink/ui';
import { ApiError, callApi } from '../../../../lib/client-api';
import { formatRs } from '../../../../lib/format';
import { Avatar, PageHeader, Pill, StatTile } from '../../_components/page-header';
import { RowButton } from '../../_components/row-button';

const STATUS_TONE = {
  claimed: 'gold',
  recovered: 'safe',
  partial: 'gold',
  rejected: 'alarm',
} as const;

export interface ClaimsViewProps {
  initialOverview: SupplierClaimGroupsOverview;
  initialClaims: SupplierClaimResponse[];
}

export function ClaimsView({ initialOverview, initialClaims }: ClaimsViewProps) {
  const [groups, setGroups] = useState<SupplierClaimGroup[]>(initialOverview.groups);
  const [claims, setClaims] = useState<SupplierClaimResponse[]>(initialClaims);
  const [creatingSupplierId, setCreatingSupplierId] = useState<string | null>(null);
  const [pageError, setPageError] = useState<string | null>(null);
  const [claimPage, setClaimPage] = useState(1);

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
      setClaimPage(1);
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
        <div className="flex items-center gap-3">
          <Avatar name={c.supplierName ?? 'Supplier'} />
          <div>
            <p className="font-semibold text-charcoal">{c.supplierName ?? c.supplierId}</p>
            <p className="text-caption text-stone">
              {c.returnCount} {c.returnCount === 1 ? 'return' : 'returns'} grouped
            </p>
          </div>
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
          <Pill tone={STATUS_TONE[c.status]}>
            <span className="capitalize">{c.status}</span>
          </Pill>
          {c.outcomeNote ? <p className="mt-1 text-caption text-stone">{c.outcomeNote}</p> : null}
        </div>
      ),
    },
    {
      id: 'action',
      header: 'Action',
      cell: (c) =>
        c.status === 'claimed' ? (
          <RowButton onClick={() => openResolveModal(c)}>Record outcome</RowButton>
        ) : (
          <span className="text-caption text-stone">Quarantine cleared</span>
        ),
    },
  ];

  const waitingCost = groups.reduce((sum, group) => sum + group.totalClaimCost, 0);
  const openClaims = claims.filter((claim) => claim.status === 'claimed').length;
  const pageSize = 10;
  const pageCount = Math.max(1, Math.ceil(claims.length / pageSize));
  const safePage = Math.min(claimPage, pageCount);
  const pageRows = claims.slice((safePage - 1) * pageSize, safePage * pageSize);
  const firstRow = claims.length === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const lastRow = Math.min(safePage * pageSize, claims.length);

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-8">
      <PageHeader
        eyebrow="Inventory"
        title="Supplier claims"
        description="Telephone the supplier when value or age triggers fire, then log the agreed outcome so unrecovered losses are posted accurately."
        action={
          <Link
            href="/admin/returns"
            className="inline-flex h-9 items-center gap-1.5 rounded-control bg-gold px-3 text-body font-semibold text-charcoal shadow-level-2 hover:brightness-95"
          >
            <RotateCcw aria-hidden className="size-4" /> Back to returns
          </Link>
        }
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <StatTile
          icon={<Phone />}
          label="Waiting"
          value={groups.length}
          hint={groups.length === 0 ? 'Nothing left to call' : 'Grouped by supplier'}
        />
        <StatTile
          icon={<ClipboardList />}
          label="Still to claim"
          value={formatRs(waitingCost)}
          hint="Not logged yet"
        />
        <StatTile
          icon={<RotateCcw />}
          label="Logged"
          value={claims.length}
          hint={openClaims === 0 ? 'No open calls' : `${openClaims} still to settle`}
        />
      </div>

      {pageError ? (
        <p
          role="alert"
          className="rounded-control border border-alarm/30 bg-alarm/5 px-3 py-2 text-body text-alarm"
        >
          {pageError}
        </p>
      ) : null}

      <section className="space-y-4">
        <h2 className="text-h3 font-semibold text-charcoal">Returns awaiting supplier claim</h2>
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
                    <div className="flex items-center gap-3">
                      <Avatar name={group.supplierName} />
                      <h3 className="text-h3 font-semibold text-charcoal">{group.supplierName}</h3>
                    </div>
                    {group.triggered ? (
                      <span className="rounded-full bg-alarm px-2.5 py-0.5 text-caption font-semibold text-white">
                        Call supplier now ({group.triggerReasons.join(' & ')} trigger)
                      </span>
                    ) : (
                      <span className="rounded-full bg-sand/70 px-2.5 py-0.5 text-caption font-semibold text-stone">
                        Accumulating
                      </span>
                    )}
                  </div>

                  <p className="mt-3 text-h2 font-bold text-charcoal tabular-nums">
                    {formatRs(group.totalClaimCost)}
                  </p>
                  <p className="text-caption text-stone">
                    {group.returnCount} {group.returnCount === 1 ? 'return' : 'returns'} · Oldest:{' '}
                    {group.oldestReturnDays} {group.oldestReturnDays === 1 ? 'day' : 'days'} ago
                  </p>

                  {group.isCostEstimated ? (
                    <p className="mt-2 rounded-control bg-gold/25 px-2.5 py-1 text-caption font-semibold text-charcoal">
                      Estimated from wholesale credit (batch purchase cost not recorded yet)
                    </p>
                  ) : null}
                </div>

                <div>
                  <Button
                    className="bg-gold! text-charcoal! shadow-level-2 hover:bg-gold! hover:brightness-95"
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
      </section>

      <section className="space-y-4">
        <h2 className="text-h3 font-semibold text-charcoal">Claim history & outcomes</h2>
        {claims.length === 0 ? (
          <EmptyState
            compact
            headingLevel="h3"
            title="No supplier claims logged yet"
            description="Once you group returns and telephone a supplier, the claim and its outcome appear here."
          />
        ) : (
          <div className="overflow-x-auto rounded-card border border-sand bg-white shadow-level-1">
            <table className="w-full text-left text-body">
              <caption className="sr-only">Supplier claims</caption>
              <thead className="border-b border-sand bg-cream text-caption font-semibold tracking-wide text-stone uppercase">
                <tr>
                  {claimColumns.map((column) => (
                    <th key={column.id} scope="col" className="px-4 py-3">
                      {column.header}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {pageRows.map((claim) => (
                  <tr
                    key={claim.id}
                    className="border-b border-sand transition-colors last:border-0 hover:bg-cream/60"
                  >
                    {claimColumns.map((column) => (
                      <td key={column.id} className="px-4 py-3 align-top">
                        {column.cell(claim)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            <nav
              aria-label="Supplier claims pagination"
              className="flex items-center justify-between gap-3 border-t border-sand px-4 py-3 text-caption text-stone"
            >
              <p>
                Showing {firstRow}–{lastRow} of {claims.length}
              </p>
              <div className="flex gap-2">
                <Button
                  variant="secondary"
                  onClick={() => setClaimPage(safePage - 1)}
                  {...(safePage <= 1
                    ? { disabled: true as const, disabledReason: 'Already on the first page' }
                    : { disabled: false as const })}
                >
                  Previous
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => setClaimPage(safePage + 1)}
                  {...(safePage >= pageCount
                    ? { disabled: true as const, disabledReason: 'Already on the last page' }
                    : { disabled: false as const })}
                >
                  Next
                </Button>
              </div>
            </nav>
          </div>
        )}
      </section>

      <section aria-label="How a claim is settled" className="grid gap-4 sm:grid-cols-2">
        <div className="rounded-card border border-sand bg-white p-5 shadow-level-1">
          <p className="flex items-center gap-2 text-h3 font-semibold">
            <Phone aria-hidden className="size-5 text-brand" /> Call, then log it
          </p>
          <p className="mt-2 text-body text-stone">
            Returns sit here until you phone the supplier. Log the claim once you have spoken, so
            the same goods are not raised again.
          </p>
        </div>
        <div className="rounded-card border border-sand bg-white p-5 shadow-level-1">
          <p className="flex items-center gap-2 text-h3 font-semibold">
            <ClipboardList aria-hidden className="size-5 text-brand" /> Record what they paid
          </p>
          <p className="mt-2 text-body text-stone">
            Full, part, or nothing. The difference is the loss. The shop was already credited when
            the return was taken, and that credit stays.
          </p>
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
    </div>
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
