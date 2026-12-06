import { Module } from '@nestjs/common';
import { PayHereController } from './payhere.controller';
import { PayHereService } from './payhere.service';

/**
 * M6 — card payments through PayHere.
 *
 * Needs no other module: it reads M8's `web_order` to price a checkout and to move that order's
 * payment status, and owns `payhere_notification` itself. `PayHereService` is exported because
 * M8's order screens will want the reconciliation figures beside an order.
 */
@Module({
  controllers: [PayHereController],
  providers: [PayHereService],
  exports: [PayHereService],
})
export class PaymentsModule {}
