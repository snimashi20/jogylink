import { HttpException, HttpStatus, Injectable } from '@nestjs/common';

/**
 * M8 — limits on the PUBLIC website routes (V2 section 13: rate limits).
 *
 * Fixed window per (route, caller IP), in memory: fine for the single API instance this project
 * runs (the same approach as the login lockout).
 *
 * The shop's checkout reaches the API from the web server, so every customer arrives from that
 * one address here. These limits are therefore generous: they stop a script hammering the API,
 * not a customer. The per-customer checkout limit belongs in the web app's checkout action
 * (it comes with the W5 checkout PR).
 */
export const PUBLIC_LIMITS = {
  /** Orders placed per caller per 10 minutes. */
  checkout: { limit: 60, windowSeconds: 10 * 60 },
  /** Tracking lookups per caller per minute. */
  track: { limit: 120, windowSeconds: 60 },
  /** Catalogue reads per caller per minute (each one reads every product). */
  catalogue: { limit: 300, windowSeconds: 60 },
} as const;

export type PublicRoute = keyof typeof PUBLIC_LIMITS;

@Injectable()
export class PublicRateLimiter {
  private readonly windows = new Map<string, { count: number; resetAt: number }>();

  /** Counts one request; throws 429 with a retry time once the window is full. */
  hit(route: PublicRoute, caller: string, now = Date.now()): void {
    const { limit, windowSeconds } = PUBLIC_LIMITS[route];
    const key = `${route}:${caller}`;
    let window = this.windows.get(key);
    if (!window || window.resetAt <= now) {
      if (this.windows.size > 10_000) this.sweep(now);
      window = { count: 0, resetAt: now + windowSeconds * 1000 };
      this.windows.set(key, window);
    }
    window.count += 1;
    if (window.count > limit) {
      throw new HttpException(
        {
          message: 'Too many requests. Please wait a little and try again.',
          retryAfterSeconds: Math.ceil((window.resetAt - now) / 1000),
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  clear(): void {
    this.windows.clear();
  }

  private sweep(now: number): void {
    for (const [key, w] of this.windows) if (w.resetAt <= now) this.windows.delete(key);
  }
}
