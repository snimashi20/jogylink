import { Module } from '@nestjs/common';
import { CreditModule } from '../credit/credit.module';
import { SmsModule } from '../sms/sms.module';
import { ShopSmsController } from './shop-sms.controller';
import { ShopSms } from './shop-sms';

/**
 * M8 — SMS to retail shops: bill, payment and return-credit texts after a van sync, and the
 * owner's balance reminder. Exported for M6's sync endpoint, which says when an event is new.
 */
@Module({
  imports: [SmsModule, CreditModule],
  controllers: [ShopSmsController],
  providers: [ShopSms],
  exports: [ShopSms],
})
export class ShopSmsModule {}
