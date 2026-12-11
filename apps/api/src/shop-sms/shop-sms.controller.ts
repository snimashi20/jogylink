import { Controller, HttpCode, Inject, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { Roles } from '../auth/decorators';
import { ShopSms, type ReminderResult } from './shop-sms';

/**
 * M8 — SMS to retail shops.
 *   POST /api/shop-sms/:shopId/balance-reminder   owner   text the shop what it owes (A9)
 */
@Controller('shop-sms')
export class ShopSmsController {
  constructor(@Inject(ShopSms) private readonly sms: ShopSms) {}

  @Roles('owner')
  @Post(':shopId/balance-reminder')
  @HttpCode(200)
  balanceReminder(@Param('shopId', new ParseUUIDPipe()) shopId: string): Promise<ReminderResult> {
    return this.sms.balanceReminder(shopId);
  }
}
