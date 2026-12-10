import type { ReactNode } from 'react';
import { unstable_rethrow } from 'next/navigation';
import { StockValueResponseSchema } from '@jogylink/shared';
import { formatRs } from '../lib/format';
import { apiGet } from '../lib/server-api';
import { BigNumber, WidgetCard } from './widget-card';

export async function StockValueWidget(): Promise<ReactNode> {
  try {
    const summary = await apiGet('/batches/analytics/stock-value', (data) =>
      StockValueResponseSchema.parse(data),
    );

    if (summary.totalSellableUnits === 0 && summary.activeBatchCount === 0) {
      return (
        <WidgetCard title="Stock value on hand" owner="M2" icon="boxes" tone="info" state="empty">
          No sellable unheld stock in the store or on the lorry.
        </WidgetCard>
      );
    }

    const unitLabel = summary.totalSellableUnits === 1 ? 'unit' : 'units';
    const batchLabel = summary.activeBatchCount === 1 ? 'batch' : 'batches';

    return (
      <WidgetCard title="Stock value on hand" owner="M2" icon="boxes" tone="info">
        <BigNumber
          value={formatRs(summary.sellableStockValue)}
          caption={`Store: ${formatRs(summary.storeStockValue)} · Lorry: ${formatRs(summary.lorryStockValue)} (${summary.totalSellableUnits} ${unitLabel} across ${summary.activeBatchCount} ${batchLabel})`}
        />
      </WidgetCard>
    );
  } catch (err) {
    unstable_rethrow(err);
    return (
      <WidgetCard title="Stock value on hand" owner="M2" icon="boxes" tone="info" state="error">
        Could not load stock value totals. Check that the API is running.
      </WidgetCard>
    );
  }
}
