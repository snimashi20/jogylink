import { Module } from '@nestjs/common';
import { AuthModule } from './auth/auth.module';
import { BatchesModule } from './batches/batches.module';
import { ConfigModule } from './config/config.module';
import { CreditModule } from './credit/credit.module';
import { DbModule } from './db/db.module';
import { ExpiryModule } from './expiry/expiry.module';
import { ReorderingModule } from './reordering/reordering.module';
import { HealthController } from './health.controller';
import { ProductsModule } from './products/products.module';
import { ReturnsModule } from './returns/returns.module';
import { RoutesModule } from './routes/routes.module';
import { SalesModule } from './sales/sales.module';
import { SettingsModule } from './settings/settings.module';
import { ShopsModule } from './shops/shops.module';
import { SuppliersModule } from './suppliers/suppliers.module';
import { SyncModule } from './sync/sync.module';
import { UsersModule } from './users/users.module';
import { WebOrdersModule } from './web-orders/web-orders.module';

@Module({
  imports: [
    ConfigModule,
    DbModule,
    AuthModule,
    SettingsModule,
    ProductsModule,
    SuppliersModule,
    BatchesModule,
    UsersModule,
    ShopsModule,
    RoutesModule,
    SalesModule,
    CreditModule,
    SyncModule,
    WebOrdersModule,
    ExpiryModule,
    ReorderingModule,
    ReturnsModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
