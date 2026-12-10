/**
 * M8 — the numbers in the customer policies (/policies).
 *
 * PROPOSED by the project team for a food business; the owner must confirm them before the site
 * goes live. They are kept here, in one place, so changing a rule never means editing the page.
 * Solution Design V2, section 5.1: "Show contact, delivery terms, complaint process and clear
 * return/refund policy"; "Refund through original payment route where feasible".
 */
export const POLICY = {
  /** A damaged, wrong, missing or expired item must be reported within this many hours. */
  reportWithinHours: 48,
  /** After the owner approves a refund, the money is sent back within this many working days. */
  refundWithinWorkingDays: 7,
  /** Shown at the top of the page. Change it whenever a rule changes. */
  lastUpdated: '10 December 2026',
} as const;
