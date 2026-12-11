'use client';

import { useMemo, useState, type ReactElement } from 'react';
import Link from 'next/link';
import { TriangleAlert, Wallet } from 'lucide-react';
import type { AgeingReportResponse, AgeingReportRow } from '@jogylink/shared';
import { DataTable, FormField } from '@jogylink/ui';
import type { DataTableColumn } from '@jogylink/ui';
import { SideNavigation } from '../../../components/side-navigation';
import { formatRs } from '../../../lib/format';
import {
  BUCKET_COLUMNS,
  BUCKET_ORDER,
  describeOverdue,
  formatDay,
} from '../../../lib/credit-display';

interface Props {
  report: AgeingReportResponse;
  /** Arrived from the dashboard's "see who is overdue" link. */
  overdueOnly: boolean;
}

/**
 * A9 — who owes what. The owner opens this to decide who to chase, so the table is sorted worst
 * first by the API and the overdue column is the one that stands out.
 *
 * Searching and filtering happen in the browser over the rows already fetched: the whole list is
 * one row per shop that owes something (a few hundred at most), so a round trip per keystroke
 * would be slower and would fail on a weak connection for no gain.
 */
export function CreditView({ report, overdueOnly }: Props): ReactElement {
  const [search, setSearch] = useState('');
  const [onlyOverdue, setOnlyOverdue] = useState(overdueOnly);

  const rows = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return report.shops.filter((shop) => {
      if (onlyOverdue && shop.oldestOverdueDays === null) return false;
      if (needle === '') return true;
      return shop.name.toLowerCase().includes(needle) || shop.code.toLowerCase().includes(needle);
    });
  }, [report.shops, search, onlyOverdue]);

  const overdueCount = report.shops.filter((s) => s.oldestOverdueDays !== null).length;

  const columns: DataTableColumn<AgeingReportRow>[] = [
    {
      id: 'shop',
      header: 'Shop',
      sortValue: (shop) => shop.name,
      cell: (shop) => (
        <div>
          <Link href={`/admin/credit/${shop.shopId}`} className="font-semibold text-brand-deep">
            {shop.name}
          </Link>
          <span className="block font-mono text-caption text-stone">{shop.code}</span>
        </div>
      ),
    },
    {
      id: 'outstanding',
      header: 'Outstanding',
      className: 'text-right tabular-nums',
      sortValue: (shop) => shop.outstanding,
      cell: (shop) => <span className="font-semibold">{formatRs(shop.outstanding)}</span>,
    },
    {
      id: 'overdue',
      header: 'Overdue by',
      // Nothing overdue sorts last, which is what "worst first" means on this column.
      sortValue: (shop) => shop.oldestOverdueDays ?? -1,
      cell: (shop) =>
        shop.oldestOverdueDays === null ? (
          <span className="text-stone">Within term</span>
        ) : (
          <span className="inline-flex items-center gap-1 font-semibold text-alarm">
            <TriangleAlert aria-hidden className="size-4" />
            {shop.oldestOverdueDays} {shop.oldestOverdueDays === 1 ? 'day' : 'days'}
          </span>
        ),
    },
    ...BUCKET_ORDER.map((bucket): DataTableColumn<AgeingReportRow> => ({
      id: bucket,
      header: <span className="block text-right">{BUCKET_COLUMNS[bucket]}</span>,
      className: 'text-right tabular-nums',
      sortValue: (shop) => shop.buckets[bucket],
      cell: (shop) =>
        shop.buckets[bucket] === 0 ? (
          <span className="text-stone">—</span>
        ) : (
          formatRs(shop.buckets[bucket])
        ),
    })),
  ];

  return (
    <main className="mx-auto flex max-w-7xl flex-col gap-6 px-4 py-8 md:flex-row md:gap-8">
      <SideNavigation
        label="Credit and payments"
        heading="Credit"
        items={[
          { href: '/admin/credit', label: 'Shops owing', icon: <Wallet className="size-5" /> },
        ]}
      />
      <section className="min-w-0 flex-1" aria-labelledby="credit-heading">
        <h1 id="credit-heading" className="text-h1 font-bold">
          Credit ledger
        </h1>
        <p className="mt-1 text-body text-stone">
          What each shop owes as at {formatDay(report.asOf)}. Open a statement to record a payment
          or adjust the balance. For a settled account or a shop in credit,{' '}
          <Link href="/admin/shops" className="font-semibold text-brand-deep underline">
            find the shop in the directory
          </Link>
          .
        </p>

        {/* Each tile is a labelled region so a screen reader can jump between the three totals. */}
        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <section
            aria-label="Total outstanding"
            className="rounded-card border border-sand bg-white p-5"
          >
            <p className="text-body text-stone">Total outstanding</p>
            <p className="text-display font-bold text-charcoal">
              {formatRs(report.totalOutstanding)}
            </p>
            <p className="text-caption text-stone">
              across {report.shops.length} {report.shops.length === 1 ? 'shop' : 'shops'}
            </p>
          </section>
          <section aria-label="Overdue" className="rounded-card border border-sand bg-white p-5">
            <p className="text-body text-stone">Overdue</p>
            <p className="text-display font-bold text-charcoal">
              {formatRs(
                report.totals.days_1_30 +
                  report.totals.days_31_60 +
                  report.totals.days_61_90 +
                  report.totals.days_90_plus,
              )}
            </p>
            <p className="text-caption text-stone">
              {overdueCount} {overdueCount === 1 ? 'shop is' : 'shops are'} past the due date
            </p>
          </section>
          <section
            aria-label="Over 90 days"
            className="rounded-card border border-sand bg-white p-5"
          >
            <p className="text-body text-stone">Over 90 days</p>
            <p className="text-display font-bold text-charcoal">
              {formatRs(report.totals.days_90_plus)}
            </p>
            <p className="text-caption text-stone">the debt least likely to be recovered</p>
          </section>
        </div>

        <div className="mt-6 flex flex-wrap items-end gap-4">
          <FormField
            label="Search shops"
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Name or shop code"
            className="min-w-64"
          />
          <label className="flex min-h-11 items-center gap-2 text-body font-semibold">
            <input
              type="checkbox"
              checked={onlyOverdue}
              onChange={(event) => setOnlyOverdue(event.target.checked)}
              className="size-4"
            />
            Overdue shops only
          </label>
        </div>

        {report.shops.length === 0 ? (
          <div className="mt-8 rounded-card border border-sand bg-white p-10 text-center">
            <p className="text-h2 font-semibold">Nothing is owed</p>
            <p className="mt-1 text-body text-stone">
              No shop has an outstanding balance. Credit sales appear here once the vans sync.
            </p>
          </div>
        ) : (
          <div className="mt-5">
            <DataTable
              caption="Shops with an outstanding balance, worst first"
              columns={columns}
              rows={rows}
              getRowKey={(shop) => shop.shopId}
              pageSize={25}
              emptyMessage={
                onlyOverdue
                  ? 'No overdue shop matches this search. Clear the overdue filter to see the rest.'
                  : 'No shop matches this search. Try another name or shop code.'
              }
            />
          </div>
        )}

        <p className="mt-6 text-caption text-stone">
          Payments are applied to a shop&rsquo;s oldest debt first, so the columns above show how
          long money has actually been outstanding.
        </p>
      </section>
    </main>
  );
}
