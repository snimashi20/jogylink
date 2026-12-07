import { z } from 'zod';
import { MoneySchema } from './money';
import { SupplierQualityRatingSchema } from './supplier';

/**
 * M2 — Product–Supplier link (agreed price, lead time, MOQ, and preferred supplier).
 *
 * Supplies M3's `ReorderSupplierOptionSchema` without altering M3's frozen reorder contract.
 */

export const ProductSupplierLeadTimeSchema = z
  .number()
  .int()
  .min(0, 'Lead time cannot be negative')
  .max(365, 'Lead time cannot exceed 365 days');

export const ProductSupplierMoqSchema = z
  .number()
  .int()
  .positive('Minimum order quantity must be greater than zero');

export const ProductSupplierResponseSchema = z.object({
  id: z.string().uuid(),
  productId: z.string().uuid(),
  productName: z.string(),
  sku: z.string(),
  supplierId: z.string().uuid(),
  supplierName: z.string(),
  supplierCode: z.string(),
  supplierActive: z.boolean(),
  qualityRating: SupplierQualityRatingSchema.nullable(),
  agreedPrice: MoneySchema,
  leadTimeDays: ProductSupplierLeadTimeSchema,
  moq: ProductSupplierMoqSchema.nullable(),
  isPreferred: z.boolean(),
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date(),
});
export type ProductSupplierResponse = z.infer<typeof ProductSupplierResponseSchema>;

export const CreateProductSupplierSchema = z.object({
  productId: z.string().uuid(),
  supplierId: z.string().uuid(),
  agreedPrice: MoneySchema,
  /** Optional: defaults to the supplier's `leadTimeDays` when omitted. */
  leadTimeDays: ProductSupplierLeadTimeSchema.optional(),
  moq: ProductSupplierMoqSchema.nullable().optional(),
  isPreferred: z.boolean().optional().default(false),
});
export type CreateProductSupplier = z.infer<typeof CreateProductSupplierSchema>;

export const UpdateProductSupplierSchema = z
  .object({
    agreedPrice: MoneySchema.optional(),
    leadTimeDays: ProductSupplierLeadTimeSchema.optional(),
    moq: ProductSupplierMoqSchema.nullable().optional(),
    isPreferred: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: 'At least one field is required',
  });
export type UpdateProductSupplier = z.infer<typeof UpdateProductSupplierSchema>;

const PreferredQuerySchema = z
  .enum(['true', 'false'])
  .transform((value) => value === 'true')
  .optional();

export const ProductSupplierListQuerySchema = z.object({
  productId: z.string().uuid().optional(),
  supplierId: z.string().uuid().optional(),
  isPreferred: PreferredQuerySchema,
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type ProductSupplierListQuery = z.infer<typeof ProductSupplierListQuerySchema>;

export const ProductSupplierListResponseSchema = z.object({
  items: z.array(ProductSupplierResponseSchema),
  page: z.number().int().positive(),
  pageSize: z.number().int().positive(),
  total: z.number().int().nonnegative(),
});
export type ProductSupplierListResponse = z.infer<typeof ProductSupplierListResponseSchema>;
