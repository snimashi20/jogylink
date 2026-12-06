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
} from '@nestjs/common';
import {
  CancelPurchaseOrderSchema,
  CreatePurchaseOrderSchema,
  LogPurchaseOrderCallSchema,
  PurchaseOrderListQuerySchema,
  ReceivePurchaseOrderSchema,
  type CancelPurchaseOrder,
  type CreatePurchaseOrder,
  type LogPurchaseOrderCall,
  type PurchaseOrderListQuery,
  type ReceivePurchaseOrder,
} from '@jogylink/shared';
import type { AuthUser } from '../auth/auth.types';
import { CurrentUser, Roles } from '../auth/decorators';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { PurchaseOrdersService } from './purchase-orders.service';
import { ReorderService } from './reorder.service';

/** M3 — the reorder screen: what to order, grouped by supplier. Owner only. */
@Controller('reorder')
@Roles('owner')
export class ReorderController {
  constructor(@Inject(ReorderService) private readonly reorder: ReorderService) {}

  @Get()
  list() {
    return this.reorder.list();
  }
}

/** M3 — purchase orders. Owner only; never deleted, only cancelled or closed. */
@Controller('purchase-orders')
@Roles('owner')
export class PurchaseOrdersController {
  constructor(@Inject(PurchaseOrdersService) private readonly orders: PurchaseOrdersService) {}

  @Post()
  create(
    @Body(new ZodValidationPipe(CreatePurchaseOrderSchema)) body: CreatePurchaseOrder,
    @CurrentUser() user: AuthUser,
  ) {
    return this.orders.create(body, user.id);
  }

  @Get()
  list(@Query(new ZodValidationPipe(PurchaseOrderListQuerySchema)) query: PurchaseOrderListQuery) {
    return this.orders.list(query);
  }

  @Get(':id')
  get(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.orders.get(id);
  }

  @Patch(':id/call-log')
  logCall(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodValidationPipe(LogPurchaseOrderCallSchema)) body: LogPurchaseOrderCall,
    @CurrentUser() user: AuthUser,
  ) {
    return this.orders.logCall(id, body, user.id);
  }

  @Post(':id/receipts')
  @HttpCode(200)
  receive(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodValidationPipe(ReceivePurchaseOrderSchema)) body: ReceivePurchaseOrder,
    @CurrentUser() user: AuthUser,
  ) {
    return this.orders.receive(id, body, user.id);
  }

  @Post(':id/cancel')
  @HttpCode(200)
  cancel(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodValidationPipe(CancelPurchaseOrderSchema)) body: CancelPurchaseOrder,
  ) {
    return this.orders.cancel(id, body);
  }

  @Post(':id/close')
  @HttpCode(200)
  close(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.orders.close(id);
  }
}
