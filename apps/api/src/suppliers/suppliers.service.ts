import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, asc, count, desc, eq, gte, ilike, lte, or } from 'drizzle-orm';
import { batches, products, suppliers } from '@jogylink/db';
import {
  fromCents,
  toCents,
  type CreateSupplier,
  type SupplierListQuery,
  type SupplierListResponse,
  type SupplierPriceHistoryEntry,
  type SupplierPriceHistoryResponse,
  type SupplierPurchaseCostRow,
  type SupplierPurchaseCostsReportResponse,
  type SupplierResponse,
  type UpdateSupplier,
  type UpdateSupplierRating,
} from '@jogylink/shared';
import { isUniqueViolation } from '../common/db-errors';
import { DB, type Db } from '../db/db.module';

type SupplierRow = typeof suppliers.$inferSelect;

const COLOMBO_OFFSET = '+05:30';

function colomboDayStart(isoDate: string): Date {
  return new Date(`${isoDate}T00:00:00.000${COLOMBO_OFFSET}`);
}

function colomboDayEnd(isoDate: string): Date {
  return new Date(`${isoDate}T23:59:59.999${COLOMBO_OFFSET}`);
}

function cleanOptionalText(value: string | null | undefined): string | null {
  if (value === undefined || value === null) return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function isForeignKeyViolation(err: unknown): boolean {
  let current: unknown = err;
  for (let depth = 0; depth < 4 && typeof current === 'object' && current !== null; depth++) {
    const e = current as { code?: unknown; cause?: unknown };
    if (e.code === '23503') return true;
    current = e.cause;
  }
  return false;
}

function toSupplierResponse(row: SupplierRow): SupplierResponse {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    contactPerson: row.contactPerson,
    phone: row.phone,
    email: row.email,
    address: row.address,
    deliveryMethod: row.deliveryMethod,
    returnTerms: row.returnTerms,
    leadTimeDays: row.leadTimeDays,
    qualityRating: row.qualityRating,
    qualityNotes: row.qualityNotes,
    ratingUpdatedAt: row.ratingUpdatedAt,
    isActive: row.isActive,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

@Injectable()
export class SuppliersService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async list(query: SupplierListQuery): Promise<SupplierListResponse> {
    const filters = [];
    if (query.active !== undefined) filters.push(eq(suppliers.isActive, query.active));
    if (query.deliveryMethod !== undefined) {
      filters.push(eq(suppliers.deliveryMethod, query.deliveryMethod));
    }
    if (query.query) {
      const pattern = `%${query.query}%`;
      filters.push(
        or(
          ilike(suppliers.name, pattern),
          ilike(suppliers.code, pattern),
          ilike(suppliers.contactPerson, pattern),
          ilike(suppliers.phone, pattern),
        )!,
      );
    }

    const where = filters.length > 0 ? and(...filters) : undefined;
    const offset = (query.page - 1) * query.pageSize;

    const [rows, [totalRow]] = await Promise.all([
      this.db
        .select()
        .from(suppliers)
        .where(where)
        .orderBy(asc(suppliers.name), asc(suppliers.id))
        .limit(query.pageSize)
        .offset(offset),
      this.db.select({ total: count() }).from(suppliers).where(where),
    ]);

    return {
      items: rows.map(toSupplierResponse),
      page: query.page,
      pageSize: query.pageSize,
      total: totalRow?.total ?? 0,
    };
  }

  async get(id: string): Promise<SupplierResponse> {
    const [row] = await this.db.select().from(suppliers).where(eq(suppliers.id, id)).limit(1);
    if (!row) throw new NotFoundException('Supplier not found');
    return toSupplierResponse(row);
  }

  async create(input: CreateSupplier): Promise<SupplierResponse> {
    const now = new Date();
    try {
      const [row] = await this.db
        .insert(suppliers)
        .values({
          code: input.code.trim().toUpperCase(),
          name: input.name.trim(),
          contactPerson: cleanOptionalText(input.contactPerson),
          phone: cleanOptionalText(input.phone),
          email: cleanOptionalText(input.email),
          address: cleanOptionalText(input.address),
          deliveryMethod: input.deliveryMethod,
          returnTerms: cleanOptionalText(input.returnTerms),
          leadTimeDays: input.leadTimeDays,
          qualityRating: input.qualityRating ?? null,
          qualityNotes: cleanOptionalText(input.qualityNotes),
          ratingUpdatedAt: input.qualityRating != null ? now : null,
        })
        .returning();
      return toSupplierResponse(row!);
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException('A supplier with this code already exists');
      }
      throw error;
    }
  }

  async update(id: string, input: UpdateSupplier): Promise<SupplierResponse> {
    const now = new Date();
    const values: Partial<typeof suppliers.$inferInsert> = {
      updatedAt: now,
    };

    if (input.code !== undefined) values.code = input.code.trim().toUpperCase();
    if (input.name !== undefined) values.name = input.name.trim();
    if (input.contactPerson !== undefined) {
      values.contactPerson = cleanOptionalText(input.contactPerson);
    }
    if (input.phone !== undefined) values.phone = cleanOptionalText(input.phone);
    if (input.email !== undefined) values.email = cleanOptionalText(input.email);
    if (input.address !== undefined) values.address = cleanOptionalText(input.address);
    if (input.deliveryMethod !== undefined) values.deliveryMethod = input.deliveryMethod;
    if (input.returnTerms !== undefined) values.returnTerms = cleanOptionalText(input.returnTerms);
    if (input.leadTimeDays !== undefined) values.leadTimeDays = input.leadTimeDays;
    if (input.qualityNotes !== undefined) {
      values.qualityNotes = cleanOptionalText(input.qualityNotes);
    }
    if (input.qualityRating !== undefined) {
      values.qualityRating = input.qualityRating;
      values.ratingUpdatedAt = input.qualityRating === null ? null : now;
    }
    if (input.isActive !== undefined) values.isActive = input.isActive;

    try {
      const [row] = await this.db
        .update(suppliers)
        .set(values)
        .where(eq(suppliers.id, id))
        .returning();
      if (!row) throw new NotFoundException('Supplier not found');
      return toSupplierResponse(row);
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      if (isUniqueViolation(error)) {
        throw new ConflictException('A supplier with this code already exists');
      }
      throw error;
    }
  }

  async updateRating(id: string, input: UpdateSupplierRating): Promise<SupplierResponse> {
    const now = new Date();
    const values: Partial<typeof suppliers.$inferInsert> = {
      qualityRating: input.qualityRating,
      ratingUpdatedAt: now,
      updatedAt: now,
    };
    if (input.qualityNotes !== undefined) {
      values.qualityNotes = cleanOptionalText(input.qualityNotes);
    }

    const [row] = await this.db
      .update(suppliers)
      .set(values)
      .where(eq(suppliers.id, id))
      .returning();
    if (!row) throw new NotFoundException('Supplier not found');
    return toSupplierResponse(row);
  }

  async priceHistory(id: string): Promise<SupplierPriceHistoryResponse> {
    const supplier = await this.get(id);

    const rows = await this.db
      .select({
        batchId: batches.id,
        batchCode: batches.batchCode,
        productId: batches.productId,
        productName: products.name,
        sku: products.sku,
        unitType: products.unitType,
        purchasePrice: batches.purchasePrice,
        qtyReceived: batches.qtyReceived,
        productionDate: batches.productionDate,
        expiryDate: batches.expiryDate,
        receivedAt: batches.receivedAt,
      })
      .from(batches)
      .innerJoin(products, eq(batches.productId, products.id))
      .where(eq(batches.supplierId, id))
      .orderBy(asc(batches.receivedAt), asc(batches.createdAt), asc(batches.id));

    const previousByProduct = new Map<string, number>();
    const chronological: SupplierPriceHistoryEntry[] = rows.map((row) => {
      const currentPrice = fromCents(toCents(Number(row.purchasePrice)));
      const previousPurchasePrice = previousByProduct.get(row.productId) ?? null;
      previousByProduct.set(row.productId, currentPrice);
      return {
        batchId: row.batchId,
        batchCode: row.batchCode,
        productId: row.productId,
        productName: row.productName,
        sku: row.sku,
        unitType: row.unitType,
        purchasePrice: currentPrice,
        previousPurchasePrice,
        qtyReceived: row.qtyReceived,
        productionDate: row.productionDate,
        expiryDate: row.expiryDate,
        receivedAt: row.receivedAt,
      };
    });

    return {
      supplierId: supplier.id,
      supplierName: supplier.name,
      items: chronological.reverse(),
    };
  }

  /**
   * M2 Report Section query (A12): Purchase cost by supplier across Colombo calendar days.
   * Aggregates intake batches in integer cents to avoid floating-point drift.
   */
  async getPurchaseCostReport(
    from: string,
    to: string,
  ): Promise<SupplierPurchaseCostsReportResponse> {
    if (from > to) {
      throw new BadRequestException('Start date must be on or before end date');
    }

    const startDate = colomboDayStart(from);
    const endDate = colomboDayEnd(to);

    const rows = await this.db
      .select({
        supplierId: suppliers.id,
        supplierCode: suppliers.code,
        supplierName: suppliers.name,
        isActive: suppliers.isActive,
        qtyReceived: batches.qtyReceived,
        purchasePrice: batches.purchasePrice,
        held: batches.held,
      })
      .from(batches)
      .innerJoin(suppliers, eq(batches.supplierId, suppliers.id))
      .where(and(gte(batches.receivedAt, startDate), lte(batches.receivedAt, endDate)));

    const grouped = new Map<
      string,
      {
        supplierId: string;
        supplierCode: string;
        supplierName: string;
        isActive: boolean;
        batchCount: number;
        heldBatchCount: number;
        totalUnitsReceived: number;
        totalCostCents: number;
      }
    >();

    let grandTotalBatches = 0;
    let grandTotalHeldBatches = 0;
    let grandTotalUnits = 0;
    let grandTotalCostCents = 0;

    for (const row of rows) {
      const batchCostCents = toCents(Number(row.purchasePrice)) * row.qtyReceived;
      const existing = grouped.get(row.supplierId) ?? {
        supplierId: row.supplierId,
        supplierCode: row.supplierCode,
        supplierName: row.supplierName,
        isActive: row.isActive,
        batchCount: 0,
        heldBatchCount: 0,
        totalUnitsReceived: 0,
        totalCostCents: 0,
      };

      existing.batchCount += 1;
      if (row.held) existing.heldBatchCount += 1;
      existing.totalUnitsReceived += row.qtyReceived;
      existing.totalCostCents += batchCostCents;
      grouped.set(row.supplierId, existing);

      grandTotalBatches += 1;
      if (row.held) grandTotalHeldBatches += 1;
      grandTotalUnits += row.qtyReceived;
      grandTotalCostCents += batchCostCents;
    }

    const reportRows: SupplierPurchaseCostRow[] = [...grouped.values()]
      .map((entry) => ({
        supplierId: entry.supplierId,
        supplierCode: entry.supplierCode,
        supplierName: entry.supplierName,
        isActive: entry.isActive,
        batchCount: entry.batchCount,
        heldBatchCount: entry.heldBatchCount,
        totalUnitsReceived: entry.totalUnitsReceived,
        totalPurchaseCost: fromCents(entry.totalCostCents),
        avgUnitCost:
          entry.totalUnitsReceived > 0
            ? fromCents(Math.round(entry.totalCostCents / entry.totalUnitsReceived))
            : 0,
      }))
      .sort(
        (a, b) =>
          b.totalPurchaseCost - a.totalPurchaseCost || a.supplierName.localeCompare(b.supplierName),
      );

    return {
      from,
      to,
      rows: reportRows,
      totalBatches: grandTotalBatches,
      totalHeldBatches: grandTotalHeldBatches,
      totalUnitsReceived: grandTotalUnits,
      totalPurchaseCost: fromCents(grandTotalCostCents),
    };
  }

  async remove(id: string): Promise<{ deleted: true; id: string }> {
    const [existing] = await this.db
      .select({ id: suppliers.id })
      .from(suppliers)
      .where(eq(suppliers.id, id))
      .limit(1);
    if (!existing) throw new NotFoundException('Supplier not found');

    const [linkedBatch] = await this.db
      .select({ id: batches.id })
      .from(batches)
      .where(eq(batches.supplierId, id))
      .limit(1);
    if (linkedBatch) {
      throw new ConflictException(
        'Cannot delete supplier with existing batches. Deactivate the supplier instead.',
      );
    }

    try {
      const deleted = await this.db
        .delete(suppliers)
        .where(eq(suppliers.id, id))
        .returning({ id: suppliers.id });
      if (deleted.length === 0) throw new NotFoundException('Supplier not found');
      return { deleted: true, id };
    } catch (error) {
      if (isForeignKeyViolation(error)) {
        throw new ConflictException(
          'Cannot delete supplier with existing batches. Deactivate the supplier instead.',
        );
      }
      throw error;
    }
  }
}
