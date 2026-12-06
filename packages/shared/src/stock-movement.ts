import type { StockLocation } from './expiry';

/**
 * Internal location-to-location moves supported by the current M4 workflow.
 * Return intake and supplier return are external stock events owned by M7's handoff;
 * they are intentionally not represented as location-to-location transfers here.
 */
export const STOCK_MOVEMENT_TRANSITIONS = [
  { from: 'STORE', to: 'LORRY' },
  { from: 'LORRY', to: 'STORE' },
  { from: 'LORRY-QUARANTINE', to: 'QUARANTINE' },
  { from: 'QUARANTINE', to: 'DISPOSED' },
] as const satisfies readonly { from: StockLocation; to: StockLocation }[];

export interface StockMovementValidationInput {
  from: StockLocation;
  to: StockLocation;
  /** Positive whole units in the product's stock unit. */
  quantity: number;
  /** Transferable quantity at the source, read by the caller. */
  sourceBalance: number;
}

export type StockMovementValidationResult =
  | { valid: true }
  | {
      valid: false;
      reason:
        | 'transition_not_allowed'
        | 'invalid_quantity'
        | 'invalid_source_balance'
        | 'insufficient_stock';
    };

export function isAllowedStockMovement(from: StockLocation, to: StockLocation): boolean {
  return STOCK_MOVEMENT_TRANSITIONS.some(
    (transition) => transition.from === from && transition.to === to,
  );
}

/**
 * Pure preflight validation for a location transfer. The API must recheck sourceBalance
 * inside its database transaction so concurrent transfers cannot overspend the same stock.
 */
export function validateStockMovement(
  input: StockMovementValidationInput,
): StockMovementValidationResult {
  if (!isAllowedStockMovement(input.from, input.to)) {
    return { valid: false, reason: 'transition_not_allowed' };
  }
  if (!Number.isSafeInteger(input.quantity) || input.quantity <= 0) {
    return { valid: false, reason: 'invalid_quantity' };
  }
  if (!Number.isSafeInteger(input.sourceBalance) || input.sourceBalance < 0) {
    return { valid: false, reason: 'invalid_source_balance' };
  }
  if (input.quantity > input.sourceBalance) {
    return { valid: false, reason: 'insufficient_stock' };
  }
  return { valid: true };
}
