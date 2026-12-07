import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { beforeAll, describe, expect, it } from 'vitest';
import { productSuppliers, products, seed, suppliers } from '../src';

const client = new PGlite();
const db = drizzle(client);

let productId: string;
let supplierAId: string;
let supplierBId: string;
let supplierCId: string;

async function expectViolation(query: PromiseLike<unknown>, constraint: string): Promise<void> {
  let error: unknown;
  try {
    await query;
  } catch (err) {
    error = err;
  }
  expect(error, `expected "${constraint}" to reject the statement`).toBeDefined();
  const e = error as { message?: string; cause?: { message?: string; constraint?: string } };
  const text = [e.message, e.cause?.message, e.cause?.constraint].filter(Boolean).join(' ');
  expect(text).toContain(constraint);
}

beforeAll(async () => {
  await migrate(db, { migrationsFolder: path.resolve(__dirname, '../../../database/migrations') });
  await seed(db, {
    ownerPassword: 'owner-pass-123',
    workerPassword: 'worker-pass-123',
    bcryptRounds: 4,
  });

  const [product] = await db.select().from(products).where(eq(products.sku, 'KD-250'));
  productId = product!.id;

  const inserted = await db
    .insert(suppliers)
    .values([
      { code: 'SUP-PS-A', name: 'Supplier Alpha', deliveryMethod: 'doorstep' },
      { code: 'SUP-PS-B', name: 'Supplier Beta', deliveryMethod: 'courier' },
      { code: 'SUP-PS-C', name: 'Supplier Gamma', deliveryMethod: 'doorstep' },
    ])
    .returning();
  supplierAId = inserted[0]!.id;
  supplierBId = inserted[1]!.id;
  supplierCId = inserted[2]!.id;
});

describe('product_supplier table', () => {
  it('allows multiple non-preferred suppliers per product and at most one preferred supplier', async () => {
    const [pref] = await db
      .insert(productSuppliers)
      .values({
        productId,
        supplierId: supplierAId,
        agreedPrice: '110.00',
        leadTimeDays: 2,
        moq: 25,
        isPreferred: true,
      })
      .returning();

    const [alt1] = await db
      .insert(productSuppliers)
      .values({
        productId,
        supplierId: supplierBId,
        agreedPrice: '115.50',
        leadTimeDays: 4,
        moq: null,
        isPreferred: false,
      })
      .returning();

    const [alt2] = await db
      .insert(productSuppliers)
      .values({
        productId,
        supplierId: supplierCId,
        agreedPrice: '118.00',
        leadTimeDays: 3,
        isPreferred: false,
      })
      .returning();

    expect(pref?.isPreferred).toBe(true);
    expect(alt1?.moq).toBeNull();
    expect(alt2?.isPreferred).toBe(false);
  });

  it('rejects duplicate (product_id, supplier_id) and a second preferred supplier for the same product', async () => {
    await expectViolation(
      db.insert(productSuppliers).values({
        productId,
        supplierId: supplierBId,
        agreedPrice: '114.00',
        leadTimeDays: 3,
        isPreferred: false,
      }),
      'product_supplier_product_supplier_unique',
    );

    await expectViolation(
      db
        .update(productSuppliers)
        .set({ isPreferred: true })
        .where(eq(productSuppliers.supplierId, supplierBId)),
      'product_supplier_preferred_unique',
    );
  });

  it('enforces non-negative price, non-negative lead time, positive moq, and restrict deletes', async () => {
    const [otherProduct] = await db.select().from(products).where(eq(products.sku, 'AL-12'));

    await expectViolation(
      db.insert(productSuppliers).values({
        productId: otherProduct!.id,
        supplierId: supplierAId,
        agreedPrice: '-0.01',
        leadTimeDays: 2,
      }),
      'product_supplier_agreed_price_non_negative',
    );

    await expectViolation(
      db.insert(productSuppliers).values({
        productId: otherProduct!.id,
        supplierId: supplierAId,
        agreedPrice: '100.00',
        leadTimeDays: -1,
      }),
      'product_supplier_lead_time_non_negative',
    );

    await expectViolation(
      db.insert(productSuppliers).values({
        productId: otherProduct!.id,
        supplierId: supplierAId,
        agreedPrice: '100.00',
        leadTimeDays: 2,
        moq: 0,
      }),
      'product_supplier_moq_positive',
    );

    await expectViolation(
      db.delete(suppliers).where(eq(suppliers.id, supplierAId)),
      'product_supplier_supplier_id_supplier_id_fk',
    );

    await expectViolation(
      db.delete(products).where(eq(products.id, productId)),
      'product_supplier_product_id_product_id_fk',
    );
  });
});
