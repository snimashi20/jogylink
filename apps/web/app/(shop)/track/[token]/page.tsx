import type { Metadata } from 'next';
import { TrackingTokenSchema, WebOrderTrackResponseSchema } from '@jogylink/shared';
import { publicGet } from '../../../../lib/public-api';
import { TrackedOrder } from './tracked-order';

// The link is private to the customer: keep it out of search engines.
export const metadata: Metadata = {
  title: 'Track your order · Jogy Products',
  robots: { index: false, follow: false },
};

type Props = {
  params: Promise<{ token: string }>;
  searchParams?: Promise<{ placed?: string }>;
};

/** W7 — Track My Order, opened from the link in the order SMS. No login, no customer details. */
export default async function TrackPage({ params, searchParams }: Props) {
  const { token } = await params;
  const justPlaced = (await searchParams)?.placed === '1';
  const valid = TrackingTokenSchema.safeParse(token);
  const result = valid.success
    ? await publicGet(
        `/web-orders/track?token=${encodeURIComponent(valid.data)}`,
        WebOrderTrackResponseSchema.parse,
      )
    : ({ kind: 'not-found' } as const);

  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-8">
      <h1 className="text-h1 font-bold text-foreground">Track your order</h1>

      {result.kind === 'not-found' ? (
        <section className="mt-6 rounded-card border border-border bg-card p-6">
          <h2 className="text-h3 font-semibold text-foreground">We could not find this order</h2>
          <p className="mt-2 text-body text-muted-foreground">
            Check that you opened the full link from your order SMS. If it still does not work, call
            or WhatsApp us with your order number.
          </p>
        </section>
      ) : (
        <>
          {justPlaced && result.data.status === 'new' && (
            <p
              role="status"
              className="mt-6 rounded-card border border-safe bg-safe/10 p-4 text-body text-foreground"
            >
              <strong>Thank you, your order is placed.</strong> We are also sending this tracking
              link to your phone by SMS.
            </p>
          )}
          <TrackedOrder order={result.data} />
        </>
      )}
    </main>
  );
}
