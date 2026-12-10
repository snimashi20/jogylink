import { beforeEach, describe, expect, it } from 'vitest';
import { InMemoryOfflineBillingRepository } from '../src/billing/repository';

const SHOP_NIMAL_ID = '11111111-1111-4111-8111-111111111101';
const KALU_DODOL_ID = '22222222-2222-4222-8222-222222222201';
const KALU_DODOL_BATCH_ID = '33333333-3333-4333-8333-333333333301';

describe('M5 POS InMemoryOfflineBillingRepository', () => {
  let repo: InMemoryOfflineBillingRepository;

  beforeEach(() => {
    repo = new InMemoryOfflineBillingRepository();
  });

  it('filters route shops by name, code, or locality', async () => {
    const all = await repo.getRouteShops();
    expect(all).toHaveLength(2);

    const byLocality = await repo.getRouteShops('horana');
    expect(byLocality).toHaveLength(1);
    expect(byLocality[0]?.code).toBe('SH-0142');
  });

  it('returns sellable van catalog sorted in FEFO order (earliest expiry first)', async () => {
    const catalog = await repo.getSellableVanCatalog();
    expect(catalog.map((item) => item.daysLeft)).toEqual([38, 65, 84]);
  });

  it('saves a sale, updates shop balance, increments pending sync count, and stays idempotent by UUID', async () => {
    const saleId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const payload = {
      id: saleId,
      shopId: SHOP_NIMAL_ID,
      lines: [
        {
          productId: KALU_DODOL_ID,
          batchId: KALU_DODOL_BATCH_ID,
          batchCode: 'B-20260815',
          qty: 4,
          priceType: 'wholesale' as const,
        },
      ],
      returns: [],
      returnsDeducted: 0,
      previousBalance: 2400,
      paidAmount: 1000,
      signatureReceived: false,
    };

    const first = await repo.saveSale(payload, 'K. Sunil');
    expect(first.goodsTotal).toBe(600);
    expect(first.totalDue).toBe(3000);
    expect(first.outstandingBalance).toBe(2000);
    expect(first.paymentType).toBe('part_cash');
    expect(repo.getSyncStatus().pending).toBe(1);

    const updatedShop = await repo.getShopById(SHOP_NIMAL_ID);
    expect(updatedShop?.outstandingBalance).toBe(2000);

    // Replaying the same client UUID must return the existing sale without duplicating
    const replay = await repo.saveSale(payload, 'K. Sunil');
    expect(replay.receiptNo).toBe(first.receiptNo);
    expect(repo.getSyncStatus().pending).toBe(1);
  });

  it('records both pen signature confirmation and Risk R3 signature refusal', async () => {
    const sale = await repo.saveSale(
      {
        id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        shopId: SHOP_NIMAL_ID,
        lines: [
          {
            productId: KALU_DODOL_ID,
            batchId: KALU_DODOL_BATCH_ID,
            batchCode: 'B-20260815',
            qty: 2,
            priceType: 'wholesale',
          },
        ],
        returns: [],
        returnsDeducted: 0,
        previousBalance: 2400,
        paidAmount: 300,
        signatureReceived: false,
      },
      'K. Sunil',
    );

    const signed = await repo.confirmSignature(sale.id, {
      signerName: 'Nimal Perera',
      signaturePhotoUrl: null,
      signatureRefusedReason: null,
    });
    expect(signed.signatureReceived).toBe(true);
    expect(signed.signerName).toBe('Nimal Perera');
    expect(signed.signatureRefusedReason).toBeNull();

    const refused = await repo.confirmSignature(sale.id, {
      signerName: null,
      signaturePhotoUrl: null,
      signatureRefusedReason: 'Owner absent; helper declined to sign',
    });
    expect(refused.signatureReceived).toBe(false);
    expect(refused.signatureRefusedReason).toBe('Owner absent; helper declined to sign');
  });
});
