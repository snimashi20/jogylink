import { Controller, Get, Header, Inject, UseGuards } from '@nestjs/common';
import type { WebProduct } from '@jogylink/shared';
import { Public } from '../auth/decorators';
import { ProductsService } from '../products/products.service';
import { PublicRateLimitGuard, RateLimit } from './public-rate-limiter';

/**
 * M8 — the public shop's product list (W2 catalogue).
 * Active products at the RETAIL price only; the wholesale price is never published.
 * The pricing itself stays in M1's ProductsService.listForWeb().
 *
 * Every call reads every product plus the retail_markup setting, so a successful answer may be
 * cached for a minute (a price change shows within 60 s) and the route is rate limited per
 * caller. The limit runs in a guard, before @Header, so a 429 is never cacheable.
 */
@Controller('shop')
export class ShopCatalogueController {
  constructor(@Inject(ProductsService) private readonly products: ProductsService) {}

  @Public()
  @UseGuards(PublicRateLimitGuard)
  @RateLimit('catalogue')
  @Get('products')
  @Header('Cache-Control', 'public, max-age=60')
  list(): Promise<WebProduct[]> {
    return this.products.listForWeb();
  }
}
