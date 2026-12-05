import type { Metadata } from 'next';
import { z } from 'zod';
import { WebProductSchema } from '@jogylink/shared';
import { publicGet } from '../../../lib/public-api';
import { CartView } from './cart-view';

// Rendered per request (it needs the live API); the product list itself is reused for 60 s.
export const dynamic = 'force-dynamic';

export const metadata: Metadata = { title: 'Your cart · Jogy Products' };

/** W4 — Cart. Prices are read fresh from the server, never from what the browser stored. */
export default async function CartPage() {
  const result = await publicGet('/shop/products', z.array(WebProductSchema).parse, {
    revalidateSeconds: 60,
  });
  return (
    <main className="mx-auto max-w-3xl px-4 py-8">
      <h1 className="text-h1 font-bold text-charcoal">Your cart</h1>
      <CartView products={result.kind === 'ok' ? result.data : []} />
    </main>
  );
}
