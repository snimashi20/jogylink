import { Inject, Injectable } from '@nestjs/common';
import { and, eq, gte, inArray, lt, min, ne, sql } from 'drizzle-orm';
import {
  productStockPolicies,
  products,
  purchaseOrderLines,
  purchaseOrders,
  saleLines,
  sales,
  webOrderLines,
  webOrders,
} from '@jogylink/db';
import {
  businessDay,
  calculateReorder,
  classify,
  PLACEHOLDER_REORDER_DEFAULTS,
  PO_INBOUND_STATUSES,
  preferredSupplier,
  SELLABLE_LOCATIONS,
  type ReorderLine,
  type ReorderListResponse,
  type ReorderSupplierGroup,
  type ReorderUnplanned,
} from '@jogylink/shared';
import { DB, type Db } from '../db/db.module';
import { BATCH_STOCK_SOURCE, type BatchStockSource } from '../expiry/batch-stock.source';
import { ExpiryPolicyService } from '../expiry/expiry-policy.service';
import { SUPPLIER_SOURCE, type SupplierSource } from './supplier.source';

const DAY_MS = 86_400_000;

/** The reorder check before grouping: what `list` shows and what the alert engine raises. */
export type ReorderCheck = Omit<ReorderListResponse, 'groups'> & { lines: ReorderLine[] };

/** `YYYY-MM-DD` moved by whole days. */
function shiftDay(day: string, days: number): string {
  return new Date(Date.parse(`${day}T00:00:00.000Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

/** Whole days from one `YYYY-MM-DD` to another. */
function daysFromTo(from: string, to: string): number {
  return Math.round(
    (Date.parse(`${to}T00:00:00.000Z`) - Date.parse(`${from}T00:00:00.000Z`)) / DAY_MS,
  );
}

/** The instant a Colombo calendar day starts. Sri Lanka has no daylight saving: always +05:30. */
function colomboMidnight(day: string): Date {
  return new Date(`${day}T00:00:00.000+05:30`);
}

function sumBy(rows: Array<{ productId: string; units: number | string | null }>) {
  return new Map(rows.map((r) => [r.productId, Number(r.units ?? 0)]));
}

/**
 * M3 — the reorder check (Revised Solution Design V2 §7) behind the reorder screen.
 *
 * For every active product it gathers the inputs of the pure `calculateReorder` — eligible stock,
 * confirmed inbound, commitments, sales over both channels, the owner's policy and the supplier
 * options — and groups the products that need reordering by their preferred supplier, so the
 * owner makes one call per supplier. Nothing is stored here; reorder alerts are raised from the
 * same numbers by the alert job.
 *
 * The sales window is the last `windowDays` COMPLETE Colombo days (today is still running and
 * would understate demand).
 */
@Injectable()
export class ReorderService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(BATCH_STOCK_SOURCE) private readonly stock: BatchStockSource,
    @Inject(SUPPLIER_SOURCE) private readonly suppliers: SupplierSource,
    @Inject(ExpiryPolicyService) private readonly policy: ExpiryPolicyService,
  ) {}

  /** The reorder screen: every active product, grouped by preferred supplier. */
  async list(): Promise<ReorderListResponse> {
    const { lines, ...rest } = await this.check();
    return { ...rest, groups: groupBySupplier(lines) };
  }

  /**
   * The reorder check itself: a line for each product at or below its reorder point, and the
   * products that could not be checked. Limited to `productIds` when given (switched-off products
   * are never checked). The alert engine raises its reorder alerts from these lines.
   */
  async check(productIds?: readonly string[]): Promise<ReorderCheck> {
    const today = this.policy.today();
    // TODO(M1): contract needed — read these from settings once M1 adds them.
    const { salesWindowDays: windowDays, coverDays, minHistoryDays } = PLACEHOLDER_REORDER_DEFAULTS;
    const windowStart = colomboMidnight(shiftDay(today, -windowDays));
    const windowEnd = colomboMidnight(today);

    const productRows = await this.db
      .select({
        id: products.id,
        name: products.name,
        reorderLevel: productStockPolicies.reorderLevel,
        safetyStock: productStockPolicies.safetyStock,
      })
      .from(products)
      .leftJoin(productStockPolicies, eq(productStockPolicies.productId, products.id))
      .where(
        productIds
          ? and(eq(products.active, true), inArray(products.id, [...productIds]))
          : eq(products.active, true),
      );
    const ids = productRows.map((p) => p.id);
    if (ids.length === 0) {
      return { today, windowDays, daysOfHistory: 0, lines: [], unplanned: [] };
    }

    const [posUnits, webUnits, daysOfHistory, inbound, stock, options] = await Promise.all([
      this.posUnits(windowStart, windowEnd),
      this.webUnits(windowStart, windowEnd),
      this.daysOfHistory(today, windowDays),
      this.confirmedInbound(ids),
      this.stockPosition(ids, today),
      this.suppliers.productOptions(ids),
    ]);

    const lines: ReorderLine[] = [];
    const unplanned: ReorderUnplanned[] = [];
    for (const p of productRows) {
      const productOptions = options
        .filter((o) => o.productId === p.id)
        .map(({ productId: _productId, ...option }) => option);
      const held = stock.get(p.id) ?? { onHand: 0, commitments: 0 };
      const line = calculateReorder({
        productId: p.id,
        productName: p.name,
        eligibleOnHand: held.onHand,
        confirmedInbound: inbound.get(p.id) ?? 0,
        commitments: held.commitments,
        sales: {
          posUnits: posUnits.get(p.id) ?? 0,
          webUnits: webUnits.get(p.id) ?? 0,
          windowDays,
          daysOfHistory,
        },
        minHistoryDays,
        manualReorderLevel: p.reorderLevel ?? null,
        safetyStock: p.safetyStock ?? 0,
        coverDays,
        suppliers: productOptions,
      });
      if (line) {
        lines.push(line);
      } else if (p.reorderLevel === null) {
        if (daysOfHistory < minHistoryDays) {
          unplanned.push({ productId: p.id, productName: p.name, reason: 'insufficient_history' });
        } else if (!preferredSupplier(productOptions)) {
          unplanned.push({ productId: p.id, productName: p.name, reason: 'no_preferred_supplier' });
        }
      }
    }

    return {
      today,
      windowDays,
      daysOfHistory,
      lines,
      unplanned: unplanned.sort(
        (a, b) =>
          a.productName.localeCompare(b.productName) || a.productId.localeCompare(b.productId),
      ),
    };
  }

  /** Units sold on the POS in the window: completed sales only (reversed sales never happened). */
  private async posUnits(from: Date, to: Date): Promise<Map<string, number>> {
    const rows = await this.db
      .select({ productId: saleLines.productId, units: sql<string>`sum(${saleLines.qty})` })
      .from(saleLines)
      .innerJoin(sales, eq(sales.id, saleLines.saleId))
      .where(and(eq(sales.status, 'completed'), gte(sales.soldAt, from), lt(sales.soldAt, to)))
      .groupBy(saleLines.productId);
    return sumBy(rows);
  }

  /** Units ordered on the website in the window: every order that was not cancelled. */
  private async webUnits(from: Date, to: Date): Promise<Map<string, number>> {
    const rows = await this.db
      .select({
        productId: webOrderLines.productId,
        units: sql<string>`sum(${webOrderLines.quantity})`,
      })
      .from(webOrderLines)
      .innerJoin(webOrders, eq(webOrders.id, webOrderLines.webOrderId))
      .where(
        and(
          ne(webOrders.status, 'cancelled'),
          gte(webOrders.createdAt, from),
          lt(webOrders.createdAt, to),
        ),
      )
      .groupBy(webOrderLines.productId);
    return sumBy(rows);
  }

  /**
   * Complete days of the window the business has records for: from the day of its first sale or
   * website order up to (not including) today, capped at the window.
   */
  private async daysOfHistory(today: string, windowDays: number): Promise<number> {
    const [[firstSale], [firstOrder]] = await Promise.all([
      this.db.select({ at: min(sales.soldAt) }).from(sales),
      this.db.select({ at: min(webOrders.createdAt) }).from(webOrders),
    ]);
    const firsts = [firstSale?.at, firstOrder?.at]
      .filter((d): d is Date => d != null)
      .map((d) => new Date(d));
    if (firsts.length === 0) return 0;
    const first = new Date(Math.min(...firsts.map((d) => d.getTime())));
    return Math.min(windowDays, Math.max(0, daysFromTo(businessDay(first), today)));
  }

  /** Ordered but not yet received, on POs whose call was logged and that still await goods. */
  async confirmedInbound(productIds: readonly string[]): Promise<Map<string, number>> {
    const rows = await this.db
      .select({
        productId: purchaseOrderLines.productId,
        units: sql<string>`sum(greatest(${purchaseOrderLines.orderedQty} - ${purchaseOrderLines.receivedQty}, 0))`,
      })
      .from(purchaseOrderLines)
      .innerJoin(purchaseOrders, eq(purchaseOrders.id, purchaseOrderLines.poId))
      .where(
        and(
          inArray(purchaseOrders.status, [...PO_INBOUND_STATUSES]),
          ne(purchaseOrderLines.status, 'cancelled'),
          inArray(purchaseOrderLines.productId, [...productIds]),
        ),
      )
      .groupBy(purchaseOrderLines.productId);
    return sumBy(rows);
  }

  /**
   * Eligible stock per product: STORE and LORRY batches that are not blocked (held, expired or
   * too close to expiry). Commitments are the website reservations on those batches, which are
   * not yet deducted from on hand (`onHand − available`), so no unit is counted twice.
   */
  private async stockPosition(
    productIds: readonly string[],
    today: string,
  ): Promise<Map<string, { onHand: number; commitments: number }>> {
    const [rows, policyFor] = await Promise.all([
      this.stock.list({ productIds, locations: SELLABLE_LOCATIONS }),
      this.policy.policyFor(productIds),
    ]);
    const totals = new Map<string, { onHand: number; commitments: number }>();
    for (const r of rows) {
      if (r.onHand <= 0) continue;
      const { stage } = classify({
        expiryDate: r.expiryDate,
        today,
        policy: policyFor(r.productId),
        held: r.held,
        location: r.location,
      });
      if (stage === 'blocked') continue;
      const t = totals.get(r.productId) ?? { onHand: 0, commitments: 0 };
      t.onHand += r.onHand;
      t.commitments += Math.max(0, r.onHand - r.available);
      totals.set(r.productId, t);
    }
    return totals;
  }
}

/** Lines → one group per preferred supplier; named suppliers by name, "no supplier" last. */
export function groupBySupplier(lines: readonly ReorderLine[]): ReorderSupplierGroup[] {
  const groups = new Map<string, ReorderSupplierGroup>();
  for (const line of lines) {
    const key = line.supplierId ?? '';
    const group = groups.get(key) ?? {
      supplierId: line.supplierId,
      supplierName: line.supplierName,
      lines: [],
    };
    group.lines.push(line);
    groups.set(key, group);
  }
  for (const g of groups.values()) {
    g.lines.sort(
      (a, b) =>
        a.inventoryPosition - a.reorderPoint - (b.inventoryPosition - b.reorderPoint) ||
        a.productName.localeCompare(b.productName) ||
        a.productId.localeCompare(b.productId),
    );
  }
  return [...groups.values()].sort((a, b) => {
    if (a.supplierName === null) return b.supplierName === null ? 0 : 1;
    if (b.supplierName === null) return -1;
    return (
      a.supplierName.localeCompare(b.supplierName) || a.supplierId!.localeCompare(b.supplierId!)
    );
  });
}
