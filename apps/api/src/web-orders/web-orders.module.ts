import { Module } from '@nestjs/common';
import { ProductsModule } from '../products/products.module';
import { SettingsModule } from '../settings/settings.module';
import { PublicRateLimiter } from './public-rate-limiter';
import { ShopCatalogueController } from './shop-catalogue.controller';
import { WebOrdersController } from './web-orders.controller';
import { WebOrdersService } from './web-orders.service';

@Module({
  imports: [SettingsModule, ProductsModule],
  controllers: [WebOrdersController, ShopCatalogueController],
  providers: [WebOrdersService, PublicRateLimiter],
  exports: [WebOrdersService],
})
export class WebOrdersModule {}
