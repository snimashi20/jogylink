import type { ReactNode } from 'react';
import { unstable_rethrow } from 'next/navigation';
import { StockLocationSplitResponseSchema } from '@jogylink/shared';
import { apiGet } from '../lib/server-api';
import { BigNumber, WidgetCard } from './widget-card';

export async function StockLocationSplitWidget(): Promise<ReactNode> {
  try {
    const summary = await apiGet('/stock/analytics/location-split', (data) =>
      StockLocationSplitResponseSchema.parse(data),
    );

    if (summary.totalUnits === 0) {
      return (
        <WidgetCard
          title="Stock: store and lorry"
          owner="M4"
          icon="truck"
          tone="info"
          state="empty"
        >
          No sellable unheld stock in the store or on the lorry.
        </WidgetCard>
      );
    }

    return (
      <WidgetCard title="Stock: store and lorry" owner="M4" icon="truck" tone="info">
        <BigNumber
          value={`${summary.totalUnits} ${summary.totalUnits === 1 ? 'unit' : 'units'}`}
          caption={`Store: ${summary.storeUnits} ${summary.storeUnits === 1 ? 'unit' : 'units'} · Lorry: ${summary.lorryUnits} ${summary.lorryUnits === 1 ? 'unit' : 'units'}`}
        />
      </WidgetCard>
    );
  } catch (err) {
    unstable_rethrow(err);
    return (
      <WidgetCard title="Stock: store and lorry" owner="M4" icon="truck" tone="info" state="error">
        Could not load the store and lorry stock totals. Check that the API is running.
      </WidgetCard>
    );
  }
}
