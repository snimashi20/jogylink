import { Body, Controller, Get, Inject, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import {
  WebOrderProblemCreateSchema,
  WebOrderProblemDoneSchema,
  type WebOrderProblem,
  type WebOrderProblemCreate,
  type WebOrderProblemDone,
} from '@jogylink/shared';
import type { AuthUser } from '../auth/auth.types';
import { CurrentUser, Roles } from '../auth/decorators';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { WebOrderProblemsService } from './web-order-problems.service';

/**
 * M8 (A8) — a customer's problem with a delivered order. Owner only.
 *   GET   /api/web-orders/:id/problems                the problems recorded on an order
 *   POST  /api/web-orders/:id/problems                record one (refund or replacement)
 *   PATCH /api/web-orders/problems/:problemId/done    refund sent / replacement sent
 */
@Controller('web-orders')
export class WebOrderProblemsController {
  constructor(
    @Inject(WebOrderProblemsService) private readonly problems: WebOrderProblemsService,
  ) {}

  @Roles('owner')
  @Get(':id/problems')
  list(@Param('id', new ParseUUIDPipe()) id: string): Promise<WebOrderProblem[]> {
    return this.problems.list(id);
  }

  @Roles('owner')
  @Post(':id/problems')
  create(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodValidationPipe(WebOrderProblemCreateSchema)) body: WebOrderProblemCreate,
    @CurrentUser() user: AuthUser,
  ): Promise<WebOrderProblem> {
    return this.problems.create(id, body, user.id);
  }

  @Roles('owner')
  @Patch('problems/:problemId/done')
  markDone(
    @Param('problemId', new ParseUUIDPipe()) problemId: string,
    @Body(new ZodValidationPipe(WebOrderProblemDoneSchema)) body: WebOrderProblemDone,
  ): Promise<WebOrderProblem> {
    return this.problems.markDone(problemId, body);
  }
}
