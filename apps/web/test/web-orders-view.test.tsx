// @vitest-environment jsdom
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { WebOrderResponse } from '@jogylink/shared';
import { OrderDetail } from '../app/admin/web-orders/order-detail';
import { WebOrdersView } from '../app/admin/web-orders/web-orders-view';

const refresh = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));

const order = (over: Partial<WebOrderResponse> = {}): WebOrderResponse => ({
  id: '11111111-1111-4111-8111-111111111111',
  orderNumber: 'WO-2026-00001',
  status: 'packed',
  customerName: 'Nimali Perera',
  phone: '0771234567',
  email: null,
  addressLine: '12 Temple Road',
  city: 'Horana',
  note: null,
  paymentMethod: 'cod',
  paymentStatus: 'awaiting_collection',
  subtotal: 330,
  deliveryCharge: 350,
  total: 680,
  courierName: null,
  trackingNumber: null,
  courierTrackingUrl: null,
  statusReason: null,
  lines: [
    {
      productId: '22222222-2222-4222-8222-222222222222',
      productName: 'Kalu Dodol 250g',
      quantity: 2,
      unitPrice: 165,
      lineTotal: 330,
    },
  ],
  createdAt: new Date('2026-12-03T05:00:00Z'),
  updatedAt: new Date('2026-12-03T05:00:00Z'),
  ...over,
});

beforeEach(() => {
  vi.unstubAllGlobals();
  refresh.mockClear();
});

describe('A8 Website orders', () => {
  it('shows the chosen order with only the moves the status engine allows', () => {
    render(<OrderDetail order={order()} />);
    const panel = screen.getByRole('region', { name: 'Order WO-2026-00001' });
    expect(within(panel).getByText(/12 Temple Road, Horana/)).toBeInTheDocument();
    expect(within(panel).getByRole('button', { name: 'Hand to courier' })).toBeInTheDocument();
    expect(within(panel).getByRole('button', { name: 'Cancel order' })).toBeInTheDocument();
    expect(within(panel).queryByRole('button', { name: 'Mark delivered' })).toBeNull();
  });

  it('will not hand over without courier details, then sends them', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    render(<OrderDetail order={order()} />);

    await userEvent.click(screen.getByRole('button', { name: 'Hand to courier' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Hand to courier' }));
    expect(
      within(dialog).getByText(/Courier name and tracking number are required/),
    ).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();

    await userEvent.type(within(dialog).getAllByLabelText(/^Courier/)[0]!, 'Domex');
    await userEvent.type(within(dialog).getByLabelText(/^Tracking number/), 'DX1');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Hand to courier' }));

    await waitFor(() => expect(refresh).toHaveBeenCalled());
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/backend/web-orders/11111111-1111-4111-8111-111111111111/status');
    expect(JSON.parse(String(init.body))).toEqual({
      status: 'handed_to_courier',
      courierName: 'Domex',
      trackingNumber: 'DX1',
    });
  });

  it('needs a reason to cancel', async () => {
    vi.stubGlobal('fetch', vi.fn());
    render(<OrderDetail order={order()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Cancel order' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel order' }));
    expect(within(dialog).getByText(/Give a reason/)).toBeInTheDocument();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('says there is nothing more to do for a delivered order whose cash is paid to Jogy', () => {
    render(<OrderDetail order={order({ status: 'delivered', paymentStatus: 'remitted' })} />);
    expect(screen.getByText(/delivered\. Nothing more to do/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Mark cash/ })).toBeNull();
  });

  describe('COD cash', () => {
    it('shows where the cash is', () => {
      render(
        <WebOrdersView
          orders={[order()]}
          total={1}
          codCash={{
            toCollect: { orders: 2, amount: 1360 },
            courierOwes: { orders: 1, amount: 680 },
            remitted: { orders: 3, amount: 2040 },
          }}
        />,
      );
      const cash = screen.getByRole('region', { name: 'Cash on delivery' });
      expect(within(cash).getByText('Rs 1,360.00')).toBeInTheDocument();
      expect(within(cash).getByText('Courier owes Jogy')).toBeInTheDocument();
      expect(within(cash).getByText('Rs 680.00')).toBeInTheDocument();
      expect(within(cash).getByText('3 orders')).toBeInTheDocument();
    });

    it('offers no cash step before delivery', () => {
      render(<OrderDetail order={order({ status: 'in_transit' })} />);
      expect(screen.queryByRole('button', { name: /Mark cash/ })).toBeNull();
    });

    it('marks the cash of a delivered order as collected', async () => {
      // A delivered order also loads its customer problems (GET), so answer each call fresh.
      const fetchMock = vi.fn(
        async (url: string, _init?: RequestInit) =>
          new Response(String(url).endsWith('/problems') ? '[]' : '{}', { status: 200 }),
      );
      vi.stubGlobal('fetch', fetchMock);
      render(<OrderDetail order={order({ status: 'delivered' })} />);
      expect(screen.getByText(/Record the cash when it comes in/)).toBeInTheDocument();

      await userEvent.click(screen.getByRole('button', { name: 'Mark cash collected' }));
      const dialog = await screen.findByRole('dialog');
      expect(dialog).toHaveTextContent('Rs 680.00');
      await userEvent.click(within(dialog).getByRole('button', { name: 'Mark cash collected' }));

      await waitFor(() => expect(refresh).toHaveBeenCalled());
      const [url, init] = fetchMock.mock.calls.find(
        ([, i]) => (i as RequestInit | undefined)?.method === 'PATCH',
      ) as unknown as [string, RequestInit];
      expect(url).toBe('/backend/web-orders/11111111-1111-4111-8111-111111111111/cod-cash');
      expect(init.method).toBe('PATCH');
      expect(JSON.parse(String(init.body))).toEqual({ status: 'collected' });
    });

    it('then marks collected cash as paid to Jogy, and tells the owner who has it', () => {
      render(<OrderDetail order={order({ status: 'delivered', paymentStatus: 'collected' })} />);
      const panel = screen.getByRole('region', { name: 'Order WO-2026-00001' });
      expect(panel).toHaveTextContent('Cash collected by the courier, not yet paid to Jogy');
      expect(within(panel).getByRole('button', { name: 'Mark cash paid to Jogy' })).toBeVisible();
    });

    it('explains a refused change', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(new Response('{"message":"x"}', { status: 409 })),
      );
      render(<OrderDetail order={order({ status: 'delivered' })} />);
      await userEvent.click(screen.getByRole('button', { name: 'Mark cash collected' }));
      const dialog = await screen.findByRole('dialog');
      await userEvent.click(within(dialog).getByRole('button', { name: 'Mark cash collected' }));
      expect(await within(dialog).findByRole('alert')).toHaveTextContent(/changed somewhere else/);
    });
  });

  it('explains an empty filter', () => {
    render(<WebOrdersView orders={[]} total={0} status="returned" />);
    expect(screen.getAllByText('No returned orders.').length).toBeGreaterThan(0);
  });

  it('shows why an order was cancelled', () => {
    render(
      <OrderDetail
        order={order({ status: 'cancelled', statusReason: 'Customer asked to cancel' })}
      />,
    );
    expect(screen.getByText('Why it is cancelled')).toBeInTheDocument();
    expect(screen.getByText('Customer asked to cancel')).toBeInTheDocument();
  });

  it('corrects a mistyped tracking number, sending only what changed', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const withCourier = order({
      status: 'in_transit',
      courierName: 'Domex',
      trackingNumber: 'DX1',
    });
    render(<OrderDetail order={withCourier} />);

    await userEvent.click(screen.getByRole('button', { name: 'Edit courier details' }));
    const dialog = await screen.findByRole('dialog');
    const number = within(dialog).getByLabelText(/^Tracking number/);
    await userEvent.clear(number);
    await userEvent.type(number, 'DX12');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save courier details' }));

    await waitFor(() => expect(refresh).toHaveBeenCalled());
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/backend/web-orders/11111111-1111-4111-8111-111111111111/courier');
    expect(JSON.parse(String(init.body))).toEqual({ trackingNumber: 'DX12' });
  });

  it('does not offer a courier edit before handover', () => {
    render(<OrderDetail order={order()} />);
    expect(screen.queryByRole('button', { name: 'Edit courier details' })).toBeNull();
  });

  it('sends one PATCH even when Enter is pressed again while saving', async () => {
    let finish: (r: Response) => void = () => {};
    const fetchMock = vi.fn(() => new Promise<Response>((r) => (finish = r)));
    vi.stubGlobal('fetch', fetchMock);
    render(<OrderDetail order={order()} />);

    await userEvent.click(screen.getByRole('button', { name: 'Cancel order' }));
    const dialog = await screen.findByRole('dialog');
    const reason = within(dialog).getByLabelText(/^Reason/);
    await userEvent.type(reason, 'Customer asked{Enter}');
    await userEvent.type(reason, '{Enter}');
    expect(fetchMock).toHaveBeenCalledTimes(1);

    finish(new Response('{}', { status: 200 }));
    expect(await screen.findByText('WO-2026-00001 is now cancelled.')).toBeInTheDocument();
  });

  it('tells the owner how to fix a courier link, never raw schema text', async () => {
    vi.stubGlobal('fetch', vi.fn());
    render(<OrderDetail order={order()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Hand to courier' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getAllByLabelText(/^Courier/)[0]!, 'Domex');
    await userEvent.type(within(dialog).getByLabelText(/^Tracking number/), 'DX1');
    await userEvent.type(within(dialog).getByLabelText(/^Courier tracking link/), 'domex.lk/DX1');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Hand to courier' }));
    expect(within(dialog).getByText(/starting with https:\/\//)).toBeInTheDocument();
    expect(within(dialog).queryByText(/Invalid url/i)).toBeNull();
  });

  it('says when only the newest orders are shown', () => {
    render(<WebOrdersView orders={[order()]} total={137} />);
    expect(screen.getByText(/Showing the newest 1\./)).toBeInTheDocument();
  });

  it('opens each order on its own page from the list', () => {
    render(<WebOrdersView orders={[order()]} total={1} />);
    // The table draws each row twice (desktop table and mobile cards); both open the page.
    const links = screen.getAllByRole('link', { name: 'WO-2026-00001' });
    expect(links.length).toBeGreaterThan(0);
    for (const link of links) {
      expect(link).toHaveAttribute(
        'href',
        '/admin/web-orders/11111111-1111-4111-8111-111111111111',
      );
    }
    // The list no longer carries the order panel under it.
    expect(screen.queryByRole('region', { name: 'Order WO-2026-00001' })).toBeNull();
  });

  it('links the order page back to the list', () => {
    render(<OrderDetail order={order()} />);
    expect(screen.getByRole('link', { name: '← All website orders' })).toHaveAttribute(
      'href',
      '/admin/web-orders',
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Order WO-2026-00001' })).toBeVisible();
  });
});
