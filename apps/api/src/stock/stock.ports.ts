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

export const WEB_ORDER_STOCK_RESERVATION = 'WEB_ORDER_STOCK_RESERVATION';

export interface WebOrderStockReservationPort {
  reserve(
    tx: Db,
    orderId: string,
    lines: readonly { productId: string; quantity: number }[],
  ): Promise<void>;
  release(tx: Db, orderId: string): Promise<void>;
  commit(tx: Db, orderId: string): Promise<void>;
}
