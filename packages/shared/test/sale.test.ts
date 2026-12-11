import { describe, expect, it } from 'vitest';
import {
  calculateSaleTotalsCents,
  ConfirmSignatureSchema,
  formatThermalReceipt,
  IsoDateStringSchema,
  resolveSaleLineUnitPriceCents,
  ReverseSaleSchema,
  SaleAnalyticsQuerySchema,
  SaleListQuerySchema,
  toCents,
  type SaleResponse,
} from '../src';

describe('M5 — sale arithmetic, pricing, and 48-column thermal receipt', () => {
  it('computes the Section 1.8.4 worked example in integer cents without drift', () => {
    const totals = calculateSaleTotalsCents({
      lineTotalsCents: [toCents(3000), toCents(2000)],
      returnsDeductedCents: toCents(600),
      previousBalanceCents: toCents(0),
      paidAmountCents: toCents(2000),
    });

    expect(totals.goodsTotalCents).toBe(toCents(5000));
    expect(totals.returnsDeductedCents).toBe(toCents(600));
    expect(totals.netBillCents).toBe(toCents(4400));
    expect(totals.totalDueCents).toBe(toCents(4400));
    expect(totals.paidAmountCents).toBe(toCents(2000));
    expect(totals.outstandingBalanceCents).toBe(toCents(2400));
    expect(totals.paymentType).toBe('part_cash');
  });

  it('resolves wholesale vs derived retail unit prices dynamically', () => {
    expect(
      resolveSaleLineUnitPriceCents({
        wholesalePriceCents: toCents(150),
        priceType: 'wholesale',
        defaultMarkup: 1.1,
      }),
    ).toBe(toCents(150));

    expect(
      resolveSaleLineUnitPriceCents({
        wholesalePriceCents: toCents(150),
        priceType: 'retail',
        defaultMarkup: 1.1,
      }),
    ).toBe(toCents(165));
  });

  it('validates signature confirmation or refusal reason and controlled reversal', () => {
    expect(
      ConfirmSignatureSchema.safeParse({
        signerName: 'W. Nimal Perera',
        signaturePhotoUrl: 'pos-evidence://signed-receipts/INV-2026-04821.jpg',
      }).success,
    ).toBe(true);

    expect(
      ConfirmSignatureSchema.safeParse({
        signatureRefusedReason: 'Shop owner absent',
      }).success,
    ).toBe(true);

    expect(ConfirmSignatureSchema.safeParse({}).success).toBe(false);
    expect(ReverseSaleSchema.safeParse({ reason: 'Wrong shop selected' }).success).toBe(true);
  });

  it('formats a 48-column thermal receipt with single-copy signature and trade-price footer', () => {
    const sampleSale: SaleResponse = {
      id: '77777777-7777-4777-8777-777777777777',
      receiptNo: 'INV-2026-04821',
      shopId: '11111111-1111-4111-8111-111111111101',
      shopCode: 'SH-0142',
      shopName: 'Nimal Stores',
      shopLocality: 'Horana',
      shopPhone: '0771234567',
      routeLabel: 'Route A  Day 3',
      soldAt: new Date('2026-11-05T09:42:00.000Z'),
      status: 'completed',
      reversalReason: null,
      reversedAt: null,
      goodsTotal: 5000,
      returnsDeducted: 600,
      netBill: 4400,
      previousBalance: 2400,
      totalDue: 6800,
      paidAmount: 2000,
      outstandingBalance: 4800,
      paymentType: 'part_cash',
      dueDate: new Date('2026-11-19T00:00:00.000Z'),
      signatureReceived: true,
      signerName: 'W. Nimal Perera',
      signaturePhotoUrl: null,
      signatureRefusedReason: null,
      servedById: '00000000-0000-4000-8000-000000000002',
      servedByName: 'K. Sunil',
      lines: [
        {
          id: '44444444-4444-4444-8444-444444444401',
          productId: '22222222-2222-4222-8222-222222222201',
          productSku: 'KD-250',
          productName: 'Kalu Dodol 250g',
          batchId: null,
          batchCode: 'B-20260815',
          qty: 20,
          unitPrice: 150,
          unitCost: 120,
          priceType: 'wholesale',
          lineTotal: 3000,
        },
      ],
      returns: [
        {
          productName: 'Kalu Dodol 250g',
          qty: 4,
          unitPrice: 150,
          amount: 600,
          reason: 'Expired',
        },
      ],
    };

    const text = formatThermalReceipt(sampleSale);
    for (const line of text.split('\n')) {
      expect(line.length).toBeLessThanOrEqual(48);
    }
    expect(text).toContain('Receipt No : INV-2026-04821');
    expect(text).toMatch(/^PAID NOW\s+[\d,.]+$/m);
    expect(text).toContain('Shop Owner Signature:');
    expect(text).toContain('All prices are wholesale (trade) prices');

    // Long shop/server names must still be truncated to 48 columns
    const longText = formatThermalReceipt({
      ...sampleSale,
      shopName: 'Sri Lanka Super Wholesale Confectionery Distributors Pvt Ltd',
      shopLocality: 'Bandaragama Junction',
      servedByName: 'K. Sunil Bandara Wickramasinghe',
    });
    for (const line of longText.split('\n')) {
      expect(line.length).toBeLessThanOrEqual(48);
    }
  });

  it('validates ISO date query parameters for sales list and analytics endpoints', () => {
    expect(IsoDateStringSchema.safeParse('2026-11-05').success).toBe(true);
    expect(IsoDateStringSchema.safeParse('garbage').success).toBe(false);
    expect(IsoDateStringSchema.safeParse('2026-02-31').success).toBe(false);

    expect(SaleListQuerySchema.safeParse({ from: '2026-11-01', to: '2026-11-30' }).success).toBe(
      true,
    );
    expect(SaleListQuerySchema.safeParse({ from: 'not-a-date' }).success).toBe(false);

    expect(
      SaleAnalyticsQuerySchema.safeParse({ from: '2026-11-01', to: '2026-11-30' }).success,
    ).toBe(true);
    expect(SaleAnalyticsQuerySchema.safeParse({ to: '2026-13-40' }).success).toBe(false);
  });
});
