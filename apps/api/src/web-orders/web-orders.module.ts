import { Module } from '@nestjs/common';
import { ProductsModule } from '../products/products.module';
import { SettingsModule } from '../settings/settings.module';
import { PublicRateLimitGuard, PublicRateLimiter } from './public-rate-limiter';
import { ShopCatalogueController } from './shop-catalogue.controller';
import { WebOrdersController } from './web-orders.controller';
import { WebOrdersService } from './web-orders.service';

@Module({
  imports: [SettingsModule, ProductsModule],
  controllers: [WebOrdersController, ShopCatalogueController],
  providers: [WebOrdersService, PublicRateLimiter, PublicRateLimitGuard],
  // The limiter is exported so other modules' public routes can be counted on the same windows
  // rather than each standing up its own counters: M6's PayHere checkout uses the `track` budget.
  exports: [WebOrdersService, PublicRateLimiter, PublicRateLimitGuard],
})
export class WebOrdersModule {}
