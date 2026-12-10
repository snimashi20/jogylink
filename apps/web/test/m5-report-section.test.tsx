// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SellersAndProfitSection } from '../components/m5-report-section';
import { apiGet } from '../lib/server-api';

vi.mock('../lib/server-api', () => ({
  apiGet: vi.fn(),
}));

const RANGE = { range: '30d' as const, from: '2026-11-09', to: '2026-12-08' };

describe('SellersAndProfitSection (M5 A12 Report)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders product profit rows including negative margin formatting', async () => {
    const rows = [
      {
        productId: '11111111-1111-4111-8111-111111111111',
        sku: 'KD-250',
        productName: 'Kalu Dodol 250g',
        batchCode: 'B-20260815',
        priceType: 'wholesale' as const,
        unitsSold: 40,
        revenue: 6000,
        estimatedCost: 4500,
        grossProfit: 1500,
        marginPercent: 25,
      },
      {
        productId: '22222222-2222-4222-8222-222222222222',
        sku: 'AL-12',
        productName: 'Aluwa Pack 12',
        batchCode: 'B-20260902',
        priceType: 'retail' as const,
        unitsSold: 5,
        revenue: 800,
        estimatedCost: 1000,
        grossProfit: -200,
        marginPercent: -25,
      },
    ];

    vi.mocked(apiGet).mockResolvedValueOnce({
      from: RANGE.from,
      to: RANGE.to,
      rows,
      bestSellers: rows,
      worstSellers: [...rows].reverse(),
    });

    render(await SellersAndProfitSection({ range: RANGE }));

    expect(apiGet).toHaveBeenCalledWith(
      '/sales/analytics/products?from=2026-11-09&to=2026-12-08',
      expect.any(Function),
    );
    expect(
      screen.getByRole('region', { name: 'Best and worst sellers, profit per product' }),
    ).toBeVisible();

    const table = screen.getByRole('table');
    expect(within(table).getByText('Kalu Dodol 250g')).toBeVisible();
    expect(within(table).getByText('B-20260815')).toBeVisible();
    expect(within(table).getByText('Rs 6,000.00')).toBeVisible();
    expect(within(table).getByText('Rs 1,500.00')).toBeVisible();
    expect(within(table).getByText('25.0%')).toBeVisible();
    expect(within(table).getByText('-Rs 200.00')).toBeVisible();
    expect(within(table).getByText('-25.0%')).toBeVisible();
  });

  it('renders an empty state when no product sales exist in the date range', async () => {
    vi.mocked(apiGet).mockResolvedValueOnce({
      from: RANGE.from,
      to: RANGE.to,
      rows: [],
      bestSellers: [],
      worstSellers: [],
    });

    render(await SellersAndProfitSection({ range: RANGE }));
    expect(
      screen.getByText('No product sales recorded between 2026-11-09 and 2026-12-08.'),
    ).toBeVisible();
  });

  it('renders an inline error state when the API fails', async () => {
    vi.mocked(apiGet).mockRejectedValueOnce(new Error('API failed'));

    render(await SellersAndProfitSection({ range: RANGE }));
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Could not load product profitability report.',
    );
  });

  it('rethrows Next.js redirect errors', async () => {
    const redirectErr = Object.assign(new Error('NEXT_REDIRECT'), {
      digest: 'NEXT_REDIRECT;replace;/login;307;',
    });
    vi.mocked(apiGet).mockRejectedValueOnce(redirectErr);

    await expect(SellersAndProfitSection({ range: RANGE })).rejects.toThrow('NEXT_REDIRECT');
  });
});
