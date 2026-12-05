// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { CatalogueGrid } from '../app/(shop)/catalogue/catalogue-grid';
import { readCart } from '../lib/cart';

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
