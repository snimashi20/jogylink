import { Inject, Injectable } from '@nestjs/common';
import { count, desc, eq, notInArray } from 'drizzle-orm';
import { webOrderFeedback, webOrders } from '@jogylink/db';
import {
  fromCents,
  toCents,
  type WebCustomer,
  type WebCustomerListResponse,
  type FeedbackSummaryResponse,
} from '@jogylink/shared';
import { DB, type Db } from '../db/db.module';

/** Orders in these statuses never became a sale. */
const NOT_SOLD = ['cancelled', 'returned'] as const;
/** A card order whose payment is in one of these has not been paid. */
const CARD_NOT_PAID = ['pending', 'failed'];

/** "+94771234567" and "0771234567" are the same customer. */
export function localPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  return digits.startsWith('94') ? `0${digits.slice(2)}` : digits;
}

/**
 * M8 CRM: website customers, grouped by mobile number (there is no customer account table yet).
 * Read-only.
 */
@Injectable()
export class WebCustomersService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async list(): Promise<WebCustomerListResponse> {
    const rows = await this.db
      .select({
        customerName: webOrders.customerName,
        phone: webOrders.phone,
        email: webOrders.email,
        city: webOrders.city,
        paymentMethod: webOrders.paymentMethod,
        paymentStatus: webOrders.paymentStatus,
        subtotal: webOrders.subtotal,
        createdAt: webOrders.createdAt,
      })
      .from(webOrders)
      .where(notInArray(webOrders.status, [...NOT_SOLD]));

    const byPhone = new Map<
      string,
      { latest: (typeof rows)[number]; orders: number; spentCents: number; first: Date }
    >();
    for (const r of rows) {
      if (r.paymentMethod === 'card' && CARD_NOT_PAID.includes(r.paymentStatus)) continue;
      const key = localPhone(r.phone);
      const c = byPhone.get(key);
      if (!c) {
        byPhone.set(key, {
          latest: r,
          orders: 1,
          spentCents: toCents(Number(r.subtotal)),
          first: r.createdAt,
        });
        continue;
      }
      c.orders += 1;
      c.spentCents += toCents(Number(r.subtotal));
      if (r.createdAt < c.first) c.first = r.createdAt;
      if (r.createdAt > c.latest.createdAt) c.latest = r;
    }

    const customers: WebCustomer[] = [...byPhone.entries()]
      .map(([phone, c]) => ({
        phone,
        name: c.latest.customerName,
        city: c.latest.city,
        email: c.latest.email,
        orders: c.orders,
        totalSpent: fromCents(c.spentCents),
        firstOrderAt: c.first,
        lastOrderAt: c.latest.createdAt,
        repeat: c.orders > 1,
      }))
      .sort((a, b) => b.lastOrderAt.getTime() - a.lastOrderAt.getTime());

    const repeatCustomers = customers.filter((c) => c.repeat).length;
    const totalCents = [...byPhone.values()].reduce((s, c) => s + c.spentCents, 0);
    return {
      customers,
      totalCustomers: customers.length,
      repeatCustomers,
      repeatRatePercent:
        customers.length > 0 ? Number(((repeatCustomers / customers.length) * 100).toFixed(1)) : 0,
      averageSpent: customers.length > 0 ? fromCents(Math.round(totalCents / customers.length)) : 0,
    };
  }

  /** M8 CRM: what customers said about their delivered orders. Newest first. */
  async feedback(): Promise<FeedbackSummaryResponse> {
    const [rows, [delivered]] = await Promise.all([
      this.db
        .select({
          rating: webOrderFeedback.rating,
          comment: webOrderFeedback.comment,
          createdAt: webOrderFeedback.createdAt,
          orderNumber: webOrders.orderNumber,
          customerName: webOrders.customerName,
          phone: webOrders.phone,
        })
        .from(webOrderFeedback)
        .innerJoin(webOrders, eq(webOrders.id, webOrderFeedback.webOrderId))
        .orderBy(desc(webOrderFeedback.createdAt)),
      this.db.select({ n: count() }).from(webOrders).where(eq(webOrders.status, 'delivered')),
    ]);

    const starCounts = [0, 0, 0, 0, 0];
    let sum = 0;
    for (const r of rows) {
      starCounts[r.rating - 1]! += 1;
      sum += r.rating;
    }
    return {
      averageRating: rows.length > 0 ? Number((sum / rows.length).toFixed(1)) : 0,
      ratedOrders: rows.length,
      deliveredOrders: Number(delivered?.n ?? 0),
      starCounts,
      recent: rows.slice(0, 50).map((r) => ({ ...r, phone: localPhone(r.phone) })),
    };
  }
}
