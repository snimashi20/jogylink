import { Controller, Get, Inject } from '@nestjs/common';
import type { WebCustomerListResponse } from '@jogylink/shared';
import { Roles } from '../auth/decorators';
import { WebCustomersService } from './web-customers.service';

/**
 * M8 — CRM.
 *   GET /api/web-customers   owner   website customers, grouped by mobile number
 */
@Controller('web-customers')
export class WebCustomersController {
  constructor(@Inject(WebCustomersService) private readonly customers: WebCustomersService) {}

  @Roles('owner')
  @Get()
  list(): Promise<WebCustomerListResponse> {
    return this.customers.list();
  }
}
