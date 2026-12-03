import { Module } from '@nestjs/common';
import { SettingsModule } from '../settings/settings.module';
import { WebOrdersController } from './web-orders.controller';
import { WebOrdersService } from './web-orders.service';

@Module({
  imports: [SettingsModule],
  controllers: [WebOrdersController],
  providers: [WebOrdersService],
  exports: [WebOrdersService],
})
export class WebOrdersModule {}
