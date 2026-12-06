import {
  Body,
  Controller,
  Get,
  Inject,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  ConfirmSignatureSchema,
  CreateSaleSchema,
  ReverseSaleSchema,
  SaleListQuerySchema,
  SaleAnalyticsQuerySchema,
  type ConfirmSignature,
  type CreateSale,
  type ReverseSale,
  type SaleListQuery,
  type SaleAnalyticsQuery,
} from '@jogylink/shared';
import type { AuthUser } from '../auth/auth.types';
import { CurrentUser, Roles } from '../auth/decorators';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { SalesService } from './sales.service';

function todayColomboIso(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Colombo' }).format(new Date());
}

@Controller('sales')
export class SalesController {
  constructor(@Inject(SalesService) private readonly sales: SalesService) {}

  @Post()
  create(
    @Body(new ZodValidationPipe(CreateSaleSchema)) body: CreateSale,
    @CurrentUser() user: AuthUser,
  ) {
    return this.sales.create(body, user.id);
  }

  @Get()
  list(@Query(new ZodValidationPipe(SaleListQuerySchema)) query: SaleListQuery) {
    return this.sales.list(query);
  }

  @Get('analytics/summary')
  getSummary(@Query(new ZodValidationPipe(SaleAnalyticsQuerySchema)) query: SaleAnalyticsQuery) {
    const today = todayColomboIso();
    return this.sales.getSummary(query.from ?? today, query.to ?? today);
  }

  @Get('analytics/products')
  getProductProfitReport(
    @Query(new ZodValidationPipe(SaleAnalyticsQuerySchema)) query: SaleAnalyticsQuery,
  ) {
    const today = todayColomboIso();
    return this.sales.getProductProfitReport(query.from ?? today, query.to ?? today);
  }

  @Get(':id')
  get(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.sales.get(id);
  }

  @Get(':id/receipt')
  getReceipt(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.sales.getFormattedReceipt(id);
  }

  @Patch(':id/signature')
  confirmSignature(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodValidationPipe(ConfirmSignatureSchema)) body: ConfirmSignature,
  ) {
    return this.sales.confirmSignature(id, body);
  }

  @Post(':id/reverse')
  @Roles('owner')
  reverseSale(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodValidationPipe(ReverseSaleSchema)) body: ReverseSale,
  ) {
    return this.sales.reverseSale(id, body);
  }
}
