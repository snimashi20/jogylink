import type { Db } from '../db/db.module';

export const STOCK_RECEIPT_PORT = 'STOCK_RECEIPT_PORT';

export interface StockReceiptPort {
  recordGoodsReceived(
    params: {
      batchId: string;
      productId: string;
      quantity: number;
      recordedBy: string | null;
    },
    tx: Db,
  ): Promise<void>;
}
