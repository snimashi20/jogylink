'use client';

import { useEffect, useRef, useState } from 'react';
import { Button } from '@jogylink/ui';

/**
 * Posts the server-built form to PayHere.
 *
 * Submitted automatically, once, so the customer is not asked to press a second button for
 * something they have already chosen. The button stays visible and is the whole mechanism when
 * JavaScript is off or slow — a payment flow that only works with JavaScript would turn a
 * flaky connection into a lost sale.
 *
 * Every field is rendered exactly as the server gave it. The `hash` is only valid for these
 * values, so changing any of them here — the amount above all — would make PayHere reject the
 * payment, which is the point of building the hash on the server.
 */
export function PayHereHandoff({
  actionUrl,
  fields,
}: {
  actionUrl: string;
  fields: Record<string, string>;
}) {
  const form = useRef<HTMLFormElement>(null);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSending(true);
      form.current?.requestSubmit();
    }, 400);
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <form ref={form} method="post" action={actionUrl} className="mt-6">
      {Object.entries(fields).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <Button type="submit" size="web" fullWidth loading={sending} loadingLabel="Opening PayHere…">
        Continue to PayHere
      </Button>
      <noscript>
        <p className="mt-2 text-caption text-muted-foreground">
          Press the button above to go to PayHere&rsquo;s secure payment page.
        </p>
      </noscript>
    </form>
  );
}
