import type { ReactElement } from 'react';
import { PaymentOutcome } from '../payment-outcome';

export const metadata = { title: 'Payment cancelled · Jogy Foods' };

/**
 * Where PayHere sends a customer who backed out (`PAYHERE_CANCEL_URL`).
 *
 * The order still exists and is still payable — a cancelled attempt is the most ordinary thing
 * a customer does, and losing their basket over it would be the wrong lesson to draw from it.
 */
export default function PaymentCancelledPage(): ReactElement {
  return (
    <PaymentOutcome
      heading="Payment cancelled"
      body="Nothing has been charged. Your order is saved — you can try the card payment again from your order page, or tell us when we call that you would rather pay the courier."
      tone="neutral"
    />
  );
}
