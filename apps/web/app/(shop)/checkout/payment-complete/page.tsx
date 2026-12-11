import type { ReactElement } from 'react';
import { PaymentOutcome } from '../payment-outcome';

export const metadata = { title: 'Payment received · Jogy Products' };

/**
 * Where PayHere sends the customer after a payment (`PAYHERE_RETURN_URL`).
 *
 * PayHere passes NO payment status to this page — the only trustworthy word is the
 * server-to-server callback to `/payments/payhere/notify`, which may land a second before or a
 * second after the customer does. So this page claims nothing about the money: it says the
 * payment was submitted and sends them to their order, which reads our own database.
 *
 * Saying "payment successful" here would be a guess, and it is the one guess a shop must never
 * make.
 */
export default function PaymentCompletePage(): ReactElement {
  return (
    <PaymentOutcome
      heading="Thank you — your payment has been submitted"
      body="PayHere is confirming it with your bank. Your order page shows the payment status as soon as that confirmation reaches us, usually within a minute."
      tone="good"
    />
  );
}
