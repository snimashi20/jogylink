import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { webOrderFeedback, webOrders } from '@jogylink/db';
import type {
  WebOrderFeedback,
  WebOrderFeedbackCreate,
  WebOrderFeedbackState,
} from '@jogylink/shared';
import { DB, type Db } from '../db/db.module';

/**
 * M8 CRM — the customer rates a delivered order from the private tracking link.
 * The token is the only key: the API never says anything about an order it cannot find.
 */
@Injectable()
export class WebOrderFeedbackService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async state(token: string): Promise<WebOrderFeedbackState> {
    const order = await this.order(token);
    const feedback = await this.find(order.id);
    return { canGiveFeedback: order.status === 'delivered' && !feedback, feedback };
  }

  async give(input: WebOrderFeedbackCreate): Promise<WebOrderFeedback> {
    const order = await this.order(input.token);
    if (order.status !== 'delivered') {
      throw new ConflictException('You can rate your order once it has been delivered.');
    }
    // The order id is the primary key, so a second rating (or a double click) inserts nothing.
    const [row] = await this.db
      .insert(webOrderFeedback)
      .values({ webOrderId: order.id, rating: input.rating, comment: input.comment ?? null })
      .onConflictDoNothing()
      .returning();
    if (!row) throw new ConflictException('You have already rated this order. Thank you!');
    return { rating: row.rating, comment: row.comment, createdAt: row.createdAt };
  }

  private async order(token: string) {
    const [order] = await this.db
      .select({ id: webOrders.id, status: webOrders.status })
      .from(webOrders)
      .where(eq(webOrders.trackingToken, token))
      .limit(1);
    if (!order) throw new NotFoundException('Order not found');
    return order;
  }

  private async find(orderId: string): Promise<WebOrderFeedback | null> {
    const [row] = await this.db
      .select()
      .from(webOrderFeedback)
      .where(eq(webOrderFeedback.webOrderId, orderId))
      .limit(1);
    return row ? { rating: row.rating, comment: row.comment, createdAt: row.createdAt } : null;
  }
}
