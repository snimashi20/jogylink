'use client';

import { useState } from 'react';
import { ProductCard } from '@jogylink/ui';
import { addToCart } from '../../../lib/cart';
import { productHref, type ShopProduct } from '../../../lib/shop-products';

export function CatalogueGrid({ products }: { products: ShopProduct[] }) {
  const [message, setMessage] = useState('');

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
              // The name and the picture open the product page (W3); Add to cart stays here.
              href={productHref(p.sku)}
              onAddToCart={() => setMessage(addToCart(p))}
            />
          </li>
        ))}
      </ul>
    </>
  );
}
