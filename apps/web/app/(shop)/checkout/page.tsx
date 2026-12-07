import type { Metadata } from 'next';
import { z } from 'zod';
import { WebProductSchema } from '@jogylink/shared';
import { publicGet } from '../../../lib/public-api';
import { sellableOnline } from '../../../lib/shop-products';
import { CheckoutForm } from './checkout-form';

// Rendered per request (it needs the live API). The product list is still reused for 60 s
// ONLY because publicGet passes an explicit `next: { revalidate: 60 }`: force-dynamic turns a
// fetch into no-store unless it has its own revalidate. Remove that and every visit reads the
// whole product table, with no test or build failure to warn you.
export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Checkout · Jogy Products',
  robots: { index: false, follow: false },
};

/** W5 — Checkout. */
export default async function CheckoutPage() {
  const result = await publicGet('/shop/products', z.array(WebProductSchema).parse, {
    revalidateSeconds: 60,
  }).then(sellableOnline);
  return (
    <main className="mx-auto max-w-3xl px-4 py-8">
      <h1 className="text-h1 font-bold text-foreground">Checkout</h1>
      {result.kind === 'ok' ? (
        <CheckoutForm products={result.data} />
      ) : (
        // Never "your cart is empty" here: the cart is still in the browser, only the prices failed.
        <p role="alert" className="mt-6 text-body text-foreground">
          We could not load prices just now. Your cart is saved. Please try again in a moment.
        </p>
      )}
    </main>
  );
}
