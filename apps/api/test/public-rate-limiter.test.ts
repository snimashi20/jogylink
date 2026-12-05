import { HttpException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { PUBLIC_LIMITS, PublicRateLimiter } from '../src/web-orders/public-rate-limiter';

describe('PublicRateLimiter', () => {
  it('allows up to the limit, then answers 429 with a retry time', () => {
    const limiter = new PublicRateLimiter();
    const { limit } = PUBLIC_LIMITS.checkout;
    for (let i = 0; i < limit; i++) limiter.hit('checkout', '1.2.3.4', 0);
    expect(() => limiter.hit('checkout', '1.2.3.4', 1000)).toThrow(HttpException);
    // The window is still full, so a second call can be inspected safely.
    let err: HttpException | undefined;
    try {
      limiter.hit('checkout', '1.2.3.4', 1000);
    } catch (e) {
      err = e as HttpException;
    }
    expect(err?.getStatus()).toBe(429);
    expect(err?.getResponse()).toMatchObject({ retryAfterSeconds: 599 });
    expect(JSON.stringify(err?.getResponse())).toMatch(/about 10 minutes/);
  });

  it('counts each caller and each route separately', () => {
    const limiter = new PublicRateLimiter();
    for (let i = 0; i < PUBLIC_LIMITS.checkout.limit; i++) limiter.hit('checkout', 'a', 0);
    expect(() => limiter.hit('checkout', 'b', 0)).not.toThrow();
    expect(() => limiter.hit('track', 'a', 0)).not.toThrow();
  });

  it('starts a fresh window once the old one has passed', () => {
    const limiter = new PublicRateLimiter();
    const { limit, windowSeconds } = PUBLIC_LIMITS.track;
    for (let i = 0; i < limit; i++) limiter.hit('track', 'a', 0);
    expect(() => limiter.hit('track', 'a', windowSeconds * 1000)).not.toThrow();
  });

  it('keeps the daily checkout total under the yearly order-number space', () => {
    // WO-<year>-<5 digits> allows 99,999 orders a year.
    expect(PUBLIC_LIMITS.checkoutDaily.limit * 366).toBeLessThan(99_999);
  });
});
