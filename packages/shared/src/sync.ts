import { z } from 'zod';
import { UnitTypeSchema } from './product';

/**
 * The POS sync protocol (M6) — the contract between the device outbox and `POST /sync`.
 *
 * ## Money on this endpoint is INTEGER CENTS
 *
 * Everywhere else in this package, money on the wire is a plain number of rupees with at most
 * two decimals (`MoneySchema`). This endpoint deliberately differs: every amount is an integer
 * number of cents, and every field says so in its name.
 *
 * The reason is that this is the one path where a sale exists only on a phone until it arrives.
 * Integer cents cannot be rounded wrong by a parser, a JSON library or a float, so a bill that
 * was printed for a shop and the row that lands in PostgreSQL are the same number by
 * construction. It is a deviation from the house convention, written down rather than assumed —
 * no existing schema or endpoint is changed by it.
 *
 * Dates are ISO strings. Device clocks drift, so the server records its own received-at time as
 * well and never treats `createdAt` as authoritative.
 */

export const SyncEventTypeSchema = z.enum(['sale', 'return', 'payment', 'route_reconciliation']);
export type SyncEventType = z.infer<typeof SyncEventTypeSchema>;

/**
 * One thing that happened in the van.
 *
 * `uuid` is generated on the device before anything is saved, and is the primary key on both
 * sides. That is what makes the whole protocol idempotent: the server inserts with
 * `ON CONFLICT (uuid) DO NOTHING`, so replaying a batch changes nothing.
 */
export const SyncEventSchema = z.object({
  uuid: z.string().min(1).max(64),
  type: SyncEventTypeSchema,
  createdAt: z.coerce.date(),
  /** Validated by the handler for the event's own type. */
  payload: z.unknown(),
});
export type SyncEvent = z.infer<typeof SyncEventSchema>;

export const SyncRequestSchema = z.object({
  /** Which device is sending, for support and for spotting a device that has fallen behind. */
  deviceId: z.string().min(1).max(64).optional(),
  /**
   * May be EMPTY, and that is the bootstrap case rather than a pointless request.
   *
   * A handheld straight out of the box has no shops and no price list, and `/sync` plus login
   * are the only calls it makes. If this array required an event, the device would have to make
   * a sale before it could learn which shops exist — and it cannot bill a shop it has never
   * heard of. So an empty upload paired with `includeCatalogue` is how a device gets started.
   */
  events: z.array(SyncEventSchema).max(500),
  /**
   * Asks for the shop list and the price list back. The device sets it when its cache is empty
   * or has gone stale; see `CATALOGUE_REFRESH_INTERVAL_MS` on the engine.
   *
   * It is a request from the device rather than a judgement by the server because only the
   * device knows what it already holds, and the alternative — the server guessing from a
   * timestamp the device sent — turns every clock difference between a van and the server into
   * either a missed price change or a shop balance that silently stays wrong. A flag cannot
   * drift. The cost is that a refresh is a whole snapshot, which is why the device asks for one
   * once per sync run and not once per batch.
   */
  includeCatalogue: z.boolean().optional(),
});
export type SyncRequest = z.infer<typeof SyncRequestSchema>;

/**
 * An event the server will never accept, with a reason meant to be read by the worker.
 *
 * A rejection is a statement that retrying is pointless, so it must only be used for genuinely
 * unprocessable data — never for a server fault, which the device has to be allowed to retry.
 */
export const SyncRejectionSchema = z.object({
  uuid: z.string().min(1).max(64),
  reason: z.string().min(1).max(500),
});
export type SyncRejection = z.infer<typeof SyncRejectionSchema>;

/** A shop as the device should cache it, including the balance the server has derived. */
export const SyncShopSchema = z.object({
  id: z.string().uuid(),
  code: z.string().min(1),
  name: z.string().min(1),
  phone: z.string().nullable().optional(),
  address: z.string().nullable().optional(),
  locality: z.string().nullable().optional(),
  creditLimitCents: z.number().int().nonnegative(),
  routeId: z.string().uuid().nullable().optional(),
  visitOrder: z.number().int().positive().nullable().optional(),
  isActive: z.boolean(),
  /** What the shop owes according to the server. Negative means the shop is in credit. */
  serverBalanceCents: z.number().int(),
});
export type SyncShop = z.infer<typeof SyncShopSchema>;

/** A product as the POS should cache it. The POS never receives the retail price. */
export const SyncProductSchema = z.object({
  id: z.string().uuid(),
  sku: z.string().min(1),
  name: z.string().min(1),
  unitType: UnitTypeSchema,
  wholesalePriceCents: z.number().int().nonnegative(),
  active: z.boolean(),
});
export type SyncProduct = z.infer<typeof SyncProductSchema>;

/**
 * The reply.
 *
 * `accepted` lists the uuids the server now holds — whether it inserted them on this request or
 * already had them. The device marks exactly these and nothing else, so an interrupted upload
 * costs one more round trip and never a sale.
 */
export const SyncResponseSchema = z.object({
  accepted: z.array(z.string().min(1).max(64)),
  rejected: z.array(SyncRejectionSchema).default([]),
  /** Sent when the server has fresher copies; left out when there is nothing to refresh. */
  shops: z.array(SyncShopSchema).optional(),
  products: z.array(SyncProductSchema).optional(),
});
export type SyncResponse = z.infer<typeof SyncResponseSchema>;

/*
 * ---------------------------------------------------------------------------------------------
 * Event payloads
 *
 * `SyncEventSchema.payload` is `unknown` on purpose: one request carries sales, payments and
 * returns together, so the envelope cannot know which shape to expect. The handler validates
 * each payload against the schema for its own `type`, and a payload that does not parse is
 * rejected rather than retried — malformed data will not become well formed on the next attempt.
 *
 * Every payload carries `v`, stamped by the device. It is the one thing that lets a device
 * running an older build be told apart from a newer one instead of guessed at.
 *
 * These mirror the outbox payloads built in `apps/pos/src/storage/repository.ts`. The two must
 * agree exactly, which is why they are written down here rather than inferred on either side.
 * ---------------------------------------------------------------------------------------------
 */

/** The only payload version in service. A device sending anything else is not understood. */
export const SYNC_PAYLOAD_VERSION = 1;

const PayloadVersionSchema = z.literal(SYNC_PAYLOAD_VERSION);

/** Cents on this endpoint: a whole number, never a float. See the note at the top of this file. */
const CentsSchema = z.number().int();
const NonNegativeCentsSchema = CentsSchema.nonnegative();
const PositiveCentsSchema = CentsSchema.positive();

/** How cash reached the van. PayHere settles to the owner, cash is carried back. */
export const SyncPaymentMethodSchema = z.enum(['cash', 'payhere']);
export type SyncPaymentMethod = z.infer<typeof SyncPaymentMethodSchema>;

/**
 * One line of a bill printed in the van.
 *
 * `quantity` is pieces, or **grams** when `unitType` is `weight`, and `unitPriceCents` is per
 * piece or per **kilogram** to match. The device keeps both so the line can be reprinted exactly
 * as the shop received it.
 */
export const SyncSaleLineSchema = z.object({
  /** Position on the printed bill, so a reprint and the stored row read the same way. */
  lineNo: z.number().int().positive(),
  productId: z.string().uuid(),
  batchId: z.string().uuid().nullable().optional(),
  /** The batch code as printed, when the van had one. Free text: there is no batch table yet. */
  batchCode: z.string().trim().min(1).max(64).nullable().optional(),
  unitType: UnitTypeSchema,
  quantity: z.number().int().positive(),
  unitPriceCents: NonNegativeCentsSchema,
  lineTotalCents: NonNegativeCentsSchema,
});
export type SyncSaleLine = z.infer<typeof SyncSaleLineSchema>;

/**
 * A sale as the van recorded it.
 *
 * The total must equal the sum of the lines. That is checked here and not only on the device: a
 * bill that does not add up is money quietly going missing, and the server is the last place it
 * can be caught before it becomes a figure in a report.
 */
export const SyncSalePayloadSchema = z
  .object({
    v: PayloadVersionSchema,
    uuid: z.string().min(1).max(64),
    shopId: z.string().uuid(),
    /** The worker who made the sale, which is not always whoever uploaded it. */
    userId: z.string().uuid(),
    soldAt: z.coerce.date(),
    totalCents: NonNegativeCentsSchema,
    note: z.string().max(500).nullable().optional(),
    lines: z.array(SyncSaleLineSchema).min(1),
  })
  .refine(
    (sale) => sale.lines.reduce((sum, line) => sum + line.lineTotalCents, 0) === sale.totalCents,
    { message: 'The sale total does not equal the sum of its lines', path: ['totalCents'] },
  );
export type SyncSalePayload = z.infer<typeof SyncSalePayloadSchema>;

/** Cash or a PayHere receipt taken against a shop's balance. */
export const SyncPaymentPayloadSchema = z.object({
  v: PayloadVersionSchema,
  uuid: z.string().min(1).max(64),
  shopId: z.string().uuid(),
  /** Positive. The ledger decides the sign; a payment reduces what the shop owes. */
  amountCents: PositiveCentsSchema,
  method: SyncPaymentMethodSchema,
  receivedAt: z.coerce.date(),
});
export type SyncPaymentPayload = z.infer<typeof SyncPaymentPayloadSchema>;

/*
 * There is deliberately no return payload here. M7 owns that contract and publishes it as
 * `SyncReturnPayloadSchema` in `./return`, at `v: 2`, carrying the reason, the signature and the
 * original bill line. Defining a second one would give the wire two answers.
 *
 * The device still writes a `v: 1` return event (`returnEvent` in
 * `apps/pos/src/storage/repository.ts`), which M7's schema does not accept, and the server has no
 * `return` table yet either. So `/sync` defers return events instead of validating them: a
 * version gap is not malformed data, and rejecting a real return would take it off the queue and
 * put it in front of a worker who can do nothing about it. Bringing the device up to `v: 2` is
 * M6's work and does not change this file.
 */
