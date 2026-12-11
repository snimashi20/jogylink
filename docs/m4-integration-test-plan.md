# M4 integration test plan

**Owner:** M4
**Purpose:** Verify that shop, route, stock, lorry-loading and reconciliation workflows work together and preserve an accurate stock record.
**Status:** In progress. M4-01 through M4-07, M4-11 and M4-13 pass in the API integration suite. Lorry loading, route reconciliation and route performance reporting remain pending until their features and dependencies exist.

## Scope and boundaries

This plan covers M4-owned behavior and the points where it connects to other modules. It does not assign M4 responsibility for POS persistence or offline sync; POS workflows use the repository interface supplied by M6. Sales events and purchase history come from the modules that own those records.

Stock must use the five locations defined in [architecture.md](architecture.md#five-stock-locations): `STORE`, `LORRY`, `LORRY-QUARANTINE`, `QUARANTINE`, and `DISPOSED`. The last three are not sellable. Returned stock must not become sellable merely because it was moved between locations.

## Test environment and data

- Use the API integration-test setup with PGlite, migrations, seeded owner/worker accounts, and authenticated HTTP requests, following `apps/api/test/shops.e2e.test.ts` and `apps/api/test/routes.e2e.test.ts`.
- Use stable identifiers and a fresh database state per scenario. Include two active routes, one inactive route, active and inactive shops, and stock for at least two products across multiple locations.
- Stock scenarios need at least one batch per product, including one sellable batch and one expired or quarantined batch. Use M2's batch data when available; do not invent batch fields in M4 contracts.
- Loading suggestion scenarios need purchase/sales history supplied by the owning modules. If history is unavailable, test the loading workflow with an explicitly supplied suggested quantity fixture and mark the history calculation as blocked by that dependency.
- POS scenarios run without network for the local workflow, then exercise synchronization only through M6's agreed repository interface when it is available.

## Integration scenarios

| ID | Scenario | Steps | Expected result | Dependency / status |
|---|---|---|---|---|
| M4-01 | Create and find a shop | As owner, create a shop with code, contact details and non-negative credit limit; list/search it and fetch it by ID. | Created values are returned; search and detail match; list pagination totals are correct. | Pass on 2026-12-02; covered by shop e2e tests. |
| M4-02 | Validate shop data and permissions | Try blank/duplicate codes, invalid credit limits, unauthenticated writes, and worker writes. | Invalid input is rejected; duplicate code conflicts; unauthenticated requests return 401; worker cannot perform owner-only writes. | Pass on 2026-12-02; covered by shop e2e tests. |
| M4-03 | Assign shops to a route in visit order | Create route and shops; assign shop IDs in a chosen order; fetch route detail. | Route detail returns exactly those shops in the requested order, with matching route IDs and visit-order values. | Pass on 2026-12-02; covered by route e2e tests. |
| M4-04 | Reject invalid route assignment atomically | Submit duplicate, missing, inactive shop IDs and assign to an inactive/missing route. | Request is rejected and pre-existing assignments remain unchanged; no partial reassignment is committed. | Pass on 2026-12-02; covered by route e2e tests. |
| M4-05 | Move stock between sellable locations | Receive/seed quantity in `STORE`, transfer part to `LORRY`, then transfer part back. | Each accepted movement decreases the source and increases the destination by the same quantity; total on-hand is conserved; negative balances are impossible. | Pass; covered by `apps/api/test/stock.e2e.test.ts`. |
| M4-06 | Quarantine and disposal are excluded from sale/loading | Record returned goods in `LORRY-QUARANTINE`, move to `QUARANTINE`, resolve a supplier claim to `DISPOSED`, and query stock/loading candidates. | Each transition is journaled once; returned quantity remains in the quarantine ledger and never appears in sellable stock or loading candidates. | Pass for M4 quarantine movements and sellable-stock exclusion; route reconciliation must call the M4 port. |
| M4-07 | Reject invalid stock movements | Attempt zero/negative or oversized quantities, insufficient source quantity, and movement of quarantined stock into sellable inventory without an explicit approved release flow. | Invalid requests fail without changing any balances or movement history. | Pass for invalid quantities, insufficient stock, and forbidden transitions; covered by `apps/api/test/stock.e2e.test.ts`. Invalid location is rejected by request validation. |
| M4-08 | Prepare and load a lorry from a route suggestion | Request loading suggestion for a route using agreed historical demand and available stock; accept a subset/adjusted quantities and confirm loading. | Suggestion is traceable to its inputs; confirmed quantities move from `STORE` to `LORRY`; unavailable or non-sellable stock cannot be loaded. | Loading engine depends on purchase/sales history; load action also depends on stock movement. |
| M4-09 | Complete route and reconcile remaining lorry stock | Start with known lorry quantities; record sales/returns through owning interfaces; count remaining items and submit end-of-route reconciliation. | Expected remaining quantity is calculated from loaded quantities and recorded movements; physical count and variance are stored; discrepancies are visible and do not get silently overwritten. | POS storage via M6; sale events via M5; returns via M7; reconciliation feature pending. |
| M4-10 | Offline route workflow | Load/cache assigned route and shops, disconnect network, view shops and capture the M4 route workflow through M6's local repository interface; reconnect and sync. | Worker can use cached route data offline; M4 does not access the local database directly; server state converges after sync without duplicate movements. | Depends on M6 repository and sync implementation. |
| M4-11 | Dashboard stock split | Query dashboard totals with known quantities in `STORE` and `LORRY`, plus quarantine/disposed quantities. | Widget reports store vs lorry sellable stock separately; excluded locations are not counted as sellable stock; totals reconcile to the stock ledger. | Pass on 2026-12-11; covered by the stock API integration test and M4 dashboard widget tests. |
| M4-12 | Route performance report | Use a completed route with planned shops, recorded visits, sale quantities and reconciliation results. | Report distinguishes planned and visited shops, summarizes sales/quantities using M5-owned records, and exposes stock variance; empty routes return zero/empty results safely. | Depends on route execution/visit data and M5 sales contract. |
| M4-13 | Reserve web-order stock through handoff/cancellation | Reserve checkout lines in the caller's transaction; retry reservation; release on cancellation or commit at courier handoff; retry each terminal action. | Reservations allocate eligible stock FEFO, reduce available stock, and are idempotent by order; release restores availability, while commit records one stock outflow. Insufficient stock leaves no partial reservation. | Pass for M4 service/port; M8 still needs to call the port from checkout, cancellation, and courier handoff transactions. |

## Execution order

1. Run M4-01 through M4-04 against the current shop and route API.
2. M4-05 through M4-07 and M4-13 pass for the implemented ledger/port; wire the M4 quarantine reconciliation port into M7's end-of-route flow and M4's reservation port into M8's order lifecycle.
3. Once history inputs and loading are available, run M4-08, followed by M4-09 and M4-10 with M5/M6/M7 owners.
4. Run M4-11 and M4-12 after the stock and route reporting inputs are integrated.
5. Record test date, branch/commit, scenario ID, result, evidence, and defects. Re-run affected scenarios after fixes.

## Validation log

| Date | Branch / commit | Run | Result | Notes |
|---|---|---|---|---|
| 2026-12-02 | `feature/m4-ui-guide-compliance` @ `3637510` | API test suite | Pass: 8 files, 83 tests | Includes the Shop and Route e2e files; no failures. |
| 2026-12-02 | `feature/m4-ui-guide-compliance` @ `3637510` | Shared UI test suite | Pass: 6 files, 59 tests | Existing suite passed; it does not directly cover the M4 C6/C20/C22 refinements. |
| 2026-12-07 | `feature/m4-stock-ledger` | `corepack pnpm --filter @jogylink/api exec vitest run` | Pass: 20 files, 303 tests | Covers stock receipt, transfer conservation, movement history, idempotency, invalid transfers, M3 stock reads, and M7 quarantine integration. |
| 2026-12-07 | `feature/m4-stock-ledger` | `corepack pnpm --filter @jogylink/api test` | Pass: 24 files, 341 tests | Includes web-order FEFO reservation/release/commit and M7 quarantine intake, route move, disposal, and retry coverage after rebasing onto M2 product-supplier integration. |
| 2026-12-11 | working tree | `corepack pnpm --filter @jogylink/api exec vitest run test/stock.e2e.test.ts` | Pass: 1 file, 10 tests | Covers the M4 dashboard location split and exclusion of held and non-sellable stock. |
| 2026-12-11 | working tree | `corepack pnpm --filter @jogylink/web exec vitest run test/m4-dashboard-widgets.test.tsx` | Pass: 1 file, 4 tests | Covers location totals, empty state, API errors, and login redirects. |

## Exit criteria

- Every in-scope scenario has a recorded pass/fail or an explicit dependency/blocker with an owner.
- Stock balance conservation and non-sellable location rules pass, including rejected movement cases.
- Route assignment and shop data preserve ordering, credit limits, and access rules.
- Lorry reconciliation retains discrepancies as auditable data.
- Offline POS interactions stay behind M6's repository boundary and do not lose or duplicate synced events.
- Dashboard and report totals match the underlying M4/M5 records for the prepared fixtures.

## Open contracts to agree before dependent implementation

- Stock movement fields and tracking by product, batch, location, and unit are agreed; this slice implements an append-only receipt/transfer journal with derived balance updates. Sale discrepancies and correction workflows remain to be implemented with M5.
- The source and time window for purchase-history-based lorry suggestions, and whether a worker may edit suggested quantities.
- Which module records route execution, shop visits, sales, and returns for reconciliation/reporting.
- M6 repository methods for loading stock, route shops, recording counts, and syncing M4 events; M4 must not assume direct SQLite access.
- How discrepancies are reviewed and resolved by the owner after a route.
