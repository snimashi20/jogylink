import { describe, expect, it } from 'vitest';
import { calculateStockReconciliationVariance } from '../src';

describe('calculateStockReconciliationVariance', () => {
  it('marks an exact physical count as matched', () => {
    expect(calculateStockReconciliationVariance({ expectedQty: 12, countedQty: 12 })).toEqual({
      expectedQty: 12,
      countedQty: 12,
      varianceQty: 0,
      status: 'matched',
    });
  });

  it('reports a shortage as a negative counted-minus-expected variance', () => {
    expect(calculateStockReconciliationVariance({ expectedQty: 12, countedQty: 9 })).toEqual({
      expectedQty: 12,
      countedQty: 9,
      varianceQty: -3,
      status: 'shortage',
    });
  });

  it('reports an overage as a positive counted-minus-expected variance', () => {
    expect(calculateStockReconciliationVariance({ expectedQty: 9, countedQty: 12 })).toEqual({
      expectedQty: 9,
      countedQty: 12,
      varianceQty: 3,
      status: 'overage',
    });
  });

  it('handles zero counts and zero expected stock', () => {
    expect(calculateStockReconciliationVariance({ expectedQty: 0, countedQty: 0 })).toMatchObject({
      varianceQty: 0,
      status: 'matched',
    });
    expect(calculateStockReconciliationVariance({ expectedQty: 0, countedQty: 2 })).toMatchObject({
      varianceQty: 2,
      status: 'overage',
    });
  });

  it.each([
    { expectedQty: -1, countedQty: 0 },
    { expectedQty: 1.5, countedQty: 0 },
    { expectedQty: Number.NaN, countedQty: 0 },
    { expectedQty: Number.MAX_SAFE_INTEGER + 1, countedQty: 0 },
    { expectedQty: 0, countedQty: -1 },
    { expectedQty: 0, countedQty: 1.5 },
    { expectedQty: 0, countedQty: Number.POSITIVE_INFINITY },
    { expectedQty: 0, countedQty: Number.MAX_SAFE_INTEGER + 1 },
  ])('rejects invalid quantities: %o', (input) => {
    expect(() => calculateStockReconciliationVariance(input)).toThrow(RangeError);
  });

  it('preserves exact differences at the safe integer boundary', () => {
    expect(
      calculateStockReconciliationVariance({ expectedQty: Number.MAX_SAFE_INTEGER, countedQty: 0 }),
    ).toMatchObject({ varianceQty: -Number.MAX_SAFE_INTEGER, status: 'shortage' });
  });
});