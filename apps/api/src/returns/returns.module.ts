import { Module } from '@nestjs/common';
import { SettingsModule } from '../settings/settings.module';
import { ClaimsService } from './claims.service';
import {
  CLOUDINARY_CONFIG,
  CloudinaryService,
  parseCloudinaryUrl,
  PHOTO_BYTE_FETCHER,
} from './cloudinary.service';
import { ReturnsController } from './returns.controller';
import {
  RETURN_BATCH_LOOKUP,
  RETURN_CREDIT_LEDGER,
  RETURN_QUARANTINE_STOCK,
  RETURN_SALE_LINE_LOOKUP,
} from './returns.ports';
import { ReturnsService } from './returns.service';

@Module({
  imports: [SettingsModule],
  controllers: [ReturnsController],
  providers: [
    {
      provide: CLOUDINARY_CONFIG,
      useFactory: () => parseCloudinaryUrl(process.env.CLOUDINARY_URL),
    },
    { provide: PHOTO_BYTE_FETCHER, useValue: undefined },
    { provide: RETURN_CREDIT_LEDGER, useValue: undefined },
    { provide: RETURN_BATCH_LOOKUP, useValue: undefined },
    { provide: RETURN_SALE_LINE_LOOKUP, useValue: undefined },
    { provide: RETURN_QUARANTINE_STOCK, useValue: undefined },
    CloudinaryService,
    ReturnsService,
    ClaimsService,
  ],
  exports: [ReturnsService, ClaimsService],
})
export class ReturnsModule {}
