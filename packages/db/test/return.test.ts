import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { beforeAll, describe, expect, it } from 'vitest';
import { products, returns, shops, supplierClaims } from '../src';

const client = new PGlite();
const db = drizzle(client);

let shopId: string;
let pieceProductId: string;
let weightProductId: string;
const supplierId = '99999999-9999-4999-8999-999999999999';
const validHash = 'b'.repeat(64);

function makeReturn(overrides: Partial<typeof returns.$inferInsert> = {}) {
  return {
    id: randomUUID(),
    shopId,
    productId: pieceProductId,
    supplierId,
    returnUnit: 'piece' as const,
    qtyReturned: 2,
    isPartial: false,
    creditAmount: '300.00',
    unitCostSnapshot: '240.00',
    reason: 'expired' as const,
    photoSha256: validHash,
    signatureReceived: true,
    signerName: 'Nimal Perera',
    returnedAt: new Date('2026-12-04T08:30:00.000Z'),
    ...overrides,
  };
}

beforeAll(async () => {
  await migrate(db, { migrationsFolder: path.resolve(__dirname, '../../../database/migrations') });

  const [shop] = await db
    .insert(shops)
    .values({ code: 'SH-M7-01', name: 'Rathna Stores', creditLimit: '50000.00' })
    .returning({ id: shops.id });
  shopId = shop!.id;

  const [pieceProd] = await db
    .insert(products)
    .values({
      sku: 'M7-PACK-12',
      name: 'Milk Toffee 12-pack',
      unitType: 'piece',
      wholesalePrice: '150.00',
    })
    .returning({ id: products.id });
  pieceProductId = pieceProd!.id;

  const [weightProd] = await db
    .insert(products)
    .values({
      sku: 'M7-BULK-KG',
      name: 'Loose Boondi (per kg)',
      unitType: 'weight',
      wholesalePrice: '600.00',
    })
    .returning({ id: products.id });
  weightProductId = weightProd!.id;
});

describe('return table (M7)', () => {
  it('stores whole-pack, partial-pack, and loose-weight returns with dual timestamps', async () => {
    const [whole] = await db.insert(returns).values(makeReturn()).returning();
    expect(whole?.creditAmount).toBe('300.00');
    expect(whole?.receivedAt).toBeInstanceOf(Date);
    expect(whole?.claimId).toBeNull();

    const [partialPack] = await db
      .insert(returns)
      .values(
        makeReturn({
          qtyReturned: 5,
          unitsPerPack: 12,
          isPartial: true,
          creditAmount: '62.50',
          reason: 'damaged',
        }),
      )
      .returning();
    expect(partialPack?.isPartial).toBe(true);
    expect(partialPack?.unitsPerPack).toBe(12);

    const [looseWeight] = await db
      .insert(returns)
      .values(
        makeReturn({
          productId: weightProductId,
          returnUnit: 'weight',
          qtyReturned: 250,
          isPartial: true,
          creditAmount: '150.00',
        }),
      )
      .returning();
    expect(looseWeight?.returnUnit).toBe('weight');
  });

  it('supports idempotent ON CONFLICT (id) DO NOTHING for repeated offline syncs', async () => {
    const fixedId = randomUUID();
    const first = await db
      .insert(returns)
      .values(makeReturn({ id: fixedId }))
      .onConflictDoNothing({ target: returns.id })
      .returning({ id: returns.id });
    const replay = await db
      .insert(returns)
      .values(makeReturn({ id: fixedId, creditAmount: '999.00' }))
      .onConflictDoNothing({ target: returns.id })
      .returning({ id: returns.id });

    expect(first).toHaveLength(1);
    expect(replay).toHaveLength(0);

    const stored = await db.select().from(returns).where(eq(returns.id, fixedId));
    expect(stored).toHaveLength(1);
    expect(stored[0]?.creditAmount).toBe('300.00');
  });

  it('enforces positive quantity, strictly positive credit, partial-pack rules, note-on-other, and SHA-256 format', async () => {
    await expect(db.insert(returns).values(makeReturn({ qtyReturned: 0 }))).rejects.toThrow();
    await expect(db.insert(returns).values(makeReturn({ creditAmount: '0.00' }))).rejects.toThrow();
    await expect(
      db.insert(returns).values(makeReturn({ isPartial: true, unitsPerPack: null })),
    ).rejects.toThrow();
    await expect(
      db.insert(returns).values(makeReturn({ isPartial: true, qtyReturned: 12, unitsPerPack: 12 })),
    ).rejects.toThrow();
    await expect(
      db.insert(returns).values(makeReturn({ reason: 'other', note: '   ' })),
    ).rejects.toThrow();
    await expect(
      db.insert(returns).values(makeReturn({ photoSha256: 'not-a-sha256' })),
    ).rejects.toThrow();
    await expect(
      db.insert(returns).values(makeReturn({ saleUuid: randomUUID(), saleLineNo: null })),
    ).rejects.toThrow();
    // Signature invariants: signed requires signerName; refused requires signatureRefusedReason
    await expect(
      db.insert(returns).values(makeReturn({ signatureReceived: true, signerName: '  ' })),
    ).rejects.toThrow();
    await expect(
      db.insert(returns).values(
        makeReturn({
          signatureReceived: false,
          signerName: null,
          signatureRefusedReason: null,
        }),
      ),
    ).rejects.toThrow();
  });
});

describe('supplier_claim table (M7)', () => {
  it('starts as claimed with zero recovered/loss and enforces exact outcome math on resolution', async () => {
    const [claim] = await db
      .insert(supplierClaims)
      .values({
        supplierId,
        totalClaimedCost: '5200.00',
        triggerReason: 'value',
      })
      .returning();

    expect(claim?.status).toBe('claimed');
    expect(claim?.recoveredAmount).toBe('0.00');
    expect(claim?.lossAmount).toBe('0.00');
    expect(claim?.resolvedAt).toBeNull();

    // Partial recovery: recovered + loss must equal totalClaimedCost and outcomeNote is required
    const [resolved] = await db
      .update(supplierClaims)
      .set({
        status: 'partial',
        recoveredAmount: '3000.00',
        lossAmount: '2200.00',
        outcomeNote: 'Supplier replaced 3000 Rs of stock; disputed humidity damage on rest',
        resolvedAt: new Date(),
      })
      .where(eq(supplierClaims.id, claim!.id))
      .returning();
    expect(resolved?.lossAmount).toBe('2200.00');
  });

  it('rejects inconsistent claim amounts, missing outcome notes, and invalid status combinations', async () => {
    // Loss does not equal total - recovered
    await expect(
      db.insert(supplierClaims).values({
        supplierId,
        status: 'partial',
        totalClaimedCost: '5000.00',
        recoveredAmount: '2000.00',
        lossAmount: '1000.00',
        outcomeNote: 'Bad math',
        resolvedAt: new Date(),
      }),
    ).rejects.toThrow();

    // Rejected claim cannot have non-zero recoveredAmount
    await expect(
      db.insert(supplierClaims).values({
        supplierId,
        status: 'rejected',
        totalClaimedCost: '5000.00',
        recoveredAmount: '100.00',
        lossAmount: '4900.00',
        outcomeNote: 'Rejected',
        resolvedAt: new Date(),
      }),
    ).rejects.toThrow();

    // Resolved claim requires an outcomeNote
    await expect(
      db.insert(supplierClaims).values({
        supplierId,
        status: 'recovered',
        totalClaimedCost: '5000.00',
        recoveredAmount: '5000.00',
        lossAmount: '0.00',
        resolvedAt: new Date(),
      }),
    ).rejects.toThrow();
  });
});
