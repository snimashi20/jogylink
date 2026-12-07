# packages/db — Drizzle schema

One schema definition used **twice**: PostgreSQL on the server, SQLite inside the POS app. This
is why Drizzle was chosen — it keeps the offline and online shapes in step automatically.

## The thirteen tables

| Table | Owner | Note |
|---|---|---|
| `user` | M1 | |
| `product` | M1 | Stores `wholesale_price`; retail is derived × 1.10 |
| `setting` | M1 | Holds the retail markup, expiry thresholds, claim triggers |
| `supplier` | M2 | `delivery_method`: doorstep or courier |
| `batch` | M2 | `purchase_price`, `production_date`, **`expiry_date`** |
| `stock` | M4 | `location`: STORE · VAN · VAN-QUARANTINE · QUARANTINE · DISPOSED |
| `shop` | M4 | ~300 rows |
| `route` | M4 | |
| `sale` | M5 | |
| `sale_line` | M5 | **`batch_id`** and `price_type` (wholesale / retail) |
| `credit_entry` | M6 | |
| `return` | M7 | `return_unit`, `qty_returned`, `is_partial`, `photo_url`, `timestamp` |
| `purchase_order` | M3 | `alert_raised`, `call_logged` |
| `web_order` | M8 | `payment_method` (COD / PayHere), `courier_tracking_no` |

## The relationship that makes everything work

```
SaleLine → Batch → Product → Supplier
```

Because a sale line points at a **batch** and not just a product, the system knows the exact
purchase price, expiry date and producer behind every item sold. That one link is what makes
real profit (P4), FEFO (P8) and evidence-backed return claims (P9) possible.

A bill book cannot express this relationship, which is precisely why those three problems exist.

## Demo data (M3) — what the whole team tests against

```bash
# from the repo root, with DATABASE_URL pointing at a local or dev database (never production)
pnpm --filter @jogylink/db exec tsx --env-file=../../.env src/seed-demo-cli.ts          # empty database
pnpm --filter @jogylink/db exec tsx --env-file=../../.env src/seed-demo-cli.ts --reset  # rebuild
SEED_TODAY=2027-03-10 pnpm --filter @jogylink/db db:seed:demo --reset                   # a fixed date
```

It runs M1's `seed()` first (users, settings, products — unchanged), then builds, in one
transaction:

| What | Size (full scale) |
|---|---|
| Routes A-D1 … B-D3 (two lorries × three days, every shop visited every 14 days) | 6 |
| Shops on those routes (prompt, slow and a few defaulting payers; a few closed) | 300 |
| Suppliers (one inactive, kept for history) | 6 |
| Van sales over ~400 days, with lines linked to batches, and an **Avurudu peak** in early April | ~7,600 sales, ~38,000 lines |
| Credit ledger: every sale charged, cash posted as payments (the way `POST /sync` does it) | ~14,500 entries |
| Website orders over ~180 days, in every status | ~180 |
| Batches: a delivery of every product about every three weeks | ~620 |

**The same seed (3901) and the same `SEED_TODAY` always give exactly the same data, ids
included** — a test checks it. Everything is placed relative to `SEED_TODAY` (default: today in
Colombo), so "expires in 7 days" stays true whenever you run it.

### Named scenarios to test against

Defined in [`src/demo/catalogue.ts`](src/demo/catalogue.ts) and exported from `@jogylink/db`.

- **Expiry** (`EXPIRY_SCENARIOS`, batch codes ending `-S`): one batch at every boundary of the
  default thresholds — 120, 46, 45, 22, 21, 8, 7, 1, 0, −1 and −5 days; a FEFO tie (`WT-200`,
  `-TA` and `-TB`, same expiry); a held batch (`BB-300`).
- **Reorder** (`POLICY_SCENARIOS`, `PO_SCENARIOS`): `CF-250` below its own reorder level;
  `KD-250` below its reorder point but covered by a confirmed PO; `NG-150` whose supplier answered
  `cannot_supply`. Raise the alerts with `POST /api/stock-alerts/recalculate`.
- **Purchase orders** in every status: draft, confirmed (one overdue), partly received, received
  with 5 over-received, closed, short-closed, cancelled.
- **Shops**: payers who pay in full, slow payers, and defaulters with debts overdue 60+ days.

### Not in it yet

- **Stock per location** (`STORE`, `LORRY`, `LORRY-QUARANTINE`, `QUARANTINE`, `DISPOSED`): the
  plan is computed but waits for M4's `stock_balance` table — see [`src/demo/m4.ts`](src/demo/m4.ts).
- Returns and supplier claims (M7).

### Rules

- **Do not edit the demo data privately.** Other modules' tests look rows up by code and SKU.
  To change it, change `catalogue.ts` or `generate.ts` in a PR that M3 reviews, and tell the team.
- `--reset` empties the demo tables **and everything that points at them** (returns, claims,
  PayHere notifications, alerts). M1's users, settings and products are kept.
- It refuses to run when `NODE_ENV=production`, and refuses a database that already has demo
  data unless you pass `--reset`.
- Use `Math.random()` or `randomUUID()` nowhere in `src/demo/`: every choice comes from the
  seeded stream in `random.ts`, or the data stops being repeatable.
