import type { Cents, UnitType } from '@jogylink/shared';
import { Outbox } from './outbox';
import {
  PAYMENT_METHODS,
  type CachedProduct,
  type CachedShop,
  type PaymentInput,
  type ReturnInput,
  type RouteListShop,
  type RouteShop,
  type SaleInput,
  type StoredSale,
  type StoredSaleLine,
  type SyncResult,
} from './records';
import type { RejectedEvent, SqliteDriver, SqlValue, SyncStatus } from './types';

/** A return the server already accepted, whose picture is still only on this phone. */
export interface PendingReturnPhoto {
  uuid: string;
  photoPath: string;
  photoSha256: string;
}

/** A queued return joined to whatever shop and product the phone still has cached. */
export interface UnsyncedReturnTarget {
  uuid: string;
  payload: string;
  shopId: string;
  productId: string;
  returnUnit: string;
  quantityReturned: number;
  unitsPerPack: number | null;
  isPartial: boolean;
  productSku: string | null;
  shopCode: string | null;
}

/** The shop, product and credit a queued return should carry so the server will accept it. */
export interface ReturnRetarget {
  uuid: string;
  shopId: string;
  productId: string;
  creditCents: number;
  payload: unknown;
}

/**
 * What every POS screen uses, and the only way M4, M5 and M7 touch storage.
 *
 * The contract is the one agreed in docs/sync.md. Nothing here needs a network: a sale is written
 * and its receipt printed with no signal, and the outbox worries about the server later.
 */
export interface PosRepository {
  /** Writes a sale, its lines, any cash taken, and the outbox events, all or nothing. */
  saveSale(sale: SaleInput): Promise<void>;
  /** Writes a return and its outbox event. */
  saveReturn(ret: ReturnInput): Promise<void>;
  /** Writes a payment against a shop's balance and its outbox event. */
  savePayment(payment: PaymentInput): Promise<void>;
  /** Today's route in visit order, each shop with the balance to show the worker. */
  getRouteShops(routeId: string): Promise<RouteShop[]>;
  /**
   * Every cached shop for the route list, by route then visit order, each marked with whether
   * this device has billed it since `since`. Pass the start of the rider’s day.
   */
  getRouteList(since: Date): Promise<RouteListShop[]>;
  /** What the shop owes, including what this device has not managed to send yet. */
  getBalance(shopId: string): Promise<Cents>;
  /** For the reprint on A7. Returns null if this device has no such sale. */
  getSale(uuid: string): Promise<StoredSale | null>;
  /** The price list for billing. Inactive products are left out. */
  getProducts(): Promise<CachedProduct[]>;
  /** What the sync status screen, the banner and the sign-out guard read. */
  getSyncStatus(): Promise<SyncStatus>;
  /** Everything not yet on the server, refused events included. Blocks signing out. */
  getUnsentCount(): Promise<number>;
  /** The events the server refused, for the sync status screen. Never auto-retried. */
  getRejectedEvents(limit?: number): Promise<RejectedEvent[]>;
  /** Puts refused events back in the queue. Only ever from an explicit action by a person. */
  retryRejected(uuids?: readonly string[]): Promise<number>;
  /**
   * Deletes unsynced returns the server will never accept: a payload below v2, or a shop or
   * product that is not in the cache (the old demo catalog). Nothing already confirmed is touched.
   */
  discardUnsyncedLegacyReturns(): Promise<number>;
  /**
   * Returns the server has accepted, whose photo file is still only on this phone.
   * The hash went with the return; the picture itself has not.
   */
  getReturnsAwaitingPhoto(): Promise<PendingReturnPhoto[]>;
  /** The office stored this return's photo. Do not upload it again. */
  markPhotoUploaded(uuid: string): Promise<void>;
  /** The server no longer has this return (it was restarted). Send the return again. */
  requeueReturn(uuid: string): Promise<void>;
  /** Unsynced returns, including ones the server refused, with the cached shop code and product sku. */
  listUnsyncedReturnTargets(): Promise<UnsyncedReturnTarget[]>;
  /**
   * Points a queued return at the shop and product the server has now, and puts it back in the
   * queue. The sale link is cleared because that bill was for the old product id.
   */
  rewriteUnsyncedReturn(update: ReturnRetarget): Promise<void>;
  /** Drops cached products the server no longer has, except ones an unsent return still names. */
  forgetProductsExcept(ids: readonly string[]): Promise<void>;
  /**
   * Applies a successful sync: confirmations and fresh cached rows, in one transaction.
   *
   * Returns how many events this actually moved from pending to synced, which is not the length
   * of `acceptedUuids`: a server may name an event it already confirmed, or one this device has
   * never heard of. The sync engine needs the real number to know whether it is making progress.
   */
  applySyncResult(result: SyncResult): Promise<{ confirmed: number }>;
}

/**
 * Every unsynced event on this device, as a signed amount against a shop's balance: a sale adds
 * to what the shop owes, a payment and a return credit reduce it.
 *
 * Used as a CTE. It is the difference between the balance the server last reported and the truth,
 * which is why the cached balance is only ever refreshed in the same transaction that marks
 * events synced — otherwise an event could be counted in both.
 */
const PENDING_BALANCE_DELTA = `
  SELECT s.shop_id AS shop_id, s.total_cents AS delta
    FROM sale s JOIN outbox o ON o.uuid = s.uuid
   WHERE o.synced_at IS NULL
   UNION ALL
  SELECT p.shop_id AS shop_id, -p.amount_cents AS delta
    FROM payment p JOIN outbox o ON o.uuid = p.uuid
   WHERE o.synced_at IS NULL
   UNION ALL
  SELECT r.shop_id AS shop_id, -r.credit_cents AS delta
    FROM "return" r JOIN outbox o ON o.uuid = r.uuid
   WHERE o.synced_at IS NULL`;

export interface PosRepositoryOptions {
  /** The clock, injectable so the tests do not depend on wall time. */
  now?: () => number;
  outbox?: Outbox;
}

export class SqlitePosRepository implements PosRepository {
  private readonly now: () => number;
  private readonly outbox: Outbox;

  constructor(
    private readonly db: SqliteDriver,
    options: PosRepositoryOptions = {},
  ) {
    this.now = options.now ?? (() => Date.now());
    this.outbox = options.outbox ?? new Outbox(db, { now: this.now });
  }

  async saveSale(sale: SaleInput): Promise<void> {
    validateSale(sale);

    await this.db.transaction(async () => {
      const inserted = await this.db.run(
        `INSERT INTO sale (uuid, shop_id, user_id, sold_at, total_cents, note, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (uuid) DO NOTHING;`,
        [
          sale.uuid,
          sale.shopId,
          sale.userId,
          sale.soldAt.getTime(),
          sale.totalCents,
          sale.note ?? null,
          this.now(),
        ],
      );

      // Already here: the worker pressed the button twice, or the screen retried. The sale that
      // was recorded first stands, and nothing is written again.
      if (inserted.changes === 0) return;

      for (const [index, line] of sale.lines.entries()) {
        await this.db.run(
          `INSERT INTO sale_line (sale_uuid, line_no, product_id, batch_id, unit_type,
                                  quantity, unit_price_cents, line_total_cents)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?);`,
          [
            sale.uuid,
            index + 1,
            line.productId,
            line.batchId ?? null,
            line.unitType,
            line.quantity,
            line.unitPriceCents,
            line.lineTotalCents,
          ],
        );
      }

      await this.outbox.append({ uuid: sale.uuid, type: 'sale', payload: saleEvent(sale) });

      if (sale.payment) await this.writePayment(sale.payment);
    });
  }

  async savePayment(payment: PaymentInput): Promise<void> {
    validatePayment(payment);
    await this.db.transaction(() => this.writePayment(payment));
  }

  async saveReturn(ret: ReturnInput): Promise<void> {
    validateReturn(ret);

    await this.db.transaction(async () => {
      const inserted = await this.db.run(
        `INSERT INTO "return" (uuid, shop_id, product_id, batch_id, sale_uuid, sale_line_no,
                               return_unit, quantity_returned, units_per_pack, is_partial,
                               credit_cents, reason, note, photo_path, photo_sha256,
                               signature_received, signer_name, signature_refused_reason,
                               returned_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (uuid) DO NOTHING;`,
        [
          ret.uuid,
          ret.shopId,
          ret.productId,
          ret.batchId ?? null,
          ret.saleUuid ?? null,
          ret.saleLineNo ?? null,
          ret.returnUnit,
          ret.quantityReturned,
          ret.unitsPerPack ?? null,
          ret.isPartial ? 1 : 0,
          ret.creditCents,
          ret.reason,
          ret.note ?? null,
          ret.photoPath ?? null,
          ret.photoSha256 ?? null,
          ret.signatureReceived ? 1 : 0,
          ret.signerName ?? null,
          ret.signatureRefusedReason ?? null,
          ret.returnedAt.getTime(),
          this.now(),
        ],
      );
      if (inserted.changes === 0) return;

      await this.outbox.append({ uuid: ret.uuid, type: 'return', payload: returnEvent(ret) });
    });
  }

  /**
   * The route list. Shops the owner has switched off are left out — no new business goes to them
   * — but anything already sold to them still counts towards their balance.
   */
  async getRouteShops(routeId: string): Promise<RouteShop[]> {
    const rows = await this.db.all<ShopRow>(
      `WITH pending AS (${PENDING_BALANCE_DELTA})
       SELECT s.id, s.code, s.name, s.phone, s.address, s.locality, s.credit_limit_cents,
              s.route_id, s.visit_order, s.is_active, s.server_balance_cents,
              s.server_balance_cents
                + COALESCE((SELECT SUM(delta) FROM pending WHERE pending.shop_id = s.id), 0)
                AS balance_cents
         FROM shop s
        WHERE s.route_id = ? AND s.is_active = 1
        ORDER BY s.visit_order, s.name;`,
      [routeId],
    );
    return rows.map(toRouteShop);
  }

  /**
   * The route list screen.
   *
   * Shops with no route come last rather than being dropped: the owner can add a shop without
   * putting it on a round yet, and a rider standing in front of it still needs to bill it.
   */
  async getRouteList(since: Date): Promise<RouteListShop[]> {
    const rows = await this.db.all<ShopRow & { billed_today: number }>(
      `WITH pending AS (${PENDING_BALANCE_DELTA})
       SELECT s.id, s.code, s.name, s.phone, s.address, s.locality, s.credit_limit_cents,
              s.route_id, s.visit_order, s.is_active, s.server_balance_cents,
              s.server_balance_cents
                + COALESCE((SELECT SUM(delta) FROM pending WHERE pending.shop_id = s.id), 0)
                AS balance_cents,
              EXISTS (SELECT 1 FROM sale sa WHERE sa.shop_id = s.id AND sa.sold_at >= ?)
                AS billed_today
         FROM shop s
        WHERE s.is_active = 1
        ORDER BY s.route_id IS NULL, s.route_id, s.visit_order, s.name;`,
      [since.getTime()],
    );
    return rows.map((row) => ({ ...toRouteShop(row), billedToday: row.billed_today === 1 }));
  }

  async getBalance(shopId: string): Promise<Cents> {
    // A shop can be billed before the cache has ever seen it (the owner added it mid-route), so
    // a missing cached row counts as a server balance of zero rather than an error.
    const [row] = await this.db.all<{ balance_cents: number }>(
      `WITH pending AS (${PENDING_BALANCE_DELTA})
       SELECT COALESCE((SELECT server_balance_cents FROM shop WHERE id = ?), 0)
            + COALESCE((SELECT SUM(delta) FROM pending WHERE pending.shop_id = ?), 0)
              AS balance_cents;`,
      [shopId, shopId],
    );
    return row?.balance_cents ?? 0;
  }

  async getSale(uuid: string): Promise<StoredSale | null> {
    const [sale] = await this.db.all<{
      uuid: string;
      shop_id: string;
      user_id: string;
      sold_at: number;
      total_cents: number;
      note: string | null;
      synced_at: number | null;
    }>(
      `SELECT s.uuid, s.shop_id, s.user_id, s.sold_at, s.total_cents, s.note, o.synced_at
         FROM sale s LEFT JOIN outbox o ON o.uuid = s.uuid
        WHERE s.uuid = ?;`,
      [uuid],
    );
    if (!sale) return null;

    const lines = await this.db.all<{
      product_id: string;
      batch_id: string | null;
      unit_type: string;
      quantity: number;
      unit_price_cents: number;
      line_total_cents: number;
    }>(
      `SELECT product_id, batch_id, unit_type, quantity, unit_price_cents, line_total_cents
         FROM sale_line WHERE sale_uuid = ? ORDER BY line_no;`,
      [uuid],
    );

    return {
      uuid: sale.uuid,
      shopId: sale.shop_id,
      userId: sale.user_id,
      soldAt: new Date(sale.sold_at),
      totalCents: sale.total_cents,
      note: sale.note,
      syncedAt: sale.synced_at == null ? null : new Date(sale.synced_at),
      lines: lines.map((line): StoredSaleLine => ({
        productId: line.product_id,
        batchId: line.batch_id,
        unitType: line.unit_type as UnitType,
        quantity: line.quantity,
        unitPriceCents: line.unit_price_cents,
        lineTotalCents: line.line_total_cents,
      })),
    };
  }

  async getProducts(): Promise<CachedProduct[]> {
    const rows = await this.db.all<{
      id: string;
      sku: string;
      name: string;
      unit_type: string;
      wholesale_price_cents: number;
      active: number;
    }>(
      `SELECT id, sku, name, unit_type, wholesale_price_cents, active
         FROM product WHERE active = 1 ORDER BY name;`,
    );
    return rows.map((row) => ({
      id: row.id,
      sku: row.sku,
      name: row.name,
      unitType: row.unit_type as UnitType,
      wholesalePriceCents: row.wholesale_price_cents,
      active: row.active === 1,
    }));
  }

  getSyncStatus(): Promise<SyncStatus> {
    return this.outbox.status();
  }

  getUnsentCount(): Promise<number> {
    return this.outbox.unsentCount();
  }

  getRejectedEvents(limit?: number): Promise<RejectedEvent[]> {
    return this.outbox.rejected(limit);
  }

  retryRejected(uuids?: readonly string[]): Promise<number> {
    return this.outbox.clearRejections(uuids);
  }

  async discardUnsyncedLegacyReturns(): Promise<number> {
    const rows = await this.db.all<{
      uuid: string;
      payload: string;
      shop_id: string | null;
      product_id: string | null;
    }>(
      `SELECT o.uuid, o.payload, r.shop_id, r.product_id
         FROM outbox o
         LEFT JOIN "return" r ON r.uuid = o.uuid
        WHERE o.event_type = 'return' AND o.synced_at IS NULL;`,
    );
    const knownShops = new Set(
      (await this.db.all<{ id: string }>('SELECT id FROM shop;')).map((row) => row.id),
    );
    const knownProducts = new Set(
      (await this.db.all<{ id: string }>('SELECT id FROM product;')).map((row) => row.id),
    );
    const stale = rows.filter((row) => {
      if (isLegacyReturnPayload(row.payload)) return true;
      if (row.shop_id == null || row.product_id == null) return false;
      return !knownShops.has(row.shop_id) || !knownProducts.has(row.product_id);
    });
    if (stale.length === 0) return 0;

    await this.db.transaction(async () => {
      for (const row of stale) {
        await this.db.run(`DELETE FROM outbox WHERE uuid = ? AND synced_at IS NULL;`, [row.uuid]);
        await this.db.run(`DELETE FROM "return" WHERE uuid = ?;`, [row.uuid]);
      }
    });
    return stale.length;
  }

  async getReturnsAwaitingPhoto(): Promise<PendingReturnPhoto[]> {
    const rows = await this.db.all<{
      uuid: string;
      photo_path: string;
      photo_sha256: string;
    }>(
      `SELECT r.uuid, r.photo_path, r.photo_sha256
         FROM "return" r
         INNER JOIN outbox o ON o.uuid = r.uuid
        WHERE o.event_type = 'return'
          AND o.synced_at IS NOT NULL
          AND o.rejected_at IS NULL
          AND r.photo_path IS NOT NULL
          AND r.photo_sha256 IS NOT NULL
          AND r.photo_uploaded_at IS NULL;`,
    );
    return rows.map((row) => ({
      uuid: row.uuid,
      photoPath: row.photo_path,
      photoSha256: row.photo_sha256,
    }));
  }

  async markPhotoUploaded(uuid: string): Promise<void> {
    await this.db.run(`UPDATE "return" SET photo_uploaded_at = ? WHERE uuid = ?;`, [
      this.now(),
      uuid,
    ]);
  }

  async requeueReturn(uuid: string): Promise<void> {
    await this.db.run(
      `UPDATE outbox SET synced_at = NULL
        WHERE uuid = ? AND event_type = 'return' AND rejected_at IS NULL;`,
      [uuid],
    );
  }

  async listUnsyncedReturnTargets(): Promise<UnsyncedReturnTarget[]> {
    const rows = await this.db.all<{
      uuid: string;
      payload: string;
      shop_id: string;
      product_id: string;
      return_unit: string;
      quantity_returned: number;
      units_per_pack: number | null;
      is_partial: number;
      product_sku: string | null;
      shop_code: string | null;
    }>(
      `SELECT o.uuid, o.payload, r.shop_id, r.product_id, r.return_unit, r.quantity_returned,
              r.units_per_pack, r.is_partial, p.sku AS product_sku, s.code AS shop_code
         FROM outbox o
         JOIN "return" r ON r.uuid = o.uuid
         LEFT JOIN product p ON p.id = r.product_id
         LEFT JOIN shop s ON s.id = r.shop_id
        WHERE o.event_type = 'return' AND o.synced_at IS NULL;`,
    );
    return rows.map((row) => ({
      uuid: row.uuid,
      payload: row.payload,
      shopId: row.shop_id,
      productId: row.product_id,
      returnUnit: row.return_unit,
      quantityReturned: row.quantity_returned,
      unitsPerPack: row.units_per_pack,
      isPartial: row.is_partial === 1,
      productSku: row.product_sku,
      shopCode: row.shop_code,
    }));
  }

  async rewriteUnsyncedReturn(update: ReturnRetarget): Promise<void> {
    await this.db.transaction(async () => {
      await this.db.run(
        `UPDATE "return"
            SET shop_id = ?, product_id = ?, credit_cents = ?,
                sale_uuid = NULL, sale_line_no = NULL
          WHERE uuid = ?;`,
        [update.shopId, update.productId, update.creditCents, update.uuid],
      );
      await this.db.run(
        `UPDATE outbox
            SET payload = ?, rejected_at = NULL, rejection_reason = NULL, last_error = NULL
          WHERE uuid = ? AND event_type = 'return' AND synced_at IS NULL;`,
        [JSON.stringify(update.payload), update.uuid],
      );
    });
  }

  async forgetProductsExcept(ids: readonly string[]): Promise<void> {
    if (ids.length === 0) return;
    const placeholders = ids.map(() => '?').join(', ');
    await this.db.run(
      `DELETE FROM product
        WHERE id NOT IN (${placeholders})
          AND id NOT IN (
            SELECT r.product_id FROM "return" r
            JOIN outbox o ON o.uuid = r.uuid
            WHERE o.synced_at IS NULL AND r.product_id IS NOT NULL
          );`,
      [...ids],
    );
  }

  /**
   * Confirmations and fresh cached rows land together or not at all. That is what keeps a
   * balance honest: the moment an event stops counting as pending, the cached balance that now
   * includes it is already in place.
   */
  async applySyncResult(result: SyncResult): Promise<{ confirmed: number }> {
    return this.db.transaction(async () => {
      const confirmed = await this.outbox.markSynced(result.acceptedUuids);

      const refreshedAt = this.now();
      for (const shop of result.shops ?? []) await this.cacheShop(shop, refreshedAt);
      for (const product of result.products ?? []) await this.cacheProduct(product, refreshedAt);

      return { confirmed };
    });
  }

  private async writePayment(payment: PaymentInput): Promise<void> {
    const inserted = await this.db.run(
      `INSERT INTO payment (uuid, shop_id, amount_cents, method, received_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (uuid) DO NOTHING;`,
      [
        payment.uuid,
        payment.shopId,
        payment.amountCents,
        payment.method,
        payment.receivedAt.getTime(),
        this.now(),
      ],
    );
    if (inserted.changes === 0) return;

    await this.outbox.append({
      uuid: payment.uuid,
      type: 'payment',
      payload: paymentEvent(payment),
    });
  }

  private async cacheShop(shop: CachedShop, refreshedAt: number): Promise<void> {
    await this.db.run(
      `INSERT INTO shop (id, code, name, phone, address, locality, credit_limit_cents,
                         route_id, visit_order, is_active, server_balance_cents, refreshed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET
         code                 = excluded.code,
         name                 = excluded.name,
         phone                = excluded.phone,
         address              = excluded.address,
         locality             = excluded.locality,
         credit_limit_cents   = excluded.credit_limit_cents,
         route_id             = excluded.route_id,
         visit_order          = excluded.visit_order,
         is_active            = excluded.is_active,
         server_balance_cents = excluded.server_balance_cents,
         refreshed_at         = excluded.refreshed_at;`,
      [
        shop.id,
        shop.code,
        shop.name,
        shop.phone ?? null,
        shop.address ?? null,
        shop.locality ?? null,
        shop.creditLimitCents,
        shop.routeId ?? null,
        shop.visitOrder ?? null,
        shop.isActive ? 1 : 0,
        shop.serverBalanceCents,
        refreshedAt,
      ],
    );
  }

  private async cacheProduct(product: CachedProduct, refreshedAt: number): Promise<void> {
    await this.db.run(
      `INSERT INTO product (id, sku, name, unit_type, wholesale_price_cents, active, refreshed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET
         sku                   = excluded.sku,
         name                  = excluded.name,
         unit_type             = excluded.unit_type,
         wholesale_price_cents = excluded.wholesale_price_cents,
         active                = excluded.active,
         refreshed_at          = excluded.refreshed_at;`,
      [
        product.id,
        product.sku,
        product.name,
        product.unitType,
        product.wholesalePriceCents,
        product.active ? 1 : 0,
        refreshedAt,
      ] satisfies SqlValue[],
    );
  }
}

/** Opens the facade over an already-migrated device database. */
export function createPosRepository(
  db: SqliteDriver,
  options: PosRepositoryOptions = {},
): PosRepository {
  return new SqlitePosRepository(db, options);
}

interface ShopRow {
  id: string;
  code: string;
  name: string;
  phone: string | null;
  address: string | null;
  locality: string | null;
  credit_limit_cents: number;
  route_id: string | null;
  visit_order: number | null;
  is_active: number;
  server_balance_cents: number;
  balance_cents: number;
}

function toRouteShop(row: ShopRow): RouteShop {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    phone: row.phone,
    address: row.address,
    locality: row.locality,
    creditLimitCents: row.credit_limit_cents,
    routeId: row.route_id,
    visitOrder: row.visit_order,
    isActive: row.is_active === 1,
    serverBalanceCents: row.server_balance_cents,
    balanceCents: row.balance_cents,
  };
}

/*
 * The outbox payloads: what the sync engine will POST. Dates go out as ISO strings and the
 * version marker lets the server tell an older device's events apart from a newer one's.
 */

function saleEvent(sale: SaleInput) {
  return {
    v: 1,
    uuid: sale.uuid,
    shopId: sale.shopId,
    userId: sale.userId,
    soldAt: sale.soldAt.toISOString(),
    totalCents: sale.totalCents,
    note: sale.note ?? null,
    lines: sale.lines.map((line, index) => ({
      lineNo: index + 1,
      productId: line.productId,
      batchId: line.batchId ?? null,
      unitType: line.unitType,
      quantity: line.quantity,
      unitPriceCents: line.unitPriceCents,
      lineTotalCents: line.lineTotalCents,
    })),
  };
}

function paymentEvent(payment: PaymentInput) {
  return {
    v: 1,
    uuid: payment.uuid,
    shopId: payment.shopId,
    amountCents: payment.amountCents,
    method: payment.method,
    receivedAt: payment.receivedAt.toISOString(),
  };
}

/**
 * The return as M7 receives it: `SyncReturnPayloadSchema` at `v: 2`.
 *
 * `photoPath` is NOT sent. It names a file on this device, which means nothing to the server and
 * nothing to anyone reading the record later; `photoSha256` is what the server re-hashes the
 * uploaded file against. `supplierId` is not sent either — the server derives it from the batch.
 */
function returnEvent(ret: ReturnInput) {
  return {
    v: 2,
    uuid: ret.uuid,
    shopId: ret.shopId,
    productId: ret.productId,
    batchId: ret.batchId ?? null,
    saleUuid: ret.saleUuid ?? null,
    saleLineNo: ret.saleLineNo ?? null,
    returnUnit: ret.returnUnit,
    quantityReturned: ret.quantityReturned,
    unitsPerPack: ret.unitsPerPack ?? null,
    isPartial: ret.isPartial,
    creditCents: ret.creditCents,
    reason: ret.reason,
    note: ret.note?.trim() ? ret.note.trim() : null,
    photoSha256: ret.photoSha256 ?? null,
    signatureReceived: ret.signatureReceived,
    signerName: ret.signatureReceived ? (ret.signerName?.trim() ?? null) : null,
    signatureRefusedReason: ret.signatureReceived
      ? null
      : (ret.signatureRefusedReason?.trim() ?? null),
    returnedAt: ret.returnedAt.toISOString(),
  };
}

/*
 * Validation. These are not defensive niceties: a bill that does not add up, or a rupee value
 * where cents were expected, is money quietly going missing. Better a thrown error on the van
 * than a wrong balance the owner finds weeks later.
 */

function validateSale(sale: SaleInput): void {
  requireUuid(sale.uuid, 'A sale');
  if (sale.lines.length === 0) throw new Error('A sale needs at least one line.');
  requireCents(sale.totalCents, 'A sale total');

  let sum = 0;
  sale.lines.forEach((line, index) => {
    const where = `Line ${index + 1}`;
    if (!Number.isInteger(line.quantity) || line.quantity <= 0) {
      throw new Error(`${where} needs a positive whole quantity, got ${line.quantity}.`);
    }
    requireCents(line.unitPriceCents, `${where} unit price`);
    requireCents(line.lineTotalCents, `${where} total`);
    sum += line.lineTotalCents;
  });

  if (sum !== sale.totalCents) {
    throw new Error(
      `A sale total of ${sale.totalCents} cents does not match its lines, which add up to ` +
        `${sum} cents. The printed receipt and the shop's balance must agree.`,
    );
  }

  if (sale.payment) {
    validatePayment(sale.payment);
    if (sale.payment.shopId !== sale.shopId) {
      throw new Error('The cash taken with a sale must be against the same shop.');
    }
  }
}

function validatePayment(payment: PaymentInput): void {
  requireUuid(payment.uuid, 'A payment');
  requireCents(payment.amountCents, 'A payment amount');
  if (payment.amountCents === 0) throw new Error('A payment of nothing is not a payment.');
  if (!(PAYMENT_METHODS as readonly string[]).includes(payment.method)) {
    throw new Error(`Unknown payment method "${payment.method}".`);
  }
}

/**
 * Checked here because of what the server does with a bad return: M7's schema refuses it as a
 * 400, and `/sync` turns a 400 into a REJECT, which takes the event out of the queue for good.
 * A return is a credit the shop has already been promised and exists nowhere else, so the one
 * place to catch an impossible one is before it is written — a thrown error on the lorry, while
 * the worker and the goods are both still there.
 *
 * Each rule below mirrors a refine on `SyncReturnPayloadSchema`; they are the server's rules,
 * applied early, not a second opinion about them.
 */
function validateReturn(ret: ReturnInput): void {
  requireUuid(ret.uuid, 'A return');
  if (!Number.isInteger(ret.quantityReturned) || ret.quantityReturned <= 0) {
    throw new Error(`A return needs a positive whole quantity, got ${ret.quantityReturned}.`);
  }
  requireCents(ret.creditCents, 'A return credit');
  if (ret.creditCents <= 0) {
    // The ledger never takes a zero movement, so a zero-credit return has nothing to post.
    throw new Error(`A return credit must be more than zero, got ${ret.creditCents}.`);
  }

  const hasSaleUuid = ret.saleUuid != null;
  const hasSaleLineNo = ret.saleLineNo != null;
  if (hasSaleUuid !== hasSaleLineNo) {
    throw new Error(
      'A return against a bill needs both saleUuid and saleLineNo, or neither: a line number means nothing without its bill.',
    );
  }

  if (ret.reason === 'other' && !ret.note?.trim()) {
    throw new Error('A return with reason "other" needs a note saying what happened.');
  }

  if (ret.signatureReceived) {
    if (!ret.signerName?.trim()) {
      throw new Error('A signed return needs the name of the person who signed.');
    }
    if (ret.signatureRefusedReason != null) {
      throw new Error('A return cannot be both signed and refused.');
    }
  } else {
    if (!ret.signatureRefusedReason?.trim()) {
      throw new Error('An unsigned return needs the reason the shop would not sign.');
    }
    if (ret.signerName != null) {
      throw new Error('An unsigned return cannot carry a signer name.');
    }
  }

  if (ret.returnUnit === 'piece' && ret.isPartial) {
    if (ret.unitsPerPack == null || !Number.isInteger(ret.unitsPerPack) || ret.unitsPerPack < 2) {
      throw new Error(
        'A part-pack return needs the pack size (2 or more) to work out the pro-rata credit.',
      );
    }
    if (ret.quantityReturned >= ret.unitsPerPack) {
      throw new Error(
        `A part-pack return of ${ret.quantityReturned} from a pack of ${ret.unitsPerPack} is a ` +
          'whole pack or more; record it as a whole return instead.',
      );
    }
  } else if (ret.unitsPerPack != null) {
    throw new Error(
      'Only a part-pack return carries a pack size; a whole or weight return must omit it.',
    );
  }
}

function isLegacyReturnPayload(payload: string): boolean {
  try {
    const parsed = JSON.parse(payload) as { v?: unknown };
    return typeof parsed.v !== 'number' || parsed.v < 2;
  } catch {
    return true;
  }
}

function requireUuid(uuid: string, what: string): void {
  if (uuid.length === 0) throw new Error(`${what} needs a uuid generated on the device.`);
}

function requireCents(value: Cents, what: string): void {
  if (!Number.isInteger(value)) {
    throw new Error(
      `${what} must be a whole number of cents, got ${value}. Rupees are never passed in.`,
    );
  }
  if (value < 0) throw new Error(`${what} cannot be negative, got ${value}.`);
}
