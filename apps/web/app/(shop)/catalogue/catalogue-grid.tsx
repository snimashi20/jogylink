'use client';

import { useState } from 'react';
import type { WebProduct } from '@jogylink/shared';
import { ProductCard } from '@jogylink/ui';
import { addItem, readCart, writeCart } from '../../../lib/cart';

export function CatalogueGrid({ products }: { products: WebProduct[] }) {
  const [message, setMessage] = useState('');

  function add(product: WebProduct) {
    writeCart(addItem(readCart(), product.id));
    setMessage(`Added ${product.name} to your cart.`);
  }

  return (
    <>
      <p role="status" aria-live="polite" className="mt-4 min-h-6 text-body text-charcoal">
        {message}
      </p>
      <ul className="mt-2 grid grid-cols-2 gap-4 lg:grid-cols-4">
        {products.map((p) => (
          <li key={p.id}>
            <ProductCard
              name={p.name}
              weight={p.unitType === 'weight' ? 'Sold by weight' : 'Per pack'}
              price={p.retailPrice}
              imageUrl="/product-placeholder.svg"
              imageAlt={`${p.name}: photo coming soon`}
              onAddToCart={() => add(p)}
            />
          </li>
        ))}
      </ul>
    </>
  );
}
