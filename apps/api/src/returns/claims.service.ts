import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { and, desc, eq, gte, inArray, isNotNull, isNull, lte, ne, sql } from 'drizzle-orm';
import { productSuppliers, returns, supplierClaims, suppliers } from '@jogylink/db';
import {
  evaluateClaimTrigger,
  fromCents,
  toCents,
  type CreateSupplierClaim,
  type ResolveSupplierClaim,
  type SupplierClaimGroup,
  type SupplierClaimGroupsOverview,
  type SupplierClaimResponse,
} from '@jogylink/shared';
import { DB, type Db } from '../db/db.module';
import { SettingsService } from '../settings/settings.service';
import {
  RETURN_BATCH_LOOKUP,
  RETURN_QUARANTINE_STOCK,
  type ReturnBatchLookupPort,
  type ReturnQuarantineStockPort,
} from './returns.ports';

export interface UnrecoveredClaimLossRow {
  supplierId: string;
  supplierName: string;
  resolvedClaimsCount: number;
  totalClaimedCost: number;
  totalRecovered: number;
  totalLoss: number;
  hasEstimatedCosts: boolean;
}

export interface UnrecoveredClaimsReport {
  rows: UnrecoveredClaimLossRow[];
  totalClaimedCost: number;
  totalRecovered: number;
  totalLoss: number;
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;

function centsToDecimal(cents: number): string {
  return (cents / 100).toFixed(2);
}

@Injectable()
export class ClaimsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Optional() @Inject(RETURN_BATCH_LOOKUP) private readonly batchLookup?: ReturnBatchLookupPort,
    @Optional()
    @Inject(RETURN_QUARANTINE_STOCK)
    private readonly quarantineStock?: ReturnQuarantineStockPort,
  ) {}

  /**
   * Groups ungrouped returns (`claim_id IS NULL`) per supplier, evaluates trigger thresholds, and
   * counts unlinked returns (`supplier_id IS NULL`) waiting on M2's supplier/batch data.
   */
  async getClaimGroups(now = new Date()): Promise<SupplierClaimGroupsOverview> {
    const valueTriggerRupees = await this.settings.get('claim_value_trigger');
    const ageTriggerDays = await this.settings.get('claim_age_trigger_days');
    const valueTriggerCents = toCents(valueTriggerRupees);

    const rows = await this.db
      .select()
      .from(returns)
      .where(isNull(returns.claimId))
      .orderBy(returns.returnedAt);

    let unlinkedReturnCount = 0;
    let unlinkedClaimCostCents = 0;

    const grouped = new Map<
      string,
      {
        returnIds: string[];
        totalCostCents: number;
        isCostEstimated: boolean;
        oldestReturnAt: Date;
      }
    >();

    for (const row of rows) {
      const lineCostCents = toCents(Number(row.unitCostSnapshot ?? row.creditAmount));
      const estimated = row.unitCostSnapshot == null;

      if (!row.supplierId) {
        unlinkedReturnCount += 1;
        unlinkedClaimCostCents += lineCostCents;
        continue;
      }

      const supplierId = row.supplierId;
      const existing = grouped.get(supplierId);
      if (!existing) {
        grouped.set(supplierId, {
          returnIds: [row.id],
          totalCostCents: lineCostCents,
          isCostEstimated: estimated,
          oldestReturnAt: row.returnedAt,
        });
      } else {
        existing.returnIds.push(row.id);
        existing.totalCostCents += lineCostCents;
        existing.isCostEstimated = existing.isCostEstimated || estimated;
        if (row.returnedAt < existing.oldestReturnAt) {
          existing.oldestReturnAt = row.returnedAt;
        }
      }
    }

    const supplierNames = this.batchLookup?.resolveSupplierNames
      ? await this.batchLookup.resolveSupplierNames(Array.from(grouped.keys()))
      : new Map<string, string>();

    const result: SupplierClaimGroup[] = [];
    for (const [supplierId, group] of grouped.entries()) {
      const ageMs = Math.max(0, now.getTime() - group.oldestReturnAt.getTime());
      const oldestReturnDays = Math.floor(ageMs / MS_PER_DAY);
      const evaluation = evaluateClaimTrigger({
        totalClaimCostCents: group.totalCostCents,
        oldestReturnDays,
        valueTriggerCents,
        ageTriggerDays,
      });

      result.push({
        supplierId,
        supplierName: supplierNames.get(supplierId) ?? 'Supplier name pending (M2)',
        returnCount: group.returnIds.length,
        totalClaimCost: fromCents(group.totalCostCents),
        isCostEstimated: group.isCostEstimated,
        oldestReturnAt: group.oldestReturnAt,
        oldestReturnDays,
        triggered: evaluation.triggered,
        triggerReasons: evaluation.reasons,
        returnIds: group.returnIds,
      });
    }

    result.sort((a, b) => {
      if (a.triggered !== b.triggered) return a.triggered ? -1 : 1;
      return b.totalClaimCost - a.totalClaimCost;
    });

    return {
      groups: result,
      unlinkedReturnCount,
      unlinkedClaimCost: fromCents(unlinkedClaimCostCents),
    };
  }

  /**
   * Atomically creates a supplier claim and locks the selected returns (`WHERE claim_id IS NULL`)
   * so concurrent requests can never place the same return onto two claims.
   */
  async createClaim(dto: CreateSupplierClaim, ownerId: string): Promise<SupplierClaimResponse> {
    const created = await this.db.transaction(async (tx) => {
      const selected = await tx
        .select({
          id: returns.id,
          supplierId: returns.supplierId,
          claimId: returns.claimId,
          creditAmount: returns.creditAmount,
          unitCostSnapshot: returns.unitCostSnapshot,
        })
        .from(returns)
        .where(
          and(
            inArray(returns.id, dto.returnIds),
            eq(returns.supplierId, dto.supplierId),
            isNull(returns.claimId),
          ),
        );

      if (selected.length !== dto.returnIds.length) {
        throw new ConflictException(
          'One or more selected returns do not exist, belong to another supplier, or are already on a claim',
        );
      }

      let totalCostCents = 0;
      let isCostEstimated = false;
      for (const row of selected) {
        totalCostCents += toCents(Number(row.unitCostSnapshot ?? row.creditAmount));
        if (row.unitCostSnapshot == null) isCostEstimated = true;
      }

      const [claim] = await tx
        .insert(supplierClaims)
        .values({
          supplierId: dto.supplierId,
          status: 'claimed',
          totalClaimedCost: centsToDecimal(totalCostCents),
          isCostEstimated,
          triggerReason: dto.triggerReason,
          outcomeNote: dto.note?.trim() ? dto.note.trim() : null,
          createdBy: ownerId,
        })
        .returning();

      const updatedReturns = await tx
        .update(returns)
        .set({ claimId: claim!.id })
        .where(and(inArray(returns.id, dto.returnIds), isNull(returns.claimId)))
        .returning({ id: returns.id });

      if (updatedReturns.length !== dto.returnIds.length) {
        throw new ConflictException('Concurrent claim update detected; please retry');
      }

      return { claim: claim!, count: updatedReturns.length };
    });

    const names = this.batchLookup?.resolveSupplierNames
      ? await this.batchLookup.resolveSupplierNames([created.claim.supplierId])
      : new Map<string, string>();
    return this.toClaimResponse(
      created.claim,
      created.count,
      names.get(created.claim.supplierId) ?? null,
    );
  }

  /**
   * Records the owner's result for one return: claimed in full, not claimed, or only part claimed.
   * A return that shares an open claim with others is split off first, so the rest of that claim
   * stays open.
   */
  async recordReturnOutcome(
    returnId: string,
    dto: ResolveSupplierClaim,
    ownerId: string,
  ): Promise<SupplierClaimResponse> {
    const prepared = await this.db.transaction(async (tx) => {
      const [row] = await tx.select().from(returns).where(eq(returns.id, returnId)).limit(1);
      if (!row) throw new NotFoundException(`Return ${returnId} was not found`);

      let supplierId = row.supplierId;
      if (!supplierId) {
        const [link] = await tx
          .select({ supplierId: productSuppliers.supplierId })
          .from(productSuppliers)
          .where(eq(productSuppliers.productId, row.productId))
          .orderBy(desc(productSuppliers.isPreferred))
          .limit(1);
        if (link) {
          supplierId = link.supplierId;
        } else {
          await tx
            .insert(suppliers)
            .values({
              code: 'UNASSIGNED',
              name: 'No supplier on file',
              deliveryMethod: 'doorstep',
              leadTimeDays: 0,
              isActive: false,
            })
            .onConflictDoNothing({ target: suppliers.code });
          const [unassigned] = await tx
            .select({ id: suppliers.id })
            .from(suppliers)
            .where(eq(suppliers.code, 'UNASSIGNED'))
            .limit(1);
          if (!unassigned) {
            throw new BadRequestException(
              'This product has no supplier, so the claim result cannot be saved.',
            );
          }
          supplierId = unassigned.id;
        }
        await tx.update(returns).set({ supplierId }).where(eq(returns.id, returnId));
      }

      if (row.claimId) {
        const [claim] = await tx
          .select()
          .from(supplierClaims)
          .where(eq(supplierClaims.id, row.claimId))
          .limit(1);
        if (!claim) throw new NotFoundException(`Supplier claim ${row.claimId} was not found`);

        const siblings = await tx
          .select({
            id: returns.id,
            unitCostSnapshot: returns.unitCostSnapshot,
            creditAmount: returns.creditAmount,
          })
          .from(returns)
          .where(eq(returns.claimId, claim.id));

        if (siblings.length === 1 && claim.status === 'claimed') {
          return { claimId: claim.id, alreadyResolved: false };
        }
        if (siblings.length === 1) {
          return { claimId: claim.id, alreadyResolved: true };
        }
        if (claim.status !== 'claimed') {
          throw new ConflictException(
            'This return shares a closed claim with other returns. Close those from Supplier claims.',
          );
        }

        let remainingCents = 0;
        let remainingEstimated = false;
        for (const sibling of siblings) {
          if (sibling.id === returnId) continue;
          remainingCents += toCents(Number(sibling.unitCostSnapshot ?? sibling.creditAmount));
          if (sibling.unitCostSnapshot == null) remainingEstimated = true;
        }
        await tx
          .update(supplierClaims)
          .set({
            totalClaimedCost: centsToDecimal(remainingCents),
            isCostEstimated: remainingEstimated,
          })
          .where(and(eq(supplierClaims.id, claim.id), eq(supplierClaims.status, 'claimed')));
        await tx.update(returns).set({ claimId: null }).where(eq(returns.id, returnId));
      }

      const costCents = toCents(Number(row.unitCostSnapshot ?? row.creditAmount));
      const [claim] = await tx
        .insert(supplierClaims)
        .values({
          supplierId,
          status: 'claimed',
          totalClaimedCost: centsToDecimal(costCents),
          isCostEstimated: row.unitCostSnapshot == null,
          triggerReason: 'manual',
          createdBy: ownerId,
        })
        .returning();

      const attached = await tx
        .update(returns)
        .set({ claimId: claim!.id })
        .where(and(eq(returns.id, returnId), isNull(returns.claimId)))
        .returning({ id: returns.id });
      if (attached.length !== 1) {
        throw new ConflictException('This return was updated at the same time. Refresh and try again.');
      }
      return { claimId: claim!.id, alreadyResolved: false };
    });

    if (prepared.alreadyResolved) return this.replaceResolvedOutcome(prepared.claimId, dto);
    if (this.quarantineStock) {
      await this.db.transaction(async (tx) => {
        await this.quarantineStock!.moveReturnsToQuarantine([returnId], tx);
      });
    }
    return this.resolveClaim(prepared.claimId, dto);
  }

  /**
   * Resolves an open claim after the owner speaks with the supplier, records any unrecovered loss,
   * and clears all linked returns out of quarantine regardless of outcome.
   */
  async resolveClaim(claimId: string, dto: ResolveSupplierClaim): Promise<SupplierClaimResponse> {
    const resolved = await this.db.transaction(async (tx) => {
      const [claim] = await tx
        .select()
        .from(supplierClaims)
        .where(eq(supplierClaims.id, claimId))
        .limit(1);

      if (!claim) throw new NotFoundException(`Supplier claim ${claimId} was not found`);
      if (claim.status !== 'claimed') {
        throw new ConflictException(`Supplier claim ${claimId} has already been resolved`);
      }

      const totalCents = toCents(Number(claim.totalClaimedCost));
      const recoveredCents = toCents(dto.recoveredAmount);

      if (dto.status === 'recovered' && recoveredCents !== totalCents) {
        throw new BadRequestException(
          `A fully recovered claim must recover the full claimed cost (${claim.totalClaimedCost})`,
        );
      }
      if (dto.status === 'rejected' && recoveredCents !== 0) {
        throw new BadRequestException('A rejected claim must have a recovered amount of 0');
      }
      if (dto.status === 'partial' && (recoveredCents <= 0 || recoveredCents >= totalCents)) {
        throw new BadRequestException(
          `A partial recovery must be greater than 0 and less than ${claim.totalClaimedCost}`,
        );
      }

      const lossCents = totalCents - recoveredCents;
      const now = new Date();

      const [updatedClaim] = await tx
        .update(supplierClaims)
        .set({
          status: dto.status,
          recoveredAmount: centsToDecimal(recoveredCents),
          lossAmount: centsToDecimal(lossCents),
          outcomeNote: dto.outcomeNote.trim(),
          resolvedAt: now,
        })
        .where(and(eq(supplierClaims.id, claimId), eq(supplierClaims.status, 'claimed')))
        .returning();

      if (!updatedClaim) {
        throw new ConflictException(`Supplier claim ${claimId} was resolved concurrently`);
      }

      const exitedRows = await tx
        .update(returns)
        .set({ quarantineExitedAt: now })
        .where(eq(returns.claimId, claimId))
        .returning({ id: returns.id });

      if (this.quarantineStock && exitedRows.length > 0) {
        await this.quarantineStock.exitQuarantineOnClaimResolution(
          {
            claimId,
            returnIds: exitedRows.map((r) => r.id),
            outcome: dto.status,
          },
          tx,
        );
      }

      return { claim: updatedClaim, count: exitedRows.length };
    });

    const names = this.batchLookup?.resolveSupplierNames
      ? await this.batchLookup.resolveSupplierNames([resolved.claim.supplierId])
      : new Map<string, string>();
    return this.toClaimResponse(
      resolved.claim,
      resolved.count,
      names.get(resolved.claim.supplierId) ?? null,
    );
  }

  async listClaims(): Promise<SupplierClaimResponse[]> {
    const claims = await this.db
      .select()
      .from(supplierClaims)
      .orderBy(desc(supplierClaims.claimedAt));

    if (claims.length === 0) return [];

    const counts = await this.db
      .select({
        claimId: returns.claimId,
        count: sql<number>`count(*)::int`,
      })
      .from(returns)
      .where(isNotNull(returns.claimId))
      .groupBy(returns.claimId);

    const supplierNames = this.batchLookup?.resolveSupplierNames
      ? await this.batchLookup.resolveSupplierNames(
          Array.from(new Set(claims.map((c) => c.supplierId))),
        )
      : new Map<string, string>();

    const countByClaim = new Map(counts.map((c) => [c.claimId!, c.count]));
    return claims.map((claim) =>
      this.toClaimResponse(
        claim,
        countByClaim.get(claim.id) ?? 1,
        supplierNames.get(claim.supplierId) ?? null,
      ),
    );
  }

  /** Report A12 (`unrecovered-claims`): resolved supplier claims and net loss within a date range. */
  async getUnrecoveredLossReport(from?: Date, to?: Date): Promise<UnrecoveredClaimsReport> {
    const filters = [
      ne(supplierClaims.status, 'claimed'),
      from ? gte(supplierClaims.resolvedAt, from) : undefined,
      to ? lte(supplierClaims.resolvedAt, to) : undefined,
    ].filter((f): f is NonNullable<typeof f> => f !== undefined);

    const rows = await this.db
      .select()
      .from(supplierClaims)
      .where(and(...filters));

    const bySupplier = new Map<
      string,
      {
        resolvedClaimsCount: number;
        claimedCents: number;
        recoveredCents: number;
        lossCents: number;
        hasEstimatedCosts: boolean;
      }
    >();

    let grandClaimedCents = 0;
    let grandRecoveredCents = 0;
    let grandLossCents = 0;

    for (const row of rows) {
      const claimedCents = toCents(Number(row.totalClaimedCost));
      const recoveredCents = toCents(Number(row.recoveredAmount));
      const lossCents = toCents(Number(row.lossAmount));

      grandClaimedCents += claimedCents;
      grandRecoveredCents += recoveredCents;
      grandLossCents += lossCents;

      const cur = bySupplier.get(row.supplierId);
      if (!cur) {
        bySupplier.set(row.supplierId, {
          resolvedClaimsCount: 1,
          claimedCents,
          recoveredCents,
          lossCents,
          hasEstimatedCosts: row.isCostEstimated,
        });
      } else {
        cur.resolvedClaimsCount += 1;
        cur.claimedCents += claimedCents;
        cur.recoveredCents += recoveredCents;
        cur.lossCents += lossCents;
        cur.hasEstimatedCosts = cur.hasEstimatedCosts || row.isCostEstimated;
      }
    }

    const supplierNames = this.batchLookup?.resolveSupplierNames
      ? await this.batchLookup.resolveSupplierNames(Array.from(bySupplier.keys()))
      : new Map<string, string>();

    const reportRows: UnrecoveredClaimLossRow[] = Array.from(bySupplier.entries())
      .map(([supplierId, s]) => ({
        supplierId,
        supplierName: supplierNames.get(supplierId) ?? 'Supplier name pending (M2)',
        resolvedClaimsCount: s.resolvedClaimsCount,
        totalClaimedCost: fromCents(s.claimedCents),
        totalRecovered: fromCents(s.recoveredCents),
        totalLoss: fromCents(s.lossCents),
        hasEstimatedCosts: s.hasEstimatedCosts,
      }))
      .sort((a, b) => b.totalLoss - a.totalLoss);

    return {
      rows: reportRows,
      totalClaimedCost: fromCents(grandClaimedCents),
      totalRecovered: fromCents(grandRecoveredCents),
      totalLoss: fromCents(grandLossCents),
    };
  }

  /** Changes the result on a claim that is already closed and holds only this return. */
  private async replaceResolvedOutcome(
    claimId: string,
    dto: ResolveSupplierClaim,
  ): Promise<SupplierClaimResponse> {
    const [claim] = await this.db
      .select()
      .from(supplierClaims)
      .where(eq(supplierClaims.id, claimId))
      .limit(1);
    if (!claim) throw new NotFoundException(`Supplier claim ${claimId} was not found`);

    const totalCents = toCents(Number(claim.totalClaimedCost));
    const recoveredCents = toCents(dto.recoveredAmount);
    if (dto.status === 'recovered' && recoveredCents !== totalCents) {
      throw new BadRequestException(
        `A fully recovered claim must recover the full claimed cost (${claim.totalClaimedCost})`,
      );
    }
    if (dto.status === 'rejected' && recoveredCents !== 0) {
      throw new BadRequestException('A rejected claim must have a recovered amount of 0');
    }
    if (dto.status === 'partial' && (recoveredCents <= 0 || recoveredCents >= totalCents)) {
      throw new BadRequestException(
        `A partial recovery must be greater than 0 and less than ${claim.totalClaimedCost}`,
      );
    }

    const [updated] = await this.db
      .update(supplierClaims)
      .set({
        status: dto.status,
        recoveredAmount: centsToDecimal(recoveredCents),
        lossAmount: centsToDecimal(totalCents - recoveredCents),
        outcomeNote: dto.outcomeNote.trim(),
        resolvedAt: claim.resolvedAt ?? new Date(),
      })
      .where(eq(supplierClaims.id, claimId))
      .returning();
    if (!updated) throw new NotFoundException(`Supplier claim ${claimId} was not found`);

    const names = this.batchLookup?.resolveSupplierNames
      ? await this.batchLookup.resolveSupplierNames([updated.supplierId])
      : new Map<string, string>();
    return this.toClaimResponse(updated, 1, names.get(updated.supplierId) ?? null);
  }

  private toClaimResponse(
    claim: typeof supplierClaims.$inferSelect,
    returnCount: number,
    supplierName: string | null = null,
  ): SupplierClaimResponse {
    return {
      id: claim.id,
      supplierId: claim.supplierId,
      supplierName: supplierName ?? 'Supplier name pending (M2)',
      status: claim.status,
      totalClaimedCost: Number(claim.totalClaimedCost),
      isCostEstimated: claim.isCostEstimated,
      recoveredAmount: Number(claim.recoveredAmount),
      lossAmount: Number(claim.lossAmount),
      triggerReason: claim.triggerReason,
      outcomeNote: claim.outcomeNote,
      claimedAt: claim.claimedAt,
      resolvedAt: claim.resolvedAt,
      returnCount,
    };
  }
}
