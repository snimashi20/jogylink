import { Controller, Get, Inject } from '@nestjs/common';
import type { FeedbackSummaryResponse, WebCustomerListResponse } from '@jogylink/shared';
import { Roles } from '../auth/decorators';
import { WebCustomersService } from './web-customers.service';

/**
 * M8 — CRM.
 *   GET /api/web-customers            owner   website customers, grouped by mobile number
 *   GET /api/web-customers/feedback   owner   ratings and comments on delivered orders
 */
@Controller('web-customers')
export class WebCustomersController {
  constructor(@Inject(WebCustomersService) private readonly customers: WebCustomersService) {}

  @Roles('owner')
  @Get()
  list(): Promise<WebCustomerListResponse> {
    return this.customers.list();
  }

  @Roles('owner')
  @Get('feedback')
  feedback(): Promise<FeedbackSummaryResponse> {
    return this.customers.feedback();
  }
}
