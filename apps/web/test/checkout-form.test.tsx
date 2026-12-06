// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CheckoutForm } from '../app/(shop)/checkout/checkout-form';
import { writeCart } from '../lib/cart';

const placeOrder = vi.fn();
vi.mock('../app/(shop)/checkout/actions', () => ({
  placeOrder: (...a: unknown[]) => placeOrder(...a),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));

const product = {
  id: '11111111-1111-4111-8111-111111111111',
  sku: 'KD-250',
  name: 'Kalu Dodol 250g',
  unitType: 'piece' as const,
  retailPrice: 165,
};

beforeEach(() => {
  window.localStorage.clear();
  placeOrder.mockReset();
  writeCart([{ productId: product.id, quantity: 2 }]);
});

describe('W5 checkout form', () => {
  it('does not hang when the order request itself fails, and warns before a second try', async () => {
    placeOrder.mockRejectedValue(new Error('network dropped'));
    render(<CheckoutForm products={[product]} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Place order' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      /could not tell whether your order went through/,
    );
    // The button is usable again, not stuck on "Placing your order…".
    expect(screen.getByRole('button', { name: 'Place order' })).toBeEnabled();
  });

  it('shows the error itself when it is not on a field the form shows', async () => {
    placeOrder.mockResolvedValue({
      ok: false,
      fieldErrors: { items: 'Each product can appear only once in an order' },
    });
    render(<CheckoutForm products={[product]} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Place order' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/only once/);
  });
});
