import { sql } from 'drizzle-orm';
import {
  check,
  index,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { PROBLEM_REASONS, PROBLEM_RESOLUTIONS, PROBLEM_STATUSES } from '@jogylink/shared';
import { users } from './user';
import { webOrders } from './web-order';

export const webOrderProblemReasonEnum = pgEnum('web_order_problem_reason', PROBLEM_REASONS);
export const webOrderProblemResolutionEnum = pgEnum(
  'web_order_problem_resolution',
  PROBLEM_RESOLUTIONS,
);
export const webOrderProblemStatusEnum = pgEnum('web_order_problem_status', PROBLEM_STATUSES);

/** The affected order lines, copied when the problem is recorded (name kept for the record). */
export type WebOrderProblemLineRow = { productId: string; productName: string; quantity: number };

/**
 * M8 (A8) — `web_order_problem`: a customer's problem with a delivered website order and how it
 * was settled (refund or replacement). Kept apart from `web_order` so the order table, which
 * other modules read, does not change; refunds here never touch the order's payment status.
 */
export const webOrderProblems = pgTable(
  'web_order_problem',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    webOrderId: uuid('web_order_id')
      .notNull()
      .references(() => webOrders.id, { onDelete: 'restrict' }),
    reason: webOrderProblemReasonEnum('reason').notNull(),
    lines: jsonb('lines').$type<WebOrderProblemLineRow[]>().notNull(),
    note: text('note'),
    resolution: webOrderProblemResolutionEnum('resolution').notNull(),
    refundAmount: numeric('refund_amount', { precision: 12, scale: 2 }),
    status: webOrderProblemStatusEnum('status').notNull().default('open'),
    /** Bank transfer or PayHere reference, given when a refund is marked done. */
    reference: text('reference'),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    doneAt: timestamp('done_at', { withTimezone: true }),
  },
  (t) => [
    index('web_order_problem_web_order_id_idx').on(t.webOrderId),
    index('web_order_problem_status_idx').on(t.status),
    // A refund has a positive amount; a replacement has none.
    check(
      'web_order_problem_refund_amount',
      sql`(${t.resolution}::text = 'refund' and ${t.refundAmount} > 0)
          or (${t.resolution}::text = 'replacement' and ${t.refundAmount} is null)`,
    ),
    // "done" exactly when it has a done time.
    check(
      'web_order_problem_done_at',
      sql`(${t.status}::text = 'done') = (${t.doneAt} is not null)`,
    ),
    check('web_order_problem_note_length', sql`${t.note} is null or char_length(${t.note}) <= 500`),
  ],
);
