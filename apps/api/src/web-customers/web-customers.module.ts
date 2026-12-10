import { Module } from '@nestjs/common';
import { WebCustomersController } from './web-customers.controller';
import { WebCustomersService } from './web-customers.service';

/** M8 — CRM: who buys from the website, and who comes back. */
@Module({
  controllers: [WebCustomersController],
  providers: [WebCustomersService],
})
export class WebCustomersModule {}
