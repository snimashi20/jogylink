import { Body, Controller, Get, HttpCode, Inject, Post, Query } from '@nestjs/common';
import {
  BatchChoiceSchema,
  ExpiryBatchListQuerySchema,
  FefoRequestSchema,
  ProductIdListQuerySchema,
  type BatchChoice,
  type ExpiryBatchListQuery,
  type FefoRequest,
  type ProductIdListQuery,
} from '@jogylink/shared';
import { Roles } from '../auth/decorators';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { ExpiryService } from './expiry.service';
import { FefoService } from './fefo.service';

/** M3 — batches with their expiry stage. Owner only (A4 Inventory, expiry alerts, A1). */
@Controller('expiry')
@Roles('owner')
export class ExpiryController {
  constructor(@Inject(ExpiryService) private readonly expiry: ExpiryService) {}

  @Get('batches')
  listBatches(
    @Query(new ZodValidationPipe(ExpiryBatchListQuerySchema)) query: ExpiryBatchListQuery,
  ) {
    return this.expiry.listBatches(query);
  }

  @Get('summary')
  summary() {
    return this.expiry.summary();
  }
}

/**
 * M3 — FEFO advice. Open to the worker as well as the owner: M4's lorry loading and the worker's
 * batch confirmation use it. Nothing here changes stock.
 */
@Controller('fefo')
export class FefoController {
  constructor(@Inject(FefoService) private readonly fefo: FefoService) {}

  @Post('pick')
  @HttpCode(200)
  pick(@Body(new ZodValidationPipe(FefoRequestSchema)) body: FefoRequest) {
    return this.fefo.pick(body);
  }

  @Post('validate')
  @HttpCode(200)
  validate(@Body(new ZodValidationPipe(BatchChoiceSchema)) body: BatchChoice) {
    return this.fefo.validate(body);
  }

  @Get('loading-priorities')
  loadingPriorities(
    @Query(new ZodValidationPipe(ProductIdListQuerySchema)) query: ProductIdListQuery,
  ) {
    return this.fefo.loadingPriorities(query.productIds);
  }
}

/**
 * M3 — how much of each product the website may sell (M8's W2 catalogue). Signed-in callers
 * only; M8's public pages should call `ExpiryService.webEligibility` from their own server code.
 */
@Controller('web-eligibility')
export class WebEligibilityController {
  constructor(@Inject(ExpiryService) private readonly expiry: ExpiryService) {}

  @Get()
  get(@Query(new ZodValidationPipe(ProductIdListQuerySchema)) query: ProductIdListQuery) {
    return this.expiry.webEligibility(query.productIds);
  }
}
