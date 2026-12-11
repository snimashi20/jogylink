import {
  Body,
  Controller,
  Get,
  Inject,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  BatchListQuerySchema,
  CreateBatchSchema,
  UpdateBatchSchema,
  type BatchListQuery,
  type CreateBatch,
  type UpdateBatch,
} from '@jogylink/shared';
import { CurrentUser, Roles } from '../auth/decorators';
import type { AuthUser } from '../auth/auth.types';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { BatchesService } from './batches.service';

@Roles('owner')
@Controller('batches')
export class BatchesController {
  constructor(@Inject(BatchesService) private readonly batches: BatchesService) {}

  @Get()
  list(@Query(new ZodValidationPipe(BatchListQuerySchema)) query: BatchListQuery) {
    return this.batches.list(query);
  }

  @Get('analytics/stock-value')
  stockValue() {
    return this.batches.getStockValue();
  }

  @Get(':id')
  get(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.batches.get(id);
  }

  @Post()
  create(
    @Body(new ZodValidationPipe(CreateBatchSchema)) body: CreateBatch,
    @CurrentUser() user: AuthUser,
  ) {
    return this.batches.create(body, user.id);
  }

  @Patch(':id')
  update(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodValidationPipe(UpdateBatchSchema)) body: UpdateBatch,
  ) {
    return this.batches.update(id, body);
  }
}
