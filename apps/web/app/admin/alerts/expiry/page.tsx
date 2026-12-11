import { StockAlertListResponseSchema, expiryToday } from '@jogylink/shared';
import type { ReactElement } from 'react';
import { apiGet, apiPost } from '../../../../lib/server-api';
import { requireUser } from '../../../../lib/session';
import { ExpiryAlertsView } from './expiry-alerts-view';

export const metadata = { title: 'Expiry alerts · JogyLink' };

export default async function ExpiryAlertsPage(): Promise<ReactElement | null> {
  const user = await requireUser();
  if (user.role !== 'owner') return null;

  // Alerts are otherwise raised only at 00:05. Opening the page runs that same job so the
  // list is filled the first time the owner looks, not the next night.
  await apiPost('/stock-alerts/recalculate');
  const alerts = await apiGet('/stock-alerts?type=expiry&status=open&pageSize=100', (value) =>
    StockAlertListResponseSchema.parse(value),
  );

  return (
    <ExpiryAlertsView initialAlerts={alerts.items} total={alerts.total} today={expiryToday()} />
  );
}
