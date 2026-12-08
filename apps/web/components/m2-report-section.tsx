import type { ReactNode } from 'react';
import Link from 'next/link';
import { unstable_rethrow } from 'next/navigation';
import { SupplierPurchaseCostsReportResponseSchema } from '@jogylink/shared';
import type { DateRange } from '../lib/date-range';
import { formatRs } from '../lib/format';
import { apiGet } from '../lib/server-api';
import { WidgetCard } from './widget-card';

export async function PurchaseBySupplierSection({
  range,
}: {
  range: DateRange;
}): Promise<ReactNode> {
  const title = 'Purchase cost by supplier';
  try {
    const report = await apiGet(
      `/suppliers/analytics/purchase-costs?from=${range.from}&to=${range.to}`,
      (data) => SupplierPurchaseCostsReportResponseSchema.parse(data),
    );

    if (report.rows.length === 0) {
      return (
        <WidgetCard title={title} owner="M2" state="empty" wide>
          No supplier batch deliveries recorded between {range.from} and {range.to}.
        </WidgetCard>
      );
    }

    return (
      <WidgetCard title={title} owner="M2" wide>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-body">
            <thead>
              <tr className="bg-charcoal text-white">
                <th className="px-3 py-2 font-semibold">Supplier</th>
                <th className="px-3 py-2 font-semibold">Code</th>
                <th className="px-3 py-2 text-right font-semibold">Batches</th>
                <th className="px-3 py-2 text-right font-semibold">Held</th>
                <th className="px-3 py-2 text-right font-semibold">Units Received</th>
                <th className="px-3 py-2 text-right font-semibold">Avg Unit Cost</th>
                <th className="px-3 py-2 text-right font-semibold">Total Purchase Cost</th>
              </tr>
            </thead>
            <tbody>
              {report.rows.map((row, idx) => (
                <tr key={row.supplierId} className={idx % 2 === 0 ? 'bg-white' : 'bg-cream'}>
                  <td className="px-3 py-2 font-semibold text-charcoal">
                    <Link
                      href={`/suppliers/${row.supplierId}`}
                      className="text-brand-deep hover:underline"
                    >
                      {row.supplierName}
                    </Link>
                    {!row.isActive ? (
                      <span className="ml-2 rounded bg-sand px-1.5 py-0.5 text-caption font-normal text-stone">
                        Inactive
                      </span>
                    ) : null}
                  </td>
                  <td className="px-3 py-2 font-mono text-caption text-stone">
                    {row.supplierCode}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums text-charcoal">
                    {row.batchCount}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums text-stone">
                    {row.heldBatchCount}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums text-charcoal">
                    {row.totalUnitsReceived}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap text-charcoal">
                    {formatRs(row.avgUnitCost)}
                  </td>
                  <td className="px-3 py-2 text-right font-semibold tabular-nums whitespace-nowrap text-charcoal">
                    {formatRs(row.totalPurchaseCost)}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-sand bg-cream font-semibold text-charcoal">
                <td colSpan={2} className="px-3 py-2">
                  Total ({report.rows.length} {report.rows.length === 1 ? 'supplier' : 'suppliers'})
                </td>
                <td className="px-3 py-2 text-right tabular-nums">{report.totalBatches}</td>
                <td className="px-3 py-2 text-right tabular-nums text-stone">
                  {report.totalHeldBatches}
                </td>
                <td className="px-3 py-2 text-right tabular-nums">{report.totalUnitsReceived}</td>
                <td className="px-3 py-2 text-right text-stone">—</td>
                <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">
                  {formatRs(report.totalPurchaseCost)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </WidgetCard>
    );
  } catch (err) {
    unstable_rethrow(err);
    return (
      <WidgetCard title={title} owner="M2" state="error" wide>
        Could not load purchase cost by supplier report. Check that the API is running.
      </WidgetCard>
    );
  }
}
