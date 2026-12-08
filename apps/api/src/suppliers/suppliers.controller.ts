import {
  Body,
  Controller,
  Delete,
  Get,
  Inject,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  businessDay,
  CreateSupplierSchema,
  SupplierListQuerySchema,
  SupplierPurchaseCostsQuerySchema,
  UpdateSupplierRatingSchema,
  UpdateSupplierSchema,
  type CreateSupplier,
  type SupplierListQuery,
  type SupplierPurchaseCostsQuery,
  type UpdateSupplier,
  type UpdateSupplierRating,
} from '@jogylink/shared';
import { Roles } from '../auth/decorators';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { SuppliersService } from './suppliers.service';

@Roles('owner')
@Controller('suppliers')
export class SuppliersController {
  constructor(@Inject(SuppliersService) private readonly suppliers: SuppliersService) {}

  @Get()
  list(@Query(new ZodValidationPipe(SupplierListQuerySchema)) query: SupplierListQuery) {
    return this.suppliers.list(query);
  }

  @Get('analytics/purchase-costs')
  purchaseCosts(
    @Query(new ZodValidationPipe(SupplierPurchaseCostsQuerySchema))
    query: SupplierPurchaseCostsQuery,
  ) {
    const today = businessDay(new Date());
    const from = query.from ?? query.to ?? today;
    const to = query.to ?? (query.from && query.from > today ? query.from : today);
    return this.suppliers.getPurchaseCostReport(from, to);
  }

  @Get(':id')
  get(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.suppliers.get(id);
  }

  @Get(':id/price-history')
  priceHistory(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.suppliers.priceHistory(id);
  }

  @Post()
  create(@Body(new ZodValidationPipe(CreateSupplierSchema)) body: CreateSupplier) {
    return this.suppliers.create(body);
  }

  @Patch(':id')
  update(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodValidationPipe(UpdateSupplierSchema)) body: UpdateSupplier,
  ) {
    return this.suppliers.update(id, body);
  }

  @Patch(':id/rating')
  updateRating(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodValidationPipe(UpdateSupplierRatingSchema)) body: UpdateSupplierRating,
  ) {
    return this.suppliers.updateRating(id, body);
  }

  @Delete(':id')
  remove(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.suppliers.remove(id);
  }
}
