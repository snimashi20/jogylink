import { z } from 'zod';
import { UnitTypeSchema } from './product';

const QuantitySchema = z.number().int().nonnegative().max(2_147_483_647);

export const RouteReconciliationPayloadSchema = z
  .object({
    /** Independent event version; do not couple to sale or return payload versions. */
    v: z.literal(1),
    /** Stable idempotency key and durable reconciliation record id. */
    uuid: z.string().uuid(),
    routeRunId: z.string().uuid(),
    countedAt: z.coerce.date(),
    userId: z.string().uuid(),
    /** Physical sellable-lorry counts, one row per product in its stock unit. */
    lorryCounts: z
      .array(
        z.object({
          productId: z.string().uuid(),
          quantity: QuantitySchema,
        }),
      )
      .max(500),
    /** Physical sealed return-crate counts, kept separate by unit and pack status. */
    returnCrateCounts: z
      .array(
        z
          .object({
            returnUnit: UnitTypeSchema,
            isPartial: z.boolean(),
            unitsPerPack: z.number().int().min(2).max(2_147_483_647).optional(),
            quantity: QuantitySchema,
            /** Server-known return rows to hand off through M7 after reconciliation. */
            returnIds: z.array(z.string().uuid()),
          })
          .superRefine((line, context) => {
            if (line.returnUnit === 'piece' && line.isPartial && line.unitsPerPack === undefined) {
              context.addIssue({
                code: 'custom',
                path: ['unitsPerPack'],
                message: 'Partial piece counts require unitsPerPack.',
              });
            }
            if (
              (!line.isPartial || line.returnUnit === 'weight') &&
              line.unitsPerPack !== undefined
            ) {
              context.addIssue({
                code: 'custom',
                path: ['unitsPerPack'],
                message: 'unitsPerPack only applies to partial piece counts.',
              });
            }
          }),
      )
      .max(100),
  })
  .superRefine((payload, context) => {
    const products = new Set<string>();
    payload.lorryCounts.forEach((line, index) => {
      if (products.has(line.productId))
        context.addIssue({
          code: 'custom',
          path: ['lorryCounts', index, 'productId'],
          message: 'Each product may be counted once.',
        });
      products.add(line.productId);
    });
    const returnIds = new Set<string>();
    payload.returnCrateCounts.forEach((group, groupIndex) => {
      for (const returnId of group.returnIds) {
        if (returnIds.has(returnId))
          context.addIssue({
            code: 'custom',
            path: ['returnCrateCounts', groupIndex, 'returnIds'],
            message: 'A return may appear in only one crate group.',
          });
        returnIds.add(returnId);
      }
    });
  });
export type RouteReconciliationPayload = z.infer<typeof RouteReconciliationPayloadSchema>;
