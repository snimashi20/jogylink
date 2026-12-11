import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, gte, inArray, lte, notInArray } from 'drizzle-orm';
import { batches, saleLines, sales, webOrderLines, webOrders } from '@jogylink/db';
import {
  CARD_PAYMENT_STATUSES_NOT_PAID,
  WEB_ORDER_STATUSES_NOT_SOLD,
  fromCents,
  toCents,
  type ChannelProfitReportResponse,
  type ChannelProfitRow,
  type SalesChannel,
  type WebOrderSummaryResponse,
} from '@jogylink/shared';
import { DB, type Db } from '../db/db.module';

const COLOMBO_OFFSET = '+05:30';
const dayStart = (iso: string) => new Date(`${iso}T00:00:00.000${COLOMBO_OFFSET}`);
const dayEnd = (iso: string) => new Date(`${iso}T23:59:59.999${COLOMBO_OFFSET}`);

type OrderRow = Pick<
  typeof webOrders.$inferSelect,
  'id' | 'paymentMethod' | 'paymentStatus' | 'subtotal'
>;

/**
 * M8's dashboard widget ("New website orders") and report query ("Profit split by channel").
 * Read-only: it never changes an order or a sale. Which orders count as a sale is defined once,
 * in @jogylink/shared (web-order-analytics.ts), so the widget and the report always agree.
 */
@Injectable()
export class WebOrderAnalyticsService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async summary(from: string, to: string): Promise<WebOrderSummaryResponse> {
    const [orders, newOrders] = await Promise.all([
      this.soldOrders(from, to),
      this.db
        .select({ paymentMethod: webOrders.paymentMethod, paymentStatus: webOrders.paymentStatus })
        .from(webOrders)
        .where(eq(webOrders.status, 'new')),
    ]);

    let valueCents = 0;
    let cod = 0;
    for (const o of orders) {
      valueCents += toCents(Number(o.subtotal));
      if (o.paymentMethod === 'cod') cod += 1;
    }

    return {
      from,
      to,
      ordersInRange: orders.length,
      valueInRange: fromCents(valueCents),
      codOrders: cod,
      cardOrders: orders.length - cod,
      awaitingConfirmation: newOrders.filter(isPaidOrCod).length,
    };
  }

  async channelProfit(from: string, to: string): Promise<ChannelProfitReportResponse> {
    const [shops, website] = await Promise.all([
      this.shopTotals(from, to),
      this.webTotals(from, to),
    ]);

    const totalRevenueCents = shops.revenueCents + website.revenueCents;
    const rows: ChannelProfitRow[] = [shops, website].map((c) => {
      const profitCents = c.revenueCents - c.costCents;
      return {
        channel: c.channel,
        transactions: c.transactions,
        unitsSold: c.units,
        revenue: fromCents(c.revenueCents),
        estimatedCost: fromCents(c.costCents),
        grossProfit: fromCents(profitCents),
        marginPercent: percent(profitCents, c.revenueCents),
        revenueSharePercent: percent(c.revenueCents, totalRevenueCents),
        linesWithoutCost: c.linesWithoutCost,
      };
    });

    return {
      from,
      to,
      rows,
      totalRevenue: fromCents(totalRevenueCents),
      totalGrossProfit: fromCents(
        rows.reduce((s, r) => s + toCents(r.revenue) - toCents(r.estimatedCost), 0),
      ),
    };
  }

  /** Website orders placed in the range that count as a sale (see the shared rule). */
  private soldOrders(from: string, to: string): Promise<OrderRow[]> {
    return this.db
      .select({
        id: webOrders.id,
        paymentMethod: webOrders.paymentMethod,
        paymentStatus: webOrders.paymentStatus,
        subtotal: webOrders.subtotal,
      })
      .from(webOrders)
      .where(
        and(
          gte(webOrders.createdAt, dayStart(from)),
          lte(webOrders.createdAt, dayEnd(to)),
          notInArray(webOrders.status, [...WEB_ORDER_STATUSES_NOT_SOLD]),
        ),
      )
      .then((rows) => rows.filter(isPaidOrCod));
  }

  /** Shop sales come from M5's POS records, which already carry the batch cost per line. */
  private async shopTotals(from: string, to: string): Promise<ChannelTotals> {
    const saleRows = await this.db
      .select({ id: sales.id })
      .from(sales)
      .where(
        and(
          gte(sales.soldAt, dayStart(from)),
          lte(sales.soldAt, dayEnd(to)),
          eq(sales.status, 'completed'),
        ),
      );
    const totals = emptyTotals('shops', saleRows.length);
    if (saleRows.length === 0) return totals;

    const lines = await this.db
      .select({ qty: saleLines.qty, lineTotal: saleLines.lineTotal, unitCost: saleLines.unitCost })
      .from(saleLines)
      .where(
        inArray(
          saleLines.saleId,
          saleRows.map((s) => s.id),
        ),
      );
    for (const l of lines) {
      totals.units += l.qty;
      totals.revenueCents += toCents(Number(l.lineTotal));
      totals.costCents += toCents(Number(l.unitCost)) * l.qty;
    }
    return totals;
  }

  /**
   * Website lines have no batch yet (stock reservation is not wired), so the cost is ESTIMATED
   * from the product's most recently received batch. A product with no batch has no known cost.
   */
  private async webTotals(from: string, to: string): Promise<ChannelTotals> {
    const orders = await this.soldOrders(from, to);
    const totals = emptyTotals('website', orders.length);
    if (orders.length === 0) return totals;

    const lines = await this.db
      .select({
        productId: webOrderLines.productId,
        quantity: webOrderLines.quantity,
        lineTotal: webOrderLines.lineTotal,
      })
      .from(webOrderLines)
      .where(
        inArray(
          webOrderLines.webOrderId,
          orders.map((o) => o.id),
        ),
      );

    const productIds = [...new Set(lines.map((l) => l.productId))];
    const latestCost = new Map<string, number>();
    if (productIds.length > 0) {
      const batchRows = await this.db
        .select({ productId: batches.productId, purchasePrice: batches.purchasePrice })
        .from(batches)
        .where(inArray(batches.productId, productIds))
        .orderBy(desc(batches.receivedAt));
      // Newest first, so the first price seen for a product is its latest one.
      for (const b of batchRows) {
        if (!latestCost.has(b.productId))
          latestCost.set(b.productId, toCents(Number(b.purchasePrice)));
      }
    }

    for (const l of lines) {
      totals.units += l.quantity;
      totals.revenueCents += toCents(Number(l.lineTotal));
      const cost = latestCost.get(l.productId);
      if (cost === undefined) totals.linesWithoutCost += 1;
      else totals.costCents += cost * l.quantity;
    }
    return totals;
  }
}

/** A card order only counts once the money has arrived; a COD order counts straight away. */
function isPaidOrCod(o: Pick<OrderRow, 'paymentMethod' | 'paymentStatus'>): boolean {
  return (
    o.paymentMethod !== 'card' ||
    !(CARD_PAYMENT_STATUSES_NOT_PAID as readonly string[]).includes(o.paymentStatus)
  );
}

interface ChannelTotals {
  channel: SalesChannel;
  transactions: number;
  units: number;
  revenueCents: number;
  costCents: number;
  linesWithoutCost: number;
}

function emptyTotals(channel: SalesChannel, transactions: number): ChannelTotals {
  return { channel, transactions, units: 0, revenueCents: 0, costCents: 0, linesWithoutCost: 0 };
}

function percent(part: number, whole: number): number {
  return whole > 0 ? Number(((part / whole) * 100).toFixed(1)) : 0;
}
