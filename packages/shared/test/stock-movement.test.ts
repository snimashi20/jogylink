import { describe, expect, it } from 'vitest';
import {
  isAllowedStockMovement,
  STOCK_MOVEMENT_TRANSITIONS,
  StockLocationSchema,
  validateStockMovement,
} from '../src';

describe('M4 stock movement rules', () => {
  it('uses the agreed lorry location names', () => {
    expect(StockLocationSchema.parse('LORRY')).toBe('LORRY');
    expect(StockLocationSchema.parse('LORRY-QUARANTINE')).toBe('LORRY-QUARANTINE');
    expect(StockLocationSchema.safeParse('VAN').success).toBe(false);
  });

  it('allows only the documented internal transitions', () => {
    expect(STOCK_MOVEMENT_TRANSITIONS).toEqual([
      { from: 'STORE', to: 'LORRY' },
      { from: 'LORRY', to: 'STORE' },
      { from: 'LORRY-QUARANTINE', to: 'QUARANTINE' },
      { from: 'QUARANTINE', to: 'DISPOSED' },
    ]);
    expect(isAllowedStockMovement('STORE', 'LORRY')).toBe(true);
    expect(isAllowedStockMovement('LORRY', 'STORE')).toBe(true);
    expect(isAllowedStockMovement('LORRY-QUARANTINE', 'QUARANTINE')).toBe(true);
    expect(isAllowedStockMovement('QUARANTINE', 'DISPOSED')).toBe(true);
  });

  it('blocks same-location moves and moves that could restore quarantined stock to saleable stock', () => {
    expect(isAllowedStockMovement('STORE', 'STORE')).toBe(false);
    expect(isAllowedStockMovement('LORRY-QUARANTINE', 'LORRY')).toBe(false);
    expect(isAllowedStockMovement('QUARANTINE', 'STORE')).toBe(false);
    expect(isAllowedStockMovement('DISPOSED', 'STORE')).toBe(false);
  });

  it('accepts a positive whole quantity up to the transferable source balance', () => {
    expect(
      validateStockMovement({
        from: 'STORE',
        to: 'LORRY',
        quantity: 4,
        sourceBalance: 4,
      }),
    ).toEqual({ valid: true });
  });

  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1])(
    'rejects invalid transfer quantity %s',
    (quantity) => {
      expect(
        validateStockMovement({
          from: 'STORE',
          to: 'LORRY',
          quantity,
          sourceBalance: 5,
        }),
      ).toEqual({ valid: false, reason: 'invalid_quantity' });
    },
  );

  it.each([-1, 1.5, Number.NaN, Number.MAX_SAFE_INTEGER + 1])(
    'rejects invalid source balance %s',
    (sourceBalance) => {
      expect(
        validateStockMovement({
          from: 'STORE',
          to: 'LORRY',
          quantity: 1,
          sourceBalance,
        }),
      ).toEqual({ valid: false, reason: 'invalid_source_balance' });
    },
  );

  it('rejects a transfer larger than its source balance', () => {
    expect(
      validateStockMovement({
        from: 'STORE',
        to: 'LORRY',
        quantity: 3,
        sourceBalance: 2,
      }),
    ).toEqual({ valid: false, reason: 'insufficient_stock' });
  });

  it('rejects a valid quantity when the location transition is not allowed', () => {
    expect(
      validateStockMovement({
        from: 'QUARANTINE',
        to: 'LORRY',
        quantity: 1,
        sourceBalance: 5,
      }),
    ).toEqual({ valid: false, reason: 'transition_not_allowed' });
  });
});
