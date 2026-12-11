import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { products, users } from '@jogylink/db';
import { balanceLine, reminderSmsText, saleSmsText } from '../src/shop-sms/shop-sms';
import { LogSmsSender, SMS_SENDER } from '../src/sms/sms-sender';
import { bearer, createTestApp, type TestApp } from './helpers/test-app';

/**
 * M8 — SMS to retail shops after a van sync, and the owner's balance reminder.
 * The question each test asks: does the shop get ONE text, with the ledger's balance, and
 * only when it has a phone number?
 */
let t: TestApp;
let owner: string;
let worker: string;
let workerId: string;
let productId: string;
let shopCount = 0;

const sms = () => t.moduleRef.get<LogSmsSender>(SMS_SENDER, { strict: false });
const textsTo = (phone: string) => sms().sent.filter((m) => m.to === phone);

async function newShop(phone: string | null): Promise<string> {
  shopCount += 1;
  const res = await t.http
    .post('/api/shops')
    .set(bearer(owner))
    .send({
      code: `SM${String(shopCount).padStart(3, '0')}`,
      name: `Perera Stores ${shopCount}`,
      creditLimit: 50_000,
      ...(phone ? { phone } : {}),
    });
  expect(res.status).toBe(201);
  return res.body.id as string;
}

/** 3 x Kalu Dodol at wholesale Rs 150 = Rs 450. */
function saleEvent(shopId: string, uuid = randomUUID()) {
  return {
    uuid,
    type: 'sale' as const,
    createdAt: '2026-12-10T04:30:00.000Z',
    payload: {
      v: 1,
      uuid,
      shopId,
      userId: workerId,
      soldAt: '2026-12-10T04:30:00.000Z',
      totalCents: 45_000,
      note: null,
      lines: [
        {
          lineNo: 1,
          productId,
          batchId: null,
          batchCode: 'B-20261201',
          unitType: 'piece',
          quantity: 3,
          unitPriceCents: 15_000,
          lineTotalCents: 45_000,
        },
      ],
    },
  };
}

function paymentEvent(shopId: string, amountCents: number, uuid = randomUUID()) {
  return {
    uuid,
    type: 'payment' as const,
    createdAt: '2026-12-10T05:00:00.000Z',
    payload: {
      v: 1,
      uuid,
      shopId,
      amountCents,
      method: 'cash' as const,
      receivedAt: '2026-12-10T05:00:00.000Z',
    },
  };
}

/** One whole pack of Kalu Dodol back: Rs 150 credit (the server works it out the same way). */
function returnEvent(shopId: string, uuid = randomUUID()) {
  return {
    uuid,
    type: 'return' as const,
    createdAt: '2026-12-10T05:30:00.000Z',
    payload: {
      v: 2,
      uuid,
      shopId,
      productId,
      batchId: null,
      returnUnit: 'piece' as const,
      quantityReturned: 1,
      isPartial: false,
      creditCents: 15_000,
      reason: 'damaged' as const,
      signatureReceived: true,
      signerName: 'Nimal Perera',
      returnedAt: '2026-12-10T05:30:00.000Z',
    },
  };
}

async function sync(events: unknown[]) {
  const res = await t.http
    .post('/api/sync')
    .set(bearer(worker))
    .send({ deviceId: 'van-1', events });
  expect(res.status).toBe(200);
  return res.body as { accepted: string[]; rejected: unknown[] };
}

beforeAll(async () => {
  t = await createTestApp();
  owner = await t.ownerToken();
  worker = await t.workerToken();
  const [w] = await t.db.select().from(users).where(eq(users.username, 'worker')).limit(1);
  workerId = w!.id;
  const [p] = await t.db.select().from(products).where(eq(products.sku, 'KD-250')).limit(1);
  productId = p!.id;
});
afterAll(() => t.close());

describe('message text', () => {
  it('shows the amount due, or the credit when the shop has paid ahead', () => {
    expect(balanceLine(550_000)).toBe('Amount due: Rs 5,500.00.');
    expect(balanceLine(-15_000)).toBe('In credit: Rs 150.00.');
    expect(saleSmsText('Perera Stores', 'INV-2026-00042', 45_000, 45_000)).toBe(
      'Jogy Products: bill INV-2026-00042 for Rs 450.00 recorded for Perera Stores. Amount due: Rs 450.00. Thank you.',
    );
    expect(reminderSmsText('Perera Stores', 45_000).length).toBeLessThanOrEqual(160);
  });
});

describe('SMS after a van sync', () => {
  it('texts the shop once for a sale, a payment and a return, each with the new balance', async () => {
    const phone = '0771230001';
    const shopId = await newShop(phone);

    const sale = saleEvent(shopId);
    expect((await sync([sale])).accepted).toEqual([sale.uuid]);
    await vi.waitFor(() => expect(textsTo(phone)).toHaveLength(1));
    expect(textsTo(phone)[0]!.message).toMatch(
      /^Jogy Products: bill INV-\d{4}-\d+ for Rs 450\.00 recorded for Perera Stores \d+\. Amount due: Rs 450\.00\./,
    );

    await sync([paymentEvent(shopId, 20_000)]);
    await vi.waitFor(() => expect(textsTo(phone)).toHaveLength(2));
    expect(textsTo(phone)[1]!.message).toContain(
      'payment of Rs 200.00 received from Perera Stores',
    );
    expect(textsTo(phone)[1]!.message).toContain('Amount due: Rs 250.00.');

    await sync([returnEvent(shopId)]);
    await vi.waitFor(() => expect(textsTo(phone)).toHaveLength(3));
    expect(textsTo(phone)[2]!.message).toContain('return credit of Rs 150.00');
    expect(textsTo(phone)[2]!.message).toContain('Amount due: Rs 100.00.');
  });

  it('never texts twice when the van uploads the same events again', async () => {
    const phone = '0771230002';
    const shopId = await newShop(phone);
    const events = [saleEvent(shopId), paymentEvent(shopId, 5_000), returnEvent(shopId)];

    await sync(events);
    await vi.waitFor(() => expect(textsTo(phone)).toHaveLength(3));
    const again = await sync(events);
    expect(again.accepted).toHaveLength(3); // still accepted: the server holds them

    await new Promise((r) => setTimeout(r, 200));
    expect(textsTo(phone)).toHaveLength(3);
  });

  it('sends nothing to a shop with no phone number, and the sync still succeeds', async () => {
    const shopId = await newShop(null);
    const before = sms().sent.length;
    const sale = saleEvent(shopId);
    expect((await sync([sale])).accepted).toEqual([sale.uuid]);
    await new Promise((r) => setTimeout(r, 200));
    expect(sms().sent.length).toBe(before);
  });
});

describe('POST /api/shop-sms/:shopId/balance-reminder', () => {
  const remind = (shopId: string, token = owner) =>
    t.http.post(`/api/shop-sms/${shopId}/balance-reminder`).set(bearer(token));

  it('texts the shop what it owes', async () => {
    const phone = '0771230003';
    const shopId = await newShop(phone);
    await sync([saleEvent(shopId)]);

    const res = await remind(shopId);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ sent: true, to: phone });
    expect(res.body.message).toContain('Amount due: Rs 450.00.');
    expect(textsTo(phone).at(-1)!.message).toBe(res.body.message);
  });

  it('says why nothing was sent', async () => {
    const paidUp = await newShop('0771230004');
    expect((await remind(paidUp)).body).toEqual({
      sent: false,
      reason: 'This shop owes nothing, so no reminder.',
    });
    const noPhone = await newShop(null);
    expect((await remind(noPhone)).body.reason).toMatch(/no phone number/);
    expect((await remind(randomUUID())).body.reason).toBe('Shop not found.');
  });

  it('is for the owner only', async () => {
    const shopId = await newShop('0771230005');
    expect((await remind(shopId, worker)).status).toBe(403);
  });
});
