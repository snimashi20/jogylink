import { Body, Controller, Get, Inject, Post, Query } from '@nestjs/common';
import {
  StockListQuerySchema,
  StockMovementListQuerySchema,
  StockTransferSchema,
  type StockListQuery,
  type StockMovementListQuery,
  type StockTransfer,
} from '@jogylink/shared';
import { CurrentUser, Roles } from '../auth/decorators';
import type { AuthUser } from '../auth/auth.types';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { StockService } from './stock.service';

@Controller('stock')
@Roles('owner', 'worker')
export class StockController {
  constructor(@Inject(StockService) private readonly stock: StockService) {}

  @Get()
  list(@Query(new ZodValidationPipe(StockListQuerySchema)) query: StockListQuery) {
    return this.stock.listBalances(query);
  }

  @Get('analytics/location-split')
  locationSplit() {
    return this.stock.getLocationSplit();
  }

  @Get('movements')
  listMovements(
    @Query(new ZodValidationPipe(StockMovementListQuerySchema)) query: StockMovementListQuery,
  ) {
    return this.stock.listMovements(query);
  }

  @Post('transfers')
  transfer(
    @Body(new ZodValidationPipe(StockTransferSchema)) body: StockTransfer,
    @CurrentUser() user: AuthUser,
  ) {
    return this.stock.transfer(body, user.id);
  }
}
