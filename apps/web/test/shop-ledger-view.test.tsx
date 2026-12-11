// @vitest-environment jsdom
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LedgerRow, ShopLedgerResponse } from '@jogylink/shared';
import { ShopLedgerView } from '../app/admin/credit/[shopId]/shop-ledger-view';

const refresh = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));

const SHOP_ID = '11111111-1111-4111-8111-111111111111';

const entry = (over: Partial<LedgerRow> = {}): LedgerRow => ({
  id: '33333333-3333-4333-8333-333333333333',
  shopId: SHOP_ID,
  kind: 'sale',
  amount: 1200,
  sourceUuid: 'sale-1',
  saleUuid: 'sale-1',
  dueDate: new Date('2026-12-09T00:00:00Z'),
  occurredAt: new Date('2026-11-09T05:00:00Z'),
  recordedAt: new Date('2026-11-09T11:00:00Z'),
  note: null,
  runningBalance: 1200,
  ...over,
});

const ledger = (over: Partial<ShopLedgerResponse> = {}): ShopLedgerResponse => ({
  shopId: SHOP_ID,
  code: 'SH-001',
  name: 'Nimal Stores',
  creditLimit: 5000,
  balance: 1200,
  overLimit: false,
  buckets: {
    not_due: 1200,
    days_1_30: 0,
    days_31_60: 0,
    days_61_90: 0,
    days_90_plus: 0,
  },
  oldestOverdueDays: null,
  entries: [entry()],
  ...over,
});

beforeEach(() => {
  vi.unstubAllGlobals();
  refresh.mockClear();
});

describe('ShopLedgerView', () => {
  it('shows the balance in words and the limit it is measured against', () => {
    render(<ShopLedgerView ledger={ledger()} />);

    expect(screen.getByText('Rs 1,200.00 owed')).toBeInTheDocument();
    expect(screen.getByText(/credit limit Rs 5,000.00/)).toBeInTheDocument();
  });

  it('calls a negative balance credit, never "minus Rs"', () => {
    render(<ShopLedgerView ledger={ledger({ balance: -250, entries: [] })} />);

    expect(screen.getByText('Rs 250.00 in credit')).toBeInTheDocument();
  });

  it('lists every movement with its direction and the balance it left behind', () => {
    const rows = [
      entry({
        id: 'a',
        kind: 'payment',
        amount: -500,
        dueDate: null,
        note: 'Receipt 42',
        occurredAt: new Date('2026-11-10T05:00:00Z'),
        runningBalance: 700,
      }),
      entry({ id: 'b', runningBalance: 1200 }),
    ];
    render(<ShopLedgerView ledger={ledger({ balance: 700, entries: rows })} />);

    const payment = screen.getByRole('row', { name: /Payment/ });
    expect(within(payment).getByText('−Rs 500.00')).toBeInTheDocument();
    expect(within(payment).getByText('Rs 700.00')).toBeInTheDocument();
    expect(within(payment).getByText('Receipt 42')).toBeInTheDocument();

    const sale = screen.getByRole('row', { name: /Credit sale/ });
    expect(within(sale).getByText('+Rs 1,200.00')).toBeInTheDocument();
    expect(within(sale).getByText(/due 9 Dec 2026/)).toBeInTheDocument();
  });

  it('warns when the shop is over its limit, and says what to do about it', () => {
    render(<ShopLedgerView ledger={ledger({ balance: 6000, overLimit: true })} />);

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(/over its credit limit of Rs 5,000.00/);
    expect(alert).toHaveTextContent(/Collect a payment/);
  });

  it('does not warn a shop that is inside its limit', () => {
    render(<ShopLedgerView ledger={ledger()} />);

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('breaks the debt down by age, hiding buckets with nothing in them', () => {
    render(
      <ShopLedgerView
        ledger={ledger({
          balance: 2000,
          oldestOverdueDays: 47,
          buckets: {
            not_due: 0,
            days_1_30: 0,
            days_31_60: 2000,
            days_61_90: 0,
            days_90_plus: 0,
          },
        })}
      />,
    );

    expect(screen.getByText('31–60 days overdue')).toBeInTheDocument();
    expect(screen.queryByText('Not yet due')).not.toBeInTheDocument();
    expect(screen.getByText('Oldest debt 47 days overdue')).toBeInTheDocument();
  });

  it('says when the statement is only the most recent movements', () => {
    const many = Array.from({ length: 100 }, (_, i) =>
      entry({ id: `row-${i}`, runningBalance: 1200 }),
    );
    render(<ShopLedgerView ledger={ledger({ entries: many })} />);

    expect(screen.getByText(/Only the 100 most recent movements/)).toBeInTheDocument();
  });

  it('does not claim truncation on a short statement', () => {
    render(<ShopLedgerView ledger={ledger()} />);

    expect(screen.queryByText(/most recent movements/)).not.toBeInTheDocument();
  });

  it('explains an empty statement instead of showing a bare table', () => {
    render(<ShopLedgerView ledger={ledger({ balance: 0, entries: [] })} />);

    expect(screen.getByText('Nothing recorded yet')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it.each([
    ['increase', 25.55],
    ['decrease', -25.55],
  ] as const)(
    'posts a signed %s adjustment with its reason and refreshes the statement',
    async (direction, amount) => {
      const fetchMock = vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            entry: { ...entryWire(), kind: 'adjustment', amount, note: 'Invoice correction' },
            balance: 1200 + amount,
            created: true,
          }),
          { status: 201 },
        ),
      );
      vi.stubGlobal('fetch', fetchMock);
      render(<ShopLedgerView ledger={ledger()} />);
      await userEvent.click(screen.getByRole('button', { name: 'Adjust balance' }));
      const form = within(screen.getByRole('dialog'));
      await userEvent.selectOptions(form.getByRole('combobox'), direction);
      await userEvent.type(form.getByLabelText(/Adjustment amount/), '25.555');
      await userEvent.click(form.getByRole('button', { name: 'Record adjustment' }));
      expect(form.getByRole('alert')).toHaveTextContent(/two decimal places/);
      await userEvent.clear(form.getByLabelText(/Adjustment amount/));
      await userEvent.type(form.getByLabelText(/Adjustment amount/), '25.55');
      await userEvent.click(form.getByRole('button', { name: 'Record adjustment' }));
      expect(form.getByRole('alert')).toHaveTextContent(/reason/);
      expect(fetchMock).not.toHaveBeenCalled();
      await userEvent.type(form.getByLabelText(/Reason/), ' Invoice correction ');
      await userEvent.click(form.getByRole('button', { name: 'Record adjustment' }));
      const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
      expect([init.method, url]).toEqual(['POST', '/backend/credit/adjustments']);
      expect(JSON.parse(String(init.body))).toEqual({
        shopId: SHOP_ID,
        sourceUuid: expect.any(String),
        amount,
        note: 'Invoice correction',
      });
      expect(screen.getByRole('status')).toHaveTextContent('Adjustment recorded.');
      expect(refresh).toHaveBeenCalledTimes(1);
    },
  );

  it('retries an uncertain adjustment with identical details and reports a replay', async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('Network error'))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            entry: { ...entryWire(), kind: 'adjustment', amount: -100, note: 'Wrong charge' },
            balance: 1100,
            created: false,
          }),
          { status: 200 },
        ),
      );
    vi.stubGlobal('fetch', fetchMock);
    render(<ShopLedgerView ledger={ledger()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Adjust balance' }));
    const form = within(screen.getByRole('dialog'));
    await userEvent.selectOptions(form.getByRole('combobox'), 'decrease');
    await userEvent.type(form.getByLabelText(/Adjustment amount/), '100');
    await userEvent.type(form.getByLabelText(/Reason/), 'Wrong charge');
    await userEvent.click(form.getByRole('button', { name: 'Record adjustment' }));
    expect(form.getByLabelText(/Reason/)).toBeDisabled();
    await userEvent.click(form.getByRole('button', { name: 'Retry adjustment' }));
    expect(fetchMock.mock.calls[1]).toEqual(fetchMock.mock.calls[0]);
    expect(screen.getByRole('status')).toHaveTextContent(
      'Adjustment already recorded. Rs 1,100.00 owed.',
    );
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('re-reads the statement from the server after a payment, rather than patching the screen', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ entry: { ...entryWire() }, created: true, balance: 200 }), {
          status: 201,
        }),
      ),
    );
    render(<ShopLedgerView ledger={ledger()} />);

    await userEvent.click(screen.getByRole('button', { name: 'Record payment' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Record payment' }));

    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    expect(screen.getByRole('status')).toHaveTextContent('Rs 200.00 owed');
  });
});

/** The payment the API echoes back, in wire shape (dates as strings). */
function entryWire() {
  return {
    id: '44444444-4444-4444-8444-444444444444',
    shopId: SHOP_ID,
    kind: 'payment',
    amount: -1000,
    sourceUuid: 'client-key',
    saleUuid: null,
    dueDate: null,
    occurredAt: '2026-11-26T05:00:00.000Z',
    recordedAt: '2026-11-26T05:00:00.000Z',
    note: null,
  };
}

describe('ShopLedgerView: balance SMS (M8)', () => {
  it('sends the balance SMS and says where it went', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ sent: true, to: '0771234567', message: 'x' }), {
        status: 200,
      }),
    );
    vi.stubGlobal('fetch', fetchMock);
    render(<ShopLedgerView ledger={ledger()} />);

    await userEvent.click(screen.getByRole('button', { name: 'Send balance SMS' }));

    expect(await screen.findByRole('status')).toHaveTextContent('Balance SMS sent to 0771234567.');
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`/backend/shop-sms/${SHOP_ID}/balance-reminder`);
    expect(init.method).toBe('POST');
  });

  it('says why nothing was sent', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          new Response(
            JSON.stringify({ sent: false, reason: 'This shop has no phone number on its record.' }),
            { status: 200 },
          ),
        ),
    );
    render(<ShopLedgerView ledger={ledger()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Send balance SMS' }));
    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent(
        'No SMS sent. This shop has no phone number on its record.',
      ),
    );
  });
});
