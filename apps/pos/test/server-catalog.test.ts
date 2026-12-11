import { describe, expect, it } from 'vitest';
import { Outbox } from '../src/storage/outbox';
import { SqlitePosRepository } from '../src/storage/repository';
import { migrateLocalDatabase } from '../src/storage/schema';
import { refreshReturnCatalog } from '../src/returns/server-catalog';
import { memorySqlite } from './memory-sqlite';

const SHOP_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const PRODUCT_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

describe('return catalog from the server', () => {
  it('caches the server shop and product, not the demo catalog', async () => {
    const db = memorySqlite();
    await migrateLocalDatabase(db);
    const repo = new SqlitePosRepository(db, { outbox: new Outbox(db) });

    await refreshReturnCatalog(repo, async (path) => {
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
          id: PRODUCT_ID,
          sku: 'KD-500',
          name: 'Kalu Dodol 500g',
          unitType: 'piece',
          wholesalePrice: 290,
        },
      ]);
    });

    const shops = await repo.getRouteList(new Date(0));
    const products = await repo.getProducts();
    expect(shops.map((shop) => shop.id)).toEqual([SHOP_ID]);
    expect(shops[0]?.name).toBe('Nuwan Traders');
    expect(products.map((product) => product.id)).toEqual([PRODUCT_ID]);
    expect(products[0]?.wholesalePriceCents).toBe(29000);
  });

  it('drops a queued return whose shop is not on the server', async () => {
    const db = memorySqlite();
    await migrateLocalDatabase(db);
    const repo = new SqlitePosRepository(db, { outbox: new Outbox(db) });
    const fakeId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
    await repo.saveReturn({
      uuid: fakeId,
      shopId: '11111111-1111-4111-8111-111111111101',
      productId: '22222222-2222-4222-8222-222222222201',
      returnUnit: 'piece',
      quantityReturned: 1,
      isPartial: false,
      creditCents: 15000,
      reason: 'expired',
      photoSha256: 'ab'.repeat(32),
      signatureReceived: true,
      signerName: 'Sunil',
      returnedAt: new Date('2026-12-10T00:00:00.000Z'),
    });

    expect(await repo.discardUnsyncedLegacyReturns()).toBe(1);
    expect(await repo.getUnsentCount()).toBe(0);
  });
});
