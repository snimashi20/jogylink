/**
 * M8 — per-customer limit on placing orders (V2 section 13: rate limits).
 * The API only sees the web server's address, so the limit for each customer lives here,
 * keyed on the customer's own IP as reported by the host. In memory, per server instance:
 * it stops a script or a stuck button, not a determined attacker (the API has its own limit).
 */
export const CHECKOUT_LIMIT = 5;
export const CHECKOUT_WINDOW_MS = 10 * 60 * 1000;

const windows = new Map<string, { count: number; resetAt: number }>();

/** Counts one checkout. Returns the seconds to wait when the customer is over the limit. */
export function takeCheckoutSlot(
  ip: string,
  now = Date.now(),
): { ok: true } | { ok: false; retryAfterSeconds: number } {
  let w = windows.get(ip);
  if (!w || w.resetAt <= now) {
    if (windows.size > 10_000) {
      for (const [key, old] of windows) if (old.resetAt <= now) windows.delete(key);
    }
    w = { count: 0, resetAt: now + CHECKOUT_WINDOW_MS };
    windows.set(ip, w);
  }
  w.count += 1;
  if (w.count > CHECKOUT_LIMIT) {
    return { ok: false, retryAfterSeconds: Math.ceil((w.resetAt - now) / 1000) };
  }
  return { ok: true };
}

/** The customer's address from the host's proxy headers (first entry of x-forwarded-for). */
export function clientIp(headers: Headers): string {
  const forwarded = headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  return forwarded || headers.get('x-real-ip') || 'unknown';
}

export function resetCheckoutLimits(): void {
  windows.clear();
}
