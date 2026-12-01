import type { ReactNode } from 'react';
import { isRedirectError } from 'next/dist/client/components/redirect-error';
import { ProductProfitReportResponseSchema } from '@jogylink/shared';
import type { DateRange } from '../lib/date-range';
import { formatRs } from '../lib/format';
import { apiGet } from '../lib/server-api';
import { WidgetCard } from './widget-card';

function renderMoneyCell(amount: number, strong = false): ReactNode {
  const isNegative = amount < 0;
  const formatted = isNegative ? `-${formatRs(Math.abs(amount))}` : formatRs(amount);
  return (
    <span
      className={[
        'block text-right tabular-nums whitespace-nowrap',
        strong ? 'font-semibold' : 'font-normal',
        isNegative ? 'text-alarm font-semibold' : 'text-charcoal',
      ].join(' ')}
    >
      {formatted}
    </span>
  );
}

export async function SellersAndProfitSection({ range }: { range: DateRange }): Promise<ReactNode> {
  try {
    const report = await apiGet(
      `/sales/analytics/products?from=${range.from}&to=${range.to}`,
      (data) => ProductProfitReportResponseSchema.parse(data),
    );

    if (report.rows.length === 0) {
      return (
        <WidgetCard
          title="Best and worst sellers, profit per product"
          owner="M5"
          state="empty"
          wide
        >
          No product sales recorded between {range.from} and {range.to}.
        </WidgetCard>
      );
    }

    return (
      <WidgetCard title="Best and worst sellers, profit per product" owner="M5" wide>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-body">
            <thead>
              <tr className="bg-charcoal text-white">
                <th className="px-3 py-2 font-semibold">Product</th>
                <th className="px-3 py-2 font-semibold">Batch</th>
                <th className="px-3 py-2 font-semibold">Channel</th>
                <th className="px-3 py-2 text-right font-semibold">Qty Sold</th>
                <th className="px-3 py-2 text-right font-semibold">Revenue</th>
                <th className="px-3 py-2 text-right font-semibold">Batch Cost</th>
                <th className="px-3 py-2 text-right font-semibold">Real Profit</th>
                <th className="px-3 py-2 text-right font-semibold">Margin</th>
              </tr>
            </thead>
            <tbody>
              {report.rows.map((row, idx) => (
                <tr
                  key={`${row.productId}-${row.batchCode}-${row.priceType}`}
                  className={idx % 2 === 0 ? 'bg-white' : 'bg-cream'}
                >
                  <td className="px-3 py-2 font-semibold text-charcoal">{row.productName}</td>
                  <td className="px-3 py-2 text-stone">{row.batchCode}</td>
                  <td className="px-3 py-2 capitalize text-stone">{row.priceType}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{row.unitsSold}</td>
                  <td className="px-3 py-2 text-right">{renderMoneyCell(row.revenue)}</td>
                  <td className="px-3 py-2 text-right">{renderMoneyCell(row.estimatedCost)}</td>
                  <td className="px-3 py-2 text-right">{renderMoneyCell(row.grossProfit, true)}</td>
                  <td className="px-3 py-2 text-right tabular-nums font-semibold">
                    {row.marginPercent.toFixed(1)}%
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </WidgetCard>
    );
  } catch (err) {
    if (isRedirectError(err)) throw err;
    return (
      <WidgetCard title="Best and worst sellers, profit per product" owner="M5" state="error" wide>
        Could not load product profitability report.
      </WidgetCard>
    );
  }
}
