import { describe, expect, it } from 'vitest';
import {
  validateProductSupplierForm,
  validateSupplierForm,
  validateSupplierRatingForm,
} from '../lib/supplier-form';

const SUPPLIER_ID = '11111111-1111-4111-8111-111111111111';
const PRODUCT_ID = '22222222-2222-4222-8222-222222222222';

describe('validateSupplierForm', () => {
  it('normalizes code and parses valid supplier values', () => {
    const res = validateSupplierForm({
      code: ' sup-001 ',
      name: 'Ruhunu Sweet Producers',
      contactPerson: 'Kamal',
      phone: '0771234567',
      email: 'orders@ruhunu.lk',
      address: 'Matara',
      deliveryMethod: 'doorstep',
      returnTerms: 'Within 7 days',
      leadTimeDays: '4',
      qualityRating: '5',
      qualityNotes: 'Consistent quality',
    });

    expect(res).toEqual({
      ok: true,
      value: {
        code: 'SUP-001',
        name: 'Ruhunu Sweet Producers',
        contactPerson: 'Kamal',
        phone: '0771234567',
        email: 'orders@ruhunu.lk',
        address: 'Matara',
        deliveryMethod: 'doorstep',
        returnTerms: 'Within 7 days',
        leadTimeDays: 4,
        qualityRating: 5,
        qualityNotes: 'Consistent quality',
      },
    });
  });

  it('rejects missing required fields and out-of-range rating or lead time', () => {
    const res = validateSupplierForm({
      code: '',
      name: ' ',
      contactPerson: '',
      phone: '',
      email: 'not-an-email',
      address: '',
      deliveryMethod: 'courier',
      returnTerms: '',
      leadTimeDays: '-1',
      qualityRating: '6',
      qualityNotes: '',
    });

    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.errors.code).toBeTruthy();
      expect(res.errors.name).toBeTruthy();
      expect(res.errors.email).toBeTruthy();
      expect(res.errors.leadTimeDays).toBeTruthy();
      expect(res.errors.qualityRating).toBeTruthy();
    }
  });
});

describe('validateSupplierRatingForm', () => {
  it('accepts rating 1-5 and optional notes', () => {
    expect(validateSupplierRatingForm({ qualityRating: '4', qualityNotes: ' Good ' })).toEqual({
      ok: true,
      value: { qualityRating: 4, qualityNotes: 'Good' },
    });
  });

  it('requires a rating between 1 and 5', () => {
    const empty = validateSupplierRatingForm({ qualityRating: '', qualityNotes: '' });
    expect(empty.ok).toBe(false);
    const high = validateSupplierRatingForm({ qualityRating: '9', qualityNotes: '' });
    expect(high.ok).toBe(false);
  });
});

describe('validateProductSupplierForm', () => {
  it('omits leadTimeDays on create when left blank so the server uses supplier default', () => {
    const res = validateProductSupplierForm(
      {
        productId: PRODUCT_ID,
        agreedPrice: '240.50',
        leadTimeDays: '',
        moq: '10',
        isPreferred: true,
      },
      { supplierId: SUPPLIER_ID, isEdit: false },
    );

    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.createValue).toEqual({
        productId: PRODUCT_ID,
        supplierId: SUPPLIER_ID,
        agreedPrice: 240.5,
        moq: 10,
        isPreferred: true,
      });
    }
  });

  it('requires leadTimeDays when editing and rejects non-positive MOQ', () => {
    const res = validateProductSupplierForm(
      {
        productId: PRODUCT_ID,
        agreedPrice: 'abc',
        leadTimeDays: '',
        moq: '0',
        isPreferred: false,
      },
      { supplierId: SUPPLIER_ID, isEdit: true },
    );

    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.errors.agreedPrice).toBeTruthy();
      expect(res.errors.leadTimeDays).toBeTruthy();
      expect(res.errors.moq).toBeTruthy();
    }
  });
});
