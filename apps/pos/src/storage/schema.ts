import type { SqliteDriver } from './types';

/**
 * The local database on the device, as a list of migrations.
 *
 * Append-only: once a version has shipped on a device it is never edited, because the device
 * may already have run it. `PRAGMA user_version` records how many have been applied.
 *
 * SQLite has no date type, so times are INTEGER epoch milliseconds, and money is INTEGER cents —
 * the same rule as the server, see @jogylink/shared. Booleans are 0 or 1.
 */
export const LOCAL_MIGRATIONS: readonly string[] = [
  /*
   * 1 — the outbox.
   *
   * `uuid` is generated on the device before the sale is saved, and is the primary key here and
   * on the server, so replaying a batch inserts nothing the second time. `synced_at IS NULL`
   * means "the server has not confirmed this yet"; nothing is deleted on confirmation, so a
   * receipt can still be reprinted from the device afterwards.
   */
  `CREATE TABLE IF NOT EXISTS outbox (
     uuid       TEXT    NOT NULL PRIMARY KEY,
     event_type TEXT    NOT NULL,
     payload    TEXT    NOT NULL,
     created_at INTEGER NOT NULL,
     synced_at  INTEGER
   );
   CREATE INDEX IF NOT EXISTS outbox_pending
     ON outbox (created_at) WHERE synced_at IS NULL;`,

  /*
   * 2 — what the van produces, and the read-only cache it reads.
   *
   * The write tables (`sale`, `sale_line`, `payment`, `return`) are the device's own record of
   * what happened: they are what a receipt is reprinted from and what a balance is derived from,
   * and they share the uuid of their outbox event.
   *
   * There is deliberately no `paid` column on a sale. Cash handed over at the shop is a payment
   * event like any other, so a balance is always sales minus payments minus return credits, with
   * one way to count each. See docs/sync.md.
   *
   * `shop` and `product` are a cache of server rows, refreshed on each successful sync and never
   * edited on the device. `server_balance_cents` is the balance as the server last reported it;
   * it is refreshed in the same transaction that marks events synced, so the unsynced events in
   * the outbox are exactly the difference between it and the real balance.
   */
  `CREATE TABLE IF NOT EXISTS sale (
     uuid        TEXT    NOT NULL PRIMARY KEY,
     shop_id     TEXT    NOT NULL,
     user_id     TEXT    NOT NULL,
     sold_at     INTEGER NOT NULL,
     total_cents INTEGER NOT NULL,
     note        TEXT,
     created_at  INTEGER NOT NULL
   );
   CREATE INDEX IF NOT EXISTS sale_shop ON sale (shop_id);

   CREATE TABLE IF NOT EXISTS sale_line (
     sale_uuid        TEXT    NOT NULL REFERENCES sale (uuid) ON DELETE CASCADE,
     line_no          INTEGER NOT NULL,
     product_id       TEXT    NOT NULL,
     batch_id         TEXT,
     unit_type        TEXT    NOT NULL,
     quantity         INTEGER NOT NULL,
     unit_price_cents INTEGER NOT NULL,
     line_total_cents INTEGER NOT NULL,
     PRIMARY KEY (sale_uuid, line_no)
   );

   CREATE TABLE IF NOT EXISTS payment (
     uuid         TEXT    NOT NULL PRIMARY KEY,
     shop_id      TEXT    NOT NULL,
     amount_cents INTEGER NOT NULL,
     method       TEXT    NOT NULL,
     received_at  INTEGER NOT NULL,
     created_at   INTEGER NOT NULL
   );
   CREATE INDEX IF NOT EXISTS payment_shop ON payment (shop_id);

   CREATE TABLE IF NOT EXISTS "return" (
     uuid              TEXT    NOT NULL PRIMARY KEY,
     shop_id           TEXT    NOT NULL,
     product_id        TEXT    NOT NULL,
     batch_id          TEXT,
     return_unit       TEXT    NOT NULL,
     quantity_returned INTEGER NOT NULL,
     is_partial        INTEGER NOT NULL,
     credit_cents      INTEGER NOT NULL,
     photo_path        TEXT,
     returned_at       INTEGER NOT NULL,
     created_at        INTEGER NOT NULL
   );
   CREATE INDEX IF NOT EXISTS return_shop ON "return" (shop_id);

   CREATE TABLE IF NOT EXISTS shop (
     id                   TEXT    NOT NULL PRIMARY KEY,
     code                 TEXT    NOT NULL,
     name                 TEXT    NOT NULL,
     phone                TEXT,
     address              TEXT,
     locality             TEXT,
     credit_limit_cents   INTEGER NOT NULL,
     route_id             TEXT,
     visit_order          INTEGER,
     is_active            INTEGER NOT NULL,
     server_balance_cents INTEGER NOT NULL,
     refreshed_at         INTEGER NOT NULL
   );
   CREATE INDEX IF NOT EXISTS shop_route ON shop (route_id, visit_order);

   CREATE TABLE IF NOT EXISTS product (
     id                    TEXT    NOT NULL PRIMARY KEY,
     sku                   TEXT    NOT NULL,
     name                  TEXT    NOT NULL,
     unit_type             TEXT    NOT NULL,
     wholesale_price_cents INTEGER NOT NULL,
     active                INTEGER NOT NULL,
     refreshed_at          INTEGER NOT NULL
   );`,

  /*
   * 3 — what happened when we tried to send.
   *
   * `attempts`, `last_attempt_at` and `last_error` are kept so the sync status screen can show
   * the worker why nothing is moving, and survive a restart.
   *
   * `rejected_at` is for an event the server refuses outright — bad data it will never accept.
   * Such an event leaves the pending queue, because retrying it forever would block every sale
   * behind it, but it is NEVER deleted: it is a real sale that exists nowhere else, and it is
   * listed for a person to deal with. Only an explicit action puts it back in the queue.
   */
  `ALTER TABLE outbox ADD COLUMN attempts INTEGER NOT NULL DEFAULT 0;
   ALTER TABLE outbox ADD COLUMN last_attempt_at INTEGER;
   ALTER TABLE outbox ADD COLUMN last_error TEXT;
   ALTER TABLE outbox ADD COLUMN rejected_at INTEGER;
   ALTER TABLE outbox ADD COLUMN rejection_reason TEXT;

   DROP INDEX IF EXISTS outbox_pending;
   CREATE INDEX IF NOT EXISTS outbox_pending
     ON outbox (created_at) WHERE synced_at IS NULL AND rejected_at IS NULL;
   CREATE INDEX IF NOT EXISTS outbox_rejected
     ON outbox (rejected_at) WHERE rejected_at IS NOT NULL;`,

  /*
   * 4 — what a return needs to be accepted.
   *
   * The device wrote returns in M6's original shape, which predates M7's contract. The server
   * takes `v: 2` and defers anything below it, so every return written by an older build is
   * still sitting in the outbox: the reason, the pack size and the signature were never
   * recorded, and only a person with the goods in front of them can supply them.
   *
   * Every column is added nullable with no default, even the ones M7 always sends. A default
   * would invent a reason or a signature for returns already on the device, and an invented
   * signature on a credit note is worse than an absent one. Those rows stay deferred, and the
   * sync status screen lists them for a person; returns taken from now on carry the fields.
   */
  `ALTER TABLE "return" ADD COLUMN sale_uuid TEXT;
   ALTER TABLE "return" ADD COLUMN sale_line_no INTEGER;
   ALTER TABLE "return" ADD COLUMN units_per_pack INTEGER;
   ALTER TABLE "return" ADD COLUMN reason TEXT;
   ALTER TABLE "return" ADD COLUMN note TEXT;
   ALTER TABLE "return" ADD COLUMN photo_sha256 TEXT;
   ALTER TABLE "return" ADD COLUMN signature_received INTEGER;
   ALTER TABLE "return" ADD COLUMN signer_name TEXT;
   ALTER TABLE "return" ADD COLUMN signature_refused_reason TEXT;`,

  /*
   * 5 — whether the evidence photo has left the phone.
   *
   * The file stays on the device. Once the office has accepted the bytes, `photo_uploaded_at`
   * stops the phone from sending the same picture again.
   */
  `ALTER TABLE "return" ADD COLUMN photo_uploaded_at INTEGER;`,
];

/** The version a freshly migrated device database is at. */
export const LOCAL_SCHEMA_VERSION = LOCAL_MIGRATIONS.length;

/**
 * Brings the device database up to `LOCAL_SCHEMA_VERSION`. Safe to call on every app start:
 * already-applied migrations are skipped.
 */
export async function migrateLocalDatabase(db: SqliteDriver): Promise<number> {
  await db.execute('PRAGMA foreign_keys = ON;');

  const [row] = await db.all<{ user_version: number }>('PRAGMA user_version;');
  const applied = row?.user_version ?? 0;

  if (applied > LOCAL_SCHEMA_VERSION) {
    // An older build opened a database written by a newer one. Carrying on could mean writing
    // sales in a shape the newer build cannot read, so stop and say so plainly.
    throw new Error(
      `This device holds version ${applied} of the local database, but this app only knows ` +
        `version ${LOCAL_SCHEMA_VERSION}. Update the app before using it.`,
    );
  }

  for (let version = applied; version < LOCAL_MIGRATIONS.length; version += 1) {
    const sql = LOCAL_MIGRATIONS[version];
    if (sql === undefined) continue;
    // One transaction per step: a migration interrupted by a flat battery is either fully
    // applied or not applied at all.
    await db.transaction(async () => {
      await db.execute(sql);
      // Not a bound parameter because SQLite does not allow one here; the value is a loop
      // index over our own array, never anything from outside.
      await db.execute(`PRAGMA user_version = ${version + 1};`);
    });
  }

  return LOCAL_SCHEMA_VERSION;
}
