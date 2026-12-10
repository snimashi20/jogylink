import { z } from 'zod';
import { MoneySchema } from './money';
import { UnitTypeSchema } from './product';
import { IsoDateStringSchema } from './sale';

/**
 * M2 — Suppliers, delivery methods, quality ratings, and purchase price history.
 */

export const SUPPLIER_DELIVERY_METHODS = ['doorstep', 'courier'] as const;
export const SupplierDeliveryMethodSchema = z.enum(SUPPLIER_DELIVERY_METHODS);
export type SupplierDeliveryMethod = z.infer<typeof SupplierDeliveryMethodSchema>;

export const SUPPLIER_RATING_MIN = 1;
export const SUPPLIER_RATING_MAX = 5;

export const SupplierCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9-]+$/, 'Supplier code must contain only uppercase letters, digits, and hyphens')
  .min(2)
  .max(32);

export const SupplierNameSchema = z.string().trim().min(1, 'Supplier name is required').max(160);

export const SupplierQualityRatingSchema = z
  .number()
  .int()
  .min(SUPPLIER_RATING_MIN, 'Rating must be between 1 and 5')
  .max(SUPPLIER_RATING_MAX, 'Rating must be between 1 and 5');

const OptionalShortTextSchema = z.string().trim().max(160).nullable().optional();
const OptionalEmailSchema = z
  .string()
  .trim()
  .email('Enter a valid email address')
  .max(160)
  .nullable()
  .optional();

export const SupplierResponseSchema = z.object({
  id: z.string().uuid(),
  code: SupplierCodeSchema,
  name: SupplierNameSchema,
  contactPerson: z.string().nullable(),
  phone: z.string().nullable(),
  email: z.string().nullable(),
  address: z.string().nullable(),
  deliveryMethod: SupplierDeliveryMethodSchema,
  returnTerms: z.string().nullable(),
  leadTimeDays: z.number().int().nonnegative(),
  qualityRating: SupplierQualityRatingSchema.nullable(),
  qualityNotes: z.string().nullable(),
  ratingUpdatedAt: z.coerce.date().nullable(),
  isActive: z.boolean(),
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date(),
});
export type SupplierResponse = z.infer<typeof SupplierResponseSchema>;

export const CreateSupplierSchema = z.object({
  code: SupplierCodeSchema,
  name: SupplierNameSchema,
  contactPerson: OptionalShortTextSchema,
  phone: z.string().trim().max(40).nullable().optional(),
  email: OptionalEmailSchema,
  address: z.string().trim().max(500).nullable().optional(),
  deliveryMethod: SupplierDeliveryMethodSchema,
  returnTerms: z.string().trim().max(1000).nullable().optional(),
  leadTimeDays: z.number().int().min(0).max(365).optional().default(3),
  qualityRating: SupplierQualityRatingSchema.nullable().optional(),
  qualityNotes: z.string().trim().max(500).nullable().optional(),
});
export type CreateSupplier = z.infer<typeof CreateSupplierSchema>;

export const UpdateSupplierSchema = z
  .object({
    code: SupplierCodeSchema.optional(),
    name: SupplierNameSchema.optional(),
    contactPerson: OptionalShortTextSchema,
    phone: z.string().trim().max(40).nullable().optional(),
    email: OptionalEmailSchema,
    address: z.string().trim().max(500).nullable().optional(),
    deliveryMethod: SupplierDeliveryMethodSchema.optional(),
    returnTerms: z.string().trim().max(1000).nullable().optional(),
    leadTimeDays: z.number().int().min(0).max(365).optional(),
    qualityRating: SupplierQualityRatingSchema.nullable().optional(),
    qualityNotes: z.string().trim().max(500).nullable().optional(),
    isActive: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: 'At least one field is required',
  });
export type UpdateSupplier = z.infer<typeof UpdateSupplierSchema>;

export const UpdateSupplierRatingSchema = z.object({
  qualityRating: SupplierQualityRatingSchema,
  qualityNotes: z.string().trim().max(500).nullable().optional(),
});
export type UpdateSupplierRating = z.infer<typeof UpdateSupplierRatingSchema>;

const ActiveQuerySchema = z
  .enum(['true', 'false'])
  .transform((value) => value === 'true')
  .optional();

export const SupplierListQuerySchema = z.object({
  query: z.string().trim().max(160).optional(),
  deliveryMethod: SupplierDeliveryMethodSchema.optional(),
  active: ActiveQuerySchema,
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type SupplierListQuery = z.infer<typeof SupplierListQuerySchema>;

export const SupplierListResponseSchema = z.object({
  items: z.array(SupplierResponseSchema),
  page: z.number().int().positive(),
  pageSize: z.number().int().positive(),
  total: z.number().int().nonnegative(),
});
export type SupplierListResponse = z.infer<typeof SupplierListResponseSchema>;

export const SupplierPriceHistoryEntrySchema = z.object({
  batchId: z.string().uuid(),
  batchCode: z.string(),
  productId: z.string().uuid(),
  productName: z.string(),
  sku: z.string(),
  unitType: UnitTypeSchema,
  purchasePrice: MoneySchema,
  previousPurchasePrice: MoneySchema.nullable(),
  qtyReceived: z.number().int().positive(),
  productionDate: IsoDateStringSchema,
  expiryDate: IsoDateStringSchema,
  receivedAt: z.coerce.date(),
});
export type SupplierPriceHistoryEntry = z.infer<typeof SupplierPriceHistoryEntrySchema>;

export const SupplierPriceHistoryResponseSchema = z.object({
  supplierId: z.string().uuid(),
  supplierName: z.string(),
  items: z.array(SupplierPriceHistoryEntrySchema),
});
export type SupplierPriceHistoryResponse = z.infer<typeof SupplierPriceHistoryResponseSchema>;

export const SupplierPurchaseCostsQuerySchema = z
  .object({
    from: IsoDateStringSchema.optional(),
    to: IsoDateStringSchema.optional(),
  })
  .refine((value) => !value.from || !value.to || value.from <= value.to, {
    message: 'Start date must be on or before end date',
    path: ['from'],
  });
export type SupplierPurchaseCostsQuery = z.infer<typeof SupplierPurchaseCostsQuerySchema>;

export const SupplierPurchaseCostRowSchema = z.object({
  supplierId: z.string().uuid(),
  supplierCode: SupplierCodeSchema,
  supplierName: SupplierNameSchema,
  isActive: z.boolean(),
  batchCount: z.number().int().positive(),
  heldBatchCount: z.number().int().nonnegative(),
  totalUnitsReceived: z.number().int().positive(),
  totalPurchaseCost: MoneySchema,
  avgUnitCost: MoneySchema,
});
export type SupplierPurchaseCostRow = z.infer<typeof SupplierPurchaseCostRowSchema>;

export const SupplierPurchaseCostsReportResponseSchema = z.object({
  from: IsoDateStringSchema,
  to: IsoDateStringSchema,
  rows: z.array(SupplierPurchaseCostRowSchema),
  totalBatches: z.number().int().nonnegative(),
  totalHeldBatches: z.number().int().nonnegative(),
  totalUnitsReceived: z.number().int().nonnegative(),
  totalPurchaseCost: MoneySchema,
});
export type SupplierPurchaseCostsReportResponse = z.infer<
  typeof SupplierPurchaseCostsReportResponseSchema
>;
