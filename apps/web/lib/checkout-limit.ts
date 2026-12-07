import 'server-only';

/**
 * W5 — the per-customer checkout limit: at most 5 orders per visitor per 10 minutes. Orders
 * placed and 429s count; attempts the shop turned down (a 400, a network failure) do not.
 *
 * The API sees every customer arrive from this web server's address, so its own limits are
 * shop-wide (they stop scripts calling the API directly). This one is keyed on the visitor's
 * address, so one person hammering "Place order" is slowed down without locking everyone else
 * out.
 *
 * BEST-EFFORT, PER INSTANCE. The count lives in this server's memory. On Vercel (docs/hosting.md)
 * a server action runs in serverless instances, each with its own count, and a cold start resets
 * it: quick repeated clicks usually reach the same warm instance and are caught, but requests
 * spread over several instances are not. It is a courtesy limit for a real customer, not a
 * defence against a script; that is the API's job (its per-caller limits and the daily ceiling,
 * which counts real orders in the database).
 */
export const CHECKOUT_LIMIT = { limit: 5, windowSeconds: 10 * 60 } as const;

const windows = new Map<string, { count: number; resetAt: number }>();

function liveWindow(visitor: string, now: number) {
  const w = windows.get(visitor);
  return w && w.resetAt > now ? w : undefined;
}

/**
 * Checks without counting. Returns the seconds to wait when the visitor has used up the limit,
 * otherwise null. Call it BEFORE asking the API.
 */
export function checkoutWait(visitor: string, now = Date.now()): number | null {
  const w = liveWindow(visitor, now);
  return w && w.count >= CHECKOUT_LIMIT.limit ? Math.ceil((w.resetAt - now) / 1000) : null;
}

/**
 * Counts one attempt. Call it AFTER the API answered, and only for an order that was placed or
 * a 429: an attempt the shop itself turned down (a 400 for an item no longer sold, a network
 * failure) must not lock a customer out for fixing their cart and trying again.
 */
export function recordCheckout(visitor: string, now = Date.now()): void {
  let w = liveWindow(visitor, now);
  if (!w) {
    // A trigger, not a cap: expired windows are swept when the map gets large.
    if (windows.size > 10_000) {
      for (const [k, v] of windows) if (v.resetAt <= now) windows.delete(k);
    }
    w = { count: 0, resetAt: now + CHECKOUT_LIMIT.windowSeconds * 1000 };
    windows.set(visitor, w);
  }
  w.count += 1;
}

export function clearCheckoutLimit(): void {
  windows.clear();
}

/**
 * Proxies between the visitor and this server that add an `x-forwarded-for` entry: Vercel's edge
 * only. If a CDN is ever put in front, this must become 2, or every visitor shares the CDN's
 * address and the limit silently becomes shop-wide again.
 */
export const TRUSTED_PROXY_HOPS = 1;

/**
 * The visitor's address, from headers a visitor cannot set:
 *
 * 1. `x-vercel-forwarded-for`: set by Vercel itself. Read from the END too, the same as below, so
 *    it stays safe even if it ever arrives as a chain.
 * 2. Otherwise the `x-forwarded-for` entry our trusted proxy added: counting TRUSTED_PROXY_HOPS
 *    from the END. Entries before it can be typed in by the visitor.
 *
 * `x-real-ip` is deliberately NOT used: a proxy may pass a visitor-supplied one through, and a
 * visitor could then change it on every request and never be counted.
 *
 * Null when neither is there (local development): then no per-visitor limit applies, rather than
 * putting every visitor in one shared bucket.
 */
export function visitorAddress(get: (name: string) => string | null): string | null {
  return (
    lastEntry(get('x-vercel-forwarded-for'), 1) ??
    lastEntry(get('x-forwarded-for'), TRUSTED_PROXY_HOPS)
  );
}

/** The entry `hops` from the END of a comma list: the spoof-proof end. Null if there is none. */
function lastEntry(header: string | null, hops: number): string | null {
  const entries = header
    ?.split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return entries?.at(-hops) ?? null;
}

/** "about 10 minutes", "about 2 minutes", "a minute": the real wait, not a guess. */
export function waitInWords(seconds: number): string {
  const minutes = Math.ceil(seconds / 60);
  return minutes <= 1 ? 'a minute' : `about ${minutes} minutes`;
}
