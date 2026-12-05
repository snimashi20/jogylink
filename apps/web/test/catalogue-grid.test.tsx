// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { CatalogueGrid } from '../app/(shop)/catalogue/catalogue-grid';
import { MAX_LINES, MAX_QUANTITY, readCart, writeCart } from '../lib/cart';

const product = {
  id: '11111111-1111-4111-8111-111111111111',
  sku: 'KD-250',
  name: 'Kalu Dodol 250g',
  unitType: 'piece' as const,
  retailPrice: 165,
};

beforeEach(() => window.localStorage.clear());

describe('W2 catalogue', () => {
  it('shows the retail price and adds to the cart with a spoken confirmation', async () => {
    render(<CatalogueGrid products={[product]} />);
    expect(screen.getByText('Rs 165.00')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /Add Kalu Dodol 250g to cart/ }));
    await userEvent.click(screen.getByRole('button', { name: /Add Kalu Dodol 250g to cart/ }));

    expect(readCart()).toEqual([{ productId: product.id, quantity: 2 }]);
    expect(screen.getByRole('status')).toHaveTextContent('Added Kalu Dodol 250g to your cart.');
  });
});

describe('W2 catalogue: honest confirmation', () => {
  it('says the cart is full instead of claiming the item was added', async () => {
    writeCart(
      Array.from({ length: MAX_LINES }, (_, i) => ({
        productId: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
        quantity: 1,
      })),
    );
    render(<CatalogueGrid products={[product]} />);
    await userEvent.click(screen.getByRole('button', { name: /Add Kalu Dodol 250g to cart/ }));
    expect(screen.getByRole('status')).toHaveTextContent(/Your cart is full/);
    expect(readCart()).toHaveLength(MAX_LINES);
  });

  it('says when one product is already at the most an order can take', async () => {
    writeCart([{ productId: product.id, quantity: MAX_QUANTITY }]);
    render(<CatalogueGrid products={[product]} />);
    await userEvent.click(screen.getByRole('button', { name: /Add Kalu Dodol 250g to cart/ }));
    expect(screen.getByRole('status')).toHaveTextContent(/already have the most/);
  });
});
