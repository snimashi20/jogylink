import { describe, expect, it } from 'vitest';
import {
  CreateProductSupplierSchema,
  ProductSupplierListQuerySchema,
  UpdateProductSupplierSchema,
} from '../src';

const PRODUCT_ID = '3f2b8a0e-5d1c-4c57-9a52-0a1f6f1d2b11';
const SUPPLIER_ID = '7a1c9d2e-1111-4444-8888-0a1f6f1d2b22';

describe('product-supplier schemas', () => {
  it('accepts valid create payloads with defaults and optional moq/leadTimeDays', () => {
    const minimal = CreateProductSupplierSchema.parse({
      productId: PRODUCT_ID,
      supplierId: SUPPLIER_ID,
      agreedPrice: 112.5,
    });
    expect(minimal.leadTimeDays).toBeUndefined();
    expect(minimal.isPreferred).toBe(false);

    const full = CreateProductSupplierSchema.parse({
      productId: PRODUCT_ID,
      supplierId: SUPPLIER_ID,
      agreedPrice: 0,
      leadTimeDays: 4,
      moq: 20,
      isPreferred: true,
    });
    expect(full.agreedPrice).toBe(0);
    expect(full.leadTimeDays).toBe(4);
    expect(full.moq).toBe(20);
    expect(full.isPreferred).toBe(true);
  });

  it('rejects negative prices, 3-decimal prices, negative lead times, non-positive moq, and empty updates', () => {
    expect(
      CreateProductSupplierSchema.safeParse({
        productId: PRODUCT_ID,
        supplierId: SUPPLIER_ID,
        agreedPrice: -1,
      }).success,
    ).toBe(false);

    expect(
      CreateProductSupplierSchema.safeParse({
        productId: PRODUCT_ID,
        supplierId: SUPPLIER_ID,
        agreedPrice: 12.345,
      }).success,
    ).toBe(false);

    expect(
      CreateProductSupplierSchema.safeParse({
        productId: PRODUCT_ID,
        supplierId: SUPPLIER_ID,
        agreedPrice: 100,
        leadTimeDays: -1,
      }).success,
    ).toBe(false);

    expect(
      CreateProductSupplierSchema.safeParse({
        productId: PRODUCT_ID,
        supplierId: SUPPLIER_ID,
        agreedPrice: 100,
        moq: 0,
      }).success,
    ).toBe(false);

    expect(
      CreateProductSupplierSchema.safeParse({
        productId: PRODUCT_ID,
        supplierId: SUPPLIER_ID,
        agreedPrice: 100,
        moq: 1.5,
      }).success,
    ).toBe(false);

    expect(UpdateProductSupplierSchema.safeParse({}).success).toBe(false);
    expect(UpdateProductSupplierSchema.safeParse({ moq: null }).success).toBe(true);
  });

  it('parses list query filters cleanly', () => {
    const query = ProductSupplierListQuerySchema.parse({
      productId: PRODUCT_ID,
      isPreferred: 'true',
      page: '2',
      pageSize: '10',
    });
    expect(query.isPreferred).toBe(true);
    expect(query.page).toBe(2);
    expect(query.pageSize).toBe(10);
  });
});
