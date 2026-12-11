'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  PROBLEM_REASON_LABELS,
  WebOrderProblemListSchema,
  type WebOrderProblem,
  type WebOrderResponse,
} from '@jogylink/shared';
import { Button, FormField, Modal } from '@jogylink/ui';
import { BUSINESS_TIMEZONE } from '../../../lib/date-range';
import { ApiError, callApi } from '../../../lib/client-api';
import { formatRs } from '../../../lib/format';
import { ProblemDialog } from './problem-dialog';

const date = (d: Date) =>
  d.toLocaleDateString('en-GB', { dateStyle: 'medium', timeZone: BUSINESS_TIMEZONE });

function outcome(p: WebOrderProblem): string {
  if (p.resolution === 'refund') {
    return p.status === 'done'
      ? `Refunded ${formatRs(p.refundAmount ?? 0)}`
      : `Refund ${formatRs(p.refundAmount ?? 0)} to send`;
  }
  return p.status === 'done' ? 'Replacement sent' : 'Replacement to send';
}

/** "Mark refunded" / "Mark replacement sent": settles the problem and texts the customer. */
function DoneDialog({
  problem,
  orderNumber,
  onClose,
  onDone,
}: {
  problem: WebOrderProblem;
  orderNumber: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const refund = problem.resolution === 'refund';

  async function confirm(form: FormData) {
    if (saving) return;
    setSaving(true);
    setMessage('');
    try {
      await callApi('PATCH', `/web-orders/problems/${problem.id}/done`, {
        reference: String(form.get('reference') ?? ''),
      });
      onDone();
    } catch (err) {
      setMessage(
        err instanceof ApiError && err.status === 409
          ? 'This problem was already settled. Close this and look again.'
          : err instanceof ApiError && err.status === 0
            ? err.message
            : 'The change was not saved. Try again.',
      );
      setSaving(false);
    }
  }

  return (
    <Modal
      open
      onOpenChange={(open) => {
        if (!open && !saving) onClose();
      }}
      title={refund ? `Mark refunded: ${orderNumber}?` : `Mark replacement sent: ${orderNumber}?`}
      description={
        refund
          ? `Only after you have sent ${formatRs(problem.refundAmount ?? 0)} (PayHere for a card payment, bank transfer for cash on delivery). The customer gets an SMS.`
          : 'Only after the replacement has left with a delivery. The customer gets an SMS.'
      }
    >
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void confirm(new FormData(e.currentTarget));
        }}
        className="flex flex-col gap-4"
      >
        {refund && (
          <FormField
            name="reference"
            label="Refund reference"
            required
            helperText="Enter the bank transfer or PayHere reference."
            maxLength={100}
          />
        )}
        {message && (
          <p role="alert" className="text-caption text-alarm">
            {message}
          </p>
        )}
        <div className="flex justify-end gap-3">
          {saving ? (
            <Button variant="secondary" disabled disabledReason="Please wait, saving">
              Back
            </Button>
          ) : (
            <Button variant="secondary" onClick={onClose}>
              Back
            </Button>
          )}
          <Button type="submit" loading={saving} loadingLabel="Saving…">
            {refund ? 'Mark refunded' : 'Mark replacement sent'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

type Props = { order: WebOrderResponse; onNotice: (message: string) => void };

/** A8 — customer problems on a delivered order, and the button to record a new one. */
export function OrderProblems({ order, onNotice }: Props) {
  const [problems, setProblems] = useState<WebOrderProblem[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [recording, setRecording] = useState(false);
  const [settling, setSettling] = useState<WebOrderProblem | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await callApi('GET', `/web-orders/${order.id}/problems`);
      setProblems(WebOrderProblemListSchema.parse(data));
      setLoadError(false);
    } catch {
      setLoadError(true);
    }
  }, [order.id]);

  useEffect(() => {
    if (order.status === 'delivered') void load();
  }, [order.status, load]);

  if (order.status !== 'delivered') return null;

  return (
    <section aria-labelledby="problems-heading" className="mt-6 border-t border-sand pt-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 id="problems-heading" className="text-h3 font-semibold">
          Customer problems
        </h3>
        <Button variant="secondary" onClick={() => setRecording(true)}>
          Record a problem
        </Button>
      </div>

      {loadError ? (
        <p role="alert" className="mt-2 text-caption text-alarm">
          Could not load the problems for this order.
        </p>
      ) : problems === null ? null : problems.length === 0 ? (
        <p className="mt-2 text-body text-stone">
          None. If the customer reports a damaged, wrong, missing or expired item (with photos,
          within 48 hours), record it here.
        </p>
      ) : (
        <ul aria-label="Problems on this order" className="mt-3 space-y-3">
          {problems.map((p) => (
            <li
              key={p.id}
              className={`rounded-card border p-4 ${p.status === 'open' ? 'border-act' : 'border-sand'}`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold">{PROBLEM_REASON_LABELS[p.reason]}</span>
                <span className="text-caption text-stone">{date(p.createdAt)}</span>
              </div>
              <p className="mt-1 text-body">
                {p.lines.map((l) => `${l.productName} × ${l.quantity}`).join(', ')}
              </p>
              {p.note ? <p className="mt-1 text-body text-stone">{p.note}</p> : null}
              <div className="mt-2 flex flex-wrap items-center gap-3">
                <span
                  className={`rounded-full px-2 py-0.5 text-caption font-semibold ${
                    p.status === 'open' ? 'bg-act/15 text-act' : 'bg-safe/15 text-safe'
                  }`}
                >
                  {outcome(p)}
                </span>
                {p.reference ? (
                  <span className="text-caption text-stone">Reference: {p.reference}</span>
                ) : null}
                {p.status === 'open' && (
                  <Button variant="primary" onClick={() => setSettling(p)}>
                    {p.resolution === 'refund' ? 'Mark refunded' : 'Mark replacement sent'}
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      {recording && (
        <ProblemDialog
          order={order}
          onClose={() => setRecording(false)}
          onDone={() => {
            setRecording(false);
            onNotice(`Problem recorded for ${order.orderNumber}.`);
            void load();
          }}
        />
      )}
      {settling && (
        <DoneDialog
          problem={settling}
          orderNumber={order.orderNumber}
          onClose={() => setSettling(null)}
          onDone={() => {
            onNotice(
              settling.resolution === 'refund'
                ? `Refund for ${order.orderNumber} marked as sent. The customer gets an SMS.`
                : `Replacement for ${order.orderNumber} marked as sent. The customer gets an SMS.`,
            );
            setSettling(null);
            void load();
          }}
        />
      )}
    </section>
  );
}
