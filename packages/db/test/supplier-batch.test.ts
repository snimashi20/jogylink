import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { beforeAll, describe, expect, it } from 'vitest';
import { batches, products, seed, suppliers, users } from '../src';

const client = new PGlite();
const db = drizzle(client);

let ownerId: string;
let productId: string;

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

  const [owner] = await db.select().from(users).where(eq(users.username, 'owner'));
  const [product] = await db.select().from(products).where(eq(products.sku, 'KD-250'));
  ownerId = owner!.id;
  productId = product!.id;
});

describe('supplier table', () => {
  it('accepts doorstep and courier suppliers with optional ratings', async () => {
    const [s1] = await db
      .insert(suppliers)
      .values({
        code: 'SUP-001',
        name: 'Kandy Dodol Makers',
        contactPerson: 'Nimal Perera',
        phone: '+94771234567',
        email: 'nimal@kandydodol.lk',
        address: 'Peradeniya Rd, Kandy',
        deliveryMethod: 'doorstep',
        returnTerms: 'Credit note for damaged packs within 7 days',
        leadTimeDays: 2,
        qualityRating: 5,
        qualityNotes: 'Consistent moisture & packaging',
        ratingUpdatedAt: new Date('2026-12-01T10:00:00Z'),
      })
      .returning();

    const [s2] = await db
      .insert(suppliers)
      .values({
        code: 'SUP-002',
        name: 'Galle Treacle House',
        deliveryMethod: 'courier',
      })
      .returning();

    expect(s1?.deliveryMethod).toBe('doorstep');
    expect(s1?.qualityRating).toBe(5);
    expect(s2?.deliveryMethod).toBe('courier');
    expect(s2?.leadTimeDays).toBe(3);
    expect(s2?.qualityRating).toBeNull();
  });

  it('rejects duplicate code, bad code format, negative lead time, and out-of-range ratings', async () => {
    await expectViolation(
      db.insert(suppliers).values({
        code: 'SUP-001',
        name: 'Duplicate',
        deliveryMethod: 'doorstep',
      }),
      'supplier_code_unique',
    );

    await expectViolation(
      db.insert(suppliers).values({
        code: 'bad code',
        name: 'Bad Format',
        deliveryMethod: 'doorstep',
      }),
      'supplier_code_format',
    );

    await expectViolation(
      db.insert(suppliers).values({
        code: 'SUP-NEG-LEAD',
        name: 'Negative Lead',
        deliveryMethod: 'courier',
        leadTimeDays: -1,
      }),
      'supplier_lead_time_non_negative',
    );

    await expectViolation(
      db.insert(suppliers).values({
        code: 'SUP-LOW-RATE',
        name: 'Zero Rating',
        deliveryMethod: 'courier',
        qualityRating: 0,
      }),
      'supplier_quality_rating_range',
    );

    await expectViolation(
      db.insert(suppliers).values({
        code: 'SUP-HIGH-RATE',
        name: 'High Rating',
        deliveryMethod: 'courier',
        qualityRating: 6,
      }),
      'supplier_quality_rating_range',
    );
  });
});

describe('batch table and supplier/product relationships', () => {
  it('inserts batches and prevents deleting a supplier with existing batches', async () => {
    const [supplier] = await db
      .insert(suppliers)
      .values({
        code: 'SUP-REL-1',
        name: 'Matara Sweets',
        deliveryMethod: 'doorstep',
      })
      .returning();

    const [batch] = await db
      .insert(batches)
      .values({
        batchCode: 'B-20261206-001',
        productId,
        supplierId: supplier!.id,
        qtyReceived: 100,
        purchasePrice: '115.50',
        productionDate: '2026-12-01',
        expiryDate: '2027-03-01',
        recordedBy: ownerId,
      })
      .returning();

    expect(batch?.batchCode).toBe('B-20261206-001');
    expect(batch?.purchasePrice).toBe('115.50');
    expect(batch?.held).toBe(false);

    await expectViolation(
      db.delete(suppliers).where(eq(suppliers.id, supplier!.id)),
      'batch_supplier_id_supplier_id_fk',
    );

    await expectViolation(
      db.delete(products).where(eq(products.id, productId)),
      'batch_product_id_product_id_fk',
    );
  });

  it('allows deleting a supplier that has no batches', async () => {
    const [unused] = await db
      .insert(suppliers)
      .values({
        code: 'SUP-UNUSED',
        name: 'Temporary Supplier',
        deliveryMethod: 'courier',
      })
      .returning();

    const deleted = await db
      .delete(suppliers)
      .where(eq(suppliers.id, unused!.id))
      .returning({ id: suppliers.id });
    expect(deleted).toHaveLength(1);
  });

  it('enforces batch constraints (code uniqueness/format, qty > 0, price >= 0, expiry > production)', async () => {
    const [supplier] = await db.select().from(suppliers).where(eq(suppliers.code, 'SUP-001'));

    await expectViolation(
      db.insert(batches).values({
        batchCode: 'B-20261206-001',
        productId,
        supplierId: supplier!.id,
        qtyReceived: 10,
        purchasePrice: '100.00',
        productionDate: '2026-12-01',
        expiryDate: '2027-01-01',
      }),
      'batch_batch_code_unique',
    );

    await expectViolation(
      db.insert(batches).values({
        batchCode: 'bad batch',
        productId,
        supplierId: supplier!.id,
        qtyReceived: 10,
        purchasePrice: '100.00',
        productionDate: '2026-12-01',
        expiryDate: '2027-01-01',
      }),
      'batch_code_format',
    );

    await expectViolation(
      db.insert(batches).values({
        batchCode: 'B-20261206-002',
        productId,
        supplierId: supplier!.id,
        qtyReceived: 0,
        purchasePrice: '100.00',
        productionDate: '2026-12-01',
        expiryDate: '2027-01-01',
      }),
      'batch_qty_received_positive',
    );

    await expectViolation(
      db.insert(batches).values({
        batchCode: 'B-20261206-003',
        productId,
        supplierId: supplier!.id,
        qtyReceived: 10,
        purchasePrice: '-1.00',
        productionDate: '2026-12-01',
        expiryDate: '2027-01-01',
      }),
      'batch_purchase_price_non_negative',
    );

    await expectViolation(
      db.insert(batches).values({
        batchCode: 'B-20261206-004',
        productId,
        supplierId: supplier!.id,
        qtyReceived: 10,
        purchasePrice: '100.00',
        productionDate: '2026-12-10',
        expiryDate: '2026-12-10',
      }),
      'batch_expiry_after_production',
    );
  });
});
