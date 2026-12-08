'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ShoppingCart } from 'lucide-react';
import { useEffect, useState } from 'react';
import { CART_EVENT, countItems, readCart } from '../../lib/cart';

export function ShopHeader() {
  const pathname = usePathname();
  const [count, setCount] = useState(0);

  useEffect(() => {
    const update = () => setCount(countItems(readCart()));
    update();
    window.addEventListener(CART_EVENT, update);
    window.addEventListener('storage', update); // another tab changed the cart
    return () => {
      window.removeEventListener(CART_EVENT, update);
      window.removeEventListener('storage', update);
    };
  }, []);

  return (
    <header className="bg-primary">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-3">
        <Link
          href="/catalogue"
          className="text-h2 font-bold tracking-tight text-primary-foreground uppercase"
        >
          Jogy Products
        </Link>
        <nav aria-label="Shop" className="flex items-center gap-4 sm:gap-6">
          <Link
            href="/shop"
            aria-current={pathname === '/shop' ? 'page' : undefined}
            className="text-body font-semibold text-primary-foreground hover:underline"
          >
            Home
          </Link>
          <Link
            href="/catalogue"
            aria-current={pathname === '/catalogue' ? 'page' : undefined}
            className="text-body font-semibold text-primary-foreground hover:underline"
          >
            Products
          </Link>
          <Link
            href="/cart"
            className="inline-flex items-center gap-2 text-body font-semibold text-primary-foreground hover:underline"
          >
            <ShoppingCart className="h-5 w-5" aria-hidden="true" />
            Cart
            <span className="rounded-full bg-card px-2 text-caption font-bold text-accent-foreground tabular-nums">
              {count}
              <span className="sr-only"> {count === 1 ? 'item' : 'items'}</span>
            </span>
          </Link>
        </nav>
      </div>
    </header>
  );
}
