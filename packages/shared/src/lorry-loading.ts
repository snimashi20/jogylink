import { z } from 'zod';

const StockQuantitySchema = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);

export const LorryShopDemandSchema = z.object({
  shopId: z.string().trim().min(1),
  /** Expected quantity for this shop on this route run, derived from purchase history upstream. */
  expectedQty: StockQuantitySchema,
});
export type LorryShopDemand = z.infer<typeof LorryShopDemandSchema>;

export const LorryLoadProductInputSchema = z.object({
  productId: z.string().trim().min(1),
  /** One aggregated forecast per assigned shop, so a shop cannot be counted twice. */
  shopDemands: z.array(LorryShopDemandSchema),
  /** Pending orders for this product from shops on the route. */
  pendingOrderQty: StockQuantitySchema,
  /** Existing sellable stock on the lorry being prepared. */
  currentLorryQty: StockQuantitySchema,
  /** Transferable STORE stock, after holds and other commitments are accounted for. */
  availableStoreQty: StockQuantitySchema,
});
export type LorryLoadProductInput = z.infer<typeof LorryLoadProductInputSchema>;

export const LorryLoadSuggestionInputSchema = z
  .object({
    products: z.array(LorryLoadProductInputSchema),
  })
  .superRefine(({ products }, context) => {
    const seenProducts = new Set<string>();
    products.forEach((product, productIndex) => {
      if (seenProducts.has(product.productId)) {
        context.addIssue({
          code: 'custom',
          path: ['products', productIndex, 'productId'],
          message: 'Each product must appear once so existing lorry stock is deducted once.',
        });
      }
      seenProducts.add(product.productId);

      const seenShops = new Set<string>();
      product.shopDemands.forEach((demand, demandIndex) => {
        if (seenShops.has(demand.shopId)) {
          context.addIssue({
            code: 'custom',
            path: ['products', productIndex, 'shopDemands', demandIndex, 'shopId'],
            message: 'Each route shop must appear once per product.',
          });
        }
        seenShops.add(demand.shopId);
      });
    });
  });
export type LorryLoadSuggestionInput = z.infer<typeof LorryLoadSuggestionInputSchema>;

export const LorryLoadSuggestionSchema = z.object({
  productId: z.string().min(1),
  historicalDemandQty: StockQuantitySchema,
  pendingOrderQty: StockQuantitySchema,
  totalDemandQty: StockQuantitySchema,
  currentLorryQty: StockQuantitySchema,
  requiredLoadQty: StockQuantitySchema,
  availableStoreQty: StockQuantitySchema,
  suggestedLoadQty: StockQuantitySchema,
  shortfallQty: StockQuantitySchema,
});
export type LorryLoadSuggestion = z.infer<typeof LorryLoadSuggestionSchema>;

function addSafeQuantities(total: number, next: number, label: string): number {
  const result = total + next;
  if (!Number.isSafeInteger(result)) {
    throw new RangeError(label + ' exceeds the safe integer range');
  }
  return result;
}

/**
 * Calculates a simple suggestion for one lorry run.
 *
 * Historical demand is supplied as one forecast quantity per assigned shop; this function does
 * not choose the history window or query sales records. It aggregates shop demand and pending
 * orders first, subtracts the selected lorry's existing stock once per product, then caps the
 * suggestion by transferable STORE stock. It adds no safety buffer.
 */
export function calculateLorryLoadSuggestion(
  input: LorryLoadSuggestionInput,
): LorryLoadSuggestion[] {
  const validated = LorryLoadSuggestionInputSchema.parse(input);

  return validated.products.map((product) => {
    const historicalDemandQty = product.shopDemands.reduce(
      (total, demand) => addSafeQuantities(total, demand.expectedQty, 'Historical demand'),
      0,
    );
    const totalDemandQty = addSafeQuantities(
      historicalDemandQty,
      product.pendingOrderQty,
      'Total demand',
    );
    const requiredLoadQty = Math.max(0, totalDemandQty - product.currentLorryQty);
    const suggestedLoadQty = Math.min(requiredLoadQty, product.availableStoreQty);

    return {
      productId: product.productId,
      historicalDemandQty,
      pendingOrderQty: product.pendingOrderQty,
      totalDemandQty,
      currentLorryQty: product.currentLorryQty,
      requiredLoadQty,
      availableStoreQty: product.availableStoreQty,
      suggestedLoadQty,
      shortfallQty: requiredLoadQty - suggestedLoadQty,
    };
  });
}
