import { Module } from '@nestjs/common';
import { SettingsModule } from '../settings/settings.module';
import { StockModule } from '../stock/stock.module';
import { ExpiryController, FefoController, WebEligibilityController } from './expiry.controller';
import { ExpiryClock, ExpiryPolicyService } from './expiry-policy.service';
import { ExpiryService } from './expiry.service';
import { FefoService } from './fefo.service';

/**
 * M3 — expiry classification, FEFO and website eligibility.
 *
 * Other modules import this module and inject `ExpiryService` / `FefoService` (e.g. M8 for the
 * public catalogue, M4 for the loading list) instead of calling the HTTP endpoints.
 */
@Module({
  imports: [SettingsModule, StockModule],
  controllers: [ExpiryController, FefoController, WebEligibilityController],
  providers: [ExpiryClock, ExpiryPolicyService, ExpiryService, FefoService],
  exports: [ExpiryService, FefoService, ExpiryPolicyService, ExpiryClock, StockModule],
})
export class ExpiryModule {}
