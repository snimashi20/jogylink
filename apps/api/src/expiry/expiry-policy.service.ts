import { Inject, Injectable, UnprocessableEntityException } from '@nestjs/common';
import { inArray } from 'drizzle-orm';
import { productStockPolicies } from '@jogylink/db';
import {
  expiryToday,
  PLACEHOLDER_WEB_FRESHNESS_RULE,
  resolveExpiryPolicy,
  type ExpiryPolicy,
  type FefoContext,
  type WebFreshnessRule,
} from '@jogylink/shared';
import { DB, type Db } from '../db/db.module';
import { SettingsService } from '../settings/settings.service';

/** The current time. A class so tests can pin "today" with `vi.spyOn(clock, 'now')`. */
@Injectable()
export class ExpiryClock {
  now(): Date {
    return new Date();
  }
}

/**
 * M3 — everything the pure classifier and FEFO picker need from the database and settings:
 * today's Colombo date, the global policy (M1 settings), per-product overrides
 * (`product_stock_policy`) and the website freshness rule.
 */
@Injectable()
export class ExpiryPolicyService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(ExpiryClock) private readonly clock: ExpiryClock,
  ) {}

  /** Today in Asia/Colombo, `YYYY-MM-DD`. */
  today(): string {
    return expiryToday(this.clock.now());
  }

  async globalPolicy(): Promise<ExpiryPolicy> {
    const [greenMinDays, yellowMinDays, orangeMinDays] = await Promise.all([
      this.settings.get('expiry_green_min_days'),
      this.settings.get('expiry_yellow_min_days'),
      this.settings.get('expiry_orange_min_days'),
    ]);
    return { greenMinDays, yellowMinDays, orangeMinDays };
  }

  /**
   * TODO(M1): contract needed — read `web_transit_days` and `web_min_customer_use_days` from
   * settings once M1 adds them. Until then the placeholder from @jogylink/shared is used.
   */
  async webFreshnessRule(): Promise<WebFreshnessRule> {
    return PLACEHOLDER_WEB_FRESHNESS_RULE;
  }

  /**
   * The policy lookup for a set of products, loaded in one query. A product's override that no
   * longer fits the current global settings fails loudly (422) instead of being guessed at —
   * a wrong stage would let short-dated stock be sold.
   */
  async policyFor(productIds: readonly string[]): Promise<(productId: string) => ExpiryPolicy> {
    const global = await this.globalPolicy();
    const ids = [...new Set(productIds)];
    const overrides = ids.length
      ? await this.db
          .select()
          .from(productStockPolicies)
          .where(inArray(productStockPolicies.productId, ids))
      : [];

    const resolved = new Map<string, ExpiryPolicy>();
    for (const o of overrides) {
      try {
        resolved.set(o.productId, resolveExpiryPolicy(global, o));
      } catch (err) {
        throw new UnprocessableEntityException(
          `The expiry thresholds set for product ${o.productId} no longer fit the system ` +
            `settings: ${(err as Error).message}. Correct the product's policy.`,
        );
      }
    }
    return (productId) => resolved.get(productId) ?? global;
  }

  /** The full context for `pickFefo` / `validateBatchChoice` / `loadingPriorities`. */
  async fefoContext(productIds: readonly string[]): Promise<FefoContext> {
    const [policyFor, web] = await Promise.all([
      this.policyFor(productIds),
      this.webFreshnessRule(),
    ]);
    return { today: this.today(), policyFor, web };
  }
}
