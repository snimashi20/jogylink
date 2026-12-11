import type { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Env } from './config/env';
import { TooManyRequestsFilter } from './web-orders/public-rate-limiter';

/** Settings shared by the real server and the tests, so tests exercise the same setup. */
export function configureApp(app: INestApplication, env: Env): void {
  // The phone posts the return photo as base64 JSON. Nest's own parser is 100 KB and would
  // refuse a camera picture, so a larger parser is registered first and consumes the body.
  const parsers = app.getHttpAdapter() as {
    useBodyParser?: (
      type: 'json' | 'urlencoded',
      rawBody: boolean,
      options: { limit: string },
    ) => void;
  };
  parsers.useBodyParser?.('json', false, { limit: '12mb' });
  parsers.useBodyParser?.('urlencoded', false, { limit: '1mb' });

  app.setGlobalPrefix('api');
  app.enableCors({ origin: env.CORS_ORIGIN.split(',').map((o) => o.trim()) });
  app.enableShutdownHooks();
  // Global, so every route that throws TooManyRequests gets Retry-After and no-store without
  // having to remember @UseFilters. It catches only that class, nothing else.
  app.useGlobalFilters(new TooManyRequestsFilter());

  const express = app as NestExpressApplication;
  express.disable('x-powered-by');
  // Behind Railway's proxy, req.ip must be the real client for login lockout to work.
  if (env.NODE_ENV === 'production') express.set('trust proxy', 1);
}
