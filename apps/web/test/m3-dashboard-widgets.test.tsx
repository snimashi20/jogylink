// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const apiGet = vi.fn();
const apiPost = vi.fn();
vi.mock('../lib/server-api', () => ({
  apiGet: (...args: unknown[]) => apiGet(...args),
  apiPost: (...args: unknown[]) => apiPost(...args),
}));

const { BelowReorderWidget, ExpiringSoonWidget } = await import('../components/m3-dashboard-widgets');

beforeEach(() => {
  apiGet.mockReset();
  apiPost.mockReset();
  apiPost.mockResolvedValue(undefined);
});

describe('ExpiringSoonWidget', () => {
  it('shows the open expiry count and the most urgent batch', async () => {
    apiGet.mockResolvedValue({
      items: [
        {
          productName: 'Aasmi Pack 10',
          stage: 'blocked',
          details: { daysRemaining: 0 },
        },
      ],
      page: 1,
      pageSize: 100,
      total: 12,
    });

    render(await ExpiringSoonWidget());

    expect(apiPost).toHaveBeenCalledWith('/stock-alerts/recalculate');
    expect(screen.getByRole('region', { name: 'Expiring soon' })).toBeInTheDocument();
    expect(screen.getByText('12')).toBeInTheDocument();
    expect(
      screen.getByText('12 batches need a decision. Most urgent: Aasmi Pack 10 · expires today'),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open expiry alerts' })).toHaveAttribute(
      'href',
      '/admin/alerts/expiry',
    );
  });

  it('says when no batch is close to expiry', async () => {
    apiGet.mockResolvedValue({ items: [], page: 1, pageSize: 100, total: 0 });
    render(await ExpiringSoonWidget());
    expect(screen.getByText('No batches are close to their expiry date.')).toBeInTheDocument();
  });

  it('keeps the rest of the dashboard up when the API fails', async () => {
    apiPost.mockRejectedValue(new Error('down'));
    render(await ExpiringSoonWidget());
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Could not load expiry alerts. Refresh the page to try again.',
    );
  });
});

describe('BelowReorderWidget', () => {
  it('counts products below the reorder level and the suggested units', async () => {
    apiGet.mockResolvedValue({
      today: '2026-12-11',
      windowDays: 28,
      daysOfHistory: 28,
      groups: [
        {
          supplierId: 's1',
          supplierName: 'Nuwan Traders',
          lines: [
            { suggestedQty: 20 },
            { suggestedQty: 5 },
          ],
        },
        {
          supplierId: null,
          supplierName: null,
          lines: [{ suggestedQty: 8 }],
        },
      ],
      unplanned: [],
    });

    render(await BelowReorderWidget());

    expect(apiGet).toHaveBeenCalledWith('/reorder', expect.any(Function));
    expect(screen.getByText('3')).toBeInTheDocument();
    expect(
      screen.getByText('33 units suggested across 2 suppliers'),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'See what to order' })).toHaveAttribute(
      'href',
      '/admin/purchase-orders/reorder',
    );
  });

  it('says when every product is above its reorder level', async () => {
    apiGet.mockResolvedValue({
      today: '2026-12-11',
      windowDays: 28,
      daysOfHistory: 28,
      groups: [],
      unplanned: [],
    });
    render(await BelowReorderWidget());
    expect(screen.getByText('Every product is above its reorder level.')).toBeInTheDocument();
  });
});
