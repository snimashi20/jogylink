import { z } from 'zod';
import { IsoDateStringSchema } from './sale';

/**
 * M3 — the answer of `POST /api/stock-alerts/recalculate` (and of the 00:05 daily job, which
 * logs it). The alert shapes themselves live in stock-alert.ts.
 */
export const StockAlertRecalculationSchema = z.object({
  /** The Colombo date the stages and reorder points were computed for. */
  today: IsoDateStringSchema,
  /** New open alerts. Zero on a second run with nothing changed — that is the no-duplicates rule. */
  created: z.number().int().nonnegative(),
  /** Expiry alerts replaced by an alert for a worse stage of the same batch. */
  superseded: z.number().int().nonnegative(),
  /** Alerts whose cause went away (recorded as auto_resolved). */
  resolved: z.number().int().nonnegative(),
  /** Alerts that are open or actioned after the run. */
  active: z.number().int().nonnegative(),
});
export type StockAlertRecalculation = z.infer<typeof StockAlertRecalculationSchema>;
