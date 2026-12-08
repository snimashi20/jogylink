import {
  BatchCodeSchema,
  CreateBatchSchema,
  IsoDateStringSchema,
  UpdateBatchSchema,
  type CreateBatch,
  type UpdateBatch,
} from '@jogylink/shared';
import { parseRupees } from './product-form';

export interface BatchFormValues {
  batchCode: string;
  productId: string;
  supplierId: string;
  qtyReceived: string;
  purchasePrice: string;
  productionDate: string;
  expiryDate: string;
  held: boolean;
  notes: string;
}

export type BatchFormErrors = Partial<
  Record<
    | 'batchCode'
    | 'productId'
    | 'supplierId'
    | 'qtyReceived'
    | 'purchasePrice'
    | 'productionDate'
    | 'expiryDate'
    | 'notes',
    string
  >
>;

export function validateBatchForm(
  v: BatchFormValues,
): { ok: true; value: CreateBatch } | { ok: false; errors: BatchFormErrors } {
  const errors: BatchFormErrors = {};

  if (v.productId.trim() === '') errors.productId = 'Select the product received.';
  if (v.supplierId.trim() === '') errors.supplierId = 'Select the supplier.';

  const codeRaw = v.batchCode.trim().toUpperCase();
  let batchCode: string | undefined;
  if (codeRaw !== '') {
    const codeCheck = BatchCodeSchema.safeParse(codeRaw);
    if (!codeCheck.success) {
      errors.batchCode = codeCheck.error.issues[0]?.message ?? 'Enter a valid batch code.';
    } else {
      batchCode = codeCheck.data;
    }
  }

  let qtyReceived = 0;
  const qtyRaw = v.qtyReceived.trim();
  if (qtyRaw === '') {
    errors.qtyReceived = 'Enter the quantity received.';
  } else if (!/^\d+$/.test(qtyRaw) || Number(qtyRaw) <= 0) {
    errors.qtyReceived = 'Quantity received must be a whole number greater than zero.';
  } else {
    qtyReceived = Number(qtyRaw);
  }

  const purchasePrice = parseRupees(v.purchasePrice);
  if (v.purchasePrice.trim() === '') {
    errors.purchasePrice = 'Enter the purchase price in rupees.';
  } else if (purchasePrice === null) {
    errors.purchasePrice = 'Enter the purchase price as a number, for example 180 or 180.50.';
  }

  const prodCheck = IsoDateStringSchema.safeParse(v.productionDate.trim());
  if (!prodCheck.success) {
    errors.productionDate = 'Enter a valid production date (YYYY-MM-DD).';
  }

  const expCheck = IsoDateStringSchema.safeParse(v.expiryDate.trim());
  if (!expCheck.success) {
    errors.expiryDate = 'Enter a valid expiry date (YYYY-MM-DD).';
  } else if (prodCheck.success && expCheck.data <= prodCheck.data) {
    errors.expiryDate = 'Expiry date must be after production date.';
  }

  const notesTrimmed = v.notes.trim();
  if (notesTrimmed.length > 500) {
    errors.notes = 'Notes cannot exceed 500 characters.';
  }

  if (Object.keys(errors).length > 0) return { ok: false, errors };

  const candidate = {
    ...(batchCode !== undefined ? { batchCode } : {}),
    productId: v.productId,
    supplierId: v.supplierId,
    qtyReceived,
    purchasePrice: purchasePrice!,
    productionDate: prodCheck.success ? prodCheck.data : v.productionDate.trim(),
    expiryDate: expCheck.success ? expCheck.data : v.expiryDate.trim(),
    held: v.held,
    notes: notesTrimmed.length > 0 ? notesTrimmed : null,
  };

  const parsed = CreateBatchSchema.safeParse(candidate);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const key = issue.path[0] as keyof BatchFormErrors | undefined;
      if (key && !errors[key]) errors[key] = issue.message;
    }
    return { ok: false, errors };
  }

  return { ok: true, value: parsed.data };
}

export function validateBatchNotesForm(
  notes: string,
): { ok: true; value: UpdateBatch } | { ok: false; error: string } {
  const trimmed = notes.trim();
  const parsed = UpdateBatchSchema.safeParse({ notes: trimmed.length > 0 ? trimmed : null });
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? 'Notes cannot exceed 500 characters.',
    };
  }
  return { ok: true, value: parsed.data };
}
