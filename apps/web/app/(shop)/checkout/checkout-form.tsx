'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { WEB_DELIVERY_CHARGE, type PaymentMethod, type WebProduct } from '@jogylink/shared';
import { Button, FormField } from '@jogylink/ui';
import { readCart, subtotalCents, writeCart, type CartItem } from '../../../lib/cart';
import { formatRs } from '../../../lib/format';
import { rememberOrderToken } from '../../../lib/order-token';
import { placeOrder, type PlaceOrderResult } from './actions';

/** The fields this form renders, so an error elsewhere is not lost (see submit). */
const FORM_FIELDS = new Set(['customerName', 'phone', 'email', 'addressLine', 'city', 'note']);

export function CheckoutForm({ products }: { products: WebProduct[] }) {
  const router = useRouter();
  const [items, setItems] = useState<CartItem[] | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cod');
  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);

  useEffect(() => setItems(readCart().filter((i) => byId.has(i.productId))), [byId]);

  if (items === null) return <p className="mt-6 text-body text-stone">Loading your cart…</p>;
  if (items.length === 0) {
    return (
      <p className="mt-6 text-body text-charcoal">
        Your cart is empty.{' '}
        <Link href="/catalogue" className="font-semibold text-brand-deep underline">
          Browse our products
        </Link>
      </p>
    );
  }

  const subtotal = subtotalCents(items, new Map(products.map((p) => [p.id, p.retailPrice]))) / 100;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    const data = new FormData(event.currentTarget);
    const value = (k: string) => String(data.get(k) ?? '').trim();
    const optional = (k: string) => value(k) || null;

    /*
     * PayHere sends the card receipt by email and the API refuses a card order without one, so
     * this is caught here rather than after the order exists — an order that can never be paid
     * is worse than a form error.
     */
    if (paymentMethod === 'card' && optional('email') === null) {
      setErrors({ email: 'Enter your email address. The card receipt is sent to it.' });
      setMessage('Please check the highlighted fields.');
      return;
    }

    setSubmitting(true);
    setMessage('');
    let result: PlaceOrderResult;
    try {
      result = await placeOrder({
        customerName: value('customerName'),
        phone: value('phone'),
        email: optional('email'),
        addressLine: value('addressLine'),
        city: value('city'),
        note: optional('note'),
        paymentMethod,
        items,
      });
    } catch {
      // The connection dropped mid-submit, or the answer was unreadable. The order MAY have been
      // placed, so "try again" could create a second one: ask them to check first.
      setMessage(
        'We could not tell whether your order went through. Before trying again, please call or ' +
          'WhatsApp us to check, so you are not charged twice.',
      );
      setSubmitting(false);
      return;
    }

    if (result.ok) {
      writeCart([]);
      if (paymentMethod === 'card') {
        // Kept for this browser tab only, so the page PayHere returns to can show this order
        // without the token sitting in an address bar or a history entry.
        rememberOrderToken(result.trackingToken);
        router.push(`/checkout/pay/${result.trackingToken}`);
        return;
      }
      router.push(`/track/${result.trackingToken}?placed=1`);
      return;
    }
    setErrors(result.fieldErrors);
    // An error on something the form does not show (items, paymentMethod) would leave
    // "check the highlighted fields" with nothing highlighted: show that error's own text.
    const keys = Object.keys(result.fieldErrors);
    const nothingHighlighted = keys.length > 0 && keys.every((k) => !FORM_FIELDS.has(k));
    setMessage(
      result.message ??
        (nothingHighlighted
          ? result.fieldErrors[keys[0]!]!
          : 'Please check the highlighted fields.'),
    );
    setSubmitting(false);
  }

  return (
    <form noValidate onSubmit={submit} className="mt-6 flex flex-col gap-6">
      <section
        aria-labelledby="summary-heading"
        className="rounded-card border border-sand bg-white p-4"
      >
        <h2 id="summary-heading" className="text-h3 font-semibold text-charcoal">
          Your order
        </h2>
        <ul className="mt-2 flex flex-col gap-1 text-body">
          {items.map((i) => {
            const p = byId.get(i.productId)!;
            return (
              <li key={i.productId} className="flex justify-between">
                <span>
                  {p.name} × {i.quantity}
                </span>
                <span className="tabular-nums">{formatRs(p.retailPrice * i.quantity)}</span>
              </li>
            );
          })}
        </ul>
        <p className="mt-2 flex justify-between text-body">
          <span>Delivery (courier)</span>
          <span className="tabular-nums">{formatRs(WEB_DELIVERY_CHARGE)}</span>
        </p>
        <p className="mt-2 flex justify-between border-t border-sand pt-2 text-body font-semibold">
          <span>
            {paymentMethod === 'card' ? 'Total to pay by card' : 'Total to pay on delivery'}
          </span>
          <span className="tabular-nums">{formatRs(subtotal + WEB_DELIVERY_CHARGE)}</span>
        </p>
      </section>

      <section aria-labelledby="delivery-heading" className="flex flex-col gap-4">
        <h2 id="delivery-heading" className="text-h3 font-semibold text-charcoal">
          Delivery details
        </h2>
        <FormField
          name="customerName"
          label="Full name"
          required
          autoComplete="name"
          error={errors.customerName}
        />
        <FormField
          name="phone"
          label="Mobile number"
          required
          type="tel"
          autoComplete="tel"
          helperText="We send order updates to this number by SMS, e.g. 0771234567"
          error={errors.phone}
        />
        <FormField
          name="email"
          label="Email"
          type="email"
          autoComplete="email"
          error={errors.email}
        />
        <FormField
          name="addressLine"
          label="Address"
          required
          autoComplete="street-address"
          error={errors.addressLine}
        />
        <FormField
          name="city"
          label="City"
          required
          autoComplete="address-level2"
          error={errors.city}
        />
        <FormField name="note" label="Note for the courier" error={errors.note} />
      </section>

      <section
        aria-labelledby="payment-heading"
        className="rounded-card border border-sand bg-white p-4"
      >
        <h2 id="payment-heading" className="text-h3 font-semibold text-charcoal">
          Payment
        </h2>
        <fieldset className="mt-2">
          <legend className="sr-only">How would you like to pay?</legend>
          <div className="flex flex-col gap-2">
            <PaymentChoice
              id="pay-cod"
              checked={paymentMethod === 'cod'}
              onChange={() => setPaymentMethod('cod')}
              title="Cash on delivery"
              detail="Pay the courier when your parcel arrives."
            />
            <PaymentChoice
              id="pay-card"
              checked={paymentMethod === 'card'}
              onChange={() => setPaymentMethod('card')}
              title="Card payment"
              detail="Visa or Mastercard, through PayHere. You pay on PayHere's own secure page — we never see your card number."
            />
          </div>
        </fieldset>
        {paymentMethod === 'card' ? (
          <p className="mt-3 text-caption text-stone">
            We place your order first, then send you to PayHere. If the payment does not go through
            you can try again from your order page — the order is not lost.
          </p>
        ) : null}
      </section>

      {message && (
        <p
          role="alert"
          className="rounded-card border border-alarm bg-alarm/10 p-3 text-body text-alarm"
        >
          {message}
        </p>
      )}

      <Button
        type="submit"
        size="web"
        fullWidth
        loading={submitting}
        loadingLabel="Placing your order…"
      >
        {paymentMethod === 'card' ? 'Place order and pay by card' : 'Place order'}
      </Button>
      <p className="text-caption text-stone">
        By placing the order you agree that we use your details only to deliver it and to send you
        order updates.
      </p>
    </form>
  );
}

/** One payment option. The whole row is the label, so it is easy to tap on a phone. */
function PaymentChoice({
  id,
  checked,
  onChange,
  title,
  detail,
}: {
  id: string;
  checked: boolean;
  onChange: () => void;
  title: string;
  detail: string;
}) {
  return (
    <label
      htmlFor={id}
      className={`flex cursor-pointer gap-3 rounded-control border p-3 ${
        checked ? 'border-brand bg-cream' : 'border-sand bg-white'
      }`}
    >
      <input
        id={id}
        type="radio"
        name="paymentMethod"
        checked={checked}
        onChange={onChange}
        className="mt-1 size-5 shrink-0"
      />
      <span>
        <span className="block text-body font-semibold text-charcoal">{title}</span>
        <span className="block text-caption text-stone">{detail}</span>
      </span>
    </label>
  );
}
