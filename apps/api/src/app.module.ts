import { Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { AuthModule } from './auth/auth.module';
import { BatchesModule } from './batches/batches.module';
import { ConfigModule } from './config/config.module';
import { CreditModule } from './credit/credit.module';
import { DbModule } from './db/db.module';
import { ExpiryModule } from './expiry/expiry.module';
import { ReorderingModule } from './reordering/reordering.module';
import { HealthController } from './health.controller';
import { PaymentsModule } from './payments/payments.module';
import { ProductsModule } from './products/products.module';
import { ProductSuppliersModule } from './product-suppliers/product-suppliers.module';
import { ReturnsModule } from './returns/returns.module';
import { RoutesModule } from './routes/routes.module';
import { SalesModule } from './sales/sales.module';
import { SettingsModule } from './settings/settings.module';
import { StockAlertsModule } from './stock-alerts/stock-alerts.module';
import { ShopsModule } from './shops/shops.module';
import { SuppliersModule } from './suppliers/suppliers.module';
import { StockModule } from './stock/stock.module';
import { SyncModule } from './sync/sync.module';
import { UsersModule } from './users/users.module';
import { WebCustomersModule } from './web-customers/web-customers.module';
import { WebOrdersModule } from './web-orders/web-orders.module';

@Module({
  imports: [
    // Timed jobs (M3's 00:05 stock alert run). Registered once, for the whole app.
    ScheduleModule.forRoot(),
    ConfigModule,
    DbModule,
    AuthModule,
    SettingsModule,
    ProductsModule,
    SuppliersModule,
    BatchesModule,
    ProductSuppliersModule,
    UsersModule,
    ShopsModule,
    StockModule,
    RoutesModule,
    SalesModule,
    CreditModule,
    PaymentsModule,
    SyncModule,
    WebOrdersModule,
    ExpiryModule,
    ReorderingModule,
    StockAlertsModule,
    ReturnsModule,
    WebCustomersModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
