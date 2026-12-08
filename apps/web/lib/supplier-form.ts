import {
  CreateProductSupplierSchema,
  CreateSupplierSchema,
  SupplierCodeSchema,
  SupplierDeliveryMethodSchema,
  SupplierNameSchema,
  SupplierQualityRatingSchema,
  UpdateSupplierRatingSchema,
  type CreateProductSupplier,
  type CreateSupplier,
  type SupplierDeliveryMethod,
  type UpdateProductSupplier,
  type UpdateSupplierRating,
} from '@jogylink/shared';
import { parseRupees } from './product-form';

export interface SupplierFormValues {
  code: string;
  name: string;
  contactPerson: string;
  phone: string;
  email: string;
  address: string;
  deliveryMethod: SupplierDeliveryMethod;
  returnTerms: string;
  leadTimeDays: string;
  qualityRating: string;
  qualityNotes: string;
}

export type SupplierFormErrors = Partial<
  Record<
    | 'code'
    | 'name'
    | 'contactPerson'
    | 'phone'
    | 'email'
    | 'address'
    | 'deliveryMethod'
    | 'returnTerms'
    | 'leadTimeDays'
    | 'qualityRating'
    | 'qualityNotes',
    string
  >
>;

function nullableTrimmed(value: string): string | null {
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function validateSupplierForm(
  v: SupplierFormValues,
): { ok: true; value: CreateSupplier } | { ok: false; errors: SupplierFormErrors } {
  const errors: SupplierFormErrors = {};

  const codeText = v.code.trim().toUpperCase();
  if (codeText === '') {
    errors.code = 'Enter a supplier code, for example SUP-001.';
  } else {
    const codeCheck = SupplierCodeSchema.safeParse(codeText);
    if (!codeCheck.success) {
      errors.code = codeCheck.error.issues[0]?.message ?? 'Enter a valid supplier code.';
    }
  }

  const nameCheck = SupplierNameSchema.safeParse(v.name);
  if (!nameCheck.success) {
    errors.name = nameCheck.error.issues[0]?.message ?? 'Enter the supplier name.';
  }

  const methodCheck = SupplierDeliveryMethodSchema.safeParse(v.deliveryMethod);
  if (!methodCheck.success) {
    errors.deliveryMethod = 'Choose either doorstep delivery or courier.';
  }

  let leadTimeDays = 3;
  const leadRaw = v.leadTimeDays.trim();
  if (leadRaw !== '') {
    if (!/^\d+$/.test(leadRaw)) {
      errors.leadTimeDays = 'Enter lead time as a whole number of days (0 or more).';
    } else {
      const parsedLead = Number(leadRaw);
      if (parsedLead < 0 || parsedLead > 365) {
        errors.leadTimeDays = 'Lead time must be between 0 and 365 days.';
      } else {
        leadTimeDays = parsedLead;
      }
    }
  }

  let qualityRating: number | null = null;
  const ratingRaw = v.qualityRating.trim();
  if (ratingRaw !== '') {
    if (!/^\d+$/.test(ratingRaw)) {
      errors.qualityRating = 'Quality rating must be a whole number from 1 to 5.';
    } else {
      const parsedRating = Number(ratingRaw);
      const ratingCheck = SupplierQualityRatingSchema.safeParse(parsedRating);
      if (!ratingCheck.success) {
        errors.qualityRating =
          ratingCheck.error.issues[0]?.message ?? 'Rating must be between 1 and 5.';
      } else {
        qualityRating = ratingCheck.data;
      }
    }
  }

  const email = nullableTrimmed(v.email);
  const candidate: CreateSupplier = {
    code: codeText,
    name: v.name.trim(),
    contactPerson: nullableTrimmed(v.contactPerson),
    phone: nullableTrimmed(v.phone),
    email,
    address: nullableTrimmed(v.address),
    deliveryMethod: v.deliveryMethod,
    returnTerms: nullableTrimmed(v.returnTerms),
    leadTimeDays,
    qualityRating,
    qualityNotes: nullableTrimmed(v.qualityNotes),
  };

  const fullCheck = CreateSupplierSchema.safeParse(candidate);
  if (!fullCheck.success) {
    for (const issue of fullCheck.error.issues) {
      const key = issue.path[0] as keyof SupplierFormErrors | undefined;
      if (key && !errors[key]) {
        errors[key] = issue.message;
      }
    }
  }

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, value: fullCheck.success ? fullCheck.data : candidate };
}

export interface SupplierRatingFormValues {
  qualityRating: string;
  qualityNotes: string;
}

export type SupplierRatingFormErrors = Partial<Record<'qualityRating' | 'qualityNotes', string>>;

export function validateSupplierRatingForm(
  v: SupplierRatingFormValues,
): { ok: true; value: UpdateSupplierRating } | { ok: false; errors: SupplierRatingFormErrors } {
  const errors: SupplierRatingFormErrors = {};
  const raw = v.qualityRating.trim();

  if (raw === '') {
    errors.qualityRating = 'Choose a quality rating from 1 to 5.';
    return { ok: false, errors };
  }

  if (!/^\d+$/.test(raw)) {
    errors.qualityRating = 'Quality rating must be a whole number from 1 to 5.';
    return { ok: false, errors };
  }

  const parsed = UpdateSupplierRatingSchema.safeParse({
    qualityRating: Number(raw),
    qualityNotes: nullableTrimmed(v.qualityNotes),
  });

  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const key = issue.path[0] as keyof SupplierRatingFormErrors | undefined;
      if (key && !errors[key]) errors[key] = issue.message;
    }
    if (Object.keys(errors).length === 0) {
      errors.qualityRating = 'Enter a valid quality rating.';
    }
    return { ok: false, errors };
  }

  return { ok: true, value: parsed.data };
}

export interface ProductSupplierFormValues {
  productId: string;
  agreedPrice: string;
  leadTimeDays: string;
  moq: string;
  isPreferred: boolean;
}

export type ProductSupplierFormErrors = Partial<
  Record<'productId' | 'agreedPrice' | 'leadTimeDays' | 'moq', string>
>;

export function validateProductSupplierForm(
  v: ProductSupplierFormValues,
  options: { supplierId: string; isEdit: boolean },
):
  | { ok: true; createValue: CreateProductSupplier; updateValue: UpdateProductSupplier }
  | { ok: false; errors: ProductSupplierFormErrors } {
  const errors: ProductSupplierFormErrors = {};

  if (!options.isEdit && v.productId.trim() === '') {
    errors.productId = 'Select a product to link.';
  }

  const agreedPrice = parseRupees(v.agreedPrice);
  if (v.agreedPrice.trim() === '') {
    errors.agreedPrice = 'Enter the agreed purchase price in rupees.';
  } else if (agreedPrice === null) {
    errors.agreedPrice = 'Enter the price as a number, for example 240 or 240.50.';
  }

  let leadTimeDays: number | undefined;
  const leadRaw = v.leadTimeDays.trim();
  if (leadRaw !== '') {
    if (!/^\d+$/.test(leadRaw)) {
      errors.leadTimeDays = 'Enter lead time as a whole number of days (0 or more).';
    } else {
      const num = Number(leadRaw);
      if (num < 0 || num > 365) {
        errors.leadTimeDays = 'Lead time must be between 0 and 365 days.';
      } else {
        leadTimeDays = num;
      }
    }
  } else if (options.isEdit) {
    errors.leadTimeDays = 'Enter lead time in days (0 or more).';
  }

  let moq: number | null = null;
  const moqRaw = v.moq.trim();
  if (moqRaw !== '') {
    if (!/^\d+$/.test(moqRaw) || Number(moqRaw) <= 0) {
      errors.moq = 'Minimum order quantity must be a whole number greater than zero.';
    } else {
      moq = Number(moqRaw);
    }
  }

  if (Object.keys(errors).length > 0) return { ok: false, errors };

  if (!options.isEdit) {
    const candidate = {
      productId: v.productId,
      supplierId: options.supplierId,
      agreedPrice: agreedPrice!,
      ...(leadTimeDays !== undefined ? { leadTimeDays } : {}),
      moq,
      isPreferred: v.isPreferred,
    };
    const parsed = CreateProductSupplierSchema.safeParse(candidate);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const key = issue.path[0] as keyof ProductSupplierFormErrors | undefined;
        if (key && !errors[key]) errors[key] = issue.message;
      }
      return { ok: false, errors };
    }
    const updateValue: UpdateProductSupplier = {
      agreedPrice: parsed.data.agreedPrice,
      ...(parsed.data.leadTimeDays !== undefined ? { leadTimeDays: parsed.data.leadTimeDays } : {}),
      moq: parsed.data.moq ?? null,
      isPreferred: parsed.data.isPreferred,
    };
    return { ok: true, createValue: parsed.data, updateValue };
  }

  const updateValue: UpdateProductSupplier = {
    agreedPrice: agreedPrice!,
    leadTimeDays: leadTimeDays!,
    moq,
    isPreferred: v.isPreferred,
  };
  return {
    ok: true,
    createValue: {
      productId: v.productId,
      supplierId: options.supplierId,
      agreedPrice: agreedPrice!,
      leadTimeDays,
      moq,
      isPreferred: v.isPreferred,
    },
    updateValue,
  };
}
