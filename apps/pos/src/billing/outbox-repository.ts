import type { ConfirmSignature, CreateSale, SaleResponse } from '@jogylink/shared';
import { toCents } from '@jogylink/shared';
import type { PosRepository, SaleLineInput, SaleInput } from '../storage';
import type { SyncEngine } from '../sync/engine';
import type {
  PosBillingRepository,
  PosSellableItem,
  PosShopSummary,
  PosSyncStatus,
} from './repository';

/**
 * M6 — the bridge between M5's billing screens and the device's outbox.
 *
 * M5's `PosBillingRepository` (see `repository.ts`) is the interface the billing, payment and
 * signature screens are written against, and its in-memory implementation says in its own comment
 * that it stands in "until M6 binds the SQLite outbox adapter". This is that adapter — installed
 * through `setPosBillingRepository()`, which is the extension point M5 left, so no screen and no
 * file of M5's changes.
 *
 * ## What it does and does not take over
 *
 * **Writes go to the device first.** A sale, the cash taken with it and a return are saved into
 * SQLite and queued in the outbox before the call returns. That is the whole point: a sale made
 * in a village with no signal is on the disk, survives the battery dying, and goes up by itself
 * when the phone next sees the network.
 *
 * **Reads still come from the base repository.** The van catalogue needs batch codes, expiry
 * stages and the quantity on the van, and the sync contract carries none of those yet — the
 * device's product cache is sku, name, unit type and wholesale price (see
 * `packages/shared/src/sync.ts`). Serving that screen from the cache would mean inventing an
 * expiry stage, and an invented expiry stage in a POS is how expired sweets get sold. So reads
 * are delegated unchanged until the van-stock half of the contract exists, which is a decision
 * with M4 and M2, not something to paper over here.
 *
 * ## Order of operations
 *
 * The device write happens BEFORE the base repository is asked for its response. If the base ever
 * becomes an online repository, this order is what keeps an offline sale: the queue has it before
 * anything can fail. Re-running the same sale is harmless — the uuid is the key and the insert is
 * `ON CONFLICT DO NOTHING` — so a screen that retries after an error cannot create a second sale.
 */
export interface OutboxBillingRepositoryOptions {
  /** M5's repository, used for reads and for the response shape the screens expect. */
  base: PosBillingRepository;
  /** M6's device store. */
  device: PosRepository;
  /** Asked to upload as soon as something is queued. Optional so tests need no engine. */
  engine?: Pick<SyncEngine, 'syncNow' | 'getState'>;
  /** The signed-in worker, for the `user_id` on the sale. */
  currentUserId: () => string | null;
  /** Injectable clock and uuid source, so the tests are deterministic. */
  now?: () => Date;
  newUuid?: () => string;
}

export class OutboxBillingRepository implements PosBillingRepository {
  private readonly base: PosBillingRepository;
  private readonly device: PosRepository;
  private readonly engine?: Pick<SyncEngine, 'syncNow' | 'getState'>;
  private readonly currentUserId: () => string | null;
  private readonly now: () => Date;
  private readonly newUuid: () => string;

  constructor(options: OutboxBillingRepositoryOptions) {
    this.base = options.base;
    this.device = options.device;
    this.engine = options.engine;
    this.currentUserId = options.currentUserId;
    this.now = options.now ?? (() => new Date());
    this.newUuid = options.newUuid ?? generateUuid;
  }

  // ---- reads: M5's, unchanged (see the note on the class) ----

  getRouteShops(query?: string): Promise<PosShopSummary[]> {
    return this.base.getRouteShops(query);
  }

  getShopById(shopId: string): Promise<PosShopSummary | null> {
    return this.base.getShopById(shopId);
  }

  getSellableVanCatalog(query?: string): Promise<PosSellableItem[]> {
    return this.base.getSellableVanCatalog(query);
  }

  getSaleById(saleId: string): Promise<SaleResponse | null> {
    return this.base.getSaleById(saleId);
  }

  // ---- writes: onto this device's disk, then into the queue ----

  async saveSale(input: CreateSale, servedByName: string): Promise<SaleResponse> {
    const uuid = input.id ?? this.newUuid();
    const userId = this.currentUserId();
    const lines = await this.deviceLines(input);
    const totalCents = lines.reduce((sum, line) => sum + line.lineTotalCents, 0);
    const paidCents = toCents(input.paidAmount ?? 0);

    const sale: SaleInput = {
      uuid,
      shopId: input.shopId,
      // A sale with no signed-in worker should not be possible; recorded as empty rather than
      // thrown away, because the sale itself is real and the server can still match the device.
      userId: userId ?? '',
      soldAt: input.soldAt ?? this.now(),
      lines,
      totalCents,
      ...(paidCents > 0
        ? {
            payment: {
              uuid: this.newUuid(),
              shopId: input.shopId,
              amountCents: paidCents,
              // The POS takes cash at the shop; a card payment comes in through PayHere on the
              // website, never through this screen.
              method: 'cash' as const,
              receivedAt: input.soldAt ?? this.now(),
            },
          }
        : {}),
    };

    await this.device.saveSale(sale);

    const response = await this.base.saveSale({ ...input, id: uuid }, servedByName);
    // Fire and forget: with no signal this does nothing and the event stays queued, which is the
    // normal case. Never awaited, so a slow network cannot hold up the receipt.
    void this.engine?.syncNow().catch(() => undefined);
    return response;
  }

  /**
   * A signature is confirmed on the base repository only.
   *
   * It is not a movement of money or stock, so it has no outbox event of its own: the sale it
   * belongs to is already queued. When M5's sync payload carries the signature fields, it rides
   * up with that sale rather than as a second event.
   */
  confirmSignature(saleId: string, input: string | ConfirmSignature): Promise<SaleResponse> {
    return this.base.confirmSignature(saleId, input);
  }

  /** The counts the billing screens show, from the real queue rather than a guess. */
  getSyncStatus(): PosSyncStatus {
    const state = this.engine?.getState();
    if (!state) return this.base.getSyncStatus();
    return { pending: state.pending + state.needsAttention, lastSyncedAt: state.lastSyncedAt };
  }

  /**
   * M5's lines carry a product and a quantity; the price lives in the van catalogue. The device
   * row needs money on it, because the queue must hold what the shop was actually billed even if
   * the catalogue changes before the sale goes up.
   */
  private async deviceLines(input: CreateSale): Promise<SaleLineInput[]> {
    const catalogue = await this.base.getSellableVanCatalog();
    const byProduct = new Map(catalogue.map((item) => [item.productId, item]));

    return input.lines.map((line) => {
      const item = byProduct.get(line.productId);
      if (!item) {
        throw new Error(
          `This item is no longer on the van (${line.productId}). Remove it from the bill and sell what is loaded.`,
        );
      }
      const unitPriceCents = toCents(item.wholesalePrice);
      return {
        productId: line.productId,
        batchId: line.batchId ?? item.batchId ?? null,
        /*
         * `piece`, because M5's catalogue row does not carry a unit type and the quantity on it
         * is `qty: number` with no unit. Weight products (dodol sold by the kilo) will need it
         * added to `PosSellableItem` before they can be billed correctly; recorded here so the
         * gap is visible rather than silently rounded into pieces.
         */
        unitType: 'piece',
        quantity: line.qty,
        unitPriceCents,
        lineTotalCents: unitPriceCents * line.qty,
      };
    });
  }
}

/** A uuid, using the platform generator when the runtime has one. */
function generateUuid(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') return globalThis.crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => {
    const r = Math.floor(Math.random() * 16);
    const v = ch === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}
