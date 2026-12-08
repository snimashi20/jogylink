import {
  ProductSchema,
  ProductSupplierListResponseSchema,
  SupplierPriceHistoryResponseSchema,
  SupplierResponseSchema,
} from '@jogylink/shared';
import type { ReactElement } from 'react';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { apiGet, apiGetOrNull } from '../../../../lib/server-api';
import { requireUser } from '../../../../lib/session';
import { SupplierDetailView } from './supplier-detail-view';

export const metadata = { title: 'Supplier detail · JogyLink' };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A5 detail — supplier profile, quality rating, agreed product terms, and price history. */
export default async function SupplierDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<ReactElement | null> {
  const user = await requireUser();
  if (user.role !== 'owner') return null;

  const { id } = await params;
  if (!UUID.test(id)) notFound();

  const supplier = await apiGetOrNull(`/suppliers/${id}`, (value) =>
    SupplierResponseSchema.parse(value),
  );
  if (!supplier) notFound();

  const [priceHistory, productLinks, products] = await Promise.all([
    apiGet(`/suppliers/${id}/price-history`, (value) =>
      SupplierPriceHistoryResponseSchema.parse(value),
    ),
    apiGet(`/product-suppliers?supplierId=${id}&page=1&pageSize=100`, (value) =>
      ProductSupplierListResponseSchema.parse(value),
    ),
    apiGet('/products', (value) => z.array(ProductSchema).parse(value)),
  ]);

  return (
    <SupplierDetailView
      initialSupplier={supplier}
      priceHistory={priceHistory}
      initialLinks={productLinks}
      products={products}
    />
  );
}
