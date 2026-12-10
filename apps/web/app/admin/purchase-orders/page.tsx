import { PurchaseOrderListResponseSchema } from '@jogylink/shared';
import type { ReactElement } from 'react';
import { apiGet } from '../../../lib/server-api';
import { requireUser } from '../../../lib/session';
import { PurchaseOrdersView } from './purchase-orders-view';

export const metadata = { title: 'Purchase orders · JogyLink' };

export default async function PurchaseOrdersPage(): Promise<ReactElement | null> {
  const user = await requireUser();
  if (user.role !== 'owner') return null;

  const orders = await apiGet('/purchase-orders?page=1&pageSize=25', (value) =>
    PurchaseOrderListResponseSchema.parse(value),
  );

  return <PurchaseOrdersView initialOrders={orders} />;
}
