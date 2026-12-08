// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ProductPage, { generateMetadata } from '../app/(shop)/product/[sku]/page';
import { CatalogueGrid } from '../app/(shop)/catalogue/catalogue-grid';
import { readCart } from '../lib/cart';

vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND');
  },
}));

const dodol = {
  id: '11111111-1111-4111-8111-111111111111',
  sku: 'KD-250',
  name: 'Kalu Dodol 250g',
  unitType: 'piece' as const,
  retailPrice: 165,
};
const loose = {
  id: '22222222-2222-4222-8222-222222222222',
  sku: 'AL-LOOSE',
  name: 'Aluwa (loose)',
  unitType: 'weight' as const,
  retailPrice: 1200,
};

function mockApi(status: number, body: unknown = [dodol, loose]) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify(body), { status })),
  );
}

const params = (sku: string) => ({ params: Promise.resolve({ sku }) });

async function renderProduct(sku: string) {
  render(await ProductPage(params(sku)));
}

beforeEach(() => {
  window.localStorage.clear();
  vi.stubEnv('SHOP_PHONE', '');
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('W3 product page', () => {
  it('shows the name, "Per pack", the retail price and a way back to the catalogue', async () => {
    mockApi(200);
    await renderProduct('KD-250');
    expect(screen.getByRole('heading', { level: 1, name: 'Kalu Dodol 250g' })).toBeInTheDocument();
    expect(screen.getByText('Per pack')).toBeInTheDocument();
    expect(screen.getByText('Rs 165.00')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Back to all products/ })).toHaveAttribute(
      'href',
      '/catalogue',
    );
    expect(screen.getByRole('img', { name: /Kalu Dodol 250g/ })).toBeInTheDocument();
  });

  it('titles the page with the product name', async () => {
    mockApi(200);
    expect((await generateMetadata(params('KD-250'))).title).toBe(
      'Kalu Dodol 250g · Jogy Products',
    );
  });

  it('is not found for an unknown SKU, or when the catalogue answers 404', async () => {
    mockApi(200);
    await expect(ProductPage(params('NOPE-1'))).rejects.toThrow('NEXT_NOT_FOUND');
    mockApi(404, {});
    await expect(ProductPage(params('KD-250'))).rejects.toThrow('NEXT_NOT_FOUND');
  });

  it('says "Sold in our shop only" for a product sold by weight, with no price or cart button', async () => {
    mockApi(200);
    await renderProduct('AL-LOOSE');
    expect(screen.getByText('Sold in our shop only')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Add .* to cart/ })).not.toBeInTheDocument();
    expect(screen.queryByText('Rs 1,200.00')).not.toBeInTheDocument();
  });

  it('adds the chosen quantity to the cart with a spoken confirmation', async () => {
    mockApi(200);
    await renderProduct('KD-250');
    await userEvent.click(screen.getByRole('button', { name: 'Increase quantity' }));
    await userEvent.click(screen.getByRole('button', { name: 'Add Kalu Dodol 250g to cart' }));
    expect(readCart()).toEqual([{ productId: dodol.id, quantity: 2 }]);
    expect(screen.getByRole('status')).toHaveTextContent('Added 2 × Kalu Dodol 250g to your cart.');
    expect(screen.getByRole('link', { name: 'Go to your cart' })).toHaveAttribute('href', '/cart');
  });

  it('never invents ingredients: one honest line, with the phone only when it is set', async () => {
    mockApi(200);
    await renderProduct('KD-250');
    const info = screen.getByRole('region', { name: 'Product information' });
    expect(info).toHaveTextContent(
      'Ingredients, allergens and storage details are printed on the pack.',
    );
    expect(info).not.toHaveTextContent(/Call or WhatsApp/);
  });

  it('offers the shop phone from the environment for those details', async () => {
    vi.stubEnv('SHOP_PHONE', '077 123 4567');
    mockApi(200);
    await renderProduct('KD-250');
    expect(screen.getByRole('region', { name: 'Product information' })).toHaveTextContent(
      'Call or WhatsApp 077 123 4567 if you need them before ordering.',
    );
    expect(screen.getByRole('link', { name: '077 123 4567' })).toHaveAttribute(
      'href',
      'tel:+94771234567',
    );
  });
});

describe('catalogue and home cards link to the product page', () => {
  it('links the name to /product/<sku> and keeps Add to cart on the card', async () => {
    render(<CatalogueGrid products={[dodol]} />);
    expect(screen.getByRole('link', { name: 'Kalu Dodol 250g' })).toHaveAttribute(
      'href',
      '/product/KD-250',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Add Kalu Dodol 250g to cart' }));
    expect(readCart()).toEqual([{ productId: dodol.id, quantity: 1 }]);
  });
});
