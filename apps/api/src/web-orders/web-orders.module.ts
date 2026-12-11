import { Module } from '@nestjs/common';
import { ProductsModule } from '../products/products.module';
import { SettingsModule } from '../settings/settings.module';
import { SmsModule } from '../sms/sms.module';
import { OrderSms } from './order-sms';
import { WebOrderAnalyticsController } from './web-order-analytics.controller';
import { WebOrderAnalyticsService } from './web-order-analytics.service';
import { PublicRateLimitGuard, PublicRateLimiter } from './public-rate-limiter';
import { ShopCatalogueController } from './shop-catalogue.controller';
import { WebOrdersController } from './web-orders.controller';
import { WebOrderFeedbackService } from './web-order-feedback.service';
import { WebOrderProblemsController } from './web-order-problems.controller';
import { WebOrderProblemsService } from './web-order-problems.service';
import { WebOrdersService } from './web-orders.service';

@Module({
  imports: [SettingsModule, ProductsModule, SmsModule],
  controllers: [
    WebOrdersController,
    ShopCatalogueController,
    WebOrderAnalyticsController,
    WebOrderProblemsController,
  ],
  providers: [
    WebOrdersService,
    WebOrderFeedbackService,
    WebOrderProblemsService,
    WebOrderAnalyticsService,
    OrderSms,
    PublicRateLimiter,
    PublicRateLimitGuard,
  ],
  // The limiter is exported so other modules' public routes can be counted on the same windows
  // rather than each standing up its own counters: M6's PayHere checkout uses the `track` budget.
  exports: [WebOrdersService, PublicRateLimiter, PublicRateLimitGuard],
})
export class WebOrdersModule {}
