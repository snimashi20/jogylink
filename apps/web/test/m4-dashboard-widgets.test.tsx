// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { StockLocationSplitResponse } from '@jogylink/shared';

const apiGet = vi.fn();
vi.mock('../lib/server-api', () => ({ apiGet: (...args: unknown[]) => apiGet(...args) }));

const { StockLocationSplitWidget } = await import('../components/m4-dashboard-widgets');

const locationSplit = (
  over: Partial<StockLocationSplitResponse> = {},
): StockLocationSplitResponse => ({
  storeUnits: 8,
  lorryUnits: 3,
  totalUnits: 11,
  ...over,
});

beforeEach(() => {
  apiGet.mockReset();
});

describe('StockLocationSplitWidget (A1)', () => {
  it('renders the sellable stock total and location split', async () => {
    apiGet.mockResolvedValue(locationSplit());
    render(await StockLocationSplitWidget());

    expect(apiGet).toHaveBeenCalledWith('/stock/analytics/location-split', expect.any(Function));
    expect(screen.getByRole('region', { name: 'Stock: store and lorry' })).toBeInTheDocument();
    expect(screen.getByText('11 units')).toBeInTheDocument();
    expect(screen.getByText('Store: 8 units · Lorry: 3 units')).toBeInTheDocument();
  });

  it('renders an empty card when there is no sellable stock', async () => {
    apiGet.mockResolvedValue(locationSplit({ storeUnits: 0, lorryUnits: 0, totalUnits: 0 }));
    render(await StockLocationSplitWidget());

    expect(
      screen.getByText('No sellable unheld stock in the store or on the lorry.'),
    ).toBeInTheDocument();
  });

  it('renders an isolated error card when the API call fails', async () => {
    apiGet.mockRejectedValue(new Error('The API answered 500 for /stock/analytics/location-split'));
    render(await StockLocationSplitWidget());

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Could not load the store and lorry stock totals. Check that the API is running.',
    );
  });

  it('rethrows Next.js redirect errors instead of swallowing them into an error card', async () => {
    const redirectErr = Object.assign(new Error('NEXT_REDIRECT'), {
      digest: 'NEXT_REDIRECT;replace;/login;307;',
    });
    apiGet.mockRejectedValue(redirectErr);

    await expect(StockLocationSplitWidget()).rejects.toMatchObject({
      digest: 'NEXT_REDIRECT;replace;/login;307;',
    });
  });
});
