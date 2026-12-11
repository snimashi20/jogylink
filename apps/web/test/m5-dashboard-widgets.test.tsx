// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SalesSummaryResponse } from '@jogylink/shared';

const apiGet = vi.fn();
vi.mock('../lib/server-api', () => ({ apiGet: (...args: unknown[]) => apiGet(...args) }));

const { TodaysSalesWidget, CashCollectedWidget } =
  await import('../components/m5-dashboard-widgets');

const RANGE = { range: '30d' as const, from: '2026-11-09', to: '2026-12-08' };

const salesSummary = (over: Partial<SalesSummaryResponse> = {}): SalesSummaryResponse => ({
  from: RANGE.from,
  to: RANGE.to,
  salesCount: 3,
  totalNetSales: 12500.5,
  totalCashCollected: 8000,
  totalCreditIssued: 4500.5,
  totalReturnsDeducted: 300,
  ...over,
});

beforeEach(() => {
  apiGet.mockReset();
});

describe('M5 Dashboard Widgets (A1)', () => {
  it('renders TodaysSalesWidget with totals and plural receipt count', async () => {
    apiGet.mockResolvedValue(salesSummary());
    render(await TodaysSalesWidget({ range: RANGE }));

    expect(apiGet).toHaveBeenCalledWith(
      '/sales/analytics/summary?from=2026-11-09&to=2026-12-08',
      expect.any(Function),
    );
    expect(screen.getByRole('region', { name: "Last 30 days' sales" })).toBeInTheDocument();
    expect(screen.getByText('Rs 12,500.50')).toBeInTheDocument();
    expect(screen.getByText('3 receipts issued')).toBeInTheDocument();
  });

  it('uses singular receipt label when salesCount is 1', async () => {
    apiGet.mockResolvedValue(salesSummary({ salesCount: 1, totalNetSales: 1500 }));
    render(await TodaysSalesWidget({ range: RANGE }));

    expect(screen.getByText('Rs 1,500.00')).toBeInTheDocument();
    expect(screen.getByText('1 receipt issued')).toBeInTheDocument();
  });

  it('renders empty state for TodaysSalesWidget when no sales exist', async () => {
    apiGet.mockResolvedValue(
      salesSummary({
        salesCount: 0,
        totalNetSales: 0,
        totalCashCollected: 0,
        totalCreditIssued: 0,
      }),
    );
    render(await TodaysSalesWidget({ range: RANGE }));

    expect(
      screen.getByText('No POS sales recorded in this period (2026-11-09 to 2026-12-08).'),
    ).toBeInTheDocument();
  });

  it('renders error state for TodaysSalesWidget when API fails', async () => {
    apiGet.mockRejectedValue(new Error('API 500'));
    render(await TodaysSalesWidget({ range: RANGE }));

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Could not load sales totals. Check that the API is running.',
    );
  });

  it('renders CashCollectedWidget with cash and credit breakdown', async () => {
    apiGet.mockResolvedValue(salesSummary());
    render(await CashCollectedWidget({ range: RANGE }));

    expect(screen.getByRole('region', { name: 'Cash collected' })).toBeInTheDocument();
    expect(screen.getByText('Rs 8,000.00')).toBeInTheDocument();
    expect(screen.getByText('Credit issued: Rs 4,500.50')).toBeInTheDocument();
  });

  it('renders empty and error states for CashCollectedWidget', async () => {
    apiGet.mockResolvedValueOnce(salesSummary({ salesCount: 0, totalCashCollected: 0 }));
    const { unmount } = render(await CashCollectedWidget({ range: RANGE }));
    expect(
      screen.getByText('No cash collected in this period (2026-11-09 to 2026-12-08).'),
    ).toBeInTheDocument();
    unmount();

    apiGet.mockRejectedValueOnce(new Error('Network down'));
    render(await CashCollectedWidget({ range: RANGE }));
    expect(screen.getByRole('alert')).toHaveTextContent('Could not load cash collection figures.');
  });

  it('rethrows Next.js redirect errors instead of swallowing them', async () => {
    const redirectErr = Object.assign(new Error('NEXT_REDIRECT'), {
      digest: 'NEXT_REDIRECT;replace;/login;307;',
    });
    apiGet.mockRejectedValue(redirectErr);

    await expect(TodaysSalesWidget({ range: RANGE })).rejects.toMatchObject({
      digest: 'NEXT_REDIRECT;replace;/login;307;',
    });
    await expect(CashCollectedWidget({ range: RANGE })).rejects.toMatchObject({
      digest: 'NEXT_REDIRECT;replace;/login;307;',
    });
  });
});
