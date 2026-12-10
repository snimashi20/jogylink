import { beforeEach, describe, expect, it } from 'vitest';
import { Outbox } from '../src/storage/outbox';
import type { CachedShop, SaleInput } from '../src/storage/records';
import { SqlitePosRepository, type PosRepository } from '../src/storage/repository';
import { migrateLocalDatabase } from '../src/storage/schema';
import type { SqliteDriver } from '../src/storage/types';
import { memorySqlite } from './memory-sqlite';

const START = Date.UTC(2026, 11, 8, 4, 0, 0); // 09:30 in Colombo
/** 18:30 UTC the previous day — local midnight in Colombo. */
const DAY_START = new Date(Date.UTC(2026, 11, 7, 18, 30, 0));

function clock(start = START) {
  let t = start;
  return { now: () => t, advance: (ms: number) => void (t += ms) };
}

function cachedShop(overrides: Partial<CachedShop> = {}): CachedShop {
  return {
    id: 'shop-1',
    code: 'S001',
    name: 'Lanka Stores',
    creditLimitCents: 500_000,
    routeId: 'route-1',
    visitOrder: 1,
    isActive: true,
    serverBalanceCents: 0,
    ...overrides,
  };
}

function sale(overrides: Partial<SaleInput> = {}): SaleInput {
  return {
    uuid: 'sale-1',
    shopId: 'shop-1',
    userId: 'worker-1',
    soldAt: new Date(START),
    totalCents: 15_000,
    lines: [
      {
        productId: 'product-1',
        batchId: 'batch-1',
        unitType: 'piece',
        quantity: 3,
        unitPriceCents: 5_000,
        lineTotalCents: 15_000,
      },
    ],
    ...overrides,
  };
}

describe('getRouteList', () => {
  let db: SqliteDriver;
  let time: ReturnType<typeof clock>;
  let repo: PosRepository;

  beforeEach(async () => {
    db = memorySqlite();
    await migrateLocalDatabase(db);
    time = clock();
    repo = new SqlitePosRepository(db, {
      now: time.now,
      outbox: new Outbox(db, { now: time.now }),
    });
  });

  it('returns the round in visit order', async () => {
    await repo.applySyncResult({
      acceptedUuids: [],
      shops: [
        cachedShop({ id: 'c', name: 'Third', visitOrder: 3 }),
        cachedShop({ id: 'a', name: 'First', visitOrder: 1 }),
        cachedShop({ id: 'b', name: 'Second', visitOrder: 2 }),
      ],
    });

    const list = await repo.getRouteList(DAY_START);
    expect(list.map((s) => s.id)).toEqual(['a', 'b', 'c']);
  });

  it('marks a shop billed once a sale is stored for it today', async () => {
    await repo.applySyncResult({
      acceptedUuids: [],
      shops: [cachedShop({ id: 'shop-1' }), cachedShop({ id: 'shop-2', visitOrder: 2 })],
    });

    expect((await repo.getRouteList(DAY_START)).map((s) => s.billedToday)).toEqual([false, false]);

    await repo.saveSale(sale({ shopId: 'shop-1' }));

    const list = await repo.getRouteList(DAY_START);
    expect(list.find((s) => s.id === 'shop-1')?.billedToday).toBe(true);
    expect(list.find((s) => s.id === 'shop-2')?.billedToday).toBe(false);
  });

  it('does not count yesterday’s sale as today’s visit', async () => {
    await repo.applySyncResult({ acceptedUuids: [], shops: [cachedShop()] });
    // Sold well before the start of the business day.
    await repo.saveSale(sale({ soldAt: new Date(DAY_START.getTime() - 60_000) }));

    expect((await repo.getRouteList(DAY_START))[0]?.billedToday).toBe(false);
  });

  it('counts a sale made exactly at the start of the day', async () => {
    await repo.applySyncResult({ acceptedUuids: [], shops: [cachedShop()] });
    await repo.saveSale(sale({ soldAt: DAY_START }));

    expect((await repo.getRouteList(DAY_START))[0]?.billedToday).toBe(true);
  });

  it('includes what this device has not sent yet in the balance shown', async () => {
    await repo.applySyncResult({
      acceptedUuids: [],
      shops: [cachedShop({ serverBalanceCents: 20_000 })],
    });
    await repo.saveSale(sale({ totalCents: 15_000 }));

    // The rider must see what the shop owes now, not what the server last knew.
    expect((await repo.getRouteList(DAY_START))[0]?.balanceCents).toBe(35_000);
  });

  it('leaves out a shop the owner has switched off', async () => {
    await repo.applySyncResult({
      acceptedUuids: [],
      shops: [cachedShop({ id: 'on' }), cachedShop({ id: 'off', isActive: false, visitOrder: 2 })],
    });

    expect((await repo.getRouteList(DAY_START)).map((s) => s.id)).toEqual(['on']);
  });

  it('puts shops with no route last rather than dropping them', async () => {
    await repo.applySyncResult({
      acceptedUuids: [],
      shops: [
        cachedShop({ id: 'loose', routeId: null, visitOrder: null, name: 'Unassigned' }),
        cachedShop({ id: 'on-route', routeId: 'route-1', visitOrder: 1 }),
      ],
    });

    const list = await repo.getRouteList(DAY_START);
    expect(list.map((s) => s.id)).toEqual(['on-route', 'loose']);
  });

  it('is empty, not an error, on a device that has never synced', async () => {
    expect(await repo.getRouteList(DAY_START)).toEqual([]);
  });
});
