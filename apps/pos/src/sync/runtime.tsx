import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import {
  openDeviceDatabase,
  Outbox,
  SqlitePosRepository,
  type PosRepository,
  type RejectedEvent,
  type SqliteDriver,
} from '../storage';
import {
  setPosBillingRepository,
  getPosBillingRepository,
  type PosBillingRepository,
} from '../billing/repository';
import { OutboxBillingRepository } from '../billing/outbox-repository';
import { auth, authorizedFetch } from '../auth';
import { alignUnsyncedReturns } from '../returns/align-returns';
import { createSyncApi } from './api';
import { createNetInfoMonitor } from './netinfo';
import { SyncEngine } from './engine';
import { setUnsentCountReader } from './guard';
import type { SyncRunResult, SyncState } from './types';

/**
 * M6 — where the offline stack is actually switched on.
 *
 * Until this ran, the storage layer, the outbox and the sync engine existed and were tested but
 * nothing in the app imported them: sales lived in memory and died with the process. This module
 * opens the real database, puts the outbox-backed repository in front of the billing screens and
 * starts the engine, so a sale made with no signal is on the phone's disk before the worker sees
 * the receipt.
 *
 * It is deliberately forgiving about failing to start. The POS is used on cheap Android handhelds
 * and a database that will not open is a real possibility; when that happens the app keeps
 * working on whatever repository was already installed and the sync screen says plainly that the
 * device store is unavailable, rather than the app refusing to sell anything.
 */

export type SyncRuntimeStatus = 'starting' | 'ready' | 'unavailable';

export interface SyncRuntime {
  status: SyncRuntimeStatus;
  /** Why the device store could not be opened. Only set when status is 'unavailable'. */
  problem: string | null;
  state: SyncState;
  /** Uploads everything waiting now. Resolves when the run finishes. */
  syncNow: () => Promise<SyncRunResult>;
  /** The events the server refused, newest first. */
  rejected: RejectedEvent[];
  /** Puts refused events back in the queue. Only ever from a person pressing the button. */
  retryRejected: (uuids?: readonly string[]) => Promise<number>;
  /** Re-reads the refused list and the counts from the database. */
  refresh: () => Promise<void>;
}

const IDLE_STATE: SyncState = {
  phase: 'idle',
  connected: true,
  pending: 0,
  needsAttention: 0,
  lastSyncedAt: null,
  lastAttemptAt: null,
  lastError: null,
  lastUploaded: 0,
  nextRetryAt: null,
};

const UNAVAILABLE: SyncRuntime = {
  status: 'starting',
  problem: null,
  state: IDLE_STATE,
  syncNow: async () => ({ uploaded: 0, rejected: 0, pending: 0, error: null }),
  rejected: [],
  retryRejected: async () => 0,
  refresh: async () => undefined,
};

const Context = createContext<SyncRuntime>(UNAVAILABLE);

/**
 * The one device store the signed-in app is using. Return screens must write here, not open a
 * second database: a second file never reaches the engine that uploads to the server, so the
 * admin returns page stays unchanged.
 */
let liveDevice: {
  repository: PosRepository;
  syncNow: () => Promise<SyncRunResult>;
} | null = null;

export function getLiveDevice(): {
  repository: PosRepository;
  syncNow: () => Promise<SyncRunResult>;
} | null {
  return liveDevice;
}

/** M5's own repository, kept so a remount never wraps a wrapper. See the note in the effect. */
let baseBilling: PosBillingRepository | null = null;

interface Started {
  db: SqliteDriver;
  repository: PosRepository;
  engine: SyncEngine;
}

export interface SyncProviderProps {
  children: ReactNode;
  /** Injectable for the tests, which have neither expo-sqlite nor a network. */
  start?: () => Promise<Started>;
}

async function startRealRuntime(): Promise<Started> {
  const db = await openDeviceDatabase();
  const outbox = new Outbox(db);
  const repository = new SqlitePosRepository(db, { outbox });
  const engine = new SyncEngine({
    repository,
    outbox,
    api: createSyncApi(),
    connectivity: createNetInfoMonitor(),
    beforeUpload: async () => {
      await alignUnsyncedReturns(repository, (path) => authorizedFetch(path));
    },
  });
  return { db, repository, engine };
}

/**
 * Opens the device store once, for the whole signed-in app.
 *
 * The provider sits inside the sign-in wall on purpose: uploading needs the worker's token, and
 * there is nothing to sync for somebody who has not signed in.
 */
export function SyncProvider({ children, start = startRealRuntime }: SyncProviderProps) {
  const [started, setStarted] = useState<Started | null>(null);
  const [status, setStatus] = useState<SyncRuntimeStatus>('starting');
  const [problem, setProblem] = useState<string | null>(null);
  const [rejected, setRejected] = useState<RejectedEvent[]>([]);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    let engine: SyncEngine | null = null;
    let repository: PosRepository | null = null;

    void (async () => {
      try {
        const runtime = await start();
        if (!mounted.current) {
          runtime.engine.stop();
          await runtime.db.close().catch(() => undefined);
          return;
        }
        engine = runtime.engine;

        /*
         * The billing screens keep their own repository for reads — the van catalogue needs
         * batches and expiry stages, which the sync contract does not carry yet (raised with M4
         * and M2). Writes are wrapped so that every sale, payment and return lands in the outbox
         * on this device before anything is reported as saved.
         *
         * `baseBilling` is remembered module-wide so that remounting this provider — a navigation
         * away and back, or a fast refresh in development — rewraps M5's repository instead of
         * wrapping the previous wrapper and writing each sale through two layers.
         */
        const current = getPosBillingRepository();
        if (!(current instanceof OutboxBillingRepository)) baseBilling = current;
        setPosBillingRepository(
          new OutboxBillingRepository({
            base: baseBilling ?? current,
            device: runtime.repository,
            engine: runtime.engine,
            currentUserId: () => {
              const state = auth.getState();
              return state.status === 'signed-in' ? state.user.id : null;
            },
          }),
        );

        // The sign-out guard: a worker must not be able to sign out over unsent sales.
        setUnsentCountReader(() => runtime.repository.getUnsentCount());

        repository = runtime.repository;
        liveDevice = {
          repository: runtime.repository,
          syncNow: () => runtime.engine.syncNow(),
        };
        setStarted(runtime);
        setStatus('ready');
        await runtime.engine.start();
        const refused = await runtime.repository.getRejectedEvents();
        if (mounted.current) setRejected(refused);
      } catch (error) {
        if (!mounted.current) return;
        setStatus('unavailable');
        setProblem(
          error instanceof Error
            ? `The offline store could not be opened: ${error.message}`
            : 'The offline store could not be opened.',
        );
      }
    })();

    return () => {
      mounted.current = false;
      if (repository && liveDevice?.repository === repository) liveDevice = null;
      engine?.stop();
      setUnsentCountReader(null);
    };
  }, [start]);

  const engine = started?.engine ?? null;
  const state = useSyncExternalStore(
    engine ? engine.subscribe : noopSubscribe,
    engine ? engine.getState : () => IDLE_STATE,
    engine ? engine.getState : () => IDLE_STATE,
  );

  const value = useMemo<SyncRuntime>(() => {
    if (!started) return { ...UNAVAILABLE, status, problem, state };

    const refresh = async () => {
      await started.engine.refresh();
      const refused = await started.repository.getRejectedEvents();
      if (mounted.current) setRejected(refused);
    };

    return {
      status,
      problem,
      state,
      rejected,
      syncNow: async () => {
        const result = await started.engine.syncNow();
        const refused = await started.repository.getRejectedEvents();
        if (mounted.current) setRejected(refused);
        return result;
      },
      retryRejected: async (uuids) => {
        const moved = await started.repository.retryRejected(uuids);
        await refresh();
        void started.engine.syncNow();
        return moved;
      },
      refresh,
    };
  }, [started, status, problem, state, rejected]);

  return <Context.Provider value={value}>{children}</Context.Provider>;
}

function noopSubscribe(): () => void {
  return () => undefined;
}

/** The live sync state for a screen. */
export function useSync(): SyncRuntime {
  return useContext(Context);
}
