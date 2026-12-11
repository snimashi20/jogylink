import {
  type ArgumentsHost,
  CanActivate,
  Catch,
  ExecutionContext,
  type ExceptionFilter,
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
 * The shop's checkout reaches the API from the web server, not from the visitor. On Vercel
 * (docs/hosting.md) that server's functions leave from a pool of changing addresses, so here
 * "per caller" means per Vercel address: NOT a shop-wide cap, and the real total is an unknown
 * multiple of these numbers. What these limits do guarantee is that a script calling the API
 * directly is capped on its own address. What protects one customer from another is the
 * per-customer checkout limit in the web app (apps/web/lib/checkout-limit.ts). The only true
 * shop-wide cap is the daily ceiling below.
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

/** Thrown when a window or the daily ceiling is full. TooManyRequestsFilter adds the headers. */
export class TooManyRequests extends HttpException {
  /**
   * `dailyCeiling`: the shop's order limit for the day is reached. Then the customer is always
   * told to call or WhatsApp, however close midnight is: waiting is not a real option for them.
   */
  constructor(
    readonly retryAfterSeconds: number,
    dailyCeiling = false,
  ) {
    const minutes = Math.ceil(retryAfterSeconds / 60);
    super(
      {
        message: dailyCeiling
          ? 'Too many orders right now. Please call or WhatsApp us to place your order.'
          : retryAfterSeconds < 120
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
      // A trigger, not a cap: past 10 000 windows, expired ones are swept when a new one opens.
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
 * Applies the limits before validation (ZodValidationPipe) and before @Header() run. (Express
 * has already parsed the JSON body by then; its 100 kb limit, not this guard, bounds that cost.)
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
    const caller = context.switchToHttp().getRequest<Request>().ip ?? 'unknown';
    for (const route of routes) this.limiter.hit(route, caller);
    return true;
  }
}

/**
 * Adds `Retry-After` and `Cache-Control: no-store` to a TooManyRequests 429, wherever on the
 * route it was thrown (the guard's window or the service's daily ceiling).
 *
 * Registered once, globally, in configureApp (bootstrap.ts), so a new public route that mounts
 * PublicRateLimitGuard is covered without doing anything. The login lockout's 429
 * (auth/login-attempt-limiter.ts, M1) is a different class and is not covered.
 */
@Catch(TooManyRequests)
export class TooManyRequestsFilter implements ExceptionFilter {
  catch(err: TooManyRequests, host: ArgumentsHost): void {
    host
      .switchToHttp()
      .getResponse<Response>()
      .status(err.getStatus())
      .setHeader('Retry-After', String(err.retryAfterSeconds))
      .setHeader('Cache-Control', 'no-store')
      .json(err.getResponse());
  }
}
