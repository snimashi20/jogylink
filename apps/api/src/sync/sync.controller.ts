import { Body, Controller, HttpCode, Inject, Post } from '@nestjs/common';
import { SyncRequestSchema, type SyncRequest } from '@jogylink/shared';
import { CurrentUser, Roles } from '../auth/decorators';
import type { AuthUser } from '../auth/auth.types';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { SyncService } from './sync.service';

/**
 * M6 — `POST /sync`, the one door the van uploads through.
 *
 * ## Why this is open to a worker, not just the owner
 *
 * The worker is the person who makes the sales and takes the cash, so the device they carry has
 * to be able to post both. The owner's own screens reach the same ledger through `/credit`,
 * which stays owner-only. Two paths, one append-only ledger, and every write keyed by the
 * event's uuid so the two can never double a figure between them.
 *
 * The role is passed through to the service, not just the id, because what a worker is allowed to
 * upload is narrower than what the owner is: a worker's sales must be their own. See `ingestSale`.
 *
 * ## The status code is deliberate
 *
 * A successful reply is **200, never 201**, because this request is not "create a thing". It is
 * "here is what happened in the van; tell me what you now hold". Replaying a batch the server
 * already has is a complete success that creates nothing, and the device reads `accepted` for
 * the answer either way.
 *
 * ## Why a bad batch is a 4xx and a broken server is a 5xx
 *
 * The device's uploader treats EVERY non-2xx as retryable and keeps the queue untouched — see
 * `apps/pos/src/sync/api.ts`. So the choice here is not cosmetic: anything that comes back as a
 * status instead of a reply will be sent again. Individual events are therefore judged inside a
 * 200 reply, in `rejected`, where each one carries a reason a worker can act on. A status code is
 * reserved for the whole request being unusable.
 */
@Controller('sync')
@Roles('owner', 'worker')
export class SyncController {
  constructor(@Inject(SyncService) private readonly sync: SyncService) {}

  @Post()
  @HttpCode(200)
  upload(
    @Body(new ZodValidationPipe(SyncRequestSchema)) body: SyncRequest,
    @CurrentUser() user: AuthUser,
  ) {
    return this.sync.ingest(body, { id: user.id, role: user.role });
  }
}
