import type { ReactElement } from 'react';
import { PaymentOutcome } from '../payment-outcome';
import { shopContact } from '../../../../lib/shop-contact';

export const metadata = { title: 'Payment cancelled · Jogy Products' };

/**
 * How to reach a person, when a number is configured.
 *
 * Nothing here offers to switch the order to cash on delivery: A8 has no way to do that, and
 * the shop does not ring customers, so promising either would be a promise it cannot keep.
 * The number comes from SHOP_PHONE rather than being written in, because a placeholder number
 * published on a live site rings a stranger (see lib/shop-contact.ts).
 */
function reachUsSuffix(): string {
  const { phone, whatsapp } = shopContact();
  const number = phone ?? whatsapp;
  return number ? ` If you need a hand, call or WhatsApp us on ${number.display}.` : '';
}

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
      body={`Nothing has been charged. Your order is saved — you can try the card payment again from your order page.${reachUsSuffix()}`}
      tone="neutral"
    />
  );
}
