import { z } from 'zod';
import { MoneySchema } from './money';

/**
 * M8 — website orders (pages W1–W8, admin page A8).
 * Individual customers pay the RETAIL price. The client never sends a price:
 * the server looks up each product and derives retail with the two-price rule.
 */

// ---------- Order status engine ----------

export const WEB_ORDER_STATUSES = [
  'new',
  'confirmed',
  'packed',
  'handed_to_courier',
  'in_transit',
  'delivered',
  'delivery_failed',
  'returned',
  'cancelled',
] as const;
export const WebOrderStatusSchema = z.enum(WEB_ORDER_STATUSES);
export type WebOrderStatus = z.infer<typeof WebOrderStatusSchema>;

/**
 * The only moves an order may make (Solution Design V2, section 5).
 * New -> Confirmed -> Packed -> Handed to Courier -> In Transit -> Delivered.
 * Exceptions:
 *   Cancelled        only before the courier has the parcel (the stock reservation is released).
 *   Delivery Failed  the courier could not deliver; it can be re-attempted or come back as Returned.
 *   Returned         the parcel came back after dispatch (goes through the returns workflow).
 * Delivered, Returned and Cancelled are final.
 */
export const WEB_ORDER_TRANSITIONS: Record<WebOrderStatus, readonly WebOrderStatus[]> = {
  new: ['confirmed', 'cancelled'],
  confirmed: ['packed', 'cancelled'],
  packed: ['handed_to_courier', 'cancelled'],
  handed_to_courier: ['in_transit', 'delivery_failed', 'returned'],
  in_transit: ['delivered', 'delivery_failed', 'returned'],
  delivery_failed: ['in_transit', 'returned'],
  delivered: [],
  returned: [],
  cancelled: [],
};

export function canMoveWebOrder(from: WebOrderStatus, to: WebOrderStatus): boolean {
  return WEB_ORDER_TRANSITIONS[from].includes(to);
}

// ---------- Payment (kept separate from the order status, V2 section 5) ----------

/** cod = Cash on Delivery (courier collects). card = PayHere (M6 owns the PayHere integration). */
export const PaymentMethodSchema = z.enum(['cod', 'card']);
export type PaymentMethod = z.infer<typeof PaymentMethodSchema>;

/**
 * Card (PayHere): pending -> authorised (verified callback) -> settled (money reached the bank).
 *   Can also be failed, or refund_pending -> refunded.
 * COD: awaiting_collection -> collected (courier took the cash) -> remitted (courier paid Jogy).
 *   Can also be refund_pending -> refunded.
 * A card payment is not cash in the bank until it is settled, and COD is not until it is remitted.
 */
export const PAYMENT_STATUSES = [
  'pending',
  'authorised',
  'settled',
  'failed',
  'awaiting_collection',
  'collected',
  'remitted',
  'refund_pending',
  'refunded',
] as const;
export const PaymentStatusSchema = z.enum(PAYMENT_STATUSES);
export type PaymentStatus = z.infer<typeof PaymentStatusSchema>;

/** Which payment statuses make sense for each method. */
export const PAYMENT_STATUSES_BY_METHOD: Record<PaymentMethod, readonly PaymentStatus[]> = {
  card: ['pending', 'authorised', 'settled', 'failed', 'refund_pending', 'refunded'],
  cod: ['awaiting_collection', 'collected', 'remitted', 'refund_pending', 'refunded'],
};

/** The status a new order's payment starts in. */
export function initialPaymentStatus(method: PaymentMethod): PaymentStatus {
  return method === 'card' ? 'pending' : 'awaiting_collection';
}

export function isPaymentStatusValidFor(method: PaymentMethod, status: PaymentStatus): boolean {
  return PAYMENT_STATUSES_BY_METHOD[method].includes(status);
}

// ---------- Shared field rules ----------

/** Sri Lankan mobile: 0771234567 or +94771234567. Order SMS updates go to this number. */
export const SriLankaMobileSchema = z
  .string()
  .trim()
  .regex(/^(?:\+94|0)7\d{8}$/, 'Enter a Sri Lankan mobile number, for example 0771234567');

/** Readable order number shown to the customer and on SMS, e.g. WO-2026-00042. */
export const WebOrderNumberSchema = z
  .string()
  .trim()
  .regex(/^WO-\d{4}-\d{5}$/, 'Order numbers look like WO-2026-00042');

// ---------- Checkout (W5) ----------

export const WebOrderItemInputSchema = z.object({
  productId: z.string().uuid(),
  quantity: z.number().int().min(1).max(50),
});
export type WebOrderItemInput = z.infer<typeof WebOrderItemInputSchema>;

export const WebOrderCreateSchema = z
  .object({
    customerName: z
      .string()
      .trim()
      .min(1, 'Enter your name, so the courier knows who to hand the parcel to')
      .max(120, 'Use at most 120 characters for your name'),
    phone: SriLankaMobileSchema,
    email: z
      .string()
      .trim()
      .email('Enter an email like name@example.com')
      .max(200, 'Use at most 200 characters for your email')
      .nullable()
      .optional(),
    addressLine: z
      .string()
      .trim()
      .min(1, 'Enter your delivery address: house number, street and area')
      .max(300, 'Use at most 300 characters for your address'),
    city: z
      .string()
      .trim()
      .min(1, 'Enter your city or town, for example Horana')
      .max(80, 'Use at most 80 characters for your city'),
    note: z
      .string()
      .trim()
      .max(500, 'Use at most 500 characters for the note')
      .nullable()
      .optional(),
    paymentMethod: PaymentMethodSchema,
    items: z
      .array(WebOrderItemInputSchema)
      .min(1, 'The cart is empty')
      .max(30)
      .refine((items) => new Set(items.map((i) => i.productId)).size === items.length, {
        message: 'Each product can appear only once; change its quantity instead',
      }),
  })
  // PayHere sends the card receipt by email and refuses a payment without one (raised in #59),
  // so a card order with no email could never be paid.
  .refine((order) => order.paymentMethod !== 'card' || Boolean(order.email), {
    path: ['email'],
    message: 'Enter your email to pay by card: the card receipt is sent there',
  });
export type WebOrderCreate = z.infer<typeof WebOrderCreateSchema>;

/**
 * Flat courier charge paid by the customer (V2 section 2: customer-paid delivery).
 * PLACEHOLDER until the courier is chosen; to become an owner setting (M1 settings) later.
 */
export const WEB_DELIVERY_CHARGE = 350;

// ---------- Order as the owner sees it (A8) ----------

export const WebOrderLineSchema = z.object({
  productId: z.string().uuid(),
  productName: z.string(),
  quantity: z.number().int().positive(),
  /** Retail price per unit at the moment of ordering */
  unitPrice: MoneySchema,
  lineTotal: MoneySchema,
});
export type WebOrderLine = z.infer<typeof WebOrderLineSchema>;

export const WebOrderResponseSchema = z.object({
  id: z.string().uuid(),
  orderNumber: WebOrderNumberSchema,
  status: WebOrderStatusSchema,
  customerName: z.string(),
  phone: z.string(),
  email: z.string().nullable(),
  addressLine: z.string(),
  city: z.string(),
  note: z.string().nullable(),
  paymentMethod: PaymentMethodSchema,
  paymentStatus: PaymentStatusSchema,
  subtotal: MoneySchema,
  deliveryCharge: MoneySchema,
  total: MoneySchema,
  courierName: z.string().nullable(),
  trackingNumber: z.string().nullable(),
  courierTrackingUrl: z.string().nullable(),
  /** Why the order was cancelled or the delivery failed; null in every other status. */
  statusReason: z.string().nullable(),
  lines: z.array(WebOrderLineSchema),
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date(),
});
export type WebOrderResponse = z.infer<typeof WebOrderResponseSchema>;

export const WebOrderListQuerySchema = z.object({
  status: WebOrderStatusSchema.optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type WebOrderListQuery = z.infer<typeof WebOrderListQuerySchema>;

export const WebOrderListResponseSchema = z.object({
  items: z.array(WebOrderResponseSchema),
  page: z.number().int().positive(),
  pageSize: z.number().int().positive(),
  total: z.number().int().nonnegative(),
});
export type WebOrderListResponse = z.infer<typeof WebOrderListResponseSchema>;

/** Statuses that need a reason, kept with the order while it stays in that status. */
export const REASON_STATUSES = [
  'cancelled',
  'delivery_failed',
] as const satisfies readonly WebOrderStatus[];

/** Statuses in which the parcel is (or was) with the courier, so courier details can be corrected. */
export const DISPATCHED_STATUSES = [
  'handed_to_courier',
  'in_transit',
  'delivered',
  'delivery_failed',
  'returned',
] as const satisfies readonly WebOrderStatus[];

export const isDispatched = (status: WebOrderStatus): boolean =>
  (DISPATCHED_STATUSES as readonly WebOrderStatus[]).includes(status);

// Messages say how to fix the field: the owner sees them in the A8 dialogs as they are.
const CourierNameSchema = z
  .string()
  .trim()
  .min(1, 'Enter the courier, for example Domex or Pronto')
  .max(80, 'Use at most 80 characters for the courier');
const TrackingNumberSchema = z
  .string()
  .trim()
  .min(1, "Enter the courier's tracking number")
  .max(80, 'Use at most 80 characters for the tracking number');
const CourierTrackingUrlSchema = z
  .string()
  .trim()
  .url('Enter the full link, starting with https://')
  .max(500, 'Use at most 500 characters for the link');

/**
 * Owner moves an order on.
 * - Handing to the courier needs the courier and its tracking number (the tracking link is
 *   optional, because tracking is updated by hand until a courier API is verified).
 *   Courier details sent with any other move are refused (400), never silently dropped;
 *   correct them afterwards with WebOrderCourierUpdateSchema.
 * - Cancelling or recording a failed delivery needs a reason; a reason with any other move is refused.
 */
export const WebOrderStatusUpdateSchema = z
  .object({
    status: WebOrderStatusSchema,
    courierName: CourierNameSchema.optional(),
    trackingNumber: TrackingNumberSchema.optional(),
    courierTrackingUrl: CourierTrackingUrlSchema.optional(),
    reason: z.string().trim().min(1).max(300).optional(),
  })
  .superRefine((v, ctx) => {
    const handover = v.status === 'handed_to_courier';
    if (handover && !(v.courierName && v.trackingNumber)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['courierName'],
        message: 'Courier name and tracking number are required when handing to the courier',
      });
    }
    if (!handover) {
      for (const field of ['courierName', 'trackingNumber', 'courierTrackingUrl'] as const) {
        if (v[field] !== undefined) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: [field],
            message:
              'Courier details are only set when handing to the courier. To correct them, use "Edit courier details".',
          });
        }
      }
    }
    const needsReason = (REASON_STATUSES as readonly string[]).includes(v.status);
    if (needsReason && !v.reason) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['reason'],
        message: 'Give a reason when cancelling an order or recording a failed delivery',
      });
    }
    if (!needsReason && v.reason !== undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['reason'],
        message: 'A reason is only kept when cancelling or recording a failed delivery',
      });
    }
  });
export type WebOrderStatusUpdate = z.infer<typeof WebOrderStatusUpdateSchema>;

/**
 * Owner corrects courier details after handover (a typo in the tracking number, a changed courier).
 * Send only the fields to change; courierTrackingUrl: null removes the link.
 */
export const WebOrderCourierUpdateSchema = z
  .object({
    courierName: CourierNameSchema.optional(),
    trackingNumber: TrackingNumberSchema.optional(),
    courierTrackingUrl: CourierTrackingUrlSchema.nullable().optional(),
  })
  .strict()
  .refine((v) => Object.values(v).some((x) => x !== undefined), {
    message: 'Send at least one courier detail to change',
  });
export type WebOrderCourierUpdate = z.infer<typeof WebOrderCourierUpdateSchema>;

// ---------- Track My Order (W7) ----------

/**
 * V2: no order-number-only lookup. Each order gets a long random tracking token, sent to the
 * customer in the confirmation SMS as a link (/track/<token>). Logged-in customers can also see
 * their orders under My Account (W8).
 */
export const TrackingTokenSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9_-]{32,128}$/, 'This tracking link is not valid');

export const WebOrderTrackQuerySchema = z.object({ token: TrackingTokenSchema });
export type WebOrderTrackQuery = z.infer<typeof WebOrderTrackQuerySchema>;

/** What the public tracking page shows: no address, no customer details. */
export const WebOrderTrackResponseSchema = z.object({
  orderNumber: WebOrderNumberSchema,
  status: WebOrderStatusSchema,
  paymentMethod: PaymentMethodSchema,
  paymentStatus: PaymentStatusSchema,
  total: MoneySchema,
  courierName: z.string().nullable(),
  trackingNumber: z.string().nullable(),
  courierTrackingUrl: z.string().nullable(),
  updatedAt: z.coerce.date(),
});
export type WebOrderTrackResponse = z.infer<typeof WebOrderTrackResponseSchema>;

/**
 * What checkout (W5) gets back, for the confirmation page (W6).
 * The tracking token is returned once here and sent by SMS; it is never listed anywhere else.
 */
export const WebOrderCreatedResponseSchema = WebOrderTrackResponseSchema.extend({
  trackingToken: TrackingTokenSchema,
  subtotal: MoneySchema,
  deliveryCharge: MoneySchema,
  lines: z.array(WebOrderLineSchema),
});
export type WebOrderCreatedResponse = z.infer<typeof WebOrderCreatedResponseSchema>;

// ---------- COD cash (M8) ----------

/**
 * The owner follows the cash for a cash-on-delivery order:
 *   awaiting_collection -> collected   the courier took the cash from the customer (order delivered)
 *   collected           -> remitted    the courier paid that cash to Jogy
 * Refunds are not moved from here: they follow the refund process.
 */
export const COD_CASH_STATUSES = ['collected', 'remitted'] as const;
export type CodCashStatus = (typeof COD_CASH_STATUSES)[number];

/** For each COD cash status, the payment status it must come from. */
export const COD_CASH_FROM: Record<CodCashStatus, PaymentStatus> = {
  collected: 'awaiting_collection',
  remitted: 'collected',
};

/** The next COD cash step for an order, or null when there is none. */
export function nextCodCashStep(order: {
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  status: WebOrderStatus;
}): CodCashStatus | null {
  if (order.paymentMethod !== 'cod') return null;
  if (order.paymentStatus === 'awaiting_collection' && order.status === 'delivered') {
    return 'collected';
  }
  if (order.paymentStatus === 'collected') return 'remitted';
  return null;
}

export const WebOrderCodCashUpdateSchema = z.object({ status: z.enum(COD_CASH_STATUSES) });
export type WebOrderCodCashUpdate = z.infer<typeof WebOrderCodCashUpdateSchema>;

const CodCashTotalSchema = z.object({
  orders: z.number().int().nonnegative(),
  amount: MoneySchema,
});

/** The COD cash position, over all orders (no date range: cash owed is owed until paid). */
export const CodCashSummaryResponseSchema = z.object({
  /** Handed to the courier or delivered, cash not yet marked as collected. */
  toCollect: CodCashTotalSchema,
  /** Collected by the courier, not yet paid to Jogy: what the courier owes. */
  courierOwes: CodCashTotalSchema,
  /** Paid to Jogy. */
  remitted: CodCashTotalSchema,
});
export type CodCashSummaryResponse = z.infer<typeof CodCashSummaryResponseSchema>;
