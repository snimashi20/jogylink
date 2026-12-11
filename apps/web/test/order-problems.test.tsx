// @vitest-environment jsdom
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { WebOrderProblem, WebOrderResponse } from '@jogylink/shared';
import { OrderProblems } from '../app/admin/web-orders/order-problems';

const ORDER_ID = '11111111-1111-4111-8111-111111111111';
const KD = '22222222-2222-4222-8222-222222222222';
const AL = '33333333-3333-4333-8333-333333333333';

const order = (over: Partial<WebOrderResponse> = {}): WebOrderResponse =>
  ({
    id: ORDER_ID,
    orderNumber: 'WO-2026-00006',
    status: 'delivered',
    paymentMethod: 'cod',
    paymentStatus: 'remitted',
    customerName: 'Nimal Perera',
    phone: '0771234567',
    addressLine: 'No. 12, Temple Road',
    city: 'Galle',
    note: null,
    subtotal: 550,
    deliveryCharge: 350,
    total: 900,
    lines: [
      {
        productId: KD,
        productName: 'Kalu Dodol 250g',
        quantity: 2,
        unitPrice: 165,
        lineTotal: 330,
      },
      { productId: AL, productName: 'Aluwa Pack 12', quantity: 1, unitPrice: 220, lineTotal: 220 },
    ],
    createdAt: new Date('2026-12-08T10:00:00Z'),
    ...over,
  }) as WebOrderResponse;

const problem = (over: Partial<WebOrderProblem> = {}): WebOrderProblem => ({
  id: '44444444-4444-4444-8444-444444444444',
  webOrderId: ORDER_ID,
  reason: 'damaged',
  lines: [{ productId: KD, productName: 'Kalu Dodol 250g', quantity: 1 }],
  note: 'Box crushed',
  resolution: 'refund',
  refundAmount: 165,
  status: 'open',
  reference: null,
  createdAt: new Date('2026-12-10T10:00:00Z'),
  doneAt: null,
  ...over,
});

/** Answers GET .../problems with `list`, and records every other call. */
function api(list: WebOrderProblem[], other: () => Response = () => new Response('{}')) {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) =>
    (init?.method ?? 'GET') === 'GET' && String(url).endsWith('/problems')
      ? new Response(JSON.stringify(list))
      : other(),
  );
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}
const sent = (fetchMock: ReturnType<typeof api>, method: string) =>
  fetchMock.mock.calls.find(([, i]) => i?.method === method) as [string, RequestInit];

afterEach(() => vi.unstubAllGlobals());

describe('OrderProblems (A8)', () => {
  it('shows nothing before delivery', () => {
    const fetchMock = api([]);
    render(<OrderProblems order={order({ status: 'in_transit' })} onNotice={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'Record a problem' })).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('records a refund calculated from the chosen quantities without letting the owner edit it', async () => {
    const fetchMock = api([]);
    const onNotice = vi.fn();
    render(<OrderProblems order={order()} onNotice={onNotice} />);
    expect(await screen.findByText(/None\. If the customer reports/)).toBeVisible();

    await userEvent.click(screen.getByRole('button', { name: 'Record a problem' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('radio', { name: 'Past its expiry date' }));
    const qty = within(dialog).getByLabelText(/Kalu Dodol 250g/);
    await userEvent.clear(qty);
    await userEvent.type(qty, '2');
    await userEvent.click(within(dialog).getByRole('radio', { name: 'Refund' }));
    expect(within(dialog).getByText('Rs 330.00')).toBeVisible();
    await userEvent.type(within(dialog).getByLabelText(/Note/), 'Photo shows Nov date');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Record problem' }));

    await waitFor(() =>
      expect(onNotice).toHaveBeenCalledWith('Problem recorded for WO-2026-00006.'),
    );
    const [url, init] = sent(fetchMock, 'POST');
    expect(url).toBe(`/backend/web-orders/${ORDER_ID}/problems`);
    expect(JSON.parse(String(init.body))).toEqual({
      reason: 'expired',
      lines: [{ productId: KD, quantity: 2 }],
      note: 'Photo shows Nov date',
      resolution: 'refund',
    });
  });

  it('adds delivery only when every ordered item and quantity is affected', async () => {
    const fetchMock = api([]);
    render(<OrderProblems order={order()} onNotice={vi.fn()} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Record a problem' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.clear(within(dialog).getByLabelText(/Kalu Dodol 250g/));
    await userEvent.type(within(dialog).getByLabelText(/Kalu Dodol 250g/), '2');
    await userEvent.clear(within(dialog).getByLabelText(/Aluwa Pack 12/));
    await userEvent.type(within(dialog).getByLabelText(/Aluwa Pack 12/), '1');
    await userEvent.click(within(dialog).getByRole('radio', { name: 'Refund' }));

    expect(within(dialog).getByText('Rs 900.00')).toBeVisible();
    expect(within(dialog).getByText(/including delivery for the whole order/)).toBeVisible();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Record problem' }));

    await waitFor(() => expect(sent(fetchMock, 'POST')).toBeDefined());
    const [, init] = sent(fetchMock, 'POST');
    expect(JSON.parse(String(init.body))).toMatchObject({
      lines: [
        { productId: KD, quantity: 2 },
        { productId: AL, quantity: 1 },
      ],
      resolution: 'refund',
    });
    expect(JSON.parse(String(init.body))).not.toHaveProperty('refundAmount');
  });

  it('asks for at least one item', async () => {
    const fetchMock = api([]);
    render(<OrderProblems order={order()} onNotice={vi.fn()} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Record a problem' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Record problem' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Choose at least one item');
    expect(sent(fetchMock, 'POST')).toBeUndefined();
  });

  it('shows the API reason when the record is refused', async () => {
    api(
      [],
      () =>
        new Response(JSON.stringify({ message: 'Kalu Dodol 250g: all 2 were already reported.' }), {
          status: 409,
        }),
    );
    render(<OrderProblems order={order()} onNotice={vi.fn()} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Record a problem' }));
    const dialog = await screen.findByRole('dialog');
    const qty = within(dialog).getByLabelText(/Kalu Dodol 250g/);
    await userEvent.clear(qty);
    await userEvent.type(qty, '1');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Record problem' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(/already reported/);
  });

  it('lists problems and marks an open refund as refunded, with a reference', async () => {
    const fetchMock = api([
      problem(),
      problem({
        id: '55555555-5555-4555-8555-555555555555',
        resolution: 'replacement',
        refundAmount: null,
        status: 'done',
        doneAt: new Date(),
      }),
    ]);
    const onNotice = vi.fn();
    render(<OrderProblems order={order()} onNotice={onNotice} />);

    const items = within(
      await screen.findByRole('list', { name: 'Problems on this order' }),
    ).getAllByRole('listitem');
    expect(items[0]).toHaveTextContent('Refund Rs 165.00 to send');
    expect(items[0]).toHaveTextContent('Kalu Dodol 250g × 1');
    expect(items[1]).toHaveTextContent('Replacement sent');
    expect(within(items[1]!).queryByRole('button')).toBeNull();

    await userEvent.click(within(items[0]!).getByRole('button', { name: 'Mark refunded' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/Refund reference/), 'BOC 123');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Mark refunded' }));

    await waitFor(() =>
      expect(onNotice).toHaveBeenCalledWith(
        expect.stringMatching(/Refund for WO-2026-00006 marked as sent/),
      ),
    );
    const [url, init] = sent(fetchMock, 'PATCH');
    expect(url).toBe('/backend/web-orders/problems/44444444-4444-4444-8444-444444444444/done');
    expect(JSON.parse(String(init.body))).toEqual({ reference: 'BOC 123' });
  });
});
