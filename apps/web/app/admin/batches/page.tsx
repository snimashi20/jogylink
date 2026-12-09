import {
  BatchListResponseSchema,
  ProductSchema,
  SupplierListResponseSchema,
} from '@jogylink/shared';
import type { ReactElement } from 'react';
import { z } from 'zod';
import { apiGet } from '../../../lib/server-api';
import { requireUser } from '../../../lib/session';
import { BatchesView } from './batches-view';

export const metadata = { title: 'Goods received · JogyLink' };

/** A3 — Goods received intake & batch directory. */
export default async function BatchesPage(): Promise<ReactElement | null> {
  const user = await requireUser();
  if (user.role !== 'owner') return null;

  const [batches, products, suppliers] = await Promise.all([
    apiGet('/batches?page=1&pageSize=25', (value) => BatchListResponseSchema.parse(value)),
    apiGet('/products', (value) => z.array(ProductSchema).parse(value)),
    apiGet('/suppliers?active=true&page=1&pageSize=100', (value) =>
      SupplierListResponseSchema.parse(value),
    ),
  ]);

  return <BatchesView initialBatches={batches} products={products} suppliers={suppliers.items} />;
}
