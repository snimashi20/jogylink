'use client';

import { useMemo, useState } from 'react';
import {
  allowedOutcomes,
  type StockAlertListResponse,
  type StockAlertOutcome,
  type StockAlertResponse,
} from '@jogylink/shared';
import { Button, Modal } from '@jogylink/ui';
import { AlertPanel, alertRowFromStockAlert } from '../../../../components/m3';
import { ApiError, callApi } from '../../../../lib/client-api';

/** What each outcome means, in the words the owner sees (spec §9.2). */
const OUTCOME_LABEL: Record<StockAlertOutcome, string> = {
  marked_sell_first: 'Sell first — put this batch at the front',
  discount_decided: 'Discount — I have decided a price cut',
  claim_started: 'Return to supplier — start a claim',
  quarantined: 'Quarantine — set it aside',
  write_off: 'Write off — it cannot be sold',
  po_created: 'Order placed',
};

export interface ExpiryAlertsViewProps {
  initialAlerts: readonly StockAlertResponse[];
  /** All open expiry alerts, which can be more than were loaded. */
  total: number;
  /** Today in Colombo (`YYYY-MM-DD`), worked out by the server so days left match the API. */
  today: string;
}

export function ExpiryAlertsView({ initialAlerts, total, today }: ExpiryAlertsViewProps) {
  const [alerts, setAlerts] = useState(initialAlerts);
  const [remaining, setRemaining] = useState(total);
  const [selected, setSelected] = useState<StockAlertResponse | null>(null);
  const [outcome, setOutcome] = useState<StockAlertOutcome | ''>('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const day = today;
  const rows = useMemo(
    () => alerts.map((a) => alertRowFromStockAlert(a, day, () => ({ onClick: () => open(a) }))),
    // `open` only sets state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [alerts, day],
  );

  function open(alert: StockAlertResponse) {
    setSelected(alert);
    setOutcome('');
    setNote('');
    setError(null);
  }

  async function save() {
    if (!selected || !outcome) {
      setError('Choose what you decided to do.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await callApi('POST', `/stock-alerts/${selected.id}/outcome`, {
        outcome,
        note: note.trim() || null,
      });
      setAlerts((list) => list.filter((a) => a.id !== selected.id));
      setRemaining((n) => Math.max(0, n - 1));
      setMessage(`${selected.productName}: decision recorded.`);
      setSelected(null);
    } catch (err) {
      setError(err instanceof ApiError && err.message ? err.message : 'Could not save. Try again.');
    } finally {
      setBusy(false);
    }
  }

  async function recalculate() {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await callApi('POST', '/stock-alerts/recalculate', {});
      const fresh = await callApi<StockAlertListResponse>(
        'GET',
        '/stock-alerts?type=expiry&status=open&pageSize=100',
      );
      setAlerts(fresh.items);
      setRemaining(fresh.total);
      setMessage('Alerts refreshed.');
    } catch (err) {
      setError(
        err instanceof ApiError && err.message ? err.message : 'Could not refresh the alerts.',
      );
    } finally {
      setBusy(false);
    }
  }

  const choices = selected ? allowedOutcomes(selected) : [];

  return (
    <main className="mx-auto max-w-4xl px-4 py-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-h1 font-bold text-charcoal">Expiry alerts</h1>
          <p className="mt-1 text-body text-stone">
            Batches that need a decision, most urgent first. An alert stays here until you record
            what you decided.
          </p>
        </div>
        <Button variant="secondary" loading={busy && !selected} onClick={() => void recalculate()}>
          Refresh alerts
        </Button>
      </div>

      {message ? (
        <p
          role="status"
          className="mt-4 rounded-card bg-safe/10 p-3 text-body font-semibold text-safe"
        >
          {message}
        </p>
      ) : null}
      {error && !selected ? (
        <p
          role="alert"
          className="mt-4 rounded-card bg-alarm/10 p-3 text-body font-semibold text-alarm"
        >
          {error}
        </p>
      ) : null}

      <div className="mt-6">
        <AlertPanel
          title={`Open expiry alerts (${remaining})`}
          rows={rows}
          limit={100}
          emptyText="No batches need a decision. New alerts are raised every night at 00:05."
        />
        {remaining > alerts.length ? (
          <p className="mt-2 text-caption text-stone">
            Showing the {alerts.length} most urgent of {remaining}.
          </p>
        ) : null}
      </div>

      <Modal
        open={selected !== null}
        onOpenChange={(isOpen) => {
          if (!isOpen) setSelected(null);
        }}
        title={selected ? `What will you do with ${selected.productName}?` : 'Decision'}
        description={
          selected?.batchCode ? `Batch ${selected.batchCode}. Your choice is recorded.` : undefined
        }
        footer={
          <>
            <Button variant="secondary" onClick={() => setSelected(null)}>
              Not now
            </Button>
            <Button variant="primary" loading={busy} onClick={() => void save()}>
              Record decision
            </Button>
          </>
        }
      >
        <fieldset className="flex flex-col gap-2">
          <legend className="sr-only">Decision</legend>
          {choices.map((c) => (
            <label key={c} className="flex items-start gap-2 text-body text-charcoal">
              <input
                type="radio"
                name="expiry-outcome"
                value={c}
                checked={outcome === c}
                onChange={() => setOutcome(c)}
                className="mt-1"
              />
              {OUTCOME_LABEL[c]}
            </label>
          ))}
        </fieldset>
        <label htmlFor="expiry-note" className="mt-4 block text-body font-semibold text-charcoal">
          Note (optional)
        </label>
        <textarea
          id="expiry-note"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          rows={2}
          maxLength={500}
          className="mt-1 w-full rounded-control border border-sand p-2 text-body"
        />
        {error ? (
          <p role="alert" className="mt-2 text-caption font-semibold text-alarm">
            {error}
          </p>
        ) : null}
      </Modal>
    </main>
  );
}
