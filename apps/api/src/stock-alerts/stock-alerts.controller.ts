import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import {
  LogAlertOutcomeSchema,
  StockAlertListQuerySchema,
  type LogAlertOutcome,
  type StockAlertListQuery,
} from '@jogylink/shared';
import type { AuthUser } from '../auth/auth.types';
import { CurrentUser, Roles } from '../auth/decorators';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { StockAlertsService } from './stock-alerts.service';

/** M3 — reorder and expiry alerts (the C8 alert panel). Owner only. */
@Controller('stock-alerts')
@Roles('owner')
export class StockAlertsController {
  constructor(@Inject(StockAlertsService) private readonly alerts: StockAlertsService) {}

  @Get()
  list(@Query(new ZodValidationPipe(StockAlertListQuerySchema)) query: StockAlertListQuery) {
    return this.alerts.list(query);
  }

  /** The same run as the 00:05 job, on demand. Safe to repeat: a second run changes nothing. */
  @Post('recalculate')
  @HttpCode(200)
  recalculate() {
    return this.alerts.recalculate();
  }

  @Get(':id')
  get(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.alerts.get(id);
  }

  @Post(':id/outcome')
  @HttpCode(200)
  logOutcome(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodValidationPipe(LogAlertOutcomeSchema)) body: LogAlertOutcome,
    @CurrentUser() user: AuthUser,
  ) {
    return this.alerts.logOutcome(id, body, user.id);
  }
}
