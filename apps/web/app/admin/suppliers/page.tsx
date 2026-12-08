import { SupplierListResponseSchema } from '@jogylink/shared';
import type { ReactElement } from 'react';
import { apiGet } from '../../../lib/server-api';
import { requireUser } from '../../../lib/session';
import { SuppliersView } from './suppliers-view';

export const metadata = { title: 'Suppliers · JogyLink' };

/** A5 — Suppliers directory: delivery terms, lead times, quality ratings and status. */
export default async function SuppliersPage(): Promise<ReactElement | null> {
  const user = await requireUser();
  if (user.role !== 'owner') return null;

  const suppliers = await apiGet('/suppliers?active=true&page=1&pageSize=25', (value) =>
    SupplierListResponseSchema.parse(value),
  );

  return <SuppliersView initialSuppliers={suppliers} />;
}
