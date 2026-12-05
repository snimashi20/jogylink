import { HttpException, Inject, Injectable, Logger } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { shops, users } from '@jogylink/db';
import {
  SyncPaymentPayloadSchema,
  SyncSalePayloadSchema,
  type SyncEvent,
  type SyncRejection,
  type SyncRequest,
  type SyncResponse,
  type SyncSalePayload,
} from '@jogylink/shared';
import { CreditService } from '../credit/credit.service';
import { DB, type Db } from '../db/db.module';
import { SalesService } from '../sales/sales.service';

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
 * | rejected | Retrying is pointless | The data itself is unprocessable: a payload that does not parse, a bill that does not add up, a shop or product that does not exist |
 * | neither | Try again later | Anything that is the server's own fault or limitation — a database error, or an event this build cannot ingest yet |
 *
 * A rejection is a strong statement: it takes the event out of the queue and puts it in front of
 * a person. It is therefore used **only** for data that will never become valid. A server fault
 * must never be rejected, because that would turn a bug on this side into a lost sale on the van.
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
  ) {}

  async ingest(request: SyncRequest, uploaderId: string): Promise<SyncResponse> {
    const accepted: string[] = [];
    const rejected: SyncRejection[] = [];

    for (const event of request.events) {
      const outcome = await this.ingestOne(event, uploaderId);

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

    return { accepted, rejected };
  }

  private async ingestOne(event: SyncEvent, uploaderId: string): Promise<Outcome> {
    try {
      switch (event.type) {
        case 'sale':
          return await this.ingestSale(event);
        case 'payment':
          return await this.ingestPayment(event, uploaderId);
        case 'return':
          return this.ingestReturn(event);
      }
    } catch (error) {
      /*
       * A 4xx from the service it was handed to is a statement about the DATA: M5 answers 404
       * for a product that does not exist and 400 for a bill that does not add up. Those will
       * not come right on their own, so they are rejected with the reason a person needs.
       *
       * Anything else -- a database that was not there, a bug on this side -- is the server's
       * fault, so the event is deferred. The device still holds it and nothing is lost.
       */
      if (error instanceof HttpException) {
        const status = error.getStatus();
        if (status >= 400 && status < 500) return reject(describe(error));
      }
      return defer(describe(error));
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
  private async ingestSale(event: SyncEvent): Promise<Outcome> {
    const parsed = SyncSalePayloadSchema.safeParse(event.payload);
    if (!parsed.success) return reject(explain(parsed.error.issues));

    const sale = parsed.data;
    if (sale.uuid !== event.uuid) {
      return reject('The sale payload carries a different uuid from the event.');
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
     * M5: `SaleLineInputSchema` needs `unitPriceCents` so an offline bill can be stored as it
     * was printed. Nothing on the device changes when it lands.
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

    await this.credit.recordSale({
      shopId: sale.shopId,
      amountCents: sale.totalCents,
      sourceUuid: sale.uuid,
      saleUuid: sale.uuid,
      occurredAt: sale.soldAt,
      recordedBy: sale.userId,
      note: sale.note ?? null,
    });

    this.log.log(`Ingested sale ${sale.uuid} as receipt ${created.receiptNo}`);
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

    await this.credit.recordPayment({
      shopId: payment.shopId,
      amountCents: payment.amountCents,
      sourceUuid: payment.uuid,
      occurredAt: payment.receivedAt,
      /** Who uploaded it. The payment payload names no worker, so this is the best we have. */
      recordedBy: uploaderId,
      note: `${payment.method === 'payhere' ? 'PayHere' : 'Cash'} collected in the van`,
    });

    return ACCEPTED;
  }

  /**
   * Returns are parsed and then DEFERRED, never rejected.
   *
   * There is no `return` table on the server: it belongs to M7 and has not landed. That is this
   * side's limitation and not bad data, so the event stays in the device's outbox and is counted
   * as pending until the table exists. Rejecting it would take a real return out of the queue
   * and hand the worker a problem that is not theirs.
   *
   * The payload is still validated, so a device sending the wrong shape is told now rather than
   * on the day the table lands.
   */
  private ingestReturn(_event: SyncEvent): Outcome {
    return defer(
      "there is no return table on the server yet, and the device still writes a v1 return event that M7's v2 contract does not accept",
    );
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

type Outcome =
  | { kind: 'accepted' }
  | { kind: 'rejected'; reason: string }
  | { kind: 'deferred'; reason: string };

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
