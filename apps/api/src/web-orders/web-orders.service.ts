import { randomBytes } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { and, asc, count, desc, eq, inArray, like, sql } from 'drizzle-orm';
import { products, webOrderLines, webOrders } from '@jogylink/db';
import {
  canMoveWebOrder,
  COD_CASH_FROM,
  DISPATCHED_STATUSES,
  isDispatched,
  REASON_STATUSES,
  fromCents,
  initialPaymentStatus,
  nextCodCashStep,
  resolveRetailPriceCents,
  toCents,
  WEB_DELIVERY_CHARGE,
  type CodCashSummaryResponse,
  type WebOrderCodCashUpdate,
  type WebOrderCourierUpdate,
  type WebOrderCreate,
  type WebOrderCreatedResponse,
  type WebOrderLine,
  type WebOrderListQuery,
  type WebOrderListResponse,
  type WebOrderResponse,
  type WebOrderStatusUpdate,
  type WebOrderTrackResponse,
} from '@jogylink/shared';
import { DB, type Db } from '../db/db.module';
import { TooManyRequests } from './public-rate-limiter';
import { SettingsService } from '../settings/settings.service';
import { OrderSms } from './order-sms';

type OrderRow = typeof webOrders.$inferSelect;

/** COD orders whose cash is due: with the courier, or delivered. */
const COD_TO_COLLECT_STATUSES: readonly OrderRow['status'][] = [
  'handed_to_courier',
  'in_transit',
  'delivered',
];
type LineRow = typeof webOrderLines.$inferSelect;

const money = (cents: number): string => (cents / 100).toFixed(2);

/** Advisory-lock key for order numbering (any fixed number, unique to this purpose). */
const ORDER_NUMBER_LOCK = 802_001;

/**
 * The business's time zone: an order number carries the year as the shop sees it.
 * Same value as BUSINESS_TIMEZONE in the web app (and M6's business-day.ts once it lands).
 */
const BUSINESS_TIMEZONE = 'Asia/Colombo';

/**
 * At most this many web orders per Colombo business day, counted from the orders that exist.
 * Order numbers are WO-<year>-<5 digits> (99,999 a year) and 250 x 366 = 91,500, so the year's
 * numbers cannot run out. Far above Jogy's real web volume. Junk requests never reach this
 * count (they fail validation first) and a restart cannot reset it.
 * Widening the number to 6 digits (a migration) is the structural fix; until then this holds it.
 */
export const MAX_WEB_ORDERS_A_DAY = 250;
const cents = (value: string): number => toCents(Number(value));

/** 32 random bytes -> 43 URL-safe characters. Unguessable, so the tracking link is the secret. */
const newTrackingToken = (): string => randomBytes(32).toString('base64url');

/**
 * M8 — website orders.
 *
 * - Prices are never taken from the client: each line uses the product's RETAIL price, worked out
 *   here with the same two-price rule as the product list (M1), and copied onto the line.
 * - The order status only moves along WEB_ORDER_TRANSITIONS from @jogylink/shared.
 * - Tracking is by a random token, never by order number alone (V2, section 5.1).
 *
 * - The customer gets an SMS after the order is saved and at key steps (see order-sms.ts).
 *
 * Not yet: stock reservation at checkout (needs M4's stock tables).
 */
@Injectable()
export class WebOrdersService {
  private readonly logger = new Logger(WebOrdersService.name);

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(OrderSms) private readonly sms: OrderSms,
  ) {}

  async create(input: WebOrderCreate): Promise<WebOrderCreatedResponse> {
    const ids = input.items.map((i) => i.productId);
    const [found, markup] = await Promise.all([
      this.db.select().from(products).where(inArray(products.id, ids)),
      this.settings.get('retail_markup'),
    ]);
    const byId = new Map(found.map((p) => [p.id, p]));

    const lines = input.items.map((item) => {
      const product = byId.get(item.productId);
      if (!product || !product.active) {
        throw new BadRequestException(`Product ${item.productId} is not available`);
      }
      const unitCents = resolveRetailPriceCents({
        wholesaleCents: cents(product.wholesalePrice),
        defaultMarkup: markup,
        markupOverride: product.retailMarkupOverride,
      });
      return {
        productId: product.id,
        productName: product.name,
        quantity: item.quantity,
        unitCents,
        lineCents: unitCents * item.quantity,
      };
    });

    const subtotalCents = lines.reduce((sum, l) => sum + l.lineCents, 0);
    const deliveryCents = toCents(WEB_DELIVERY_CHARGE);

    const order = await this.db.transaction(async (tx) => {
      const orderNumber = await this.nextOrderNumber(tx);
      // Under the same advisory lock, so two checkouts cannot both slip past the ceiling.
      await this.enforceDailyCeiling(tx);
      const [row] = await tx
        .insert(webOrders)
        .values({
          orderNumber,
          trackingToken: newTrackingToken(),
          customerName: input.customerName,
          phone: input.phone,
          email: input.email ?? null,
          addressLine: input.addressLine,
          city: input.city,
          note: input.note ?? null,
          paymentMethod: input.paymentMethod,
          paymentStatus: initialPaymentStatus(input.paymentMethod),
          subtotal: money(subtotalCents),
          deliveryCharge: money(deliveryCents),
          total: money(subtotalCents + deliveryCents),
        })
        .returning();
      const lineRows = await tx
        .insert(webOrderLines)
        .values(
          lines.map((l) => ({
            webOrderId: row!.id,
            productId: l.productId,
            productName: l.productName,
            quantity: l.quantity,
            unitPrice: money(l.unitCents),
            lineTotal: money(l.lineCents),
          })),
        )
        .returning();
      return { row: row!, lineRows };
    });
    // After the commit, and without waiting: a slow SMS gateway must not slow checkout.
    void this.sms.notify(order.row);
    return {
      ...this.toTrack(order.row),
      trackingToken: order.row.trackingToken,
      subtotal: fromCents(cents(order.row.subtotal)),
      deliveryCharge: fromCents(cents(order.row.deliveryCharge)),
      lines: order.lineRows.map((l) => this.toLine(l)),
    };
  }

  async list(query: WebOrderListQuery): Promise<WebOrderListResponse> {
    const where = query.status ? eq(webOrders.status, query.status) : undefined;
    const [rows, [totalRow]] = await Promise.all([
      this.db
        .select()
        .from(webOrders)
        .where(where)
        .orderBy(desc(webOrders.createdAt), desc(webOrders.orderNumber))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
      this.db.select({ total: count() }).from(webOrders).where(where),
    ]);
    const lines = await this.linesFor(rows.map((r) => r.id));
    return {
      items: rows.map((r) => this.toResponse(r, lines.get(r.id) ?? [])),
      page: query.page,
      pageSize: query.pageSize,
      total: Number(totalRow?.total ?? 0),
    };
  }

  async get(id: string): Promise<WebOrderResponse> {
    const row = await this.find(id);
    const lines = await this.linesFor([id]);
    return this.toResponse(row, lines.get(id) ?? []);
  }

  /** Public tracking page (W7). Unknown token -> 404, with no hint whether the order exists. */
  async track(token: string): Promise<WebOrderTrackResponse> {
    const [row] = await this.db
      .select()
      .from(webOrders)
      .where(eq(webOrders.trackingToken, token))
      .limit(1);
    if (!row) throw new NotFoundException('Order not found');
    return this.toTrack(row);
  }

  /** Owner moves an order on (A8). Only moves allowed by the status engine are accepted. */
  async updateStatus(id: string, input: WebOrderStatusUpdate): Promise<WebOrderResponse> {
    const current = await this.find(id);
    if (!canMoveWebOrder(current.status, input.status)) {
      throw new ConflictException(
        `An order that is "${current.status}" cannot be moved to "${input.status}"`,
      );
    }

    // The schema has already refused courier details outside handover and a reason outside
    // cancel / failed delivery, so nothing sent here is dropped.
    const changes: Partial<typeof webOrders.$inferInsert> = {
      status: input.status,
      updatedAt: new Date(),
      statusReason: (REASON_STATUSES as readonly string[]).includes(input.status)
        ? input.reason
        : null,
    };
    // statusReason is the reason for the status the order is in now:
    // - set when cancelling or recording a failed delivery;
    // - cleared when the order moves on normally (a delivered order never says "Nobody home");
    // - KEPT when a failed delivery ends as returned, because then it is still the reason the
    //   order ended where it did (refund, courier dispute). Full history is for a later
    //   status-history table.
    if (current.status === 'delivery_failed' && input.status === 'returned') {
      delete changes.statusReason;
    }
    if (input.status === 'handed_to_courier') {
      changes.courierName = input.courierName;
      changes.trackingNumber = input.trackingNumber;
      changes.courierTrackingUrl = input.courierTrackingUrl ?? null;
    }

    // "where status = current" stops two owners' clicks from both applying.
    const [row] = await this.db
      .update(webOrders)
      .set(changes)
      .where(and(eq(webOrders.id, id), eq(webOrders.status, current.status)))
      .returning();
    if (!row) throw new ConflictException('The order was changed by someone else. Reload it.');
    void this.sms.notify(row);

    const lines = await this.linesFor([id]);
    return this.toResponse(row, lines.get(id) ?? []);
  }

  /**
   * Owner corrects courier details after handover (a mistyped tracking number, a changed courier).
   * Only while the parcel is, or was, with the courier; the status does not change.
   */
  async updateCourier(id: string, input: WebOrderCourierUpdate): Promise<WebOrderResponse> {
    const current = await this.find(id);
    if (!isDispatched(current.status)) {
      throw new ConflictException(
        `Courier details can be changed only after the order is handed to the courier (it is "${current.status}")`,
      );
    }
    const changes: Partial<typeof webOrders.$inferInsert> = { updatedAt: new Date() };
    if (input.courierName !== undefined) changes.courierName = input.courierName;
    if (input.trackingNumber !== undefined) changes.trackingNumber = input.trackingNumber;
    if (input.courierTrackingUrl !== undefined)
      changes.courierTrackingUrl = input.courierTrackingUrl;

    const [row] = await this.db
      .update(webOrders)
      .set(changes)
      .where(and(eq(webOrders.id, id), inArray(webOrders.status, [...DISPATCHED_STATUSES])))
      .returning();
    if (!row) throw new ConflictException('The order was changed by someone else. Reload it.');
    // The customer was texted the old details; send the corrected ones (deliberate, see
    // courierChangedSmsText).
    void this.sms.notifyCourierChanged(row);

    const lines = await this.linesFor([id]);
    return this.toResponse(row, lines.get(id) ?? []);
  }

  /**
   * Owner records the cash for a cash-on-delivery order (A8): collected by the courier once the
   * order is delivered, then remitted when the courier pays Jogy. One step at a time.
   */
  async updateCodCash(id: string, input: WebOrderCodCashUpdate): Promise<WebOrderResponse> {
    const current = await this.find(id);
    if (current.paymentMethod !== 'cod') {
      throw new ConflictException('Only a cash on delivery order has cash to collect');
    }
    if (nextCodCashStep(current) !== input.status) {
      throw new ConflictException(
        input.status === 'collected'
          ? `Cash can be marked collected only for a delivered order whose cash is not yet collected (it is "${current.status}", payment "${current.paymentStatus}")`
          : `Cash can be marked paid to Jogy only after it is collected (payment is "${current.paymentStatus}")`,
      );
    }

    // "where payment status = the one it must come from" stops a double click applying twice.
    const [row] = await this.db
      .update(webOrders)
      .set({ paymentStatus: input.status, updatedAt: new Date() })
      .where(and(eq(webOrders.id, id), eq(webOrders.paymentStatus, COD_CASH_FROM[input.status])))
      .returning();
    if (!row) throw new ConflictException('The order was changed by someone else. Reload it.');

    const lines = await this.linesFor([id]);
    return this.toResponse(row, lines.get(id) ?? []);
  }

  /** Where the COD cash is now: still to collect, owed by the courier, or paid to Jogy. */
  async codCashSummary(): Promise<CodCashSummaryResponse> {
    const rows = await this.db
      .select({
        status: webOrders.status,
        paymentStatus: webOrders.paymentStatus,
        total: webOrders.total,
      })
      .from(webOrders)
      .where(
        and(
          eq(webOrders.paymentMethod, 'cod'),
          inArray(webOrders.paymentStatus, ['awaiting_collection', 'collected', 'remitted']),
        ),
      );

    const sums = {
      toCollect: { orders: 0, cents: 0 },
      courierOwes: { orders: 0, cents: 0 },
      remitted: { orders: 0, cents: 0 },
    };
    for (const r of rows) {
      const key =
        r.paymentStatus === 'remitted'
          ? 'remitted'
          : r.paymentStatus === 'collected'
            ? 'courierOwes'
            : COD_TO_COLLECT_STATUSES.includes(r.status)
              ? 'toCollect'
              : null;
      if (!key) continue;
      sums[key].orders += 1;
      sums[key].cents += toCents(Number(r.total));
    }
    const out = (k: keyof typeof sums) => ({
      orders: sums[k].orders,
      amount: fromCents(sums[k].cents),
    });
    return {
      toCollect: out('toCollect'),
      courierOwes: out('courierOwes'),
      remitted: out('remitted'),
    };
  }

  // ---------- helpers ----------

  private async find(id: string): Promise<OrderRow> {
    const [row] = await this.db.select().from(webOrders).where(eq(webOrders.id, id)).limit(1);
    if (!row) throw new NotFoundException('Order not found');
    return row;
  }

  /**
   * The global daily ceiling (see MAX_WEB_ORDERS_A_DAY). Counts today's orders in the Colombo
   * business day, the same day boundary nextOrderNumber uses for the year.
   */
  private async enforceDailyCeiling(tx: Pick<Db, 'select'>): Promise<void> {
    const tz = BUSINESS_TIMEZONE; // bound as a parameter, not pasted into the SQL
    const [today] = await tx
      .select({
        n: sql<number>`count(*)::int`,
        secondsLeft: sql<number>`ceil(extract(epoch from ((date_trunc('day', now() at time zone ${tz}) + interval '1 day') at time zone ${tz}) - now()))::int`,
      })
      .from(webOrders)
      .where(
        sql`${webOrders.createdAt} >= date_trunc('day', now() at time zone ${tz}) at time zone ${tz}`,
      );
    if (today!.n >= MAX_WEB_ORDERS_A_DAY) {
      // Nobody can order online until tomorrow: make sure someone can find out why.
      this.logger.warn(
        `Daily web-order ceiling (${MAX_WEB_ORDERS_A_DAY}) reached; refusing checkouts until midnight Colombo time`,
      );
      throw new TooManyRequests(Math.max(1, today!.secondsLeft), true);
    }
  }

  /**
   * Next WO-<year>-<5 digits>, inside the checkout transaction.
   * A transaction-scoped advisory lock makes concurrent checkouts take numbers one at a time,
   * so there is no read-then-insert race and no retry. pg_advisory_XACT_lock (not the session
   * lock) is released by COMMIT, so it stays correct behind Neon's transaction-mode pooler.
   *
   * REQUIRES READ COMMITTED (Postgres's default, and what this app uses): the MAX read below must
   * take a fresh snapshot after the lock is granted, so it sees the number the previous holder
   * committed. Under REPEATABLE READ / SERIALIZABLE the snapshot is fixed at the lock statement,
   * two orders could get the same number, and the unique index would turn that into a 500.
   * Do not raise the isolation level of this transaction without changing this allocation.
   *
   * The year comes from the database clock (the same clock as created_at), read in the business
   * time zone, so it is pinned by the code rather than by the server's TimeZone setting and an
   * order placed on 1 January in Colombo is numbered for the new year.
   */
  private async nextOrderNumber(tx: Pick<Db, 'execute' | 'select'>): Promise<string> {
    await tx.execute(sql`select pg_advisory_xact_lock(${ORDER_NUMBER_LOCK})`);
    const [clock] = await tx
      .select({
        year: sql<number>`extract(year from now() at time zone ${BUSINESS_TIMEZONE})::int`,
      })
      .from(sql`(select 1) as clock`);
    const prefix = `WO-${clock!.year}-`;
    const [last] = await tx
      .select({ orderNumber: webOrders.orderNumber })
      .from(webOrders)
      .where(like(webOrders.orderNumber, `${prefix}%`))
      .orderBy(desc(webOrders.orderNumber))
      .limit(1);
    const next = last ? Number(last.orderNumber.slice(prefix.length)) + 1 : 1;
    if (next > 99_999) throw new ConflictException('Order numbers for this year are used up');
    return `${prefix}${String(next).padStart(5, '0')}`;
  }

  private async linesFor(orderIds: string[]): Promise<Map<string, LineRow[]>> {
    const map = new Map<string, LineRow[]>();
    if (orderIds.length === 0) return map;
    const rows = await this.db
      .select()
      .from(webOrderLines)
      .where(inArray(webOrderLines.webOrderId, orderIds))
      .orderBy(asc(webOrderLines.productName));
    for (const r of rows) map.set(r.webOrderId, [...(map.get(r.webOrderId) ?? []), r]);
    return map;
  }

  private toLine(l: LineRow): WebOrderLine {
    return {
      productId: l.productId,
      productName: l.productName,
      quantity: l.quantity,
      unitPrice: fromCents(cents(l.unitPrice)),
      lineTotal: fromCents(cents(l.lineTotal)),
    };
  }

  private toTrack(r: OrderRow): WebOrderTrackResponse {
    return {
      orderNumber: r.orderNumber,
      status: r.status,
      paymentMethod: r.paymentMethod,
      paymentStatus: r.paymentStatus,
      total: fromCents(cents(r.total)),
      courierName: r.courierName,
      trackingNumber: r.trackingNumber,
      courierTrackingUrl: r.courierTrackingUrl,
      updatedAt: r.updatedAt,
    };
  }

  private toResponse(r: OrderRow, lines: LineRow[]): WebOrderResponse {
    return {
      id: r.id,
      orderNumber: r.orderNumber,
      status: r.status,
      customerName: r.customerName,
      phone: r.phone,
      email: r.email,
      addressLine: r.addressLine,
      city: r.city,
      note: r.note,
      paymentMethod: r.paymentMethod,
      paymentStatus: r.paymentStatus,
      subtotal: fromCents(cents(r.subtotal)),
      deliveryCharge: fromCents(cents(r.deliveryCharge)),
      total: fromCents(cents(r.total)),
      courierName: r.courierName,
      trackingNumber: r.trackingNumber,
      courierTrackingUrl: r.courierTrackingUrl,
      statusReason: r.statusReason,
      lines: lines.map((l) => this.toLine(l)),
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
    };
  }
}
