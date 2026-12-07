import { z } from 'zod';
import type { DateRange } from '../lib/date-range';
import { formatRs } from '../lib/format';
import { apiGet } from '../lib/server-api';
import { BigNumber, WidgetCard } from './widget-card';

const ReturnsDashboardSummarySchema = z.object({
  awaitingClaimCount: z.number().int().nonnegative(),
  awaitingClaimValue: z.number().nonnegative(),
  quarantineCount: z.number().int().nonnegative(),
  quarantineValue: z.number().nonnegative(),
  hasEstimatedCosts: z.boolean(),
});

const UnrecoveredClaimsReportSchema = z.object({
  rows: z.array(
    z.object({
      supplierId: z.string(),
      supplierName: z.string(),
      resolvedClaimsCount: z.number().int().positive(),
      totalClaimedCost: z.number().nonnegative(),
      totalRecovered: z.number().nonnegative(),
      totalLoss: z.number().nonnegative(),
      hasEstimatedCosts: z.boolean(),
    }),
  ),
  totalClaimedCost: z.number().nonnegative(),
  totalRecovered: z.number().nonnegative(),
  totalLoss: z.number().nonnegative(),
});

function isNextRedirect(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'digest' in err &&
    typeof (err as { digest?: unknown }).digest === 'string' &&
    (err as { digest: string }).digest.startsWith('NEXT_REDIRECT')
  );
}

export async function ReturnsAwaitingClaimWidget() {
  const title = 'Returns awaiting claim';
  try {
    const summary = await apiGet('/returns/summary', (v) => ReturnsDashboardSummarySchema.parse(v));
    if (summary.awaitingClaimCount === 0) {
      return (
        <WidgetCard title={title} owner="M7" state="empty">
          No returns are waiting to be claimed from suppliers.
        </WidgetCard>
      );
    }
    return (
      <WidgetCard title={title} owner="M7">
        <BigNumber
          value={String(summary.awaitingClaimCount)}
          caption={`${formatRs(summary.awaitingClaimValue)} claimable${summary.hasEstimatedCosts ? ' (est.)' : ''}`}
        />
      </WidgetCard>
    );
  } catch (err) {
    if (isNextRedirect(err)) throw err;
    return (
      <WidgetCard title={title} owner="M7" state="error">
        Could not load returns awaiting claim. Refresh the page to try again.
      </WidgetCard>
    );
  }
}

export async function QuarantineValueWidget() {
  const title = 'Value in quarantine';
  try {
    const summary = await apiGet('/returns/summary', (v) => ReturnsDashboardSummarySchema.parse(v));
    if (summary.quarantineCount === 0) {
      return (
        <WidgetCard title={title} owner="M7" state="empty">
          Quarantine shelf and van crate are clear.
        </WidgetCard>
      );
    }
    return (
      <WidgetCard title={title} owner="M7">
        <BigNumber
          value={formatRs(summary.quarantineValue)}
          caption={`${summary.quarantineCount} ${summary.quarantineCount === 1 ? 'item' : 'items'} isolated from sellable stock${summary.hasEstimatedCosts ? ' (est.)' : ''}`}
        />
      </WidgetCard>
    );
  } catch (err) {
    if (isNextRedirect(err)) throw err;
    return (
      <WidgetCard title={title} owner="M7" state="error">
        Could not load quarantine value. Refresh the page to try again.
      </WidgetCard>
    );
  }
}

export async function UnrecoveredClaimsSection({ range }: { range: DateRange }) {
  const title = 'Loss from unrecovered claims';
  try {
    const fromIso = `${range.from}T00:00:00.000Z`;
    const toIso = `${range.to}T23:59:59.999Z`;
    const report = await apiGet(
      `/returns/reports/unrecovered-losses?from=${encodeURIComponent(fromIso)}&to=${encodeURIComponent(toIso)}`,
      (v) => UnrecoveredClaimsReportSchema.parse(v),
    );

    if (report.rows.length === 0) {
      return (
        <WidgetCard title={title} owner="M7" state="empty" wide>
          No supplier claims were resolved during this date range.
        </WidgetCard>
      );
    }

    return (
      <WidgetCard title={title} owner="M7" wide>
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap gap-8">
            <div>
              <p className="text-caption text-stone">Total claimed cost</p>
              <p className="text-h2 font-bold tabular-nums text-charcoal">
                {formatRs(report.totalClaimedCost)}
              </p>
            </div>
            <div>
              <p className="text-caption text-stone">Recovered from suppliers</p>
              <p className="text-h2 font-bold tabular-nums text-safe">
                {formatRs(report.totalRecovered)}
              </p>
            </div>
            <div>
              <p className="text-caption text-stone">Net unrecovered loss</p>
              <p className="text-h2 font-bold tabular-nums text-alarm">
                {formatRs(report.totalLoss)}
              </p>
            </div>
          </div>

          <div className="overflow-x-auto rounded-card border border-sand">
            <table className="min-w-full border-collapse text-left text-body">
              <thead className="bg-cream text-charcoal">
                <tr>
                  <th scope="col" className="px-4 py-2.5 font-semibold">
                    Supplier
                  </th>
                  <th scope="col" className="px-4 py-2.5 font-semibold">
                    Resolved claims
                  </th>
                  <th scope="col" className="px-4 py-2.5 font-semibold">
                    Claimed
                  </th>
                  <th scope="col" className="px-4 py-2.5 font-semibold">
                    Recovered
                  </th>
                  <th scope="col" className="px-4 py-2.5 font-semibold">
                    Net loss
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-sand">
                {report.rows.map((row) => (
                  <tr key={row.supplierId}>
                    <td className="px-4 py-2.5 font-semibold text-charcoal">
                      {row.supplierName}
                      {row.hasEstimatedCosts ? (
                        <span className="ml-1 text-caption font-normal text-stone">(Est.)</span>
                      ) : null}
                    </td>
                    <td className="px-4 py-2.5 tabular-nums text-charcoal">
                      {row.resolvedClaimsCount}
                    </td>
                    <td className="px-4 py-2.5 tabular-nums text-charcoal">
                      {formatRs(row.totalClaimedCost)}
                    </td>
                    <td className="px-4 py-2.5 tabular-nums text-safe">
                      {formatRs(row.totalRecovered)}
                    </td>
                    <td className="px-4 py-2.5 font-semibold tabular-nums text-alarm">
                      {formatRs(row.totalLoss)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </WidgetCard>
    );
  } catch (err) {
    if (isNextRedirect(err)) throw err;
    return (
      <WidgetCard title={title} owner="M7" state="error" wide>
        Could not load the unrecovered claims report. Refresh the page to try again.
      </WidgetCard>
    );
  }
}
