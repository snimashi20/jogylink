# M7 report notes: reverse logistics and claims (Phase 5)

Reference material for Module M7 in the Phase 5 report compilation.

## Problems addressed

- **P9 — Product return difficulties:** Previously, returns were held until a supplier visit was
  worthwhile; by then physical evidence had degraded and suppliers rejected claims. M7 captures a
  compressed photo hashed with SHA-256 at the shop, dual timestamps (`returned_at` and
  `received_at`), the return reason, and the shopkeeper's pen-signature status (`signer_name` or
  `signature_refused_reason`).
- **P7 — Product quality variance:** Returns record product, reason, and (once M2's batch and
  supplier tables are connected) batch and supplier identifiers so recurring quality complaints can
  be traced per producer.

## End-to-end return & claim lifecycle

1. **Offline capture in the van:** On `/returns/add` or `/returns/partial`, the worker selects the
   product, enters the whole packs, loose pieces (with explicit `unitsPerPack` from the wrapper),
   or grams, captures a photo, and records who signed the slip (or why they refused). A UUID is
   generated on the device and passed to M6's `PosRepository.saveReturn`.
2. **Server verification & atomic ledger credit:** When `/sync` (or `POST /api/returns`) delivers
   the event:
   - If M6's `RETURN_CREDIT_LEDGER` port is not wired yet, the server refuses the request with
     `503 Service Unavailable` **before** writing anything, guaranteeing a return is never stored
     without crediting the shop.
   - The server recalculates `creditCents` from `product.wholesalePrice` (or the linked original
     sale line via `RETURN_SALE_LINE_LOOKUP`) using `@jogylink/shared`'s
     `calculateReturnCreditCents` and rejects any mismatched client figure with `400 Bad Request`.
   - Inside one PostgreSQL transaction, the server inserts `return` (`ON CONFLICT (id) DO NOTHING`)
     and, when newly inserted, posts the negative `return` entry to M6's `credit_entry` ledger.
3. ** Tamper-checked photo upload:** After `/sync` confirms the return UUID, the photo sync worker
   requests a scoped Cloudinary signature (`overwrite=false`), uploads the compressed JPEG bytes,
   and calls `POST /api/returns/:id/photo`. The server downloads those bytes from the configured
   Cloudinary folder, computes SHA-256 on the server, and attaches `photo_url` only if the digest
   matches `photo_sha256`.
4. **Supplier claim grouping & triggers:** Admin `/returns/claims` groups unlinked/ungrouped
   returns:
   - Returns with a `supplier_id` are grouped per supplier and checked against
     `claim_value_trigger` and `claim_age_trigger_days` from `SettingsService`.
   - Returns captured before M2's `batch`/`supplier` lookup is connected are surfaced in a visible
     **Waiting for supplier data (M2)** banner with their count and value rather than hidden.
5. **Outcome tracking & quarantine clearance:** After telephoning the supplier, the owner resolves
   the claim as `recovered`, `partial`, or `rejected`. PostgreSQL `CHECK` constraints enforce
   `loss_amount = total_claimed_cost - recovered_amount`, and every outcome clears the linked
   returns out of quarantine.

## Key engineering choices

| Choice | Why it matters |
|---|---|
| Pure integer half-up rounding (`divRoundHalfUp`) | Matches `pricing.ts` with zero floating-point division so POS and server figures agree to the cent. |
| Server-side credit recalculation + mandatory ledger guard | Never trusts a client-supplied rupee/cent figure and never stores an uncredited return. |
| Pure TypeScript RFC 6234 SHA-256 + `overwrite=false` signed Cloudinary upload | Identical binary digest in Hermes (React Native) and Node without native module drift; verified byte-for-byte on the server and locked against overwrite. |
| Dual timestamps (`returned_at` vs `received_at`) | Device clocks can drift offline; storing both preserves field sequence and server audit time. |
| Wholesale credit vs purchase-cost claim value | Shops are credited at wholesale price, whereas suppliers owe batch purchase cost (falling back to a flagged estimate until M2 batch costs exist). |

## Remaining cross-module connections & limits of technology

- **Cross-module wiring still pending on `main`:** Binding `RETURN_CREDIT_LEDGER` to M6's
  `CreditService` (with transaction support) and `/sync` controller, binding `RETURN_BATCH_LOOKUP`
  to M2's `batch`/`supplier` tables (plus backfilling `supplier_id` on any earlier returns),
  binding `RETURN_QUARANTINE_STOCK` to M4's `stock` table, and mounting `PosReturnsProvider` with
  M6's SQLite repository and native camera adapter in `apps/pos`.
- **What technology cannot fix:** Software cannot force a supplier to accept a claim, shorten
  travel to rural producers, or prove how a shop stored sweets before returning them; it can only
  provide clear, tamper-evident records for the owner's phone negotiation.
