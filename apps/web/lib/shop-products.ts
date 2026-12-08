import type { WebProduct } from '@jogylink/shared';
import type { PublicResult } from './public-api';

/** A product as the shop pages show it: the API fields plus a photo, if the shop added one. */
export type ShopProduct = WebProduct & { imageUrl?: string | null };

/**
 * Products the website can sell today. Products sold by weight are left out until the product
 * model has a unit and pack size to show: otherwise a customer would order "2" of an unstated
 * unit at a per-what price (raised with the group, #34 review).
 */
export function sellableOnline(result: PublicResult<WebProduct[]>): PublicResult<WebProduct[]> {
  return result.kind === 'ok'
    ? { kind: 'ok', data: result.data.filter((p) => p.unitType !== 'weight') }
    : result;
}
