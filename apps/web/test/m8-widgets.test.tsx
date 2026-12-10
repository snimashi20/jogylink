// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ChannelProfitSection, NewWebsiteOrdersWidget } from '../components/m8-widgets';
import { apiGet } from '../lib/server-api';

vi.mock('../lib/server-api', () => ({ apiGet: vi.fn() }));

const RANGE = { range: '30d' as const, from: '2026-11-11', to: '2026-12-10' };

const summary = (over: object = {}) => ({
  from: RANGE.from,
  to: RANGE.to,
  ordersInRange: 6,
  valueInRange: 4950,
  codOrders: 4,
  cardOrders: 2,
  awaitingConfirmation: 3,
  ...over,
});

const row = (channel: 'shops' | 'website', over: object = {}) => ({
  channel,
  transactions: 1,
  unitsSold: 20,
  revenue: 3000,
  estimatedCost: 2400,
  grossProfit: 600,
  marginPercent: 20,
  revenueSharePercent: 84.5,
  linesWithoutCost: 0,
  ...over,
});

beforeEach(() => vi.clearAllMocks());

describe('NewWebsiteOrdersWidget (M8, dashboard)', () => {
  it('shows the order count, value, payment split and a link to orders waiting', async () => {
    vi.mocked(apiGet).mockResolvedValueOnce(summary());
    render(await NewWebsiteOrdersWidget({ range: RANGE }));

    expect(apiGet).toHaveBeenCalledWith(
      '/web-orders/analytics/summary?from=2026-11-11&to=2026-12-10',
      expect.any(Function),
    );
    const card = screen.getByRole('region', { name: 'New website orders' });
    expect(within(card).getByText('6')).toBeVisible();
    expect(within(card).getByText(/Rs 4,950.00 in sweets/)).toBeVisible();
    expect(within(card).getByText(/4 cash on delivery, 2 card/)).toBeVisible();
    expect(within(card).getByRole('link', { name: '3 waiting to be confirmed' })).toHaveAttribute(
      'href',
      '/admin/web-orders?status=new',
    );
  });

  it('says so when there are no orders, but still points at orders waiting', async () => {
    vi.mocked(apiGet).mockResolvedValueOnce(
      summary({
        ordersInRange: 0,
        valueInRange: 0,
        codOrders: 0,
        cardOrders: 0,
        awaitingConfirmation: 1,
      }),
    );
    render(await NewWebsiteOrdersWidget({ range: RANGE }));
    expect(screen.getByText(/No website orders in this period/)).toBeVisible();
    expect(screen.getByRole('link', { name: '1 waiting to be confirmed' })).toBeVisible();
  });

  it('shows an error card when the API fails', async () => {
    vi.mocked(apiGet).mockRejectedValueOnce(new Error('down'));
    render(await NewWebsiteOrdersWidget({ range: RANGE }));
    expect(screen.getByRole('alert')).toHaveTextContent('Could not load website orders');
  });
});

describe('ChannelProfitSection (M8, reports)', () => {
  it('lists both channels with a total, and warns when a website cost is unknown', async () => {
    vi.mocked(apiGet).mockResolvedValueOnce({
      from: RANGE.from,
      to: RANGE.to,
      rows: [
        row('shops'),
        row('website', {
          transactions: 2,
          unitsSold: 3,
          revenue: 550,
          estimatedCost: 240,
          grossProfit: 310,
          marginPercent: 56.4,
          revenueSharePercent: 15.5,
          linesWithoutCost: 1,
        }),
      ],
      totalRevenue: 3550,
      totalGrossProfit: 910,
    });
    render(await ChannelProfitSection({ range: RANGE }));

    expect(apiGet).toHaveBeenCalledWith(
      '/web-orders/analytics/channels?from=2026-11-11&to=2026-12-10',
      expect.any(Function),
    );
    const shops = screen.getByRole('row', { name: /Shops \(lorry routes\)/ });
    expect(within(shops).getByText('Rs 3,000.00')).toBeVisible();
    expect(within(shops).getByText('20.0%')).toBeVisible();
    const web = screen.getByRole('row', { name: /^Website/ });
    expect(within(web).getByText('Rs 310.00')).toBeVisible();
    expect(within(web).getByText('15.5%')).toBeVisible();
    const total = screen.getByRole('row', { name: /Total/ });
    expect(within(total).getByText('Rs 3,550.00')).toBeVisible();
    expect(within(total).getByText('Rs 910.00')).toBeVisible();
    expect(screen.getByRole('note')).toHaveTextContent(/1 website line has no purchase price/);
  });

  it('shows a negative profit in red with a minus sign', async () => {
    vi.mocked(apiGet).mockResolvedValueOnce({
      from: RANGE.from,
      to: RANGE.to,
      rows: [
        row('shops', { grossProfit: -50, marginPercent: -1.7 }),
        row('website', {
          revenue: 0,
          estimatedCost: 0,
          grossProfit: 0,
          marginPercent: 0,
          revenueSharePercent: 0,
          transactions: 0,
          unitsSold: 0,
        }),
      ],
      totalRevenue: 3000,
      totalGrossProfit: -50,
    });
    render(await ChannelProfitSection({ range: RANGE }));
    expect(screen.getAllByText('-Rs 50.00')[0]).toHaveClass('text-alarm');
    expect(screen.queryByRole('note')).toBeNull();
  });

  it('says so when nothing was sold in the range', async () => {
    vi.mocked(apiGet).mockResolvedValueOnce({
      from: RANGE.from,
      to: RANGE.to,
      rows: [row('shops', { revenue: 0 }), row('website', { revenue: 0 })],
      totalRevenue: 0,
      totalGrossProfit: 0,
    });
    render(await ChannelProfitSection({ range: RANGE }));
    expect(screen.getByText(/No shop sales or website orders/)).toBeVisible();
  });
});
