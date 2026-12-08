// @vitest-environment jsdom
import { render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PayHereHandoff } from '../app/(shop)/checkout/pay/[token]/payhere-handoff';
import { PaymentOutcome } from '../app/(shop)/checkout/payment-outcome';
import { forgetOrderToken, readOrderToken, rememberOrderToken } from '../lib/order-token';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));

const FIELDS = {
  merchant_id: '1221485',
  return_url: 'https://jogy.example/checkout/payment-complete',
  cancel_url: 'https://jogy.example/checkout/payment-cancelled',
  notify_url: 'https://api.jogy.example/payments/payhere/notify',
  order_id: 'WO-2026-00042',
  items: 'Jogy Products order WO-2026-00042',
  currency: 'LKR',
  amount: '2450.00',
  first_name: 'Nimal',
  last_name: 'Perera',
  email: 'nimal@example.com',
  phone: '0771234567',
  address: 'No. 12, Temple Road',
  city: 'Horana',
  country: 'Sri Lanka',
  hash: 'D1B5F2A3C4E5968778695A4B3C2D1E0F',
};

beforeEach(() => {
  window.sessionStorage.clear();
  vi.useRealTimers();
});

describe('PayHereHandoff', () => {
  it('posts to PayHere, not to our own server', () => {
    render(<PayHereHandoff actionUrl="https://sandbox.payhere.lk/pay/checkout" fields={FIELDS} />);

    const form = screen.getByRole('button', { name: /Continue to PayHere/ }).closest('form')!;
    expect(form).toHaveAttribute('action', 'https://sandbox.payhere.lk/pay/checkout');
    expect(form).toHaveAttribute('method', 'post');
  });

  it('sends every field exactly as the server built them', () => {
    render(<PayHereHandoff actionUrl="https://sandbox.payhere.lk/pay/checkout" fields={FIELDS} />);
    const form = screen.getByRole('button', { name: /Continue to PayHere/ }).closest('form')!;

    for (const [name, value] of Object.entries(FIELDS)) {
      const input = form.querySelector<HTMLInputElement>(`input[name="${name}"]`);
      // The hash covers the amount: a field changed here is a payment PayHere will refuse.
      expect(input?.value).toBe(value);
    }
  });

  it('submits itself, so the customer is not asked to press a second button', async () => {
    const submit = vi
      .spyOn(HTMLFormElement.prototype, 'requestSubmit')
      .mockImplementation(() => undefined);
    render(<PayHereHandoff actionUrl="https://sandbox.payhere.lk/pay/checkout" fields={FIELDS} />);

    await waitFor(() => expect(submit).toHaveBeenCalledTimes(1));
    submit.mockRestore();
  });

  it('keeps a real button, because a payment that needs JavaScript is a lost sale', () => {
    render(<PayHereHandoff actionUrl="https://sandbox.payhere.lk/pay/checkout" fields={FIELDS} />);

    expect(screen.getByRole('button', { name: /Continue to PayHere/ })).toHaveAttribute(
      'type',
      'submit',
    );
  });
});

describe('order token', () => {
  it('survives only this tab', () => {
    rememberOrderToken('t'.repeat(48));
    expect(readOrderToken()).toBe('t'.repeat(48));
    expect(window.localStorage.getItem('jogylink.lastOrderToken')).toBeNull();
    forgetOrderToken();
    expect(readOrderToken()).toBeNull();
  });
});

describe('PaymentOutcome', () => {
  it('does not claim the payment succeeded — only the signed callback can say that', () => {
    render(
      <PaymentOutcome
        heading="Thank you — your payment has been submitted"
        body="PayHere is confirming it with your bank."
        tone="good"
      />,
    );

    expect(screen.getByRole('heading', { name: /payment has been submitted/ })).toBeInTheDocument();
    expect(screen.queryByText(/payment successful/i)).not.toBeInTheDocument();
  });

  it('links to the order it remembered, and forgets the token once it is used', async () => {
    rememberOrderToken('b'.repeat(48));
    render(
      <PaymentOutcome
        heading="Payment cancelled"
        body="Nothing has been charged."
        tone="neutral"
      />,
    );

    const link = await screen.findByRole('link', { name: /See your order/ });
    expect(link).toHaveAttribute('href', `/track/${'b'.repeat(48)}`);
    await waitFor(() => expect(readOrderToken()).toBeNull());
  });

  it('tells the customer where to look when this tab has no order in it', async () => {
    render(
      <PaymentOutcome
        heading="Payment cancelled"
        body="Nothing has been charged."
        tone="neutral"
      />,
    );

    expect(
      await screen.findByText(/tracking link in your confirmation message/),
    ).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /See your order/ })).not.toBeInTheDocument();
  });
});
