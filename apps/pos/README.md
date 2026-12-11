# apps/pos — Mobile POS (React Native + Expo)

Runs on an Android handheld POS device with a built-in thermal printer and camera. Carried on the
van. **Must work completely offline** — see [docs/sync.md](../../docs/sync.md).

Expo **dev build**, not Expo Go, because the printer and camera need native modules.

## Screens and owners

| Screen | Owner |
|---|---|
| Login | M1 |
| Load Van · End-of-Route Reconciliation | M4 |
| Shop Select · Billing · Payment · Signature Prompt | M5 |
| Route List · Sync Status | M6 |
| Add Return · Partial Return | M7 |

## Shared M4 component

`src/components/QuantityStepper.tsx` provides the POS quantity control (C20). It supports bounded
whole-number entry, increment/decrement buttons, visible validation, and touch targets sized for
field use. Its parent owns the committed value and can keep using it while offline.

`src/screens/LoadVanScreen.tsx` is the presentation layer for POS Load Van. Its parent must supply
route and stock suggestions and persist confirmed quantities through the agreed repository; this
screen does not access local storage or define a sync contract.

## The boundary

**M6 owns everything below the UI** — the local SQLite database, the outbox and the sync engine.
Everyone else calls the repository interface and never touches storage directly:

```ts
const repo = createPosRepository(await openDeviceDatabase());

await repo.saveSale(sale); // sale, lines, any cash taken, and the outbox events: all or nothing
await repo.saveReturn(ret); // M7's return, with its photo path
await repo.savePayment(payment); // cash or PayHere against a shop's balance
await repo.getRouteShops(routeId); // visit order, each shop with the balance to show the worker
await repo.getBalance(shopId); // includes what this device has not managed to send yet
await repo.getSale(uuid); // for the reprint on A7
await repo.getProducts(); // the cached price list, wholesale only
await repo.getSyncStatus(); // { pending, lastSyncedAt }
```

Nothing here needs a network. Every method is safe to call twice: saving the same uuid again is
treated as a retry and changes nothing, so a double tap cannot bill a shop twice.

The types the screens pass in (`SaleInput`, `ReturnInput`, `PaymentInput`) live in
`src/storage/records.ts`. They are the device's own shapes, not the server's — the `sale` and
`sale_line` tables on the server belong to M5 and `return` to M7, and the sync engine maps
between them in one place when those APIs land.

Money is **integer cents** and quantities are whole numbers (pieces, or grams for a weight
product). A sale whose lines do not add up to its total is rejected rather than stored: the
printed receipt and the shop's balance have to agree.

## Local storage (M6, `src/storage`)

The device database, the outbox and the repository above. `openDeviceDatabase()` opens the SQLite
file and runs the migrations in `schema.ts`; `PRAGMA user_version` records how far it got, so the
call is safe on every app start. Migrations are append-only — never edit one that has shipped.

| Device table | What it holds |
|---|---|
| `sale`, `sale_line` | Sales made on this device, and what a receipt is reprinted from |
| `payment` | Cash and PayHere receipts. There is no `paid` column on a sale |
| `return` | M7's returns, with the path to the evidence photo |
| `outbox` | The queue of events the server has not confirmed |
| `shop`, `product` | A read-only cache of server rows, refreshed on each successful sync |

A balance is never stored. It is the server's last reported balance plus every unsynced event on
the device, which is why `applySyncResult` marks events synced and refreshes the cached balance
**in the same transaction** — otherwise a sale could be counted on both sides at once.

## The sync engine (M6, `src/sync`)

```ts
const engine = new SyncEngine({ repository, outbox, api: createSyncApi(), connectivity: createNetInfoMonitor() });
await engine.start(); // uploads now, and again whenever signal returns
engine.subscribe(() => render(engine.getState())); // for the sync screen and the offline banner
await engine.syncNow(); // the manual retry button
```

**Nothing is ever deleted** — not on a 400, not on a 500, not after a hundred attempts. A failed
upload leaves the queue exactly as it was and backs off. An event the server explicitly refuses is
quarantined with its reason: out of the queue so it blocks nothing, still on the device, and
listed by `getRejectedEvents()` for a person. Only `retryRejected()` puts it back.

The engine takes a `SyncApi` and a `ConnectivityMonitor` rather than reaching for HTTP or the
radio itself, so every rule above is tested in plain Node — see `test/sync-engine.test.ts` and the
table in [docs/sync.md](../../docs/sync.md).

### Where it is switched on

`SyncProvider` (`src/sync/runtime.tsx`) is mounted by `app/(app)/_layout.tsx`, inside the sign-in
wall. On mount it opens the real database, starts the engine, registers the sign-out guard, and
installs `OutboxBillingRepository` through M5's `setPosBillingRepository()` — so a sale saved by
the billing screens is written to this phone's disk and queued before the screen reports it saved.
Reads (the van catalogue) still come from M5's repository, because batch codes, expiry stages and
the quantity on the van are not in the sync contract yet.

A screen reads the live state with `useSync()`. If the database cannot be opened the app keeps
selling on whatever repository was already installed and the Sync status screen says so, rather
than refusing to trade.

`app/(app)/sync.tsx` is the **Sync status** screen: what is waiting, when it last went up, why the
last attempt failed, and the events the office refused — with the two buttons that are the only
way anything is retried by hand.

`Outbox` is the queue of things that happened in the van and the server has not confirmed:

```ts
append(event) // false if that uuid was already queued — a retry, not an error
pending(limit) // the next events to upload, oldest first
markSynced(uuids) // only ever the uuids the server named as accepted
pendingCount() · status() // { pending, lastSyncedAt } for the sync screen and banner
pruneSynced(before) // drops old confirmed events; never touches an unconfirmed one
```

Call `append` inside the same `db.transaction` as the rows it describes, so a sale can never
exist on the device without its outbox entry.

Everything except `device.ts` is free of React Native, and talks to SQLite through the
`SqliteDriver` port. The tests therefore run on a real SQLite database through `node:sqlite`
(`test/memory-sqlite.ts`) — actual SQL, no phone, nothing to install:

```bash
pnpm --filter @jogylink/pos test
```

## Non-negotiables

- Every screen renders and functions with **no network**.
- The receipt prints **locally** from the device, never from the server.
- Touch targets are **64 × 64 px** minimum; body text 18 px minimum (sunlight, one hand, hurry).
- The offline banner is **amber, not red** — offline is normal on a rural route, and a red alarm
  several times a day trains the worker to ignore warnings.

## Sign-in (M1)

- Signing in needs the server once. After that the session is kept in the phone's secure store and the app opens straight into the app with no signal.
- Not reaching the server never signs anyone out. Only the server answering 401 does (expired login, or the owner switched the account off). Any request that gets a 401 should go through `authorizedFetch` in `src/auth`, which returns the person to the sign-in screen.
- `guardSignOut` in `src/auth/index.ts` is wired to M6 (see `src/sync/guard.ts`): signing out is blocked while anything on the phone has not reached the office, and the message points at the Sync status screen.
- Set the API address with `EXPO_PUBLIC_API_URL` (default `http://10.0.2.2:8003/api` for the Android emulator).
- Run `pnpm --filter @jogylink/pos test` for the sign-in logic tests.
