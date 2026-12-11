import type { ReactNode } from 'react';
import Link from 'next/link';
import { unstable_rethrow } from 'next/navigation';
import {
  ReorderListResponseSchema,
  StockAlertListResponseSchema,
  type StockAlertResponse,
} from '@jogylink/shared';
import { apiGet, apiPost } from '../lib/server-api';
import { BigNumber, WidgetCard } from './widget-card';

function units(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

function urgencyLine(alert: StockAlertResponse): string {
  const days = alert.details.daysRemaining;
  const when =
    typeof days === 'number'
      ? days < 0
        ? `expired ${units(Math.abs(days), 'day', 'days')} ago`
        : days === 0
          ? 'expires today'
          : `${units(days, 'day', 'days')} left`
      : 'needs a decision';
  return `Most urgent: ${alert.productName} · ${when}`;
}

/** Open expiry alerts for batches still sitting in the store or on the lorry. */
export async function ExpiringSoonWidget(): Promise<ReactNode> {
  const title = 'Expiring soon';
  try {
    await apiPost('/stock-alerts/recalculate');
    const alerts = await apiGet('/stock-alerts?type=expiry&status=open&pageSize=100', (value) =>
      StockAlertListResponseSchema.parse(value),
    );
    const link = (
      <Link
        href="/admin/alerts/expiry"
        className="mt-2 inline-block text-body font-semibold text-brand underline"
      >
        Open expiry alerts
      </Link>
    );

    if (alerts.total === 0) {
      return (
        <WidgetCard title={title} owner="M3" icon="calendar-clock" tone="act" state="empty">
          No batches are close to their expiry date.
        </WidgetCard>
      );
    }

    const first = alerts.items[0];
    return (
      <WidgetCard title={title} owner="M3" icon="calendar-clock" tone="act">
        <BigNumber
          value={String(alerts.total)}
          caption={
            first
              ? `${units(alerts.total, 'batch', 'batches')} need a decision. ${urgencyLine(first)}`
              : `${units(alerts.total, 'batch', 'batches')} need a decision.`
          }
        />
        {link}
      </WidgetCard>
    );
  } catch (err) {
    unstable_rethrow(err);
    return (
      <WidgetCard title={title} owner="M3" icon="calendar-clock" tone="act" state="error">
        Could not load expiry alerts. Refresh the page to try again.
      </WidgetCard>
    );
  }
}

/** Products whose stock has fallen to the reorder point or below. */
export async function BelowReorderWidget(): Promise<ReactNode> {
  const title = 'Below reorder level';
  try {
    const reorder = await apiGet('/reorder', (value) => ReorderListResponseSchema.parse(value));
    const lines = reorder.groups.flatMap((group) => group.lines);
    const suggested = lines.reduce((sum, line) => sum + line.suggestedQty, 0);
    const supplierCount = reorder.groups.length;

    if (lines.length === 0) {
      return (
        <WidgetCard title={title} owner="M3" icon="package-search" tone="watch" state="empty">
          Every product is above its reorder level.
        </WidgetCard>
      );
    }

    return (
      <WidgetCard title={title} owner="M3" icon="package-search" tone="watch">
        <BigNumber
          value={String(lines.length)}
          caption={`${units(suggested, 'unit', 'units')} suggested across ${units(supplierCount, 'supplier', 'suppliers')}`}
        />
        <Link
          href="/admin/purchase-orders/reorder"
          className="mt-2 inline-block text-body font-semibold text-brand underline"
        >
          See what to order
        </Link>
      </WidgetCard>
    );
  } catch (err) {
    unstable_rethrow(err);
    return (
      <WidgetCard title={title} owner="M3" icon="package-search" tone="watch" state="error">
        Could not load the reorder list. Refresh the page to try again.
      </WidgetCard>
    );
  }
}
