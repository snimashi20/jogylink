import { createHash } from 'node:crypto';
import { desc, eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { payHereNotifications, products, webOrders } from '@jogylink/db';
import { PayHereCheckoutFormSchema, PayHereReconciliationResponseSchema } from '@jogylink/shared';
import { PUBLIC_LIMITS, PublicRateLimiter } from '../src/web-orders/public-rate-limiter';
import { bearer, createTestApp, type TestApp } from './helpers/test-app';

/**
 * M6 — PayHere, end to end against a real PostgreSQL engine and the real migrations.
 *
 * The notifications here are signed with the same documented formula PayHere uses, written out
 * independently of the implementation (see `md5sig` below), so these tests exercise the gateway's
 * side of the contract rather than agreeing with our own code about it.
 */
const MERCHANT_ID = '1221149';
const MERCHANT_SECRET = 'MzI0NTY3ODkwMTIzNDU2Nzg5';

const PAYHERE_ENV = {
  PAYHERE_MODE: 'sandbox',
  PAYHERE_MERCHANT_ID: MERCHANT_ID,
  PAYHERE_MERCHANT_SECRET: MERCHANT_SECRET,
  PAYHERE_NOTIFY_URL: 'https://api.jogyfoods.lk/api/payments/payhere/notify',
  PAYHERE_RETURN_URL: 'https://jogyfoods.lk/order/thank-you',
  PAYHERE_CANCEL_URL: 'https://jogyfoods.lk/order/cancelled',
};

/** PayHere's formula, written out here rather than imported, so the test is a second opinion. */
const md5Upper = (value: string) =>
  createHash('md5').update(value, 'utf8').digest('hex').toUpperCase();
const md5sig = (p: {
  order_id: string;
  payhere_amount: string;
  payhere_currency: string;
  status_code: string;
  merchantId?: string;
  secret?: string;
}) =>
  md5Upper(
    (p.merchantId ?? MERCHANT_ID) +
      p.order_id +
      p.payhere_amount +
      p.payhere_currency +
      p.status_code +
      md5Upper(p.secret ?? MERCHANT_SECRET),
  );

let t: TestApp;
let owner: string;
let kalu: { id: string }; // KD-250: wholesale Rs 150 -> retail Rs 165

const checkout = (body: object) => t.http.post('/api/web-orders').send(body);

function cart(extra: object = {}) {
  return {
    customerName: 'Nimali Perera',
    phone: '0771234567',
    email: 'nimali@example.lk',
    addressLine: '12 Temple Road',
    city: 'Horana',
    paymentMethod: 'card',
    items: [{ productId: kalu.id, quantity: 2 }],
    ...extra,
  };
}

/** A card order for Rs 330 of goods plus Rs 350 delivery = Rs 680.00. */
async function placeCardOrder(extra: object = {}) {
  const res = await checkout(cart(extra));
  expect(res.status).toBe(201);
  return {
    orderNumber: res.body.orderNumber as string,
    token: res.body.trackingToken as string,
    total: res.body.total as number,
  };
}

/** Posted as application/x-www-form-urlencoded, which is what PayHere actually sends. */
const notify = (fields: Record<string, string>) =>
  t.http.post('/api/payments/payhere/notify').type('form').send(fields);

function successNotification(
  orderNumber: string,
  amount: string,
  over: Record<string, string> = {},
) {
  const base = {
    merchant_id: MERCHANT_ID,
    order_id: orderNumber,
    payment_id: '320027123456',
    payhere_amount: amount,
    payhere_currency: 'LKR',
    status_code: '2',
    method: 'VISA',
    status_message: 'Successfully completed the payment.',
    card_no: '************1292',
    card_holder_name: 'NIMALI PERERA',
    card_expiry: '12/2029',
    ...over,
  };
  return { ...base, md5sig: md5sig(base) };
}

const orderRow = async (orderNumber: string) => {
  const [row] = await t.db
    .select()
    .from(webOrders)
    .where(eq(webOrders.orderNumber, orderNumber))
    .limit(1);
  return row!;
};

const lastNotification = async () => {
  const [row] = await t.db
    .select()
    .from(payHereNotifications)
    .orderBy(desc(payHereNotifications.receivedAt))
    .limit(1);
  return row;
};

beforeAll(async () => {
  t = await createTestApp({ env: PAYHERE_ENV });
  owner = await t.ownerToken();
  kalu = (await t.db.select().from(products)).find((p) => p.sku === 'KD-250')!;
});
afterAll(() => t.close());

describe('POST /api/payments/payhere/checkout', () => {
  it('builds the whole form, with a hash over the amount the server decided', async () => {
    const order = await placeCardOrder();
    const res = await t.http.post('/api/payments/payhere/checkout').send({ token: order.token });
    expect(res.status).toBe(200);

    const form = PayHereCheckoutFormSchema.parse(res.body);
    expect(form.actionUrl).toBe('https://sandbox.payhere.lk/pay/checkout');
    expect(form.fields.order_id).toBe(order.orderNumber);
    expect(form.fields.amount).toBe('680.00'); // Rs 330 goods + Rs 350 delivery
    expect(form.fields.currency).toBe('LKR');
    expect(form.fields.merchant_id).toBe(MERCHANT_ID);
    expect(form.fields.notify_url).toBe(PAYHERE_ENV.PAYHERE_NOTIFY_URL);

    // The hash PayHere will recompute on its side, worked out here from their formula.
    expect(form.fields.hash).toBe(
      md5Upper(MERCHANT_ID + order.orderNumber + '680.00' + 'LKR' + md5Upper(MERCHANT_SECRET)),
    );
  });

  it('never sends the merchant secret to the browser', async () => {
    const order = await placeCardOrder();
    const res = await t.http.post('/api/payments/payhere/checkout').send({ token: order.token });
    expect(JSON.stringify(res.body)).not.toContain(MERCHANT_SECRET);
  });

  it('splits the one name we store into the two PayHere requires', async () => {
    const order = await placeCardOrder({ customerName: 'Nimali Perera' });
    const res = await t.http.post('/api/payments/payhere/checkout').send({ token: order.token });
    expect(res.body.fields.first_name).toBe('Nimali');
    expect(res.body.fields.last_name).toBe('Perera');
  });

  it('refuses a Cash on Delivery order', async () => {
    const res = await checkout(cart({ paymentMethod: 'cod' }));
    const start = await t.http
      .post('/api/payments/payhere/checkout')
      .send({ token: res.body.trackingToken });
    expect(start.status).toBe(400);
    expect(start.body.message).toMatch(/Cash on Delivery/i);
  });

  it('refuses an order with no email, because PayHere requires one for the receipt', async () => {
    // Checkout itself now requires an email for card orders (#61), so a card order without one can
    // only be an older row. Make one directly: the PayHere guard must still refuse it.
    const order = await placeCardOrder();
    await t.db
      .update(webOrders)
      .set({ email: null })
      .where(eq(webOrders.orderNumber, order.orderNumber));
    const res = await t.http.post('/api/payments/payhere/checkout').send({ token: order.token });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/email/i);
  });

  it('never creates a card order without an email in the first place', async () => {
    const res = await checkout(cart({ email: null }));
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).toMatch(/to pay by card/);
  });

  it('refuses a bad token rather than saying whether the order exists', async () => {
    const res = await t.http.post('/api/payments/payhere/checkout').send({ token: 'x'.repeat(43) });
    expect(res.status).toBe(404);
  });

  it('will not start a second payment once one has been authorised', async () => {
    const order = await placeCardOrder();
    expect((await notify(successNotification(order.orderNumber, '680.00'))).status).toBe(200);
    const again = await t.http.post('/api/payments/payhere/checkout').send({ token: order.token });
    expect(again.status).toBe(400);
    expect(again.body.message).toMatch(/already authorised/i);
  });
});

describe('POST /api/payments/payhere/notify', () => {
  it('authorises the order on status_code 2 — authorised, not settled', async () => {
    const order = await placeCardOrder();
    const res = await notify(successNotification(order.orderNumber, '680.00'));
    expect(res.status).toBe(200);

    /*
     * The money is with the gateway, not in Jogy's bank account. Reporting it as settled here
     * would overstate the bank balance by every unsettled card order.
     */
    expect((await orderRow(order.orderNumber)).paymentStatus).toBe('authorised');

    const record = await lastNotification();
    expect(record!.outcome).toBe('applied');
    expect(record!.appliedPaymentStatus).toBe('authorised');
    expect(record!.paymentId).toBe('320027123456');
    expect(record!.cardNo).toBe('************1292');
  });

  it('keeps no card holder name or expiry, which nothing here needs', async () => {
    const order = await placeCardOrder();
    await notify(successNotification(order.orderNumber, '680.00'));
    const record = await lastNotification();
    expect(Object.keys(record!)).not.toContain('cardHolderName');
    expect(JSON.stringify(record)).not.toContain('NIMALI PERERA');
  });

  it('fails the order on -2, and on -1 the customer cancelled', async () => {
    const failed = await placeCardOrder();
    await notify(successNotification(failed.orderNumber, '680.00', { status_code: '-2' }));
    expect((await orderRow(failed.orderNumber)).paymentStatus).toBe('failed');

    const cancelled = await placeCardOrder();
    await notify(successNotification(cancelled.orderNumber, '680.00', { status_code: '-1' }));
    expect((await orderRow(cancelled.orderNumber)).paymentStatus).toBe('failed');
  });

  it('leaves the order pending on 0 and records it as stale, not applied', async () => {
    const order = await placeCardOrder();
    const res = await notify(
      successNotification(order.orderNumber, '680.00', { status_code: '0' }),
    );
    expect(res.status).toBe(200);
    expect((await orderRow(order.orderNumber)).paymentStatus).toBe('pending');
    // 'pending' is what the order already is, so the notification moved nothing.
    expect((await lastNotification())!.outcome).toBe('stale');
  });

  // ---------- The security boundary ----------

  it('rejects an unsigned notification and writes nothing down', async () => {
    const order = await placeCardOrder();
    const before = await t.db.select().from(payHereNotifications);
    const res = await notify({
      ...successNotification(order.orderNumber, '680.00'),
      md5sig: 'F'.repeat(32),
    });
    expect(res.status).toBe(403);

    // Nothing recorded: a bad signature means it did not come from PayHere, so storing it would
    // let anyone who can reach this public URL write to the reconciliation table.
    expect(await t.db.select().from(payHereNotifications)).toHaveLength(before.length);
    expect((await orderRow(order.orderNumber)).paymentStatus).toBe('pending');
  });

  it('cannot be made to mark an order paid by editing the amount or the status', async () => {
    const order = await placeCardOrder();
    const honest = successNotification(order.orderNumber, '680.00', { status_code: '-2' });

    // Keep the signature, change the outcome: this is the attack the signature exists for.
    const forged = { ...honest, status_code: '2' };
    expect((await notify(forged)).status).toBe(403);
    expect((await orderRow(order.orderNumber)).paymentStatus).toBe('pending');
  });

  it('rejects a notification signed with a different merchant secret', async () => {
    const order = await placeCardOrder();
    const base = {
      merchant_id: MERCHANT_ID,
      order_id: order.orderNumber,
      payment_id: '320027999999',
      payhere_amount: '680.00',
      payhere_currency: 'LKR',
      status_code: '2',
    };
    const res = await notify({ ...base, md5sig: md5sig({ ...base, secret: 'wrong-secret' }) });
    expect(res.status).toBe(403);
  });

  it('rejects a notification addressed to another merchant', async () => {
    const order = await placeCardOrder();
    const base = {
      merchant_id: '9999999',
      order_id: order.orderNumber,
      payment_id: '320027888888',
      payhere_amount: '680.00',
      payhere_currency: 'LKR',
      status_code: '2',
    };
    const res = await notify({ ...base, md5sig: md5sig({ ...base, merchantId: '9999999' }) });
    expect(res.status).toBe(403);
  });

  it('refuses a status_code it does not recognise instead of guessing', async () => {
    const order = await placeCardOrder();
    const res = await notify(
      successNotification(order.orderNumber, '680.00', { status_code: '7' }),
    );
    expect(res.status).toBe(400);
    expect((await orderRow(order.orderNumber)).paymentStatus).toBe('pending');
  });

  it('rejects a body that is not a PayHere notification at all', async () => {
    expect((await notify({ hello: 'world' })).status).toBe(400);
  });

  // ---------- Exactly once ----------

  it('is idempotent: PayHere repeating itself changes nothing', async () => {
    const order = await placeCardOrder();
    const event = successNotification(order.orderNumber, '680.00');

    expect((await notify(event)).status).toBe(200);
    expect((await notify(event)).status).toBe(200);
    expect((await notify(event)).status).toBe(200);

    const rows = await t.db
      .select()
      .from(payHereNotifications)
      .where(eq(payHereNotifications.orderId, order.orderNumber));
    expect(rows).toHaveLength(1);
    expect((await orderRow(order.orderNumber)).paymentStatus).toBe('authorised');
  });

  it('will not walk an authorised order back to failed on a late message', async () => {
    const order = await placeCardOrder();
    await notify(successNotification(order.orderNumber, '680.00'));

    // A different payment_id, so it is a genuinely new event, not a replay.
    const late = successNotification(order.orderNumber, '680.00', {
      payment_id: '320027555555',
      status_code: '-2',
    });
    expect((await notify(late)).status).toBe(200);

    expect((await orderRow(order.orderNumber)).paymentStatus).toBe('authorised');
    const record = await lastNotification();
    expect(record!.outcome).toBe('stale');
    expect(record!.appliedPaymentStatus).toBeNull();
  });

  // ---------- When the gateway and our own record disagree ----------

  it('records a short payment and refuses to mark it paid', async () => {
    const order = await placeCardOrder();
    // Signed correctly by PayHere, but for Rs 100 against an Rs 680 order.
    const res = await notify(successNotification(order.orderNumber, '100.00'));
    expect(res.status).toBe(200);

    expect((await orderRow(order.orderNumber)).paymentStatus).toBe('pending');
    const record = await lastNotification();
    expect(record!.outcome).toBe('amount_mismatch');
    expect(record!.outcomeDetail).toMatch(/100\.00/);
    expect(record!.outcomeDetail).toMatch(/680\.00/);
  });

  it('records a payment in the wrong currency and refuses to mark it paid', async () => {
    const order = await placeCardOrder();
    const res = await notify(
      successNotification(order.orderNumber, '680.00', { payhere_currency: 'USD' }),
    );
    expect(res.status).toBe(200);
    expect((await orderRow(order.orderNumber)).paymentStatus).toBe('pending');
    expect((await lastNotification())!.outcome).toBe('amount_mismatch');
  });

  it('keeps a payment for an order we do not have, rather than dropping it', async () => {
    const res = await notify(successNotification('WO-2026-99999', '680.00'));
    expect(res.status).toBe(200);

    const record = await lastNotification();
    expect(record!.outcome).toBe('unmatched_order');
    expect(record!.webOrderId).toBeNull();
    expect(record!.orderId).toBe('WO-2026-99999');
    // Money with no order is the most important row on this table to be able to find.
    expect(record!.outcomeDetail).toMatch(/not an order in this system/);
  });

  it('records a chargeback without pretending it is a refund', async () => {
    const order = await placeCardOrder();
    await notify(successNotification(order.orderNumber, '680.00'));
    const res = await notify(
      successNotification(order.orderNumber, '680.00', {
        payment_id: '320027777777',
        status_code: '-3',
      }),
    );
    expect(res.status).toBe(200);

    const record = await lastNotification();
    expect(record!.outcome).toBe('no_payment_status');
    expect(record!.outcomeDetail).toMatch(/CHARGEBACK/);
    expect(record!.appliedPaymentStatus).toBeNull();
    /*
     * The order still reads 'authorised'. There is no chargeback payment status yet, and calling
     * it 'refunded' would say Jogy chose to give the money back when in fact the bank took it.
     * Open with M8, who own the column; until then the row is flagged for the owner.
     */
    expect((await orderRow(order.orderNumber)).paymentStatus).toBe('authorised');
  });
});

describe('GET /api/payments/payhere/reconciliation', () => {
  it('shows the owner only what needs a person, and counts it', async () => {
    const good = await placeCardOrder();
    await notify(successNotification(good.orderNumber, '680.00'));
    const short = await placeCardOrder();
    await notify(successNotification(short.orderNumber, '1.00'));

    const res = await t.http.get('/api/payments/payhere/reconciliation').set(bearer(owner));
    expect(res.status).toBe(200);

    const body = PayHereReconciliationResponseSchema.parse(res.body);
    expect(body.needingAttention).toBeGreaterThan(0);
    expect(body.items.every((i) => i.outcome !== 'applied')).toBe(true);
    const mismatch = body.items.find((i) => i.orderNumber === short.orderNumber);
    expect(mismatch?.outcome).toBe('amount_mismatch');
    expect(mismatch?.statusMeaning).toBe('success');
    expect(mismatch?.amount).toBe(1);
  });

  it('shows the whole log when asked', async () => {
    const res = await t.http
      .get('/api/payments/payhere/reconciliation')
      .query({ outcome: 'all' })
      .set(bearer(owner));
    expect(res.status).toBe(200);
    expect(res.body.items.some((i: { outcome: string }) => i.outcome === 'applied')).toBe(true);
  });

  it('is owner only', async () => {
    const worker = await t.workerToken();
    expect(
      (await t.http.get('/api/payments/payhere/reconciliation').set(bearer(worker))).status,
    ).toBe(403);
    expect((await t.http.get('/api/payments/payhere/reconciliation')).status).toBe(401);
  });
});

describe('when PayHere is not configured', () => {
  it('answers 503 rather than building a broken form', async () => {
    const plain = await createTestApp();
    try {
      const res = await plain.http.post('/api/payments/payhere/checkout').send({
        token: 'x'.repeat(43),
      });
      expect(res.status).toBe(503);
      expect(res.body.message).toMatch(/not configured/i);
    } finally {
      await plain.close();
    }
  });
});

describe('a signed notification that still makes no sense', () => {
  /*
   * md5sig proves PayHere sent it. It does not prove the fields are usable: `payhere_amount` is
   * free text on the wire, and `Number('abc')` is NaN, which would reach the database as NaN and
   * fail with a 500 after the signature had already been accepted.
   */
  it('refuses a non-numeric payhere_amount instead of storing NaN', async () => {
    const order = await placeCardOrder();
    const res = await notify(successNotification(order.orderNumber, 'six hundred'));
    expect(res.status).toBe(400);
    expect((await orderRow(order.orderNumber)).paymentStatus).toBe('pending');
  });
});

/**
 * A failed attempt is not a closed one.
 *
 * Pressing Cancel on the gateway, or having a card declined, both land on `failed` — and both are
 * things a customer does once and then gets right. These pin down that such a customer can still
 * pay, and that if their money arrives anyway it is never lost quietly.
 */
describe('a customer who cancels or is declined can still pay', () => {
  it('cancel, then pay: the second attempt goes through and the order is authorised', async () => {
    const order = await placeCardOrder();

    // The customer reaches PayHere and presses Cancel.
    const cancelled = successNotification(order.orderNumber, '680.00', {
      payment_id: '320027000001',
      status_code: '-1',
    });
    expect((await notify(cancelled)).status).toBe(200);
    expect((await orderRow(order.orderNumber)).paymentStatus).toBe('failed');

    // They go back to the order and start again: the form must still build.
    const retry = await t.http.post('/api/payments/payhere/checkout').send({ token: order.token });
    expect(retry.status).toBe(200);
    PayHereCheckoutFormSchema.parse(retry.body);

    // This time the card works, and the money is recorded against the order.
    const paid = successNotification(order.orderNumber, '680.00', { payment_id: '320027000002' });
    expect((await notify(paid)).status).toBe(200);
    expect((await orderRow(order.orderNumber)).paymentStatus).toBe('authorised');
    const record = await lastNotification();
    expect(record!.outcome).toBe('applied');
    expect(record!.appliedPaymentStatus).toBe('authorised');
  });

  it('a declined card does not close the order either', async () => {
    const order = await placeCardOrder();
    const declined = successNotification(order.orderNumber, '680.00', {
      payment_id: '320027000003',
      status_code: '-2',
    });
    expect((await notify(declined)).status).toBe(200);
    expect((await orderRow(order.orderNumber)).paymentStatus).toBe('failed');

    expect(
      (await t.http.post('/api/payments/payhere/checkout').send({ token: order.token })).status,
    ).toBe(200);
  });

  it('a success that cannot be applied needs a person, and is not filed as stale', async () => {
    const order = await placeCardOrder();
    // The owner has already refunded this order, so nothing may move it back.
    await t.db
      .update(webOrders)
      .set({ paymentStatus: 'refunded' })
      .where(eq(webOrders.orderNumber, order.orderNumber));

    const paid = successNotification(order.orderNumber, '680.00', { payment_id: '320027000004' });
    expect((await notify(paid)).status).toBe(200);

    // The money is NOT applied — but it is money we were told about and did not take up.
    expect((await orderRow(order.orderNumber)).paymentStatus).toBe('refunded');
    const record = await lastNotification();
    expect(record!.outcome).toBe('unapplied_success');
    expect(record!.appliedPaymentStatus).toBeNull();

    // So it reaches the owner's attention list, which is the whole point.
    const res = await t.http.get('/api/payments/payhere/reconciliation').set(bearer(owner));
    const body = PayHereReconciliationResponseSchema.parse(res.body);
    expect(body.items.find((i) => i.orderNumber === order.orderNumber)?.outcome).toBe(
      'unapplied_success',
    );
  });

  it('a late failure on an authorised order is still just stale', async () => {
    const order = await placeCardOrder();
    await notify(successNotification(order.orderNumber, '680.00', { payment_id: '320027000005' }));
    const late = successNotification(order.orderNumber, '680.00', {
      payment_id: '320027000006',
      status_code: '-2',
    });
    expect((await notify(late)).status).toBe(200);
    // No money in this message, so nobody needs to look at it.
    expect((await lastNotification())!.outcome).toBe('stale');
  });
});

describe('a payment for an order nobody is going to ship', () => {
  it('flags money taken for a cancelled order instead of marking it paid', async () => {
    const order = await placeCardOrder();
    await t.db
      .update(webOrders)
      .set({ status: 'cancelled', statusReason: 'Customer changed their mind' })
      .where(eq(webOrders.orderNumber, order.orderNumber));

    const paid = successNotification(order.orderNumber, '680.00', { payment_id: '320027000007' });
    expect((await notify(paid)).status).toBe(200);

    const row = await orderRow(order.orderNumber);
    expect(row.status).toBe('cancelled');
    // Not authorised: an order that will not ship must not read as paid for.
    expect(row.paymentStatus).toBe('pending');

    const record = await lastNotification();
    expect(record!.outcome).toBe('order_cancelled');
    expect(record!.appliedPaymentStatus).toBeNull();
    expect(record!.outcomeDetail).toMatch(/needs refunding/i);

    const res = await t.http.get('/api/payments/payhere/reconciliation').set(bearer(owner));
    const body = PayHereReconciliationResponseSchema.parse(res.body);
    expect(body.items.find((i) => i.orderNumber === order.orderNumber)?.outcome).toBe(
      'order_cancelled',
    );
  });

  it('will not build a checkout form for a cancelled order', async () => {
    const order = await placeCardOrder();
    await t.db
      .update(webOrders)
      .set({ status: 'cancelled', statusReason: 'Customer changed their mind' })
      .where(eq(webOrders.orderNumber, order.orderNumber));

    const res = await t.http.post('/api/payments/payhere/checkout').send({ token: order.token });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/cancelled/i);
  });

  it('does not flag a cancelled payment on a cancelled order: nothing happened', async () => {
    const order = await placeCardOrder();
    await t.db
      .update(webOrders)
      .set({ status: 'cancelled', statusReason: 'Customer changed their mind' })
      .where(eq(webOrders.orderNumber, order.orderNumber));

    const gaveUp = successNotification(order.orderNumber, '680.00', {
      payment_id: '320027000008',
      status_code: '-1',
    });
    expect((await notify(gaveUp)).status).toBe(200);
    // No money moved, so this is not on anybody's list.
    expect((await lastNotification())!.outcome).toBe('applied');
    expect((await orderRow(order.orderNumber)).paymentStatus).toBe('failed');
  });
});

/**
 * The checkout route is public and reached with a tracking token, so it gets the same budget as
 * M8's order-tracking route. `notify` is deliberately not limited — see the controller.
 *
 * One limiter instance serves both modules, so this spends the same `track` budget as M8's
 * tracking route — which is the intent, not an accident.
 */
describe('rate limits on the public checkout route', () => {
  const limiter = () => t.moduleRef.get(PublicRateLimiter);
  beforeEach(() => limiter().clear());
  afterAll(() => limiter().clear());

  it('answers 429 with Retry-After and no-store once a caller asks too many times', async () => {
    const order = await placeCardOrder();
    const start = () => t.http.post('/api/payments/payhere/checkout').send({ token: order.token });

    for (let i = 0; i < PUBLIC_LIMITS.track.limit; i++) {
      expect((await start()).status).toBe(200);
    }
    const res = await start();
    expect(res.status).toBe(429);
    expect(res.body.retryAfterSeconds).toBeGreaterThan(0);
    expect(res.headers['retry-after']).toBe(String(res.body.retryAfterSeconds));
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('does not rate limit the gateway callback, which would throw away a real payment', async () => {
    const order = await placeCardOrder();
    limiter().clear();
    for (let i = 0; i < PUBLIC_LIMITS.track.limit + 5; i++) {
      // Same event every time, so the ledger is untouched after the first — what is being
      // checked is only that PayHere is never answered 429.
      const res = await notify(
        successNotification(order.orderNumber, '680.00', { payment_id: '320027999999' }),
      );
      expect(res.status).toBe(200);
    }
  });
});
