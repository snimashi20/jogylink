# Module M7 — Returns, Partial Returns & Claims: Complete Implementation Plan

**Owner:** Janaka (M7)  
**Review Partner:** Isuri (M8 reviews M7; M7 reviews M6 — Sithmi)  
**Scope:** End-to-end vertical slice owning reverse logistics: POS return & partial-return capture with cryptographic photo integrity, pro-rata credit calculation, quarantine stock handoff, supplier claim grouping & trigger alerts, claim resolution & unrecovered loss accounting, shared/POS UI components (`C12`, `C14`, `C15`), dashboard widgets, report query, worker manual, and Phase 5 report section.

---

## 1. Business & Architectural Principles

1. **Problems Solved ([problem-map.md](problem-map.md)):**
   - **P9 (Product return difficulties):** Captures photo evidence with a capture-time SHA-256 digest and dual timestamps (`returned_at` on the van + authoritative `received_at` on the server), records pen-signature confirmation or refusal reason, groups quarantined returns per supplier, and raises claim alerts automatically by value or age.
   - **P7 (Product quality variance):** Links damaged/spoiled returns to specific products and (once M2 lands) batches and suppliers to build an auditable quality record.
2. **Two Distinct Money Figures (Wholesale Credit vs. Purchase Cost):**
   - **Shop Credit (`credit_amount`):** Recalculated on the server from **wholesale price** (or linked original sale line unit price) and posted as a negative `return` entry to M6's `credit_entry` ledger in the same transaction. If M6's ledger is not connected yet, the server refuses the return (`503`) so a shop credit is never silently skipped.
   - **Supplier Claim & Loss (`total_claimed_cost`, `loss_amount`):** Claimed from the producer/supplier at **batch purchase cost** (`unit_cost_snapshot`, falling back to `credit_amount` flagged with `is_cost_estimated = true` until M2's `batch` table lands).
3. **Quarantine by Location, Not Flag ([architecture.md](architecture.md)):**
   - Returned items enter `VAN-QUARANTINE` (sealed van crate) -> move to store `QUARANTINE` at end-of-route reconciliation -> exit quarantine (`DISPOSED` or returned to supplier) for **every** resolved claim outcome (`recovered`, `partial`, or `rejected`).
4. **Strict Module & POS Boundaries ([work-division.md](work-division.md)):**
   - `packages/ui` is web-only (`react-dom`, Radix, Tailwind). `C12 EmptyState` lives in `packages/ui`; native POS components `C14 PhotoCapture` and `C15 SignatureReminder` live in `apps/pos/src/components/`.
   - M7 POS code never touches `expo-sqlite` or `NetInfo` directly; all persistence and sync hooks go through M6's `PosRepository` via `PosReturnsProvider`.

---

## 2. Cross-Module Alignment Checklist

| Partner | Agreement Required | Status / Gate |
|---|---|---|
| **M6 (Sithmi)** | 1. Optional Drizzle `tx` parameter on `CreditService.recordReturn(entry, tx?)` so `return` + `credit_entry` commit atomically.<br>2. Extend `ReturnInput` / `returnEvent` (`v: 2`) with `reason`, `note`, `unitsPerPack`, `photoSha256`, `signatureReceived`, `signerName`, `signatureRefusedReason`, `saleUuid`, `saleLineNo`.<br>3. Add `PosRepository.getReturnsAwaitingPhoto()`, `markPhotoUploaded(uuid, url)`, and post-sync callback.<br>4. `/sync` server dispatcher calls `ReturnsService.handleReturnEvent(event, userId, tx)`. | Bind `RETURN_CREDIT_LEDGER` and `PosReturnsProvider` once M6 merges |
| **M1 (Nethmini)** | 1. Notice before merging `packages/shared/src/return.ts`.<br>2. Confirm `piece` wholesale price = per pack and `weight` wholesale price = per 1 kg (1,000 g).<br>3. Confirm owner values for `claim_value_trigger` (Rs 5,000) and `claim_age_trigger_days` (14 days). | Confirm before merging Branch 3 |
| **M5 (Pamithra)** | 1. `C15 SignatureReminder` supports blank initial signer name, refusal toggle, and auto-reset (`resetKey`).<br>2. Bind `RETURN_SALE_LINE_LOOKUP` once M5's `sale_line` table merges, and keep balance deductions solely in `credit_entry`. | Ready for M5 integration |
| **M2 & M4** | 1. `supplier_id` and `batch_id` have no FKs yet; unlinked returns surface in the Admin Claims waiting banner until M2 merges `supplier` & `batch`.<br>2. `quarantine_exited_at` tracks quarantine clearance temporarily until M4 merges the `stock` movement service. | Bind `RETURN_BATCH_LOOKUP` & `RETURN_QUARANTINE_STOCK` once M2 & M4 merge |

---

## 3. Branch-by-Branch Specification (Branches 1 -> 8)

```mermaid
flowchart TD
    Main["main"] --> B1["1. janaka/m7-empty-state"]
    Main --> B2["2. janaka/m7-pos-components"]
    Main --> B3["3. janaka/m7-return-contract"]
    B3 --> B4["4. janaka/m7-return-tables"]
    B4 --> B5["5. janaka/m7-returns-api"]
    B2 --> B6["6. janaka/m7-pos-returns"]
    B3 --> B6
    B1 --> B7["7. janaka/m7-admin-returns"]
    B5 --> B7
    B7 --> B8["8. janaka/m7-worker-manual"]
```

1. **`janaka/m7-empty-state`:** Shared web component `C12 EmptyState` in [empty-state.tsx](../packages/ui/src/empty-state.tsx) + tests in [empty-state.test.tsx](../packages/ui/test/empty-state.test.tsx).
2. **`janaka/m7-pos-components`:** POS React Native components [PhotoCapture.tsx](../apps/pos/src/components/PhotoCapture.tsx) (`C14`, controlled `value` sync + pure TypeScript RFC 6234 binary SHA-256 via `PhotoCaptureAdapter`), [SignatureReminder.tsx](../apps/pos/src/components/SignatureReminder.tsx) (`C15`, blank initial signer name + `resetKey` auto-reset), [EmptyState.tsx](../apps/pos/src/components/EmptyState.tsx), and Node-tested state controllers.
3. **`janaka/m7-return-contract`:** Frozen Zod schemas, `BooleanQueryParamSchema`, pure integer half-up `calculateReturnCreditCents` & `calculateClaimLineCost`, and cents-based `evaluateClaimTrigger` in [return.ts](../packages/shared/src/return.ts).
4. **`janaka/m7-return-tables`:** Singular PostgreSQL tables `return` and `supplier_claim` in [return.ts](../packages/db/src/schema/return.ts) (`numeric(12,2)` rupees, pen-signature invariants, partial-pack invariants, claim outcome invariants) + Drizzle migration + `PGlite` tests.
5. **`janaka/m7-returns-api`:** NestJS `ReturnsModule` in [returns.service.ts](../apps/api/src/returns/returns.service.ts), [claims.service.ts](../apps/api/src/returns/claims.service.ts), and [cloudinary.service.ts](../apps/api/src/returns/cloudinary.service.ts) enforcing mandatory ledger wiring (`503` if unwired), server-side credit recalculation, `overwrite=false` signed Cloudinary uploads, server-side binary SHA-256 verification, unlinked M2 return counts, and race-safe claim creation/resolution.
6. **`janaka/m7-pos-returns`:** [AddReturnScreen.tsx](../apps/pos/src/screens/AddReturnScreen.tsx), [PartialReturnScreen.tsx](../apps/pos/src/screens/PartialReturnScreen.tsx) (clears photo on product switch, never guesses pack size), Expo Router routes (`/returns/add`, `/returns/partial`) backed by `PosReturnsProvider`, and `ReturnPhotoSyncWorker`.
7. **`janaka/m7-admin-returns`:** Admin `A10 Returns` (server-side filtering & pagination, signature status, verified photo modal), `Supplier Claims` (M2 waiting banner, trigger badges, outcome resolution modal with live net loss), Dashboard widgets (`returns-awaiting-claim`, `quarantine-value`), and Report section (`unrecovered-claims`).
8. **`janaka/m7-worker-manual`:** [worker-pos-manual.md](worker-pos-manual.md), [m7-reverse-logistics-notes.md](m7-reverse-logistics-notes.md), and this plan document.
