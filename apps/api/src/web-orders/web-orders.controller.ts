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
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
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
import { PublicRateLimiter } from './public-rate-limiter';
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
export class WebOrdersController {
  constructor(
    @Inject(WebOrdersService) private readonly orders: WebOrdersService,
    @Inject(PublicRateLimiter) private readonly limiter: PublicRateLimiter,
  ) {}

  @Public()
  @Post()
  @HttpCode(201)
  create(
    @Req() req: Request,
    @Body(new ZodValidationPipe(WebOrderCreateSchema)) body: WebOrderCreate,
  ): Promise<WebOrderCreatedResponse> {
    this.limiter.hit('checkout', req.ip ?? 'unknown');
    return this.orders.create(body);
  }

  // Declared before ':id' so "track" is never read as an order id.
  @Public()
  @Get('track')
  track(
    @Req() req: Request,
    @Query(new ZodValidationPipe(WebOrderTrackQuerySchema)) query: WebOrderTrackQuery,
  ): Promise<WebOrderTrackResponse> {
    this.limiter.hit('track', req.ip ?? 'unknown');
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
