'use client';

import { Button } from '@jogylink/ui';

/**
 * The public shop's error screen (catalogue, cart, checkout and tracking). A customer may arrive
 * from an SMS, so an API hiccup must read as a calm "try again", never as a stack trace.
 */
export default function ShopError({ reset }: { error: Error; reset: () => void }) {
  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-8">
      <h1 className="text-h1 font-bold text-foreground">Something went wrong</h1>
      <section className="mt-6 rounded-card border border-border bg-card p-6">
        <h2 className="text-h3 font-semibold text-foreground">
          We could not load this page just now
        </h2>
        <p className="mt-2 text-body text-muted-foreground">
          This is a problem on our side, not with your link or your cart. Please try again in a
          moment. If it keeps happening, call or WhatsApp us.
        </p>
        <Button className="mt-4" variant="secondary" size="web" onClick={reset}>
          Try again
        </Button>
      </section>
    </main>
  );
}
