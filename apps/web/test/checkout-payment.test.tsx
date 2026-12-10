// @vitest-environment jsdom
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { WebProduct } from '@jogylink/shared';
import { CheckoutForm } from '../app/(shop)/checkout/checkout-form';
import { MY_ORDERS_KEY, listOrders } from '../lib/my-orders';

const push = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));

const placeOrder = vi.fn();
vi.mock('../app/(shop)/checkout/actions', () => ({
  placeOrder: (input: unknown) => placeOrder(input),
}));

const product: WebProduct = {
  id: '11111111-1111-4111-8111-111111111111',
  sku: 'KD-250',
  name: 'Kalu Dodol 250g',
  retailPrice: 165,
} as unknown as WebProduct;

const CART = [{ productId: product.id, quantity: 2 }];

beforeEach(() => {
  push.mockClear();
  placeOrder.mockReset();
  placeOrder.mockResolvedValue({
    ok: true,
    trackingToken: 'a'.repeat(48),
    orderNumber: 'WO-2026-00042',
  });
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.localStorage.setItem('jogylink_cart', JSON.stringify(CART));
});

/** Fills the fields the form requires, so each test only has to say what it is about. */
async function fillDetails(user: ReturnType<typeof userEvent.setup>, withEmail = true) {
  await user.type(screen.getByLabelText(/Full name/), 'Nimal Perera');
  await user.type(screen.getByLabelText(/Mobile number/), '0771234567');
  if (withEmail) await user.type(screen.getByLabelText(/Email/), 'nimal@example.com');
  await user.type(screen.getByLabelText(/Address/), 'No. 12, Temple Road');
  await user.type(screen.getByLabelText(/City/), 'Horana');
}

/*
 * W8 ("My orders on this device", #92) and the card hand-off both changed what happens after a
 * successful placeOrder. They were merged by hand, so this pins the thing that merge could have
 * broken quietly: a card order must still be remembered on the device.
 */
describe('a card order and "My orders" together', () => {
  it('remembers a card order on this device, and still goes to PayHere', async () => {
    const user = userEvent.setup();
    render(<CheckoutForm products={[product]} />);
    await waitFor(() => screen.getByRole('radio', { name: /Card payment/ }));

    await user.click(screen.getByRole('radio', { name: /Card payment/ }));
    await fillDetails(user);
    await user.click(screen.getByRole('button', { name: /Place order/i }));

    await waitFor(() => expect(push).toHaveBeenCalledWith(`/checkout/pay/${'a'.repeat(48)}`));

    // The order is in "My orders", not only in the tab-scoped token.
    const remembered = listOrders();
    expect(remembered).toHaveLength(1);
    expect(remembered[0]?.orderNumber).toBe('WO-2026-00042');
    expect(window.localStorage.getItem(MY_ORDERS_KEY)).not.toBeNull();
  });
});
describe('CheckoutForm payment selection', () => {
  it('offers both ways to pay, with cash on delivery chosen to begin with', async () => {
    render(<CheckoutForm products={[product]} />);
    await waitFor(() =>
      expect(screen.getByRole('radio', { name: /Cash on delivery/ })).toBeChecked(),
    );

    expect(screen.getByRole('radio', { name: /Card payment/ })).not.toBeChecked();
    expect(screen.getByRole('radio', { name: /Card payment/ })).toHaveAccessibleName(/PayHere/);
  });

  it('asks for the email only once a card is chosen, since PayHere needs one', async () => {
    const user = userEvent.setup();
    render(<CheckoutForm products={[product]} />);
    await waitFor(() => screen.getByRole('radio', { name: /Card payment/ }));

    const email = screen.getByLabelText(/Email/);
    expect(email).not.toHaveAttribute('aria-required');

    await user.click(screen.getByRole('radio', { name: /Card payment/ }));
    expect(screen.getByLabelText(/Email/)).toHaveAttribute('aria-required', 'true');
    expect(screen.getByText(/card receipt from PayHere is sent here/)).toBeInTheDocument();

    // Going back to cash should not keep demanding it.
    await user.click(screen.getByRole('radio', { name: /Cash on delivery/ }));
    expect(screen.getByLabelText(/Email/)).not.toHaveAttribute('aria-required');
  });
  it('says what the total is for, and renames it when the customer switches to a card', async () => {
    const user = userEvent.setup();
    render(<CheckoutForm products={[product]} />);
    await waitFor(() => screen.getByRole('radio', { name: /Card payment/ }));

    expect(screen.getByText('Total to pay on delivery')).toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: /Card payment/ }));
    expect(screen.getByText('Total to pay by card')).toBeInTheDocument();
  });

  it('places a cash order and goes to the order page', async () => {
    const user = userEvent.setup();
    render(<CheckoutForm products={[product]} />);
    await waitFor(() => screen.getByRole('radio', { name: /Card payment/ }));
    await fillDetails(user);

    await user.click(screen.getByRole('button', { name: /Place order/ }));

    await waitFor(() => expect(placeOrder).toHaveBeenCalledTimes(1));
    expect(placeOrder.mock.calls[0]![0]).toMatchObject({ paymentMethod: 'cod' });
    expect(push).toHaveBeenCalledWith(`/track/${'a'.repeat(48)}?placed=1`);
  });

  it('sends a card order to the PayHere hand-off instead', async () => {
    const user = userEvent.setup();
    render(<CheckoutForm products={[product]} />);
    await waitFor(() => screen.getByRole('radio', { name: /Card payment/ }));
    await fillDetails(user);
    await user.click(screen.getByRole('radio', { name: /Card payment/ }));

    await user.click(screen.getByRole('button', { name: /Place order and pay by card/ }));

    await waitFor(() => expect(placeOrder).toHaveBeenCalledTimes(1));
    expect(placeOrder.mock.calls[0]![0]).toMatchObject({ paymentMethod: 'card' });
    expect(push).toHaveBeenCalledWith(`/checkout/pay/${'a'.repeat(48)}`);
  });

  it('remembers the order in this tab only, so the page PayHere returns to can find it', async () => {
    const user = userEvent.setup();
    render(<CheckoutForm products={[product]} />);
    await waitFor(() => screen.getByRole('radio', { name: /Card payment/ }));
    await fillDetails(user);
    await user.click(screen.getByRole('radio', { name: /Card payment/ }));
    await user.click(screen.getByRole('button', { name: /Place order and pay by card/ }));

    await waitFor(() =>
      expect(window.sessionStorage.getItem('jogylink.lastOrderToken')).toBe('a'.repeat(48)),
    );
    expect(window.localStorage.getItem('jogylink.lastOrderToken')).toBeNull();
  });

  it('refuses a card order with no email before placing it, because PayHere needs one', async () => {
    const user = userEvent.setup();
    render(<CheckoutForm products={[product]} />);
    await waitFor(() => screen.getByRole('radio', { name: /Card payment/ }));
    await fillDetails(user, false);
    await user.click(screen.getByRole('radio', { name: /Card payment/ }));

    await user.click(screen.getByRole('button', { name: /Place order and pay by card/ }));

    expect(screen.getByText(/The card receipt is sent to it/)).toBeInTheDocument();
    // Nothing was placed: an order that can never be paid is worse than a form error.
    expect(placeOrder).not.toHaveBeenCalled();
  });

  it('still allows a cash order with no email', async () => {
    const user = userEvent.setup();
    render(<CheckoutForm products={[product]} />);
    await waitFor(() => screen.getByRole('radio', { name: /Card payment/ }));
    await fillDetails(user, false);

    await user.click(screen.getByRole('button', { name: /Place order/ }));

    await waitFor(() => expect(placeOrder).toHaveBeenCalledTimes(1));
    expect(placeOrder.mock.calls[0]![0]).toMatchObject({ paymentMethod: 'cod', email: null });
  });
});
