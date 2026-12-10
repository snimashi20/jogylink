import { describe, expect, it } from 'vitest';
import {
  CreateBatchSchema,
  CreateSupplierSchema,
  StockValueResponseSchema,
  SupplierPurchaseCostsQuerySchema,
  SupplierPurchaseCostsReportResponseSchema,
  UpdateSupplierRatingSchema,
  UpdateSupplierSchema,
  formatBatchCode,
} from '../src';

const UUID_A = '3f2b8a0e-5d1c-4c57-9a52-0a1f6f1d2b11';
const UUID_B = '7a1c9d2e-1111-4444-8888-0a1f6f1d2b22';

describe('supplier schemas', () => {
  it('accepts valid doorstep and courier suppliers and normalises code', () => {
    const doorstep = CreateSupplierSchema.parse({
      code: ' sup-001 ',
      name: 'Kandy Sweets Producers',
      deliveryMethod: 'doorstep',
      returnTerms: 'Replace expired packs within 7 days',
      phone: '+94 77 123 4567',
      email: 'orders@kandysweets.lk',
    });
    expect(doorstep.code).toBe('SUP-001');
    expect(doorstep.leadTimeDays).toBe(3);

    const courier = CreateSupplierSchema.safeParse({
      code: 'SUP-002',
      name: 'Matara Treacle Co',
      deliveryMethod: 'courier',
      qualityRating: 5,
    });
    expect(courier.success).toBe(true);
  });

  it('rejects invalid delivery method, email, rating, and empty updates', () => {
    expect(
      CreateSupplierSchema.safeParse({
        code: 'SUP-003',
        name: 'Test',
        deliveryMethod: 'drone',
      }).success,
    ).toBe(false);

    expect(
      CreateSupplierSchema.safeParse({
        code: 'SUP-003',
        name: 'Test',
        deliveryMethod: 'doorstep',
        email: 'not-an-email',
      }).success,
    ).toBe(false);

    expect(UpdateSupplierRatingSchema.safeParse({ qualityRating: 0 }).success).toBe(false);
    expect(UpdateSupplierRatingSchema.safeParse({ qualityRating: 6 }).success).toBe(false);
    expect(UpdateSupplierRatingSchema.safeParse({ qualityRating: 4 }).success).toBe(true);
    expect(UpdateSupplierSchema.safeParse({}).success).toBe(false);
  });
});

describe('batch schemas', () => {
  const valid = {
    batchCode: ' b-20261206-001 ',
    productId: UUID_A,
    supplierId: UUID_B,
    qtyReceived: 50,
    purchasePrice: 120.5,
    productionDate: '2026-12-01',
    expiryDate: '2027-02-15',
  };

  it('accepts a valid batch intake and normalises batchCode', () => {
    const parsed = CreateBatchSchema.parse(valid);
    expect(parsed.batchCode).toBe('B-20261206-001');
    expect(parsed.held).toBe(false);
  });

  it('rejects expiryDate on or before productionDate, invalid quantities, and negative prices', () => {
    expect(
      CreateBatchSchema.safeParse({
        ...valid,
        productionDate: '2026-12-01',
        expiryDate: '2026-12-01',
      }).success,
    ).toBe(false);

    expect(
      CreateBatchSchema.safeParse({
        ...valid,
        productionDate: '2026-12-10',
        expiryDate: '2026-12-01',
      }).success,
    ).toBe(false);

    expect(CreateBatchSchema.safeParse({ ...valid, qtyReceived: 0 }).success).toBe(false);
    expect(CreateBatchSchema.safeParse({ ...valid, qtyReceived: 1.5 }).success).toBe(false);
    expect(CreateBatchSchema.safeParse({ ...valid, purchasePrice: -10 }).success).toBe(false);
    expect(CreateBatchSchema.safeParse({ ...valid, purchasePrice: 10.123 }).success).toBe(false);
  });

  it('formats and validates batch codes', () => {
    expect(formatBatchCode('2026-12-06', 1)).toBe('B-20261206-001');
    expect(formatBatchCode('2026-12-06', 42)).toBe('B-20261206-042');
    expect(() => formatBatchCode('2026-02-31', 1)).toThrow(RangeError);
    expect(() => formatBatchCode('2026-12-06', 0)).toThrow(RangeError);
  });

  it('validates stock value summary payloads with exact 2-decimal money', () => {
    expect(
      StockValueResponseSchema.parse({
        sellableStockValue: 18500.75,
        storeStockValue: 12000.25,
        lorryStockValue: 6500.5,
        totalSellableUnits: 145,
        activeBatchCount: 4,
      }),
    ).toEqual({
      sellableStockValue: 18500.75,
      storeStockValue: 12000.25,
      lorryStockValue: 6500.5,
      totalSellableUnits: 145,
      activeBatchCount: 4,
    });

    expect(
      StockValueResponseSchema.safeParse({
        sellableStockValue: 10.123,
        storeStockValue: 10.123,
        lorryStockValue: 0,
        totalSellableUnits: 1,
        activeBatchCount: 1,
      }).success,
    ).toBe(false);
  });
});

describe('supplier purchase cost report schemas', () => {
  it('validates optional from/to calendar dates and rejects reversed or malformed ranges', () => {
    expect(SupplierPurchaseCostsQuerySchema.parse({})).toEqual({});
    expect(
      SupplierPurchaseCostsQuerySchema.parse({ from: '2026-11-01', to: '2026-12-01' }),
    ).toEqual({
      from: '2026-11-01',
      to: '2026-12-01',
    });

    expect(
      SupplierPurchaseCostsQuerySchema.safeParse({ from: '2026-12-10', to: '2026-12-01' }).success,
    ).toBe(false);
    expect(SupplierPurchaseCostsQuerySchema.safeParse({ from: '2026-02-30' }).success).toBe(false);
    expect(SupplierPurchaseCostsQuerySchema.safeParse({ to: '12-01-2026' }).success).toBe(false);
  });

  it('validates purchase-cost report response payloads with exact 2-decimal money', () => {
    const parsed = SupplierPurchaseCostsReportResponseSchema.parse({
      from: '2026-11-01',
      to: '2026-12-01',
      rows: [
        {
          supplierId: UUID_A,
          supplierCode: 'SUP-RUHUNU',
          supplierName: 'Ruhunu Sweets (Matara)',
          isActive: true,
          batchCount: 2,
          heldBatchCount: 1,
          totalUnitsReceived: 100,
          totalPurchaseCost: 14550.5,
          avgUnitCost: 145.51,
        },
      ],
      totalBatches: 2,
      totalHeldBatches: 1,
      totalUnitsReceived: 100,
      totalPurchaseCost: 14550.5,
    });
    expect(parsed.rows).toHaveLength(1);
    expect(parsed.totalPurchaseCost).toBe(14550.5);

    expect(
      SupplierPurchaseCostsReportResponseSchema.safeParse({
        from: '2026-11-01',
        to: '2026-12-01',
        rows: [],
        totalBatches: 0,
        totalHeldBatches: 0,
        totalUnitsReceived: 0,
        totalPurchaseCost: 12.345,
      }).success,
    ).toBe(false);
  });
});
