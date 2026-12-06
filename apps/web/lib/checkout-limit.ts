/**
 * W5 — the per-customer checkout limit: at most 5 orders per visitor per 10 minutes.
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

/** Counts one checkout. Returns the seconds to wait when the visitor is over the limit. */
export function checkoutHit(visitor: string, now = Date.now()): number | null {
  let w = windows.get(visitor);
  if (!w || w.resetAt <= now) {
    // A trigger, not a cap: expired windows are swept when the map gets large.
    if (windows.size > 10_000) {
      for (const [k, v] of windows) if (v.resetAt <= now) windows.delete(k);
    }
    w = { count: 0, resetAt: now + CHECKOUT_LIMIT.windowSeconds * 1000 };
    windows.set(visitor, w);
  }
  w.count += 1;
  return w.count > CHECKOUT_LIMIT.limit ? Math.ceil((w.resetAt - now) / 1000) : null;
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
 * 1. `x-vercel-forwarded-for`: set by Vercel itself, never taken from the visitor.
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
  const vercel = get('x-vercel-forwarded-for')?.split(',')[0]?.trim();
  if (vercel) return vercel;
  const forwarded = get('x-forwarded-for')
    ?.split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return forwarded?.at(-TRUSTED_PROXY_HOPS) ?? null;
}

/** "about 10 minutes", "about 2 minutes", "a minute": the real wait, not a guess. */
export function waitInWords(seconds: number): string {
  const minutes = Math.ceil(seconds / 60);
  return minutes <= 1 ? 'a minute' : `about ${minutes} minutes`;
}
