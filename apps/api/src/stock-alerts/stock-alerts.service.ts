import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { and, count, eq, inArray, sql, type SQL } from 'drizzle-orm';
import { products, purchaseOrderLines, purchaseOrders, stockAlerts } from '@jogylink/db';
import {
  ACTIVE_ALERT_STATUSES,
  compareAlertUrgency,
  daysRemaining,
  expiryDedupeKey,
  isOutcomeAllowed,
  isWorseStage,
  reconcileAlerts,
  reorderDedupeKey,
  SELLABLE_LOCATIONS,
  shouldRaiseExpiryAlert,
  type ActiveAlertRef,
  type DesiredAlert,
  type ExpiryBatchRow,
  type LogAlertOutcome,
  type StockAlertListQuery,
  type StockAlertListResponse,
  type StockAlertRecalculation,
  type StockAlertResponse,
} from '@jogylink/shared';
import { DB, type Db } from '../db/db.module';
import { ExpiryClock, ExpiryPolicyService } from '../expiry/expiry-policy.service';
import { ExpiryService } from '../expiry/expiry.service';
import { ReorderService } from '../reordering/reorder.service';

type AlertRow = typeof stockAlerts.$inferSelect;

/** A desired alert with what is stored alongside it when it is raised. */
interface RaisedAlert extends DesiredAlert {
  supplierId: string | null;
  details: Record<string, unknown>;
}

const ACTIVE = [...ACTIVE_ALERT_STATUSES];

/**
 * M3 — the alert engine (`stock_alert`; rules in stock-alert.ts of @jogylink/shared).
 *
 * `recalculate` compares the alerts today's data calls for with the active ones and applies the
 * difference: create the new, supersede an expiry alert whose batch moved to a worse stage, and
 * auto-resolve the ones whose cause went away. The comparison is the pure `reconcileAlerts`, so a
 * second run finds nothing to do. Runs are serialised with a transaction-level advisory lock and
 * inserts skip a key that is already active, so two runs at once cannot raise a duplicate either.
 *
 * It runs every day at 00:05 Colombo (StockAlertsJob), on demand from the owner, and for a few
 * products through `recalculateFor` after another module's event (a delivery, a sale, a web
 * order, a stock move).
 *
 * An alert stays until the owner logs an outcome; logging one never closes it — it becomes
 * `actioned` and stays active, so the same alert is not raised again while its cause remains.
 */
@Injectable()
export class StockAlertsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(ExpiryService) private readonly expiry: ExpiryService,
    @Inject(ReorderService) private readonly reorder: ReorderService,
    @Inject(ExpiryPolicyService) private readonly policy: ExpiryPolicyService,
    @Inject(ExpiryClock) private readonly clock: ExpiryClock,
  ) {}

  // -------------------------------------------------------------------------------------------
  // Recalculation
  // -------------------------------------------------------------------------------------------

  /** Every product. */
  recalculate(): Promise<StockAlertRecalculation> {
    return this.run(undefined);
  }

  /**
   * Only these products — for other modules to call after their own events, e.g. M2 after a
   * delivery is received, M6 after a sale syncs, M8 after a web order, M4 after a stock move.
   * Alerts of other products are left untouched.
   */
  recalculateFor(productIds: readonly string[]): Promise<StockAlertRecalculation> {
    return this.run([...new Set(productIds)]);
  }

  private async run(productIds: string[] | undefined): Promise<StockAlertRecalculation> {
    const today = this.policy.today();
    if (productIds && productIds.length === 0) {
      return { today, created: 0, superseded: 0, resolved: 0, active: await this.activeCount() };
    }

    const [expiryRows, reorderCheck] = await Promise.all([
      this.expiry.classifiedRows(productIds ? { productIds } : {}),
      this.reorder.check(productIds),
    ]);
    const desired: RaisedAlert[] = [
      ...desiredExpiryAlerts(expiryRows),
      ...reorderCheck.lines.map((line): RaisedAlert => ({
        dedupeKey: reorderDedupeKey(line.productId),
        type: 'reorder',
        productId: line.productId,
        batchId: null,
        stage: null,
        supplierId: line.supplierId,
        details: {
          reorderPoint: line.reorderPoint,
          reorderPointSource: line.reorderPointSource,
          inventoryPosition: line.inventoryPosition,
          suggestedQty: line.suggestedQty,
          avgDailySales: line.avgDailySales,
          leadTimeDays: line.leadTimeDays,
        },
      })),
    ];

    const now = this.clock.now();
    const result = await this.db.transaction(async (tx) => {
      // One recalculation at a time; a second waits and then finds nothing left to do.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext('m3_stock_alert_recalculate'))`);

      const scope: SQL[] = [inArray(stockAlerts.status, ACTIVE)];
      if (productIds) scope.push(inArray(stockAlerts.productId, productIds));
      const active: ActiveAlertRef[] = (
        await tx
          .select({
            alertId: stockAlerts.id,
            dedupeKey: stockAlerts.dedupeKey,
            type: stockAlerts.type,
            batchId: stockAlerts.batchId,
            stage: stockAlerts.stage,
          })
          .from(stockAlerts)
          .where(and(...scope))
      ).map((a) => ({ ...a }));

      const plan = reconcileAlerts(active, desired);

      const created = plan.toCreate.length
        ? await tx
            .insert(stockAlerts)
            .values(
              plan.toCreate.map((d) => ({
                type: d.type,
                dedupeKey: d.dedupeKey,
                productId: d.productId,
                batchId: d.batchId,
                supplierId: d.supplierId,
                stage: d.stage,
                details: d.details,
                raisedAt: now,
              })),
            )
            .onConflictDoNothing()
            .returning({ id: stockAlerts.id })
        : [];

      let superseded = 0;
      if (plan.toSupersede.length) {
        const keys = [...new Set(plan.toSupersede.map((s) => s.supersededByKey))];
        const replacements = await tx
          .select({ id: stockAlerts.id, dedupeKey: stockAlerts.dedupeKey })
          .from(stockAlerts)
          .where(and(inArray(stockAlerts.dedupeKey, keys), inArray(stockAlerts.status, ACTIVE)));
        const idByKey = new Map(replacements.map((r) => [r.dedupeKey, r.id]));
        for (const s of plan.toSupersede) {
          const updated = await tx
            .update(stockAlerts)
            .set({
              status: 'superseded',
              supersededBy: idByKey.get(s.supersededByKey)!,
              closedAt: now,
            })
            .where(and(eq(stockAlerts.id, s.alertId), inArray(stockAlerts.status, ACTIVE)))
            .returning({ id: stockAlerts.id });
          superseded += updated.length;
        }
      }

      const resolved = plan.toResolve.length
        ? await tx
            .update(stockAlerts)
            .set({ status: 'resolved', resolution: 'auto_resolved', closedAt: now })
            .where(
              and(inArray(stockAlerts.id, plan.toResolve), inArray(stockAlerts.status, ACTIVE)),
            )
            .returning({ id: stockAlerts.id })
        : [];

      return { created: created.length, superseded, resolved: resolved.length };
    });

    return { today, ...result, active: await this.activeCount() };
  }

  private async activeCount(): Promise<number> {
    const [row] = await this.db
      .select({ n: count() })
      .from(stockAlerts)
      .where(inArray(stockAlerts.status, ACTIVE));
    return Number(row?.n ?? 0);
  }

  // -------------------------------------------------------------------------------------------
  // Reading
  // -------------------------------------------------------------------------------------------

  /**
   * Most urgent first: blocked → act now → watch, then fewest days left (counted from today, not
   * from when the alert was raised), then oldest; reorder alerts after expiry alerts.
   */
  async list(query: StockAlertListQuery): Promise<StockAlertListResponse> {
    const filters: SQL[] = [eq(stockAlerts.status, query.status)];
    if (query.type) filters.push(eq(stockAlerts.type, query.type));
    const rows = await this.db
      .select({ alert: stockAlerts, productName: products.name })
      .from(stockAlerts)
      .innerJoin(products, eq(products.id, stockAlerts.productId))
      .where(and(...filters));

    const today = this.policy.today();
    const sorted = rows
      .map((r) => ({ ...r, daysLeft: daysLeftOf(r.alert, today) }))
      .sort(
        (a, b) =>
          compareAlertUrgency(
            { stage: a.alert.stage, daysRemaining: a.daysLeft, raisedAt: a.alert.raisedAt },
            { stage: b.alert.stage, daysRemaining: b.daysLeft, raisedAt: b.alert.raisedAt },
          ) || a.alert.id.localeCompare(b.alert.id),
      );
    const start = (query.page - 1) * query.pageSize;
    return {
      items: sorted
        .slice(start, start + query.pageSize)
        .map((r) => toResponse(r.alert, r.productName)),
      page: query.page,
      pageSize: query.pageSize,
      total: sorted.length,
    };
  }

  async get(id: string): Promise<StockAlertResponse> {
    const [row] = await this.db
      .select({ alert: stockAlerts, productName: products.name })
      .from(stockAlerts)
      .innerJoin(products, eq(products.id, stockAlerts.productId))
      .where(eq(stockAlerts.id, id));
    if (!row) throw new NotFoundException('Alert not found');
    return toResponse(row.alert, row.productName);
  }

  // -------------------------------------------------------------------------------------------
  // The owner's outcome
  // -------------------------------------------------------------------------------------------

  /**
   * Records what the owner decided. Only an OPEN alert takes an outcome, and only one offered for
   * its stage (the C8 action buttons). Stock moves themselves (quarantine, write-off) go through
   * M4's and M7's APIs; this records the decision.
   */
  async logOutcome(id: string, body: LogAlertOutcome, userId: string): Promise<StockAlertResponse> {
    await this.db.transaction(async (tx) => {
      const [alert] = await tx
        .select()
        .from(stockAlerts)
        .where(eq(stockAlerts.id, id))
        .for('update');
      if (!alert) throw new NotFoundException('Alert not found');
      if (alert.status !== 'open') {
        throw new ConflictException(`This alert is already ${alert.status}`);
      }
      if (!isOutcomeAllowed(alert, body.outcome)) {
        throw new UnprocessableEntityException(
          alert.type === 'reorder'
            ? 'A reorder alert is answered by creating a purchase order'
            : `"${body.outcome}" is not an action for an alert in the ${alert.stage} stage`,
        );
      }

      let poId: string | null = null;
      if (body.outcome === 'po_created') {
        const [line] = await tx
          .select({ poId: purchaseOrders.id, status: purchaseOrders.status })
          .from(purchaseOrderLines)
          .innerJoin(purchaseOrders, eq(purchaseOrders.id, purchaseOrderLines.poId))
          .where(
            and(
              eq(purchaseOrders.id, body.poId!),
              eq(purchaseOrderLines.productId, alert.productId),
            ),
          );
        if (!line) {
          throw new UnprocessableEntityException(
            "The purchase order must exist and include the alert's product",
          );
        }
        if (line.status === 'cancelled') {
          throw new UnprocessableEntityException('That purchase order was cancelled');
        }
        poId = line.poId;
      }

      await tx
        .update(stockAlerts)
        .set({
          status: 'actioned',
          outcome: body.outcome,
          outcomeNote: body.note ?? null,
          poId,
          actionedAt: this.clock.now(),
          actionedBy: userId,
        })
        .where(eq(stockAlerts.id, id));
    });
    return this.get(id);
  }
}

// ---------------------------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------------------------

/**
 * One expiry alert per batch with sellable stock (STORE and LORRY) in a non-safe stage. A batch
 * split across the store and a lorry takes its worst stage; quarantined and disposed stock is
 * M7's concern and raises nothing here, so moving a batch to quarantine resolves its alert.
 */
export function desiredExpiryAlerts(rows: readonly ExpiryBatchRow[]): RaisedAlert[] {
  const byBatch = new Map<string, { worst: ExpiryBatchRow; qty: number; locations: Set<string> }>();
  for (const row of rows) {
    if (!SELLABLE_LOCATIONS.includes(row.location) || row.qtyOnHand <= 0) continue;
    const seen = byBatch.get(row.batchId);
    if (!seen) {
      byBatch.set(row.batchId, {
        worst: row,
        qty: row.qtyOnHand,
        locations: new Set([row.location]),
      });
    } else {
      seen.qty += row.qtyOnHand;
      seen.locations.add(row.location);
      if (isWorseStage(seen.worst.stage, row.stage)) seen.worst = row;
    }
  }

  const raised: RaisedAlert[] = [];
  for (const { worst, qty, locations } of byBatch.values()) {
    if (!shouldRaiseExpiryAlert(worst.stage, qty)) continue;
    raised.push({
      dedupeKey: expiryDedupeKey(worst.batchId, worst.stage),
      type: 'expiry',
      productId: worst.productId,
      batchId: worst.batchId,
      stage: worst.stage,
      supplierId: worst.supplierId,
      details: {
        batchCode: worst.batchCode,
        expiryDate: worst.expiryDate,
        daysRemaining: worst.daysRemaining,
        reason: worst.reason,
        qtyOnHand: qty,
        locations: [...locations].sort(),
      },
    });
  }
  return raised;
}

/** Days left for an expiry alert, counted from today; null for reorder alerts. */
function daysLeftOf(alert: AlertRow, today: string): number | null {
  const expiryDate = alert.details?.expiryDate;
  return alert.type === 'expiry' && typeof expiryDate === 'string'
    ? daysRemaining(expiryDate, today)
    : null;
}

function toResponse(alert: AlertRow, productName: string): StockAlertResponse {
  const batchCode = alert.details?.batchCode;
  return {
    id: alert.id,
    type: alert.type,
    status: alert.status,
    productId: alert.productId,
    productName,
    batchId: alert.batchId,
    batchCode: typeof batchCode === 'string' ? batchCode : null,
    supplierId: alert.supplierId,
    stage: alert.stage,
    details: alert.details,
    outcome: alert.outcome,
    outcomeNote: alert.outcomeNote,
    resolution: alert.resolution === 'auto_resolved' ? 'auto_resolved' : null,
    poId: alert.poId,
    raisedAt: alert.raisedAt,
    actionedAt: alert.actionedAt,
    actionedBy: alert.actionedBy,
  };
}
