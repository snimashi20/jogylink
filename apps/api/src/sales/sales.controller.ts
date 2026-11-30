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
  type ConfirmSignature,
  type CreateSale,
  type ReverseSale,
  type SaleListQuery,
} from '@jogylink/shared';
import type { AuthUser } from '../auth/auth.types';
import { CurrentUser, Roles } from '../auth/decorators';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { SalesService } from './sales.service';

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
  getSummary(@Query('from') from?: string, @Query('to') to?: string) {
    const today = new Date().toISOString().slice(0, 10);
    return this.sales.getSummary(from ?? today, to ?? today);
  }

  @Get('analytics/products')
  getProductProfitReport(@Query('from') from?: string, @Query('to') to?: string) {
    const today = new Date().toISOString().slice(0, 10);
    return this.sales.getProductProfitReport(from ?? today, to ?? today);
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
