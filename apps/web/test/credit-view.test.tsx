// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { AgeingReportResponse, AgeingReportRow } from '@jogylink/shared';
import { CreditView } from '../app/admin/credit/credit-view';

vi.mock('next/navigation', () => ({ usePathname: () => '/admin/credit' }));

const buckets = (over: Partial<AgeingReportRow['buckets']> = {}) => ({
  not_due: 0,
  days_1_30: 0,
  days_31_60: 0,
  days_61_90: 0,
  days_90_plus: 0,
  ...over,
});

const shop = (over: Partial<AgeingReportRow> = {}): AgeingReportRow => ({
  shopId: '11111111-1111-4111-8111-111111111111',
  code: 'SH-001',
  name: 'Nimal Stores',
  outstanding: 1350,
  buckets: buckets({ days_1_30: 1350 }),
  oldestOverdueDays: 12,
  ...over,
});

const report = (shops: AgeingReportRow[]): AgeingReportResponse => {
  const totals = buckets();
  for (const s of shops) {
    for (const key of Object.keys(totals) as (keyof typeof totals)[]) {
      totals[key] += s.buckets[key];
    }
  }
  return {
    asOf: new Date('2026-11-26T04:00:00Z'),
    totals,
    totalOutstanding: shops.reduce((sum, s) => sum + s.outstanding, 0),
    shops,
  };
};

describe('CreditView', () => {
  it('lists each shop with what it owes and how overdue it is', () => {
    render(<CreditView report={report([shop()])} overdueOnly={false} />);

    const row = screen.getByRole('row', { name: /Nimal Stores/ });
    // Twice on the row: what is outstanding, and the one bucket it sits in.
    expect(within(row).getAllByText('Rs 1,350.00')).toHaveLength(2);
    expect(within(row).getByText(/12 days/)).toBeInTheDocument();
    expect(within(row).getByRole('link', { name: 'Nimal Stores' })).toHaveAttribute(
      'href',
      '/admin/credit/11111111-1111-4111-8111-111111111111',
    );
  });

  it('writes an empty ageing bucket as a dash, so the figures that matter stand out', () => {
    render(<CreditView report={report([shop()])} overdueOnly={false} />);

    const row = screen.getByRole('row', { name: /Nimal Stores/ });
    // Four buckets are zero; only the 1-30 column carries the debt.
    expect(within(row).getAllByText('—')).toHaveLength(4);
  });

  it('totals only what is overdue in the overdue tile, not the whole balance', () => {
    const rows = [
      shop({ outstanding: 1000, buckets: buckets({ not_due: 1000 }), oldestOverdueDays: null }),
      shop({
        shopId: '22222222-2222-4222-8222-222222222222',
        code: 'SH-002',
        name: 'Sunil Traders',
        outstanding: 500,
        buckets: buckets({ days_31_60: 500 }),
        oldestOverdueDays: 45,
      }),
    ];
    render(<CreditView report={report(rows)} overdueOnly={false} />);

    const total = screen.getByRole('region', { name: 'Total outstanding' });
    expect(within(total).getByText('Rs 1,500.00')).toBeInTheDocument();

    // The overdue tile counts the overdue buckets only — not the Rs 1,000 still within term.
    const overdue = screen.getByRole('region', { name: 'Overdue' });
    expect(within(overdue).getByText('Rs 500.00')).toBeInTheDocument();
    expect(within(overdue).getByText(/1 shop is past the due date/)).toBeInTheDocument();
  });

  it('can be narrowed to overdue shops, which is what the owner chases', async () => {
    const rows = [
      shop({
        name: 'Within Term Stores',
        oldestOverdueDays: null,
        buckets: buckets({ not_due: 900 }),
      }),
      shop({
        shopId: '22222222-2222-4222-8222-222222222222',
        name: 'Late Stores',
        oldestOverdueDays: 95,
        buckets: buckets({ days_90_plus: 700 }),
      }),
    ];
    render(<CreditView report={report(rows)} overdueOnly={false} />);
    expect(screen.getByRole('row', { name: /Within Term Stores/ })).toBeInTheDocument();

    await userEvent.click(screen.getByRole('checkbox', { name: /Overdue shops only/ }));

    expect(screen.queryByRole('row', { name: /Within Term Stores/ })).not.toBeInTheDocument();
    expect(screen.getByRole('row', { name: /Late Stores/ })).toBeInTheDocument();
  });

  it('starts filtered when the dashboard sent the owner here to chase overdue shops', () => {
    const rows = [
      shop({
        name: 'Within Term Stores',
        oldestOverdueDays: null,
        buckets: buckets({ not_due: 900 }),
      }),
      shop({ shopId: '22222222-2222-4222-8222-222222222222', name: 'Late Stores' }),
    ];
    render(<CreditView report={report(rows)} overdueOnly />);

    expect(screen.queryByRole('row', { name: /Within Term Stores/ })).not.toBeInTheDocument();
    expect(screen.getByRole('row', { name: /Late Stores/ })).toBeInTheDocument();
  });

  it('searches by name and by shop code', async () => {
    const rows = [
      shop(),
      shop({
        shopId: '22222222-2222-4222-8222-222222222222',
        code: 'SH-002',
        name: 'Sunil Traders',
      }),
    ];
    render(<CreditView report={report(rows)} overdueOnly={false} />);

    await userEvent.type(screen.getByRole('searchbox', { name: /Search shops/ }), 'sh-002');
    expect(screen.queryByRole('row', { name: /Nimal Stores/ })).not.toBeInTheDocument();
    expect(screen.getByRole('row', { name: /Sunil Traders/ })).toBeInTheDocument();
  });

  it('says plainly when no shop owes anything, rather than showing an empty table', () => {
    render(<CreditView report={report([])} overdueOnly={false} />);

    expect(screen.getByText('Nothing is owed')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('tells the owner when a search matches nothing, and how to widen it', async () => {
    render(<CreditView report={report([shop()])} overdueOnly={false} />);

    await userEvent.type(screen.getByRole('searchbox', { name: /Search shops/ }), 'zzz');
    expect(
      within(screen.getByRole('table')).getByText(/No shop matches this search/),
    ).toBeInTheDocument();
  });
});
