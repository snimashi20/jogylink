// @vitest-environment jsdom
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { BatchResponse, Product, SupplierResponse } from '@jogylink/shared';
import { BatchesView } from '../app/(admin)/batches/batches-view';
import * as clientApi from '../lib/client-api';

vi.mock('../lib/client-api', async () => {
  const actual = await vi.importActual<typeof import('../lib/client-api')>('../lib/client-api');
  return { ...actual, callApi: vi.fn() };
});

const PRODUCT: Product = {
  id: '11111111-1111-4111-8111-111111111111',
  sku: 'KD-250',
  name: 'Kalu Dodol 250g',
  unitType: 'piece',
  wholesalePrice: 280,
  retailMarkupOverride: null,
  retailPrice: 308,
  active: true,
};

const SUPPLIER: SupplierResponse = {
  id: '22222222-2222-4222-8222-222222222222',
  code: 'SUP-001',
  name: 'Ruhunu Sweet Producers',
  contactPerson: null,
  phone: null,
  email: null,
  address: null,
  deliveryMethod: 'doorstep',
  returnTerms: null,
  leadTimeDays: 3,
  qualityRating: 5,
  qualityNotes: null,
  ratingUpdatedAt: null,
  isActive: true,
  createdAt: new Date('2026-12-01T10:00:00.000Z'),
  updatedAt: new Date('2026-12-01T10:00:00.000Z'),
};

const SAMPLE_BATCH: BatchResponse = {
  id: '33333333-3333-4333-8333-333333333333',
  batchCode: 'B-20261207-001',
  productId: PRODUCT.id,
  productName: PRODUCT.name,
  sku: PRODUCT.sku,
  unitType: 'piece',
  supplierId: SUPPLIER.id,
  supplierName: SUPPLIER.name,
  supplierCode: SUPPLIER.code,
  qtyReceived: 50,
  purchasePrice: 210,
  productionDate: '2026-12-01',
  expiryDate: '2027-03-01',
  held: false,
  notes: null,
  receivedAt: new Date('2026-12-07T08:00:00.000Z'),
  recordedBy: '44444444-4444-4444-8444-444444444444',
  createdAt: new Date('2026-12-07T08:00:00.000Z'),
  updatedAt: new Date('2026-12-07T08:00:00.000Z'),
};

describe('BatchesView (A3)', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('shows EmptyState when no batches exist yet', () => {
    render(
      <BatchesView
        initialBatches={{ items: [], page: 1, pageSize: 25, total: 0 }}
        products={[PRODUCT]}
        suppliers={[SUPPLIER]}
      />,
    );
    expect(screen.getByRole('heading', { name: 'No goods received yet' })).toBeVisible();
  });

  it('renders batch rows and queries API when filtering by held status or search', async () => {
    const user = userEvent.setup();
    vi.mocked(clientApi.callApi)
      .mockResolvedValueOnce({ items: [], page: 1, pageSize: 25, total: 0 })
      .mockResolvedValueOnce({ items: [SAMPLE_BATCH], page: 1, pageSize: 25, total: 1 });

    render(
      <BatchesView
        initialBatches={{ items: [SAMPLE_BATCH], page: 1, pageSize: 25, total: 1 }}
        products={[PRODUCT]}
        suppliers={[SUPPLIER]}
      />,
    );

    const table = screen.getByRole('table');
    expect(within(table).getByRole('link', { name: 'B-20261207-001' })).toHaveAttribute(
      'href',
      `/batches/${SAMPLE_BATCH.id}`,
    );
    expect(within(table).getByText('50 packs')).toBeVisible();
    expect(within(table).getByText('Rs 210.00')).toBeVisible();
    expect(within(table).getByText('Available')).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Held' }));
    expect(clientApi.callApi).toHaveBeenCalledWith('GET', '/batches?page=1&pageSize=25&held=true');

    await user.click(screen.getByRole('button', { name: 'All batches' }));
    await user.type(screen.getByLabelText('Search batches'), 'KD-250');
    await waitFor(() =>
      expect(clientApi.callApi).toHaveBeenLastCalledWith(
        'GET',
        '/batches?page=1&pageSize=25&query=KD-250',
      ),
    );
  });

  it('refuses expiry <= production date on client and records valid goods received via POST /batches', async () => {
    const user = userEvent.setup();
    vi.mocked(clientApi.callApi)
      .mockResolvedValueOnce(SAMPLE_BATCH)
      .mockResolvedValueOnce({ items: [SAMPLE_BATCH], page: 1, pageSize: 25, total: 1 });

    render(
      <BatchesView
        initialBatches={{ items: [], page: 1, pageSize: 25, total: 0 }}
        products={[PRODUCT]}
        suppliers={[SUPPLIER]}
      />,
    );

    await user.click(screen.getAllByRole('button', { name: 'Record goods received' })[0]!);
    const dialog = screen.getByRole('dialog');

    await user.type(within(dialog).getByLabelText(/Quantity received/i), '50');
    await user.type(within(dialog).getByLabelText(/Purchase price/i), '210');
    await user.type(within(dialog).getByLabelText(/Production date/i), '2026-12-10');
    await user.type(within(dialog).getByLabelText(/Expiry date/i), '2026-12-09');
    await user.click(within(dialog).getByRole('button', { name: 'Record batch' }));

    expect(within(dialog).getByText(/after production date/i)).toBeVisible();
    expect(clientApi.callApi).not.toHaveBeenCalled();

    await user.clear(within(dialog).getByLabelText(/Expiry date/i));
    await user.type(within(dialog).getByLabelText(/Expiry date/i), '2027-03-01');
    await user.click(within(dialog).getByRole('button', { name: 'Record batch' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(clientApi.callApi).toHaveBeenCalledWith(
      'POST',
      '/batches',
      expect.objectContaining({
        productId: PRODUCT.id,
        supplierId: SUPPLIER.id,
        qtyReceived: 50,
        purchasePrice: 210,
        productionDate: '2026-12-10',
        expiryDate: '2027-03-01',
      }),
    );
  });
});
