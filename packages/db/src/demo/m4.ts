import type { StockPlanRow } from './generate';

/**
 * M4 adapter: where each demo batch's units sit (STORE, LORRY, LORRY-QUARANTINE, QUARANTINE,
 * DISPOSED). The generator already computes the plan — every expiry scenario batch, every
 * goods-received batch and the latest delivery of each product — so loading it is one insert.
 *
 * TODO(M4): contract needed — once M4's `stock_balance` table is on `main`, insert the plan here:
 *
 *   await tx.insert(stockBalances).values(plan.map((r) => ({
 *     productId: r.productId, batchId: r.batchId, location: r.location, quantity: r.quantity,
 *   })));
 *
 * (and the matching `stock_movement` receipt rows if M4 wants a journal behind each balance).
 * Until then nothing is stored, and M3's batch stock source has nothing to read.
 */
export async function loadDemoStock(
  _tx: unknown,
  plan: readonly StockPlanRow[],
): Promise<{
  loaded: number;
  planned: number;
}> {
  return { loaded: 0, planned: plan.length };
}
