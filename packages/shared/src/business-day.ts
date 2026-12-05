/**
 * The business's calendar day.
 *
 * Dates that the owner and the shops talk about — the day a sale was made, the day a bill falls
 * due, how many days a debt is overdue — are calendar days in Sri Lanka, not in UTC. The
 * distinction is not academic: Colombo is UTC+5:30, so every instant between midnight and 05:30
 * local falls on the *previous* UTC day. A van that starts its route at 05:00 would have its
 * sales dated a day early, and with a 30-day term their bills would fall due a day early too.
 *
 * So every day boundary in the credit ledger is computed here, in one place, from one time zone.
 */
export const BUSINESS_TIMEZONE = 'Asia/Colombo';

/** One formatter per zone; building them is the expensive part and the ledger ages every shop. */
const formatters = new Map<string, Intl.DateTimeFormat>();

function dayFormatter(timeZone: string): Intl.DateTimeFormat {
  let formatter = formatters.get(timeZone);
  if (!formatter) {
    // en-CA prints a calendar day as YYYY-MM-DD, which is also how the API spells one.
    formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    formatters.set(timeZone, formatter);
  }
  return formatter;
}

/** The calendar day an instant falls on in the business's time zone, as `YYYY-MM-DD`. */
export function businessDay(instant: Date, timeZone: string = BUSINESS_TIMEZONE): string {
  if (Number.isNaN(instant.getTime())) {
    throw new RangeError('A business day needs a real date.');
  }
  return dayFormatter(timeZone).format(instant);
}

/**
 * That calendar day as a `Date` at midnight UTC.
 *
 * Midnight UTC is how a date-only value is spelled everywhere else here: Postgres `date` columns
 * come back that way, and `due_date` is stored that way. It is a label for a day, not an instant
 * in the shop's morning, and nothing should read a time off it.
 */
export function startOfBusinessDay(instant: Date, timeZone: string = BUSINESS_TIMEZONE): Date {
  return new Date(`${businessDay(instant, timeZone)}T00:00:00.000Z`);
}

/** Moves a day label forward (or back) by whole days. */
export function addBusinessDays(day: Date, days: number): Date {
  const moved = new Date(day.getTime());
  moved.setUTCDate(moved.getUTCDate() + days);
  return moved;
}
