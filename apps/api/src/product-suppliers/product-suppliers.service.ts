import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, count, desc, eq, ne } from 'drizzle-orm';
import { productSuppliers, products, suppliers } from '@jogylink/db';
import {
  fromCents,
  toCents,
  type CreateProductSupplier,
  type ProductSupplierListQuery,
  type ProductSupplierListResponse,
  type ProductSupplierResponse,
  type UpdateProductSupplier,
} from '@jogylink/shared';
import { isUniqueViolation } from '../common/db-errors';
import { DB, type Db } from '../db/db.module';

function moneyString(amount: number): string {
  return (toCents(amount) / 100).toFixed(2);
}

function uniqueConstraintName(err: unknown): string {
  let current: unknown = err;
  for (let depth = 0; depth < 4 && typeof current === 'object' && current !== null; depth++) {
    const e = current as { constraint?: unknown; message?: unknown; cause?: unknown };
    if (typeof e.constraint === 'string') return e.constraint;
    current = e.cause;
  }
  return '';
}

interface JoinedRow {
  link: typeof productSuppliers.$inferSelect;
  productName: string;
  sku: string;
  supplierName: string;
  supplierCode: string;
  supplierActive: boolean;
  qualityRating: number | null;
}

function toResponse(row: JoinedRow): ProductSupplierResponse {
  return {
    id: row.link.id,
    productId: row.link.productId,
    productName: row.productName,
    sku: row.sku,
    supplierId: row.link.supplierId,
    supplierName: row.supplierName,
    supplierCode: row.supplierCode,
    supplierActive: row.supplierActive,
    qualityRating: row.qualityRating,
    agreedPrice: fromCents(toCents(Number(row.link.agreedPrice))),
    leadTimeDays: row.link.leadTimeDays,
    moq: row.link.moq,
    isPreferred: row.link.isPreferred,
    createdAt: row.link.createdAt,
    updatedAt: row.link.updatedAt,
  };
}

@Injectable()
export class ProductSuppliersService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async list(query: ProductSupplierListQuery): Promise<ProductSupplierListResponse> {
    const filters = [];
    if (query.productId !== undefined)
      filters.push(eq(productSuppliers.productId, query.productId));
    if (query.supplierId !== undefined) {
      filters.push(eq(productSuppliers.supplierId, query.supplierId));
    }
    if (query.isPreferred !== undefined) {
      filters.push(eq(productSuppliers.isPreferred, query.isPreferred));
    }

    const where = filters.length > 0 ? and(...filters) : undefined;
    const offset = (query.page - 1) * query.pageSize;

    const [rows, [totalRow]] = await Promise.all([
      this.db
        .select({
          link: productSuppliers,
          productName: products.name,
          sku: products.sku,
          supplierName: suppliers.name,
          supplierCode: suppliers.code,
          supplierActive: suppliers.isActive,
          qualityRating: suppliers.qualityRating,
        })
        .from(productSuppliers)
        .innerJoin(products, eq(productSuppliers.productId, products.id))
        .innerJoin(suppliers, eq(productSuppliers.supplierId, suppliers.id))
        .where(where)
        .orderBy(
          asc(products.name),
          desc(productSuppliers.isPreferred),
          asc(suppliers.name),
          asc(productSuppliers.id),
        )
        .limit(query.pageSize)
        .offset(offset),
      this.db.select({ total: count() }).from(productSuppliers).where(where),
    ]);

    return {
      items: rows.map(toResponse),
      page: query.page,
      pageSize: query.pageSize,
      total: totalRow?.total ?? 0,
    };
  }

  async get(id: string): Promise<ProductSupplierResponse> {
    const [row] = await this.db
      .select({
        link: productSuppliers,
        productName: products.name,
        sku: products.sku,
        supplierName: suppliers.name,
        supplierCode: suppliers.code,
        supplierActive: suppliers.isActive,
        qualityRating: suppliers.qualityRating,
      })
      .from(productSuppliers)
      .innerJoin(products, eq(productSuppliers.productId, products.id))
      .innerJoin(suppliers, eq(productSuppliers.supplierId, suppliers.id))
      .where(eq(productSuppliers.id, id))
      .limit(1);

    if (!row) throw new NotFoundException('Product-supplier link not found');
    return toResponse(row);
  }

  async create(input: CreateProductSupplier): Promise<ProductSupplierResponse> {
    const now = new Date();
    let createdId: string;

    try {
      createdId = await this.db.transaction(async (tx) => {
        const [product] = await tx
          .select({ id: products.id, active: products.active })
          .from(products)
          .where(eq(products.id, input.productId))
          .limit(1);
        if (!product) throw new NotFoundException('Product not found');
        if (!product.active) {
          throw new ConflictException('Product is inactive and cannot be linked to a supplier');
        }

        const [supplier] = await tx
          .select({
            id: suppliers.id,
            isActive: suppliers.isActive,
            leadTimeDays: suppliers.leadTimeDays,
          })
          .from(suppliers)
          .where(eq(suppliers.id, input.supplierId))
          .limit(1);
        if (!supplier) throw new NotFoundException('Supplier not found');
        if (!supplier.isActive) {
          throw new ConflictException('Supplier is inactive and cannot be linked to a product');
        }

        if (input.isPreferred) {
          await tx
            .update(productSuppliers)
            .set({ isPreferred: false, updatedAt: now })
            .where(
              and(
                eq(productSuppliers.productId, input.productId),
                eq(productSuppliers.isPreferred, true),
              ),
            );
        }

        const [inserted] = await tx
          .insert(productSuppliers)
          .values({
            productId: input.productId,
            supplierId: input.supplierId,
            agreedPrice: moneyString(input.agreedPrice),
            leadTimeDays: input.leadTimeDays ?? supplier.leadTimeDays,
            moq: input.moq ?? null,
            isPreferred: input.isPreferred,
          })
          .returning({ id: productSuppliers.id });

        return inserted!.id;
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        const constraint = uniqueConstraintName(error);
        if (constraint === 'product_supplier_preferred_unique') {
          throw new ConflictException(
            'Another supplier was concurrently marked as preferred for this product',
          );
        }
        throw new ConflictException('This supplier is already linked to this product');
      }
      throw error;
    }

    return this.get(createdId);
  }

  async update(id: string, input: UpdateProductSupplier): Promise<ProductSupplierResponse> {
    const now = new Date();

    try {
      await this.db.transaction(async (tx) => {
        const [existing] = await tx
          .select({ id: productSuppliers.id, productId: productSuppliers.productId })
          .from(productSuppliers)
          .where(eq(productSuppliers.id, id))
          .limit(1);
        if (!existing) throw new NotFoundException('Product-supplier link not found');

        if (input.isPreferred === true) {
          await tx
            .update(productSuppliers)
            .set({ isPreferred: false, updatedAt: now })
            .where(
              and(
                eq(productSuppliers.productId, existing.productId),
                eq(productSuppliers.isPreferred, true),
                ne(productSuppliers.id, id),
              ),
            );
        }

        const values: Partial<typeof productSuppliers.$inferInsert> = {
          updatedAt: now,
        };
        if (input.agreedPrice !== undefined) values.agreedPrice = moneyString(input.agreedPrice);
        if (input.leadTimeDays !== undefined) values.leadTimeDays = input.leadTimeDays;
        if (input.moq !== undefined) values.moq = input.moq;
        if (input.isPreferred !== undefined) values.isPreferred = input.isPreferred;

        await tx.update(productSuppliers).set(values).where(eq(productSuppliers.id, id));
      });
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      if (isUniqueViolation(error)) {
        throw new ConflictException(
          'Another supplier was concurrently marked as preferred for this product',
        );
      }
      throw error;
    }

    return this.get(id);
  }

  async remove(id: string): Promise<{ deleted: true; id: string }> {
    const deleted = await this.db
      .delete(productSuppliers)
      .where(eq(productSuppliers.id, id))
      .returning({ id: productSuppliers.id });
    if (deleted.length === 0) throw new NotFoundException('Product-supplier link not found');
    return { deleted: true, id };
  }
}
