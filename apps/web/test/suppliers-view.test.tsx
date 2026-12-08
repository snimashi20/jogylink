// @vitest-environment jsdom
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupplierResponse } from '@jogylink/shared';
import { SuppliersView } from '../app/(admin)/suppliers/suppliers-view';
import { ApiError } from '../lib/client-api';
import * as clientApi from '../lib/client-api';

vi.mock('../lib/client-api', async () => {
  const actual = await vi.importActual<typeof import('../lib/client-api')>('../lib/client-api');
  return { ...actual, callApi: vi.fn() };
});

const SUPPLIER_ONE: SupplierResponse = {
  id: '11111111-1111-4111-8111-111111111111',
  code: 'SUP-001',
  name: 'Ruhunu Sweet Producers',
  contactPerson: 'Kamal Perera',
  phone: '0771234567',
  email: 'kamal@ruhunu.lk',
  address: 'Matara',
  deliveryMethod: 'doorstep',
  returnTerms: '7-day exchange',
  leadTimeDays: 3,
  qualityRating: 5,
  qualityNotes: 'Consistent freshness',
  ratingUpdatedAt: new Date('2026-12-01T10:00:00.000Z'),
  isActive: true,
  createdAt: new Date('2026-12-01T10:00:00.000Z'),
  updatedAt: new Date('2026-12-01T10:00:00.000Z'),
};

describe('SuppliersView (A5)', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('shows EmptyState when there are no suppliers yet', () => {
    render(<SuppliersView initialSuppliers={{ items: [], page: 1, pageSize: 25, total: 0 }} />);
    expect(screen.getByRole('heading', { name: 'No suppliers added yet' })).toBeVisible();
  });

  it('renders supplier rows with delivery, rating and status chips, and filters via the API', async () => {
    const user = userEvent.setup();
    vi.mocked(clientApi.callApi)
      .mockResolvedValueOnce({ items: [], page: 1, pageSize: 25, total: 0 })
      .mockResolvedValueOnce({ items: [SUPPLIER_ONE], page: 1, pageSize: 25, total: 1 });

    render(
      <SuppliersView
        initialSuppliers={{ items: [SUPPLIER_ONE], page: 1, pageSize: 25, total: 1 }}
      />,
    );

    const table = screen.getByRole('table');
    expect(within(table).getByRole('link', { name: 'Ruhunu Sweet Producers' })).toHaveAttribute(
      'href',
      `/suppliers/${SUPPLIER_ONE.id}`,
    );
    expect(within(table).getByText('Doorstep')).toBeVisible();
    expect(within(table).getByText('5 / 5')).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Courier' }));
    expect(clientApi.callApi).toHaveBeenCalledWith(
      'GET',
      '/suppliers?page=1&pageSize=25&deliveryMethod=courier&active=true',
    );
    expect(screen.getByRole('heading', { name: 'No suppliers match these filters' })).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'All methods' }));
    await user.type(screen.getByLabelText('Search suppliers'), 'Ruhunu');
    await waitFor(() => {
      expect(clientApi.callApi).toHaveBeenLastCalledWith(
        'GET',
        '/suppliers?page=1&pageSize=25&query=Ruhunu&active=true',
      );
    });
  });

  it('adds a supplier, puts 409 duplicate-code errors on the code field, and deactivates with confirmation', async () => {
    const user = userEvent.setup();
    vi.mocked(clientApi.callApi)
      .mockRejectedValueOnce(new ApiError(409, 'A supplier with this code already exists'))
      .mockResolvedValueOnce(SUPPLIER_ONE)
      .mockResolvedValueOnce({ items: [SUPPLIER_ONE], page: 1, pageSize: 25, total: 1 })
      .mockResolvedValueOnce({ ...SUPPLIER_ONE, isActive: false })
      .mockResolvedValueOnce({ items: [], page: 1, pageSize: 25, total: 0 });

    render(
      <SuppliersView
        initialSuppliers={{ items: [SUPPLIER_ONE], page: 1, pageSize: 25, total: 1 }}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Add supplier' }));
    const dialog = screen.getByRole('dialog');
    await user.type(within(dialog).getByLabelText(/Supplier code/i), 'sup-001');
    await user.type(within(dialog).getByLabelText(/Supplier name/i), 'New Sweets');
    await user.click(within(dialog).getByRole('button', { name: 'Add supplier' }));

    expect(await within(dialog).findByText(/already exists/i)).toBeVisible();

    await user.clear(within(dialog).getByLabelText(/Supplier code/i));
    await user.type(within(dialog).getByLabelText(/Supplier code/i), 'sup-002');
    await user.click(within(dialog).getByRole('button', { name: 'Add supplier' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(clientApi.callApi).toHaveBeenCalledWith(
      'POST',
      '/suppliers',
      expect.objectContaining({ code: 'SUP-002', name: 'New Sweets' }),
    );

    await user.click(within(screen.getByRole('table')).getByRole('button', { name: 'Deactivate' }));
    const confirm = screen.getByRole('dialog');
    expect(
      within(confirm).getByRole('heading', { name: 'Deactivate Ruhunu Sweet Producers?' }),
    ).toBeVisible();
    await user.click(within(confirm).getByRole('button', { name: 'Deactivate' }));

    await waitFor(() =>
      expect(clientApi.callApi).toHaveBeenCalledWith('PATCH', `/suppliers/${SUPPLIER_ONE.id}`, {
        isActive: false,
      }),
    );
  });
});
