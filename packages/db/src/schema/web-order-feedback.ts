import { sql } from 'drizzle-orm';
import { check, index, pgTable, smallint, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { webOrders } from './web-order';

/**
 * M8 CRM — `web_order_feedback`: the customer's rating of one delivered website order.
 *
 * One per order (the order id is the primary key), given from the private tracking link, so no
 * login is needed and nobody can rate someone else's order. Kept apart from `web_order` so the
 * order table, which other modules read, does not change.
 */
export const webOrderFeedback = pgTable(
  'web_order_feedback',
  {
    webOrderId: uuid('web_order_id')
      .primaryKey()
      .references(() => webOrders.id, { onDelete: 'cascade' }),
    /** 1 (poor) to 5 (excellent). */
    rating: smallint('rating').notNull(),
    /** Optional, at most 500 characters. */
    comment: text('comment'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('web_order_feedback_rating_range', sql`${t.rating} between 1 and 5`),
    check(
      'web_order_feedback_comment_length',
      sql`${t.comment} is null or char_length(${t.comment}) <= 500`,
    ),
    index('web_order_feedback_created_at_idx').on(t.createdAt),
  ],
);
