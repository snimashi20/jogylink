import { z } from 'zod';
import { MoneySchema } from './money';
import { UnitTypeSchema } from './product';
import { IsoDateStringSchema } from './sale';

/**
 * M2 — Goods-received batches.
 *
 * Each batch links one product intake to one supplier with quantity received, purchase price,
 * production date, and expiry date.
 */

export const BatchCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9-]+$/, 'Batch code must contain only uppercase letters, digits, and hyphens')
  .min(3, 'Batch code must be at least 3 characters')
  .max(40, 'Batch code must be at most 40 characters');

/** Generates a deterministic batch code like `B-20261206-001` from a YYYY-MM-DD date and sequence. */
export function formatBatchCode(dateIso: string, sequence: number): string {
  if (!IsoDateStringSchema.safeParse(dateIso).success) {
    throw new RangeError('Batch date must be a valid calendar date in YYYY-MM-DD format');
  }
  if (!Number.isInteger(sequence) || sequence < 1 || sequence > 999_999) {
    throw new RangeError('Batch sequence must be a positive integer');
  }
  return `B-${dateIso.replaceAll('-', '')}-${String(sequence).padStart(3, '0')}`;
}

export const BatchResponseSchema = z.object({
  id: z.string().uuid(),
  batchCode: BatchCodeSchema,
  productId: z.string().uuid(),
  productName: z.string(),
  sku: z.string(),
  unitType: UnitTypeSchema,
  supplierId: z.string().uuid(),
  supplierName: z.string(),
  supplierCode: z.string(),
  qtyReceived: z.number().int().positive(),
  purchasePrice: MoneySchema,
  productionDate: IsoDateStringSchema,
  expiryDate: IsoDateStringSchema,
  held: z.boolean(),
  notes: z.string().nullable(),
  receivedAt: z.coerce.date(),
  recordedBy: z.string().uuid().nullable(),
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date(),
});
export type BatchResponse = z.infer<typeof BatchResponseSchema>;

export const CreateBatchSchema = z
  .object({
    batchCode: BatchCodeSchema.optional(),
    productId: z.string().uuid(),
    supplierId: z.string().uuid(),
    qtyReceived: z.number().int().positive('Quantity received must be greater than zero'),
    purchasePrice: MoneySchema,
    productionDate: IsoDateStringSchema,
    expiryDate: IsoDateStringSchema,
    held: z.boolean().optional().default(false),
    notes: z.string().trim().max(500).nullable().optional(),
    receivedAt: z.coerce.date().optional(),
  })
  .refine((value) => value.expiryDate > value.productionDate, {
    message: 'Expiry date must be after production date',
    path: ['expiryDate'],
  });
export type CreateBatch = z.infer<typeof CreateBatchSchema>;

export const UpdateBatchSchema = z
  .object({
    held: z.boolean().optional(),
    notes: z.string().trim().max(500).nullable().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: 'At least one field is required',
  });
export type UpdateBatch = z.infer<typeof UpdateBatchSchema>;

const HeldQuerySchema = z
  .enum(['true', 'false'])
  .transform((value) => value === 'true')
  .optional();

export const BatchListQuerySchema = z.object({
  query: z.string().trim().max(160).optional(),
  productId: z.string().uuid().optional(),
  supplierId: z.string().uuid().optional(),
  held: HeldQuerySchema,
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type BatchListQuery = z.infer<typeof BatchListQuerySchema>;

export const BatchListResponseSchema = z.object({
  items: z.array(BatchResponseSchema),
  page: z.number().int().positive(),
  pageSize: z.number().int().positive(),
  total: z.number().int().nonnegative(),
});
export type BatchListResponse = z.infer<typeof BatchListResponseSchema>;

export const StockValueResponseSchema = z.object({
  sellableStockValue: MoneySchema,
  storeStockValue: MoneySchema,
  lorryStockValue: MoneySchema,
  totalSellableUnits: z.number().int().nonnegative(),
  activeBatchCount: z.number().int().nonnegative(),
});
export type StockValueResponse = z.infer<typeof StockValueResponseSchema>;
