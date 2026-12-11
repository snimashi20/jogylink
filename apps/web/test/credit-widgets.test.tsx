// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AgeingReportResponse, CreditSummaryResponse } from '@jogylink/shared';

const apiGet = vi.fn();
vi.mock('../lib/server-api', () => ({ apiGet: (...args: unknown[]) => apiGet(...args) }));

const { CreditAgeingSection, OutstandingCreditWidget, OverdueAccountsWidget } =
  await import('../lib/credit-widgets');

const summary = (over: Partial<CreditSummaryResponse> = {}): CreditSummaryResponse => ({
  asOf: new Date('2026-11-26T04:00:00Z'),
  totalOutstanding: 48250,
  shopsOwing: 37,
  overdueShops: 9,
  overdueOutstanding: 12400,
  ...over,
});

const noBuckets = {
  not_due: 0,
  days_1_30: 0,
  days_31_60: 0,
  days_61_90: 0,
  days_90_plus: 0,
};

const ageing = (over: Partial<AgeingReportResponse> = {}): AgeingReportResponse => ({
  asOf: new Date('2026-11-26T04:00:00Z'),
  totals: { ...noBuckets, days_1_30: 1350 },
  totalOutstanding: 1350,
  shops: [
    {
      shopId: '11111111-1111-4111-8111-111111111111',
      code: 'SH-001',
      name: 'Nimal Stores',
      outstanding: 1350,
      buckets: { ...noBuckets, days_1_30: 1350 },
      oldestOverdueDays: 12,
    },
  ],
  ...over,
});

/** Server components are async functions: await one, then render what it returned. */
async function renderWidget(widget: () => Promise<React.ReactNode>) {
  render(await widget());
}

beforeEach(() => {
  apiGet.mockReset();
});

describe('OutstandingCreditWidget (A1)', () => {
  it('shows the total owed, how many shops owe it, and the date it was taken', async () => {
    apiGet.mockResolvedValue(summary());
    await renderWidget(OutstandingCreditWidget);

    expect(screen.getByText('Rs 48,250.00')).toBeInTheDocument();
    expect(screen.getByText(/owed by 37 shops/)).toBeInTheDocument();
    expect(screen.getByText(/as at 26 Nov 2026/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'See the ledger' })).toHaveAttribute(
      'href',
      '/admin/credit',
    );
  });

  it('says so plainly when nothing is owed', async () => {
    apiGet.mockResolvedValue(summary({ totalOutstanding: 0, shopsOwing: 0, overdueShops: 0 }));
    await renderWidget(OutstandingCreditWidget);

    expect(screen.getByText(/No shop owes anything/)).toBeInTheDocument();
  });

  it('fails as one red card, so the rest of the dashboard still works', async () => {
    apiGet.mockRejectedValue(new Error('The API answered 500 for /credit/summary'));
    await renderWidget(OutstandingCreditWidget);

    expect(screen.getByRole('alert')).toHaveTextContent(/could not be loaded/);
  });
});

describe('OverdueAccountsWidget (A1)', () => {
  it('counts the shops past their due date and the money behind them', async () => {
    apiGet.mockResolvedValue(summary());
    await renderWidget(OverdueAccountsWidget);

    expect(screen.getByText('9')).toBeInTheDocument();
    expect(screen.getByText(/shops are past the due date/)).toBeInTheDocument();
    expect(screen.getByText('Rs 12,400.00')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'See who is overdue' })).toHaveAttribute(
      'href',
      '/admin/credit?only=overdue',
    );
  });

  it('reads as reassurance, not as a zero, when every shop is within its term', async () => {
    apiGet.mockResolvedValue(summary({ overdueShops: 0, overdueOutstanding: 0 }));
    await renderWidget(OverdueAccountsWidget);

    expect(screen.getByText(/Nothing is past its due date/)).toBeInTheDocument();
  });
});

describe('CreditAgeingSection (A12)', () => {
  it('lists each shop with its ageing split and totals the columns', async () => {
    apiGet.mockResolvedValue(ageing());
    await renderWidget(CreditAgeingSection);

    expect(screen.getByRole('link', { name: 'Nimal Stores' })).toHaveAttribute(
      'href',
      '/admin/credit/11111111-1111-4111-8111-111111111111',
    );
    expect(screen.getByRole('rowheader', { name: /All shops/ })).toBeInTheDocument();
    expect(screen.getAllByText('Rs 1,350.00')).toHaveLength(4); // shop row and total, amount and bucket
  });

  it('says the figures are as at now, whatever range the page is showing', async () => {
    apiGet.mockResolvedValue(ageing());
    await renderWidget(CreditAgeingSection);

    expect(screen.getByText(/a debt is owed now, not during a period/)).toBeInTheDocument();
  });

  it('has nothing to age when no shop owes anything', async () => {
    apiGet.mockResolvedValue(ageing({ shops: [], totals: noBuckets, totalOutstanding: 0 }));
    await renderWidget(CreditAgeingSection);

    expect(screen.getByText(/nothing to age/)).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });
});
