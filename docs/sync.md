# Offline sync design (M6)

The van travels rural routes where mobile signal drops. **If the POS needs internet to print a
bill, the worker goes back to the bill book on day one and the whole project fails.** Offline is
the normal state, not the error state.

## Principle: sales are immutable facts

A sale is an event that already happened. It never needs *merging* — only **exactly-once
insertion**. That single observation removes most of the difficulty:

- The device generates a **UUID** for every sale before it is saved locally.
- The server inserts with `ON CONFLICT (uuid) DO NOTHING`.
- Replaying the same batch of events twice is therefore harmless.

**Balances are never stored — they are derived** from the event log. Two devices can never
disagree about a shop's balance because neither of them owns it.

## The outbox pattern

```
POS device                               Server
  │                                        │
  ├─ sale written to local SQLite          │
  ├─ row appended to `outbox` (pending)    │
  ├─ receipt prints immediately            │
  │   (no network needed)                  │
  │                                        │
  ├── [signal returns] ──────────────────▶ │
  │   POST /sync { events: [...] }         │
  │                                        ├─ INSERT ... ON CONFLICT DO NOTHING
  │ ◀── { accepted: [uuid, ...] } ─────────┤
  ├─ mark those outbox rows as synced      │
```

Nothing is deleted from the outbox until the server confirms the UUID. A crash mid-upload simply
means the events are sent again and ignored the second time.

## The engine

`apps/pos/src/sync/engine.ts`. It is given a `SyncApi` and a `ConnectivityMonitor` rather than
reaching for HTTP or the radio itself, so the rules below are tested without a network or a phone.

| Situation | What the engine does |
|---|---|
| No signal | Does not call the server. Phase `offline`; the queue is untouched |
| Signal returns | Uploads by itself — that is the moment a morning's sales can finally go up |
| Upload fails (no route, timeout, 5xx, unreadable reply) | Records the attempt and the error, keeps everything queued, backs off 5s → 15s → 60s → 5min |
| Server accepts some of a batch | Marks exactly those; the rest stay queued for the next run |
| Server refuses an event | Quarantines it with its reason: out of the queue, still on the device, listed for a person. Never retried automatically, never deleted |
| Three failures in a row | Sends one event per request, so a single bad event cannot block the sales behind it |
| An event fails on its own | Stepped over for the rest of that run so the queue behind it moves. Still queued, still counted as pending, tried again on the next run — forever |
| Three events fail on their own in one run | The problem is the server, not one event: the run stops and backs off instead of retrying once per queued event |
| Server echoes a uuid it already had | Counts as no progress. Progress is measured from rows the database actually changed, never from the length of `accepted` |
| Two callers sync at once | The second joins the run in progress; events are never in two requests at once |

**Nothing is ever deleted** — not on a 400, not on a 500, not after a hundred attempts. The
reference implementation this replaces deleted pending transactions on 400, 422 and 500, which
turns a server bug into lost money; see [m6-code-reuse.md](m6-code-reuse.md).

`attempts`, `last_attempt_at` and `last_error` live in the outbox, so after a restart the sync
status screen can still say why nothing is moving.

### Events go up in order, but the order is not load-bearing

`pending()` offers events oldest first, so on a normal run the server sees them in the order the
worker made them. Stepping over a stuck event breaks that order, which is safe here and would not
be in every design: each event is an independent insert keyed by its own uuid, and a shop's
balance is derived as sales − payments − return credits, a sum that does not care which arrived
first. A payment can land before the sale it was handed over with; the balance is the same either
way, and the sale still arrives. No event references another, so there is no row that can be
inserted too early.

The one thing stepping over must not do is lose the event, and it does not: nothing is marked and
nothing is deleted. A stepped-over event is simply not the only thing that run is allowed to try.

### Money on the sync wire is integer cents

Everywhere else in `@jogylink/shared`, money on the wire is a plain rupee number with at most two
decimals (`MoneySchema`). `packages/shared/src/sync.ts` deliberately differs: every amount is an
integer number of cents, and every field name says so.

This is the one path where a sale exists only on a phone until it arrives, and integer cents
cannot be rounded wrong by a parser, a JSON library or a float — so the bill printed for the shop
and the row that lands in PostgreSQL are the same number by construction. It is a documented
deviation for this endpoint only; no existing schema or endpoint changes.

## Why not CRDTs

There is **one van, one device, one worker**. Genuine concurrent writes to the same record are
almost impossible. The only real conflict is the owner editing a shop's credit in the admin
system while the van is offline, and server-authoritative last-write-wins handles that case.

A conflict-free replicated data type would add significant complexity for a problem this business
does not have. *Knowing when not to reach for a technique is part of the design.*

## Why not a sync library

WatermelonDB and PowerSync would do this for us. The outbox pattern is roughly 300 lines and is
the core engineering content of this module, so it is written by hand.

## Local tables on the device

| Table | Purpose |
|---|---|
| `sale`, `sale_line` | Sales created on this device |
| `payment` | Cash and PayHere receipts against a shop's balance |
| `return` | Returns captured at the shop, with the photo path |
| `outbox` | `uuid`, `event_type`, `payload`, `created_at`, `synced_at` |
| `shop`, `product`, `batch`, `stock` | Read-only cache, refreshed on each successful sync |

Built in `apps/pos/src/storage` — `schema.ts` holds the migrations (append-only, tracked by
`PRAGMA user_version`), `outbox.ts` the queue, `repository.ts` the interface below. SQLite has no
date type, so times are INTEGER epoch milliseconds and money is INTEGER cents, matching the
server. `batch` and `stock` join the cache with M4's end-of-route reconciliation.

A sale deliberately has **no `paid` column**. Cash handed over at the shop is a payment event like
any other, so a balance is always sales minus payments minus return credits, with exactly one way
to count each thing. `saveSale` takes an optional payment and writes both in one transaction, so
the bill and the cash can never come apart.

Balances are derived, never stored: the balance the server last reported, plus every event this
device has not managed to send. `applySyncResult` therefore marks events synced and refreshes the
cached balance **in one transaction** — if it did not, an event could be counted as both pending
and included in the server's figure.

Still to come: the device's `batch`/`stock` cache.

## What the worker sees

`SyncProvider` (`apps/pos/src/sync/runtime.tsx`), mounted inside the sign-in wall, opens the
database, starts the engine and puts `OutboxBillingRepository` in front of the billing screens
through M5's `setPosBillingRepository()`. A sale is on this phone's disk and in the queue before
any screen says it saved.

Three things then tell the worker where their work is:

| Where | What it says |
| --- | --- |
| Home screen | `Sync status — 3 waiting to be sent`, so nobody has to go looking. |
| **Sync status** screen (`app/(app)/sync.tsx`) | What is waiting, when it last went up, why the last attempt failed and when it will try again, and every event the office refused — with its reason and a button to try it again. |
| Signing out | Blocked while anything is unsent (`src/sync/guard.ts`), with the count and where to look. Nothing is deleted either way; the screen is simply not allowed to pretend the morning is finished. |

The screen's wording lives in `src/screens/sync-status-text.ts` as plain functions, because those
sentences are how a worker decides whether to trust the phone — so they are unit-tested, which the
React Native screens are not.

## The server side of `/sync`

`apps/api/src/sync`. It owns no tables. A sale becomes M5's `sale` and `sale_line` rows plus one
`sale` entry in M6's credit ledger; a payment becomes a `payment` entry. Each is stored by the
module that owns it rather than copied into a table belonging to sync, and every write is keyed by
the device's uuid, so a replayed batch changes nothing.

`POST /sync` answers **200, never 201**: the request is not "create a thing", it is "here is what
happened in the van, tell me what you now hold". It is open to a **worker** as well as the owner,
because the worker is the person who makes the sales and takes the cash. The owner's own screens
reach the same ledger through `/credit`, which stays owner-only.

### Three outcomes, not two

`accepted` and `rejected` are what the wire carries. The outcome that matters most is **neither**.

| Outcome | Meaning | When |
|---|---|---|
| `accepted` | The server holds it | Ingested now, or already present |
| `rejected` | Retrying is pointless | The data will never be valid: a payload that does not parse, a bill that does not add up, a uuid that disagrees with its envelope, a shop or product the server does not have, an id already recorded against other money |
| neither | Ask again later | Anything that is the server's own fault or limitation |

A rejection takes an event out of the queue and puts it in front of a person, so it is used only
for data that cannot come right. **A server fault is never rejected** — that would turn a bug on
this side into a lost sale on the van. Events are ingested one at a time, so one bad event never
blocks the rest of a batch.

**Which failures reject is a named list, not a status range.** "Any 4xx means bad data" is wrong
on a status this path provokes: `SalesService.create` answers 409 when it cannot allocate a unique
receipt number within its retries, which is two vans syncing in the same second, and rejecting it
would drop a real sale over a lost race. So only **400**, **404**, and the ledger's
`LedgerKeyConflict` 409 — a uuid already recorded against other money — reject. Every other
status, including every other 409 and anything that is not an HTTP error at all, defers.

**A half-ingested sale always defers.** A sale is two writes: M5's `sale` row, then the ledger
entry, and they do not share a transaction. If the second one fails the sale is stored and the
shop has not been charged, so that event is deferred whatever the status says — the retry is what
finishes it, since both writes are no-ops for an event already present. The one exception is the
key conflict above, which no retry can clear and which is rejected saying the sale is stored.

### A worker uploads only their own sales

`sale.userId` arrives in the payload, so by itself it is a claim by the device. A **worker**'s
upload is rejected if it names anyone else: their token is the only evidence of who was in the
van, and a sale filed under the wrong name is someone else's commission and someone else's day's
takings. The **owner** may upload for anyone, which is the recovery path when a worker's device
has to be read out by somebody else.

### What is deferred today, and why that is not a rejection

**Returns.** There is no `return` table yet — it is M7's — and the device still writes a `v: 1`
return event while M7's published `SyncReturnPayloadSchema` is at `v: 2`. Both are gaps on our
side, so return events are deferred unparsed. Bringing the device up to `v: 2` is M6's work.

**Sales by weight.** The device records grams against a price per kilogram. M5's `sale_line` takes
an integer `qty` and no unit of measure, so 250 g at Rs 900/kg would land as `qty` 250 priced per
kilogram — a bill a thousand times too big. The event stays queued instead. Lifting this needs a
unit on `SaleLineInputSchema`; nothing on the device changes when it lands.

### The one divergence that is live

`SaleLineInputSchema` has no unit-price field, so `SalesService.create` recomputes every line from
the product's price **today**. A bill printed in the van on Monday and uploaded on Friday is
stored in `sale` at Friday's price — exactly what the integer-cents rule above was meant to
prevent.

It is confined, not fixed. The credit ledger, which a balance is derived from, is posted from the
device's own total, so **the shop owes what its receipt says**; only M5's snapshot columns
disagree. `apps/api/test/sync.e2e.test.ts` pins both halves of that down. Raised with M5 as
**#57**: `SaleLineInputSchema` needs `unitPriceCents` so an offline bill can be stored as it was
printed. Nothing on the device changes when it lands.

## Testing

The server half is proved by `apps/api/test/sync.e2e.test.ts` against a real PostgreSQL engine
(PGlite) built from the real migration files, so the unique keys and `ON CONFLICT` clauses that
make the protocol idempotent are genuinely exercised rather than mocked:

1. a batch of sale and payment events lands exactly once, and the ledger shows what the shop owes;
2. the **same batch sent twice** is accepted both times and stores one copy of each event;
3. a batch carrying one unusable event accepts the rest and rejects only that one;
4. a bill that does not add up, a payload uuid that disagrees with its envelope, and an unknown
   shop or product are rejected with a reason a person can act on;
5. a return and a sale by weight are left out of **both** lists, and the sale behind them still
   goes in;
6. a payment of 1,351 cents moves the balance by 1,351 cents — no rupee hop on this path;
7. the shop is charged the printed total even where M5's recomputed snapshot row disagrees;
8. a lost receipt-number race is **deferred, not rejected**, so the sale survives it;
9. a sale whose ledger write fails is deferred with the row already stored, and the next upload
   finishes the job and charges the shop exactly once;
10. a worker uploading a sale in another worker's name is rejected, and the owner may upload it.

Still to prove: a sale created offline against a conflicting admin edit online.

The device half is proved the same way, against a real SQLite database through `node:sqlite`
rather than a mock, so the primary key and the `ON CONFLICT` clause are genuinely exercised:
`apps/pos/test/outbox.test.ts` covers duplicate appends, an upload that dies before the reply
arrives, a partially accepted batch, a replayed reply, and batches larger than one statement.
`repository.test.ts` adds the money rules: a sale saved twice, a bill whose lines do not add up,
a write that fails halfway leaving nothing behind, and a confirmed sale counted once rather than
twice.

## Interface offered to the other POS modules

M4, M5 and M7 build POS screens but never touch the device database directly. They call:

```ts
saveSale(sale: SaleInput): Promise<void>
saveReturn(ret: ReturnInput): Promise<void>
savePayment(payment: PaymentInput): Promise<void>
getRouteShops(routeId: string): Promise<RouteShop[]>
getBalance(shopId: string): Promise<Cents>
getSale(uuid: string): Promise<StoredSale | null> // the reprint on A7
getProducts(): Promise<CachedProduct[]> // the cached price list, wholesale only
getSyncStatus(): Promise<{ pending: number; lastSyncedAt: Date | null }>
applySyncResult(result: SyncResult): Promise<void> // the sync engine's own entry point
```

`PosRepository` in `apps/pos/src/storage/repository.ts`, built on a real database rather than
stubs. The input types are the **device's** shapes (`records.ts`), not the server's: the server's
`sale` and `sale_line` belong to M5 and `return` to M7, so the sync engine maps between the two in
the one place that talks to the server. Screens never change when those APIs land.

Every method is safe to call twice. Saving a uuid that is already stored changes nothing, so a
double tap on a slow screen cannot bill a shop twice.
