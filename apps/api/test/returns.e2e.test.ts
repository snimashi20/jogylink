import { createHash, randomUUID } from 'node:crypto';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  batches,
  creditEntries,
  products,
  returns,
  saleLines,
  sales,
  seed,
  shops,
  suppliers,
  users,
} from '@jogylink/db';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { APP_ENV } from '../src/config/env';
import { DB, DB_POOL } from '../src/db/db.module';
import { StockService } from '../src/stock/stock.service';
import {
  CLOUDINARY_CONFIG,
  PHOTO_BYTE_FETCHER,
  type CloudinaryCredentials,
} from '../src/returns/cloudinary.service';
import {
  RETURN_BATCH_LOOKUP,
  RETURN_CREDIT_LEDGER,
  type DbClient,
  type ReturnBatchLookupPort,
  type ReturnCreditLedgerEntry,
  type ReturnCreditLedgerPort,
} from '../src/returns/returns.ports';
import { ReturnsService } from '../src/returns/returns.service';
import {
  bearer,
  createTestApp,
  OWNER_PASSWORD,
  testEnv,
  WORKER_PASSWORD,
} from './helpers/test-app';

const SUPPLIER_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const cloudinaryCreds: CloudinaryCredentials = {
  cloudName: 'jogy-test',
  apiKey: '1234567890',
  apiSecret: 'super-secret-cloudinary-key',
};

describe('Returns API safety guard when M6 ledger is not connected yet', () => {
  it('refuses returns with 503 so a return is never saved without crediting the shop', async () => {
    const unwiredClient = new PGlite();
    const unwiredDb = drizzle(unwiredClient);
    await migrate(unwiredDb, {
      migrationsFolder: path.resolve(__dirname, '../../../database/migrations'),
    });
    await seed(unwiredDb, {
      ownerPassword: OWNER_PASSWORD,
      workerPassword: WORKER_PASSWORD,
      bcryptRounds: 4,
    });

    const unwiredRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(APP_ENV)
      .useValue(testEnv)
      .overrideProvider(DB_POOL)
      .useValue({ end: async () => undefined })
      .overrideProvider(DB)
      .useValue(unwiredDb)
      .overrideProvider(RETURN_CREDIT_LEDGER)
      .useValue(null)
      .compile();

    const unwiredApp = unwiredRef.createNestApplication();
    configureApp(unwiredApp, testEnv);
    await unwiredApp.init();
    const unwiredHttp = request(unwiredApp.getHttpServer());

    try {
      const loginRes = await unwiredHttp
        .post('/api/auth/login')
        .send({ username: 'worker', password: WORKER_PASSWORD });
      const workerToken = loginRes.body.accessToken as string;

      const [shop] = await unwiredDb
        .insert(shops)
        .values({ code: 'SH-UNWIRED', name: 'Test Shop', creditLimit: '10000.00' })
        .returning({ id: shops.id });
      const [prod] = await unwiredDb.select({ id: products.id }).from(products).limit(1);

      const returnId = randomUUID();
      const res = await unwiredHttp.post('/api/returns').set(bearer(workerToken)).send({
        uuid: returnId,
        shopId: shop!.id,
        productId: prod!.id,
        returnUnit: 'piece',
        quantityReturned: 1,
        isPartial: false,
        creditCents: 15_000,
        reason: 'expired',
        signatureReceived: true,
        signerName: 'Nimal',
        returnedAt: '2026-12-04T08:00:00.000Z',
      });

      expect(res.status).toBe(503);
      const saved = await unwiredDb.select().from(returns).where(eq(returns.id, returnId));
      expect(saved).toHaveLength(0);
    } finally {
      await unwiredApp.close();
      await unwiredClient.close();
    }
  });
});

describe('ReturnsModule default cross-module integration (M2 batch/supplier + M5 sale_line + M6 credit_entry)', () => {
  it('posts shop return credit to credit_entry, resolves M2 supplier & purchase cost, and honours M5 historical sale_line price', async () => {
    const integrated = await createTestApp();
    try {
      const ownerToken = await integrated.ownerToken();
      const workerToken = await integrated.workerToken();

      const [worker] = await integrated.db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.username, 'worker'))
        .limit(1);

      const [shop] = await integrated.db
        .insert(shops)
        .values({ code: 'SH-INT-1', name: 'Rathna Stores', creditLimit: '30000.00' })
        .returning({ id: shops.id });

      const [supplier] = await integrated.db
        .insert(suppliers)
        .values({
          code: 'SUP-M2-1',
          name: 'Matara Traditional Sweets',
          deliveryMethod: 'doorstep',
        })
        .returning({ id: suppliers.id });

      const [product] = await integrated.db
        .insert(products)
        .values({
          sku: 'M7-INT-DODOL',
          name: 'Special Dodol Pack',
          unitType: 'piece',
          wholesalePrice: '200.00',
        })
        .returning({ id: products.id });

      const [batch] = await integrated.db
        .insert(batches)
        .values({
          batchCode: 'BATCH-INT-01',
          productId: product!.id,
          supplierId: supplier!.id,
          qtyReceived: 50,
          purchasePrice: '140.00',
          productionDate: '2026-11-01',
          expiryDate: '2026-12-31',
          recordedBy: worker!.id,
        })
        .returning({ id: batches.id });

      // Historical M5 receipt sold at Rs 180.00 before wholesale rose to Rs 200.00
      const [sale] = await integrated.db
        .insert(sales)
        .values({
          receiptNo: 'RCP-INT-001',
          shopId: shop!.id,
          goodsTotal: '1800.00',
          netBill: '1800.00',
          totalDue: '1800.00',
          paidAmount: '0.00',
          outstandingBalance: '1800.00',
          paymentType: 'credit',
          servedBy: worker!.id,
        })
        .returning({ id: sales.id });

      await integrated.db.insert(saleLines).values({
        saleId: sale!.id,
        productId: product!.id,
        batchId: batch!.id,
        batchCode: 'BATCH-INT-01',
        qty: 10,
        unitPrice: '180.00',
        unitCost: '140.00',
        priceType: 'wholesale',
        lineTotal: '1800.00',
      });

      const returnId = randomUUID();
      const ingestRes = await integrated.http.post('/api/returns').set(bearer(workerToken)).send({
        uuid: returnId,
        shopId: shop!.id,
        productId: product!.id,
        batchId: batch!.id,
        saleUuid: sale!.id,
        saleLineNo: 1,
        returnUnit: 'piece',
        quantityReturned: 2,
        isPartial: false,
        creditCents: 36_000, // 2 packs * historical Rs 180.00 = Rs 360.00
        reason: 'damaged',
        note: 'Outer wrapper torn',
        signatureReceived: true,
        signerName: 'Rathna',
        returnedAt: '2026-12-06T09:00:00.000Z',
      });

      expect(ingestRes.status).toBe(201);
      expect(ingestRes.body).toMatchObject({
        id: returnId,
        creditAmount: 360,
        unitCostSnapshot: 280,
        isCostEstimated: false,
        supplierName: 'Matara Traditional Sweets',
      });

      // Verify M6 credit_entry received the negative return credit atomically
      const ledgerEntries = await integrated.db
        .select()
        .from(creditEntries)
        .where(eq(creditEntries.sourceUuid, returnId));
      expect(ledgerEntries).toHaveLength(1);
      expect(ledgerEntries[0]!.kind).toBe('return');
      expect(ledgerEntries[0]!.amount).toBe('-360.00');

      // Verify M2 supplier name and batch purchase cost (2 * Rs 140 = Rs 280.00, non-estimated)
      const groupsRes = await integrated.http
        .get('/api/returns/claim-groups')
        .set(bearer(ownerToken));
      expect(groupsRes.status).toBe(200);
      expect(groupsRes.body.groups).toHaveLength(1);
      expect(groupsRes.body.groups[0]).toMatchObject({
        supplierId: supplier!.id,
        supplierName: 'Matara Traditional Sweets',
        returnCount: 1,
        totalClaimCost: 280,
        isCostEstimated: false,
      });
    } finally {
      await integrated.close();
    }
  });
});

describe('Returns & Supplier Claims API (M7)', () => {
  let client: PGlite;
  let db: ReturnType<typeof drizzle>;
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  let ownerToken: string;
  let workerToken: string;
  let workerId: string;
  let shopId: string;
  let pieceProductId: string;
  let unlinkedProductId: string;

  let failNextLedgerWrite = false;
  let uploadedPhotoBytes = new Uint8Array([0xff, 0xd8, 0xaa, 0xbb, 0xcc, 0xff, 0xd9]);

  const ledgerPort: ReturnCreditLedgerPort = {
    async recordReturn(entry: ReturnCreditLedgerEntry, tx: DbClient) {
      if (failNextLedgerWrite) {
        failNextLedgerWrite = false;
        throw new Error('Simulated credit_entry database constraint failure');
      }
      await tx.execute(sql`
        INSERT INTO test_credit_ledger (source_uuid, shop_id, amount_cents)
        VALUES (${entry.sourceUuid}, ${entry.shopId}, ${entry.amountCents})
        ON CONFLICT (source_uuid) DO NOTHING
      `);
    },
  };

  const batchLookupPort: ReturnBatchLookupPort = {
    async resolveBatchOrProductSupplier({ productId }) {
      if (productId === unlinkedProductId) {
        return { supplierId: null, unitCostCents: null };
      }
      return { supplierId: SUPPLIER_A, unitCostCents: 12_000 };
    },
    async resolveSupplierNames(ids) {
      return new Map(
        ids.map((id) => [id, id === SUPPLIER_A ? 'Ruhunu Sweet Producers' : 'Unknown']),
      );
    },
  };

  beforeAll(async () => {
    client = new PGlite();
    db = drizzle(client);
    await migrate(db, {
      migrationsFolder: path.resolve(__dirname, '../../../database/migrations'),
    });
    await db.execute(sql`
      CREATE TABLE test_credit_ledger (
        source_uuid text PRIMARY KEY,
        shop_id uuid NOT NULL,
        amount_cents integer NOT NULL CHECK (amount_cents > 0)
      )
    `);
    await seed(db, {
      ownerPassword: OWNER_PASSWORD,
      workerPassword: WORKER_PASSWORD,
      bcryptRounds: 4,
    });

    const [shop] = await db
      .insert(shops)
      .values({ code: 'SH-RET-1', name: 'Gamage Grocery', creditLimit: '25000.00' })
      .returning({ id: shops.id });
    shopId = shop!.id;

    const [prod] = await db
      .insert(products)
      .values({
        sku: 'M7-DODOL-PACK',
        name: 'Kalu Dodol 10-pack',
        unitType: 'piece',
        wholesalePrice: '150.00',
      })
      .returning({ id: products.id });
    pieceProductId = prod!.id;

    const [unlinkedProd] = await db
      .insert(products)
      .values({
        sku: 'M7-UNLINKED-PACK',
        name: 'Sesame Roll Pack',
        unitType: 'piece',
        wholesalePrice: '100.00',
      })
      .returning({ id: products.id });
    unlinkedProductId = unlinkedProd!.id;

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(APP_ENV)
      .useValue(testEnv)
      .overrideProvider(DB_POOL)
      .useValue({ end: async () => undefined })
      .overrideProvider(DB)
      .useValue(db)
      .overrideProvider(RETURN_CREDIT_LEDGER)
      .useValue(ledgerPort)
      .overrideProvider(RETURN_BATCH_LOOKUP)
      .useValue(batchLookupPort)
      .overrideProvider(CLOUDINARY_CONFIG)
      .useValue(cloudinaryCreds)
      .overrideProvider(PHOTO_BYTE_FETCHER)
      .useValue(async () => uploadedPhotoBytes)
      .compile();

    app = moduleRef.createNestApplication();
    configureApp(app, testEnv);
    await app.init();
    http = request(app.getHttpServer());

    const ownerLogin = await http
      .post('/api/auth/login')
      .send({ username: 'owner', password: OWNER_PASSWORD });
    ownerToken = ownerLogin.body.accessToken as string;

    const workerLogin = await http
      .post('/api/auth/login')
      .send({ username: 'worker', password: WORKER_PASSWORD });
    workerToken = workerLogin.body.accessToken as string;
    workerId = workerLogin.body.user.id as string;
  });

  afterAll(async () => {
    await app.close();
    await client.close();
  });

  it('recalculates creditCents on the server, rejects tampered amounts, and is idempotent on replay', async () => {
    const returnId = randomUUID();
    const photoSha256 = createHash('sha256').update(uploadedPhotoBytes).digest('hex');

    // Tampered creditCents (99,999c instead of 2 * Rs 150 = 30,000c) must be rejected with 400
    await http
      .post('/api/returns')
      .set(bearer(workerToken))
      .send({
        uuid: returnId,
        shopId,
        productId: pieceProductId,
        returnUnit: 'piece',
        quantityReturned: 2,
        isPartial: false,
        creditCents: 99_999,
        reason: 'expired',
        signatureReceived: true,
        signerName: 'Gamage',
        returnedAt: '2026-11-15T08:00:00.000Z',
      })
      .expect(400);

    const payload = {
      uuid: returnId,
      shopId,
      productId: pieceProductId,
      returnUnit: 'piece',
      quantityReturned: 2,
      isPartial: false,
      creditCents: 30_000,
      reason: 'expired',
      photoSha256,
      signatureReceived: true,
      signerName: 'Gamage',
      returnedAt: '2026-11-15T08:00:00.000Z',
    };

    const first = await http.post('/api/returns').set(bearer(workerToken)).send(payload);
    expect(first.status).toBe(201);
    expect(first.body.creditAmount).toBe(300);
    expect(first.body.unitCostSnapshot).toBe(240);
    expect(first.body.signerName).toBe('Gamage');

    const second = await http.post('/api/returns').set(bearer(workerToken)).send(payload);
    expect(second.status).toBe(201);

    const returnRows = await db.select().from(returns).where(eq(returns.id, returnId));
    expect(returnRows).toHaveLength(1);

    const ledgerRows = await db.execute(
      sql`SELECT * FROM test_credit_ledger WHERE source_uuid = ${returnId}`,
    );
    expect(ledgerRows.rows).toHaveLength(1);
    expect(ledgerRows.rows[0]).toMatchObject({ source_uuid: returnId, amount_cents: 30_000 });
  });

  it('rolls back the return insert if the credit ledger write fails inside the shared transaction', async () => {
    const failedReturnId = randomUUID();
    failNextLedgerWrite = true;

    const returnsService = app.get(ReturnsService);
    await expect(
      returnsService.ingestReturn(
        {
          v: 2,
          uuid: failedReturnId,
          shopId,
          productId: pieceProductId,
          returnUnit: 'piece',
          quantityReturned: 1,
          isPartial: false,
          creditCents: 15_000,
          reason: 'damaged',
          signatureReceived: false,
          signatureRefusedReason: 'Owner out',
          returnedAt: new Date('2026-12-04T09:00:00.000Z'),
        },
        workerId,
      ),
    ).rejects.toThrow(/Simulated credit_entry/);

    const stored = await db.select().from(returns).where(eq(returns.id, failedReturnId));
    expect(stored).toHaveLength(0);
  });

  it('signs Cloudinary uploads with overwrite=false and verifies uploaded photo bytes against SHA-256', async () => {
    const returnId = randomUUID();
    const expectedSha256 = createHash('sha256').update(uploadedPhotoBytes).digest('hex');

    await http
      .post('/api/returns')
      .set(bearer(workerToken))
      .send({
        uuid: returnId,
        shopId,
        productId: pieceProductId,
        returnUnit: 'piece',
        quantityReturned: 5,
        unitsPerPack: 10,
        isPartial: true,
        creditCents: 7_500,
        reason: 'damaged',
        photoSha256: expectedSha256,
        signatureReceived: false,
        signatureRefusedReason: 'Staff declined to sign without owner',
        returnedAt: '2026-12-01T10:00:00.000Z',
      })
      .expect(201);

    const sigRes = await http
      .post(`/api/returns/${returnId}/photo-upload-signature`)
      .set(bearer(workerToken))
      .expect(201);
    expect(sigRes.body).toMatchObject({
      cloudName: 'jogy-test',
      folder: 'jogylink/returns',
      publicId: `return_${returnId}`,
      overwrite: false,
    });

    const originalBytes = uploadedPhotoBytes;
    uploadedPhotoBytes = new Uint8Array([0x00, 0x01, 0x02]);
    await http
      .post(`/api/returns/${returnId}/photo`)
      .set(bearer(workerToken))
      .send({
        publicId: `jogylink/returns/return_${returnId}`,
        secureUrl: `https://res.cloudinary.com/jogy-test/image/upload/v1/jogylink/returns/return_${returnId}.jpg`,
      })
      .expect(400);

    uploadedPhotoBytes = originalBytes;
    const attached = await http
      .post(`/api/returns/${returnId}/photo`)
      .set(bearer(workerToken))
      .send({
        publicId: `jogylink/returns/return_${returnId}`,
        secureUrl: `https://res.cloudinary.com/jogy-test/image/upload/v1/jogylink/returns/return_${returnId}.jpg`,
      })
      .expect(201);

    expect(attached.body.photoUrl).toContain(`return_${returnId}.jpg`);
  });

  it('reports unlinked returns waiting on M2, groups supplier claims, and filters awaitingClaimOnly=false', async () => {
    // Record one return whose product has no supplier yet (awaiting M2)
    await http
      .post('/api/returns')
      .set(bearer(workerToken))
      .send({
        uuid: randomUUID(),
        shopId,
        productId: unlinkedProductId,
        returnUnit: 'piece',
        quantityReturned: 1,
        isPartial: false,
        creditCents: 10_000,
        reason: 'quality',
        signatureReceived: true,
        signerName: 'Gamage',
        returnedAt: '2026-12-03T10:00:00.000Z',
      })
      .expect(201);

    const overviewRes = await http
      .get('/api/returns/claim-groups')
      .set(bearer(ownerToken))
      .expect(200);
    expect(overviewRes.body.unlinkedReturnCount).toBe(1);
    expect(overviewRes.body.unlinkedClaimCost).toBe(100);
    expect(overviewRes.body.groups).toHaveLength(1);

    const group = overviewRes.body.groups[0];
    expect(group).toMatchObject({
      supplierId: SUPPLIER_A,
      supplierName: 'Ruhunu Sweet Producers',
      returnCount: 2,
      totalClaimCost: 300,
      triggered: true,
    });

    const claimRes = await http
      .post('/api/returns/claims')
      .set(bearer(ownerToken))
      .send({
        supplierId: SUPPLIER_A,
        returnIds: group.returnIds,
        triggerReason: 'age',
      })
      .expect(201);

    const claimedReturns = await db
      .select({ id: returns.id })
      .from(returns)
      .where(eq(returns.claimId, claimRes.body.id));
    await db.transaction((tx) =>
      app.get(StockService).moveReturnsToQuarantine(
        claimedReturns.map((row) => row.id),
        tx,
      ),
    );

    // awaitingClaimOnly=false returns ONLY the 2 claimed rows (not the 1 unlinked awaiting row!)
    const claimedList = await http
      .get('/api/returns?awaitingClaimOnly=false')
      .set(bearer(ownerToken))
      .expect(200);
    expect(claimedList.body.total).toBe(2);

    const awaitingList = await http
      .get('/api/returns?awaitingClaimOnly=true')
      .set(bearer(ownerToken))
      .expect(200);
    expect(awaitingList.body.total).toBe(1);

    await http
      .patch(`/api/returns/claims/${claimRes.body.id}/resolve`)
      .set(bearer(ownerToken))
      .send({
        status: 'partial',
        recoveredAmount: 180,
        outcomeNote: 'Supplier replaced 1.5 packs; refused damaged open pack',
      })
      .expect(200);

    const report = await http
      .get('/api/returns/reports/unrecovered-losses')
      .set(bearer(ownerToken))
      .expect(200);
    expect(report.body).toMatchObject({
      totalClaimedCost: 300,
      totalRecovered: 180,
      totalLoss: 120,
    });
  });
});
