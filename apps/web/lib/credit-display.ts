import {
  AGEING_BUCKETS,
  AGEING_BUCKET_LABELS,
  type AgeingBucket,
  type CreditEntryKind,
} from '@jogylink/shared';
import { formatRs } from './format';

/**
 * M6 — how credit figures are written on screen. Kept out of the components so the wording is
 * the same on A9, the A1 widgets and the A12 report, and so it can be tested without rendering.
 */

/** Short column headings for the ageing table. The full sentences are in AGEING_BUCKET_LABELS. */
export const BUCKET_COLUMNS: Record<AgeingBucket, string> = {
  not_due: 'Not due',
  days_1_30: '1–30',
  days_31_60: '31–60',
  days_61_90: '61–90',
  days_90_plus: '90+',
};

export const BUCKET_ORDER = AGEING_BUCKETS;
export { AGEING_BUCKET_LABELS };

/**
 * A balance in words, because the sign alone is not readable: a negative balance means the shop
 * has paid more than it owes, which is not a debt of "minus Rs 200".
 */
export function describeBalance(balance: number): string {
  if (balance > 0) return `${formatRs(balance)} owed`;
  if (balance < 0) return `${formatRs(Math.abs(balance))} in credit`;
  return 'Settled';
}

/** The headline figure on its own, for a big number. "Rs 0.00" when nothing is owed. */
export function formatBalance(balance: number): string {
  return formatRs(Math.abs(balance));
}

/** A ledger amount with its sign spelled out, so a statement column cannot be misread. */
export function formatMovement(amount: number): string {
  return `${amount < 0 ? '−' : '+'}${formatRs(Math.abs(amount))}`;
}

const KIND_LABELS: Record<CreditEntryKind, string> = {
  sale: 'Credit sale',
  payment: 'Payment',
  return: 'Return credit',
  adjustment: 'Adjustment',
};

export function describeKind(kind: CreditEntryKind): string {
  return KIND_LABELS[kind];
}

/** "9 Nov 2026". Dates are shown in the business's own time zone, never the browser's. */
export function formatDay(value: Date, timeZone = 'Asia/Colombo'): string {
  return value.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone,
  });
}

/** How overdue a debt is, as a sentence. Null means nothing is past its due date. */
export function describeOverdue(oldestOverdueDays: number | null): string {
  if (oldestOverdueDays === null) return 'Nothing overdue';
  if (oldestOverdueDays === 1) return 'Oldest debt 1 day overdue';
  return `Oldest debt ${oldestOverdueDays} days overdue`;
}

/**
 * Why a payment amount cannot be used, or null when it is fine. The message says how to fix it,
 * per the UI guide. A shop may pay more than it owes (an advance), so there is no upper bound.
 */
export function paymentProblem(value: string): string | null {
  const trimmed = value.trim();
  if (trimmed === '') return 'Enter the amount the shop paid.';
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) {
    return 'Enter an amount in rupees, with at most two decimals, such as 1500 or 1500.50.';
  }
  if (Number(trimmed) <= 0) return 'The amount must be more than zero.';
  return null;
}
