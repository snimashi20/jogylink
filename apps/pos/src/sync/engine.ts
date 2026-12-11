import type { Outbox, PosRepository } from '../storage';
import type {
  ConnectivityMonitor,
  SyncApi,
  SyncRunResult,
  SyncState,
  UploadResponse,
} from './types';

/** How many events go up in one request. */
export const DEFAULT_SYNC_BATCH_SIZE = 50;

/** How long to wait after a failed upload, growing to a cap. The van may be out for hours. */
export const DEFAULT_RETRY_DELAYS_MS = [5_000, 15_000, 60_000, 300_000] as const;

/**
 * After this many failures in a row, send one event per request instead of a batch.
 *
 * If a single event makes the server fall over, a whole batch fails with it and every sale
 * behind it is stuck. Sending them one at a time isolates the bad one: it keeps failing alone,
 * visibly, while the rest get through. Sending alone is only half of that — see
 * `MAX_ISOLATED_SKIPS_PER_RUN`.
 */
const ISOLATE_AFTER_FAILURES = 3;

/**
 * While isolating, how many single events may be set aside in one run.
 *
 * An event sent on its own that still fails is the bad one. It stays queued and is tried again
 * on every later run, but for the rest of this run it is stepped over, because `pending()`
 * always offers the oldest event first and an event that is never got past is an event that
 * blocks every sale behind it — which is the thing isolation mode exists to prevent.
 *
 * The cap is what tells one bad event apart from a server that is simply down: when this many
 * single events have failed, the problem is not one of them, and the run stops and backs off
 * rather than retrying once per queued event on a connection the business pays for by the
 * megabyte.
 */
const MAX_ISOLATED_SKIPS_PER_RUN = 3;

/** A guard against spinning forever inside one run; the leftovers go on the next trigger. */
const MAX_BATCHES_PER_RUN = 100;

/**
 * How long a cached shop list and price list are treated as good enough.
 *
 * The catalogue is a whole snapshot — around 300 shops and the price list — so it is not pulled
 * on every run. Signal on a route flaps, and each return of it triggers a run; without a floor
 * here a van driving through patchy coverage would download the shop list repeatedly on a
 * connection the business pays for by the megabyte.
 *
 * Fifteen minutes is short enough that a price the owner changed in the morning reaches the van
 * within a round of shops, and long enough that flapping costs one download rather than twenty.
 * The counter lives in memory, so opening the app always refreshes: app start is exactly when a
 * worker is most likely to be waiting for today's prices.
 */
export const CATALOGUE_REFRESH_INTERVAL_MS = 15 * 60 * 1000;

/** Cancels a scheduled callback. */
export type CancelTimer = () => void;

export interface Scheduler {
  after(ms: number, fn: () => void): CancelTimer;
}

export interface SyncEngineOptions {
  repository: PosRepository;
  outbox: Outbox;
  api: SyncApi;
  connectivity: ConnectivityMonitor;
  now?: () => number;
  batchSize?: number;
  retryDelaysMs?: readonly number[];
  scheduler?: Scheduler;
  /**
   * Runs online, before anything is uploaded. The returns screen uses it to point a queued
   * return at the product the server has now, when a restart gave that product a new id.
   */
  beforeUpload?: () => Promise<void>;
  /** Injectable so a test does not have to wait a quarter of an hour. */
  catalogueIntervalMs?: number;
}

const realScheduler: Scheduler = {
  after(ms, fn) {
    const handle = setTimeout(fn, ms);
    return () => clearTimeout(handle);
  },
};

/**
 * Gets what happened in the van onto the server, exactly once, without ever losing it.
 *
 * The rules, in the order they matter:
 *
 *  1. **Nothing is deleted, ever.** Not on a 400, not on a 500, not after a hundred failures.
 *     An unsent event is a sale that exists nowhere else in the world.
 *  2. **Only the server's word marks an event sent.** The engine marks exactly the uuids the
 *     server named, never the batch it hopefully posted.
 *  3. **A failed upload changes nothing but the error message.** The queue is untouched, so a
 *     retry — or a crash and a restart — simply sends the same events again, and the server's
 *     `ON CONFLICT DO NOTHING` ignores what it already has.
 *  4. **An event the server refuses is quarantined, not dropped.** It leaves the queue so it
 *     cannot block the sales behind it, and it is listed for a person to deal with.
 *
 * Rule 1 is written down because the reference implementation this replaces deleted pending
 * transactions on 400, 422 and 500 — which turns a server bug into lost money.
 */
export class SyncEngine {
  private readonly now: () => number;
  private readonly batchSize: number;
  private readonly retryDelays: readonly number[];
  private readonly scheduler: Scheduler;
  private readonly catalogueIntervalMs: number;

  private listeners = new Set<() => void>();
  private unsubscribeConnectivity: (() => void) | null = null;
  private cancelRetry: CancelTimer | null = null;
  private inFlight: Promise<SyncRunResult> | null = null;
  private consecutiveFailures = 0;
  /** When the catalogue last arrived. Null until it has, which is what makes the first run pull. */
  private catalogueAt: number | null = null;

  private state: SyncState;

  constructor(private readonly options: SyncEngineOptions) {
    this.now = options.now ?? (() => Date.now());
    this.batchSize = options.batchSize ?? DEFAULT_SYNC_BATCH_SIZE;
    this.retryDelays = options.retryDelaysMs ?? DEFAULT_RETRY_DELAYS_MS;
    this.scheduler = options.scheduler ?? realScheduler;
    this.catalogueIntervalMs = options.catalogueIntervalMs ?? CATALOGUE_REFRESH_INTERVAL_MS;
    this.state = {
      phase: 'idle',
      connected: options.connectivity.isConnected(),
      pending: 0,
      needsAttention: 0,
      lastSyncedAt: null,
      lastAttemptAt: null,
      lastError: null,
      lastUploaded: 0,
      nextRetryAt: null,
    };
  }

  getState = (): SyncState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /**
   * Starts watching. Call once when the app opens.
   *
   * Signal coming back is the trigger that matters: that is the moment a morning's sales can
   * finally go up, and the worker should not have to ask for it.
   */
  async start(): Promise<void> {
    this.unsubscribeConnectivity ??= this.options.connectivity.subscribe((connected) => {
      this.patch({ connected });
      if (connected) void this.syncNow();
      else this.stopWaiting();
    });

    await this.refreshCounts();
    if (this.state.connected) await this.syncNow();
  }

  stop(): void {
    this.unsubscribeConnectivity?.();
    this.unsubscribeConnectivity = null;
    this.stopWaiting();
  }

  /**
   * Uploads everything waiting. Safe to call at any time and from anywhere — the manual retry
   * button, a connectivity change, app start. Calls that arrive while a run is going join it
   * rather than starting a second one, so events are never in two requests at once.
   */
  syncNow(): Promise<SyncRunResult> {
    if (this.inFlight) {
      // A return saved while this run is already finishing would otherwise sit on the phone
      // until the next timer. If anything is still queued when the run ends, send again.
      return this.inFlight.then(async (result) => {
        if (result.error !== null) return result;
        const status = await this.options.repository.getSyncStatus();
        if (status.pending === 0) return result;
        return this.syncNow();
      });
    }
    this.inFlight = this.run().finally(() => {
      this.inFlight = null;
    });
    return this.inFlight;
  }

  /** Re-reads the counts from the database, for a screen that has just opened. */
  async refresh(): Promise<SyncState> {
    await this.refreshCounts();
    return this.state;
  }

  private async run(): Promise<SyncRunResult> {
    this.stopWaiting();
    await this.refreshCounts();

    if (!this.options.connectivity.isConnected()) {
      this.patch({ phase: this.state.pending > 0 ? 'offline' : 'idle' });
      return { uploaded: 0, rejected: 0, pending: this.state.pending, error: null };
    }

    /*
     * Wanted at the start of the run and then carried by the first request that goes out,
     * whatever that request turns out to be. A run with a morning's sales queued gets the
     * snapshot on its first batch; a run with nothing queued still asks, because a device whose
     * cache is empty has nothing to send and everything to receive.
     */
    let catalogueWanted = this.catalogueDue();

    this.patch({ phase: 'syncing', lastUploaded: 0 });

    if (this.options.beforeUpload) {
      try {
        await this.options.beforeUpload();
      } catch {
        // A pre-upload catalogue alignment must not stop queued events from syncing.
      }
    }

    // Returns saved before v2 cannot be accepted: the reason and signature were never stored.
    // Leaving them queued makes every Send now report "accepted none". Drop them so a return
    // captured with the current form can leave the phone.
    const dropped = await this.options.repository.discardUnsyncedLegacyReturns();
    if (dropped > 0) await this.refreshCounts();

    if (catalogueWanted && this.state.pending === 0) {
      /*
       * The bootstrap path, and the only request this engine makes with no events in it. A brand
       * new handheld has no shops and no prices, so it cannot bill anybody; `/sync` is the one
       * call that can tell it, and it has nothing to upload in exchange.
       *
       * A failure here is not recorded against any event — there are none — so it does not touch
       * the retry ladder or `lastError`. The worker is not blocked on it either: the next
       * trigger asks again, and until then the screens show an empty route list, which is
       * already what they show.
       */
      try {
        const response = await this.options.api.upload([], { includeCatalogue: true });
        await this.options.repository.applySyncResult({
          acceptedUuids: response.accepted,
          shops: response.shops,
          products: response.products,
        });
        // Same rule as the batch path: marked from the reply, never from having asked, so a
        // server that answers without the lists is asked again rather than waited on.
        if (response.shops !== undefined || response.products !== undefined) {
          this.catalogueAt = this.now();
        }
      } catch {
        // Nothing was queued and nothing was lost. Left for the next trigger.
      }

      this.patch({ phase: 'idle', lastAttemptAt: new Date(this.now()) });
      return { uploaded: 0, rejected: 0, pending: 0, error: null };
    }

    let uploaded = 0;
    let rejected = 0;
    /**
     * Events that failed on their own in this run. Stepped over for the rest of it so the queue
     * behind them moves; still queued, still counted as pending, tried again on the next run.
     */
    const setAside = new Set<string>();
    let lastError: string | null = null;

    for (let batchNo = 0; batchNo < MAX_BATCHES_PER_RUN; batchNo += 1) {
      // One event at a time once something is clearly wrong, so a single bad event cannot hold
      // up everything else.
      const isolating = this.consecutiveFailures >= ISOLATE_AFTER_FAILURES;
      const limit = isolating ? 1 : this.batchSize;
      const batch = await this.options.outbox.pending(limit, { skipUuids: [...setAside] });
      if (batch.length === 0) break;

      const uuids = batch.map((event) => event.uuid);
      let response: UploadResponse | null = null;
      let failure: string | null = null;

      const includeCatalogue = catalogueWanted;
      // Cleared before the request, so a retry inside this run does not ask twice; restored
      // below if the request never got an answer.
      catalogueWanted = false;

      try {
        response = await this.options.api.upload(batch, { includeCatalogue });
      } catch (error) {
        // Might work later: no signal, a timeout, a 500, a reply that did not parse. The queue
        // is left exactly as it was.
        failure = describe(error);
        // The ask went out with a request that was never answered, so it still stands.
        catalogueWanted = includeCatalogue;
      }

      if (response !== null && includeCatalogue) {
        /*
         * Marked from the reply, not from having asked. A server that answers without the lists
         * — an older build, say — leaves the cache due, so the next run asks again instead of
         * going quiet for fifteen minutes on a catalogue it never received.
         */
        if (response.shops !== undefined || response.products !== undefined) {
          this.catalogueAt = this.now();
        } else {
          catalogueWanted = true;
        }
      }

      if (response !== null) {
        // Confirmations and the refreshed cache land together, so a balance is never counted
        // twice.
        const { confirmed } = await this.options.repository.applySyncResult({
          acceptedUuids: response.accepted,
          shops: response.shops,
          products: response.products,
        });

        const quarantined = await this.options.outbox.recordRejections(response.rejected ?? []);
        // Anything the server neither accepted nor refused stays queued; this just records that
        // we tried, so the screen can show an event that keeps going nowhere.
        await this.options.outbox.recordAttempt(uuids, null);

        uploaded += confirmed;
        rejected += quarantined;

        // Progress is counted from what the database actually changed, never from the length of
        // the server's `accepted` list. A server that keeps naming an event it already has would
        // otherwise keep this loop going, burning requests on a connection that costs money.
        if (confirmed === 0 && quarantined === 0) {
          // The server answered but took nothing. Sending the same batch again immediately would
          // spin, so treat it as a failure.
          failure = 'The server accepted none of the events it was sent.';
        }
      }

      if (failure === null) {
        // Only a clean run from the start means the trouble is over; while something has been
        // set aside, keep sending singly so the next bad event is found rather than batched
        // behind a good one.
        if (setAside.size === 0) this.consecutiveFailures = 0;
        continue;
      }

      this.consecutiveFailures += 1;
      await this.options.outbox.recordAttempt(uuids, failure);
      lastError = failure;

      // One event, sent by itself, that the server will not take: step over it and carry on with
      // the events behind it. Nothing is deleted and nothing is marked — it is simply not the
      // only thing this run is allowed to try.
      const single = batch.length === 1 ? batch[0] : undefined;
      if (isolating && single !== undefined && setAside.size < MAX_ISOLATED_SKIPS_PER_RUN) {
        setAside.add(single.uuid);
        continue;
      }

      break;
    }

    await this.refreshCounts();

    if (lastError !== null) {
      this.scheduleRetry();
      this.patch({
        lastAttemptAt: new Date(this.now()),
        lastError,
        lastUploaded: uploaded,
      });
      return { uploaded, rejected, pending: this.state.pending, error: lastError };
    }

    this.patch({
      phase: 'idle',
      lastAttemptAt: new Date(this.now()),
      lastError: null,
      lastUploaded: uploaded,
      nextRetryAt: null,
    });

    return { uploaded, rejected, pending: this.state.pending, error: null };
  }

  /**
   * Whether this run should ask for the shop list and the price list.
   *
   * Null means the app has just opened and has never had them — a fresh device, or a restart —
   * and that always asks. After that it is a plain interval.
   */
  private catalogueDue(): boolean {
    if (this.catalogueAt === null) return true;
    return this.now() - this.catalogueAt >= this.catalogueIntervalMs;
  }

  private scheduleRetry(): void {
    const index = Math.min(this.consecutiveFailures - 1, this.retryDelays.length - 1);
    const delay = this.retryDelays[Math.max(index, 0)] ?? 0;

    this.stopWaiting();
    this.cancelRetry = this.scheduler.after(delay, () => {
      this.cancelRetry = null;
      if (this.options.connectivity.isConnected()) void this.syncNow();
      else this.patch({ phase: 'offline', nextRetryAt: null });
    });

    this.patch({ phase: 'retrying', nextRetryAt: new Date(this.now() + delay) });
  }

  private stopWaiting(): void {
    this.cancelRetry?.();
    this.cancelRetry = null;
    if (this.state.nextRetryAt !== null) this.patch({ nextRetryAt: null });
  }

  private async refreshCounts(): Promise<void> {
    const status = await this.options.repository.getSyncStatus();
    this.patch({
      connected: this.options.connectivity.isConnected(),
      pending: status.pending,
      needsAttention: status.needsAttention,
      lastSyncedAt: status.lastSyncedAt,
    });
  }

  private patch(next: Partial<SyncState>): void {
    this.state = { ...this.state, ...next };
    this.listeners.forEach((listener) => listener());
  }
}

function describe(error: unknown): string {
  if (error instanceof Error && error.message.length > 0) return error.message;
  return 'The upload failed for an unknown reason.';
}
