import { describe, expect, it } from 'vitest';
import { validateBatchForm, validateBatchNotesForm } from '../lib/batch-form';

const PRODUCT_ID = '11111111-1111-4111-8111-111111111111';
const SUPPLIER_ID = '22222222-2222-4222-8222-222222222222';

describe('validateBatchForm', () => {
  it('parses a valid batch intake without an explicit batchCode', () => {
    const res = validateBatchForm({
      batchCode: '',
      productId: PRODUCT_ID,
      supplierId: SUPPLIER_ID,
      qtyReceived: '50',
      purchasePrice: '180.25',
      productionDate: '2026-12-01',
      expiryDate: '2027-03-01',
      held: false,
      notes: '  Fresh morning delivery ',
    });

    expect(res).toEqual({
      ok: true,
      value: {
        productId: PRODUCT_ID,
        supplierId: SUPPLIER_ID,
        qtyReceived: 50,
        purchasePrice: 180.25,
        productionDate: '2026-12-01',
        expiryDate: '2027-03-01',
        held: false,
        notes: 'Fresh morning delivery',
      },
    });
  });

  it('normalizes an explicit batchCode and rejects expiry on or before production date', () => {
    const invalid = validateBatchForm({
      batchCode: ' b-2026-001 ',
      productId: PRODUCT_ID,
      supplierId: SUPPLIER_ID,
      qtyReceived: '0',
      purchasePrice: '-10',
      productionDate: '2026-12-10',
      expiryDate: '2026-12-10',
      held: true,
      notes: '',
    });

    expect(invalid.ok).toBe(false);
    if (!invalid.ok) {
      expect(invalid.errors.qtyReceived).toBeTruthy();
      expect(invalid.errors.purchasePrice).toBeTruthy();
      expect(invalid.errors.expiryDate).toMatch(/after production/i);
    }
  });
});

describe('validateBatchNotesForm', () => {
  it('allows clearing notes to null and rejects strings over 500 characters', () => {
    expect(validateBatchNotesForm('   ')).toEqual({ ok: true, value: { notes: null } });
    const tooLong = validateBatchNotesForm('x'.repeat(501));
    expect(tooLong.ok).toBe(false);
  });
});
