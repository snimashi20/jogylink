import { stockBalances } from '../schema';
import type { StockPlanRow } from './generate';

/**
 * Writes the demo stock plan into `stock_balance`.
 *
 * Expiry alerts and FEFO read this table. Without these rows every batch looks empty, so the
 * expiry alerts page stays blank even when batches are close to their date.
 */
export async function loadDemoStock(
  tx: {
    insert: (table: typeof stockBalances) => {
      values: (rows: Array<typeof stockBalances.$inferInsert>) => Promise<unknown>;
    };
  },
  plan: readonly StockPlanRow[],
): Promise<{ loaded: number; planned: number }> {
  const merged = new Map<string, StockPlanRow>();
  for (const row of plan) {
    if (!Number.isInteger(row.quantity) || row.quantity <= 0) continue;
    const key = `${row.batchId}:${row.location}`;
    const existing = merged.get(key);
    if (existing) existing.quantity += row.quantity;
    else merged.set(key, { ...row });
  }

  const rows = [...merged.values()];
  const chunk = 500;
  for (let i = 0; i < rows.length; i += chunk) {
    await tx.insert(stockBalances).values(
      rows.slice(i, i + chunk).map((row) => ({
        productId: row.productId,
        batchId: row.batchId,
        location: row.location,
        quantity: row.quantity,
      })),
    );
  }

  return { loaded: rows.length, planned: plan.length };
}
