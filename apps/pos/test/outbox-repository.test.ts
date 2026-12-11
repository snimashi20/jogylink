import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CreateSale, SaleResponse } from '@jogylink/shared';
import { OutboxBillingRepository } from '../src/billing/outbox-repository';
import type {
  PosBillingRepository,
  PosSellableItem,
  PosShopSummary,
} from '../src/billing/repository';
import { Outbox } from '../src/storage/outbox';
import { SqlitePosRepository } from '../src/storage/repository';
import { migrateLocalDatabase } from '../src/storage/schema';
import type { SqliteDriver } from '../src/storage/types';
import { memorySqlite } from './memory-sqlite';

const SHOP = '11111111-1111-4111-8111-111111111101';
const PRODUCT = '22222222-2222-4222-8222-222222222201';
const WORKER = '33333333-3333-4333-8333-333333333301';
const SOLD_AT = new Date(Date.UTC(2026, 11, 7, 4, 30));

const item = (over: Partial<PosSellableItem> = {}): PosSellableItem => ({
  productId: PRODUCT,
  sku: 'KD-250',
  name: 'Kalu Dodol 250g',
  wholesalePrice: 150,
  batchId: '44444444-4444-4444-8444-444444444401',
  batchCode: 'B-20260815',
  expiryStage: 'safe',
  daysLeft: 84,
  qtyOnVan: 60,
  ...over,
});

const shop = (): PosShopSummary => ({
  id: SHOP,
  code: 'SH-0142',
  name: 'Nimal Stores',
  locality: 'Horana',
  phone: '0771234567',
  routeLabel: 'Route A · Day 3',
  outstandingBalance: 2400,
  lastPaidAmount: 3000,
  lastPaidDate: '22/10/2026',
  overdueDays: 2,
});

const saleResponse = (id: string): SaleResponse =>
  ({
    id,
    shopId: SHOP,
    total: 300,
    paidAmount: 100,
  }) as unknown as SaleResponse;

/** A stand-in for M5's repository: records what it was asked, answers like the real one. */
function fakeBase(catalogue: PosSellableItem[] = [item()]) {
  const saveSale = vi.fn(async (input: CreateSale) => saleResponse(input.id ?? 'generated'));
  const base: PosBillingRepository = {
    getRouteShops: vi.fn(async () => [shop()]),
    getShopById: vi.fn(async () => shop()),
    getSellableVanCatalog: vi.fn(async () => catalogue),
    saveSale,
    confirmSignature: vi.fn(async () => saleResponse('x')),
    getSaleById: vi.fn(async () => null),
    getSyncStatus: vi.fn(() => ({ pending: 0, lastSyncedAt: null })),
  };
  return { base, saveSale };
}

const createSale = (over: Partial<CreateSale> = {}): CreateSale =>
  ({
    id: '55555555-5555-4555-8555-555555555501',
    shopId: SHOP,
    soldAt: SOLD_AT,
    lines: [
      {
        productId: PRODUCT,
        batchId: null,
        batchCode: 'B-20260815',
        qty: 2,
        priceType: 'wholesale',
      },
    ],
    returns: [],
    returnsDeducted: 0,
    previousBalance: 2400,
    paidAmount: 0,
    signatureReceived: false,
    ...over,
  }) as CreateSale;

let db: SqliteDriver;
let device: SqlitePosRepository;
let outbox: Outbox;

beforeEach(async () => {
  db = memorySqlite();
  await migrateLocalDatabase(db);
  outbox = new Outbox(db);
  device = new SqlitePosRepository(db, { outbox });
});

function build(base: PosBillingRepository, engine?: { syncNow: () => Promise<never> }) {
  let n = 0;
  return new OutboxBillingRepository({
    base,
    device,
    engine: engine as never,
    currentUserId: () => WORKER,
    now: () => SOLD_AT,
    newUuid: () => `66666666-6666-4666-8666-66666666650${++n}`,
  });
}

describe('OutboxBillingRepository', () => {
  it('writes the sale to this device and queues it before the screen is told it saved', async () => {
    const { base, saveSale } = fakeBase();
    const repo = build(base);

    await repo.saveSale(createSale(), 'Kamal');

    const stored = await device.getSale('55555555-5555-4555-8555-555555555501');
    expect(stored).not.toBeNull();
    // 2 × Rs 150, in cents, taken from the van catalogue rather than from the screen.
    expect(stored?.totalCents).toBe(30000);
    expect(stored?.syncedAt).toBeNull();
    expect(await device.getUnsentCount()).toBe(1);
    expect(saveSale).toHaveBeenCalledTimes(1);
  });

  it('queues the cash taken at the shop as its own event, in the same transaction', async () => {
    const { base } = fakeBase();
    const repo = build(base);

    await repo.saveSale(createSale({ paidAmount: 200 }), 'Kamal');

    const pending = await outbox.pending(10);
    expect(pending.map((event) => event.type).sort()).toEqual(['payment', 'sale']);
    expect(pending.find((event) => event.type === 'payment')?.payload).toMatchObject({
      method: 'cash',
    });
    // The sale adds Rs 300 and the cash takes Rs 200 off, so the shop owes Rs 100 more.
    expect(await device.getBalance(SHOP)).toBe(10000);
  });

  it.each([200, 300])(
    'records a PayHere collection of Rs %i once across retries',
    async (amount) => {
      const { base } = fakeBase();
      const repo = build(base);

      const sale = createSale({ paidAmount: amount });
      await repo.saveSale(sale, 'Kamal', 'payhere');
      await repo.saveSale(sale, 'Kamal', 'payhere');

      const payments = (await outbox.pending(10)).filter((event) => event.type === 'payment');
      expect(payments).toHaveLength(1);
      expect(payments[0]?.payload).toMatchObject({
        shopId: SHOP,
        method: 'payhere',
        amountCents: amount * 100,
      });
      expect(await device.getBalance(SHOP)).toBe((300 - amount) * 100);
    },
  );

  it('records no payment event when the shop paid nothing', async () => {
    const { base } = fakeBase();
    const repo = build(base);

    await repo.saveSale(createSale({ paidAmount: 0 }), 'Kamal', 'payhere');

    const pending = await outbox.pending(10);
    expect(pending.map((event) => event.type)).toEqual(['sale']);
  });

  it('cannot create a second sale when the screen retries with the same id', async () => {
    const { base } = fakeBase();
    const repo = build(base);

    await repo.saveSale(createSale({ paidAmount: 200 }), 'Kamal');
    await repo.saveSale(createSale({ paidAmount: 200 }), 'Kamal');

    expect(await device.getUnsentCount()).toBe(2); // the sale and its one payment
    expect(await device.getBalance(SHOP)).toBe(10000);
  });

  it('asks the engine to upload at once, and does not wait for it', async () => {
    const { base } = fakeBase();
    const syncNow = vi.fn(() => new Promise<never>(() => undefined)); // never settles
    const repo = build(base, { syncNow });

    await repo.saveSale(createSale(), 'Kamal'); // resolves although the upload has not

    expect(syncNow).toHaveBeenCalledTimes(1);
  });

  it('survives an upload that fails, because the sale is already on the disk', async () => {
    const { base } = fakeBase();
    const syncNow = vi.fn(() => Promise.reject(new Error('no signal')) as Promise<never>);
    const repo = build(base, { syncNow });

    await expect(repo.saveSale(createSale(), 'Kamal')).resolves.toBeDefined();
    expect(await device.getUnsentCount()).toBe(1);
  });

  it('refuses an item that is not on the van instead of billing it at nothing', async () => {
    const { base } = fakeBase([]);
    const repo = build(base);

    await expect(repo.saveSale(createSale(), 'Kamal')).rejects.toThrow(/no longer on the van/);
    expect(await device.getUnsentCount()).toBe(0);
  });

  it('reports the real queue to the billing screens, refused events included', async () => {
    const { base } = fakeBase();
    const lastSyncedAt = new Date(Date.UTC(2026, 11, 7, 3, 0));
    const repo = build(base, undefined);
    const withEngine = new OutboxBillingRepository({
      base,
      device,
      engine: {
        syncNow: async () => ({ uploaded: 0, rejected: 0, pending: 0, error: null }),
        getState: () => ({
          phase: 'idle',
          connected: true,
          pending: 3,
          needsAttention: 1,
          lastSyncedAt,
          lastAttemptAt: null,
          lastError: null,
          lastUploaded: 0,
          nextRetryAt: null,
        }),
      } as never,
      currentUserId: () => WORKER,
    });

    expect(withEngine.getSyncStatus()).toEqual({ pending: 4, lastSyncedAt });
    // With no engine it falls back to whatever M5's repository said, rather than claiming zero.
    expect(repo.getSyncStatus()).toEqual({ pending: 0, lastSyncedAt: null });
  });

  it('leaves reads to M5, because the device cache has no batches or expiry stages', async () => {
    const { base } = fakeBase();
    const repo = build(base);

    await repo.getRouteShops('nim');
    await repo.getSellableVanCatalog();

    expect(base.getRouteShops).toHaveBeenCalledWith('nim');
    expect(base.getSellableVanCatalog).toHaveBeenCalled();
  });
});
