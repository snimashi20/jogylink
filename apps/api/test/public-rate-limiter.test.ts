import { HttpException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import {
  PUBLIC_LIMITS,
  PublicRateLimiter,
  TooManyRequests,
} from '../src/web-orders/public-rate-limiter';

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
    expect((err?.getResponse() as { message: string }).message).toMatch(/about 10 minutes/);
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

  it('words a wait of an hour or more as "call us", not as a number of minutes', () => {
    const msg = (s: number) =>
      (new TooManyRequests(s).getResponse() as { message: string }).message;
    expect(msg(30)).toMatch(/wait a minute/);
    expect(msg(600)).toMatch(/about 10 minutes/);
    expect(msg(86_400)).toMatch(/call or WhatsApp us/);
  });

  it('always offers call or WhatsApp at the daily ceiling, even a few minutes before midnight', () => {
    const err = new TooManyRequests(180, true);
    expect(err.getStatus()).toBe(429);
    expect((err.getResponse() as { message: string }).message).toMatch(/call or WhatsApp us/);
    expect(err.getResponse()).toMatchObject({ retryAfterSeconds: 180 });
  });
});
