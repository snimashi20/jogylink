// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PurchaseBySupplierSection } from '../components/m2-report-section';
import { apiGet } from '../lib/server-api';

vi.mock('../lib/server-api', () => ({
  apiGet: vi.fn(),
}));

const RANGE = { range: '30d' as const, from: '2026-11-09', to: '2026-12-08' };

describe('PurchaseBySupplierSection (M2 A12 Report)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders supplier purchase rows, link to supplier detail, and grand totals', async () => {
    vi.mocked(apiGet).mockResolvedValueOnce({
      from: RANGE.from,
      to: RANGE.to,
      rows: [
        {
          supplierId: '11111111-1111-4111-8111-111111111111',
          supplierCode: 'SUP-RUHUNU',
          supplierName: 'Ruhunu Sweets (Matara)',
          isActive: true,
          batchCount: 3,
          heldBatchCount: 1,
          totalUnitsReceived: 120,
          totalPurchaseCost: 18600.5,
          avgUnitCost: 155,
        },
        {
          supplierId: '22222222-2222-4222-8222-222222222222',
          supplierCode: 'SUP-OLD',
          supplierName: 'Old Village Bakers',
          isActive: false,
          batchCount: 1,
          heldBatchCount: 0,
          totalUnitsReceived: 20,
          totalPurchaseCost: 2400,
          avgUnitCost: 120,
        },
      ],
      totalBatches: 4,
      totalHeldBatches: 1,
      totalUnitsReceived: 140,
      totalPurchaseCost: 21000.5,
    });

    render(await PurchaseBySupplierSection({ range: RANGE }));

    expect(apiGet).toHaveBeenCalledWith(
      '/suppliers/analytics/purchase-costs?from=2026-11-09&to=2026-12-08',
      expect.any(Function),
    );
    expect(screen.getByRole('region', { name: 'Purchase cost by supplier' })).toBeVisible();

    const ruhunuLink = screen.getByRole('link', { name: 'Ruhunu Sweets (Matara)' });
    expect(ruhunuLink).toHaveAttribute('href', '/suppliers/11111111-1111-4111-8111-111111111111');
    expect(screen.getByText('Inactive')).toBeVisible();

    const table = screen.getByRole('table');
    expect(within(table).getByText('SUP-RUHUNU')).toBeVisible();
    expect(within(table).getByText('Rs 18,600.50')).toBeVisible();
    expect(within(table).getByText('Total (2 suppliers)')).toBeVisible();
    expect(within(table).getByText('Rs 21,000.50')).toBeVisible();
  });

  it('renders an empty state when no deliveries fall inside the selected date range', async () => {
    vi.mocked(apiGet).mockResolvedValueOnce({
      from: RANGE.from,
      to: RANGE.to,
      rows: [],
      totalBatches: 0,
      totalHeldBatches: 0,
      totalUnitsReceived: 0,
      totalPurchaseCost: 0,
    });

    render(await PurchaseBySupplierSection({ range: RANGE }));
    expect(
      screen.getByText(/No supplier batch deliveries recorded between 2026-11-09 and 2026-12-08/),
    ).toBeVisible();
  });

  it('renders an inline error state when the API fails without crashing the page', async () => {
    vi.mocked(apiGet).mockRejectedValueOnce(new Error('Network down'));

    render(await PurchaseBySupplierSection({ range: RANGE }));
    expect(screen.getByRole('alert')).toHaveTextContent(
      /Could not load purchase cost by supplier report/i,
    );
  });

  it('rethrows Next redirect errors so session redirects still work', async () => {
    const redirectErr = Object.assign(new Error('NEXT_REDIRECT'), {
      digest: 'NEXT_REDIRECT;replace;/login;307;',
    });
    vi.mocked(apiGet).mockRejectedValueOnce(redirectErr);

    await expect(PurchaseBySupplierSection({ range: RANGE })).rejects.toThrow('NEXT_REDIRECT');
  });
});
