import { batches, productSuppliers, suppliers } from '@jogylink/db';
import type { TestApp } from './test-app';

/**
 * Real rows in M2's tables for M3's tests: purchase orders and stock alerts have foreign keys to
 * `supplier` and `batch`, and the reorder check reads `product_supplier`.
 */
export async function insertSuppliers(t: TestApp, rows: Array<{ id: string; name: string }>) {
  await t.db.insert(suppliers).values(
    rows.map((s, i) => ({
      ...s,
      code: `SUP-TEST-${i + 1}`,
      deliveryMethod: 'doorstep' as const,
    })),
  );
}

export async function insertProductSuppliers(
  t: TestApp,
  rows: Array<{
    productId: string;
    supplierId: string;
    price: number;
    leadTimeDays: number;
    moq: number | null;
    isPreferred: boolean;
  }>,
) {
  await t.db
    .insert(productSuppliers)
    .values(rows.map(({ price, ...row }) => ({ ...row, agreedPrice: price.toFixed(2) })));
}

export async function insertBatches(
  t: TestApp,
  supplierId: string,
  rows: Array<{ id: string; productId: string }>,
) {
  await t.db.insert(batches).values(
    rows.map((b) => ({
      ...b,
      supplierId,
      batchCode: `T-${b.id.slice(-12)}`,
      qtyReceived: 100,
      purchasePrice: '100.00',
      productionDate: '2027-01-01',
      expiryDate: '2027-12-31',
    })),
  );
}
