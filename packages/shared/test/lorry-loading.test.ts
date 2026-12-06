import { describe, expect, it } from 'vitest';
import { calculateLorryLoadSuggestion, type LorryLoadProductInput } from '../src';

function product(overrides: Partial<LorryLoadProductInput> = {}): LorryLoadProductInput {
  return {
    productId: 'product-1',
    shopDemands: [
      { shopId: 'shop-a', expectedQty: 7 },
      { shopId: 'shop-b', expectedQty: 5 },
    ],
    pendingOrderQty: 3,
    currentLorryQty: 4,
    availableStoreQty: 20,
    ...overrides,
  };
}

describe('calculateLorryLoadSuggestion', () => {
  it('aggregates every shop before subtracting existing lorry stock once per product', () => {
    expect(calculateLorryLoadSuggestion({ products: [product()] })).toEqual([
      {
        productId: 'product-1',
        historicalDemandQty: 12,
        pendingOrderQty: 3,
        totalDemandQty: 15,
        currentLorryQty: 4,
        requiredLoadQty: 11,
        availableStoreQty: 20,
        suggestedLoadQty: 11,
        shortfallQty: 0,
      },
    ]);
  });

  it('caps the suggestion at transferable store stock and reports the remaining shortfall', () => {
    const suggestion = calculateLorryLoadSuggestion({
      products: [product({ availableStoreQty: 9 })],
    });
    expect(suggestion[0]).toMatchObject({
      requiredLoadQty: 11,
      availableStoreQty: 9,
      suggestedLoadQty: 9,
      shortfallQty: 2,
    });
  });

  it('suggests zero when lorry stock already covers demand', () => {
    const suggestion = calculateLorryLoadSuggestion({
      products: [product({ currentLorryQty: 15 })],
    });
    expect(suggestion[0]).toMatchObject({
      totalDemandQty: 15,
      requiredLoadQty: 0,
      suggestedLoadQty: 0,
      shortfallQty: 0,
    });
  });

  it('never returns a negative quantity when lorry stock exceeds demand', () => {
    const suggestion = calculateLorryLoadSuggestion({
      products: [product({ currentLorryQty: 30 })],
    });
    expect(suggestion[0]?.suggestedLoadQty).toBe(0);
  });

  it('includes pending orders even when there is no historical demand', () => {
    const suggestion = calculateLorryLoadSuggestion({
      products: [
        product({
          shopDemands: [],
          pendingOrderQty: 6,
          currentLorryQty: 2,
        }),
      ],
    });
    expect(suggestion[0]).toMatchObject({
      historicalDemandQty: 0,
      totalDemandQty: 6,
      requiredLoadQty: 4,
      suggestedLoadQty: 4,
    });
  });

  it('returns an empty result when no products need consideration', () => {
    expect(calculateLorryLoadSuggestion({ products: [] })).toEqual([]);
  });

  it('rejects duplicate products so lorry stock cannot be deducted twice', () => {
    expect(() =>
      calculateLorryLoadSuggestion({
        products: [product(), product()],
      }),
    ).toThrow();
  });

  it('rejects duplicate shops within one product demand', () => {
    expect(() =>
      calculateLorryLoadSuggestion({
        products: [
          product({
            shopDemands: [
              { shopId: 'shop-a', expectedQty: 2 },
              { shopId: 'shop-a', expectedQty: 3 },
            ],
          }),
        ],
      }),
    ).toThrow();
  });

  it.each([-1, 1.5, Number.NaN, Number.MAX_SAFE_INTEGER + 1])(
    'rejects invalid quantities such as %s',
    (expectedQty) => {
      expect(() =>
        calculateLorryLoadSuggestion({
          products: [
            product({
              shopDemands: [{ shopId: 'shop-a', expectedQty }],
            }),
          ],
        }),
      ).toThrow();
    },
  );

  it('rejects a total demand that exceeds the safe integer range', () => {
    expect(() =>
      calculateLorryLoadSuggestion({
        products: [
          product({
            shopDemands: [
              { shopId: 'shop-a', expectedQty: Number.MAX_SAFE_INTEGER },
              { shopId: 'shop-b', expectedQty: 1 },
            ],
            pendingOrderQty: 0,
          }),
        ],
      }),
    ).toThrow(RangeError);
  });
});
