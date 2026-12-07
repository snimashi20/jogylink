'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { forgetOrderToken, readOrderToken } from '../../../lib/order-token';

/**
 * The page a customer lands on when they come back from PayHere.
 *
 * It does not claim a payment succeeded or failed: PayHere tells the browser nothing reliable,
 * and the only trustworthy source is the signed callback our API already handled. The order page
 * reads our own database, so this screen's job is to get them there with the right expectation.
 *
 * The tracking token was kept in this tab when the order was placed (see lib/order-token.ts);
 * it is forgotten once it has been used, so a shared computer does not keep somebody's order
 * reachable from the next person's tab.
 */
export function PaymentOutcome({
  heading,
  body,
  tone,
}: {
  heading: string;
  body: string;
  tone: 'good' | 'neutral';
}) {
  const [token, setToken] = useState<string | null>(null);

  useEffect(() => {
    const stored = readOrderToken();
    setToken(stored);
    if (stored) forgetOrderToken();
  }, []);

  return (
    <main className="mx-auto max-w-xl px-4 py-10">
      <h1 className="text-h1 font-bold text-charcoal">{heading}</h1>
      <p
        className={`mt-3 rounded-card border p-4 text-body ${
          tone === 'good' ? 'border-safe bg-white' : 'border-border bg-white'
        }`}
      >
        {body}
      </p>

      {token ? (
        <p className="mt-6 text-body">
          <Link
            href={`/track/${token}`}
            className="font-semibold text-brand-deep underline"
            prefetch={false}
          >
            See your order and its payment status
          </Link>
        </p>
      ) : (
        <p className="mt-6 text-body text-muted-foreground">
          Open your order with the tracking link in your confirmation message to see its payment
          status.
        </p>
      )}

      <p className="mt-4 text-body">
        <Link href="/catalogue" className="font-semibold text-brand-deep underline">
          Keep shopping
        </Link>
      </p>
    </main>
  );
}
