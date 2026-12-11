import { describe, expect, it } from 'vitest';
import {
  calculateClaimLineCost,
  calculateReturnCreditCents,
  divRoundHalfUp,
  evaluateClaimTrigger,
  ResolveSupplierClaimSchema,
  ReturnListQuerySchema,
  SyncReturnPayloadSchema,
} from '../src';

const VALID_SHA256 = 'a'.repeat(64);
const SHOP_ID = '11111111-1111-4111-8111-111111111111';
const PRODUCT_ID = '22222222-2222-4222-8222-222222222222';
const RETURN_UUID = '33333333-3333-4333-8333-333333333333';
const SALE_UUID = '44444444-4444-4444-8444-444444444444';

describe('divRoundHalfUp (pure integer half-up division)', () => {
  it('rounds exact halves up and below-halves down without floating-point drift', () => {
    expect(divRoundHalfUp(0, 10)).toBe(0);
    expect(divRoundHalfUp(100, 3)).toBe(33); // 33.33... -> 33
    expect(divRoundHalfUp(200, 3)).toBe(67); // 66.66... -> 67
    expect(divRoundHalfUp(5, 2)).toBe(3); // 2.5 -> 3 (half-up)
    expect(divRoundHalfUp(15, 10)).toBe(2); // 1.5 -> 2 (half-up)
    expect(divRoundHalfUp(14, 10)).toBe(1); // 1.4 -> 1
  });
});

describe('calculateReturnCreditCents', () => {
  it('calculates whole-pack piece returns and prefers original sale line price when provided', () => {
    expect(
      calculateReturnCreditCents({
        returnUnit: 'piece',
        quantityReturned: 3,
        isPartial: false,
        wholesalePriceCents: 24_000, // Rs 240.00 per pack now
      }),
    ).toBe(72_000);

    // Price changed since the shop bought it: credit at the original sale line's price (Rs 220.00)
    expect(
      calculateReturnCreditCents({
        returnUnit: 'piece',
        quantityReturned: 3,
        isPartial: false,
        wholesalePriceCents: 24_000,
        saleUnitPriceCents: 22_000,
      }),
    ).toBe(66_000);
  });

  it('calculates pro-rata partial pack credits with integer half-up rounding', () => {
    // 5 loose pieces out of a 12-piece pack @ Rs 250.00 (25,000c): 125,000 / 12 = 10416.66... -> 10,417c
    expect(
      calculateReturnCreditCents({
        returnUnit: 'piece',
        quantityReturned: 5,
        isPartial: true,
        unitsPerPack: 12,
        wholesalePriceCents: 25_000,
      }),
    ).toBe(10_417);

    // Exact .5 cent tie: 1 piece of a 2-piece pack @ Rs 100.01 (10,001c) -> 5000.5 -> 5,001c
    expect(
      calculateReturnCreditCents({
        returnUnit: 'piece',
        quantityReturned: 1,
        isPartial: true,
        unitsPerPack: 2,
        wholesalePriceCents: 10_001,
      }),
    ).toBe(5_001);
  });

  it('calculates loose weight returns in grams against per-kg wholesale prices', () => {
    // 250g @ Rs 600.00/kg (60,000c) = Rs 150.00 (15,000c)
    expect(
      calculateReturnCreditCents({
        returnUnit: 'weight',
        quantityReturned: 250,
        isPartial: true,
        wholesalePriceCents: 60_000,
      }),
    ).toBe(15_000);

    // 333g @ Rs 500.00/kg (50,000c) = 16,650c
    expect(
      calculateReturnCreditCents({
        returnUnit: 'weight',
        quantityReturned: 333,
        isPartial: true,
        wholesalePriceCents: 50_000,
      }),
    ).toBe(16_650);
  });

  it('rejects invalid partial-pack or weight combinations', () => {
    expect(() =>
      calculateReturnCreditCents({
        returnUnit: 'piece',
        quantityReturned: 12,
        isPartial: true,
        unitsPerPack: 12,
        wholesalePriceCents: 24_000,
      }),
    ).toThrow(/less than unitsPerPack/);

    expect(() =>
      calculateReturnCreditCents({
        returnUnit: 'piece',
        quantityReturned: 2,
        isPartial: false,
        unitsPerPack: 12,
        wholesalePriceCents: 24_000,
      }),
    ).toThrow(/omitted for whole-pack/);

    expect(() =>
      calculateReturnCreditCents({
        returnUnit: 'weight',
        quantityReturned: 500,
        isPartial: true,
        unitsPerPack: 10,
        wholesalePriceCents: 50_000,
      }),
    ).toThrow(/does not apply to weight/);
  });
});

describe('calculateClaimLineCost & evaluateClaimTrigger', () => {
  it('uses batch purchase cost when known, and falls back to wholesale credit as an estimate', () => {
    expect(
      calculateClaimLineCost({
        returnUnit: 'piece',
        quantityReturned: 3,
        isPartial: true,
        unitsPerPack: 6,
        batchUnitCostCents: 18_000, // Rs 180 cost -> 3/6 = Rs 90 (9,000c)
        fallbackCreditCents: 12_000, // Shop was credited Rs 120 wholesale
      }),
    ).toEqual({ costCents: 9_000, isCostEstimated: false });

    expect(
      calculateClaimLineCost({
        returnUnit: 'piece',
        quantityReturned: 3,
        isPartial: true,
        unitsPerPack: 6,
        batchUnitCostCents: null,
        fallbackCreditCents: 12_000,
      }),
    ).toEqual({ costCents: 12_000, isCostEstimated: true });
  });

  it('triggers supplier claims at exact value or age boundaries in cents', () => {
    expect(
      evaluateClaimTrigger({
        totalClaimCostCents: 499_999, // Rs 4,999.99 < Rs 5,000
        oldestReturnDays: 13,
        valueTriggerCents: 500_000,
        ageTriggerDays: 14,
      }),
    ).toEqual({ triggered: false, reasons: [], primaryReason: null });

    expect(
      evaluateClaimTrigger({
        totalClaimCostCents: 500_000,
        oldestReturnDays: 5,
        valueTriggerCents: 500_000,
        ageTriggerDays: 14,
      }),
    ).toEqual({ triggered: true, reasons: ['value'], primaryReason: 'value' });

    expect(
      evaluateClaimTrigger({
        totalClaimCostCents: 500_000,
        oldestReturnDays: 14,
        valueTriggerCents: 500_000,
        ageTriggerDays: 14,
      }),
    ).toEqual({ triggered: true, reasons: ['value', 'age'], primaryReason: 'value' });
  });
});

describe('SyncReturnPayloadSchema & ResolveSupplierClaimSchema', () => {
  it('accepts valid whole and partial v2 sync events and rejects invalid combinations', () => {
    const parsed = SyncReturnPayloadSchema.parse({
      uuid: RETURN_UUID,
      shopId: SHOP_ID,
      productId: PRODUCT_ID,
      saleUuid: SALE_UUID,
      saleLineNo: 2,
      returnUnit: 'piece',
      quantityReturned: 4,
      unitsPerPack: 10,
      isPartial: true,
      creditCents: 8_000,
      reason: 'damaged',
      photoSha256: VALID_SHA256,
      signatureReceived: true,
      signerName: 'Nimal Perera',
      returnedAt: '2026-12-04T09:00:00.000Z',
    });
    expect(parsed.v).toBe(2);
    expect(parsed.signerName).toBe('Nimal Perera');
    expect(parsed.returnedAt).toBeInstanceOf(Date);

    // signatureReceived = true without signerName is rejected
    expect(
      SyncReturnPayloadSchema.safeParse({
        uuid: RETURN_UUID,
        shopId: SHOP_ID,
        productId: PRODUCT_ID,
        returnUnit: 'piece',
        quantityReturned: 1,
        isPartial: false,
        creditCents: 10_000,
        reason: 'expired',
        signatureReceived: true,
        returnedAt: '2026-12-04T09:00:00.000Z',
      }).success,
    ).toBe(false);

    // Zero creditCents is rejected so credit_entry never receives 0
    expect(
      SyncReturnPayloadSchema.safeParse({
        uuid: RETURN_UUID,
        shopId: SHOP_ID,
        productId: PRODUCT_ID,
        returnUnit: 'piece',
        quantityReturned: 1,
        isPartial: false,
        creditCents: 0,
        reason: 'expired',
        signatureReceived: true,
        signerName: 'Nimal',
        returnedAt: '2026-12-04T09:00:00.000Z',
      }).success,
    ).toBe(false);

    // saleUuid without saleLineNo is rejected
    expect(
      SyncReturnPayloadSchema.safeParse({
        uuid: RETURN_UUID,
        shopId: SHOP_ID,
        productId: PRODUCT_ID,
        saleUuid: SALE_UUID,
        returnUnit: 'piece',
        quantityReturned: 1,
        isPartial: false,
        creditCents: 10_000,
        reason: 'expired',
        signatureReceived: false,
        signatureRefusedReason: 'Owner busy',
        returnedAt: '2026-12-04T09:00:00.000Z',
      }).success,
    ).toBe(false);

    // reason = 'other' requires a non-empty note
    expect(
      SyncReturnPayloadSchema.safeParse({
        uuid: RETURN_UUID,
        shopId: SHOP_ID,
        productId: PRODUCT_ID,
        returnUnit: 'piece',
        quantityReturned: 1,
        isPartial: false,
        creditCents: 10_000,
        reason: 'other',
        signatureReceived: true,
        signerName: 'Nimal',
        returnedAt: '2026-12-04T09:00:00.000Z',
      }).success,
    ).toBe(false);
  });

  it('parses awaitingClaimOnly="false" as boolean false in ReturnListQuerySchema', () => {
    expect(ReturnListQuerySchema.parse({ awaitingClaimOnly: 'false' }).awaitingClaimOnly).toBe(
      false,
    );
    expect(ReturnListQuerySchema.parse({ awaitingClaimOnly: 'true' }).awaitingClaimOnly).toBe(true);
    expect(ReturnListQuerySchema.safeParse({ awaitingClaimOnly: 'maybe' }).success).toBe(false);
  });

  it('enforces claim resolution amount invariants', () => {
    expect(
      ResolveSupplierClaimSchema.safeParse({
        status: 'rejected',
        recoveredAmount: 100,
        outcomeNote: 'Supplier disputed storage conditions',
      }).success,
    ).toBe(false);

    expect(
      ResolveSupplierClaimSchema.safeParse({
        status: 'recovered',
        recoveredAmount: 0,
        outcomeNote: 'Full replacement promised',
      }).success,
    ).toBe(false);

    expect(
      ResolveSupplierClaimSchema.safeParse({
        status: 'partial',
        recoveredAmount: 2500.5,
        outcomeNote: 'Supplier credited half of damaged cartons',
      }).success,
    ).toBe(true);
  });
});
