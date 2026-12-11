import { describe, expect, it, vi } from 'vitest';
import { sha256Hex } from '../src/returns/photo-controller';
import {
  formatPosRupees,
  ReturnFormController,
  type PosReturnProductOption,
  type PosReturnSubmission,
} from '../src/returns/return-form-controller';

const SHOP_ID = '11111111-1111-4111-8111-111111111111';
const PACK_PRODUCT_NO_DEFAULT: PosReturnProductOption = {
  id: '22222222-2222-4222-8222-222222222222',
  sku: 'KD-PACK',
  name: 'Kalu Dodol Pack',
  unitType: 'piece',
  wholesalePriceCents: 25_000, // Rs 250.00 / pack
};
const SECOND_PACK_PRODUCT: PosReturnProductOption = {
  id: '66666666-6666-4666-8666-666666666666',
  sku: 'MT-PACK-20',
  name: 'Milk Toffee 20-pack',
  unitType: 'piece',
  wholesalePriceCents: 20_000,
  defaultUnitsPerPack: 20,
};
const WEIGHT_PRODUCT: PosReturnProductOption = {
  id: '33333333-3333-4333-8333-333333333333',
  sku: 'BOONDI-KG',
  name: 'Sweet Boondi (per kg)',
  unitType: 'weight',
  wholesalePriceCents: 60_000, // Rs 600.00 / kg
};

const sampleBytes = new Uint8Array([0xff, 0xd8, 0x10, 0x20, 0xff, 0xd9]);
const samplePhoto = {
  uri: 'file:///cache/return-evidence.jpg',
  sha256: sha256Hex(sampleBytes),
  byteLength: sampleBytes.byteLength,
  capturedAt: new Date('2026-12-04T09:30:00.000Z'),
};

describe('ReturnFormController (POS Add Return & Partial Return)', () => {
  it('saves a whole-pack return offline, records signature details, and increments savedCount', async () => {
    const saved: PosReturnSubmission[] = [];
    const controller = new ReturnFormController({
      mode: 'whole',
      shopId: SHOP_ID,
      products: [PACK_PRODUCT_NO_DEFAULT, SECOND_PACK_PRODUCT],
      repository: { saveReturn: async (ret) => void saved.push(ret) },
      generateUuid: () => '44444444-4444-4444-8444-444444444444',
    });

    controller.setQuantityReturned(2);
    controller.setReason('expired');
    controller.setPhoto(samplePhoto);

    // Changing product MUST clear the photo so item A's photo cannot be saved against item B!
    controller.selectProduct(SECOND_PACK_PRODUCT.id);
    expect(controller.getState().photo).toBeNull();

    controller.selectProduct(PACK_PRODUCT_NO_DEFAULT.id);
    controller.setQuantityReturned(2);
    controller.setPhoto(samplePhoto);

    const result = await controller.submit({ status: 'signed', signerName: 'Nimal Perera' });

    expect(result).not.toBeNull();
    expect(controller.getState().photo).toBeNull();
    expect(controller.getState().savedCount).toBe(1);
    expect(saved[0]).toEqual({
      uuid: '44444444-4444-4444-8444-444444444444',
      shopId: SHOP_ID,
      productId: PACK_PRODUCT_NO_DEFAULT.id,
      batchId: null,
      saleUuid: null,
      saleLineNo: null,
      returnUnit: 'piece',
      quantityReturned: 2,
      unitsPerPack: null,
      isPartial: false,
      creditCents: 50_000,
      reason: 'expired',
      note: null,
      photoPath: samplePhoto.uri,
      photoSha256: samplePhoto.sha256,
      signatureReceived: true,
      signerName: 'Nimal Perera',
      signatureRefusedReason: null,
      returnedAt: samplePhoto.capturedAt,
    });
    expect(formatPosRupees(50_000)).toBe('Rs 500.00');
  });

  it('never guesses pack size when unknown, requires worker entry, and computes loose grams', async () => {
    const saveReturn = vi.fn(async () => undefined);
    const controller = new ReturnFormController({
      mode: 'partial',
      shopId: SHOP_ID,
      products: [PACK_PRODUCT_NO_DEFAULT, WEIGHT_PRODUCT],
      repository: { saveReturn },
      generateUuid: () => '55555555-5555-4555-8555-555555555555',
    });

    // Pack size must start null (never guessed as 10!) and block saving until entered
    expect(controller.getState().unitsPerPack).toBeNull();
    expect(controller.previewCredit()).toEqual({
      ok: false,
      reason: 'Enter the total number of pieces in one full pack.',
    });

    // Once worker enters pack size = 12 and loose pieces = 5 -> 10,417 cents
    controller.setUnitsPerPack(12);
    controller.setQuantityReturned(5);
    expect(controller.previewCredit()).toEqual({ ok: true, creditCents: 10_417 });

    // Switch to weight product: 250g @ Rs 600.00/kg = 15,000 cents
    controller.selectProduct(WEIGHT_PRODUCT.id);
    controller.setQuantityReturned(250);
    controller.setReason('other');
    controller.setNote('Ants entered torn outer bag');
    controller.setPhoto(samplePhoto);

    const submitted = await controller.submit({
      status: 'refused',
      refusalReason: 'Owner busy serving customers',
    });
    expect(submitted?.creditCents).toBe(15_000);
    expect(submitted?.signatureReceived).toBe(false);
    expect(submitted?.signatureRefusedReason).toBe('Owner busy serving customers');
    expect(saveReturn).toHaveBeenCalledTimes(1);
  });
});
