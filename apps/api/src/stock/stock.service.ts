import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { batches, products, stockBalances, stockMovements, stockQuarantine } from '@jogylink/db';
import {
  isAllowedStockMovement,
  validateStockMovement,
  type ClaimStatus,
  type StockBalance,
  type StockListQuery,
  type StockMovementListQuery,
  type StockMovement,
  type StockTransfer,
  type UnitType,
} from '@jogylink/shared';
import { DB, type Db } from '../db/db.module';
import type {
  BatchStockFilter,
  BatchStockRow,
  BatchStockSource,
} from '../expiry/batch-stock.source';
import type { ReturnQuarantineStockPort } from '../returns/returns.ports';
import type { StockReceiptPort } from './stock.ports';

type MovementRow = typeof stockMovements.$inferSelect;

const receiptKey = (batchId: string) => `goods-received:${batchId}`;
const MAX_STOCK_QUANTITY = 2_147_483_647;

@Injectable()
export class StockService implements BatchStockSource, StockReceiptPort, ReturnQuarantineStockPort {
  constructor(@Inject(DB) private readonly db: Db) {}

  async listBalances(query: StockListQuery): Promise<StockBalance[]> {
    const conditions = [];
    if (query.productId) conditions.push(eq(stockBalances.productId, query.productId));
    if (query.batchId) conditions.push(eq(stockBalances.batchId, query.batchId));
    if (query.location) conditions.push(eq(stockBalances.location, query.location));

    const rows = await this.db
      .select({
        productId: stockBalances.productId,
        batchId: batches.id,
        batchCode: batches.batchCode,
        location: stockBalances.location,
        quantity: stockBalances.quantity,
        expiryDate: batches.expiryDate,
        held: batches.held,
        unitType: products.unitType,
      })
      .from(stockBalances)
      .innerJoin(batches, eq(stockBalances.batchId, batches.id))
      .innerJoin(products, eq(stockBalances.productId, products.id))
      .where(conditions.length ? and(...conditions) : undefined)
      .orderBy(asc(batches.expiryDate), asc(batches.batchCode), asc(stockBalances.location));

    return rows.map((row) => ({ ...row, available: row.quantity }));
  }

  async list(filter: BatchStockFilter = {}): Promise<BatchStockRow[]> {
    const conditions = [];
    if (filter.productIds) {
      if (filter.productIds.length === 0) return [];
      conditions.push(inArray(stockBalances.productId, [...filter.productIds]));
    }
    if (filter.locations) {
      if (filter.locations.length === 0) return [];
      conditions.push(inArray(stockBalances.location, [...filter.locations]));
    }

    const rows = await this.db
      .select({
        batchId: batches.id,
        batchCode: batches.batchCode,
        productId: batches.productId,
        supplierId: batches.supplierId,
        expiryDate: batches.expiryDate,
        location: stockBalances.location,
        onHand: stockBalances.quantity,
        held: batches.held,
        unitCost: batches.purchasePrice,
      })
      .from(stockBalances)
      .innerJoin(batches, eq(stockBalances.batchId, batches.id))
      .where(conditions.length ? and(...conditions) : undefined)
      .orderBy(asc(batches.expiryDate), asc(batches.batchCode));

    return rows.map((row) => ({
      ...row,
      // TODO(M4/M8): subtract reservations.
      available: row.onHand,
    }));
  }

  async listMovements(query: StockMovementListQuery): Promise<StockMovement[]> {
    const conditions = [];
    if (query.productId) conditions.push(eq(stockMovements.productId, query.productId));
    if (query.batchId) conditions.push(eq(stockMovements.batchId, query.batchId));

    const rows = await this.db
      .select()
      .from(stockMovements)
      .where(conditions.length ? and(...conditions) : undefined)
      .orderBy(sql`${stockMovements.createdAt} desc`, sql`${stockMovements.id} desc`)
      .limit(query.limit);
    return rows.map((row) => this.toMovement(row));
  }

  async transfer(request: StockTransfer, recordedBy: string | null): Promise<StockMovement> {
    if (!isAllowedStockMovement(request.from, request.to)) {
      throw new ConflictException('This stock movement is not allowed');
    }

    return this.db.transaction((tx) => this.transferInTransaction(request, recordedBy, tx));
  }

  async transferInTransaction(
    request: StockTransfer,
    recordedBy: string | null,
    tx: Db,
  ): Promise<StockMovement> {
    const existing = await this.findMovement(request.idempotencyKey, tx);
    if (existing) return this.assertSameTransfer(existing, request, recordedBy);

    const lockedBalances = await tx
      .select()
      .from(stockBalances)
      .where(
        and(
          eq(stockBalances.batchId, request.batchId),
          inArray(stockBalances.location, [request.from, request.to]),
        ),
      )
      .orderBy(asc(stockBalances.location))
      .for('update');

    const [source] = lockedBalances.filter((balance) => balance.location === request.from);
    if (!source) {
      throw new ConflictException('There is no stock at the source location');
    }

    const result = validateStockMovement({
      from: request.from,
      to: request.to,
      quantity: request.quantity,
      sourceBalance: source.quantity,
    });
    if (!result.valid) {
      throw new ConflictException(
        result.reason === 'insufficient_stock'
          ? 'The source location does not have enough stock'
          : 'This stock movement is invalid',
      );
    }

    const [inserted] = await tx
      .insert(stockMovements)
      .values({
        idempotencyKey: request.idempotencyKey,
        kind: 'transfer',
        productId: source.productId,
        batchId: request.batchId,
        fromLocation: request.from,
        toLocation: request.to,
        quantity: request.quantity,
        recordedBy,
      })
      .onConflictDoNothing({ target: stockMovements.idempotencyKey })
      .returning();

    if (!inserted) {
      const concurrent = await this.findMovement(request.idempotencyKey, tx);
      if (!concurrent) {
        throw new ConflictException('The stock transfer could not be recorded');
      }
      return this.assertSameTransfer(concurrent, request, recordedBy);
    }

    await tx
      .update(stockBalances)
      .set({ quantity: source.quantity - request.quantity, updatedAt: new Date() })
      .where(eq(stockBalances.id, source.id));

    await tx
      .insert(stockBalances)
      .values({
        productId: source.productId,
        batchId: request.batchId,
        location: request.to,
        quantity: request.quantity,
      })
      .onConflictDoUpdate({
        target: [stockBalances.batchId, stockBalances.location],
        set: {
          quantity: sql`${stockBalances.quantity} + ${request.quantity}`,
          updatedAt: new Date(),
        },
      });

    return this.toMovement(inserted);
  }

  async recordGoodsReceived(
    params: {
      batchId: string;
      productId: string;
      quantity: number;
      recordedBy: string | null;
    },
    tx: Db,
  ): Promise<void> {
    if (
      !Number.isSafeInteger(params.quantity) ||
      params.quantity <= 0 ||
      params.quantity > MAX_STOCK_QUANTITY
    ) {
      throw new ConflictException('Goods-received quantity must be a positive whole stock unit');
    }

    const key = receiptKey(params.batchId);
    const existing = await this.findMovement(key, tx);
    if (existing) {
      if (
        existing.kind !== 'receipt' ||
        existing.productId !== params.productId ||
        existing.batchId !== params.batchId ||
        existing.quantity !== params.quantity
      ) {
        throw new ConflictException('This batch already has a different goods-received movement');
      }
      return;
    }

    const [batch] = await tx.select().from(batches).where(eq(batches.id, params.batchId)).limit(1);
    if (!batch) throw new NotFoundException('Goods-received batch was not found');
    if (batch.productId !== params.productId || batch.qtyReceived !== params.quantity) {
      throw new ConflictException('Stock intake must match the product and quantity on the batch');
    }

    const [inserted] = await tx
      .insert(stockMovements)
      .values({
        idempotencyKey: key,
        kind: 'receipt',
        productId: params.productId,
        batchId: params.batchId,
        fromLocation: null,
        toLocation: 'STORE',
        quantity: params.quantity,
        recordedBy: params.recordedBy,
      })
      .onConflictDoNothing({ target: stockMovements.idempotencyKey })
      .returning();

    if (!inserted) {
      const concurrent = await this.findMovement(key, tx);
      if (
        concurrent?.kind === 'receipt' &&
        concurrent.productId === params.productId &&
        concurrent.batchId === params.batchId &&
        concurrent.quantity === params.quantity
      ) {
        return;
      }
      throw new ConflictException('This batch already has a different goods-received movement');
    }

    await tx
      .insert(stockBalances)
      .values({
        productId: params.productId,
        batchId: params.batchId,
        location: 'STORE',
        quantity: params.quantity,
      })
      .onConflictDoUpdate({
        target: [stockBalances.batchId, stockBalances.location],
        set: {
          quantity: sql`${stockBalances.quantity} + ${params.quantity}`,
          updatedAt: new Date(),
        },
      });
  }

  async recordReturnToVanQuarantine(
    params: {
      returnId: string;
      productId: string;
      batchId: string | null;
      returnUnit: UnitType;
      qtyReturned: number;
      isPartial: boolean;
    },
    tx: Db,
  ): Promise<void> {
    const [existing] = await tx
      .select()
      .from(stockQuarantine)
      .where(eq(stockQuarantine.returnId, params.returnId))
      .limit(1);

    if (existing) {
      if (
        existing.productId !== params.productId ||
        existing.batchId !== params.batchId ||
        existing.returnUnit !== params.returnUnit ||
        existing.quantity !== params.qtyReturned ||
        existing.isPartial !== params.isPartial
      ) {
        throw new ConflictException('This return already has different quarantine stock data');
      }
      return;
    }

    await tx.insert(stockQuarantine).values({
      returnId: params.returnId,
      productId: params.productId,
      batchId: params.batchId,
      returnUnit: params.returnUnit,
      quantity: params.qtyReturned,
      isPartial: params.isPartial,
    });
  }

  async exitQuarantineOnClaimResolution(
    params: {
      claimId: string;
      returnIds: readonly string[];
      outcome: Exclude<ClaimStatus, 'claimed'>;
    },
    tx: Db,
  ): Promise<void> {
    if (params.returnIds.length === 0) return;

    await tx
      .update(stockQuarantine)
      .set({
        claimId: params.claimId,
        outcome: params.outcome,
        exitedAt: new Date(),
      })
      .where(
        and(
          inArray(stockQuarantine.returnId, [...params.returnIds]),
          sql`${stockQuarantine.exitedAt} is null`,
        ),
      );
  }

  private async findMovement(key: string, tx: Db): Promise<MovementRow | undefined> {
    const [row] = await tx
      .select()
      .from(stockMovements)
      .where(eq(stockMovements.idempotencyKey, key))
      .limit(1);
    return row;
  }

  private assertSameTransfer(
    row: MovementRow,
    request: StockTransfer,
    recordedBy: string | null,
  ): StockMovement {
    if (
      row.kind !== 'transfer' ||
      row.batchId !== request.batchId ||
      row.fromLocation !== request.from ||
      row.toLocation !== request.to ||
      row.quantity !== request.quantity ||
      row.recordedBy !== recordedBy
    ) {
      throw new ConflictException('This idempotency key was already used for a different movement');
    }
    return this.toMovement(row);
  }

  private toMovement(row: MovementRow): StockMovement {
    return {
      id: row.id,
      idempotencyKey: row.idempotencyKey,
      kind: row.kind,
      productId: row.productId,
      batchId: row.batchId,
      fromLocation: row.fromLocation,
      toLocation: row.toLocation,
      quantity: row.quantity,
      recordedBy: row.recordedBy,
      createdAt: row.createdAt,
    };
  }
}
