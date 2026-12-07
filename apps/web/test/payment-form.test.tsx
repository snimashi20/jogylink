// @vitest-environment jsdom
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PaymentForm } from '../app/(admin)/credit/[shopId]/payment-form';

const SHOP_ID = '11111111-1111-4111-8111-111111111111';

function renderForm(balance = 1350) {
  const onRecorded = vi.fn();
  const onConflict = vi.fn();
  const form = (next: number) => (
    <PaymentForm
      open
      onOpenChange={() => undefined}
      shopId={SHOP_ID}
      shopName="Nimal Stores"
      balance={next}
      onRecorded={onRecorded}
      onConflict={onConflict}
    />
  );
  const view = render(form(balance));
  return {
    onRecorded,
    onConflict,
    /** The statement behind the form was re-read and the balance moved, with the form still open. */
    balanceChangesTo: (next: number) => view.rerender(form(next)),
  };
}

const amountField = () => screen.getByRole('textbox', { name: /Amount received/ });
const submit = () => screen.getByRole('button', { name: 'Record payment' });

/** What the API answers: the posted entry, with created: false when this key was already used. */
const reply = (status: number, body: unknown) =>
  vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status }));

const posted = {
  entry: {
    id: '44444444-4444-4444-8444-444444444444',
    shopId: SHOP_ID,
    kind: 'payment',
    amount: -1350,
    sourceUuid: 'whatever',
    saleUuid: null,
    dueDate: null,
    occurredAt: '2026-11-26T05:00:00.000Z',
    recordedAt: '2026-11-26T05:00:00.000Z',
    note: null,
  },
  created: true,
  balance: 0,
};

beforeEach(() => {
  vi.unstubAllGlobals();
});

describe('PaymentForm', () => {
  it('offers the full balance, so settling an account takes one tap', () => {
    renderForm(1350);

    expect(amountField()).toHaveValue('1350.00');
  });

  it('leaves the amount empty for a shop that owes nothing', () => {
    renderForm(0);

    expect(amountField()).toHaveValue('');
    expect(screen.getByText(/can still pay in advance/)).toBeInTheDocument();
  });

  it('posts rupees, the shop and an idempotency key the client generated', async () => {
    const fetchMock = reply(201, posted);
    vi.stubGlobal('fetch', fetchMock);
    const { onRecorded } = renderForm(1350);

    await userEvent.click(submit());

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/backend/credit/payments');
    const body = JSON.parse(String(init.body));
    expect(body).toMatchObject({ shopId: SHOP_ID, amount: 1350, note: null });
    expect(body.sourceUuid).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    );
    expect(onRecorded).toHaveBeenCalledWith(0);
  });

  it('REUSES the same key when a failed attempt is retried, so one payment cannot become two', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('{}', { status: 500 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(posted), { status: 201 }));
    vi.stubGlobal('fetch', fetchMock);
    renderForm(1350);

    await userEvent.click(submit());
    await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument());
    await userEvent.click(submit());

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    const keyOf = (call: unknown[]) => JSON.parse(String((call[1] as RequestInit).body)).sourceUuid;
    expect(keyOf(fetchMock.mock.calls[1]!)).toBe(keyOf(fetchMock.mock.calls[0]!));
  });

  it('treats a payment the API has already seen as done, not as a failure', async () => {
    // The first attempt reached the server; only the answer was lost. The API replies with the
    // entry already in the ledger, created: false and the balance, and the owner should see the
    // money as received.
    vi.stubGlobal('fetch', reply(201, { ...posted, created: false }));
    const { onRecorded } = renderForm(1350);

    await userEvent.click(submit());

    await waitFor(() => expect(onRecorded).toHaveBeenCalledWith(0));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('sends the owner to the statement when the key is already recorded for another amount', async () => {
    /*
     * Rs 5,000 was recorded, its answer was lost, the owner corrected the amount to 4,000 and
     * retried: the same key, a different amount, so the API refuses with 409. Telling them to
     * "try again" here would end with the shop credited 9,000.
     */
    vi.stubGlobal(
      'fetch',
      reply(409, { message: '... is already recorded, against a different amount.' }),
    );
    const { onRecorded, onConflict } = renderForm(5000);

    await userEvent.clear(amountField());
    await userEvent.type(amountField(), '4000');
    await userEvent.click(submit());

    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent(
        /already recorded, for a different amount.*check the statement/,
      ),
    );
    expect(onRecorded).not.toHaveBeenCalled();
    // The statement on screen predates that payment, so it is re-read before they read it.
    expect(onConflict).toHaveBeenCalled();
  });

  it('keeps one key per opening when the statement behind the form is re-read', async () => {
    // A refresh (after a timed-out attempt, or the 409 above) moves the balance while the form is
    // still open. A new key here would let the same money be posted a second time.
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('{}', { status: 500 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(posted), { status: 201 }));
    vi.stubGlobal('fetch', fetchMock);
    const { balanceChangesTo } = renderForm(1350);

    await userEvent.click(submit());
    await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument());

    balanceChangesTo(0);
    expect(amountField()).toHaveValue('1350.00'); // what the owner typed is left alone, too

    await userEvent.click(submit());

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    const keyOf = (call: unknown[]) => JSON.parse(String((call[1] as RequestInit).body)).sourceUuid;
    expect(keyOf(fetchMock.mock.calls[1]!)).toBe(keyOf(fetchMock.mock.calls[0]!));
  });

  it('refuses an amount the ledger cannot hold, before anything is sent', async () => {
    const fetchMock = reply(201, posted);
    vi.stubGlobal('fetch', fetchMock);
    renderForm(1350);

    await userEvent.clear(amountField());
    await userEvent.type(amountField(), '1500.555');
    await userEvent.click(submit());

    expect(screen.getByText(/two decimals/)).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('refuses an empty amount and says what to enter', async () => {
    const fetchMock = reply(201, posted);
    vi.stubGlobal('fetch', fetchMock);
    renderForm(1350);

    await userEvent.clear(amountField());
    await userEvent.click(submit());

    expect(screen.getByText('Enter the amount the shop paid.')).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sends a note when one is typed, and nothing when it is left blank', async () => {
    const fetchMock = reply(201, posted);
    vi.stubGlobal('fetch', fetchMock);
    renderForm(1350);

    await userEvent.type(screen.getByRole('textbox', { name: /Note/ }), '  Receipt 42  ');
    await userEvent.click(submit());

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const body = JSON.parse(String((fetchMock.mock.calls[0]![1] as RequestInit).body));
    expect(body.note).toBe('Receipt 42');
  });

  it('says plainly when a worker tries to record a payment', async () => {
    vi.stubGlobal('fetch', reply(403, { message: 'Forbidden' }));
    renderForm(1350);

    await userEvent.click(submit());

    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent(/Only the owner can record a payment/),
    );
  });

  it('tells the owner nothing was sent when the browser could not reach the server', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')));
    renderForm(1350);

    await userEvent.click(submit());

    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent(/Could not reach the server/),
    );
  });
});
