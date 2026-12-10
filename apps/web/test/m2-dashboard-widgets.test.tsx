// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { StockValueResponse } from '@jogylink/shared';

const apiGet = vi.fn();
vi.mock('../lib/server-api', () => ({ apiGet: (...args: unknown[]) => apiGet(...args) }));

const { StockValueWidget } = await import('../components/m2-dashboard-widgets');

const stockValue = (over: Partial<StockValueResponse> = {}): StockValueResponse => ({
  sellableStockValue: 1377.7,
  storeStockValue: 1130.9,
  lorryStockValue: 246.8,
  totalSellableUnits: 8,
  activeBatchCount: 2,
  ...over,
});

beforeEach(() => {
  apiGet.mockReset();
});

describe('StockValueWidget (A1)', () => {
  it('renders total sellable value with Store/Lorry breakdown, units and active batches', async () => {
    apiGet.mockResolvedValue(stockValue());
    render(await StockValueWidget());

    expect(apiGet).toHaveBeenCalledWith('/batches/analytics/stock-value', expect.any(Function));
    expect(screen.getByRole('region', { name: 'Stock value on hand' })).toBeInTheDocument();
    expect(screen.getByText('Stock value on hand')).toBeInTheDocument();
    expect(screen.getByText('Rs 1,377.70')).toBeInTheDocument();
    expect(
      screen.getByText('Store: Rs 1,130.90 · Lorry: Rs 246.80 (8 units across 2 batches)'),
    ).toBeInTheDocument();
  });

  it('uses singular unit and batch labels when count is 1', async () => {
    apiGet.mockResolvedValue(
      stockValue({
        sellableStockValue: 250,
        storeStockValue: 250,
        lorryStockValue: 0,
        totalSellableUnits: 1,
        activeBatchCount: 1,
      }),
    );
    render(await StockValueWidget());

    expect(screen.getByText('Rs 250.00')).toBeInTheDocument();
    expect(
      screen.getByText('Store: Rs 250.00 · Lorry: Rs 0.00 (1 unit across 1 batch)'),
    ).toBeInTheDocument();
  });

  it('renders an empty card when there is no sellable stock', async () => {
    apiGet.mockResolvedValue(
      stockValue({
        sellableStockValue: 0,
        storeStockValue: 0,
        lorryStockValue: 0,
        totalSellableUnits: 0,
        activeBatchCount: 0,
      }),
    );
    render(await StockValueWidget());

    expect(screen.getByText('Stock value on hand')).toBeInTheDocument();
    expect(
      screen.getByText('No sellable unheld stock in the store or on the lorry.'),
    ).toBeInTheDocument();
  });

  it('renders an isolated error card when the API call fails', async () => {
    apiGet.mockRejectedValue(new Error('The API answered 500 for /batches/analytics/stock-value'));
    render(await StockValueWidget());

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Could not load stock value totals. Check that the API is running.',
    );
  });

  it('rethrows Next.js redirect errors instead of swallowing them into an error card', async () => {
    const redirectErr = Object.assign(new Error('NEXT_REDIRECT'), {
      digest: 'NEXT_REDIRECT;replace;/login;307;',
    });
    apiGet.mockRejectedValue(redirectErr);

    await expect(StockValueWidget()).rejects.toMatchObject({
      digest: 'NEXT_REDIRECT;replace;/login;307;',
    });
  });
});
