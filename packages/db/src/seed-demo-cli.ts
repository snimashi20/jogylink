import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { DemoDataPresentError, seedDemo } from './demo/seed-demo';

/**
 * pnpm --filter @jogylink/db db:seed:demo [--reset]
 *
 *   DATABASE_URL   the database to fill (never production)
 *   SEED_TODAY     the date the data is built around, e.g. 2027-03-10 (default: today, Colombo)
 *   --reset        wipe the demo tables first (shops, sales, suppliers, batches, POs, alerts…)
 *
 * See packages/db/README.md → "Demo data".
 */
async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set (copy .env.example to .env)');
  if (process.env.NODE_ENV === 'production') {
    throw new Error('The demo seed never runs against production: it is sample data.');
  }

  const reset = process.argv.includes('--reset');
  const pool = new Pool({ connectionString: url });
  try {
    const started = Date.now();
    const summary = await seedDemo(drizzle(pool), {
      ownerPassword: process.env.SEED_OWNER_PASSWORD ?? 'owner-dev-password',
      workerPassword: process.env.SEED_WORKER_PASSWORD ?? 'worker-dev-password',
      today: process.env.SEED_TODAY || undefined,
      reset,
    });
    console.log(
      `Demo data for ${summary.today} (seed ${summary.seed}) in ${((Date.now() - started) / 1000).toFixed(1)}s:`,
    );
    console.table(summary.counts);
    console.log(
      `Stock per location: ${summary.stockPlanned} rows planned, ${summary.stockLoaded} loaded ` +
        '(waits for M4’s stock_balance table).',
    );
    console.log('Raise the alerts with POST /api/stock-alerts/recalculate (or wait for 00:05).');
  } catch (err) {
    if (err instanceof DemoDataPresentError) {
      console.error(err.message);
      process.exit(2);
    }
    throw err;
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
