import {
  calculateReturnCreditCents,
  PosProductSchema,
  ShopListResponseSchema,
  toCents,
  type PosProduct,
  type ShopResponse,
} from '@jogylink/shared';
import { z } from 'zod';
import type { PosRepository, UnsyncedReturnTarget } from '../storage/repository';
import type { CatalogFetch } from './server-catalog';
import { toCachedProduct, toCachedShop } from './server-catalog';

/**
 * The office database gives every product a new id when it restarts. Returns already on the
 * phone still name the old id, and the server refuses them. Match the same sku (and shop code)
 * and put the return back in the queue with the id the server has now.
 */
export async function alignUnsyncedReturns(
  repo: PosRepository,
  fetchImpl: CatalogFetch,
): Promise<number> {
  let shopsRes: Response;
  let productsRes: Response;
  try {
    [shopsRes, productsRes] = await Promise.all([
      fetchImpl('/shops?active=true&page=1&pageSize=100'),
      fetchImpl('/products/pos'),
    ]);
  } catch {
    return 0;
  }
  if (!shopsRes.ok || !productsRes.ok) return 0;

  const shops = ShopListResponseSchema.parse(await shopsRes.json());
  const products = z.array(PosProductSchema).parse(await productsRes.json());
  if (products.length === 0) return 0;

  const currentProductIds = new Set(products.map((product) => product.id));
  const productBySku = new Map(products.map((product) => [product.sku, product]));
  const currentShopIds = new Set(shops.items.map((shop) => shop.id));
  const shopByCode = new Map(shops.items.map((shop) => [shop.code, shop]));

  const queued = await repo.listUnsyncedReturnTargets();
  let changed = 0;
  for (const row of queued) {
    const next = retarget(row, {
      currentProductIds,
      productBySku,
      currentShopIds,
      shopByCode,
    });
    if (!next) continue;
    await repo.rewriteUnsyncedReturn(next);
    changed += 1;
  }

  const existing = await repo.getRouteList(new Date(0));
  const balanceById = new Map(existing.map((shop) => [shop.id, shop.serverBalanceCents]));
  await repo.applySyncResult({
    acceptedUuids: [],
    shops: shops.items.map((shop) => toCachedShop(shop, balanceById.get(shop.id) ?? 0)),
    products: products.map(toCachedProduct),
  });
  await repo.forgetProductsExcept(products.map((product) => product.id));
  return changed;
}

function retarget(
  row: UnsyncedReturnTarget,
  catalog: {
    currentProductIds: Set<string>;
    productBySku: Map<string, PosProduct>;
    currentShopIds: Set<string>;
    shopByCode: Map<string, ShopResponse>;
  },
): { uuid: string; shopId: string; productId: string; creditCents: number; payload: unknown } | null {
  let payload: Record<string, unknown>;
  try {
    const parsed = JSON.parse(row.payload) as unknown;
    if (!parsed || typeof parsed !== 'object') return null;
    payload = parsed as Record<string, unknown>;
  } catch {
    return null;
  }

  let shopId = row.shopId;
  let productId = row.productId;
  let creditCents = typeof payload.creditCents === 'number' ? payload.creditCents : 0;
  let changed = false;

  if (!catalog.currentProductIds.has(productId)) {
    const match = row.productSku ? catalog.productBySku.get(row.productSku) : undefined;
    if (!match || match.unitType !== row.returnUnit) return null;
    let nextCredit: number;
    try {
      nextCredit = calculateReturnCreditCents({
        returnUnit: match.unitType,
        quantityReturned: row.quantityReturned,
        isPartial: row.isPartial,
        unitsPerPack: row.isPartial && row.returnUnit === 'piece' ? row.unitsPerPack : null,
        wholesalePriceCents: toCents(match.wholesalePrice),
      });
    } catch {
      return null;
    }
    productId = match.id;
    creditCents = nextCredit;
    changed = true;
  }

  if (!catalog.currentShopIds.has(shopId)) {
    const match = row.shopCode ? catalog.shopByCode.get(row.shopCode) : undefined;
    if (!match) return null;
    shopId = match.id;
    changed = true;
  }

  if (!changed) return null;

  return {
    uuid: row.uuid,
    shopId,
    productId,
    creditCents,
    payload: {
      ...payload,
      shopId,
      productId,
      creditCents,
      saleUuid: null,
      saleLineNo: null,
    },
  };
}
