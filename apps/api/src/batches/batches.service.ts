import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, count, desc, eq, gt, ilike, inArray, like, or, sql } from 'drizzle-orm';
import { batches, products, stockBalances, suppliers } from '@jogylink/db';
import {
  businessDay,
  formatBatchCode,
  fromCents,
  toCents,
  type BatchListQuery,
  type BatchListResponse,
  type BatchResponse,
  type CreateBatch,
  type StockValueResponse,
  type UpdateBatch,
} from '@jogylink/shared';
import { isUniqueViolation } from '../common/db-errors';
import { DB, type Db } from '../db/db.module';
import { STOCK_RECEIPT_PORT, type StockReceiptPort } from '../stock/stock.ports';

/** Transaction-scoped advisory-lock key for concurrent auto batch numbering. */
const BATCH_CODE_LOCK = 802_002;

function cleanOptionalText(value: string | null | undefined): string | null {
  if (value === undefined || value === null) return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function moneyString(amount: number): string {
  return (toCents(amount) / 100).toFixed(2);
}

interface JoinedBatchRow {
  batch: typeof batches.$inferSelect;
  productName: string;
  sku: string;
  unitType: 'piece' | 'weight';
  supplierName: string;
  supplierCode: string;
}

function toBatchResponse(row: JoinedBatchRow): BatchResponse {
  return {
    id: row.batch.id,
    batchCode: row.batch.batchCode,
    productId: row.batch.productId,
    productName: row.productName,
    sku: row.sku,
    unitType: row.unitType,
    supplierId: row.batch.supplierId,
    supplierName: row.supplierName,
    supplierCode: row.supplierCode,
    qtyReceived: row.batch.qtyReceived,
    purchasePrice: fromCents(toCents(Number(row.batch.purchasePrice))),
    productionDate: row.batch.productionDate,
    expiryDate: row.batch.expiryDate,
    held: row.batch.held,
    notes: row.batch.notes,
    receivedAt: row.batch.receivedAt,
    recordedBy: row.batch.recordedBy,
    createdAt: row.batch.createdAt,
    updatedAt: row.batch.updatedAt,
  };
}

@Injectable()
export class BatchesService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(STOCK_RECEIPT_PORT) private readonly stockReceipt: StockReceiptPort,
  ) {}

  async list(query: BatchListQuery): Promise<BatchListResponse> {
    const filters = [];
    if (query.productId !== undefined) filters.push(eq(batches.productId, query.productId));
    if (query.supplierId !== undefined) filters.push(eq(batches.supplierId, query.supplierId));
    if (query.held !== undefined) filters.push(eq(batches.held, query.held));
    if (query.query) {
      const pattern = `%${query.query}%`;
      filters.push(
        or(
          ilike(batches.batchCode, pattern),
          ilike(products.name, pattern),
          ilike(products.sku, pattern),
          ilike(suppliers.name, pattern),
          ilike(suppliers.code, pattern),
        )!,
      );
    }

    const where = filters.length > 0 ? and(...filters) : undefined;
    const offset = (query.page - 1) * query.pageSize;

    const [rows, [totalRow]] = await Promise.all([
      this.db
        .select({
          batch: batches,
          productName: products.name,
          sku: products.sku,
          unitType: products.unitType,
          supplierName: suppliers.name,
          supplierCode: suppliers.code,
        })
        .from(batches)
        .innerJoin(products, eq(batches.productId, products.id))
        .innerJoin(suppliers, eq(batches.supplierId, suppliers.id))
        .where(where)
        .orderBy(desc(batches.receivedAt), desc(batches.createdAt), desc(batches.id))
        .limit(query.pageSize)
        .offset(offset),
      this.db
        .select({ total: count() })
        .from(batches)
        .innerJoin(products, eq(batches.productId, products.id))
        .innerJoin(suppliers, eq(batches.supplierId, suppliers.id))
        .where(where),
    ]);

    return {
      items: rows.map(toBatchResponse),
      page: query.page,
      pageSize: query.pageSize,
      total: totalRow?.total ?? 0,
    };
  }

  async get(id: string): Promise<BatchResponse> {
    const [row] = await this.db
      .select({
        batch: batches,
        productName: products.name,
        sku: products.sku,
        unitType: products.unitType,
        supplierName: suppliers.name,
        supplierCode: suppliers.code,
      })
      .from(batches)
      .innerJoin(products, eq(batches.productId, products.id))
      .innerJoin(suppliers, eq(batches.supplierId, suppliers.id))
      .where(eq(batches.id, id))
      .limit(1);

    if (!row) throw new NotFoundException('Batch not found');
    return toBatchResponse(row);
  }

  async create(input: CreateBatch, recordedBy: string): Promise<BatchResponse> {
    const receivedAt = input.receivedAt ?? new Date();

    let createdId: string;
    try {
      createdId = await this.db.transaction(async (tx) => {
        const [product] = await tx
          .select({ id: products.id, active: products.active })
          .from(products)
          .where(eq(products.id, input.productId))
          .limit(1);
        if (!product) throw new NotFoundException('Product not found');
        if (!product.active) {
          throw new ConflictException('Product is inactive and cannot receive new batches');
        }

        const [supplier] = await tx
          .select({ id: suppliers.id, isActive: suppliers.isActive })
          .from(suppliers)
          .where(eq(suppliers.id, input.supplierId))
          .limit(1);
        if (!supplier) throw new NotFoundException('Supplier not found');
        if (!supplier.isActive) {
          throw new ConflictException('Supplier is inactive and cannot receive new batches');
        }

        const batchCode =
          input.batchCode !== undefined
            ? input.batchCode.trim().toUpperCase()
            : await this.nextBatchCode(tx, receivedAt);

        const [inserted] = await tx
          .insert(batches)
          .values({
            batchCode,
            productId: input.productId,
            supplierId: input.supplierId,
            qtyReceived: input.qtyReceived,
            purchasePrice: moneyString(input.purchasePrice),
            productionDate: input.productionDate,
            expiryDate: input.expiryDate,
            held: input.held,
            notes: cleanOptionalText(input.notes),
            receivedAt,
            recordedBy,
          })
          .returning({ id: batches.id });

        await this.stockReceipt.recordGoodsReceived(
          {
            batchId: inserted!.id,
            productId: input.productId,
            quantity: input.qtyReceived,
            recordedBy,
          },
          tx,
        );

        return inserted!.id;
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException('A batch with this batch code already exists');
      }
      throw error;
    }

    return this.get(createdId);
  }

  async update(id: string, input: UpdateBatch): Promise<BatchResponse> {
    const values: Partial<typeof batches.$inferInsert> = {
      updatedAt: new Date(),
    };
    if (input.held !== undefined) values.held = input.held;
    if (input.notes !== undefined) values.notes = cleanOptionalText(input.notes);

    const [updated] = await this.db
      .update(batches)
      .set(values)
      .where(eq(batches.id, id))
      .returning({ id: batches.id });
    if (!updated) throw new NotFoundException('Batch not found');

    return this.get(updated.id);
  }

  /**
   * M2 A1 Dashboard summary: total sellable inventory cost on hand across STORE and LORRY
   * for active, unheld batches (`batches.held = false`, `stock_balance.quantity > 0`).
   * Excludes LORRY-QUARANTINE, QUARANTINE, and DISPOSED balances.
   */
  async getStockValue(): Promise<StockValueResponse> {
    const rows = await this.db
      .select({
        batchId: stockBalances.batchId,
        location: stockBalances.location,
        quantity: stockBalances.quantity,
        purchasePrice: batches.purchasePrice,
      })
      .from(stockBalances)
      .innerJoin(batches, eq(stockBalances.batchId, batches.id))
      .where(
        and(
          inArray(stockBalances.location, ['STORE', 'LORRY']),
          eq(batches.held, false),
          gt(stockBalances.quantity, 0),
        ),
      );

    let storeCents = 0;
    let lorryCents = 0;
    let totalSellableUnits = 0;
    const distinctBatches = new Set<string>();

    for (const row of rows) {
      const valueCents = toCents(Number(row.purchasePrice)) * row.quantity;
      if (row.location === 'STORE') storeCents += valueCents;
      else if (row.location === 'LORRY') lorryCents += valueCents;
      totalSellableUnits += row.quantity;
      distinctBatches.add(row.batchId);
    }

    return {
      sellableStockValue: fromCents(storeCents + lorryCents),
      storeStockValue: fromCents(storeCents),
      lorryStockValue: fromCents(lorryCents),
      totalSellableUnits,
      activeBatchCount: distinctBatches.size,
    };
  }

  /**
   * Generates the next `B-YYYYMMDD-NNN` code in Asia/Colombo business time under a
   * transaction-scoped advisory lock so concurrent intake requests never collide.
   */
  private async nextBatchCode(
    tx: Pick<Db, 'execute' | 'select'>,
    receivedAt: Date,
  ): Promise<string> {
    await tx.execute(sql`select pg_advisory_xact_lock(${BATCH_CODE_LOCK})`);

    const colomboDay = businessDay(receivedAt);
    const prefix = `B-${colomboDay.replaceAll('-', '')}-`;
    const existing = await tx
      .select({ batchCode: batches.batchCode })
      .from(batches)
      .where(like(batches.batchCode, `${prefix}%`));

    let maxSeq = 0;
    const seqPattern = new RegExp(`^${prefix}(\\d+)$`);
    for (const row of existing) {
      const match = seqPattern.exec(row.batchCode);
      if (!match) continue;
      const seq = Number(match[1]);
      if (Number.isInteger(seq) && seq > maxSeq) maxSeq = seq;
    }

    return formatBatchCode(colomboDay, maxSeq + 1);
  }
}
