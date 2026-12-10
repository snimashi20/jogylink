import type { Metadata } from 'next';
import { z } from 'zod';
import { WebProductSchema } from '@jogylink/shared';
import { publicGet } from '../../../lib/public-api';
import { withPhotos } from '../../../lib/shop-images';
import { sellableOnline } from '../../../lib/shop-products';
import { CatalogueGrid } from './catalogue-grid';
import { pageMetadata } from '../../../lib/seo';

// Rendered per request (it needs the live API). The product list is still reused for 60 s
// ONLY because publicGet passes an explicit `next: { revalidate: 60 }`: force-dynamic turns a
// fetch into no-store unless it has its own revalidate. Remove that and every visit reads the
// whole product table, with no test or build failure to warn you.
export const dynamic = 'force-dynamic';

export const metadata: Metadata = pageMetadata({
  title: 'Traditional Sri Lankan sweets · Jogy Products',
  description:
    'Browse traditional Sri Lankan sweets from trusted local makers: kalu dodol, aluwa, kavum, ' +
    'athirasa and more. Order online and have them delivered by courier.',
  path: '/catalogue',
});

/** W2 — Catalogue. Retail prices only; the wholesale price is never sent to this page. */
export default async function CataloguePage() {
  const result = await publicGet('/shop/products', z.array(WebProductSchema).parse, {
    revalidateSeconds: 60,
  }).then(sellableOnline);
  const products = result.kind === 'ok' ? withPhotos(result.data) : [];

  return (
    <main className="mx-auto max-w-6xl px-4 py-8">
      <h1 className="text-h1 font-bold text-foreground">Our products</h1>
      <p className="mt-1 text-body text-muted-foreground">
        Prices include the product only. Delivery is added at checkout.
      </p>
      {products.length === 0 ? (
        <p className="mt-8 text-body text-muted-foreground">
          No products are available online right now. Please check back soon.
        </p>
      ) : (
        <CatalogueGrid products={products} />
      )}
    </main>
  );
}
