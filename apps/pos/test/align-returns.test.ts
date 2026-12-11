import { describe, expect, it } from 'vitest';
import { Outbox } from '../src/storage/outbox';
import { SqlitePosRepository } from '../src/storage/repository';
import { migrateLocalDatabase } from '../src/storage/schema';
import { alignUnsyncedReturns } from '../src/returns/align-returns';
import { memorySqlite } from './memory-sqlite';

const SHOP_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const OLD_PRODUCT = '3c7dcb8c-3053-4ab4-b4fd-5ac609980fb9';
const NEW_PRODUCT = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const RETURN_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('returns the office refused because a product id changed', () => {
  it('points the return at the same sku and queues it again', async () => {
    const db = memorySqlite();
    await migrateLocalDatabase(db);
    const outbox = new Outbox(db);
    const repo = new SqlitePosRepository(db, { outbox });

    await repo.applySyncResult({
      acceptedUuids: [],
      shops: [
        {
          id: SHOP_ID,
          code: 'SH-0001',
          name: 'Nuwan Traders',
          creditLimitCents: 500000,
          isActive: true,
          serverBalanceCents: 0,
        },
      ],
      products: [
        {
          id: OLD_PRODUCT,
          sku: 'KD-500',
          name: 'Kalu Dodol 500g',
          unitType: 'piece',
          wholesalePriceCents: 29000,
          active: true,
        },
      ],
    });
    await repo.saveReturn({
      uuid: RETURN_ID,
      shopId: SHOP_ID,
      productId: OLD_PRODUCT,
      returnUnit: 'piece',
      quantityReturned: 1,
      isPartial: false,
      creditCents: 29000,
      reason: 'expired',
      photoSha256: 'ab'.repeat(32),
      signatureReceived: true,
      signerName: 'Sunil',
      returnedAt: new Date('2026-12-10T00:00:00.000Z'),
    });
    await outbox.recordRejections([
      { uuid: RETURN_ID, reason: `Product ${OLD_PRODUCT} was not found` },
    ]);

    const changed = await alignUnsyncedReturns(repo, async (path) => {
      if (path.startsWith('/shops')) {
        return jsonResponse({
          items: [
            {
              id: SHOP_ID,
              code: 'SH-0001',
              name: 'Nuwan Traders',
              phone: null,
              address: null,
              locality: 'Matara',
              creditLimit: 5000,
              routeId: null,
              visitOrder: null,
              isActive: true,
              createdAt: '2026-12-01T00:00:00.000Z',
              updatedAt: '2026-12-01T00:00:00.000Z',
            },
          ],
          page: 1,
          pageSize: 100,
          total: 1,
        });
      }
      return jsonResponse([
        {
          id: NEW_PRODUCT,
          sku: 'KD-500',
          name: 'Kalu Dodol 500g',
          unitType: 'piece',
          wholesalePrice: 290,
        },
      ]);
    });

    expect(changed).toBe(1);
    expect(await repo.getRejectedEvents()).toEqual([]);
    const [pending] = await outbox.pending();
    expect(pending?.payload).toMatchObject({
      productId: NEW_PRODUCT,
      shopId: SHOP_ID,
      creditCents: 29000,
    });
    expect((await repo.getProducts()).map((product) => product.id)).toEqual([NEW_PRODUCT]);
  });
});
