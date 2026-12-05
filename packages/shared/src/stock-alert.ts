import { z } from 'zod';
import { EXPIRY_STAGE_URGENCY, isWorseStage } from './expiry';
import { ExpiryStageSchema, type ExpiryStage } from './sale';

/**
 * M3 — stock alerts (the `stock_alert` table, approved by the team).
 *
 * Two kinds:
 *   reorder — one per product below its reorder point (grouped per supplier on the C21 call card)
 *   expiry  — one per batch in the watch, act_now or blocked stage that still has stock
 *
 * Rules:
 *   - An alert stays visible until the owner logs an outcome. There is no silent dismiss.
 *   - No duplicates: one ACTIVE (open or actioned) alert per dedupe key. Recalculating twice
 *     changes nothing.
 *   - When a batch moves to a worse stage, a new alert is raised and the old one is SUPERSEDED.
 *   - An alert resolves by itself only when its cause disappears (the batch is empty, quarantined,
 *     or stock is back above the reorder point), and that is recorded as `auto_resolved`.
 */

export const STOCK_ALERT_TYPES = ['reorder', 'expiry'] as const;
export const StockAlertTypeSchema = z.enum(STOCK_ALERT_TYPES);
export type StockAlertType = z.infer<typeof StockAlertTypeSchema>;

/**
 *   open        raised, waiting for the owner
 *   actioned    the owner logged an outcome; kept active so it is not raised again
 *   resolved    its cause disappeared (auto_resolved)
 *   superseded  replaced by a more urgent alert for the same batch
 */
export const STOCK_ALERT_STATUSES = ['open', 'actioned', 'resolved', 'superseded'] as const;
export const StockAlertStatusSchema = z.enum(STOCK_ALERT_STATUSES);
export type StockAlertStatus = z.infer<typeof StockAlertStatusSchema>;

/** The statuses that hold a dedupe key. A second alert with the same key cannot exist alongside. */
export const ACTIVE_ALERT_STATUSES: readonly StockAlertStatus[] = ['open', 'actioned'];

export const STOCK_ALERT_OUTCOMES = [
  // expiry
  'marked_sell_first',
  'discount_decided',
  'claim_started',
  'quarantined',
  'write_off',
  // reorder
  'po_created',
] as const;
export const StockAlertOutcomeSchema = z.enum(STOCK_ALERT_OUTCOMES);
export type StockAlertOutcome = z.infer<typeof StockAlertOutcomeSchema>;

/**
 * The action buttons per expiry stage (UI guide C8). Stock moves themselves (quarantine,
 * write-off) are done through M4's and M7's APIs; the outcome only records the owner's decision.
 */
export const EXPIRY_OUTCOMES_BY_STAGE: Readonly<Record<ExpiryStage, readonly StockAlertOutcome[]>> =
  {
    safe: [],
    watch: ['marked_sell_first'],
    act_now: ['discount_decided', 'claim_started'],
    blocked: ['quarantined', 'claim_started', 'write_off'],
  };

export const REORDER_OUTCOMES: readonly StockAlertOutcome[] = ['po_created'];

export function allowedOutcomes(alert: {
  type: StockAlertType;
  stage: ExpiryStage | null;
}): readonly StockAlertOutcome[] {
  if (alert.type === 'reorder') return REORDER_OUTCOMES;
  return alert.stage ? EXPIRY_OUTCOMES_BY_STAGE[alert.stage] : [];
}

export function isOutcomeAllowed(
  alert: { type: StockAlertType; stage: ExpiryStage | null },
  outcome: StockAlertOutcome,
): boolean {
  return allowedOutcomes(alert).includes(outcome);
}

/** An expiry alert is raised for any non-safe stage while the batch still has stock. */
export function shouldRaiseExpiryAlert(stage: ExpiryStage, qtyOnHand: number): boolean {
  return stage !== 'safe' && qtyOnHand > 0;
}

export function reorderDedupeKey(productId: string): string {
  return `REORDER:${productId}`;
}

export function expiryDedupeKey(batchId: string, stage: ExpiryStage): string {
  return `EXPIRY:${batchId}:${stage}`;
}

// ---------------------------------------------------------------------------------------------
// Reconciling what should be raised with what already is
// ---------------------------------------------------------------------------------------------

export interface ActiveAlertRef {
  alertId: string;
  dedupeKey: string;
  type: StockAlertType;
  batchId: string | null;
  stage: ExpiryStage | null;
}

export interface DesiredAlert {
  dedupeKey: string;
  type: StockAlertType;
  productId: string;
  batchId: string | null;
  stage: ExpiryStage | null;
}

export interface AlertReconciliation<D extends DesiredAlert = DesiredAlert> {
  /** New alerts to insert as open. */
  toCreate: D[];
  /** Active alerts replaced by a more urgent alert for the same batch. */
  toSupersede: Array<{ alertId: string; supersededByKey: string }>;
  /** Active alerts whose cause has gone (recorded as auto_resolved). */
  toResolve: string[];
}

/**
 * Compares the alerts the current data calls for (`desired`) with the ACTIVE alerts already
 * stored, and says what to change. Pure and idempotent: feeding it its own result back gives
 * nothing to do, which is why recalculating twice never creates duplicates.
 *
 * An active alert whose key is no longer desired is superseded when its batch now has a desired
 * alert in a worse stage, and otherwise resolved. A desired alert whose key is already active is
 * left alone — including an `actioned` one, so the owner's logged outcome is not undone.
 */
export function reconcileAlerts<D extends DesiredAlert>(
  active: readonly ActiveAlertRef[],
  desired: readonly D[],
): AlertReconciliation<D> {
  const activeKeys = new Set(active.map((a) => a.dedupeKey));
  const desiredByKey = new Map<string, D>();
  for (const d of desired) desiredByKey.set(d.dedupeKey, d);

  const desiredByBatch = new Map<string, D>();
  for (const d of desiredByKey.values()) {
    if (d.type === 'expiry' && d.batchId) desiredByBatch.set(d.batchId, d);
  }

  const toCreate = [...desiredByKey.values()].filter((d) => !activeKeys.has(d.dedupeKey));
  const toSupersede: AlertReconciliation['toSupersede'] = [];
  const toResolve: string[] = [];

  for (const a of active) {
    if (desiredByKey.has(a.dedupeKey)) continue;
    const replacement = a.batchId ? desiredByBatch.get(a.batchId) : undefined;
    if (
      a.type === 'expiry' &&
      a.stage &&
      replacement?.stage &&
      isWorseStage(a.stage, replacement.stage)
    ) {
      toSupersede.push({ alertId: a.alertId, supersededByKey: replacement.dedupeKey });
    } else {
      toResolve.push(a.alertId);
    }
  }

  return { toCreate, toSupersede, toResolve };
}

// ---------------------------------------------------------------------------------------------
// Ordering
// ---------------------------------------------------------------------------------------------

export interface AlertSortKey {
  stage: ExpiryStage | null;
  daysRemaining: number | null;
  raisedAt: Date;
}

/**
 * Most urgent first: blocked → act_now → watch, then fewest days left, then oldest. Alerts with
 * no stage (reorder) come after expiry alerts, oldest first.
 */
export function compareAlertUrgency(a: AlertSortKey, b: AlertSortKey): number {
  const rank = (s: ExpiryStage | null) => (s === null ? 99 : EXPIRY_STAGE_URGENCY[s]);
  return (
    rank(a.stage) - rank(b.stage) ||
    (a.daysRemaining ?? Number.MAX_SAFE_INTEGER) - (b.daysRemaining ?? Number.MAX_SAFE_INTEGER) ||
    a.raisedAt.getTime() - b.raisedAt.getTime()
  );
}

// ---------------------------------------------------------------------------------------------
// Wire shapes
// ---------------------------------------------------------------------------------------------

export const LogAlertOutcomeSchema = z
  .object({
    outcome: StockAlertOutcomeSchema,
    note: z.string().trim().max(500).nullable().optional(),
    /** Required with `po_created`: the purchase order raised for this alert. */
    poId: z.string().uuid().nullable().optional(),
  })
  .refine((v) => v.outcome !== 'po_created' || Boolean(v.poId), {
    message: 'Link the purchase order that was created',
    path: ['poId'],
  });
export type LogAlertOutcome = z.infer<typeof LogAlertOutcomeSchema>;

export const StockAlertListQuerySchema = z.object({
  type: StockAlertTypeSchema.optional(),
  status: StockAlertStatusSchema.default('open'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type StockAlertListQuery = z.infer<typeof StockAlertListQuerySchema>;

export const StockAlertResponseSchema = z.object({
  id: z.string().uuid(),
  type: StockAlertTypeSchema,
  status: StockAlertStatusSchema,
  productId: z.string().uuid(),
  productName: z.string(),
  batchId: z.string().uuid().nullable(),
  batchCode: z.string().nullable(),
  supplierId: z.string().uuid().nullable(),
  stage: ExpiryStageSchema.nullable(),
  /** Snapshot when raised: quantity, days remaining, reorder point, position… */
  details: z.record(z.string(), z.unknown()),
  outcome: StockAlertOutcomeSchema.nullable(),
  outcomeNote: z.string().nullable(),
  /** `auto_resolved` when the cause disappeared; null otherwise. */
  resolution: z.enum(['auto_resolved']).nullable(),
  poId: z.string().uuid().nullable(),
  raisedAt: z.coerce.date(),
  actionedAt: z.coerce.date().nullable(),
  actionedBy: z.string().uuid().nullable(),
});
export type StockAlertResponse = z.infer<typeof StockAlertResponseSchema>;

export const StockAlertListResponseSchema = z.object({
  items: z.array(StockAlertResponseSchema),
  page: z.number().int().positive(),
  pageSize: z.number().int().positive(),
  total: z.number().int().nonnegative(),
});
export type StockAlertListResponse = z.infer<typeof StockAlertListResponseSchema>;
