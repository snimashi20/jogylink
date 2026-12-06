import { describe, expect, it } from 'vitest';
import {
  calculateReorder,
  preferredSupplier,
  ReorderLineSchema,
  type ReorderInput,
  type ReorderSupplierOption,
} from '../src';

const sunrise: ReorderSupplierOption = {
  supplierId: 'sunrise',
  name: 'Sunrise Sweets (Matara)',
  price: 120,
  leadTimeDays: 5,
  qualityRating: 4,
  moq: null,
  isPreferred: true,
};

/**
 * The V2 worked example: 10 packs/day (280 over 28 days) × 5 days lead + 20 safety = 70.
 */
function input(overrides: Partial<ReorderInput> = {}): ReorderInput {
  return {
    productId: 'kalu-dodol',
    productName: 'Kalu Dodol 250g',
    eligibleOnHand: 70,
    confirmedInbound: 0,
    commitments: 0,
    sales: { posUnits: 280, webUnits: 0, windowDays: 28, daysOfHistory: 28 },
    minHistoryDays: 14,
    manualReorderLevel: null,
    safetyStock: 20,
    coverDays: 14,
    suppliers: [sunrise],
    ...overrides,
  };
}

describe('the V2 example: 10/day × 5 days + 20 safety = 70', () => {
  it('alerts at an inventory position of exactly 70', () => {
    const line = calculateReorder(input({ eligibleOnHand: 70 }));
    expect(line).not.toBeNull();
    expect(line).toMatchObject({
      avgDailySales: 10,
      leadTimeDays: 5,
      safetyStock: 20,
      reorderPoint: 70,
      reorderPointSource: 'computed',
      computedReorderPoint: 70,
      inventoryPosition: 70,
      historyStatus: 'sufficient',
      supplierId: 'sunrise',
    });
  });

  it('does not alert at 71', () => {
    expect(calculateReorder(input({ eligibleOnHand: 71 }))).toBeNull();
  });

  it('produces a line that matches the frozen contract', () => {
    expect(() => ReorderLineSchema.parse(calculateReorder(input()))).not.toThrow();
  });

  it('suggests enough for lead time + cover period + safety: 10 × (5 + 14) + 20 − 42 = 168', () => {
    const line = calculateReorder(input({ eligibleOnHand: 42 }));
    expect(line?.suggestedQty).toBe(168);
  });
});

describe('both channels are counted', () => {
  it('website orders raise the average and so the reorder point', () => {
    const posOnly = calculateReorder(input({ eligibleOnHand: 0 }));
    const withWeb = calculateReorder(
      input({
        eligibleOnHand: 0,
        sales: { posUnits: 280, webUnits: 56, windowDays: 28, daysOfHistory: 28 },
      }),
    );
    expect(posOnly?.avgDailySales).toBe(10);
    expect(withWeb?.avgDailySales).toBe(12);
    expect(withWeb?.reorderPoint).toBe(80); // 12 × 5 + 20
  });

  it('website demand alone can trigger a reorder that POS demand would not', () => {
    const position = { eligibleOnHand: 75 };
    expect(calculateReorder(input(position))).toBeNull();
    expect(
      calculateReorder(
        input({
          ...position,
          sales: { posUnits: 280, webUnits: 56, windowDays: 28, daysOfHistory: 28 },
        }),
      ),
    ).not.toBeNull();
  });
});

describe('inventory position', () => {
  it('a confirmed pending PO raises the position, so there is no duplicate alert', () => {
    expect(calculateReorder(input({ eligibleOnHand: 30 }))).not.toBeNull();
    expect(calculateReorder(input({ eligibleOnHand: 30, confirmedInbound: 100 }))).toBeNull();
  });

  it('unfulfilled website commitments lower the position', () => {
    expect(calculateReorder(input({ eligibleOnHand: 80 }))).toBeNull();
    const line = calculateReorder(input({ eligibleOnHand: 80, commitments: 15 }));
    expect(line?.inventoryPosition).toBe(65);
  });

  it('can go negative when commitments exceed stock', () => {
    const line = calculateReorder(input({ eligibleOnHand: 5, commitments: 10 }));
    expect(line?.inventoryPosition).toBe(-5);
  });

  it('only the eligible quantity the caller passes is counted (blocked / quarantine are excluded upstream)', () => {
    // 40 sellable + 200 quarantined: the caller passes 40, so the alert still fires.
    expect(calculateReorder(input({ eligibleOnHand: 40 }))?.inventoryPosition).toBe(40);
  });
});

describe('manual reorder level', () => {
  it('overrides the computed level, and the computed one is still shown', () => {
    const line = calculateReorder(input({ eligibleOnHand: 90, manualReorderLevel: 100 }));
    expect(line).toMatchObject({
      reorderPoint: 100,
      reorderPointSource: 'manual',
      computedReorderPoint: 70,
    });
  });

  it('can also be lower than the computed level, holding off the alert', () => {
    expect(calculateReorder(input({ eligibleOnHand: 60, manualReorderLevel: 50 }))).toBeNull();
  });
});

describe('insufficient history', () => {
  const thin = { posUnits: 50, webUnits: 0, windowDays: 28, daysOfHistory: 10 };

  it('falls back to the manual level, with no computed level', () => {
    const line = calculateReorder(
      input({ eligibleOnHand: 30, manualReorderLevel: 40, sales: thin }),
    );
    expect(line).toMatchObject({
      historyStatus: 'insufficient',
      avgDailySales: null,
      computedReorderPoint: null,
      reorderPoint: 40,
      reorderPointSource: 'manual',
      suggestedQty: 10, // lift the position back to the manual level
    });
  });

  it('gives no alert when there is no manual level either', () => {
    expect(calculateReorder(input({ eligibleOnHand: 0, sales: thin }))).toBeNull();
  });

  it('averages over the days actually recorded, not the full window', () => {
    // 20 days on record, 200 units → 10/day, the same as a full 28-day history.
    const line = calculateReorder(
      input({
        eligibleOnHand: 0,
        sales: { posUnits: 200, webUnits: 0, windowDays: 28, daysOfHistory: 20 },
      }),
    );
    expect(line?.avgDailySales).toBe(10);
    expect(line?.computedReorderPoint).toBe(70);
  });
});

describe('suggested quantity', () => {
  it('rounds demand up so stock is never under-planned', () => {
    // 100 units / 28 days × 5 days = 17.86 → 18, + 20 safety = 38
    const line = calculateReorder(
      input({
        eligibleOnHand: 0,
        sales: { posUnits: 100, webUnits: 0, windowDays: 28, daysOfHistory: 28 },
      }),
    );
    expect(line?.reorderPoint).toBe(38);
  });

  it("respects the supplier's minimum order quantity", () => {
    const line = calculateReorder(
      input({ eligibleOnHand: 70, suppliers: [{ ...sunrise, moq: 500 }] }),
    );
    expect(line?.suggestedQty).toBe(500);
  });

  it('lifts the position to a manual level above what the demand alone would order', () => {
    // A slow seller: 1/day → demand over 5 + 14 days = 19, + 20 safety = 39. The owner's level
    // is 100 and only 10 are held, so ordering 29 would leave it under its own level.
    const line = calculateReorder(
      input({
        eligibleOnHand: 10,
        manualReorderLevel: 100,
        sales: { posUnits: 28, webUnits: 0, windowDays: 28, daysOfHistory: 28 },
      }),
    );
    expect(line).toMatchObject({ reorderPoint: 100, reorderPointSource: 'manual' });
    expect(line?.suggestedQty).toBe(90);
  });

  it('a manual level with no sales at all still orders up to that level', () => {
    const line = calculateReorder(
      input({
        eligibleOnHand: 0,
        manualReorderLevel: 30,
        suppliers: [],
        sales: { posUnits: 0, webUnits: 0, windowDays: 28, daysOfHistory: 28 },
      }),
    );
    expect(line?.suggestedQty).toBe(30);
  });

  it('is always at least one', () => {
    const line = calculateReorder(
      input({
        eligibleOnHand: 70,
        manualReorderLevel: 70,
        sales: { posUnits: 0, webUnits: 0, windowDays: 28, daysOfHistory: 0 },
      }),
    );
    expect(line?.suggestedQty).toBe(1);
  });
});

describe('suppliers', () => {
  const coconut: ReorderSupplierOption = {
    supplierId: 'coconut',
    name: 'Coconut Hill',
    price: 110,
    leadTimeDays: 8,
    qualityRating: 3,
    moq: 50,
    isPreferred: false,
  };
  const galle: ReorderSupplierOption = {
    supplierId: 'galle',
    name: 'Galle Treats',
    price: 110,
    leadTimeDays: 3,
    qualityRating: null,
    moq: null,
    isPreferred: false,
  };

  it('uses the preferred supplier and lists the others cheapest first, then fastest', () => {
    const line = calculateReorder(
      input({ eligibleOnHand: 0, suppliers: [coconut, sunrise, galle] }),
    );
    expect(line?.supplierId).toBe('sunrise');
    expect(line?.alternatives.map((a) => a.supplierId)).toEqual(['galle', 'coconut']);
    expect(line?.alternatives[0]).not.toHaveProperty('isPreferred');
  });

  it('never switches supplier on its own: lead time comes from the preferred one', () => {
    const line = calculateReorder(input({ eligibleOnHand: 0, suppliers: [galle, sunrise] }));
    expect(line?.leadTimeDays).toBe(5);
  });

  it('a single supplier counts as preferred', () => {
    expect(preferredSupplier([{ ...galle }])?.supplierId).toBe('galle');
    expect(preferredSupplier([galle, coconut])).toBeNull();
  });

  it('with no supplier recorded, only a manual level can alert, and the owner must pick one', () => {
    expect(calculateReorder(input({ eligibleOnHand: 0, suppliers: [] }))).toBeNull();
    const line = calculateReorder(
      input({ eligibleOnHand: 0, suppliers: [], manualReorderLevel: 30 }),
    );
    expect(line).toMatchObject({
      supplierId: null,
      supplierName: null,
      computedReorderPoint: null,
    });
  });
});

describe('input checks', () => {
  it('refuses negative or fractional quantities', () => {
    expect(() => calculateReorder(input({ eligibleOnHand: -1 }))).toThrow(RangeError);
    expect(() => calculateReorder(input({ safetyStock: 2.5 }))).toThrow(RangeError);
    expect(() =>
      calculateReorder(
        input({ sales: { posUnits: 1, webUnits: 0, windowDays: 0, daysOfHistory: 0 } }),
      ),
    ).toThrow(RangeError);
  });
});
