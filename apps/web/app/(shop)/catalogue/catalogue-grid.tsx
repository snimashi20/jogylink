'use client';

import { useState } from 'react';
import type { WebProduct } from '@jogylink/shared';
import { ProductCard } from '@jogylink/ui';
import type { ShopProduct } from '../../../lib/shop-products';
import {
  addItem,
  countItems,
  MAX_LINES,
  MAX_QUANTITY,
  readCart,
  writeCart,
} from '../../../lib/cart';

export function CatalogueGrid({ products }: { products: ShopProduct[] }) {
  const [message, setMessage] = useState('');

  function add(product: WebProduct) {
    const before = readCart();
    const after = addItem(before, product.id);
    writeCart(after);
    setMessage(
      countItems(after) > countItems(before)
        ? `Added ${product.name} to your cart.`
        : before.some((i) => i.productId === product.id)
          ? `You already have the most of ${product.name} one order can take (${MAX_QUANTITY}).`
          : `Your cart is full (${MAX_LINES} different products). Go to your cart to change it.`,
    );
  }

  return (
    <>
      <p role="status" aria-live="polite" className="mt-4 min-h-6 text-body text-foreground">
        {message}
      </p>
      <ul className="mt-2 grid grid-cols-2 gap-4 lg:grid-cols-4">
        {products.map((p) => (
          <li key={p.id}>
            <ProductCard
              name={p.name}
              // Always a pack: weight products are filtered out by sellableOnline until they
              // have a unit and pack size to show.
              weight="Per pack"
              price={p.retailPrice}
              // A real photo when the shop added one, otherwise ProductCard draws the sweet.
              imageUrl={p.imageUrl}
              onAddToCart={() => add(p)}
            />
          </li>
        ))}
      </ul>
    </>
  );
}
