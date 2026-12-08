// @vitest-environment jsdom
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  Product,
  ProductSupplierResponse,
  SupplierPriceHistoryResponse,
  SupplierResponse,
} from '@jogylink/shared';
import { SupplierDetailView } from '../app/(admin)/suppliers/[id]/supplier-detail-view';
import * as clientApi from '../lib/client-api';

vi.mock('../lib/client-api', async () => {
  const actual = await vi.importActual<typeof import('../lib/client-api')>('../lib/client-api');
  return { ...actual, callApi: vi.fn() };
});

const SUPPLIER: SupplierResponse = {
  id: '11111111-1111-4111-8111-111111111111',
  code: 'SUP-001',
  name: 'Ruhunu Sweet Producers',
  contactPerson: 'Kamal Perera',
  phone: '0771234567',
  email: 'kamal@ruhunu.lk',
  address: 'Matara',
  deliveryMethod: 'doorstep',
  returnTerms: 'Damaged packs credited within 7 days',
  leadTimeDays: 3,
  qualityRating: 4,
  qualityNotes: 'Good packaging',
  ratingUpdatedAt: new Date('2026-12-01T10:00:00.000Z'),
  isActive: true,
  createdAt: new Date('2026-12-01T10:00:00.000Z'),
  updatedAt: new Date('2026-12-01T10:00:00.000Z'),
};

const PRODUCTS: Product[] = [
  {
    id: '22222222-2222-4222-8222-222222222222',
    sku: 'KD-250',
    name: 'Kalu Dodol 250g',
    unitType: 'piece',
    wholesalePrice: 280,
    retailMarkupOverride: null,
    retailPrice: 308,
    active: true,
  },
  {
    id: '33333333-3333-4333-8333-333333333333',
    sku: 'MW-500',
    name: 'Muscat Halwa 500g',
    unitType: 'piece',
    wholesalePrice: 450,
    retailMarkupOverride: null,
    retailPrice: 495,
    active: true,
  },
];

const EXISTING_LINK: ProductSupplierResponse = {
  id: '44444444-4444-4444-8444-444444444444',
  productId: PRODUCTS[0]!.id,
  productName: PRODUCTS[0]!.name,
  sku: PRODUCTS[0]!.sku,
  supplierId: SUPPLIER.id,
  supplierName: SUPPLIER.name,
  supplierCode: SUPPLIER.code,
  supplierActive: true,
  qualityRating: 4,
  agreedPrice: 220,
  leadTimeDays: 3,
  moq: 12,
  isPreferred: true,
  createdAt: new Date('2026-12-01T10:00:00.000Z'),
  updatedAt: new Date('2026-12-01T10:00:00.000Z'),
};

const PRICE_HISTORY: SupplierPriceHistoryResponse = {
  supplierId: SUPPLIER.id,
  supplierName: SUPPLIER.name,
  items: [
    {
      batchId: '55555555-5555-4555-8555-555555555555',
      batchCode: 'B-20261205-001',
      productId: PRODUCTS[0]!.id,
      productName: PRODUCTS[0]!.name,
      sku: PRODUCTS[0]!.sku,
      unitType: 'piece',
      purchasePrice: 240,
      previousPurchasePrice: 220,
      qtyReceived: 40,
      productionDate: '2026-12-04',
      expiryDate: '2027-03-04',
      receivedAt: new Date('2026-12-05T08:00:00.000Z'),
    },
  ],
};

describe('SupplierDetailView (A5 detail)', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('shows rating, agreed product terms, price history delta, and saves quality rating', async () => {
    const user = userEvent.setup();
    vi.mocked(clientApi.callApi).mockResolvedValueOnce({
      ...SUPPLIER,
      qualityRating: 5,
      qualityNotes: 'Upgraded after audit',
    });

    render(
      <SupplierDetailView
        initialSupplier={SUPPLIER}
        priceHistory={PRICE_HISTORY}
        initialLinks={{ items: [EXISTING_LINK], page: 1, pageSize: 100, total: 1 }}
        products={PRODUCTS}
      />,
    );

    const tables = screen.getAllByRole('table');
    expect(screen.getByRole('heading', { name: 'Ruhunu Sweet Producers' })).toBeVisible();
    expect(within(tables[0]!).getByText('Preferred')).toBeVisible();
    expect(within(tables[0]!).getByText('Rs 220.00')).toBeVisible();
    expect(within(tables[1]!).getByText('+Rs 20.00')).toBeVisible();
    expect(within(tables[1]!).getByRole('link', { name: 'B-20261205-001' })).toHaveAttribute(
      'href',
      '/batches/55555555-5555-4555-8555-555555555555',
    );

    await user.selectOptions(screen.getByLabelText(/Rating \(1–5\)/i), '5');
    await user.clear(screen.getByLabelText(/Quality notes/i));
    await user.type(screen.getByLabelText(/Quality notes/i), 'Upgraded after audit');
    await user.click(screen.getByRole('button', { name: 'Save rating' }));

    expect(clientApi.callApi).toHaveBeenCalledWith('PATCH', `/suppliers/${SUPPLIER.id}/rating`, {
      qualityRating: 5,
      qualityNotes: 'Upgraded after audit',
    });
    expect(await screen.findByText('Quality rating updated.')).toBeVisible();
  });

  it('links a new product and unlinks an existing product via /product-suppliers', async () => {
    const user = userEvent.setup();
    const newLink: ProductSupplierResponse = {
      ...EXISTING_LINK,
      id: '66666666-6666-4666-8666-666666666666',
      productId: PRODUCTS[1]!.id,
      productName: PRODUCTS[1]!.name,
      sku: PRODUCTS[1]!.sku,
      agreedPrice: 390,
      isPreferred: false,
    };

    vi.mocked(clientApi.callApi)
      .mockResolvedValueOnce(newLink)
      .mockResolvedValueOnce({
        items: [EXISTING_LINK, newLink],
        page: 1,
        pageSize: 100,
        total: 2,
      })
      .mockResolvedValueOnce({ deleted: true, id: EXISTING_LINK.id })
      .mockResolvedValueOnce({ items: [newLink], page: 1, pageSize: 100, total: 1 });

    render(
      <SupplierDetailView
        initialSupplier={SUPPLIER}
        priceHistory={{ supplierId: SUPPLIER.id, supplierName: SUPPLIER.name, items: [] }}
        initialLinks={{ items: [EXISTING_LINK], page: 1, pageSize: 100, total: 1 }}
        products={PRODUCTS}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Link product' }));
    const dialog = screen.getByRole('dialog');
    await user.type(within(dialog).getByLabelText(/Agreed purchase price/i), '390');
    await user.click(within(dialog).getByRole('button', { name: 'Link product' }));

    await waitFor(() =>
      expect(clientApi.callApi).toHaveBeenCalledWith(
        'POST',
        '/product-suppliers',
        expect.objectContaining({
          productId: PRODUCTS[1]!.id,
          supplierId: SUPPLIER.id,
          agreedPrice: 390,
        }),
      ),
    );
    expect(
      await within(screen.getAllByRole('table')[0]!).findByText('Muscat Halwa 500g'),
    ).toBeVisible();

    await user.click(screen.getAllByRole('button', { name: 'Unlink' })[0]!);
    const confirm = screen.getByRole('dialog');
    expect(within(confirm).getByRole('heading', { name: 'Unlink Kalu Dodol 250g?' })).toBeVisible();
    await user.click(within(confirm).getByRole('button', { name: 'Unlink' }));

    await waitFor(() =>
      expect(clientApi.callApi).toHaveBeenCalledWith(
        'DELETE',
        `/product-suppliers/${EXISTING_LINK.id}`,
      ),
    );
  });
});
