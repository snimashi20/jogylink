import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Post,
  Query,
  UseFilters,
  UseGuards,
} from '@nestjs/common';
import {
  PayHereCheckoutRequestSchema,
  PayHereNotificationSchema,
  PayHereReconciliationQuerySchema,
  type PayHereCheckoutForm,
  type PayHereCheckoutRequest,
  type PayHereNotification,
  type PayHereReconciliationQuery,
  type PayHereReconciliationResponse,
} from '@jogylink/shared';
import { Public, Roles } from '../auth/decorators';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import {
  PublicRateLimitGuard,
  RateLimit,
  TooManyRequestsFilter,
} from '../web-orders/public-rate-limiter';
import { PayHereService } from './payhere.service';

/**
 * M6 — PayHere.
 *   POST /api/payments/payhere/checkout         public  form fields for the browser to POST (W5)
 *   POST /api/payments/payhere/notify           public  PayHere's server-to-server callback
 *   GET  /api/payments/payhere/reconciliation   owner   every verified callback, and what we did
 *
 * The two public routes are public for different reasons, and neither is unauthenticated by
 * accident:
 *
 * - `checkout` is reached by a customer who has just placed an order and has no account. It is
 *   authorised by the order's random tracking token, the same secret M8 uses for order tracking.
 * - `notify` is called by PayHere's servers, which cannot hold one of our tokens. It is
 *   authorised by `md5sig` — an HMAC-shaped signature over the fields, keyed by the merchant
 *   secret — which the service verifies before it believes or records anything.
 */
@Controller('payments/payhere')
export class PayHereController {
  constructor(@Inject(PayHereService) private readonly payhere: PayHereService) {}

  /**
   * Rate limited on the `track` window, the same one M8's order-tracking route uses.
   *
   * Both are public, both are reached with a tracking token, and both are a cheap read an attacker
   * could use to guess tokens — so they share one budget on purpose, rather than this route
   * getting a second allowance of its own. The limit is per caller IP, and the shop reaches the API
   * from the web server, so this stops a script and not a customer.
   *
   * `notify` below is deliberately NOT limited: PayHere's servers call it, it is the only report
   * that money moved, and a 429 there would throw away a real payment notification.
   */
  @Public()
  @UseGuards(PublicRateLimitGuard)
  @UseFilters(TooManyRequestsFilter)
  @RateLimit('track')
  @Post('checkout')
  @HttpCode(200)
  checkout(
    @Body(new ZodValidationPipe(PayHereCheckoutRequestSchema)) body: PayHereCheckoutRequest,
  ): Promise<PayHereCheckoutForm> {
    return this.payhere.checkoutForm(body.token);
  }

  /**
   * PayHere posts `application/x-www-form-urlencoded`, not JSON.
   *
   * Answers 200 with a short body. PayHere never shows this response to anyone — the callback is
   * server-to-server and `notify_url` is never loaded in the browser — so there is nothing to
   * render; what matters is that it returns promptly and does not leak what the server concluded
   * to an unauthenticated caller.
   */
  @Public()
  @Post('notify')
  @HttpCode(200)
  async notify(
    @Body(new ZodValidationPipe(PayHereNotificationSchema)) body: PayHereNotification,
  ): Promise<string> {
    await this.payhere.handleNotification(body);
    return 'OK';
  }

  @Roles('owner')
  @Get('reconciliation')
  reconciliation(
    @Query(new ZodValidationPipe(PayHereReconciliationQuerySchema))
    query: PayHereReconciliationQuery,
  ): Promise<PayHereReconciliationResponse> {
    return this.payhere.reconciliation(query);
  }
}
