import type { ReactNode } from 'react';
import Link from 'next/link';
import { unstable_rethrow } from 'next/navigation';
import {
  ChannelProfitReportResponseSchema,
  WebOrderSummaryResponseSchema,
  type SalesChannel,
} from '@jogylink/shared';
import type { DateRange } from '../lib/date-range';
import { formatRs } from '../lib/format';
import { apiGet } from '../lib/server-api';
import { BigNumber, WidgetCard } from './widget-card';

const WIDGET_TITLE = 'New website orders';
const REPORT_TITLE = 'Profit split by channel';

/** M8 dashboard widget (A1): website orders in the range, and how many still need confirming. */
export async function NewWebsiteOrdersWidget({ range }: { range: DateRange }): Promise<ReactNode> {
  try {
    const s = await apiGet(
      `/web-orders/analytics/summary?from=${range.from}&to=${range.to}`,
      (data) => WebOrderSummaryResponseSchema.parse(data),
    );

    const waiting =
      s.awaitingConfirmation > 0 ? (
        <Link
          href="/admin/web-orders?status=new"
          className="mt-2 inline-block text-body font-semibold text-brand underline"
        >
          {s.awaitingConfirmation} waiting to be confirmed
        </Link>
      ) : null;

    if (s.ordersInRange === 0) {
      return (
        <WidgetCard title={WIDGET_TITLE} owner="M8" icon="shopping-bag" tone="info" state="empty">
          No website orders in this period ({range.from} to {range.to}).
          {waiting ? <span className="block">{waiting}</span> : null}
        </WidgetCard>
      );
    }

    return (
      <WidgetCard title={WIDGET_TITLE} owner="M8" icon="shopping-bag" tone="info">
        <BigNumber
          value={String(s.ordersInRange)}
          caption={`${formatRs(s.valueInRange)} in sweets · ${s.codOrders} cash on delivery, ${s.cardOrders} card`}
        />
        {waiting}
      </WidgetCard>
    );
  } catch (err) {
    unstable_rethrow(err);
    return (
      <WidgetCard title={WIDGET_TITLE} owner="M8" icon="shopping-bag" tone="info" state="error">
        Could not load website orders. Check that the API is running.
      </WidgetCard>
    );
  }
}

const CHANNEL_LABEL: Record<SalesChannel, string> = {
  shops: 'Shops (lorry routes)',
  website: 'Website',
};

function money(amount: number, strong = false): ReactNode {
  const negative = amount < 0;
  return (
    <span
      className={`block whitespace-nowrap text-right tabular-nums ${strong ? 'font-semibold' : ''} ${
        negative ? 'font-semibold text-alarm' : ''
      }`}
    >
      {negative ? `-${formatRs(Math.abs(amount))}` : formatRs(amount)}
    </span>
  );
}

/** M8 report section (A12): revenue, cost and profit from shops versus the website. */
export async function ChannelProfitSection({ range }: { range: DateRange }): Promise<ReactNode> {
  try {
    const report = await apiGet(
      `/web-orders/analytics/channels?from=${range.from}&to=${range.to}`,
      (data) => ChannelProfitReportResponseSchema.parse(data),
    );

    if (report.totalRevenue === 0) {
      return (
        <WidgetCard title={REPORT_TITLE} owner="M8" state="empty" wide>
          No shop sales or website orders between {range.from} and {range.to}.
        </WidgetCard>
      );
    }

    const web = report.rows.find((r) => r.channel === 'website');
    const unknownCost = web?.linesWithoutCost ?? 0;

    return (
      <WidgetCard title={REPORT_TITLE} owner="M8" wide>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-body">
            <thead>
              <tr className="bg-charcoal text-white">
                <th className="px-3 py-2 font-semibold">Channel</th>
                <th className="px-3 py-2 text-right font-semibold">Sales / orders</th>
                <th className="px-3 py-2 text-right font-semibold">Units</th>
                <th className="px-3 py-2 text-right font-semibold">Revenue</th>
                <th className="px-3 py-2 text-right font-semibold">Share</th>
                <th className="px-3 py-2 text-right font-semibold">Cost</th>
                <th className="px-3 py-2 text-right font-semibold">Profit</th>
                <th className="px-3 py-2 text-right font-semibold">Margin</th>
              </tr>
            </thead>
            <tbody>
              {report.rows.map((r, i) => (
                <tr key={r.channel} className={i % 2 === 0 ? 'bg-white' : 'bg-cream'}>
                  <th scope="row" className="px-3 py-2 font-semibold text-charcoal">
                    {CHANNEL_LABEL[r.channel]}
                  </th>
                  <td className="px-3 py-2 text-right tabular-nums">{r.transactions}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{r.unitsSold}</td>
                  <td className="px-3 py-2">{money(r.revenue)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {r.revenueSharePercent.toFixed(1)}%
                  </td>
                  <td className="px-3 py-2">{money(r.estimatedCost)}</td>
                  <td className="px-3 py-2">{money(r.grossProfit, true)}</td>
                  <td className="px-3 py-2 text-right font-semibold tabular-nums">
                    {r.marginPercent.toFixed(1)}%
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-charcoal">
                <th scope="row" className="px-3 py-2 font-bold">
                  Total
                </th>
                <td colSpan={2} />
                <td className="px-3 py-2">{money(report.totalRevenue, true)}</td>
                <td colSpan={2} />
                <td className="px-3 py-2">{money(report.totalGrossProfit, true)}</td>
                <td />
              </tr>
            </tfoot>
          </table>
        </div>
        <p className="mt-3 text-caption text-muted-foreground">
          Shop cost is the batch cost recorded at each POS sale. Website cost is estimated from each
          product&apos;s latest purchase price. Website revenue leaves out the delivery charge,
          cancelled and returned orders, and card orders not yet paid.
        </p>
        {unknownCost > 0 ? (
          <p role="note" className="mt-2 text-caption font-semibold text-act">
            {unknownCost} website {unknownCost === 1 ? 'line has' : 'lines have'} no purchase price
            yet (no batch received), so website profit is shown higher than it really is.
          </p>
        ) : null}
      </WidgetCard>
    );
  } catch (err) {
    unstable_rethrow(err);
    return (
      <WidgetCard title={REPORT_TITLE} owner="M8" state="error" wide>
        Could not load the channel profit report.
      </WidgetCard>
    );
  }
}
