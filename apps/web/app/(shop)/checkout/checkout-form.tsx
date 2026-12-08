'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { WEB_DELIVERY_CHARGE, type WebProduct } from '@jogylink/shared';
import { Button, FormField } from '@jogylink/ui';
import { readCart, subtotalCents, writeCart, type CartItem } from '../../../lib/cart';
import { formatRs } from '../../../lib/format';
import {
  forgetDetails,
  readDetails,
  rememberOrder,
  saveDetails,
  type SavedDetails,
} from '../../../lib/my-orders';
import { placeOrder, type PlaceOrderResult } from './actions';

/** The fields this form renders, so an error elsewhere is not lost (see submit). */
const FORM_FIELDS = new Set(['customerName', 'phone', 'email', 'addressLine', 'city', 'note']);

export function CheckoutForm({ products }: { products: WebProduct[] }) {
  const router = useRouter();
  const [items, setItems] = useState<CartItem[] | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  // Delivery details this device was asked to remember (W8); null until read, or none saved.
  const [saved, setSaved] = useState<SavedDetails | null>(null);
  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);

  useEffect(() => {
    // Read before the cart, so the fields first appear already filled in.
    setSaved(readDetails());
    setItems(readCart().filter((i) => byId.has(i.productId)));
  }, [byId]);

  if (items === null)
    return <p className="mt-6 text-body text-muted-foreground">Loading your cart…</p>;
  if (items.length === 0) {
    return (
      <p className="mt-6 text-body text-foreground">
        Your cart is empty.{' '}
        <Link href="/catalogue" className="font-semibold text-accent-foreground underline">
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
        paymentMethod: 'cod',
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
      // W8: this device remembers the order (token, number, date) for "My orders".
      rememberOrder({ trackingToken: result.trackingToken, orderNumber: result.orderNumber });
      // Details are kept only with the customer's tick; unticking forgets them.
      if (data.get('rememberDetails') === 'on') {
        saveDetails({
          customerName: value('customerName'),
          phone: value('phone'),
          email: value('email'),
          addressLine: value('addressLine'),
          city: value('city'),
        });
      } else {
        forgetDetails();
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
        className="rounded-card border border-border bg-card p-4"
      >
        <h2 id="summary-heading" className="text-h3 font-semibold text-foreground">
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
        <p className="mt-2 flex justify-between border-t border-border pt-2 text-body font-semibold">
          <span>Total to pay on delivery</span>
          <span className="tabular-nums">{formatRs(subtotal + WEB_DELIVERY_CHARGE)}</span>
        </p>
      </section>

      <section aria-labelledby="delivery-heading" className="flex flex-col gap-4">
        <h2 id="delivery-heading" className="text-h3 font-semibold text-foreground">
          Delivery details
        </h2>
        <FormField
          name="customerName"
          defaultValue={saved?.customerName}
          label="Full name"
          required
          autoComplete="name"
          error={errors.customerName}
        />
        <FormField
          name="phone"
          defaultValue={saved?.phone}
          label="Mobile number"
          required
          type="tel"
          autoComplete="tel"
          helperText="We send order updates to this number by SMS, e.g. 0771234567"
          error={errors.phone}
        />
        <FormField
          name="email"
          defaultValue={saved?.email}
          label="Email"
          type="email"
          autoComplete="email"
          error={errors.email}
        />
        <FormField
          name="addressLine"
          defaultValue={saved?.addressLine}
          label="Address"
          required
          autoComplete="street-address"
          error={errors.addressLine}
        />
        <FormField
          name="city"
          defaultValue={saved?.city}
          label="City"
          required
          autoComplete="address-level2"
          error={errors.city}
        />
        <FormField name="note" label="Note for the courier" error={errors.note} />
        <label className="flex items-start gap-3 text-body text-foreground">
          <input
            type="checkbox"
            name="rememberDetails"
            // Off unless this device already remembers them (then unticking forgets them).
            defaultChecked={saved !== null}
            className="mt-1 h-5 w-5 accent-primary"
          />
          <span>
            Remember my details on this device
            <span className="block text-caption text-muted-foreground">
              Your name, phone, email and address are kept only in this browser, to fill in this
              form next time. Do not tick this on a shared phone or computer.
            </span>
          </span>
        </label>
      </section>

      <section
        aria-labelledby="payment-heading"
        className="rounded-card border border-border bg-card p-4"
      >
        <h2 id="payment-heading" className="text-h3 font-semibold text-foreground">
          Payment
        </h2>
        <p className="mt-1 text-body text-foreground">
          <strong>Cash on delivery.</strong> Pay the courier when your parcel arrives.
        </p>
        <p className="mt-1 text-caption text-muted-foreground">Card payment is coming soon.</p>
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
        Place order
      </Button>
      <p className="text-caption text-muted-foreground">
        By placing the order you agree that we use your details only to deliver it and to send you
        order updates.
      </p>
    </form>
  );
}
