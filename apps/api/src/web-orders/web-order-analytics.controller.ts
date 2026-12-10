import { Controller, Get, Inject, Query } from '@nestjs/common';
import {
  SaleAnalyticsQuerySchema,
  type ChannelProfitReportResponse,
  type SaleAnalyticsQuery,
  type WebOrderSummaryResponse,
} from '@jogylink/shared';
import { Roles } from '../auth/decorators';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { WebOrderAnalyticsService } from './web-order-analytics.service';

function todayColomboIso(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Colombo' }).format(new Date());
}

/**
 * M8 — dashboard widget (A1) and report section (A12). Owner only: both show money.
 *   GET /api/web-orders/analytics/summary?from&to    "New website orders" widget
 *   GET /api/web-orders/analytics/channels?from&to   "Profit split by channel" report
 * Same date range rules as M5's /api/sales/analytics (default: today, Colombo time).
 */
@Controller('web-orders/analytics')
export class WebOrderAnalyticsController {
  constructor(
    @Inject(WebOrderAnalyticsService) private readonly analytics: WebOrderAnalyticsService,
  ) {}

  @Roles('owner')
  @Get('summary')
  summary(
    @Query(new ZodValidationPipe(SaleAnalyticsQuerySchema)) query: SaleAnalyticsQuery,
  ): Promise<WebOrderSummaryResponse> {
    const today = todayColomboIso();
    return this.analytics.summary(query.from ?? today, query.to ?? today);
  }

  @Roles('owner')
  @Get('channels')
  channels(
    @Query(new ZodValidationPipe(SaleAnalyticsQuerySchema)) query: SaleAnalyticsQuery,
  ): Promise<ChannelProfitReportResponse> {
    const today = todayColomboIso();
    return this.analytics.channelProfit(query.from ?? today, query.to ?? today);
  }
}
