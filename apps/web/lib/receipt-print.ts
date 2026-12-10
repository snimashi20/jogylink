/**
 * A7 — turning a stored sale's receipt text into something a printer can produce again.
 *
 * The receipt body itself is M5's: the API returns the 48-column thermal text from
 * `formatThermalReceipt`. This module does the two things a *reprint* needs on top of it, and
 * nothing else — the wording of the receipt is not ours to restyle.
 */

/** M5's thermal column count (`RECEIPT_WIDTH` in packages/shared/src/sale.ts). */
export const RECEIPT_WIDTH = 48;

function centre(text: string): string {
  if (text.length >= RECEIPT_WIDTH) return text.slice(0, RECEIPT_WIDTH);
  const left = Math.floor((RECEIPT_WIDTH - text.length) / 2);
  return ' '.repeat(left) + text;
}

/** "2026-12-08 14:32" in the business's time zone, so the stamp matches the shop's clock. */
export function formatReprintStamp(at: Date, timeZone = 'Asia/Colombo'): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(at);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  // en-CA gives a 24-hour clock, but hour '24' appears at midnight in some runtimes.
  const hour = get('hour') === '24' ? '00' : get('hour');
  return `${get('year')}-${get('month')}-${get('day')} ${hour}:${get('minute')}`;
}

export interface ReprintOptions {
  /** The receipt text exactly as the API returned it. */
  thermalText: string;
  reprintedAt: Date;
  /** Who asked for it, so a disputed copy can be traced to a person. */
  reprintedBy: string;
  timeZone?: string;
}

/**
 * Stamps a copy as a copy.
 *
 * A reprint that looks identical to the original is a second receipt for one sale, and a shop
 * holding two can reasonably believe it paid twice — or present one as evidence of a sale that
 * was already settled. So the marker goes at the top AND the bottom: thermal paper is read and
 * torn at either end, and a header alone is lost the moment someone trims the slip.
 *
 * The stamp is added here rather than in `formatThermalReceipt` because that function is M5's and
 * is also what prints the original on the device. Giving it a reprint flag is the tidier home for
 * this and is worth raising with them; it is not something to change from inside A7.
 */
export function buildReprintText({
  thermalText,
  reprintedAt,
  reprintedBy,
  timeZone,
}: ReprintOptions): string {
  const rule = '='.repeat(RECEIPT_WIDTH);
  const stamp = formatReprintStamp(reprintedAt, timeZone);
  const marker = [
    rule,
    centre('*** REPRINT — NOT THE ORIGINAL ***'),
    centre(`${stamp} by ${reprintedBy}`),
    rule,
  ];
  return [...marker, thermalText, ...marker].join('\n');
}

const ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ESCAPES[c] ?? c);
}

/**
 * A standalone HTML document holding just the receipt, for printing in an isolated frame.
 *
 * Printing the admin page itself would carry the sidebar, the header and the table onto the
 * paper, and `@media print` rules to hide them would have to be maintained by every page that
 * ever prints. A document with nothing else in it cannot pick up the shell by accident.
 *
 * 80mm is the common thermal roll; `@page` keeps the margins off so 48 columns still fit.
 */
export function buildReceiptPrintDocument(text: string, title = 'Receipt'): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(title)}</title>
<style>
  @page { size: 80mm auto; margin: 0; }
  html, body { margin: 0; padding: 0; background: #fff; }
  pre {
    margin: 0;
    padding: 4mm 2mm;
    font-family: "Courier New", Courier, monospace;
    /* 48 columns across 80mm, less the padding, lands near 10px. */
    font-size: 10px;
    line-height: 1.35;
    white-space: pre;
    color: #000;
  }
</style>
</head>
<body><pre>${escapeHtml(text)}</pre></body>
</html>`;
}
