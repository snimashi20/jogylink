'use client';

import { Button } from '@jogylink/ui';

/**
 * W7's error screen. A customer arrives here from an SMS, so an API hiccup must read as a calm
 * "try again", never as a stack trace.
 */
export default function TrackError({ reset }: { error: Error; reset: () => void }) {
  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-8">
      <h1 className="text-h1 font-bold text-charcoal">Track your order</h1>
      <section className="mt-6 rounded-card border border-sand bg-white p-6">
        <h2 className="text-h3 font-semibold text-charcoal">
          We could not load your order just now
        </h2>
        <p className="mt-2 text-body text-stone">
          This is a problem on our side, not with your link. Please try again in a moment. If it
          keeps happening, call or WhatsApp us with your order number.
        </p>
        <Button className="mt-4" variant="secondary" size="web" onClick={reset}>
          Try again
        </Button>
      </section>
    </main>
  );
}
