// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MyOrdersView } from '../app/(shop)/my-orders/my-orders-view';
import { listOrders, readDetails, rememberOrder, saveDetails } from '../lib/my-orders';

const lookUpOrders = vi.fn();
vi.mock('../app/(shop)/my-orders/actions', () => ({
  lookUpOrders: (...a: unknown[]) => lookUpOrders(...a),
}));

const TOKEN = 'a'.repeat(43);

beforeEach(() => {
  window.localStorage.clear();
  lookUpOrders.mockReset();
});

describe('W8 My orders page', () => {
  it('shows a saved order with its live status, total, date and Track link', async () => {
    rememberOrder({ trackingToken: TOKEN, orderNumber: 'WO-2026-00042' }, new Date('2026-12-05'));
    lookUpOrders.mockResolvedValue([
      {
        token: TOKEN,
        kind: 'ok',
        status: 'handed_to_courier',
        total: 1230,
        orderNumber: 'WO-2026-00042',
      },
    ]);
    render(<MyOrdersView />);

    expect(
      screen.getByRole('heading', { level: 1, name: 'My orders on this device' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'Orders are saved on this device only. Use the link in your SMS on another phone.',
      ),
    ).toBeInTheDocument();

    const order = await screen.findByRole('article', { name: 'Order WO-2026-00042' });
    expect(await within(order).findByText('With courier')).toBeInTheDocument();
    expect(within(order).getByText('Rs 1,230.00')).toBeInTheDocument();
    expect(within(order).getByText('Placed 5 Dec 2026')).toBeInTheDocument();
    expect(within(order).getByRole('link', { name: /Track/ })).toHaveAttribute(
      'href',
      `/track/${TOKEN}`,
    );
    // The tracking answer has no items, so there is nothing to "order again" from.
    expect(screen.queryByRole('button', { name: /Order again/ })).not.toBeInTheDocument();
    expect(lookUpOrders).toHaveBeenCalledWith([TOKEN]);
  });

  it('still lists the order when its status cannot be read', async () => {
    rememberOrder({ trackingToken: TOKEN, orderNumber: 'WO-2026-00042' });
    lookUpOrders.mockRejectedValue(new Error('offline'));
    render(<MyOrdersView />);
    expect(await screen.findByText('Status not available right now')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Track/ })).toHaveAttribute('href', `/track/${TOKEN}`);
  });

  it('shows the empty state with a link to the catalogue, and asks the server for nothing', async () => {
    render(<MyOrdersView />);
    expect(await screen.findByText('No orders on this device yet')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Browse our products' })).toHaveAttribute(
      'href',
      '/catalogue',
    );
    expect(screen.queryByRole('button', { name: 'Forget this device' })).not.toBeInTheDocument();
    expect(lookUpOrders).not.toHaveBeenCalled();
  });

  it('"Forget this device" clears the saved orders and the saved details', async () => {
    rememberOrder({ trackingToken: TOKEN, orderNumber: 'WO-2026-00042' });
    saveDetails({ customerName: 'N', phone: '0771234567', email: '', addressLine: 'A', city: 'C' });
    lookUpOrders.mockResolvedValue([]);
    render(<MyOrdersView />);

    await userEvent.click(await screen.findByRole('button', { name: 'Forget this device' }));

    expect(listOrders()).toEqual([]);
    expect(readDetails()).toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent(/no longer remembers/);
    expect(screen.getByText('No orders on this device yet')).toBeInTheDocument();
  });
});

describe('W8 order lookup (server action)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('checks the tokens, asks the tracking route, and keeps going when one order fails', async () => {
    const { lookUpOrders: realLookUp } = await vi.importActual<
      typeof import('../app/(shop)/my-orders/actions')
    >('../app/(shop)/my-orders/actions');
    const other = 'b'.repeat(43);
    const fetchMock = vi.fn(async (url: string) =>
      url.includes(TOKEN)
        ? new Response(
            JSON.stringify({
              orderNumber: 'WO-2026-00042',
              status: 'new',
              paymentMethod: 'cod',
              paymentStatus: 'pending',
              total: 680,
              courierName: null,
              trackingNumber: null,
              courierTrackingUrl: null,
              updatedAt: '2026-12-05T10:00:00.000Z',
            }),
            { status: 200 },
          )
        : new Response('{}', { status: 500 }),
    );
    vi.stubGlobal('fetch', fetchMock);

    expect(await realLookUp([TOKEN, other, 'not a token'])).toEqual([
      { token: TOKEN, kind: 'ok', status: 'new', total: 680, orderNumber: 'WO-2026-00042' },
      { token: other, kind: 'unavailable' },
    ]);
    // Only the two valid tokens reached the API, through the tracking route.
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[0]![0])).toContain(`/web-orders/track?token=${TOKEN}`);
    expect(await realLookUp('nope')).toEqual([]);
  });
});
