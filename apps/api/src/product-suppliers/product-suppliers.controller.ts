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
  CreateProductSupplierSchema,
  ProductSupplierListQuerySchema,
  UpdateProductSupplierSchema,
  type CreateProductSupplier,
  type ProductSupplierListQuery,
  type UpdateProductSupplier,
} from '@jogylink/shared';
import { Roles } from '../auth/decorators';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { ProductSuppliersService } from './product-suppliers.service';

@Roles('owner')
@Controller('product-suppliers')
export class ProductSuppliersController {
  constructor(
    @Inject(ProductSuppliersService) private readonly productSuppliers: ProductSuppliersService,
  ) {}

  @Get()
  list(
    @Query(new ZodValidationPipe(ProductSupplierListQuerySchema)) query: ProductSupplierListQuery,
  ) {
    return this.productSuppliers.list(query);
  }

  @Get(':id')
  get(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.productSuppliers.get(id);
  }

  @Post()
  create(@Body(new ZodValidationPipe(CreateProductSupplierSchema)) body: CreateProductSupplier) {
    return this.productSuppliers.create(body);
  }

  @Patch(':id')
  update(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodValidationPipe(UpdateProductSupplierSchema)) body: UpdateProductSupplier,
  ) {
    return this.productSuppliers.update(id, body);
  }

  @Delete(':id')
  remove(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.productSuppliers.remove(id);
  }
}
