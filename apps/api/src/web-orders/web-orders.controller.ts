import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseFilters,
  UseGuards,
} from '@nestjs/common';
import {
  WebOrderCourierUpdateSchema,
  WebOrderCreateSchema,
  WebOrderListQuerySchema,
  WebOrderStatusUpdateSchema,
  WebOrderTrackQuerySchema,
  type WebOrderCourierUpdate,
  type WebOrderCreate,
  type WebOrderCreatedResponse,
  type WebOrderListQuery,
  type WebOrderListResponse,
  type WebOrderResponse,
  type WebOrderStatusUpdate,
  type WebOrderTrackQuery,
  type WebOrderTrackResponse,
} from '@jogylink/shared';
import { Public, Roles } from '../auth/decorators';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { PublicRateLimitGuard, RateLimit, TooManyRequestsFilter } from './public-rate-limiter';
import { WebOrdersService } from './web-orders.service';

/**
 * M8 — website orders.
 *   POST  /api/web-orders               public   checkout (W5)
 *   GET   /api/web-orders/track?token=  public   Track My Order (W7)
 *   GET   /api/web-orders               owner    order list (A8)
 *   GET   /api/web-orders/:id           owner    one order (A8)
 *   PATCH /api/web-orders/:id/status    owner    move the order on (A8)
 *   PATCH /api/web-orders/:id/courier   owner    correct courier details after handover (A8)
 */
@Controller('web-orders')
@UseFilters(TooManyRequestsFilter)
export class WebOrdersController {
  constructor(@Inject(WebOrdersService) private readonly orders: WebOrdersService) {}

  @Public()
  @UseGuards(PublicRateLimitGuard)
  @RateLimit('checkout')
  @Post()
  @HttpCode(201)
  create(
    @Body(new ZodValidationPipe(WebOrderCreateSchema)) body: WebOrderCreate,
  ): Promise<WebOrderCreatedResponse> {
    return this.orders.create(body);
  }

  // Declared before ':id' so "track" is never read as an order id.
  @Public()
  @UseGuards(PublicRateLimitGuard)
  @RateLimit('track')
  @Get('track')
  track(
    @Query(new ZodValidationPipe(WebOrderTrackQuerySchema)) query: WebOrderTrackQuery,
  ): Promise<WebOrderTrackResponse> {
    return this.orders.track(query.token);
  }

  @Roles('owner')
  @Get()
  list(
    @Query(new ZodValidationPipe(WebOrderListQuerySchema)) query: WebOrderListQuery,
  ): Promise<WebOrderListResponse> {
    return this.orders.list(query);
  }

  @Roles('owner')
  @Get(':id')
  get(@Param('id', new ParseUUIDPipe()) id: string): Promise<WebOrderResponse> {
    return this.orders.get(id);
  }

  @Roles('owner')
  @Patch(':id/status')
  updateStatus(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodValidationPipe(WebOrderStatusUpdateSchema)) body: WebOrderStatusUpdate,
  ): Promise<WebOrderResponse> {
    return this.orders.updateStatus(id, body);
  }

  @Roles('owner')
  @Patch(':id/courier')
  updateCourier(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodValidationPipe(WebOrderCourierUpdateSchema)) body: WebOrderCourierUpdate,
  ): Promise<WebOrderResponse> {
    return this.orders.updateCourier(id, body);
  }
}
