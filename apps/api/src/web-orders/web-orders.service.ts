import { randomBytes } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, asc, count, desc, eq, inArray, like } from 'drizzle-orm';
import { products, webOrderLines, webOrders } from '@jogylink/db';
import {
  canMoveWebOrder,
  fromCents,
  initialPaymentStatus,
  resolveRetailPriceCents,
  toCents,
  WEB_DELIVERY_CHARGE,
  type WebOrderCreate,
  type WebOrderCreatedResponse,
  type WebOrderLine,
  type WebOrderListQuery,
  type WebOrderListResponse,
  type WebOrderResponse,
  type WebOrderStatusUpdate,
  type WebOrderTrackResponse,
} from '@jogylink/shared';
import { isUniqueViolation } from '../common/db-errors';
import { DB, type Db } from '../db/db.module';
import { SettingsService } from '../settings/settings.service';
import { OrderSms } from './order-sms';

type OrderRow = typeof webOrders.$inferSelect;
type LineRow = typeof webOrderLines.$inferSelect;

const money = (cents: number): string => (cents / 100).toFixed(2);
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

    // Two customers can check out at the same moment and get the same next number.
    // The unique index catches it; we simply try again with a fresh number.
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        const order = await this.db.transaction(async (tx) => {
          const orderNumber = await this.nextOrderNumber(tx);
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
      } catch (err) {
        if (!isUniqueViolation(err)) throw err;
      }
    }
    throw new ConflictException('Could not place the order. Please try again.');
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

    const changes: Partial<typeof webOrders.$inferInsert> = {
      status: input.status,
      updatedAt: new Date(),
    };
    if (input.status === 'handed_to_courier') {
      changes.courierName = input.courierName;
      changes.trackingNumber = input.trackingNumber;
    }
    if (input.courierTrackingUrl !== undefined)
      changes.courierTrackingUrl = input.courierTrackingUrl;
    if (input.reason !== undefined) changes.statusReason = input.reason;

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

  // ---------- helpers ----------

  private async find(id: string): Promise<OrderRow> {
    const [row] = await this.db.select().from(webOrders).where(eq(webOrders.id, id)).limit(1);
    if (!row) throw new NotFoundException('Order not found');
    return row;
  }

  /** Next WO-<year>-<5 digits> for this calendar year. */
  private async nextOrderNumber(tx: Pick<Db, 'select'>): Promise<string> {
    const year = new Date().getFullYear();
    const prefix = `WO-${year}-`;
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
      lines: lines.map((l) => this.toLine(l)),
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
    };
  }
}
