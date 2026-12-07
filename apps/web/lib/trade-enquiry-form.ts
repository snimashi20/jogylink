import { z } from 'zod';
import { SriLankaMobileSchema } from '@jogylink/shared';

export const TRADE_ENQUIRY_TYPES = ['retail_shop', 'supermarket', 'corporate_gift'] as const;
export type TradeEnquiryType = (typeof TRADE_ENQUIRY_TYPES)[number];

export const TRADE_ENQUIRY_LABELS: Record<TradeEnquiryType, string> = {
  retail_shop: 'Retail shop stockist',
  supermarket: 'Supermarket outlet',
  corporate_gift: 'Corporate / festival gift bulk',
};

export interface TradeEnquiryFormValues {
  businessName: string;
  contactPerson: string;
  enquiryType: TradeEnquiryType;
  phone: string;
  email: string;
  town: string;
  estimatedPacks: string;
  message: string;
}

export interface TradeEnquirySubmission {
  reference: string;
  businessName: string;
  contactPerson: string;
  enquiryType: TradeEnquiryType;
  phone: string;
  email: string | null;
  town: string;
  estimatedPacks: number | null;
  message: string;
}

export type TradeEnquiryFormErrors = Partial<
  Record<
    | 'businessName'
    | 'contactPerson'
    | 'enquiryType'
    | 'phone'
    | 'email'
    | 'town'
    | 'estimatedPacks'
    | 'message',
    string
  >
>;

const EmailSchema = z
  .string()
  .trim()
  .email('Enter an email like name@example.com, or leave it empty')
  .max(200, 'Use at most 200 characters for your email');

export function validateTradeEnquiryForm(
  values: TradeEnquiryFormValues,
  referenceNumber = 'ENQ-001',
): { ok: true; value: TradeEnquirySubmission } | { ok: false; errors: TradeEnquiryFormErrors } {
  const errors: TradeEnquiryFormErrors = {};

  const businessName = values.businessName.trim();
  if (businessName === '') {
    errors.businessName = 'Enter your shop, company, or organisation name.';
  } else if (businessName.length > 160) {
    errors.businessName = 'Use at most 160 characters for the business name.';
  }

  const contactPerson = values.contactPerson.trim();
  if (contactPerson === '') {
    errors.contactPerson = 'Enter the name of the person we should contact.';
  } else if (contactPerson.length > 120) {
    errors.contactPerson = 'Use at most 120 characters for the contact name.';
  }

  if (!TRADE_ENQUIRY_TYPES.includes(values.enquiryType)) {
    errors.enquiryType = 'Select an enquiry type.';
  }

  const phoneCheck = SriLankaMobileSchema.safeParse(values.phone);
  if (!phoneCheck.success) {
    errors.phone =
      phoneCheck.error.issues[0]?.message ??
      'Enter a Sri Lankan mobile number, for example 0771234567';
  }

  const emailRaw = values.email.trim();
  let email: string | null = null;
  if (emailRaw !== '') {
    const emailCheck = EmailSchema.safeParse(emailRaw);
    if (!emailCheck.success) {
      errors.email = emailCheck.error.issues[0]?.message ?? 'Enter a valid email address.';
    } else {
      email = emailCheck.data;
    }
  }

  const town = values.town.trim();
  if (town === '') {
    errors.town = 'Enter your town or district.';
  } else if (town.length > 80) {
    errors.town = 'Use at most 80 characters for your town or district.';
  }

  const packsRaw = values.estimatedPacks.trim();
  let estimatedPacks: number | null = null;
  if (packsRaw !== '') {
    if (!/^\d+$/.test(packsRaw) || Number(packsRaw) <= 0) {
      errors.estimatedPacks = 'Enter a whole number of packs greater than zero, or leave it blank.';
    } else {
      estimatedPacks = Number(packsRaw);
    }
  }

  const message = values.message.trim();
  if (message === '') {
    errors.message = 'Tell us which sweets or gift packs you are interested in.';
  } else if (message.length > 1000) {
    errors.message = 'Use at most 1000 characters for your message.';
  }

  if (Object.keys(errors).length > 0) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    value: {
      reference: referenceNumber,
      businessName,
      contactPerson,
      enquiryType: values.enquiryType,
      phone: phoneCheck.success ? phoneCheck.data : values.phone.trim(),
      email,
      town,
      estimatedPacks,
      message,
    },
  };
}

export function formatEnquirySummaryText(submission: TradeEnquirySubmission): string {
  return [
    `Jogy Products Trade Enquiry (${submission.reference})`,
    `Business: ${submission.businessName}`,
    `Contact: ${submission.contactPerson}`,
    `Type: ${TRADE_ENQUIRY_LABELS[submission.enquiryType]}`,
    `Phone: ${submission.phone}`,
    ...(submission.email ? [`Email: ${submission.email}`] : []),
    `Town / District: ${submission.town}`,
    ...(submission.estimatedPacks !== null
      ? [`Estimated packs: ${submission.estimatedPacks}`]
      : []),
    `Message: ${submission.message}`,
  ].join('\n');
}
