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
import { z } from 'zod';
import {
  AttachReturnPhotoSchema,
  CreateSupplierClaimSchema,
  ResolveSupplierClaimSchema,
  ReturnListQuerySchema,
  SyncReturnPayloadSchema,
  type AttachReturnPhoto,
  type CreateSupplierClaim,
  type ResolveSupplierClaim,
  type ReturnListQuery,
  type SyncReturnPayload,
} from '@jogylink/shared';
import type { AuthUser } from '../auth/auth.types';
import { CurrentUser, Roles } from '../auth/decorators';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { ClaimsService } from './claims.service';
import { ReturnsService } from './returns.service';

const PhotoBytesSchema = z.object({
  imageBase64: z.string().min(1).max(16_000_000),
});

const ReportRangeQuerySchema = z.object({
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
});
type ReportRangeQuery = z.infer<typeof ReportRangeQuerySchema>;

@Controller('returns')
export class ReturnsController {
  constructor(
    @Inject(ReturnsService) private readonly returnsService: ReturnsService,
    @Inject(ClaimsService) private readonly claimsService: ClaimsService,
  ) {}

  @Get()
  @Roles('owner')
  list(@Query(new ZodValidationPipe(ReturnListQuerySchema)) query: ReturnListQuery) {
    return this.returnsService.list(query);
  }

  @Get('summary')
  @Roles('owner')
  getDashboardSummary() {
    return this.returnsService.getDashboardSummary();
  }

  @Get('claim-groups')
  @Roles('owner')
  getClaimGroups() {
    return this.claimsService.getClaimGroups();
  }

  @Get('claims')
  @Roles('owner')
  listClaims() {
    return this.claimsService.listClaims();
  }

  @Post('claims')
  @Roles('owner')
  createClaim(
    @Body(new ZodValidationPipe(CreateSupplierClaimSchema)) body: CreateSupplierClaim,
    @CurrentUser() user: AuthUser,
  ) {
    return this.claimsService.createClaim(body, user.id);
  }

  @Patch(':id/outcome')
  @Roles('owner')
  recordReturnOutcome(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodValidationPipe(ResolveSupplierClaimSchema)) body: ResolveSupplierClaim,
    @CurrentUser() user: AuthUser,
  ) {
    return this.claimsService.recordReturnOutcome(id, body, user.id);
  }

  @Patch('claims/:id/resolve')
  @Roles('owner')
  resolveClaim(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodValidationPipe(ResolveSupplierClaimSchema)) body: ResolveSupplierClaim,
  ) {
    return this.claimsService.resolveClaim(id, body);
  }

  @Get('reports/unrecovered-losses')
  @Roles('owner')
  getUnrecoveredLosses(
    @Query(new ZodValidationPipe(ReportRangeQuerySchema)) query: ReportRangeQuery,
  ) {
    return this.claimsService.getUnrecoveredLossReport(query.from, query.to);
  }

  /** Online fallback using the exact same UUID idempotency handler as `/sync`. */
  @Post()
  ingest(
    @Body(new ZodValidationPipe(SyncReturnPayloadSchema)) body: SyncReturnPayload,
    @CurrentUser() user: AuthUser,
  ) {
    return this.returnsService.ingestReturn(body, user.id);
  }

  @Post(':id/photo-upload-signature')
  createPhotoUploadSignature(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.returnsService.createPhotoUploadSignature(id);
  }

  @Post(':id/photo')
  attachPhoto(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodValidationPipe(AttachReturnPhotoSchema)) body: AttachReturnPhoto,
  ) {
    return this.returnsService.attachPhoto(id, body);
  }

  /** The phone posts the captured JPEG. The hash recorded with the return must match. */
  @Post(':id/photo-bytes')
  attachPhotoBytes(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodValidationPipe(PhotoBytesSchema)) body: { imageBase64: string },
  ) {
    return this.returnsService.attachPhotoBytes(id, body.imageBase64);
  }

  @Get(':id')
  @Roles('owner')
  getById(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.returnsService.getById(id);
  }
}
