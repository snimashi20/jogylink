import { ExpiryBatchListResponseSchema, ExpirySummaryResponseSchema } from '@jogylink/shared';
import type { ReactElement } from 'react';
import { apiGet } from '../../../lib/server-api';
import { requireUser } from '../../../lib/session';
import { InventoryView } from './inventory-view';

export const metadata = { title: 'Inventory · JogyLink' };

export default async function InventoryPage(): Promise<ReactElement | null> {
  const user = await requireUser();
  if (user.role !== 'owner') return null;

  const [summary, batches] = await Promise.all([
    apiGet('/expiry/summary', (value) => ExpirySummaryResponseSchema.parse(value)),
    apiGet('/expiry/batches?page=1&pageSize=25', (value) =>
      ExpiryBatchListResponseSchema.parse(value),
    ),
  ]);

  return <InventoryView summary={summary} initialBatches={batches} />;
}
