import { z } from 'zod';
import { type Cents, fromCents, MoneySchema, toCents } from './money';
import { resolveRetailPriceCents } from './pricing';
import { UnitTypeSchema } from './product';

export const DEFAULT_ROUTE_CYCLE_DAYS = 14;
export const DEFAULT_ESTIMATED_COST_RATIO = 0.8;

export const PaymentTypeSchema = z.enum(['cash', 'part_cash', 'credit']);
export type PaymentType = z.infer<typeof PaymentTypeSchema>;

export const PriceTypeSchema = z.enum(['wholesale', 'retail']);
export type PriceType = z.infer<typeof PriceTypeSchema>;

export const SaleStatusSchema = z.enum(['completed', 'reversed']);
export type SaleStatus = z.infer<typeof SaleStatusSchema>;

export const ExpiryStageSchema = z.enum(['safe', 'watch', 'act_now', 'blocked']);
export type ExpiryStage = z.infer<typeof ExpiryStageSchema>;

export const SaleLineInputSchema = z.object({
  productId: z.string().uuid(),
  batchId: z.string().uuid().nullable().optional(),
  batchCode: z.string().trim().min(1).max(64),
  /** Pieces, or grams when `unitType === 'weight'`. */
  qty: z.number().int().positive(),
  unitType: UnitTypeSchema.optional(),
  priceType: PriceTypeSchema.default('wholesale'),
  /** Optional printed unit price snapshot in integer cents (Issue #57: keeps offline receipt = DB). */
  unitPriceCents: z.number().int().nonnegative().optional(),
  /** Optional unit cost snapshot from batch intake (A3) for cost-basis profit reporting */
  unitCost: MoneySchema.optional(),
});

export type SaleLineInput = z.infer<typeof SaleLineInputSchema>;

export const ReturnDeductionInputSchema = z.object({
  productName: z.string().trim().min(1).max(160),
  qty: z.number().positive(),
  unitPrice: MoneySchema,
  amount: MoneySchema,
  reason: z.string().trim().min(1).max(64).default('Expired'),
});
export type ReturnDeductionInput = z.infer<typeof ReturnDeductionInputSchema>;

export const CreateSaleSchema = z.object({
  /** Client-generated UUID for offline-first idempotency (docs/sync.md & Solution Design v2.0 §4.1) */
  id: z.string().uuid().optional(),
  receiptNo: z
    .string()
    .trim()
    .regex(
      /^[A-Z0-9-]+$/,
      'Receipt number must contain only uppercase letters, digits, and hyphens',
    )
    .min(4)
    .max(40)
    .optional(),
  shopId: z.string().uuid(),
  soldAt: z.coerce.date().optional(),
  lines: z.array(SaleLineInputSchema).min(1, 'At least one item is required'),
  returns: z.array(ReturnDeductionInputSchema).default([]),
  returnsDeducted: MoneySchema.default(0),
  previousBalance: MoneySchema.default(0),
  paidAmount: MoneySchema,
  dueDate: z.coerce.date().nullable().optional(),
  routeLabel: z.string().trim().max(64).nullable().optional(),
  signatureReceived: z.boolean().default(false),
  signerName: z.string().trim().max(160).nullable().optional(),
  /** Photo evidence of the pen-signed paper receipt (Solution Design v2.0 §4 Step 7) */
  signaturePhotoUrl: z.string().trim().max(512).nullable().optional(),
  /** Recorded reason if the shop refuses to sign (Risk R3 mitigation, Solution Design v2.0 §4 Step 7) */
  signatureRefusedReason: z.string().trim().max(240).nullable().optional(),
});
export type CreateSale = z.infer<typeof CreateSaleSchema>;

export const ConfirmSignatureSchema = z
  .object({
    signerName: z.string().trim().max(160).nullable().optional(),
    signaturePhotoUrl: z.string().trim().max(512).nullable().optional(),
    signatureRefusedReason: z.string().trim().max(240).nullable().optional(),
  })
  .refine(
    (val) =>
      Boolean(val.signerName && val.signerName.trim().length > 0) ||
      Boolean(val.signatureRefusedReason && val.signatureRefusedReason.trim().length > 0),
    {
      message: 'Provide either the signer name or a signature refusal reason',
      path: ['signerName'],
    },
  );
export type ConfirmSignature = z.infer<typeof ConfirmSignatureSchema>;

/**
 * Controlled append-only reversal schema (Solution Design v2.0 §6 & §10:
 * Financial records are append-only after posting; never hard-deleted).
 */
export const ReverseSaleSchema = z.object({
  reason: z.string().trim().min(3, 'Enter the reason for reversing this sale receipt').max(240),
});
export type ReverseSale = z.infer<typeof ReverseSaleSchema>;

export const SaleLineResponseSchema = z.object({
  id: z.string().uuid(),
  productId: z.string().uuid(),
  productSku: z.string(),
  productName: z.string(),
  batchId: z.string().uuid().nullable(),
  batchCode: z.string(),
  qty: z.number().int().positive(),
  unitPrice: MoneySchema,
  unitCost: MoneySchema,
  priceType: PriceTypeSchema,
  lineTotal: MoneySchema,
});
export type SaleLineResponse = z.infer<typeof SaleLineResponseSchema>;

export const SaleResponseSchema = z.object({
  id: z.string().uuid(),
  receiptNo: z.string(),
  shopId: z.string().uuid(),
  shopCode: z.string(),
  shopName: z.string(),
  shopLocality: z.string().nullable(),
  shopPhone: z.string().nullable(),
  routeLabel: z.string().nullable(),
  soldAt: z.coerce.date(),
  status: SaleStatusSchema.default('completed'),
  reversalReason: z.string().nullable().default(null),
  reversedAt: z.coerce.date().nullable().default(null),
  goodsTotal: MoneySchema,
  returnsDeducted: MoneySchema,
  netBill: MoneySchema,
  previousBalance: MoneySchema,
  totalDue: MoneySchema,
  paidAmount: MoneySchema,
  outstandingBalance: MoneySchema,
  paymentType: PaymentTypeSchema,
  dueDate: z.coerce.date().nullable(),
  signatureReceived: z.boolean(),
  signerName: z.string().nullable(),
  signaturePhotoUrl: z.string().nullable().default(null),
  signatureRefusedReason: z.string().nullable().default(null),
  servedById: z.string().uuid(),
  servedByName: z.string(),
  lines: z.array(SaleLineResponseSchema),
  returns: z.array(ReturnDeductionInputSchema).default([]),
});
export type SaleResponse = z.infer<typeof SaleResponseSchema>;

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export const IsoDateStringSchema = z
  .string()
  .regex(ISO_DATE_RE, 'Date must be in YYYY-MM-DD format')
  .refine((val) => {
    const d = new Date(`${val}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === val;
  }, 'Enter a valid calendar date (YYYY-MM-DD)');

export const SaleListQuerySchema = z.object({
  shopId: z.string().uuid().optional(),
  from: IsoDateStringSchema.optional(),
  to: IsoDateStringSchema.optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type SaleListQuery = z.infer<typeof SaleListQuerySchema>;

export const SaleAnalyticsQuerySchema = z.object({
  from: IsoDateStringSchema.optional(),
  to: IsoDateStringSchema.optional(),
});
export type SaleAnalyticsQuery = z.infer<typeof SaleAnalyticsQuerySchema>;

export const SaleListResponseSchema = z.object({
  items: z.array(SaleResponseSchema),
  page: z.number().int().positive(),
  pageSize: z.number().int().positive(),
  total: z.number().int().nonnegative(),
});
export type SaleListResponse = z.infer<typeof SaleListResponseSchema>;

export const SalesSummaryResponseSchema = z.object({
  from: z.string(),
  to: z.string(),
  salesCount: z.number().int().nonnegative(),
  totalNetSales: MoneySchema,
  totalCashCollected: MoneySchema,
  totalCreditIssued: MoneySchema,
  totalReturnsDeducted: MoneySchema,
});
export type SalesSummaryResponse = z.infer<typeof SalesSummaryResponseSchema>;

export const ProductProfitRowSchema = z.object({
  productId: z.string().uuid(),
  sku: z.string(),
  productName: z.string(),
  batchCode: z.string(),
  priceType: PriceTypeSchema,
  unitsSold: z.number().int().nonnegative(),
  revenue: MoneySchema,
  estimatedCost: MoneySchema,
  grossProfit: MoneySchema,
  marginPercent: z.number(),
});
export type ProductProfitRow = z.infer<typeof ProductProfitRowSchema>;

export const ProductProfitReportResponseSchema = z.object({
  from: z.string(),
  to: z.string(),
  rows: z.array(ProductProfitRowSchema),
  bestSellers: z.array(ProductProfitRowSchema),
  worstSellers: z.array(ProductProfitRowSchema),
});
export type ProductProfitReportResponse = z.infer<typeof ProductProfitReportResponseSchema>;

export interface SaleCalculationResult {
  goodsTotalCents: Cents;
  returnsDeductedCents: Cents;
  netBillCents: Cents;
  previousBalanceCents: Cents;
  totalDueCents: Cents;
  paidAmountCents: Cents;
  outstandingBalanceCents: Cents;
  paymentType: PaymentType;
}

/**
 * Resolves the unit price in cents for a sale line based on priceType ('wholesale' | 'retail').
 * POS always uses 'wholesale'; website orders use 'retail' derived from the markup setting.
 */
export function resolveSaleLineUnitPriceCents(input: {
  wholesalePriceCents: Cents;
  priceType: PriceType;
  defaultMarkup: number | string;
  markupOverride?: number | string | null;
}): Cents {
  if (input.priceType === 'wholesale') {
    return input.wholesalePriceCents;
  }
  return resolveRetailPriceCents({
    wholesaleCents: input.wholesalePriceCents,
    defaultMarkup: input.defaultMarkup,
    markupOverride: input.markupOverride,
  });
}

/**
 * Pure integer-cent arithmetic for POS & API sale calculation.
 * Prevents mental-math disputes and floating-point drift.
 */
export function calculateSaleTotalsCents(input: {
  lineTotalsCents: ReadonlyArray<Cents>;
  returnsDeductedCents: Cents;
  previousBalanceCents: Cents;
  paidAmountCents: Cents;
}): SaleCalculationResult {
  const goodsTotalCents = input.lineTotalsCents.reduce((sum, line) => sum + line, 0);
  if (input.returnsDeductedCents < 0) {
    throw new RangeError('Returns deducted cannot be negative');
  }
  if (input.returnsDeductedCents > goodsTotalCents) {
    throw new RangeError('Returns deducted cannot exceed goods total on a bill');
  }
  const netBillCents = goodsTotalCents - input.returnsDeductedCents;
  const totalDueCents = input.previousBalanceCents + netBillCents;

  if (input.paidAmountCents < 0) {
    throw new RangeError('Paid amount cannot be negative');
  }
  if (input.paidAmountCents > totalDueCents) {
    throw new RangeError('Paid amount cannot exceed total due');
  }

  const outstandingBalanceCents = totalDueCents - input.paidAmountCents;

  let paymentType: PaymentType;
  if (outstandingBalanceCents === 0) {
    paymentType = 'cash';
  } else if (input.paidAmountCents === 0) {
    paymentType = 'credit';
  } else {
    paymentType = 'part_cash';
  }

  return {
    goodsTotalCents,
    returnsDeductedCents: input.returnsDeductedCents,
    netBillCents,
    previousBalanceCents: input.previousBalanceCents,
    totalDueCents,
    paidAmountCents: input.paidAmountCents,
    outstandingBalanceCents,
    paymentType,
  };
}

export interface ReceiptBusinessConfig {
  businessName?: string;
  systemName?: string;
  businessPhone?: string;
  defaultRouteCycleDays?: number;
}

export const DEFAULT_RECEIPT_BUSINESS_CONFIG: Required<ReceiptBusinessConfig> = {
  businessName: 'JOGY PRODUCTS',
  systemName: 'JogyLink',
  businessPhone: '011-2345678',
  defaultRouteCycleDays: DEFAULT_ROUTE_CYCLE_DAYS,
};

const RECEIPT_WIDTH = 48;

function padRight(text: string, width: number): string {
  return text.length >= width ? text.slice(0, width) : text + ' '.repeat(width - text.length);
}

function padLeft(text: string, width: number): string {
  return text.length >= width ? text.slice(0, width) : ' '.repeat(width - text.length) + text;
}

function fitWidth(text: string, width: number = RECEIPT_WIDTH): string {
  return text.length > width ? text.slice(0, width) : text;
}

function centerText(text: string, width: number = RECEIPT_WIDTH): string {
  if (text.length >= width) return text.slice(0, width);
  const left = Math.floor((width - text.length) / 2);
  return ' '.repeat(left) + text;
}

function formatReceiptMoney(amount: number): string {
  return fromCents(toCents(amount)).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function formatDateYmd(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatTime12h(date: Date): string {
  let hours = date.getUTCHours();
  const minutes = String(date.getUTCMinutes()).padStart(2, '0');
  const ampm = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12 || 12;
  return `${String(hours).padStart(2, '0')}:${minutes} ${ampm}`;
}

/**
 * Formats the 48-column fixed-width monospace thermal receipt required by
 * Solution Design Document Section 4.1 & 4.3 (one physical copy signed & kept by shop).
 */
export function formatThermalReceipt(
  sale: SaleResponse,
  config: ReceiptBusinessConfig = {},
): string {
  const businessName = config.businessName ?? DEFAULT_RECEIPT_BUSINESS_CONFIG.businessName;
  const systemName = config.systemName ?? DEFAULT_RECEIPT_BUSINESS_CONFIG.systemName;
  const phone = config.businessPhone ?? DEFAULT_RECEIPT_BUSINESS_CONFIG.businessPhone;
  const route = sale.routeLabel ?? 'Route A';
  const doubleLine = '='.repeat(RECEIPT_WIDTH);
  const singleLine = '-'.repeat(RECEIPT_WIDTH);

  const soldDate = new Date(sale.soldAt);
  const dueDateStr = sale.dueDate ? formatDateYmd(new Date(sale.dueDate)) : 'Settled';
  const shopHeader = sale.shopLocality ? `${sale.shopName}, ${sale.shopLocality}` : sale.shopName;

  const lines: string[] = [
    doubleLine,
    centerText(`${businessName}  (${systemName})`),
    centerText(`Tel: ${phone}   ${route}`),
    doubleLine,
    fitWidth(`Receipt No : ${sale.receiptNo}`),
    fitWidth(`Date/Time  : ${formatDateYmd(soldDate)}  ${formatTime12h(soldDate)}`),
    fitWidth(`Shop Name  : ${shopHeader}`),
    fitWidth(`Shop Code  : ${sale.shopCode}`),
    fitWidth(`Served by  : ${sale.servedByName}`),
    singleLine,
    `${padRight('ITEM', 22)}${padLeft('QTY', 5)}${padLeft('PRICE', 10)}${padLeft('AMOUNT', 11)}`,
    singleLine,
  ];

  for (const item of sale.lines) {
    lines.push(
      `${padRight(item.productName, 22)}${padLeft(String(item.qty), 5)}${padLeft(
        formatReceiptMoney(item.unitPrice),
        10,
      )}${padLeft(formatReceiptMoney(item.lineTotal), 11)}`,
    );
  }

  lines.push(singleLine);
  lines.push(`${padLeft('GOODS TOTAL', 35)}${padLeft(formatReceiptMoney(sale.goodsTotal), 13)}`);

  if (sale.returns.length > 0 || sale.returnsDeducted > 0) {
    lines.push('Returns (deducted):');
    if (sale.returns.length > 0) {
      for (const ret of sale.returns) {
        lines.push(
          `  ${padRight(ret.productName, 20)}${padLeft(String(ret.qty), 5)}${padLeft(
            formatReceiptMoney(ret.unitPrice),
            10,
          )}${padLeft(`-${formatReceiptMoney(ret.amount)}`, 11)}`,
        );
      }
    } else {
      lines.push(
        `  ${padRight('Returned goods', 35)}${padLeft(`-${formatReceiptMoney(sale.returnsDeducted)}`, 11)}`,
      );
    }
  }

  lines.push(singleLine);
  lines.push(`${padLeft('NET BILL', 35)}${padLeft(formatReceiptMoney(sale.netBill), 13)}`);
  lines.push(doubleLine);
  lines.push(
    `${padRight('PREVIOUS BALANCE', 35)}${padLeft(formatReceiptMoney(sale.previousBalance), 13)}`,
  );
  lines.push(`${padRight('THIS BILL', 35)}${padLeft(formatReceiptMoney(sale.netBill), 13)}`);
  lines.push(singleLine);
  lines.push(`${padRight('TOTAL DUE', 35)}${padLeft(formatReceiptMoney(sale.totalDue), 13)}`);
  lines.push(
    `${padRight('PAID NOW (Cash)', 35)}${padLeft(formatReceiptMoney(sale.paidAmount), 13)}`,
  );
  lines.push(singleLine);
  lines.push(
    `${padRight('OUTSTANDING BALANCE', 35)}${padLeft(formatReceiptMoney(sale.outstandingBalance), 13)}`,
  );
  lines.push(fitWidth(`Next visit / due date : ${dueDateStr}`));
  lines.push(doubleLine);
  lines.push('Goods received in good condition and the');
  lines.push('above balance is agreed.');
  lines.push('');
  lines.push('Shop Owner Signature: ______________________');
  lines.push('');
  lines.push(
    fitWidth(
      `Name: ${sale.signerName ? padRight(sale.signerName, 38) : '______________________________________'}`,
    ),
  );
  lines.push(doubleLine);
  lines.push(centerText('Please keep this receipt for your records'));
  lines.push(centerText('All prices are wholesale (trade) prices'));

  return lines.join('\n');
}
