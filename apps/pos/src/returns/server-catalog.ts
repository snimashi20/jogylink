import { PosProductSchema, ShopListResponseSchema, toCents, type PosProduct, type ShopResponse } from '@jogylink/shared';
import { z } from 'zod';
import type { CachedProduct, CachedShop } from '../storage/records';
import type { PosRepository } from '../storage/repository';

/** What `authorizedFetch` returns. Injected in tests. */
export type CatalogFetch = (path: string) => Promise<Response>;

export function toCachedShop(shop: ShopResponse, serverBalanceCents = 0): CachedShop {
  return {
    id: shop.id,
    code: shop.code,
    name: shop.name,
    phone: shop.phone,
    address: shop.address,
    locality: shop.locality,
    creditLimitCents: toCents(shop.creditLimit),
    routeId: shop.routeId,
    visitOrder: shop.visitOrder,
    isActive: shop.isActive,
    serverBalanceCents,
  };
}

export function toCachedProduct(product: PosProduct): CachedProduct {
  return {
    id: product.id,
    sku: product.sku,
    name: product.name,
    unitType: product.unitType,
    wholesalePriceCents: toCents(product.wholesalePrice),
    active: true,
  };
}

/**
 * Replaces the return screen's shop and product lists with the rows the server actually has.
 *
 * The in-memory billing catalog uses made-up ids. A return saved against those is rejected,
 * because the shop and the product do not exist. Prices come from the server too, so the
 * credit the phone calculates is the credit the server will accept.
 */
export async function refreshReturnCatalog(
  repo: PosRepository,
  fetchImpl: CatalogFetch,
): Promise<void> {
  const [shopsRes, productsRes] = await Promise.all([
    fetchImpl('/shops?active=true&page=1&pageSize=100'),
    fetchImpl('/products/pos'),
  ]);
  if (!shopsRes.ok || !productsRes.ok) {
    throw new Error('Could not load shops and products from the server.');
  }

  const shops = ShopListResponseSchema.parse(await shopsRes.json());
  const products = z.array(PosProductSchema).parse(await productsRes.json());
  const existing = await repo.getRouteList(new Date(0));
  const balanceById = new Map(existing.map((shop) => [shop.id, shop.serverBalanceCents]));

  await repo.applySyncResult({
    acceptedUuids: [],
    shops: shops.items.map((shop) => toCachedShop(shop, balanceById.get(shop.id) ?? 0)),
    products: products.map(toCachedProduct),
  });
}
