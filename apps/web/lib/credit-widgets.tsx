import { cache } from 'react';
import Link from 'next/link';
import { unstable_rethrow } from 'next/navigation';
import {
  AgeingReportResponseSchema,
  CreditSummaryResponseSchema,
  type AgeingReportResponse,
  type CreditSummaryResponse,
} from '@jogylink/shared';
import { BigNumber, WidgetCard } from '../components/widget-card';
import { apiGet } from './server-api';
import { formatRs } from './format';
import { BUCKET_COLUMNS, BUCKET_ORDER, describeOverdue, formatDay } from './credit-display';

/**
 * M6's two dashboard widgets (A1) and the credit ageing section of the reports page (A12).
 *
 * Each one fetches its own numbers and catches its own failure, so a credit outage shows one
 * red card and leaves the rest of the owner's dashboard working — the rule in
 * `dashboard-widgets.tsx`.
 *
 * NOTE ON THE DATE RANGE: these three are deliberately AS OF NOW and ignore the page's range.
 * A debt is a present fact, not something that happened within a window: "outstanding credit for
 * last 7 days" has no meaning, and a figure that shrank when the owner picked a shorter range
 * would be read as debts being paid. Each card says the date it was taken.
 */

/**
 * Both widgets read the same endpoint, so the fetch is wrapped in React's `cache`: the dashboard
 * asks the API once per page render, not once per card.
 */
const creditSummary = cache((): Promise<CreditSummaryResponse> =>
  apiGet('/credit/summary', (value) => CreditSummaryResponseSchema.parse(value)),
);

/** A1 — what every shop owes added up, and how many shops that is. */
export async function OutstandingCreditWidget() {
  let summary: CreditSummaryResponse;
  try {
    summary = await creditSummary();
  } catch (error) {
    unstable_rethrow(error);
    return (
      <WidgetCard title="Outstanding credit" owner="M6" state="error">
        Outstanding credit could not be loaded. Reload the page; if it keeps failing the API may be
        down.
      </WidgetCard>
    );
  }

  if (summary.shopsOwing === 0) {
    return (
      <WidgetCard title="Outstanding credit" owner="M6" state="empty">
        No shop owes anything. Credit sales will appear here once the vans sync.
      </WidgetCard>
    );
  }

  return (
    <WidgetCard title="Outstanding credit" owner="M6">
      <BigNumber
        value={formatRs(summary.totalOutstanding)}
        caption={`owed by ${summary.shopsOwing} ${summary.shopsOwing === 1 ? 'shop' : 'shops'} · as at ${formatDay(summary.asOf)}`}
      />
      <Link
        href="/admin/credit"
        className="mt-3 inline-block text-body font-semibold text-brand-deep"
      >
        See the ledger
      </Link>
    </WidgetCard>
  );
}

/** A1 — the shops with anything past its due date, which is who the owner chases. */
export async function OverdueAccountsWidget() {
  let summary: CreditSummaryResponse;
  try {
    summary = await creditSummary();
  } catch (error) {
    unstable_rethrow(error);
    return (
      <WidgetCard title="Overdue accounts" owner="M6" state="error">
        Overdue accounts could not be loaded. Reload the page; if it keeps failing the API may be
        down.
      </WidgetCard>
    );
  }

  if (summary.overdueShops === 0) {
    return (
      <WidgetCard title="Overdue accounts" owner="M6" state="empty">
        Nothing is past its due date. Every shop is within its credit term.
      </WidgetCard>
    );
  }

  return (
    <WidgetCard title="Overdue accounts" owner="M6">
      <BigNumber
        value={String(summary.overdueShops)}
        caption={`${summary.overdueShops === 1 ? 'shop is' : 'shops are'} past the due date · as at ${formatDay(summary.asOf)}`}
      />
      <p className="mt-2 text-body text-charcoal">
        <span className="font-semibold">{formatRs(summary.overdueOutstanding)}</span> of the debt is
        overdue.
      </p>
      <Link
        href="/admin/credit?only=overdue"
        className="mt-3 inline-block text-body font-semibold text-brand-deep"
      >
        See who is overdue
      </Link>
    </WidgetCard>
  );
}

/** A12 — the ageing report: every shop that owes something, worst first. */
export async function CreditAgeingSection() {
  let report: AgeingReportResponse;
  try {
    report = await apiGet('/credit/ageing', (value) => AgeingReportResponseSchema.parse(value));
  } catch (error) {
    unstable_rethrow(error);
    return (
      <WidgetCard title="Credit ageing" owner="M6" state="error" wide>
        The ageing report could not be loaded. Reload the page; if it keeps failing the API may be
        down.
      </WidgetCard>
    );
  }

  if (report.shops.length === 0) {
    return (
      <WidgetCard title="Credit ageing" owner="M6" state="empty" wide>
        No shop owes anything, so there is nothing to age.
      </WidgetCard>
    );
  }

  return (
    <WidgetCard title="Credit ageing" owner="M6" wide>
      <p className="text-body text-stone">
        As at {formatDay(report.asOf)}, whatever date range the page is showing — a debt is owed
        now, not during a period. Payments are applied to the oldest debt first.
      </p>
      <div className="mt-4 overflow-x-auto">
        <table className="w-full border-collapse text-body">
          <caption className="sr-only">
            Credit ageing by shop, with the outstanding amount split by how overdue it is
          </caption>
          <thead>
            <tr className="border-b border-sand text-left">
              <th scope="col" className="py-2 pr-3 font-semibold">
                Shop
              </th>
              <th scope="col" className="py-2 pr-3 text-right font-semibold">
                Outstanding
              </th>
              {BUCKET_ORDER.map((bucket) => (
                <th key={bucket} scope="col" className="py-2 pr-3 text-right font-semibold">
                  {BUCKET_COLUMNS[bucket]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {report.shops.map((shop) => (
              <tr key={shop.shopId} className="border-b border-sand/60">
                <th scope="row" className="py-2 pr-3 text-left font-normal">
                  <Link
                    href={`/admin/credit/${shop.shopId}`}
                    className="font-semibold text-brand-deep"
                  >
                    {shop.name}
                  </Link>
                  <span className="block text-caption text-stone">
                    {shop.code} · {describeOverdue(shop.oldestOverdueDays)}
                  </span>
                </th>
                <td className="py-2 pr-3 text-right font-semibold tabular-nums">
                  {formatRs(shop.outstanding)}
                </td>
                {BUCKET_ORDER.map((bucket) => (
                  <td key={bucket} className="py-2 pr-3 text-right tabular-nums">
                    {cell(shop.buckets[bucket])}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-sand font-semibold">
              <th scope="row" className="py-2 pr-3 text-left">
                All shops
              </th>
              <td className="py-2 pr-3 text-right tabular-nums">
                {formatRs(report.totalOutstanding)}
              </td>
              {BUCKET_ORDER.map((bucket) => (
                <td key={bucket} className="py-2 pr-3 text-right tabular-nums">
                  {cell(report.totals[bucket])}
                </td>
              ))}
            </tr>
          </tfoot>
        </table>
      </div>
    </WidgetCard>
  );
}

/** An empty bucket reads as a dash: a column of "Rs 0.00" hides the figures that matter. */
function cell(amount: number) {
  return amount === 0 ? <span className="text-stone">—</span> : formatRs(amount);
}
