'use client';

import { useState, type ReactElement } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, TriangleAlert } from 'lucide-react';
import type { LedgerRow, ShopLedgerResponse } from '@jogylink/shared';
import { Button, DataTable } from '@jogylink/ui';
import type { DataTableColumn } from '@jogylink/ui';
import { ApiError, callApi } from '../../../../lib/client-api';
import { formatRs } from '../../../../lib/format';
import {
  AGEING_BUCKET_LABELS,
  BUCKET_ORDER,
  describeBalance,
  describeKind,
  describeOverdue,
  formatDay,
  formatMovement,
} from '../../../../lib/credit-display';
import { PaymentForm } from './payment-form';
import { AdjustmentForm } from './adjustment-form';

/** The API returns at most this many movements per statement (ShopLedgerQuery's default). */
const STATEMENT_LIMIT = 100;

/**
 * A9 — one shop's statement.
 *
 * The balance shown is the sum of the movements below it, never a stored figure, so the owner can
 * always check the total against the history in front of them. Nothing on this screen edits or
 * deletes an entry: that is what keeps the statement worth trusting.
 */
export function ShopLedgerView({ ledger }: { ledger: ShopLedgerResponse }): ReactElement {
  const router = useRouter();
  const [paying, setPaying] = useState(false);
  const [adjusting, setAdjusting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [reminding, setReminding] = useState(false);

  /** M8: text the shop what it owes now. The API says why when it sends nothing. */
  async function sendReminder() {
    if (reminding) return;
    setReminding(true);
    try {
      const result = await callApi<{ sent: boolean; to?: string; reason?: string }>(
        'POST',
        `/shop-sms/${ledger.shopId}/balance-reminder`,
      );
      setNotice(
        result.sent ? `Balance SMS sent to ${result.to}.` : `No SMS sent. ${result.reason ?? ''}`,
      );
    } catch (err) {
      setNotice(
        err instanceof ApiError && err.status === 0
          ? err.message
          : 'The balance SMS could not be sent. Try again.',
      );
    } finally {
      setReminding(false);
    }
  }

  const columns: DataTableColumn<LedgerRow>[] = [
    {
      id: 'date',
      header: 'Date',
      cell: (row) => (
        <div>
          <span>{formatDay(row.occurredAt)}</span>
          {row.dueDate ? (
            <span className="block text-caption text-stone">due {formatDay(row.dueDate)}</span>
          ) : null}
        </div>
      ),
    },
    {
      id: 'kind',
      header: 'Movement',
      cell: (row) => (
        <div>
          <span className="font-semibold">{describeKind(row.kind)}</span>
          {row.note ? <span className="block text-caption text-stone">{row.note}</span> : null}
        </div>
      ),
    },
    {
      id: 'amount',
      header: <span className="block text-right">Amount</span>,
      className: 'text-right tabular-nums',
      cell: (row) => (
        <span className={row.amount < 0 ? 'font-semibold text-safe' : 'font-semibold'}>
          {formatMovement(row.amount)}
        </span>
      ),
    },
    {
      id: 'runningBalance',
      header: <span className="block text-right">Balance after</span>,
      className: 'text-right tabular-nums',
      cell: (row) => formatRs(row.runningBalance),
    },
  ];

  return (
    <main className="mx-auto max-w-5xl px-4 py-8">
      <Link
        href="/admin/credit"
        className="inline-flex items-center gap-1 text-body font-semibold text-brand-deep"
      >
        <ArrowLeft aria-hidden className="size-4" /> All shops owing
      </Link>

      <div className="mt-4 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-h1 font-bold">{ledger.name}</h1>
          <p className="mt-1 font-mono text-body text-stone">{ledger.code}</p>
        </div>
        <div className="flex flex-wrap gap-3">
          <Button
            variant="secondary"
            onClick={sendReminder}
            loading={reminding}
            loadingLabel="Sending…"
          >
            Send balance SMS
          </Button>
          <Button onClick={() => setPaying(true)}>Record payment</Button>
          <Button variant="secondary" onClick={() => setAdjusting(true)}>
            Adjust balance
          </Button>
        </div>
      </div>

      {ledger.overLimit ? (
        <p
          role="alert"
          className="mt-4 flex items-start gap-2 rounded-card border border-alarm bg-white p-4 text-body font-semibold text-alarm"
        >
          <TriangleAlert aria-hidden className="mt-0.5 size-5 shrink-0" />
          <span>
            This shop is over its credit limit of {formatRs(ledger.creditLimit)}. Collect a payment
            before selling on credit again, or raise the limit on the shop record.
          </span>
        </p>
      ) : null}

      {notice ? (
        <p
          role="status"
          className="mt-4 rounded-card border border-safe bg-white p-4 text-body text-charcoal"
        >
          {notice}
        </p>
      ) : null}

      <div className="mt-6 grid gap-4 sm:grid-cols-3">
        <div className="rounded-card border border-sand bg-white p-5">
          <p className="text-body text-stone">Balance</p>
          <p className="text-display font-bold text-charcoal">{describeBalance(ledger.balance)}</p>
          <p className="text-caption text-stone">credit limit {formatRs(ledger.creditLimit)}</p>
        </div>
        <div className="rounded-card border border-sand bg-white p-5">
          <p className="text-body text-stone">Oldest debt</p>
          <p className="text-h2 font-bold text-charcoal">
            {describeOverdue(ledger.oldestOverdueDays)}
          </p>
          <p className="text-caption text-stone">payments settle the oldest debt first</p>
        </div>
        <div className="rounded-card border border-sand bg-white p-5">
          <p className="text-body text-stone">How old the debt is</p>
          <dl className="mt-1 space-y-1">
            {BUCKET_ORDER.filter((bucket) => ledger.buckets[bucket] !== 0).map((bucket) => (
              <div key={bucket} className="flex justify-between gap-3 text-body">
                <dt className="text-stone">{AGEING_BUCKET_LABELS[bucket]}</dt>
                <dd className="font-semibold tabular-nums">{formatRs(ledger.buckets[bucket])}</dd>
              </div>
            ))}
            {BUCKET_ORDER.every((bucket) => ledger.buckets[bucket] === 0) ? (
              <div className="text-body text-stone">Nothing outstanding.</div>
            ) : null}
          </dl>
        </div>
      </div>

      <h2 className="mt-8 text-h2 font-bold">Statement</h2>
      <p className="mt-1 text-body text-stone">
        Newest first. Every sale, return credit, payment and adjustment that makes up the balance
        above.
      </p>

      {ledger.entries.length === 0 ? (
        <div className="mt-6 rounded-card border border-sand bg-white p-10 text-center">
          <p className="text-h2 font-semibold">Nothing recorded yet</p>
          <p className="mt-1 text-body text-stone">
            This shop has no credit sales, payments or adjustments. Movements appear here once the
            van syncs.
          </p>
        </div>
      ) : (
        <div className="mt-5">
          <DataTable
            caption={`Statement for ${ledger.name}`}
            columns={columns}
            rows={ledger.entries}
            getRowKey={(row) => row.id}
            pageSize={25}
          />
          {ledger.entries.length >= STATEMENT_LIMIT ? (
            <p className="mt-3 text-caption text-stone">
              Only the {STATEMENT_LIMIT} most recent movements are listed. The balance above counts
              every movement, including older ones.
            </p>
          ) : null}
        </div>
      )}

      {adjusting && (
        <AdjustmentForm
          key={ledger.shopId}
          ledger={ledger}
          onClose={() => setAdjusting(false)}
          onResult={(message) => {
            setNotice(message);
            setAdjusting(false);
            router.refresh();
          }}
        />
      )}
      <PaymentForm
        open={paying}
        onOpenChange={setPaying}
        shopId={ledger.shopId}
        shopName={ledger.name}
        balance={ledger.balance}
        onRecorded={(balance) => {
          setNotice(`Payment recorded. ${describeBalance(balance)}.`);
          // Re-reads the statement from the server rather than patching it here, so the running
          // balance column and the ageing buckets stay the API's figures, not a guess.
          router.refresh();
        }}
        onConflict={() => {
          // The payment the form is arguing about is already in the ledger, so the statement the
          // owner is being sent to read has to be the fresh one. The form stays open with its
          // own message; refreshing no longer disturbs it or its key.
          router.refresh();
        }}
      />
    </main>
  );
}
