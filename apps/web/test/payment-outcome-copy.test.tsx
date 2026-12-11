// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import PaymentCancelledPage from '../app/(shop)/checkout/payment-cancelled/page';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));

const ORIGINAL = process.env.SHOP_PHONE;

beforeEach(() => {
  window.sessionStorage.clear();
});

afterEach(() => {
  if (ORIGINAL === undefined) delete process.env.SHOP_PHONE;
  else process.env.SHOP_PHONE = ORIGINAL;
});

/**
 * Raised on #80: the cancel and pay pages offered to take cash on delivery instead, and said the
 * shop would call. A8 cannot move a card order to cash, and the shop does not ring customers, so
 * both were promises it could not keep. These guard the wording rather than the markup.
 */
describe('payment cancelled copy', () => {
  it('never offers to pay the courier instead, nor a call from us', () => {
    delete process.env.SHOP_PHONE;
    render(<PaymentCancelledPage />);

    const body = document.body.textContent ?? '';
    expect(body).not.toMatch(/courier/i);
    expect(body).not.toMatch(/when we call/i);
    expect(body).not.toMatch(/pay cash/i);
  });

  it('says the order is kept and the card can be tried again', () => {
    delete process.env.SHOP_PHONE;
    render(<PaymentCancelledPage />);

    expect(screen.getByText(/Nothing has been charged/)).toBeInTheDocument();
    expect(screen.getByText(/try the card payment again/)).toBeInTheDocument();
  });

  it('offers the shop’s real number when one is configured', () => {
    process.env.SHOP_PHONE = '070 160 4400';
    render(<PaymentCancelledPage />);

    expect(screen.getByText(/call or WhatsApp us on 070 160 4400/)).toBeInTheDocument();
  });

  it('says nothing about phoning when no number is set, rather than inventing one', () => {
    // A placeholder number on a live site rings a stranger: see lib/shop-contact.ts.
    delete process.env.SHOP_PHONE;
    delete process.env.SHOP_WHATSAPP;
    render(<PaymentCancelledPage />);

    expect(document.body.textContent).not.toMatch(/WhatsApp|call/i);
  });
});
