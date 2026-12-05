import type { Metadata } from 'next';
import { z } from 'zod';
import { WebProductSchema } from '@jogylink/shared';
import { publicGet } from '../../../lib/public-api';
import { CheckoutForm } from './checkout-form';

// Rendered per request (it needs the live API); the product list itself is reused for 60 s.
export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Checkout · Jogy Products',
  robots: { index: false, follow: false },
};

/** W5 — Checkout. */
export default async function CheckoutPage() {
  const result = await publicGet('/shop/products', z.array(WebProductSchema).parse, {
    revalidateSeconds: 60,
  });
  return (
    <main className="mx-auto max-w-3xl px-4 py-8">
      <h1 className="text-h1 font-bold text-charcoal">Checkout</h1>
      <CheckoutForm products={result.kind === 'ok' ? result.data : []} />
    </main>
  );
}
