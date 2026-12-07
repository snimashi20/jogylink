import type { ReactElement } from 'react';
import Link from 'next/link';
import { PayHereCheckoutFormSchema } from '@jogylink/shared';
import { publicPost } from '../../../../../lib/public-api';
import { PayHereHandoff } from './payhere-handoff';

export const metadata = { title: 'Paying by card · Jogy Foods' };

/**
 * The hand-off to PayHere (M6).
 *
 * The form fields — including the `hash` that covers the amount — are built by the API, because
 * the hash is keyed by the merchant secret and that secret must never reach a browser. This page
 * asks for them from the server and renders them as a form that posts straight to PayHere.
 *
 * The order already exists by the time anybody gets here. That is deliberate: if the payment
 * fails, is cancelled, or the customer closes the tab on PayHere's page, there is still an order
 * to pay for on a second attempt, and the owner can see it waiting.
 */
export default async function PayPage({
  params,
}: {
  params: Promise<{ token: string }>;
}): Promise<ReactElement> {
  const { token } = await params;
  const result = await publicPost('/payments/payhere/checkout', { token });

  if (!result.ok) {
    const message =
      typeof (result.body as { message?: unknown } | null)?.message === 'string'
        ? (result.body as { message: string }).message
        : null;
    return <CannotPay token={token} status={result.status} message={message} />;
  }

  const checkout = PayHereCheckoutFormSchema.parse(result.body);
  const sandbox = checkout.actionUrl.includes('sandbox');

  return (
    <main className="mx-auto max-w-xl px-4 py-10">
      <h1 className="text-h1 font-bold text-charcoal">Taking you to PayHere</h1>
      <p className="mt-2 text-body text-charcoal">
        Order <strong>{checkout.fields.order_id}</strong> ·{' '}
        <strong>
          Rs{' '}
          {Number(checkout.fields.amount).toLocaleString('en-US', {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
          })}
        </strong>
      </p>
      <p className="mt-2 text-body text-muted-foreground">
        You pay on PayHere&rsquo;s own secure page. We never see or store your card number.
      </p>
      {sandbox ? (
        <p className="mt-4 rounded-card border border-border bg-cream p-3 text-caption text-charcoal">
          This is PayHere&rsquo;s <strong>sandbox</strong>, used for testing. No real money moves.
        </p>
      ) : null}

      <PayHereHandoff actionUrl={checkout.actionUrl} fields={checkout.fields} />

      <p className="mt-6 text-caption text-muted-foreground">
        Changed your mind?{' '}
        <Link href={`/track/${token}`} className="font-semibold text-brand-deep underline">
          Go to your order
        </Link>{' '}
        — it is saved, and you can pay cash to the courier instead by telling us when we call.
      </p>
    </main>
  );
}

/**
 * The API refused to build a form. Every reason is a real state of the order rather than a fault:
 * already paid, cancelled, a cash order, or the gateway not configured yet. The customer is told
 * what is true and sent to the order, never left on a dead end.
 */
function CannotPay({
  token,
  status,
  message,
}: {
  token: string;
  status: number;
  message: string | null;
}): ReactElement {
  return (
    <main className="mx-auto max-w-xl px-4 py-10">
      <h1 className="text-h1 font-bold text-charcoal">We cannot start a card payment</h1>
      <p className="mt-2 text-body text-charcoal">
        {message ??
          (status === 404
            ? 'We could not find that order. Check the link in your confirmation message.'
            : 'Card payment is not available right now. Your order is saved and you can pay the courier on delivery.')}
      </p>
      <p className="mt-4 text-body">
        <Link href={`/track/${token}`} className="font-semibold text-brand-deep underline">
          See your order
        </Link>
      </p>
    </main>
  );
}
