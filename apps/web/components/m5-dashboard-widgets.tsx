import type { ReactNode } from 'react';
import { isRedirectError } from 'next/dist/client/components/redirect-error';
import { SalesSummaryResponseSchema } from '@jogylink/shared';
import type { DateRange } from '../lib/date-range';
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
        <WidgetCard title="Today's sales" owner="M5" state="empty">
          No POS sales recorded in this period ({range.from} to {range.to}).
        </WidgetCard>
      );
    }

    return (
      <WidgetCard title="Today's sales" owner="M5">
        <BigNumber
          value={formatRs(summary.totalNetSales)}
          caption={`${summary.salesCount} ${summary.salesCount === 1 ? 'receipt' : 'receipts'} issued`}
        />
      </WidgetCard>
    );
  } catch (err) {
    if (isRedirectError(err)) throw err;
    return (
      <WidgetCard title="Today's sales" owner="M5" state="error">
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
        <WidgetCard title="Cash collected" owner="M5" state="empty">
          No cash collected in this period ({range.from} to {range.to}).
        </WidgetCard>
      );
    }

    return (
      <WidgetCard title="Cash collected" owner="M5">
        <BigNumber
          value={formatRs(summary.totalCashCollected)}
          caption={`Credit issued: ${formatRs(summary.totalCreditIssued)}`}
        />
      </WidgetCard>
    );
  } catch (err) {
    if (isRedirectError(err)) throw err;
    return (
      <WidgetCard title="Cash collected" owner="M5" state="error">
        Could not load cash collection figures.
      </WidgetCard>
    );
  }
}
