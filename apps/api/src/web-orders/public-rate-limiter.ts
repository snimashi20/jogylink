import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';

/**
 * M8 — limits on the PUBLIC website routes (V2 section 13: rate limits).
 *
 * Fixed window per (route, caller IP), in memory: fine for the single API instance this project
 * runs (the same approach as the login lockout).
 *
 * The shop's checkout reaches the API from the web server, so every customer arrives from that
 * one address here. The per-caller limits are therefore generous: they stop a script hammering
 * the API, not a customer. The per-customer checkout limit belongs in the web app's checkout
 * action (it comes with the W5 checkout PR).
 *
 * The daily ceiling on web orders is NOT here: it counts orders that exist in the database
 * (WebOrdersService), so junk requests cannot spend it and a restart cannot reset it.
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

/** Thrown when a window is full. Carries the wait so the guard can send Retry-After. */
export class TooManyRequests extends HttpException {
  constructor(readonly retryAfterSeconds: number) {
    const minutes = Math.ceil(retryAfterSeconds / 60);
    super(
      {
        message:
          retryAfterSeconds < 120
            ? 'Too many requests. Please wait a minute and try again.'
            : retryAfterSeconds < 3600
              ? `Too many requests. Please try again in about ${minutes} minutes.`
              : 'Too many orders right now. Please call or WhatsApp us to place your order.',
        retryAfterSeconds,
      },
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
}

@Injectable()
export class PublicRateLimiter {
  private readonly windows = new Map<string, { count: number; resetAt: number }>();

  /** Counts one request; throws TooManyRequests (429) once the window is full. */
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
      throw new TooManyRequests(Math.ceil((window.resetAt - now) / 1000));
    }
  }

  clear(): void {
    this.windows.clear();
  }

  private sweep(now: number): void {
    for (const [key, w] of this.windows) if (w.resetAt <= now) this.windows.delete(key);
  }
}

const RATE_LIMIT_KEY = 'publicRateLimits';

/**
 * Marks a public route as rate limited. Several routes may be given; each is counted.
 * Use together with @UseGuards(PublicRateLimitGuard), on a handler or a controller class.
 */
export const RateLimit = (...routes: PublicRoute[]) => SetMetadata(RATE_LIMIT_KEY, routes);

/**
 * Applies the limits BEFORE anything else runs: before the body is parsed and validated, and
 * before @Header() is applied, so a 429 never carries a route's Cache-Control and cannot be
 * stored by a shared cache. A 429 says `Cache-Control: no-store` and `Retry-After`.
 */
@Injectable()
export class PublicRateLimitGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(PublicRateLimiter) private readonly limiter: PublicRateLimiter,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const routes =
      this.reflector.getAllAndOverride<PublicRoute[] | undefined>(RATE_LIMIT_KEY, [
        context.getHandler(),
        context.getClass(),
      ]) ?? [];
    const req = context.switchToHttp().getRequest<Request>();
    const caller = req.ip ?? 'unknown';
    try {
      for (const route of routes) {
        this.limiter.hit(route, caller);
      }
    } catch (err) {
      if (err instanceof TooManyRequests) {
        const res = context.switchToHttp().getResponse<Response>();
        res.setHeader('Retry-After', String(err.retryAfterSeconds));
        res.setHeader('Cache-Control', 'no-store');
      }
      throw err;
    }
    return true;
  }
}
