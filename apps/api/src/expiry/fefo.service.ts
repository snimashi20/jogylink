import { Inject, Injectable } from '@nestjs/common';
import {
  FEFO_CHANNEL_LOCATION,
  loadingPriorities,
  pickFefo,
  validateBatchChoice,
  type BatchChoice,
  type BatchChoiceResult,
  type FefoRequest,
  type FefoResult,
  type LoadingPriority,
} from '@jogylink/shared';
import { BATCH_STOCK_SOURCE, type BatchStockSource } from './batch-stock.source';
import { ExpiryPolicyService } from './expiry-policy.service';
import { toBatchAvailability } from './expiry.service';

/**
 * M3 — the server side of FEFO, for callers that are online: M4 (lorry loading) and M8 (website
 * reservation). The offline POS runs the same `pickFefo` from @jogylink/shared on its own cache.
 *
 * Everything here is advice. M3 never moves or reserves stock: the caller confirms the batch
 * physically, checks it with `validate`, and then records the movement through M4.
 */
@Injectable()
export class FefoService {
  constructor(
    @Inject(BATCH_STOCK_SOURCE) private readonly stock: BatchStockSource,
    @Inject(ExpiryPolicyService) private readonly policy: ExpiryPolicyService,
  ) {}

  async pick(req: FefoRequest): Promise<FefoResult> {
    const [rows, ctx] = await Promise.all([
      this.stock.list({
        productIds: [req.productId],
        locations: [FEFO_CHANNEL_LOCATION[req.channel]],
      }),
      this.policy.fefoContext([req.productId]),
    ]);
    return pickFefo(rows.map(toBatchAvailability), req, ctx);
  }

  async validate(choice: BatchChoice): Promise<BatchChoiceResult> {
    const [rows, ctx] = await Promise.all([
      this.stock.list({ locations: [FEFO_CHANNEL_LOCATION[choice.channel]] }),
      this.policy.fefoContext([choice.productId]),
    ]);
    // Keep the chosen batch even when it belongs to another product, so the answer can say so.
    const relevant = rows.filter(
      (r) => r.productId === choice.productId || r.batchId === choice.batchId,
    );
    return validateBatchChoice(relevant.map(toBatchAvailability), choice, ctx);
  }

  async loadingPriorities(productIds: readonly string[]): Promise<LoadingPriority[]> {
    const [rows, ctx] = await Promise.all([
      this.stock.list({ productIds, locations: ['STORE'] }),
      this.policy.fefoContext(productIds),
    ]);
    return loadingPriorities(rows.map(toBatchAvailability), productIds, ctx);
  }
}
