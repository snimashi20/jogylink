import { Module } from '@nestjs/common';
import { DB, type Db } from '../db/db.module';
import { SettingsModule } from '../settings/settings.module';
import { StockModule } from '../stock/stock.module';
import { StockService } from '../stock/stock.service';
import { ClaimsService } from './claims.service';
import {
  CLOUDINARY_CONFIG,
  CloudinaryService,
  parseCloudinaryUrl,
  PHOTO_BYTE_FETCHER,
} from './cloudinary.service';
import {
  DrizzleReturnBatchLookupAdapter,
  DrizzleReturnCreditLedgerAdapter,
  DrizzleReturnSaleLineLookupAdapter,
} from './returns.adapters';
import { ReturnsController } from './returns.controller';
import {
  RETURN_BATCH_LOOKUP,
  RETURN_CREDIT_LEDGER,
  RETURN_QUARANTINE_STOCK,
  RETURN_SALE_LINE_LOOKUP,
} from './returns.ports';
import { ReturnsService } from './returns.service';

@Module({
  imports: [SettingsModule, StockModule],
  controllers: [ReturnsController],
  providers: [
    {
      provide: CLOUDINARY_CONFIG,
      useFactory: () => parseCloudinaryUrl(process.env.CLOUDINARY_URL),
    },
    { provide: PHOTO_BYTE_FETCHER, useValue: undefined },
    {
      provide: RETURN_CREDIT_LEDGER,
      useFactory: () => new DrizzleReturnCreditLedgerAdapter(),
    },
    {
      provide: RETURN_BATCH_LOOKUP,
      inject: [DB],
      useFactory: (db: Db) => new DrizzleReturnBatchLookupAdapter(db),
    },
    {
      provide: RETURN_SALE_LINE_LOOKUP,
      inject: [DB],
      useFactory: (db: Db) => new DrizzleReturnSaleLineLookupAdapter(db),
    },
    { provide: RETURN_QUARANTINE_STOCK, useExisting: StockService },
    CloudinaryService,
    ReturnsService,
    ClaimsService,
  ],
  exports: [ReturnsService, ClaimsService],
})
export class ReturnsModule {}
