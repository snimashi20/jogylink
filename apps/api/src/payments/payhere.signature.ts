import { createHash, timingSafeEqual } from 'node:crypto';
import { PAYHERE_SIGNED_FIELDS, type PayHereNotification } from '@jogylink/shared';

/**
 * PayHere's two MD5 signatures (M6).
 *
 * MD5 is not our choice — it is what the gateway specifies, and both sides must compute the same
 * thing or nothing works. It is used here only to prove a message came from a party that knows
 * the shared secret, and the secret never travels, so MD5's collision weakness does not apply.
 * Nothing in this file is reused for anything of our own: passwords are bcrypt (M1) and tokens
 * are random bytes (M8).
 *
 * Both signatures have the same shape: MD5 over a concatenation of fields, with the uppercase
 * MD5 of the merchant secret on the end, the whole thing uppercased.
 *
 *   hash   = to_upper_case(md5(merchant_id + order_id + amount + currency + UPPER_MD5_SECRET))
 *   md5sig = to_upper_case(md5(merchant_id + order_id + payhere_amount + payhere_currency
 *                              + status_code + UPPER_MD5_SECRET))
 *
 * Reference: https://support.payhere.lk/api-&-mobile-sdk/checkout-api (read 2026-12-06).
 */

const md5Upper = (value: string): string =>
  createHash('md5').update(value, 'utf8').digest('hex').toUpperCase();

/**
 * The secret, hashed. PayHere's formula nests it, so the secret itself is never concatenated
 * into anything that could be logged by accident.
 */
const secretDigest = (merchantSecret: string): string => md5Upper(merchantSecret);

/**
 * The `hash` field for the checkout form.
 *
 * `amount` is a **string** on purpose, not a number. PayHere hashes the same text the form posts,
 * so the caller must format it once (`payHereAmount`) and pass that text to both. Taking a number
 * here would invite a `toFixed` in one place and a `toString` in the other, and the only symptom
 * would be "Unauthorized payment request" from the gateway with nothing in our own logs.
 */
export function checkoutHash(input: {
  merchantId: string;
  merchantSecret: string;
  orderId: string;
  amount: string;
  currency: string;
}): string {
  return md5Upper(
    input.merchantId +
      input.orderId +
      input.amount +
      input.currency +
      secretDigest(input.merchantSecret),
  );
}

/**
 * What `md5sig` should be for a notification we just received.
 *
 * Built from the raw strings as they arrived, in PayHere's documented order. PAYHERE_SIGNED_FIELDS
 * keeps that order in one place, next to the schema, so the list cannot drift away from the field
 * names it refers to.
 */
export function notificationSignature(
  notification: PayHereNotification,
  merchantSecret: string,
): string {
  const signed = PAYHERE_SIGNED_FIELDS.map((field) => notification[field]).join('');
  return md5Upper(signed + secretDigest(merchantSecret));
}

/**
 * Whether a notification really came from PayHere.
 *
 * Compared in constant time. The comparison is of two MD5 digests rather than a secret, so a
 * timing leak here would be a weak attack at best, but a signature check is exactly the place
 * where `===` on a secret-derived value becomes a habit, and the habit is what costs something
 * later. The length is checked first because timingSafeEqual throws on a mismatch; a digest's
 * length is public anyway.
 */
export function verifyNotificationSignature(
  notification: PayHereNotification,
  merchantSecret: string,
): boolean {
  const expected = Buffer.from(notificationSignature(notification, merchantSecret), 'utf8');
  const received = Buffer.from(notification.md5sig.trim().toUpperCase(), 'utf8');
  if (expected.length !== received.length) return false;
  return timingSafeEqual(expected, received);
}
