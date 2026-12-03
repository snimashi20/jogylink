import { Controller, Get, Inject } from '@nestjs/common';
import type { WebProduct } from '@jogylink/shared';
import { Public } from '../auth/decorators';
import { ProductsService } from '../products/products.service';

/**
 * M8 — the public shop's product list (W2 catalogue).
 * Active products at the RETAIL price only; the wholesale price is never published.
 * The pricing itself stays in M1's ProductsService.listForWeb().
 */
@Controller('shop')
export class ShopCatalogueController {
  constructor(@Inject(ProductsService) private readonly products: ProductsService) {}

  @Public()
  @Get('products')
  list(): Promise<WebProduct[]> {
    return this.products.listForWeb();
  }
}
