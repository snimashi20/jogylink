import { HttpException, Inject, Injectable, Logger } from '@nestjs/common';
import { asc, eq } from 'drizzle-orm';
import { products, shops, users } from '@jogylink/db';
import type { Role } from '@jogylink/shared';
import {
  SyncPaymentPayloadSchema,
  SyncSalePayloadSchema,
  toCents,
  type SyncEvent,
  type SyncProduct,
  type SyncRejection,
  type SyncRequest,
  type SyncResponse,
  type SyncSalePayload,
  type SyncShop,
} from '@jogylink/shared';
import { CreditService, LedgerKeyConflict } from '../credit/credit.service';
import { DB, type Db } from '../db/db.module';
import type { ReturnsSyncHandler } from '../returns/returns.ports';
import { ReturnsService } from '../returns/returns.service';
import { SalesService } from '../sales/sales.service';
import { ShopSms } from '../shop-sms/shop-sms';

/**
 * M6 — the server half of `POST /sync`.
 *
 * ## The only promise this endpoint makes
 *
 * A uuid in `accepted` means the server **now holds that event**, whether it was inserted on
 * this request or was already there. The device marks exactly those and nothing else. Everything
 * else stays in its outbox and comes back, so the cost of any failure here is one more round
 * trip and never a sale.
 *
 * ## Three outcomes, not two
 *
 * `accepted` and `rejected` are what the wire carries, but there is a third outcome that is the
 * most important one to get right: **neither**. An event the server could not take *right now*
 * is left out of both lists. The device keeps it pending and tries again forever.
 *
 * | Outcome | Meaning | When |
 * |---|---|---|
 * | accepted | The server holds it | Ingested, or already present |
 * | rejected | Retrying is pointless | The data itself is unprocessable: a payload that does not parse, a bill that does not add up, a shop or product that does not exist, an id already spoken for |
 * | neither | Try again later | Anything that is the server's own fault or limitation — a database error, a lost race, or an event this build cannot ingest yet |
 *
 * A rejection is a strong statement: it takes the event out of the queue and puts it in front of
 * a person. It is therefore used **only** for data that will never become valid. A server fault
 * must never be rejected, because that would turn a bug on this side into a lost sale on the van.
 * Which failures are which is decided in one place, by `rejectable` at the foot of this file, as
 * a named list rather than a status range — see the note there for why the range was wrong.
 *
 * ## Nothing is ever deleted, and one bad event cannot block the rest
 *
 * Events are ingested one at a time, each in its own right. A failure is recorded against that
 * event alone and the rest of the batch still goes in — which is what makes the device's
 * "step over a stuck event" rule work from this end too.
 */
@Injectable()
export class SyncService {
  private readonly log = new Logger(SyncService.name);

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(SalesService) private readonly sales: SalesService,
    @Inject(CreditService) private readonly credit: CreditService,
    /*
     * Typed as the interface M7 publishes for this endpoint, not as the class: all this side
     * needs is `handleReturnEvent`, and saying so keeps the dependency one method wide.
     */
    @Inject(ReturnsService) private readonly returns: ReturnsSyncHandler,
    /** M8: texts the shop once an event is stored for the first time. */
    @Inject(ShopSms) private readonly shopSms: ShopSms,
  ) {}

  async ingest(request: SyncRequest, uploader: Uploader): Promise<SyncResponse> {
    const accepted: string[] = [];
    const rejected: SyncRejection[] = [];

    for (const event of request.events) {
      const outcome = await this.ingestOne(event, uploader);

      if (outcome.kind === 'accepted') {
        accepted.push(event.uuid);
      } else if (outcome.kind === 'rejected') {
        rejected.push({ uuid: event.uuid, reason: outcome.reason });
      } else {
        // Deliberately in neither list: the device keeps it and asks again.
        this.log.warn(
          `Deferred ${event.type} ${event.uuid} from device ${request.deviceId ?? 'unknown'}: ${outcome.reason}`,
        );
      }
    }

    if (!request.includeCatalogue) return { accepted, rejected };

    /*
     * Built AFTER the events above are ingested, and that order is the point: a sale uploaded in
     * this very request has already moved its shop's balance, so the figure sent back includes
     * it. Reading the catalogue first would hand the van a balance it had already made stale.
     */
    const { shops: shopList, products: productList } = await this.buildCatalogue();
    return { accepted, rejected, shops: shopList, products: productList };
  }

  /**
   * The shop list and the price list, as the device caches them.
   *
   * This is a whole snapshot, not a delta — see `includeCatalogue` on the request for why the
   * device asks rather than the server guessing from a timestamp. The device upserts by id, so
   * sending a row it already has is harmless.
   *
   * INACTIVE shops and products are included, with their flags. The device needs them: a shop
   * the owner has switched off still has a balance and a history of bills, and leaving it out of
   * the snapshot would not remove it from the device anyway — the cache only ever upserts — it
   * would just freeze it at whatever it last heard, which is worse than saying "no longer
   * active". `getRouteShops` on the device is what filters the day's calls down to active shops.
   */
  private async buildCatalogue(): Promise<{ shops: SyncShop[]; products: SyncProduct[] }> {
    const [shopRows, productRows, balances] = await Promise.all([
      this.db
        .select({
          id: shops.id,
          code: shops.code,
          name: shops.name,
          phone: shops.phone,
          address: shops.address,
          locality: shops.locality,
          creditLimit: shops.creditLimit,
          routeId: shops.routeId,
          visitOrder: shops.visitOrder,
          isActive: shops.isActive,
        })
        .from(shops)
        .orderBy(asc(shops.code)),
      this.db
        .select({
          id: products.id,
          sku: products.sku,
          name: products.name,
          unitType: products.unitType,
          wholesalePrice: products.wholesalePrice,
          active: products.active,
        })
        .from(products)
        .orderBy(asc(products.sku)),
      this.credit.balancesCents(),
    ]);

    return {
      shops: shopRows.map((shop) => ({
        id: shop.id,
        code: shop.code,
        name: shop.name,
        phone: shop.phone,
        address: shop.address,
        locality: shop.locality,
        creditLimitCents: toCents(Number(shop.creditLimit)),
        routeId: shop.routeId,
        visitOrder: shop.visitOrder,
        isActive: shop.isActive,
        /*
         * A shop with no ledger history is absent from the map, and zero is the right answer for
         * it: it has been billed nothing and has paid nothing.
         */
        serverBalanceCents: balances.get(shop.id) ?? 0,
      })),
      products: productRows.map((product) => ({
        id: product.id,
        sku: product.sku,
        name: product.name,
        unitType: product.unitType,
        wholesalePriceCents: toCents(Number(product.wholesalePrice)),
        active: product.active,
      })),
    };
  }

  private async ingestOne(event: SyncEvent, uploader: Uploader): Promise<Outcome> {
    try {
      switch (event.type) {
        case 'sale':
          return await this.ingestSale(event, uploader);
        case 'payment':
          return await this.ingestPayment(event, uploader.id);
        /*
         * `return await`, not `return`: a bare `return promise` inside this try block would hand
         * the rejection to the caller instead of the catch below, and every M7 failure would
         * come back as a 500 rather than being classified into reject or defer.
         */
        case 'return':
          return await this.ingestReturn(event, uploader.id);
        case 'route_reconciliation':
          return defer('Route reconciliation persistence is not available yet');
      }
    } catch (error) {
      return rejectable(error) ? reject(describe(error)) : defer(describe(error));
    }
  }

  /**
   * A sale becomes two things: M5's `sale` and `sale_line` rows, and one `sale` entry in M6's
   * credit ledger. Both are keyed by the device's uuid, so an interrupted upload that is sent
   * again adds nothing the second time.
   *
   * `SalesService.create` returns the sale it already holds when the id is known, and
   * `CreditService.recordSale` is a no-op for a `sourceUuid` already posted, so this method is
   * safe to run on the same event any number of times.
   */
  private async ingestSale(event: SyncEvent, uploader: Uploader): Promise<Outcome> {
    const parsed = SyncSalePayloadSchema.safeParse(event.payload);
    if (!parsed.success) return reject(explain(parsed.error.issues));

    const sale = parsed.data;
    if (sale.uuid !== event.uuid) {
      return reject('The sale payload carries a different uuid from the event.');
    }

    /*
     * Who the sale is recorded against comes from the payload, so on its own it is a claim by
     * the device and not a fact. A worker may only upload their OWN sales: their token is the
     * only evidence the server has of who was in the van, and a sale filed under another
     * worker's name is a commission figure and a day's takings attributed to the wrong person.
     *
     * The owner is allowed to upload for anyone, because that is the recovery path when a
     * worker's device has to be read out by someone else.
     */
    if (uploader.role === 'worker' && sale.userId !== uploader.id) {
      return reject('A worker can only upload their own sales, and this one names someone else.');
    }

    /*
     * A weight line cannot be written to M5's `sale_line` yet, so it is DEFERRED rather than
     * stored wrong. The device records grams against a price per kilogram; M5's line takes an
     * integer `qty` and no unit of measure, so 250 g at Rs 900/kg would land as qty 250 priced
     * per kilogram — a bill 1000 times too big. Leaving the event queued costs a round trip;
     * writing it would put a wrong number in the owner's reports.
     *
     * See the note on M5's contract below. Lifting this needs a unit and a price snapshot on
     * `SaleLineInputSchema`, after which these lines ingest with no change on the device.
     */
    const weightLine = sale.lines.find((line) => line.unitType === 'weight');
    if (weightLine) {
      return defer(
        `line ${weightLine.lineNo} is sold by weight, which M5's sale_line contract cannot yet express`,
      );
    }

    const missing = await this.missingReference(sale);
    if (missing) return reject(missing);

    /*
     * M6 NOTE — the device's printed price is discarded here, and this is a known divergence
     * from docs/sync.md rather than an accident.
     *
     * `SaleLineInputSchema` has no unit-price field: `SalesService.create` recomputes each line
     * from the product's CURRENT wholesale price. A bill printed in the van on Monday and
     * uploaded on Friday is therefore stored at Friday's price, so the paper the shop holds and
     * the row in PostgreSQL can disagree — exactly what the integer-cents rule was meant to
     * prevent.
     *
     * It is not worked around here, because inserting into `sale` and `sale_line` directly would
     * duplicate M5's receipt numbering and totals and put two writers on one table. Raised with
     * M5 as #57: `SaleLineInputSchema` needs `unitPriceCents` so an offline bill can be stored
     * as it was printed. Nothing on the device changes when it lands.
     */
    const created = await this.sales.create(
      {
        id: sale.uuid,
        shopId: sale.shopId,
        soldAt: sale.soldAt,
        lines: sale.lines.map((line) => ({
          productId: line.productId,
          batchId: line.batchId ?? null,
          /*
           * M5 requires a batch code and the van does not always have one — there is no batch
           * table on the server yet, so this column is a free-text snapshot. A line with no
           * batch says so instead of borrowing an id that means something else.
           */
          batchCode: line.batchCode ?? UNBATCHED,
          qty: line.quantity,
          priceType: 'wholesale' as const,
        })),
        returns: [],
        returnsDeducted: 0,
        /*
         * Zero on purpose. M5's `previous_balance` and `outstanding_balance` are a snapshot for
         * the printed bill; what a shop owes is DERIVED from the credit ledger, which this
         * method posts to next. Reporting a balance here as well would be a second answer to a
         * question that must only have one.
         */
        previousBalance: 0,
        /*
         * Also zero, and for the same reason. Cash handed over in the van is its own payment
         * event — see the "no paid column" rule in docs/sync.md — so counting it here too would
         * credit the shop twice.
         */
        paidAmount: 0,
        /*
         * A van sale is signed on paper at the shop and the photo is uploaded separately by
         * M7's worker, so nothing here can claim a signature was received.
         */
        signatureReceived: false,
      },
      sale.userId,
    );

    /*
     * The sale row is committed from here on, and the shop has NOT been charged for it yet:
     * `sales.create` commits on its own and the ledger is a separate write. So a failure in
     * this step is the one place in the module where the server is left holding half an event.
     *
     * It is therefore DEFERRED, whatever the status says — including a 4xx. The retry is what
     * finishes the job: `sales.create` returns the sale it already holds and `recordSale` is a
     * no-op for a sourceUuid already posted, so running the pair again posts the missing half
     * and repeats nothing. Rejecting instead would leave a sale stored that no one is ever
     * billed for, with the device told to stop asking.
     *
     * The single exception is an id the ledger holds against OTHER money. Retrying cannot clear
     * that, so deferring would hide a sale nobody is charged for in the log forever. It is
     * rejected, and the reason says the sale is stored, because that is what a person has to
     * know to fix it.
     */
    let firstTime: boolean;
    try {
      const posted = await this.credit.recordSale({
        shopId: sale.shopId,
        amountCents: sale.totalCents,
        sourceUuid: sale.uuid,
        saleUuid: sale.uuid,
        occurredAt: sale.soldAt,
        recordedBy: sale.userId,
        note: sale.note ?? null,
      });
      firstTime = posted.created;
    } catch (error) {
      if (error instanceof LedgerKeyConflict) {
        return reject(
          `This sale is stored as receipt ${created.receiptNo}, but the shop has NOT been ` +
            `charged for it: ${describe(error)}`,
        );
      }
      return defer(`the sale is stored but the ledger has not taken it yet: ${describe(error)}`);
    }

    this.log.log(`Ingested sale ${sale.uuid} as receipt ${created.receiptNo}`);
    // The shop is charged now, and only the FIRST upload texts it: a retried event posts nothing.
    if (firstTime) void this.shopSms.saleRecorded(sale.shopId, created.receiptNo, sale.totalCents);
    return ACCEPTED;
  }

  /**
   * A payment posts straight to the ledger in integer cents — no rupee hop, so the figure the
   * worker was handed is the figure stored.
   *
   * This is why `/sync` is not owner-only. The worker in the van is the person who collects the
   * cash, so the device must be able to post it; the owner's own A9 form is a different path to
   * the same ledger, and both are idempotent on `sourceUuid`.
   */
  private async ingestPayment(event: SyncEvent, uploaderId: string): Promise<Outcome> {
    const parsed = SyncPaymentPayloadSchema.safeParse(event.payload);
    if (!parsed.success) return reject(explain(parsed.error.issues));

    const payment = parsed.data;
    if (payment.uuid !== event.uuid) {
      return reject('The payment payload carries a different uuid from the event.');
    }

    if (!(await this.shopExists(payment.shopId))) {
      return reject('That shop is not on the server. Someone has to look at this payment.');
    }

    const posted = await this.credit.recordPayment({
      shopId: payment.shopId,
      amountCents: payment.amountCents,
      sourceUuid: payment.uuid,
      occurredAt: payment.receivedAt,
      /** Who uploaded it. The payment payload names no worker, so this is the best we have. */
      recordedBy: uploaderId,
      note: `${payment.method === 'payhere' ? 'PayHere' : 'Cash'} collected in the van`,
    });

    if (posted.created) void this.shopSms.paymentReceived(payment.shopId, payment.amountCents);
    return ACCEPTED;
  }

  /**
   * A return is handed whole to M7, which owns the `return` row, the pro-rata credit it is worth
   * and the quarantine movement. This method does three things and no more: refuse an event this
   * build cannot read, check the id, and open the transaction M7 writes on.
   *
   * The transaction is the point. M7 inserts `return`, posts the shop's credit through M6's
   * ledger and records the quarantine stock on the one `tx` passed in, so a return can never be
   * stored with the shop uncredited — the failure that made M7 refuse returns outright until
   * this existed. Everything inside it commits together or not at all.
   *
   * Validation is M7's too: `handleReturnEvent` parses the payload, recalculates the credit from
   * the server's own prices and refuses a mismatch. What we keep here is the decision about what
   * a failure MEANS to the device, which only this side knows — see `rejectable`.
   */
  private async ingestReturn(event: SyncEvent, uploaderId: string): Promise<Outcome> {
    /*
     * An older app is not bad data. The device wrote `v: 1` returns before M7's contract settled
     * at `v: 2`, and those lack the signature fields the server's `return` table requires, so
     * they cannot be promoted here — only a person with the goods in front of them can supply
     * what is missing. Handing one to M7 would fail its schema as a 400 and REJECT a real
     * return, taking it off the queue for good. So it is deferred, and an app update releases it.
     */
    const version = (event.payload as { v?: unknown } | null)?.v;
    if (typeof version !== 'number' || version < 2) {
      return defer(
        `the device sent a v${typeof version === 'number' ? version : '?'} return and the server ` +
          'takes v2 and above; it stays queued until the app on the van is updated',
      );
    }

    const uuid = (event.payload as { uuid?: unknown }).uuid;
    if (uuid !== event.uuid) {
      return reject('The return payload carries a different uuid from the event.');
    }

    const result = await this.db.transaction((tx) =>
      this.returns.handleReturnEvent(event.payload, uploaderId, tx),
    );

    // M8: after the transaction has committed, and only for a return stored for the first time.
    // M7 has already validated the payload, so its shop and credit are the ones it stored.
    if (result.inserted) {
      const { shopId, creditCents } = event.payload as { shopId: string; creditCents: number };
      void this.shopSms.returnCredited(shopId, creditCents);
    }

    /*
     * `accepted` is true for an insert and for a return already stored: both mean the server
     * holds it, which is the only promise this endpoint makes. No branch on `inserted`.
     */
    return ACCEPTED;
  }

  /** The references M5's insert would fail on, named one at a time so a person can act. */
  private async missingReference(sale: SyncSalePayload): Promise<string | null> {
    if (!(await this.shopExists(sale.shopId))) {
      return 'That shop is not on the server. Someone has to look at this sale.';
    }
    if (!(await this.userExists(sale.userId))) {
      return 'The worker who made this sale is not on the server.';
    }
    return null;
  }

  private async shopExists(shopId: string): Promise<boolean> {
    const [row] = await this.db
      .select({ id: shops.id })
      .from(shops)
      .where(eq(shops.id, shopId))
      .limit(1);
    return Boolean(row);
  }

  private async userExists(userId: string): Promise<boolean> {
    const [row] = await this.db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    return Boolean(row);
  }
}

/** What the van writes when it sold a line with no batch recorded against it. */
export const UNBATCHED = 'UNBATCHED';

/**
 * Who sent the batch, as the token proves rather than as the payload claims. The role is here
 * because a worker may only upload their own sales — see `ingestSale`.
 */
type Uploader = { id: string; role: Role };

type Outcome =
  | { kind: 'accepted' }
  | { kind: 'rejected'; reason: string }
  | { kind: 'deferred'; reason: string };

/**
 * Whether a failure is a statement about the DATA, so that asking again is pointless.
 *
 * This is a named list and not a status range, and that is the whole point of it. "Every 4xx is
 * bad data" reads well and is wrong on a status this module actually provokes:
 * `SalesService.create` answers **409** when it cannot allocate a unique receipt number within
 * its retries, which is two vans syncing in the same second. Rejecting that drops a real sale
 * off a device and hands the worker a problem that is not theirs and that they cannot fix. The
 * same goes for a 429 from any limiter, and a 408 or 503 from anything we call.
 *
 * So only the statuses that can mean nothing except "this payload is wrong" reject:
 *
 * - **400** — M5 for a bill that does not add up, and our own parse failures.
 * - **404** — a shop, product or worker the server does not have.
 * - **409, and only `LedgerKeyConflict`** — the uuid is already recorded against other money, so
 *   no retry will ever clear it and a person has to look.
 *
 * Everything else defers, including every 5xx, every other 409, and anything that is not an
 * `HttpException` at all. Deferring costs one more round trip; rejecting costs a sale.
 */
function rejectable(error: unknown): boolean {
  if (error instanceof LedgerKeyConflict) return true;
  if (!(error instanceof HttpException)) return false;
  const status = error.getStatus();
  return status === 400 || status === 404;
}

const ACCEPTED: Outcome = { kind: 'accepted' };
const reject = (reason: string): Outcome => ({ kind: 'rejected', reason });
const defer = (reason: string): Outcome => ({ kind: 'deferred', reason });

/** A rejection reason is read by the worker, so it says what is wrong in one line. */
function explain(
  issues: readonly { path: readonly (string | number | symbol)[]; message: string }[],
): string {
  const first = issues[0];
  if (!first) return 'The server could not read this event.';
  const where = first.path.length > 0 ? `${first.path.join('.')}: ` : '';
  return `${where}${first.message}`.slice(0, 500);
}

function describe(error: unknown): string {
  return error instanceof Error && error.message.length > 0 ? error.message : 'unknown error';
}
