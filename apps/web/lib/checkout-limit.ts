/**
 * W5 — the per-customer checkout limit: at most 5 orders per visitor per 10 minutes.
 *
 * The API sees every customer arrive from this web server's address, so its own limits are
 * shop-wide (they stop scripts calling the API directly). This one is keyed on the visitor's
 * address, so one person hammering "Place order" is slowed down without locking everyone else
 * out. In memory, like the API's limiter: fine for the one web server this project runs.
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
 * The visitor's address as our hosting proxy saw it. `x-real-ip` when the proxy sets it,
 * otherwise the LAST `x-forwarded-for` entry: that one is added by the proxy itself, while the
 * first can be typed in by the visitor. Null when neither is there (local development): then
 * no per-visitor limit applies, rather than putting every visitor in one shared bucket.
 */
export function visitorAddress(get: (name: string) => string | null): string | null {
  const real = get('x-real-ip')?.trim();
  if (real) return real;
  const forwarded = get('x-forwarded-for')
    ?.split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return forwarded?.at(-1) ?? null;
}
