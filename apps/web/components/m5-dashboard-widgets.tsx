import type { ReactNode } from 'react';
import { unstable_rethrow } from 'next/navigation';
import { SalesSummaryResponseSchema } from '@jogylink/shared';
import { type DateRange, salesTitle } from '../lib/date-range';
import { formatRs } from '../lib/format';
import { apiGet } from '../lib/server-api';
import { BigNumber, WidgetCard } from './widget-card';

export async function TodaysSalesWidget({ range }: { range: DateRange }): Promise<ReactNode> {
  try {
    const summary = await apiGet(
      `/sales/analytics/summary?from=${range.from}&to=${range.to}`,
      (data) => SalesSummaryResponseSchema.parse(data),
    );

    if (summary.salesCount === 0) {
      return (
        <WidgetCard title={salesTitle(range)} owner="M5" icon="receipt" tone="brand" state="empty">
          No POS sales recorded in this period ({range.from} to {range.to}).
        </WidgetCard>
      );
    }

    return (
      <WidgetCard title={salesTitle(range)} owner="M5" icon="receipt" tone="brand">
        <BigNumber
          value={formatRs(summary.totalNetSales)}
          caption={`${summary.salesCount} ${summary.salesCount === 1 ? 'receipt' : 'receipts'} issued`}
        />
      </WidgetCard>
    );
  } catch (err) {
    unstable_rethrow(err);
    return (
      <WidgetCard title={salesTitle(range)} owner="M5" icon="receipt" tone="brand" state="error">
        Could not load sales totals. Check that the API is running.
      </WidgetCard>
    );
  }
}

export async function CashCollectedWidget({ range }: { range: DateRange }): Promise<ReactNode> {
  try {
    const summary = await apiGet(
      `/sales/analytics/summary?from=${range.from}&to=${range.to}`,
      (data) => SalesSummaryResponseSchema.parse(data),
    );

    if (summary.salesCount === 0) {
      return (
        <WidgetCard title="Cash collected" owner="M5" icon="coins" tone="safe" state="empty">
          No cash collected in this period ({range.from} to {range.to}).
        </WidgetCard>
      );
    }

    return (
      <WidgetCard title="Cash collected" owner="M5" icon="coins" tone="safe">
        <BigNumber
          value={formatRs(summary.totalCashCollected)}
          caption={`Credit issued: ${formatRs(summary.totalCreditIssued)}`}
        />
      </WidgetCard>
    );
  } catch (err) {
    unstable_rethrow(err);
    return (
      <WidgetCard title="Cash collected" owner="M5" icon="coins" tone="safe" state="error">
        Could not load cash collection figures.
      </WidgetCard>
    );
  }
}
