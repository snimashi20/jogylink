'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Button, QuantityStepper } from '@jogylink/ui';
import { addToCart, MAX_QUANTITY } from '../../../../lib/cart';

/** W3 — quantity and Add to cart, with the same spoken confirmation as the catalogue. */
export function AddToCartPanel({ product }: { product: { id: string; name: string } }) {
  const [quantity, setQuantity] = useState(1);
  const [message, setMessage] = useState('');

  return (
    <div className="mt-6 flex flex-col gap-4">
      <QuantityStepper value={quantity} onChange={setQuantity} min={1} max={MAX_QUANTITY} />
      <Button
        size="web"
        variant="tertiary"
        fullWidth
        onClick={() => setMessage(addToCart(product, quantity))}
        aria-label={`Add ${product.name} to cart`}
      >
        Add to cart
      </Button>
      <p role="status" aria-live="polite" className="min-h-6 text-body text-foreground">
        {message}
      </p>
      {message && (
        <Link
          href="/cart"
          className="text-body font-semibold text-primary underline outline-offset-2 focus-visible:outline-2 focus-visible:outline-ring"
        >
          Go to your cart
        </Link>
      )}
    </div>
  );
}
