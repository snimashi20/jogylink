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
  UseGuards,
} from '@nestjs/common';
import {
  WebOrderFeedbackCreateSchema,
  WebOrderCodCashUpdateSchema,
  WebOrderCourierUpdateSchema,
  WebOrderCreateSchema,
  WebOrderListQuerySchema,
  WebOrderStatusUpdateSchema,
  WebOrderTrackQuerySchema,
  type CodCashSummaryResponse,
  type CustomerProblem,
  type WebOrderFeedback,
  type WebOrderFeedbackCreate,
  type WebOrderFeedbackState,
  type WebOrderCodCashUpdate,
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
import { PublicRateLimitGuard, RateLimit } from './public-rate-limiter';
import { WebOrderFeedbackService } from './web-order-feedback.service';
import { WebOrderProblemsService } from './web-order-problems.service';
import { WebOrdersService } from './web-orders.service';

/**
 * M8 — website orders.
 *   POST  /api/web-orders               public   checkout (W5)
 *   GET   /api/web-orders/track?token=  public   Track My Order (W7)
 *   GET   /api/web-orders               owner    order list (A8)
 *   GET   /api/web-orders/:id           owner    one order (A8)
 *   PATCH /api/web-orders/:id/status    owner    move the order on (A8)
 *   PATCH /api/web-orders/:id/courier   owner    correct courier details after handover (A8)
 *   GET   /api/web-orders/feedback?token=  public  can the customer rate it, and what they gave (W7)
 *   POST  /api/web-orders/feedback      public   rate a delivered order, once (W7)
 *   GET   /api/web-orders/track/problems?token=  public  the customer's reported problems (W7)
 *   GET   /api/web-orders/cod-cash      owner    COD cash: to collect, owed by courier, paid (A8)
 *   PATCH /api/web-orders/:id/cod-cash  owner    mark COD cash collected, then paid to Jogy (A8)
 */
@Controller('web-orders')
export class WebOrdersController {
  constructor(
    @Inject(WebOrdersService) private readonly orders: WebOrdersService,
    @Inject(WebOrderFeedbackService) private readonly feedback: WebOrderFeedbackService,
    @Inject(WebOrderProblemsService) private readonly problems: WebOrderProblemsService,
  ) {}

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

  // Declared before ':id' so "feedback" is never read as an order id. Same budget as tracking:
  // the token is long and random, so guessing one is not a way in.
  @Public()
  @UseGuards(PublicRateLimitGuard)
  @RateLimit('track')
  @Get('feedback')
  feedbackState(
    @Query(new ZodValidationPipe(WebOrderTrackQuerySchema)) query: WebOrderTrackQuery,
  ): Promise<WebOrderFeedbackState> {
    return this.feedback.state(query.token);
  }

  // Declared here, before ':id' and before M8's owner-only problems controller, so
  // "track/problems" is never read as an order id. Same budget as tracking.
  @Public()
  @UseGuards(PublicRateLimitGuard)
  @RateLimit('track')
  @Get('track/problems')
  customerProblems(
    @Query(new ZodValidationPipe(WebOrderTrackQuerySchema)) query: WebOrderTrackQuery,
  ): Promise<CustomerProblem[]> {
    return this.problems.forCustomer(query.token);
  }

  @Public()
  @UseGuards(PublicRateLimitGuard)
  @RateLimit('track')
  @Post('feedback')
  @HttpCode(201)
  giveFeedback(
    @Body(new ZodValidationPipe(WebOrderFeedbackCreateSchema)) body: WebOrderFeedbackCreate,
  ): Promise<WebOrderFeedback> {
    return this.feedback.give(body);
  }

  @Roles('owner')
  @Get()
  list(
    @Query(new ZodValidationPipe(WebOrderListQuerySchema)) query: WebOrderListQuery,
  ): Promise<WebOrderListResponse> {
    return this.orders.list(query);
  }

  // Declared before ':id' so "cod-cash" is never read as an order id.
  @Roles('owner')
  @Get('cod-cash')
  codCash(): Promise<CodCashSummaryResponse> {
    return this.orders.codCashSummary();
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

  @Roles('owner')
  @Patch(':id/cod-cash')
  updateCodCash(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodValidationPipe(WebOrderCodCashUpdateSchema)) body: WebOrderCodCashUpdate,
  ): Promise<WebOrderResponse> {
    return this.orders.updateCodCash(id, body);
  }
}
