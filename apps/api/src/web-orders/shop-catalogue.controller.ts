import { Controller, Get, Header, Inject, Req } from '@nestjs/common';
import type { Request } from 'express';
import type { WebProduct } from '@jogylink/shared';
import { Public } from '../auth/decorators';
import { ProductsService } from '../products/products.service';
import { PublicRateLimiter } from './public-rate-limiter';

/**
 * M8 — the public shop's product list (W2 catalogue).
 * Active products at the RETAIL price only; the wholesale price is never published.
 * The pricing itself stays in M1's ProductsService.listForWeb().
 *
 * Every call reads every product plus the retail_markup setting, so it is cached for a minute
 * (a price change shows on the website within 60 s) and rate limited per caller.
 */
@Controller('shop')
export class ShopCatalogueController {
  constructor(
    @Inject(ProductsService) private readonly products: ProductsService,
    @Inject(PublicRateLimiter) private readonly limiter: PublicRateLimiter,
  ) {}

  @Public()
  @Get('products')
  @Header('Cache-Control', 'public, max-age=60')
  list(@Req() req: Request): Promise<WebProduct[]> {
    this.limiter.hit('catalogue', req.ip ?? 'unknown');
    return this.products.listForWeb();
  }
}
