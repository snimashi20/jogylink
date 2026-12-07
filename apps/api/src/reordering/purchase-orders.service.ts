import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { and, count, desc, eq, inArray, like, type SQL } from 'drizzle-orm';
import {
  products,
  purchaseOrderLines,
  purchaseOrderReceipts,
  purchaseOrders,
  stockAlerts,
  batches,
} from '@jogylink/db';
import {
  actualLeadTimeDays,
  applyReceipt,
  canMovePo,
  formatPoNumber,
  fromCents,
  PO_INBOUND_STATUSES,
  statusAfterCall,
  toCents,
  type CancelPurchaseOrder,
  type CreatePurchaseOrder,
  type LogPurchaseOrderCall,
  type PoStatus,
  type PurchaseOrderListQuery,
  type PurchaseOrderListResponse,
  type PurchaseOrderResponse,
  type ReceiptResult,
  type ReceivePurchaseOrder,
} from '@jogylink/shared';
import { isUniqueViolation } from '../common/db-errors';
import { DB, type Db } from '../db/db.module';
import { ExpiryClock, ExpiryPolicyService } from '../expiry/expiry-policy.service';
import { SUPPLIER_SOURCE, type SupplierSource } from './supplier.source';

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];
type Client = Db | Tx;
type PoRow = typeof purchaseOrders.$inferSelect;
type PoLineRow = typeof purchaseOrderLines.$inferSelect;

/** Rupees (wire) → NUMERIC(12,2) string (database), through integer cents. */
const toNumeric = (rupees: number): string => (toCents(rupees) / 100).toFixed(2);
/** NUMERIC(12,2) string → rupees, through integer cents. */
const fromNumeric = (value: string | null): number | null =>
  value === null ? null : fromCents(toCents(Number(value)));

const PO_NUMBER_ATTEMPTS = 3;

/**
 * M3 — purchase orders (Revised Solution Design V2 §7: detect → check → decide → CALL → receive →
 * close).
 *
 *   create     a draft, usually from a reorder alert
 *   call-log   the mandatory phone call: agreed / partly available → confirmed; cannot supply →
 *              cancelled, and the reorder alert stays OPEN so another supplier is tried
 *   receipts   each delivery from M2's A3 Goods Received screen; over-receipts are flagged, the
 *              actual lead time is returned for M2's supplier performance
 *   cancel     with a reason, before anything has arrived
 *   close      finished: posted after full receipt, or short-closed after a partial delivery
 *
 * Every status change goes through `canMovePo`. Nothing is ever deleted. Each change runs in one
 * transaction with the PO row locked, so two screens cannot move the same PO at once.
 */
@Injectable()
export class PurchaseOrdersService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(SUPPLIER_SOURCE) private readonly suppliers: SupplierSource,
    @Inject(ExpiryPolicyService) private readonly policy: ExpiryPolicyService,
    @Inject(ExpiryClock) private readonly clock: ExpiryClock,
  ) {}

  // -------------------------------------------------------------------------------------------
  // Reads
  // -------------------------------------------------------------------------------------------

  async list(query: PurchaseOrderListQuery): Promise<PurchaseOrderListResponse> {
    const filters: SQL[] = [];
    if (query.status) filters.push(eq(purchaseOrders.status, query.status));
    if (query.supplierId) filters.push(eq(purchaseOrders.supplierId, query.supplierId));
    const where = filters.length ? and(...filters) : undefined;

    const [[counted], rows] = await Promise.all([
      this.db.select({ total: count() }).from(purchaseOrders).where(where),
      this.db
        .select()
        .from(purchaseOrders)
        .where(where)
        .orderBy(desc(purchaseOrders.createdAt), desc(purchaseOrders.poNumber))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    return {
      items: await this.toResponses(this.db, rows),
      page: query.page,
      pageSize: query.pageSize,
      total: Number(counted?.total ?? 0),
    };
  }

  async get(id: string): Promise<PurchaseOrderResponse> {
    const [row] = await this.db.select().from(purchaseOrders).where(eq(purchaseOrders.id, id));
    if (!row) throw new NotFoundException('Purchase order not found');
    const [response] = await this.toResponses(this.db, [row]);
    return response!;
  }

  // -------------------------------------------------------------------------------------------
  // Create
  // -------------------------------------------------------------------------------------------

  async create(body: CreatePurchaseOrder, userId: string): Promise<PurchaseOrderResponse> {
    const supplier = (await this.suppliers.suppliers([body.supplierId])).get(body.supplierId);
    if (!supplier) throw new UnprocessableEntityException('Unknown supplier');
    if (!supplier.isActive) {
      throw new UnprocessableEntityException(
        `${supplier.name} is switched off. Choose another supplier.`,
      );
    }

    const productIds = body.lines.map((l) => l.productId);
    const found = await this.db
      .select({ id: products.id, active: products.active })
      .from(products)
      .where(inArray(products.id, productIds));
    const missing = productIds.filter((id) => !found.some((p) => p.id === id && p.active));
    if (missing.length) {
      throw new UnprocessableEntityException(
        `These products do not exist or are switched off: ${missing.join(', ')}`,
      );
    }

    for (let attempt = 1; ; attempt++) {
      try {
        const id = await this.db.transaction(async (tx) => {
          if (body.alertId) await this.checkAlert(tx, body.alertId, productIds);
          const [po] = await tx
            .insert(purchaseOrders)
            .values({
              poNumber: await this.nextPoNumber(tx),
              supplierId: body.supplierId,
              alertId: body.alertId ?? null,
              createdBy: userId,
              createdAt: this.clock.now(),
              updatedAt: this.clock.now(),
            })
            .returning({ id: purchaseOrders.id });
          await tx.insert(purchaseOrderLines).values(
            body.lines.map((l) => ({
              poId: po!.id,
              productId: l.productId,
              orderedQty: l.orderedQty,
              agreedUnitPrice: l.agreedUnitPrice == null ? null : toNumeric(l.agreedUnitPrice),
            })),
          );
          return po!.id;
        });
        return this.get(id);
      } catch (err) {
        // Two POs created at the same moment can draw the same number; draw again.
        if (isUniqueViolation(err) && attempt < PO_NUMBER_ATTEMPTS) continue;
        throw err;
      }
    }
  }

  /** A PO answers an OPEN reorder alert for one of its products. */
  private async checkAlert(tx: Tx, alertId: string, productIds: readonly string[]) {
    const [alert] = await tx.select().from(stockAlerts).where(eq(stockAlerts.id, alertId));
    if (!alert) throw new UnprocessableEntityException('Unknown alert');
    if (alert.type !== 'reorder') {
      throw new UnprocessableEntityException('A purchase order can only answer a reorder alert');
    }
    if (alert.status !== 'open') {
      throw new ConflictException(`This reorder alert is already ${alert.status}`);
    }
    if (!productIds.includes(alert.productId)) {
      throw new UnprocessableEntityException("The purchase order must include the alert's product");
    }
  }

  /** The next PO-YYYY-NNNNN for the current Colombo year. */
  private async nextPoNumber(tx: Tx): Promise<string> {
    const year = Number(this.policy.today().slice(0, 4));
    const prefix = `PO-${year}-`;
    const [last] = await tx
      .select({ poNumber: purchaseOrders.poNumber })
      .from(purchaseOrders)
      .where(like(purchaseOrders.poNumber, `${prefix}%`))
      .orderBy(desc(purchaseOrders.poNumber))
      .limit(1);
    const sequence = last ? Number(last.poNumber.slice(prefix.length)) + 1 : 1;
    return formatPoNumber(year, sequence);
  }

  // -------------------------------------------------------------------------------------------
  // The phone call
  // -------------------------------------------------------------------------------------------

  async logCall(
    id: string,
    body: LogPurchaseOrderCall,
    userId: string,
  ): Promise<PurchaseOrderResponse> {
    const now = this.clock.now();
    const today = this.policy.today();
    const next = statusAfterCall(body.outcome);
    // Read before the transaction: the supplier port has its own connection. A PO never changes
    // supplier, so this cannot go stale against the locked row.
    const supplier = await this.supplierOfPo(id);

    await this.db.transaction(async (tx) => {
      const po = await this.lockPo(tx, id);
      this.assertMove(po.status, next, 'log a call on');
      // "Cannot supply" stays allowed, so a switched-off supplier's draft can still be cancelled.
      if (next === 'confirmed' && supplier && !supplier.isActive) {
        throw new UnprocessableEntityException(
          `${supplier.name} is switched off. This order cannot be confirmed.`,
        );
      }
      if (body.outcome !== 'cannot_supply' && body.expectedDate && body.expectedDate < today) {
        throw new UnprocessableEntityException('The expected delivery date is in the past');
      }
      const lines = await this.linesOf(tx, id);

      if (body.outcome === 'cannot_supply') {
        await tx
          .update(purchaseOrderLines)
          .set({ status: 'cancelled' })
          .where(eq(purchaseOrderLines.poId, id));
      } else {
        const changes = new Map((body.lines ?? []).map((l) => [l.poLineId, l]));
        for (const lineId of changes.keys()) {
          if (!lines.some((l) => l.id === lineId)) {
            throw new UnprocessableEntityException(`Line ${lineId} is not on this purchase order`);
          }
        }
        const unpriced = lines.filter((l) => !changes.has(l.id) && l.agreedUnitPrice === null);
        if (unpriced.length) {
          throw new UnprocessableEntityException(
            'Enter the unit price agreed on the call for every item',
          );
        }
        for (const change of changes.values()) {
          await tx
            .update(purchaseOrderLines)
            .set({
              orderedQty: change.orderedQty,
              agreedUnitPrice: toNumeric(change.agreedUnitPrice),
            })
            .where(eq(purchaseOrderLines.id, change.poLineId));
        }
      }

      await tx
        .update(purchaseOrders)
        .set({
          status: next,
          callLoggedAt: now,
          callOutcome: body.outcome,
          callNotes: body.notes ?? null,
          agreedTerms: body.agreedTerms ?? null,
          expectedDate: body.outcome === 'cannot_supply' ? null : (body.expectedDate ?? null),
          cancelledReason: body.outcome === 'cannot_supply' ? 'Supplier cannot supply' : null,
          updatedAt: now,
        })
        .where(eq(purchaseOrders.id, id));

      // The order is placed: the reorder alert it answers is actioned. After `cannot_supply` the
      // alert is left open on purpose, so the owner tries another supplier.
      if (next === 'confirmed' && po.alertId) {
        await tx
          .update(stockAlerts)
          .set({
            status: 'actioned',
            outcome: 'po_created',
            poId: id,
            actionedAt: now,
            actionedBy: userId,
          })
          .where(and(eq(stockAlerts.id, po.alertId), eq(stockAlerts.status, 'open')));
      }
    });
    return this.get(id);
  }

  /** The supplier a PO was raised to; undefined when there is no such PO. */
  private async supplierOfPo(id: string) {
    const [po] = await this.db
      .select({ supplierId: purchaseOrders.supplierId })
      .from(purchaseOrders)
      .where(eq(purchaseOrders.id, id));
    if (!po) return undefined;
    return (await this.suppliers.suppliers([po.supplierId])).get(po.supplierId);
  }

  // -------------------------------------------------------------------------------------------
  // Receiving goods
  // -------------------------------------------------------------------------------------------

  /** Each delivered batch must exist and hold the product of the line it is received against. */
  private async checkBatches(tx: Tx, rows: ReadonlyArray<{ batchId: string; productId: string }>) {
    const found = await tx
      .select({ id: batches.id, productId: batches.productId })
      .from(batches)
      .where(
        inArray(
          batches.id,
          rows.map((r) => r.batchId),
        ),
      );
    const productOf = new Map(found.map((b) => [b.id, b.productId]));
    for (const r of rows) {
      const productId = productOf.get(r.batchId);
      if (!productId) throw new UnprocessableEntityException(`Unknown batch ${r.batchId}`);
      if (productId !== r.productId) {
        throw new UnprocessableEntityException(
          `Batch ${r.batchId} is for a different product than that order line`,
        );
      }
    }
  }

  /**
   * One delivery, as reported by M2's A3 Goods Received screen. Each (line, batch) is recorded
   * once: a retried request with the same quantities changes nothing and gets the same answer,
   * while the same batch with a DIFFERENT quantity is refused as a conflict. A new row must name
   * a batch M2 has recorded for that line's product.
   */
  async receive(id: string, body: ReceivePurchaseOrder, userId: string): Promise<ReceiptResult> {
    const now = this.clock.now();

    const outcome = await this.db.transaction(async (tx) => {
      const po = await this.lockPo(tx, id);
      const lines = await this.linesOf(tx, id);
      const lineById = new Map(lines.map((l) => [l.id, l]));
      for (const r of body.lines) {
        if (!lineById.has(r.poLineId)) {
          throw new UnprocessableEntityException(
            `Line ${r.poLineId} is not on this purchase order`,
          );
        }
      }

      const recorded = await tx
        .select()
        .from(purchaseOrderReceipts)
        .where(
          inArray(
            purchaseOrderReceipts.poLineId,
            body.lines.map((l) => l.poLineId),
          ),
        );
      const recordedKey = new Map(recorded.map((r) => [`${r.poLineId}:${r.batchId}`, r]));
      const fresh = body.lines.filter((r) => {
        const earlier = recordedKey.get(`${r.poLineId}:${r.batchId}`);
        if (!earlier) return true;
        if (earlier.qty !== r.receivedQty) {
          throw new ConflictException(
            `Batch ${r.batchId} was already received against this line as ${earlier.qty} units`,
          );
        }
        return false;
      });

      if (fresh.length === 0) {
        // A replay of a delivery already recorded: same answer, nothing written.
        const lastAt = recorded
          .filter((r) =>
            body.lines.some((l) => l.poLineId === r.poLineId && l.batchId === r.batchId),
          )
          .reduce((latest, r) => (r.receivedAt > latest ? r.receivedAt : latest), new Date(0));
        return { po, overReceipts: [], receivedAt: lastAt };
      }

      for (const r of fresh) {
        if (lineById.get(r.poLineId)!.status === 'cancelled') {
          throw new ConflictException(`Line ${r.poLineId} was cancelled`);
        }
      }
      if (!PO_INBOUND_STATUSES.includes(po.status)) {
        throw new ConflictException(
          po.status === 'draft'
            ? 'Log the call with the supplier before receiving goods'
            : `Cannot receive goods on a purchase order that is ${po.status.replace('_', ' ')}`,
        );
      }

      await this.checkBatches(
        tx,
        fresh.map((r) => ({ batchId: r.batchId, productId: lineById.get(r.poLineId)!.productId })),
      );

      const applied = applyReceipt({ status: po.status, lines }, { lines: fresh });
      this.assertMove(po.status, applied.status, 'receive goods on');

      // Split the over-receipt across this delivery's rows in order, so each receipt row keeps
      // its own part and the rows add up to the line's total.
      const running = new Map(lines.map((l) => [l.id, l.receivedQty]));
      const receiptRows = fresh.map((r) => {
        const line = lineById.get(r.poLineId)!;
        const before = running.get(r.poLineId)!;
        const after = before + r.receivedQty;
        running.set(r.poLineId, after);
        const over = Math.max(0, after - line.orderedQty) - Math.max(0, before - line.orderedQty);
        return {
          poLineId: r.poLineId,
          batchId: r.batchId,
          qty: r.receivedQty,
          overReceivedQty: over,
          receivedAt: now,
          recordedBy: userId,
        };
      });
      await tx.insert(purchaseOrderReceipts).values(receiptRows);

      for (const line of applied.lines) {
        const before = lineById.get(line.id)!;
        if (line.receivedQty === before.receivedQty) continue;
        await tx
          .update(purchaseOrderLines)
          .set({ receivedQty: line.receivedQty, status: line.status })
          .where(eq(purchaseOrderLines.id, line.id));
      }
      await tx
        .update(purchaseOrders)
        .set({ status: applied.status, updatedAt: now })
        .where(eq(purchaseOrders.id, id));

      return { po, overReceipts: applied.overReceipts, receivedAt: now };
    });

    return {
      purchaseOrder: await this.get(id),
      overReceipts: outcome.overReceipts,
      actualLeadTimeDays: outcome.po.callLoggedAt
        ? actualLeadTimeDays(outcome.po.callLoggedAt, outcome.receivedAt)
        : null,
    };
  }

  // -------------------------------------------------------------------------------------------
  // Cancel and close
  // -------------------------------------------------------------------------------------------

  /** Cancelled with a reason, before anything has arrived. The lines are cancelled with it. */
  async cancel(id: string, body: CancelPurchaseOrder): Promise<PurchaseOrderResponse> {
    const now = this.clock.now();
    await this.db.transaction(async (tx) => {
      const po = await this.lockPo(tx, id);
      this.assertMove(po.status, 'cancelled', 'cancel');
      await tx
        .update(purchaseOrderLines)
        .set({ status: 'cancelled' })
        .where(eq(purchaseOrderLines.poId, id));
      await tx
        .update(purchaseOrders)
        .set({ status: 'cancelled', cancelledReason: body.reason, updatedAt: now })
        .where(eq(purchaseOrders.id, id));
    });
    return this.get(id);
  }

  /**
   * Finished: posted after everything arrived, or short-closed after a partial delivery. Whatever
   * was not delivered stops counting as inbound stock, so the reorder check can raise it again.
   */
  async close(id: string): Promise<PurchaseOrderResponse> {
    const now = this.clock.now();
    await this.db.transaction(async (tx) => {
      const po = await this.lockPo(tx, id);
      this.assertMove(po.status, 'closed', 'close');
      await tx
        .update(purchaseOrders)
        .set({ status: 'closed', updatedAt: now })
        .where(eq(purchaseOrders.id, id));
    });
    return this.get(id);
  }

  // -------------------------------------------------------------------------------------------
  // Helpers
  // -------------------------------------------------------------------------------------------

  private async lockPo(tx: Tx, id: string): Promise<PoRow> {
    const [po] = await tx
      .select()
      .from(purchaseOrders)
      .where(eq(purchaseOrders.id, id))
      .for('update');
    if (!po) throw new NotFoundException('Purchase order not found');
    return po;
  }

  private linesOf(client: Client, poId: string): Promise<PoLineRow[]> {
    return client
      .select()
      .from(purchaseOrderLines)
      .where(eq(purchaseOrderLines.poId, poId))
      .orderBy(purchaseOrderLines.id);
  }

  private assertMove(from: PoStatus, to: PoStatus, action: string): void {
    if (!canMovePo(from, to)) {
      throw new ConflictException(
        `Cannot ${action} a purchase order that is ${from.replace('_', ' ')}`,
      );
    }
  }

  private async toResponses(client: Client, rows: PoRow[]): Promise<PurchaseOrderResponse[]> {
    if (rows.length === 0) return [];
    const ids = rows.map((r) => r.id);
    const [lineRows, supplierById] = await Promise.all([
      client
        .select({ line: purchaseOrderLines, productName: products.name })
        .from(purchaseOrderLines)
        .innerJoin(products, eq(products.id, purchaseOrderLines.productId))
        .where(inArray(purchaseOrderLines.poId, ids))
        .orderBy(products.name, purchaseOrderLines.id),
      this.suppliers.suppliers([...new Set(rows.map((r) => r.supplierId))]),
    ]);
    const overByLine = await this.overReceivedByLine(
      client,
      lineRows.map((l) => l.line.id),
    );
    const today = this.policy.today();

    return rows.map((po) => {
      const lines = lineRows.filter((l) => l.line.poId === po.id);
      const awaiting = PO_INBOUND_STATUSES.includes(po.status);
      return {
        id: po.id,
        poNumber: po.poNumber,
        supplierId: po.supplierId,
        supplierName: supplierById.get(po.supplierId)?.name ?? 'Unknown supplier',
        status: po.status,
        alertId: po.alertId,
        callLoggedAt: po.callLoggedAt,
        callOutcome: po.callOutcome,
        callNotes: po.callNotes,
        agreedTerms: po.agreedTerms,
        expectedDate: po.expectedDate,
        overdue: awaiting && po.expectedDate !== null && po.expectedDate < today,
        cancelledReason: po.cancelledReason,
        createdAt: po.createdAt,
        updatedAt: po.updatedAt,
        lines: lines.map(({ line, productName }) => ({
          id: line.id,
          productId: line.productId,
          productName,
          orderedQty: line.orderedQty,
          receivedQty: line.receivedQty,
          overReceivedQty: overByLine.get(line.id) ?? 0,
          agreedUnitPrice: fromNumeric(line.agreedUnitPrice),
          status: line.status,
        })),
      };
    });
  }

  private async overReceivedByLine(
    client: Client,
    lineIds: readonly string[],
  ): Promise<Map<string, number>> {
    if (lineIds.length === 0) return new Map();
    const receipts = await client
      .select({
        poLineId: purchaseOrderReceipts.poLineId,
        over: purchaseOrderReceipts.overReceivedQty,
      })
      .from(purchaseOrderReceipts)
      .where(inArray(purchaseOrderReceipts.poLineId, [...lineIds]));
    const totals = new Map<string, number>();
    for (const r of receipts) totals.set(r.poLineId, (totals.get(r.poLineId) ?? 0) + r.over);
    return totals;
  }
}
