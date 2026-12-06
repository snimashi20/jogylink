import { Module } from '@nestjs/common';
import { WebOrdersModule } from '../web-orders/web-orders.module';
import { PayHereController } from './payhere.controller';
import { PayHereService } from './payhere.service';

/**
 * M6 — card payments through PayHere.
 *
 * Owns no other module's data: it reads M8's `web_order` to price a checkout and to move that
 * order's payment status, and owns `payhere_notification` itself. `PayHereService` is exported
 * because M8's order screens will want the reconciliation figures beside an order.
 *
 * `WebOrdersModule` is imported for its `PublicRateLimiter` and guard, which the public checkout
 * route uses. Deliberately the one shared instance rather than a second set of counters here: the
 * limiter keeps its windows in memory per (route, caller IP), so two instances would mean two
 * budgets under one route name and `moduleRef.get(PublicRateLimiter)` would no longer name a
 * single thing — which is a trap for anyone writing a test against it.
 */
@Module({
  imports: [WebOrdersModule],
  controllers: [PayHereController],
  providers: [PayHereService],
  exports: [PayHereService],
})
export class PaymentsModule {}
