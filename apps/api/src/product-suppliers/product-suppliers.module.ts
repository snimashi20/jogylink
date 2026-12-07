import { Module } from '@nestjs/common';
import { DrizzleSupplierSource } from './drizzle-supplier.source';
import { ProductSuppliersController } from './product-suppliers.controller';
import { ProductSuppliersService } from './product-suppliers.service';

@Module({
  controllers: [ProductSuppliersController],
  providers: [ProductSuppliersService, DrizzleSupplierSource],
  exports: [ProductSuppliersService, DrizzleSupplierSource],
})
export class ProductSuppliersModule {}
