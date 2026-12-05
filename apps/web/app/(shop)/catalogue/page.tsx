import type { Metadata } from 'next';
import { z } from 'zod';
import { WebProductSchema } from '@jogylink/shared';
import { publicGet } from '../../../lib/public-api';
import { CatalogueGrid } from './catalogue-grid';

// Rendered per request (it needs the live API); the product list itself is reused for 60 s.
export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Traditional Sri Lankan sweets · Jogy Products',
  description: 'Order Jogy Products traditional sweets online, delivered by courier.',
};

/** W2 — Catalogue. Retail prices only; the wholesale price is never sent to this page. */
export default async function CataloguePage() {
  const result = await publicGet('/shop/products', z.array(WebProductSchema).parse, {
    revalidateSeconds: 60,
  });
  const products = result.kind === 'ok' ? result.data : [];

  return (
    <main className="mx-auto max-w-6xl px-4 py-8">
      <h1 className="text-h1 font-bold text-charcoal">Our products</h1>
      <p className="mt-1 text-body text-stone">
        Prices include the product only. Delivery is added at checkout.
      </p>
      {products.length === 0 ? (
        <p className="mt-8 text-body text-stone">
          No products are available online right now. Please check back soon.
        </p>
      ) : (
        <CatalogueGrid products={products} />
      )}
    </main>
  );
}
