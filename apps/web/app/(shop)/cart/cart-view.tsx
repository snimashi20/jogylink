'use client';

import Link from 'next/link';
import { Minus, Plus, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { WEB_DELIVERY_CHARGE, type WebProduct } from '@jogylink/shared';
import { Button } from '@jogylink/ui';
import {
  MAX_QUANTITY,
  readCart,
  setQuantity,
  subtotalCents,
  writeCart,
  type CartItem,
} from '../../../lib/cart';
import { formatRs } from '../../../lib/format';

export function CartView({ products }: { products: WebProduct[] }) {
  const [items, setItems] = useState<CartItem[] | null>(null);
  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);

  useEffect(() => setItems(readCart()), []);

  if (items === null)
    return <p className="mt-6 text-body text-muted-foreground">Loading your cart…</p>;

  // A product that was switched off since it was added cannot be bought.
  const available = items.filter((i) => byId.has(i.productId));
  const removedCount = items.length - available.length;

  function change(productId: string, quantity: number) {
    const next = setQuantity(available, productId, quantity);
    writeCart(next);
    setItems(next);
  }

  if (available.length === 0) {
    return (
      <div className="mt-6 rounded-card border border-border bg-card p-6">
        <p className="text-body text-foreground">Your cart is empty.</p>
        <Link
          href="/catalogue"
          className="mt-3 inline-block font-semibold text-accent-foreground underline"
        >
          Browse our products
        </Link>
      </div>
    );
  }

  const prices = new Map(products.map((p) => [p.id, p.retailPrice]));
  const subtotal = subtotalCents(available, prices) / 100;

  return (
    <div className="mt-6 flex flex-col gap-4">
      {removedCount > 0 && (
        <p role="status" className="rounded-card border border-act bg-act/10 p-3 text-body">
          {removedCount === 1 ? 'One item is' : `${removedCount} items are`} no longer available and
          will not be ordered.
        </p>
      )}
      <ul className="flex flex-col gap-3">
        {available.map((item) => {
          const p = byId.get(item.productId)!;
          return (
            <li
              key={item.productId}
              className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-border bg-card p-4"
            >
              <div>
                <p className="text-body font-semibold text-foreground">{p.name}</p>
                <p className="text-caption text-muted-foreground tabular-nums">
                  {formatRs(p.retailPrice)} each
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  size="web"
                  variant="secondary"
                  aria-label={`One less ${p.name}`}
                  onClick={() => change(item.productId, item.quantity - 1)}
                >
                  <Minus className="h-4 w-4" aria-hidden="true" />
                </Button>
                <span className="w-10 text-center text-body font-semibold tabular-nums">
                  {item.quantity}
                  <span className="sr-only"> {p.name} in cart</span>
                </span>
                {item.quantity >= MAX_QUANTITY ? (
                  <Button
                    size="web"
                    variant="secondary"
                    aria-label={`One more ${p.name}`}
                    disabled
                    disabledReason={`You can order up to ${MAX_QUANTITY} of one product.`}
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                  </Button>
                ) : (
                  <Button
                    size="web"
                    variant="secondary"
                    aria-label={`One more ${p.name}`}
                    onClick={() => change(item.productId, item.quantity + 1)}
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                  </Button>
                )}
                <Button
                  size="web"
                  variant="text"
                  onClick={() => change(item.productId, 0)}
                  aria-label={`Remove ${p.name}`}
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                  Remove
                </Button>
              </div>
            </li>
          );
        })}
      </ul>

      <dl className="rounded-card border border-border bg-card p-4 text-body">
        <div className="flex justify-between">
          <dt>Subtotal</dt>
          <dd className="tabular-nums">{formatRs(subtotal)}</dd>
        </div>
        <div className="flex justify-between">
          <dt>Delivery (courier)</dt>
          <dd className="tabular-nums">{formatRs(WEB_DELIVERY_CHARGE)}</dd>
        </div>
        <div className="mt-2 flex justify-between border-t border-border pt-2 font-semibold">
          <dt>Total</dt>
          <dd className="tabular-nums">{formatRs(subtotal + WEB_DELIVERY_CHARGE)}</dd>
        </div>
      </dl>

      <Link
        href="/checkout"
        className="inline-flex h-12 items-center justify-center rounded-control bg-primary px-5 text-body font-semibold text-primary-foreground hover:bg-accent-foreground"
      >
        Continue to checkout
      </Link>
    </div>
  );
}
