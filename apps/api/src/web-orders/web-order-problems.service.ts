import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, asc, eq } from 'drizzle-orm';
import { webOrderLines, webOrderProblems, webOrders } from '@jogylink/db';
import {
  fromCents,
  toCents,
  type CustomerProblem,
  type WebOrderProblem,
  type WebOrderProblemCreate,
  type WebOrderProblemDone,
} from '@jogylink/shared';
import { DB, type Db } from '../db/db.module';
import { OrderSms } from './order-sms';

type ProblemRow = typeof webOrderProblems.$inferSelect;

function toResponse(r: ProblemRow): WebOrderProblem {
  return {
    id: r.id,
    webOrderId: r.webOrderId,
    reason: r.reason,
    lines: r.lines,
    note: r.note,
    resolution: r.resolution,
    refundAmount: r.refundAmount === null ? null : Number(r.refundAmount),
    status: r.status,
    reference: r.reference,
    createdAt: r.createdAt,
    doneAt: r.doneAt,
  };
}

/**
 * M8 (A8) — the owner records a customer's problem with a DELIVERED website order and how it is
 * settled. Two limits keep the record true:
 *   - a line can never be reported for more units than were ordered, across all its problems;
 *   - refunds on one order can never add up to more than the order's total.
 * Money moves outside (PayHere or bank transfer); the order's payment status is not touched.
 */
@Injectable()
export class WebOrderProblemsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(OrderSms) private readonly sms: OrderSms,
  ) {}

  async list(orderId: string): Promise<WebOrderProblem[]> {
    await this.order(orderId);
    const rows = await this.db
      .select()
      .from(webOrderProblems)
      .where(eq(webOrderProblems.webOrderId, orderId))
      .orderBy(asc(webOrderProblems.createdAt));
    return rows.map(toResponse);
  }

  async create(
    orderId: string,
    input: WebOrderProblemCreate,
    userId: string,
  ): Promise<WebOrderProblem> {
    return this.db.transaction(async (tx) => {
      // Lock the order row so two problems recorded at once cannot both pass the limits below.
      const [order] = await tx
        .select()
        .from(webOrders)
        .where(eq(webOrders.id, orderId))
        .for('update');
      if (!order) throw new NotFoundException('Order not found');
      if (order.status !== 'delivered') {
        throw new ConflictException('A problem can be recorded only for a delivered order.');
      }

      const orderLines = await tx
        .select()
        .from(webOrderLines)
        .where(eq(webOrderLines.webOrderId, orderId));
      const earlier = await tx
        .select()
        .from(webOrderProblems)
        .where(eq(webOrderProblems.webOrderId, orderId));

      const reported = new Map<string, number>();
      for (const p of earlier) {
        for (const l of p.lines)
          reported.set(l.productId, (reported.get(l.productId) ?? 0) + l.quantity);
      }

      const selectedLines = input.lines.map((l) => {
        const line = orderLines.find((o) => o.productId === l.productId);
        if (!line) throw new BadRequestException('That item is not on this order.');
        const left = line.quantity - (reported.get(line.productId) ?? 0);
        if (l.quantity > left) {
          throw new ConflictException(
            left === 0
              ? `${line.productName}: all ${line.quantity} were already reported.`
              : `${line.productName}: only ${left} more can be reported (ordered ${line.quantity}).`,
          );
        }
        return { line, quantity: l.quantity };
      });

      const lines = selectedLines.map(({ line, quantity }) => ({
        productId: line.productId,
        productName: line.productName,
        quantity,
      }));
      const wholeOrderWrong =
        selectedLines.length === orderLines.length &&
        selectedLines.every(({ line, quantity }) => line.quantity === quantity);
      const selectedAmountCents = selectedLines.reduce(
        (sum, { line, quantity }) => sum + toCents(Number(line.unitPrice)) * quantity,
        0,
      );
      const refundAmountCents =
        input.resolution === 'refund'
          ? selectedAmountCents +
            (wholeOrderWrong ? toCents(Number(order.deliveryCharge)) : 0)
          : null;

      if (input.resolution === 'refund') {
        const refundedCents = earlier.reduce(
          (s, p) => s + (p.refundAmount === null ? 0 : toCents(Number(p.refundAmount))),
          0,
        );
        const leftCents = toCents(Number(order.total)) - refundedCents;
        if (refundAmountCents! > leftCents) {
          throw new ConflictException(
            `The refund cannot be more than Rs ${fromCents(Math.max(leftCents, 0)).toFixed(2)} (the order total less earlier refunds).`,
          );
        }
      }

      const [row] = await tx
        .insert(webOrderProblems)
        .values({
          webOrderId: orderId,
          reason: input.reason,
          lines,
          note: input.note ?? null,
          resolution: input.resolution,
          refundAmount:
            refundAmountCents === null ? null : fromCents(refundAmountCents).toFixed(2),
          createdBy: userId,
        })
        .returning();
      return toResponse(row!);
    });
  }

  /** Refund sent, or replacement sent: the problem is settled and the customer gets an SMS. */
  async markDone(problemId: string, input: WebOrderProblemDone): Promise<WebOrderProblem> {
    const [existing] = await this.db
      .select()
      .from(webOrderProblems)
      .where(eq(webOrderProblems.id, problemId))
      .limit(1);
    if (!existing) throw new NotFoundException('Problem not found');
    if (existing.status !== 'open') {
      throw new ConflictException('This problem is already settled.');
    }
    if (existing.resolution === 'refund' && !input.reference) {
      throw new BadRequestException('Enter the bank transfer or PayHere reference.');
    }

    // "where status = open" stops a double click settling it twice (and texting twice).
    const [row] = await this.db
      .update(webOrderProblems)
      .set({ status: 'done', doneAt: new Date(), reference: input.reference ?? null })
      .where(and(eq(webOrderProblems.id, problemId), eq(webOrderProblems.status, 'open')))
      .returning();
    if (!row) {
      throw new ConflictException('This problem is already settled.');
    }

    const problem = toResponse(row);
    const order = await this.order(row.webOrderId);
    void this.sms.notifyProblemDone(order, problem);
    return problem;
  }

  /**
   * W7 — the customer's own problems, by the private tracking token. Only what the customer
   * needs: never the owner's note or the refund reference. An unknown token is 404.
   */
  async forCustomer(token: string): Promise<CustomerProblem[]> {
    const [order] = await this.db
      .select({ id: webOrders.id })
      .from(webOrders)
      .where(eq(webOrders.trackingToken, token))
      .limit(1);
    if (!order) throw new NotFoundException('Order not found');
    const rows = await this.db
      .select()
      .from(webOrderProblems)
      .where(eq(webOrderProblems.webOrderId, order.id))
      .orderBy(asc(webOrderProblems.createdAt));
    return rows.map((r) => ({
      reason: r.reason,
      lines: r.lines.map((l) => ({ productName: l.productName, quantity: l.quantity })),
      resolution: r.resolution,
      refundAmount: r.refundAmount === null ? null : Number(r.refundAmount),
      status: r.status,
      createdAt: r.createdAt,
    }));
  }

  private async order(id: string) {
    const [row] = await this.db.select().from(webOrders).where(eq(webOrders.id, id)).limit(1);
    if (!row) throw new NotFoundException('Order not found');
    return row;
  }
}
