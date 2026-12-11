import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { and, asc, eq, gt, inArray, sql } from 'drizzle-orm';
import {
  batches,
  productStockPolicies,
  products,
  stockBalances,
  stockMovements,
  stockQuarantine,
  stockReservations,
  webOrders,
  webOrderLines,
} from '@jogylink/db';
import {
  expiryToday,
  isAllowedStockMovement,
  pickFefo,
  PLACEHOLDER_WEB_FRESHNESS_RULE,
  resolveExpiryPolicy,
  SELLABLE_LOCATIONS,
  validateStockMovement,
  type ClaimStatus,
  type FefoContext,
  type StockBalance,
  type StockLocationSplitResponse,
  type StockListQuery,
  type StockMovementListQuery,
  type StockMovement,
  type StockTransfer,
  type UnitType,
} from '@jogylink/shared';
import { DB, type Db } from '../db/db.module';
import { SettingsService } from '../settings/settings.service';
import type {
  BatchStockFilter,
  BatchStockRow,
  BatchStockSource,
} from '../expiry/batch-stock.source';
import type { ReturnQuarantineStockPort } from '../returns/returns.ports';
import type { StockReceiptPort, WebOrderStockReservationPort } from './stock.ports';

type MovementRow = typeof stockMovements.$inferSelect;
type ReservationRow = typeof stockReservations.$inferSelect;
type ReturnStockInput = {
  productId: string;
  batchId: string | null;
  returnUnit: UnitType;
  qtyReturned: number;
  isPartial: boolean;
};

const receiptKey = (batchId: string) => `goods-received:${batchId}`;
const MAX_STOCK_QUANTITY = 2_147_483_647;

@Injectable()
export class StockService
  implements
    BatchStockSource,
    StockReceiptPort,
    ReturnQuarantineStockPort,
    WebOrderStockReservationPort
{
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(SettingsService) private readonly settings: SettingsService,
  ) {}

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

    const reservations = await this.activeReservationTotals(
      rows.map((row) => row.batchId),
      this.db,
    );
    return rows.map((row) => ({
      ...row,
      available:
        row.location === 'STORE'
          ? Math.max(0, row.quantity - (reservations.get(row.batchId) ?? 0))
          : row.quantity,
    }));
  }

  async getLocationSplit(): Promise<StockLocationSplitResponse> {
    const rows = await this.db
      .select({
        location: stockBalances.location,
        quantity: stockBalances.quantity,
      })
      .from(stockBalances)
      .innerJoin(batches, eq(stockBalances.batchId, batches.id))
      .where(
        and(
          inArray(stockBalances.location, [...SELLABLE_LOCATIONS]),
          eq(batches.held, false),
          gt(stockBalances.quantity, 0),
        ),
      );

    let storeUnits = 0;
    let lorryUnits = 0;
    for (const row of rows) {
      if (row.location === 'STORE') storeUnits += row.quantity;
      if (row.location === 'LORRY') lorryUnits += row.quantity;
    }

    return { storeUnits, lorryUnits, totalUnits: storeUnits + lorryUnits };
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

    const reservations = await this.activeReservationTotals(
      rows.map((row) => row.batchId),
      this.db,
    );
    return rows.map((row) => ({
      ...row,
      available:
        row.location === 'STORE'
          ? Math.max(0, row.onHand - (reservations.get(row.batchId) ?? 0))
          : row.onHand,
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

  async reserve(
    tx: Db,
    orderId: string,
    lines: readonly { productId: string; quantity: number }[],
  ): Promise<void> {
    await this.lockWebOrder(tx, orderId);
    const requested = this.normalizeOrderLines(lines);
    await this.assertOrderLinesMatch(orderId, requested, tx);

    const existing = await tx
      .select()
      .from(stockReservations)
      .where(eq(stockReservations.webOrderId, orderId))
      .orderBy(asc(stockReservations.batchId))
      .for('update');
    if (existing.length) {
      this.assertReservationMatchesOrder(existing, requested);
      return;
    }

    const productIds = requested.map((line) => line.productId);
    const fefoContext = await this.webFefoContext(productIds, tx);
    const candidates = await tx
      .select({
        batchId: batches.id,
        batchCode: batches.batchCode,
        productId: batches.productId,
        expiryDate: batches.expiryDate,
        location: stockBalances.location,
        onHand: stockBalances.quantity,
        held: batches.held,
      })
      .from(stockBalances)
      .innerJoin(batches, eq(stockBalances.batchId, batches.id))
      .where(and(inArray(stockBalances.productId, productIds), eq(stockBalances.location, 'STORE')))
      .orderBy(asc(stockBalances.batchId))
      .for('update');

    const reservedByBatch = await this.activeReservationTotals(
      candidates.map((row) => row.batchId),
      tx,
    );
    const allocations: Array<{ batchId: string; productId: string; quantity: number }> = [];
    for (const line of requested) {
      const result = pickFefo(
        candidates
          .filter((row) => row.productId === line.productId)
          .map((row) => ({
            batchId: row.batchId,
            batchCode: row.batchCode,
            productId: row.productId,
            expiryDate: row.expiryDate,
            location: row.location,
            available: Math.max(0, row.onHand - (reservedByBatch.get(row.batchId) ?? 0)),
            held: row.held,
          })),
        { productId: line.productId, qty: line.quantity, channel: 'web' },
        fefoContext,
      );
      if (result.shortfall > 0) {
        const available = line.quantity - result.shortfall;
        throw new ConflictException(
          available > 0
            ? `Only ${available} eligible unit${available === 1 ? '' : 's'} left for this product`
            : 'This product is out of eligible stock',
        );
      }
      allocations.push(
        ...result.allocations.map((allocation) => ({
          batchId: allocation.batchId,
          productId: line.productId,
          quantity: allocation.qty,
        })),
      );
    }

    await tx.insert(stockReservations).values(
      allocations.map((allocation) => ({
        webOrderId: orderId,
        productId: allocation.productId,
        batchId: allocation.batchId,
        quantity: allocation.quantity,
      })),
    );
  }

  async release(tx: Db, orderId: string): Promise<void> {
    await this.lockWebOrder(tx, orderId);
    const rows = await this.lockOrderReservations(tx, orderId);
    if (rows.length === 0 || rows.every((row) => row.status === 'released')) return;
    if (rows.some((row) => row.status !== 'active')) {
      throw new ConflictException('Committed web-order stock cannot be released');
    }
    await tx
      .update(stockReservations)
      .set({ status: 'released', updatedAt: new Date() })
      .where(eq(stockReservations.webOrderId, orderId));
  }

  async commit(tx: Db, orderId: string): Promise<void> {
    await this.lockWebOrder(tx, orderId);
    const reservations = await this.lockOrderReservations(tx, orderId);
    if (reservations.length === 0) {
      throw new ConflictException('This web order has no stock reservation to commit');
    }
    if (reservations.every((row) => row.status === 'committed')) return;
    if (reservations.some((row) => row.status !== 'active')) {
      throw new ConflictException('Released web-order stock cannot be committed');
    }

    const balances = await tx
      .select()
      .from(stockBalances)
      .where(
        and(
          inArray(
            stockBalances.batchId,
            reservations.map((row) => row.batchId),
          ),
          eq(stockBalances.location, 'STORE'),
        ),
      )
      .orderBy(asc(stockBalances.batchId))
      .for('update');
    const balanceByBatch = new Map(balances.map((row) => [row.batchId, row]));

    for (const reservation of reservations) {
      const balance = balanceByBatch.get(reservation.batchId);
      if (!balance || balance.quantity < reservation.quantity) {
        throw new ConflictException('Reserved stock is no longer available for courier handoff');
      }

      const idempotencyKey = `web-order:${orderId}:${reservation.batchId}`;
      const existing = await this.findMovement(idempotencyKey, tx);
      if (existing) {
        this.assertSameWebOrderMovement(existing, orderId, reservation);
        continue;
      }

      const [movement] = await tx
        .insert(stockMovements)
        .values({
          idempotencyKey,
          kind: 'web_order',
          productId: reservation.productId,
          batchId: reservation.batchId,
          webOrderId: orderId,
          fromLocation: 'STORE',
          toLocation: null,
          quantity: reservation.quantity,
          recordedBy: null,
        })
        .onConflictDoNothing({ target: stockMovements.idempotencyKey })
        .returning();
      if (!movement) {
        const concurrent = await this.findMovement(idempotencyKey, tx);
        if (!concurrent) throw new ConflictException('Could not commit web-order stock movement');
        this.assertSameWebOrderMovement(concurrent, orderId, reservation);
        continue;
      }

      await tx
        .update(stockBalances)
        .set({ quantity: balance.quantity - reservation.quantity, updatedAt: new Date() })
        .where(eq(stockBalances.id, balance.id));
      balance.quantity -= reservation.quantity;
    }

    await tx
      .update(stockReservations)
      .set({ status: 'committed', updatedAt: new Date() })
      .where(eq(stockReservations.webOrderId, orderId));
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
      await this.insertReturnMovement(
        `return-intake:${params.returnId}`,
        params.returnId,
        null,
        'LORRY-QUARANTINE',
        {
          productId: params.productId,
          batchId: params.batchId,
          returnUnit: params.returnUnit,
          qtyReturned: params.qtyReturned,
          isPartial: params.isPartial,
        },
        tx,
      );
      return;
    }

    const [inserted] = await tx
      .insert(stockQuarantine)
      .values({
        returnId: params.returnId,
        productId: params.productId,
        batchId: params.batchId,
        returnUnit: params.returnUnit,
        quantity: params.qtyReturned,
        isPartial: params.isPartial,
        location: 'LORRY-QUARANTINE',
      })
      .onConflictDoNothing({ target: stockQuarantine.returnId })
      .returning();
    if (!inserted) {
      const [concurrent] = await tx
        .select()
        .from(stockQuarantine)
        .where(eq(stockQuarantine.returnId, params.returnId))
        .limit(1);
      if (
        !concurrent ||
        concurrent.productId !== params.productId ||
        concurrent.batchId !== params.batchId ||
        concurrent.returnUnit !== params.returnUnit ||
        concurrent.quantity !== params.qtyReturned ||
        concurrent.isPartial !== params.isPartial
      ) {
        throw new ConflictException('This return already has different quarantine stock data');
      }
    }

    await this.insertReturnMovement(
      `return-intake:${params.returnId}`,
      params.returnId,
      null,
      'LORRY-QUARANTINE',
      params,
      tx,
    );
  }

  async moveReturnsToQuarantine(returnIds: readonly string[], tx: Db): Promise<void> {
    if (returnIds.length === 0) return;
    const rows = await tx
      .select()
      .from(stockQuarantine)
      .where(inArray(stockQuarantine.returnId, [...returnIds]))
      .orderBy(asc(stockQuarantine.returnId))
      .for('update');
    if (rows.length !== new Set(returnIds).size) {
      throw new NotFoundException('One or more returns have no quarantine stock record');
    }

    for (const row of rows) {
      if (row.location === 'DISPOSED') continue;
      if (row.location === 'QUARANTINE') {
        await this.insertReturnMovement(
          `return-to-quarantine:${row.returnId}`,
          row.returnId,
          'LORRY-QUARANTINE',
          'QUARANTINE',
          {
            productId: row.productId,
            batchId: row.batchId,
            returnUnit: row.returnUnit,
            qtyReturned: row.quantity,
            isPartial: row.isPartial,
          },
          tx,
        );
        continue;
      }
      if (row.location !== 'LORRY-QUARANTINE') {
        throw new ConflictException('Return stock is not in the lorry quarantine crate');
      }
      await this.insertReturnMovement(
        `return-to-quarantine:${row.returnId}`,
        row.returnId,
        'LORRY-QUARANTINE',
        'QUARANTINE',
        {
          productId: row.productId,
          batchId: row.batchId,
          returnUnit: row.returnUnit,
          qtyReturned: row.quantity,
          isPartial: row.isPartial,
        },
        tx,
      );
      await tx
        .update(stockQuarantine)
        .set({ location: 'QUARANTINE' })
        .where(eq(stockQuarantine.returnId, row.returnId));
    }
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

    const returnIds = [...new Set(params.returnIds)];
    const rows = await tx
      .select()
      .from(stockQuarantine)
      .where(inArray(stockQuarantine.returnId, returnIds))
      .orderBy(asc(stockQuarantine.returnId))
      .for('update');
    if (rows.length !== returnIds.length) {
      throw new NotFoundException('One or more returns have no quarantine stock record');
    }

    for (const row of rows) {
      if (row.location === 'DISPOSED') {
        if (row.claimId !== params.claimId || row.outcome !== params.outcome) {
          throw new ConflictException('Return quarantine was already resolved differently');
        }
        await this.insertReturnMovement(
          `return-claim-resolution:${params.claimId}:${row.returnId}`,
          row.returnId,
          'QUARANTINE',
          'DISPOSED',
          {
            productId: row.productId,
            batchId: row.batchId,
            returnUnit: row.returnUnit,
            qtyReturned: row.quantity,
            isPartial: row.isPartial,
          },
          tx,
        );
        continue;
      }
      if (row.location !== 'QUARANTINE') {
        throw new ConflictException('Return stock must be in QUARANTINE before claim resolution');
      }
      await this.insertReturnMovement(
        `return-claim-resolution:${params.claimId}:${row.returnId}`,
        row.returnId,
        'QUARANTINE',
        'DISPOSED',
        {
          productId: row.productId,
          batchId: row.batchId,
          returnUnit: row.returnUnit,
          qtyReturned: row.quantity,
          isPartial: row.isPartial,
        },
        tx,
      );
      await tx
        .update(stockQuarantine)
        .set({
          claimId: params.claimId,
          outcome: params.outcome,
          exitedAt: new Date(),
          location: 'DISPOSED',
        })
        .where(eq(stockQuarantine.returnId, row.returnId));
    }
  }

  private normalizeOrderLines(
    lines: readonly { productId: string; quantity: number }[],
  ): Array<{ productId: string; quantity: number }> {
    if (lines.length === 0) throw new ConflictException('A web order must contain stock lines');
    const quantities = new Map<string, number>();
    for (const line of lines) {
      if (!Number.isSafeInteger(line.quantity) || line.quantity <= 0) {
        throw new ConflictException('Web-order quantities must be positive whole stock units');
      }
      const quantity = (quantities.get(line.productId) ?? 0) + line.quantity;
      if (quantity > MAX_STOCK_QUANTITY) {
        throw new ConflictException('Web-order quantity exceeds the stock ledger limit');
      }
      quantities.set(line.productId, quantity);
    }
    return [...quantities.entries()]
      .map(([productId, quantity]) => ({ productId, quantity }))
      .sort((a, b) => a.productId.localeCompare(b.productId));
  }

  private async assertOrderLinesMatch(
    orderId: string,
    requested: readonly { productId: string; quantity: number }[],
    tx: Db,
  ): Promise<void> {
    const persisted = await tx
      .select({ productId: webOrderLines.productId, quantity: webOrderLines.quantity })
      .from(webOrderLines)
      .where(eq(webOrderLines.webOrderId, orderId));
    const actual = this.normalizeOrderLines(persisted);
    if (actual.length !== requested.length) {
      throw new ConflictException('Stock reservation lines do not match the saved web order');
    }
    for (let index = 0; index < actual.length; index += 1) {
      if (
        actual[index]!.productId !== requested[index]!.productId ||
        actual[index]!.quantity !== requested[index]!.quantity
      ) {
        throw new ConflictException('Stock reservation lines do not match the saved web order');
      }
    }
  }

  private assertReservationMatchesOrder(
    reservations: readonly ReservationRow[],
    requested: readonly { productId: string; quantity: number }[],
  ): void {
    const grouped = new Map<string, number>();
    for (const row of reservations) {
      grouped.set(row.productId, (grouped.get(row.productId) ?? 0) + row.quantity);
    }
    const actual = [...grouped.entries()]
      .map(([productId, quantity]) => ({ productId, quantity }))
      .sort((a, b) => a.productId.localeCompare(b.productId));
    if (
      actual.length !== requested.length ||
      actual.some(
        (line, index) =>
          line.productId !== requested[index]!.productId ||
          line.quantity !== requested[index]!.quantity,
      )
    ) {
      throw new ConflictException('This order already has a different stock reservation');
    }
  }

  private async lockOrderReservations(tx: Db, orderId: string): Promise<ReservationRow[]> {
    return tx
      .select()
      .from(stockReservations)
      .where(eq(stockReservations.webOrderId, orderId))
      .orderBy(asc(stockReservations.batchId))
      .for('update');
  }

  private async lockWebOrder(tx: Db, orderId: string): Promise<void> {
    const [order] = await tx
      .select({ id: webOrders.id })
      .from(webOrders)
      .where(eq(webOrders.id, orderId))
      .for('update');
    if (!order) throw new NotFoundException('Web order was not found');
  }

  private async webFefoContext(productIds: readonly string[], tx: Db): Promise<FefoContext> {
    const [greenMinDays, yellowMinDays, orangeMinDays] = await Promise.all([
      this.settings.get('expiry_green_min_days', tx),
      this.settings.get('expiry_yellow_min_days', tx),
      this.settings.get('expiry_orange_min_days', tx),
    ]);
    const globalPolicy = { greenMinDays, yellowMinDays, orangeMinDays };
    const overrides = await tx
      .select()
      .from(productStockPolicies)
      .where(inArray(productStockPolicies.productId, [...productIds]));
    const policyByProduct = new Map(overrides.map((row) => [row.productId, row]));
    const policyFor = (productId: string) => {
      try {
        return resolveExpiryPolicy(globalPolicy, policyByProduct.get(productId));
      } catch (error) {
        throw new UnprocessableEntityException(
          `Expiry thresholds for product ${productId} are invalid: ${(error as Error).message}`,
        );
      }
    };
    return {
      today: expiryToday(),
      policyFor,
      web: PLACEHOLDER_WEB_FRESHNESS_RULE,
    };
  }

  private async activeReservationTotals(
    batchIds: readonly string[],
    tx: Db,
  ): Promise<Map<string, number>> {
    const uniqueBatchIds = [...new Set(batchIds)];
    if (uniqueBatchIds.length === 0) return new Map();
    const totals = await tx
      .select({
        batchId: stockReservations.batchId,
        quantity: sql<number>`sum(${stockReservations.quantity})::int`,
      })
      .from(stockReservations)
      .where(
        and(
          inArray(stockReservations.batchId, uniqueBatchIds),
          eq(stockReservations.status, 'active'),
        ),
      )
      .groupBy(stockReservations.batchId);
    return new Map(totals.map((row) => [row.batchId, Number(row.quantity)]));
  }

  private async insertReturnMovement(
    idempotencyKey: string,
    returnId: string,
    fromLocation: 'LORRY-QUARANTINE' | 'QUARANTINE' | null,
    toLocation: 'LORRY-QUARANTINE' | 'QUARANTINE' | 'DISPOSED',
    params: ReturnStockInput,
    tx: Db,
  ): Promise<MovementRow> {
    const existing = await this.findMovement(idempotencyKey, tx);
    if (existing) {
      return this.assertSameReturnMovement(existing, returnId, fromLocation, toLocation, params);
    }
    const [inserted] = await tx
      .insert(stockMovements)
      .values({
        idempotencyKey,
        kind: 'return_quarantine',
        productId: params.productId,
        batchId: null,
        returnId,
        returnUnit: params.returnUnit,
        fromLocation,
        toLocation,
        quantity: params.qtyReturned,
        recordedBy: null,
      })
      .onConflictDoNothing({ target: stockMovements.idempotencyKey })
      .returning();
    if (inserted) return inserted;
    const concurrent = await this.findMovement(idempotencyKey, tx);
    if (!concurrent) throw new ConflictException('Could not record return stock movement');
    return this.assertSameReturnMovement(concurrent, returnId, fromLocation, toLocation, params);
  }

  private assertSameReturnMovement(
    row: MovementRow,
    returnId: string,
    fromLocation: 'LORRY-QUARANTINE' | 'QUARANTINE' | null,
    toLocation: 'LORRY-QUARANTINE' | 'QUARANTINE' | 'DISPOSED',
    params: ReturnStockInput,
  ): MovementRow {
    if (
      row.kind !== 'return_quarantine' ||
      row.returnId !== returnId ||
      row.productId !== params.productId ||
      row.batchId !== null ||
      row.returnUnit !== params.returnUnit ||
      row.fromLocation !== fromLocation ||
      row.toLocation !== toLocation ||
      row.quantity !== params.qtyReturned
    ) {
      throw new ConflictException('This return movement key was already used differently');
    }
    return row;
  }

  private assertSameWebOrderMovement(
    row: MovementRow,
    orderId: string,
    reservation: ReservationRow,
  ): void {
    if (
      row.kind !== 'web_order' ||
      row.webOrderId !== orderId ||
      row.batchId !== reservation.batchId ||
      row.productId !== reservation.productId ||
      row.fromLocation !== 'STORE' ||
      row.toLocation !== null ||
      row.quantity !== reservation.quantity
    ) {
      throw new ConflictException('This web-order movement key was already used differently');
    }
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
      webOrderId: row.webOrderId,
      returnId: row.returnId,
      returnUnit: row.returnUnit,
      fromLocation: row.fromLocation,
      toLocation: row.toLocation,
      quantity: row.quantity,
      recordedBy: row.recordedBy,
      createdAt: row.createdAt,
    };
  }
}
