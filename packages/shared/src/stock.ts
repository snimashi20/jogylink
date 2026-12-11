import { z } from 'zod';
import { StockLocationSchema } from './expiry';
import { UnitTypeSchema } from './product';

const MAX_STOCK_QUANTITY = 2_147_483_647;
const StockQuantitySchema = z.number().int().nonnegative().max(MAX_STOCK_QUANTITY);

export const StockListQuerySchema = z.object({
  productId: z.string().uuid().optional(),
  batchId: z.string().uuid().optional(),
  location: StockLocationSchema.optional(),
});
export type StockListQuery = z.infer<typeof StockListQuerySchema>;

export const StockBalanceSchema = z.object({
  productId: z.string().uuid(),
  batchId: z.string().uuid(),
  batchCode: z.string().min(1),
  location: StockLocationSchema,
  quantity: StockQuantitySchema,
  available: StockQuantitySchema,
  unitType: UnitTypeSchema,
  expiryDate: z.string(),
  held: z.boolean(),
});
export type StockBalance = z.infer<typeof StockBalanceSchema>;

export const StockLocationSplitResponseSchema = z.object({
  storeUnits: z.number().int().nonnegative(),
  lorryUnits: z.number().int().nonnegative(),
  totalUnits: z.number().int().nonnegative(),
});
export type StockLocationSplitResponse = z.infer<typeof StockLocationSplitResponseSchema>;

export const StockMovementListQuerySchema = z.object({
  productId: z.string().uuid().optional(),
  batchId: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
export type StockMovementListQuery = z.infer<typeof StockMovementListQuerySchema>;

export const StockTransferSchema = z
  .object({
    batchId: z.string().uuid(),
    from: StockLocationSchema,
    to: StockLocationSchema,
    quantity: z.number().int().positive().max(MAX_STOCK_QUANTITY),
    idempotencyKey: z.string().uuid(),
  })
  .refine((value) => value.from !== value.to, {
    path: ['to'],
    message: 'Source and destination locations must be different',
  });
export type StockTransfer = z.infer<typeof StockTransferSchema>;

export const StockMovementSchema = z.object({
  id: z.string().uuid(),
  idempotencyKey: z.string().min(1),
  kind: z.enum(['receipt', 'transfer', 'web_order', 'return_quarantine']),
  productId: z.string().uuid(),
  batchId: z.string().uuid().nullable(),
  webOrderId: z.string().uuid().nullable(),
  returnId: z.string().uuid().nullable(),
  returnUnit: UnitTypeSchema.nullable(),
  fromLocation: StockLocationSchema.nullable(),
  toLocation: StockLocationSchema.nullable(),
  quantity: z.number().int().positive().max(MAX_STOCK_QUANTITY),
  recordedBy: z.string().uuid().nullable(),
  createdAt: z.coerce.date(),
});
export type StockMovement = z.infer<typeof StockMovementSchema>;
