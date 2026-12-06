import { Controller, Get, Inject, Res, UseFilters, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import type { WebProduct } from '@jogylink/shared';
import { Public } from '../auth/decorators';
import { ProductsService } from '../products/products.service';
import { PublicRateLimitGuard, RateLimit, TooManyRequestsFilter } from './public-rate-limiter';

/**
 * M8 — the public shop's product list (W2 catalogue).
 * Active products at the RETAIL price only; the wholesale price is never published.
 * The pricing itself stays in M1's ProductsService.listForWeb().
 *
 * Every call reads every product plus the retail_markup setting, so a successful answer may be
 * cached for a minute (a price change shows within 60 s) and the route is rate limited per
 * caller. The cache header is set only AFTER the products are read, so an error (a 429 or a
 * 500) never carries it and a shared cache cannot keep serving it.
 */
@Controller('shop')
export class ShopCatalogueController {
  constructor(@Inject(ProductsService) private readonly products: ProductsService) {}

  @Public()
  @UseGuards(PublicRateLimitGuard)
  @UseFilters(TooManyRequestsFilter)
  @RateLimit('catalogue')
  @Get('products')
  async list(@Res({ passthrough: true }) res: Response): Promise<WebProduct[]> {
    const products = await this.products.listForWeb();
    res.setHeader('Cache-Control', 'public, max-age=60');
    return products;
  }
}
