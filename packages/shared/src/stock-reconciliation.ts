/**
 * Pure variance calculation for a route stock count.
 *
 * The caller supplies expected quantity after applying sales and returns from their owning
 * modules. This function does not infer expected stock, persist counts, or create stock movements.
 */
export interface StockReconciliationVarianceInput {
  /** Expected remaining stock, already derived by the caller. */
  expectedQty: number;
  /** Physical count entered by the caller. */
  countedQty: number;
}

export type StockReconciliationStatus = 'matched' | 'shortage' | 'overage';

export interface StockReconciliationVariance extends StockReconciliationVarianceInput {
  /** Physical count minus expected quantity: negative is a shortage; positive is an overage. */
  varianceQty: number;
  status: StockReconciliationStatus;
}

/**
 * Compare one expected stock quantity with its physical count. Quantities are whole stock units;
 * both must be nonnegative safe integers so the difference remains exact in JavaScript.
 */
export function calculateStockReconciliationVariance(
  input: StockReconciliationVarianceInput,
): StockReconciliationVariance {
  if (!Number.isSafeInteger(input.expectedQty) || input.expectedQty < 0) {
    throw new RangeError('expectedQty must be a nonnegative safe integer');
  }
  if (!Number.isSafeInteger(input.countedQty) || input.countedQty < 0) {
    throw new RangeError('countedQty must be a nonnegative safe integer');
  }

  const varianceQty = input.countedQty - input.expectedQty;
  return {
    expectedQty: input.expectedQty,
    countedQty: input.countedQty,
    varianceQty,
    status: varianceQty === 0 ? 'matched' : varianceQty < 0 ? 'shortage' : 'overage',
  };
}