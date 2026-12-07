import { ReorderListResponseSchema, StockAlertListResponseSchema } from '@jogylink/shared';
import type { ReactElement } from 'react';
import { apiGet } from '../../../../lib/server-api';
import { requireUser } from '../../../../lib/session';
import { ReorderView } from './reorder-view';

export const metadata = { title: 'Reorder · JogyLink' };

export default async function ReorderPage(): Promise<ReactElement | null> {
  const user = await requireUser();
  if (user.role !== 'owner') return null;

  const [reorder, alerts] = await Promise.all([
    apiGet('/reorder', (value) => ReorderListResponseSchema.parse(value)),
    apiGet('/stock-alerts?type=reorder&status=open&pageSize=100', (value) =>
      StockAlertListResponseSchema.parse(value),
    ),
  ]);

  return <ReorderView data={reorder} openAlerts={alerts.items} />;
}
