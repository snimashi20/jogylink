import type { Metadata } from 'next';
import Link from 'next/link';
import {
  CustomerProblemListSchema,
  PAYHERE_PAYABLE_FROM,
  TrackingTokenSchema,
  WebOrderFeedbackStateSchema,
  WebOrderTrackResponseSchema,
} from '@jogylink/shared';
import { publicGet } from '../../../../lib/public-api';
import { shopContact } from '../../../../lib/shop-contact';
import { FeedbackForm } from './feedback-form';
import { ReportProblem } from './report-problem';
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

  // M8 CRM: a delivered order can be rated once. If this fails, the order still shows.
  const feedback =
    valid.success && result.kind === 'ok' && result.data.status === 'delivered'
      ? await publicGet(
          `/web-orders/feedback?token=${encodeURIComponent(valid.data)}`,
          WebOrderFeedbackStateSchema.parse,
        ).catch(() => null)
      : null;

  // M8: a delivered order shows how to report a problem, and where a reported one stands.
  const problems =
    valid.success && result.kind === 'ok' && result.data.status === 'delivered'
      ? await publicGet(
          `/web-orders/track/problems?token=${encodeURIComponent(valid.data)}`,
          CustomerProblemListSchema.parse,
        ).catch(() => null)
      : null;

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
          {/*
            M6 — a card order whose payment has not arrived can be paid from here. A cancelled
            attempt and a declined card both land on `failed`, and both are ordinary things a
            customer gets right on the second try, so this is the way back in rather than a dead
            end. PAYHERE_PAYABLE_FROM is the same list the API checks before it builds a form.
          */}
          {result.data.paymentMethod === 'card' &&
          (PAYHERE_PAYABLE_FROM as readonly string[]).includes(result.data.paymentStatus) &&
          result.data.status !== 'cancelled' ? (
            <p className="mt-6 text-body">
              <Link
                href={`/checkout/pay/${token}`}
                className="font-semibold text-brand-deep underline"
                prefetch={false}
              >
                {result.data.paymentStatus === 'failed'
                  ? 'Try the card payment again'
                  : 'Pay now by card'}
              </Link>
            </p>
          ) : null}
          {valid.success && feedback?.kind === 'ok' ? (
            <FeedbackForm
              token={valid.data}
              canGiveFeedback={feedback.data.canGiveFeedback}
              feedback={feedback.data.feedback}
            />
          ) : null}
          {result.data.status === 'delivered' ? (
            <ReportProblem
              orderNumber={result.data.orderNumber}
              problems={problems?.kind === 'ok' ? problems.data : []}
              contact={shopContact()}
            />
          ) : null}
        </>
      )}
    </main>
  );
}
