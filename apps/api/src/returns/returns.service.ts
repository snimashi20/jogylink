import { createHash } from 'node:crypto';
import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { and, desc, eq, gte, isNull, lte, sql } from 'drizzle-orm';
import { products, returns, shops, supplierClaims } from '@jogylink/db';
import {
  calculateClaimLineCost,
  calculateReturnCreditCents,
  fromCents,
  SyncReturnPayloadSchema,
  toCents,
  type AttachReturnPhoto,
  type PhotoUploadSignatureResponse,
  type ReturnListQuery,
  type ReturnListResponse,
  type ReturnResponse,
  type SyncReturnPayload,
} from '@jogylink/shared';
import { isZodError } from '../common/db-errors';
import { DB, type Db } from '../db/db.module';
import { CloudinaryService } from './cloudinary.service';
import {
  RETURN_BATCH_LOOKUP,
  RETURN_CREDIT_LEDGER,
  RETURN_QUARANTINE_STOCK,
  RETURN_SALE_LINE_LOOKUP,
  type DbClient,
  type ReturnBatchLookupPort,
  type ReturnCreditLedgerPort,
  type ReturnQuarantineStockPort,
  type ReturnSaleLineLookupPort,
  type ReturnsSyncHandler,
} from './returns.ports';

export interface ReturnsDashboardSummary {
  awaitingClaimCount: number;
  awaitingClaimValue: number;
  quarantineCount: number;
  quarantineValue: number;
  hasEstimatedCosts: boolean;
}

function centsToDecimal(cents: number): string {
  return (cents / 100).toFixed(2);
}

@Injectable()
export class ReturnsService implements ReturnsSyncHandler {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CloudinaryService) private readonly cloudinary: CloudinaryService,
    @Optional()
    @Inject(RETURN_CREDIT_LEDGER)
    private readonly creditLedger?: ReturnCreditLedgerPort,
    @Optional() @Inject(RETURN_BATCH_LOOKUP) private readonly batchLookup?: ReturnBatchLookupPort,
    @Optional()
    @Inject(RETURN_SALE_LINE_LOOKUP)
    private readonly saleLineLookup?: ReturnSaleLineLookupPort,
    @Optional()
    @Inject(RETURN_QUARANTINE_STOCK)
    private readonly quarantineStock?: ReturnQuarantineStockPort,
  ) {}

  /**
   * M6 `/sync` return event handler.
   *
   *  1. Refuses the return if M6's `credit_entry` ledger port is not connected yet, so a return can
   *     never be saved without crediting the shop.
   *  2. Recalculates the pro-rata credit on the server from `product.wholesalePrice` (or the linked
   *     original sale line price) and rejects any mismatch with `event.creditCents`.
   *  3. Inserts `return` (`ON CONFLICT DO NOTHING`) and posts the ledger credit in ONE transaction.
   */
  async handleReturnEvent(
    rawPayload: unknown,
    userId: string,
    tx: DbClient,
  ): Promise<{ accepted: true; inserted: boolean }> {
    if (!this.creditLedger) {
      throw new ServiceUnavailableException(
        'Shop credit ledger (M6) is not connected yet; refusing return so shop credit is never lost',
      );
    }

    let event: SyncReturnPayload;
    try {
      event = SyncReturnPayloadSchema.parse(rawPayload);
    } catch (err) {
      if (isZodError(err)) {
        throw new BadRequestException({
          message: 'Invalid return event payload',
          issues: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
        });
      }
      throw err;
    }

    const [shop] = await tx
      .select({ id: shops.id })
      .from(shops)
      .where(eq(shops.id, event.shopId))
      .limit(1);
    if (!shop) {
      throw new NotFoundException(`Shop ${event.shopId} was not found`);
    }

    const [product] = await tx
      .select({
        id: products.id,
        unitType: products.unitType,
        wholesalePrice: products.wholesalePrice,
      })
      .from(products)
      .where(eq(products.id, event.productId))
      .limit(1);
    if (!product) {
      throw new NotFoundException(`Product ${event.productId} was not found`);
    }
    if (product.unitType !== event.returnUnit) {
      throw new BadRequestException(
        `Return unit "${event.returnUnit}" does not match product unit type "${product.unitType}"`,
      );
    }

    let saleUnitPriceCents: number | null = null;
    if (event.saleUuid != null && event.saleLineNo != null) {
      if (!this.saleLineLookup) {
        throw new BadRequestException(
          'Original sale line lookup (M5) is not available yet to verify sale-linked pricing',
        );
      }
      saleUnitPriceCents = await this.saleLineLookup.findSaleLineUnitPriceCents(
        {
          saleUuid: event.saleUuid,
          saleLineNo: event.saleLineNo,
          shopId: event.shopId,
          productId: event.productId,
        },
        tx,
      );
      if (saleUnitPriceCents == null) {
        throw new BadRequestException(
          `Sale line #${event.saleLineNo} on sale ${event.saleUuid} was not found for this shop and product`,
        );
      }
    }

    const wholesalePriceCents = toCents(Number(product.wholesalePrice));
    let expectedCreditCents: number;
    try {
      expectedCreditCents = calculateReturnCreditCents({
        returnUnit: product.unitType,
        quantityReturned: event.quantityReturned,
        isPartial: event.isPartial,
        unitsPerPack: event.unitsPerPack ?? null,
        wholesalePriceCents,
        saleUnitPriceCents,
      });
    } catch (err) {
      throw new BadRequestException(
        err instanceof Error ? err.message : 'Invalid return quantity calculation',
      );
    }

    if (expectedCreditCents !== event.creditCents) {
      throw new BadRequestException(
        `Submitted creditCents (${event.creditCents}) does not match server pro-rata calculation (${expectedCreditCents})`,
      );
    }

    const batchMeta = this.batchLookup
      ? await this.batchLookup.resolveBatchOrProductSupplier(
          {
            batchId: event.batchId ?? null,
            productId: event.productId,
          },
          tx,
        )
      : { supplierId: null, unitCostCents: null };

    const lineCost =
      batchMeta.unitCostCents != null
        ? calculateClaimLineCost({
            returnUnit: event.returnUnit,
            quantityReturned: event.quantityReturned,
            isPartial: event.isPartial,
            unitsPerPack: event.unitsPerPack ?? null,
            batchUnitCostCents: batchMeta.unitCostCents,
            fallbackCreditCents: expectedCreditCents,
          }).costCents
        : null;

    const inserted = await tx
      .insert(returns)
      .values({
        id: event.uuid,
        shopId: event.shopId,
        productId: event.productId,
        batchId: event.batchId ?? null,
        supplierId: batchMeta.supplierId,
        saleUuid: event.saleUuid ?? null,
        saleLineNo: event.saleLineNo ?? null,
        returnUnit: event.returnUnit,
        qtyReturned: event.quantityReturned,
        unitsPerPack: event.unitsPerPack ?? null,
        isPartial: event.isPartial,
        creditAmount: centsToDecimal(expectedCreditCents),
        unitCostSnapshot: lineCost != null ? centsToDecimal(lineCost) : null,
        reason: event.reason,
        note: event.note?.trim() ? event.note.trim() : null,
        photoSha256: event.photoSha256 ?? null,
        signatureReceived: event.signatureReceived,
        signerName: event.signatureReceived ? event.signerName!.trim() : null,
        signatureRefusedReason: !event.signatureReceived
          ? event.signatureRefusedReason!.trim()
          : null,
        returnedAt: event.returnedAt,
        recordedBy: userId,
      })
      .onConflictDoNothing({ target: returns.id })
      .returning({ id: returns.id });

    if (inserted.length === 0) {
      return { accepted: true, inserted: false };
    }

    await this.creditLedger.recordReturn(
      {
        shopId: event.shopId,
        amountCents: expectedCreditCents,
        sourceUuid: event.uuid,
        saleUuid: event.saleUuid ?? null,
        occurredAt: event.returnedAt,
        recordedBy: userId,
        note: event.note?.trim() ? event.note.trim() : null,
      },
      tx,
    );

    if (this.quarantineStock) {
      await this.quarantineStock.recordReturnToVanQuarantine(
        {
          returnId: event.uuid,
          productId: event.productId,
          batchId: event.batchId ?? null,
          returnUnit: event.returnUnit,
          qtyReturned: event.quantityReturned,
          isPartial: event.isPartial,
        },
        tx,
      );
    }

    return { accepted: true, inserted: true };
  }

  /** Online return submission delegates to the exact same idempotent `handleReturnEvent` path. */
  async ingestReturn(event: SyncReturnPayload, userId: string): Promise<ReturnResponse> {
    await this.db.transaction(async (tx) => {
      await this.handleReturnEvent(event, userId, tx);
    });
    return this.getById(event.uuid);
  }

  async createPhotoUploadSignature(returnId: string): Promise<PhotoUploadSignatureResponse> {
    const [row] = await this.db
      .select({ id: returns.id, photoSha256: returns.photoSha256, photoUrl: returns.photoUrl })
      .from(returns)
      .where(eq(returns.id, returnId))
      .limit(1);

    if (!row) {
      throw new NotFoundException(
        'Return record has not synced to the server yet. Sync outbox events before uploading the photo.',
      );
    }
    if (!row.photoSha256) {
      throw new BadRequestException(
        'This return has no capture-time SHA-256 hash recorded for photo verification',
      );
    }
    if (row.photoUrl) {
      throw new BadRequestException('A verified evidence photo is already attached to this return');
    }

    return this.cloudinary.signReturnPhotoUpload(returnId);
  }

  async attachPhoto(returnId: string, body: AttachReturnPhoto): Promise<ReturnResponse> {
    const [row] = await this.db
      .select({
        id: returns.id,
        photoSha256: returns.photoSha256,
        photoUrl: returns.photoUrl,
      })
      .from(returns)
      .where(eq(returns.id, returnId))
      .limit(1);

    if (!row) {
      throw new NotFoundException(`Return ${returnId} was not found`);
    }
    if (!row.photoSha256) {
      throw new BadRequestException(
        'Cannot verify photo integrity because no capture-time SHA-256 hash was stored',
      );
    }
    if (row.photoUrl) {
      return this.getById(returnId);
    }

    const verifiedUrl = await this.cloudinary.verifyUploadedPhotoSha256({
      returnId,
      publicId: body.publicId,
      secureUrl: body.secureUrl,
      expectedSha256: row.photoSha256,
    });

    await this.db.update(returns).set({ photoUrl: verifiedUrl }).where(eq(returns.id, returnId));

    return this.getById(returnId);
  }

  /**
   * The phone sends the picture itself. The bytes must hash to the SHA-256 taken at capture,
   * then the office stores them where the returns page can show the image.
   */
  async attachPhotoBytes(returnId: string, imageBase64: string): Promise<ReturnResponse> {
    const [row] = await this.db
      .select({
        id: returns.id,
        photoSha256: returns.photoSha256,
        photoUrl: returns.photoUrl,
      })
      .from(returns)
      .where(eq(returns.id, returnId))
      .limit(1);

    if (!row) {
      throw new NotFoundException(`Return ${returnId} was not found`);
    }
    if (!row.photoSha256) {
      throw new BadRequestException(
        'Cannot verify photo integrity because no capture-time SHA-256 hash was stored',
      );
    }
    if (row.photoUrl) {
      return this.getById(returnId);
    }

    const cleaned = imageBase64
      .replace(/\s/g, '')
      .replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, '');
    const bytes = Buffer.from(cleaned, 'base64');
    if (bytes.byteLength === 0 || bytes.byteLength > 10 * 1024 * 1024) {
      throw new BadRequestException('Uploaded photo size is invalid');
    }
    const actualSha256 = createHash('sha256').update(bytes).digest('hex');
    if (actualSha256 !== row.photoSha256) {
      throw new BadRequestException(
        'Uploaded photo bytes do not match the SHA-256 hash recorded when the photo was taken',
      );
    }

    const mime = bytes[0] === 0x89 && bytes[1] === 0x50 ? 'image/png' : 'image/jpeg';
    await this.db
      .update(returns)
      .set({ photoUrl: `data:${mime};base64,${cleaned}` })
      .where(eq(returns.id, returnId));

    return this.getById(returnId);
  }

  async getById(id: string): Promise<ReturnResponse> {
    const [row] = await this.db
      .select({
        ret: returns,
        shopName: shops.name,
        productName: products.name,
        claimStatus: supplierClaims.status,
      })
      .from(returns)
      .innerJoin(shops, eq(returns.shopId, shops.id))
      .innerJoin(products, eq(returns.productId, products.id))
      .leftJoin(supplierClaims, eq(returns.claimId, supplierClaims.id))
      .where(eq(returns.id, id))
      .limit(1);

    if (!row) throw new NotFoundException(`Return ${id} was not found`);
    const names = await this.lookupSupplierNames(row.ret.supplierId ? [row.ret.supplierId] : []);
    return this.toResponse(row.ret, row.shopName, row.productName, names, row.claimStatus);
  }

  async list(query: ReturnListQuery): Promise<ReturnListResponse> {
    const filters = [
      query.shopId ? eq(returns.shopId, query.shopId) : undefined,
      query.supplierId ? eq(returns.supplierId, query.supplierId) : undefined,
      query.reason ? eq(returns.reason, query.reason) : undefined,
      query.awaitingClaimOnly === true
        ? isNull(returns.claimId)
        : query.awaitingClaimOnly === false
          ? sql`${returns.claimId} is not null`
          : undefined,
      query.from ? gte(returns.returnedAt, query.from) : undefined,
      query.to ? lte(returns.returnedAt, query.to) : undefined,
    ].filter((f): f is NonNullable<typeof f> => f !== undefined);

    const whereClause = filters.length > 0 ? and(...filters) : undefined;
    const offset = (query.page - 1) * query.pageSize;

    const [countRow] = await this.db
      .select({ count: sql<number>`count(*)::int` })
      .from(returns)
      .where(whereClause);

    const rows = await this.db
      .select({
        ret: returns,
        shopName: shops.name,
        productName: products.name,
        claimStatus: supplierClaims.status,
      })
      .from(returns)
      .innerJoin(shops, eq(returns.shopId, shops.id))
      .innerJoin(products, eq(returns.productId, products.id))
      .leftJoin(supplierClaims, eq(returns.claimId, supplierClaims.id))
      .where(whereClause)
      .orderBy(desc(returns.returnedAt), desc(returns.receivedAt))
      .limit(query.pageSize)
      .offset(offset);

    const supplierIds = Array.from(
      new Set(rows.map((r) => r.ret.supplierId).filter((id): id is string => id !== null)),
    );
    const names = await this.lookupSupplierNames(supplierIds);

    return {
      items: rows.map((r) =>
        this.toResponse(r.ret, r.shopName, r.productName, names, r.claimStatus),
      ),
      page: query.page,
      pageSize: query.pageSize,
      total: countRow?.count ?? 0,
    };
  }

  /** Summary figures for Dashboard widgets (`returns-awaiting-claim` & `quarantine-value`). */
  async getDashboardSummary(): Promise<ReturnsDashboardSummary> {
    const activeRows = await this.db
      .select({
        claimId: returns.claimId,
        quarantineExitedAt: returns.quarantineExitedAt,
        creditAmount: returns.creditAmount,
        unitCostSnapshot: returns.unitCostSnapshot,
      })
      .from(returns);

    let awaitingClaimCount = 0;
    let awaitingClaimCents = 0;
    let quarantineCount = 0;
    let quarantineCents = 0;
    let hasEstimatedCosts = false;

    for (const row of activeRows) {
      const hasCost = row.unitCostSnapshot != null;
      const basisCents = toCents(Number(row.unitCostSnapshot ?? row.creditAmount));

      if (row.claimId == null) {
        awaitingClaimCount += 1;
        awaitingClaimCents += basisCents;
        if (!hasCost) hasEstimatedCosts = true;
      }
      if (row.quarantineExitedAt == null) {
        quarantineCount += 1;
        quarantineCents += basisCents;
        if (!hasCost) hasEstimatedCosts = true;
      }
    }

    return {
      awaitingClaimCount,
      awaitingClaimValue: fromCents(awaitingClaimCents),
      quarantineCount,
      quarantineValue: fromCents(quarantineCents),
      hasEstimatedCosts,
    };
  }

  private async lookupSupplierNames(
    supplierIds: readonly string[],
  ): Promise<ReadonlyMap<string, string>> {
    if (supplierIds.length === 0 || !this.batchLookup?.resolveSupplierNames) {
      return new Map();
    }
    return this.batchLookup.resolveSupplierNames(supplierIds);
  }

  private toResponse(
    ret: typeof returns.$inferSelect,
    shopName: string,
    productName: string,
    supplierNames: ReadonlyMap<string, string>,
    claimStatus: ReturnResponse['claimStatus'] | null,
  ): ReturnResponse {
    return {
      id: ret.id,
      shopId: ret.shopId,
      shopName,
      productId: ret.productId,
      productName,
      batchId: ret.batchId,
      supplierId: ret.supplierId,
      supplierName: ret.supplierId
        ? (supplierNames.get(ret.supplierId) ?? 'Supplier name pending (M2)')
        : null,
      saleUuid: ret.saleUuid,
      saleLineNo: ret.saleLineNo,
      returnUnit: ret.returnUnit,
      qtyReturned: ret.qtyReturned,
      unitsPerPack: ret.unitsPerPack,
      isPartial: ret.isPartial,
      creditAmount: Number(ret.creditAmount),
      unitCostSnapshot: ret.unitCostSnapshot != null ? Number(ret.unitCostSnapshot) : null,
      isCostEstimated: ret.unitCostSnapshot == null,
      reason: ret.reason,
      note: ret.note,
      photoUrl: ret.photoUrl,
      photoSha256: ret.photoSha256,
      signatureReceived: ret.signatureReceived,
      signerName: ret.signerName,
      signatureRefusedReason: ret.signatureRefusedReason,
      returnedAt: ret.returnedAt,
      receivedAt: ret.receivedAt,
      claimId: ret.claimId,
      claimStatus: claimStatus ?? 'awaiting',
      quarantineActive: ret.quarantineExitedAt == null,
    };
  }
}
