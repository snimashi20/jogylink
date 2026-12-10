// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CheckoutForm } from '../app/(shop)/checkout/checkout-form';
import { writeCart } from '../lib/cart';
import { listOrders, MY_DETAILS_KEY, readDetails } from '../lib/my-orders';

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

describe('W8: what checkout remembers on this device', () => {
  const TOKEN = 'a'.repeat(43);
  const placed = { ok: true, trackingToken: TOKEN, orderNumber: 'WO-2026-00042' };

  async function fillIn() {
    await userEvent.type(await screen.findByLabelText(/Full name/), 'Nimal Perera');
    await userEvent.type(screen.getByLabelText(/Mobile number/), '0771234567');
    await userEvent.type(screen.getByLabelText(/^Email/), 'nimal@example.com');
    await userEvent.type(screen.getByLabelText(/^Address/), '12 Galle Road');
    await userEvent.type(screen.getByLabelText(/^City/), 'Galle');
    await userEvent.type(screen.getByLabelText(/Note for the courier/), 'Ring twice');
  }

  it('remembers the placed order, and saves no details while the box is not ticked', async () => {
    placeOrder.mockResolvedValue(placed);
    render(<CheckoutForm products={[product]} />);
    await fillIn();
    expect(screen.getByRole('checkbox', { name: /Remember my details/ })).not.toBeChecked();
    await userEvent.click(screen.getByRole('button', { name: 'Place order' }));

    await vi.waitFor(() =>
      expect(listOrders()).toEqual([
        expect.objectContaining({ trackingToken: TOKEN, orderNumber: 'WO-2026-00042' }),
      ]),
    );
    expect(readDetails()).toBeNull();
    expect(window.localStorage.getItem(MY_DETAILS_KEY)).toBeNull();
  });

  it('does not remember an order that was not placed', async () => {
    placeOrder.mockResolvedValue({ ok: false, fieldErrors: { phone: 'Enter a mobile number' } });
    render(<CheckoutForm products={[product]} />);
    await userEvent.click(await screen.findByRole('checkbox', { name: /Remember my details/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Place order' }));
    await screen.findByText('Please check the highlighted fields.');
    expect(listOrders()).toEqual([]);
    expect(readDetails()).toBeNull();
  });

  it('saves the details when ticked (never the courier note) and fills them in next time', async () => {
    placeOrder.mockResolvedValue(placed);
    const { unmount } = render(<CheckoutForm products={[product]} />);
    await fillIn();
    await userEvent.click(screen.getByRole('checkbox', { name: /Remember my details/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Place order' }));

    await vi.waitFor(() =>
      expect(readDetails()).toEqual({
        customerName: 'Nimal Perera',
        phone: '0771234567',
        email: 'nimal@example.com',
        addressLine: '12 Galle Road',
        city: 'Galle',
      }),
    );
    expect(window.localStorage.getItem(MY_DETAILS_KEY)).not.toContain('Ring twice');
    unmount();

    writeCart([{ productId: product.id, quantity: 1 }]);
    render(<CheckoutForm products={[product]} />);
    expect(await screen.findByLabelText(/Full name/)).toHaveValue('Nimal Perera');
    expect(screen.getByLabelText(/^City/)).toHaveValue('Galle');
    expect(screen.getByLabelText(/Note for the courier/)).toHaveValue('');
    expect(screen.getByRole('checkbox', { name: /Remember my details/ })).toBeChecked();
  });
});
