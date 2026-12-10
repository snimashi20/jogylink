'use client';

import { useState, type FormEvent } from 'react';
import {
  PROBLEM_REASON_LABELS,
  PROBLEM_REASONS,
  type ProblemReason,
  type ProblemResolution,
  type WebOrderResponse,
} from '@jogylink/shared';
import { Button, FormField, Modal } from '@jogylink/ui';
import { ApiError, callApi } from '../../../lib/client-api';
import { formatRs } from '../../../lib/format';

type Props = {
  order: WebOrderResponse;
  onClose: () => void;
  onDone: () => void;
};

/**
 * A8 — record a customer's problem with a delivered order (policies page: report within 48 hours
 * with photos). For food the pack usually does not come back: choose what was wrong, which items,
 * and settle it with a refund or a free replacement.
 */
export function ProblemDialog({ order, onClose, onDone }: Props) {
  const [reason, setReason] = useState<ProblemReason>('damaged');
  const [resolution, setResolution] = useState<ProblemResolution>('replacement');
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState('');
  const [saving, setSaving] = useState(false);

  const chosen = order.lines.filter((l) => (quantities[l.productId] ?? 0) > 0);
  const suggestedRefund = chosen.reduce(
    (s, l) => s + l.unitPrice * (quantities[l.productId] ?? 0),
    0,
  );

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const form = new FormData(event.currentTarget);
    const next: Record<string, string> = {};
    if (chosen.length === 0) next.lines = 'Choose at least one item and how many.';
    const refundAmount = Number(form.get('refundAmount'));
    if (resolution === 'refund' && !(refundAmount > 0)) {
      next.refundAmount = 'Enter the refund amount.';
    }
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    setSaving(true);
    setMessage('');
    try {
      await callApi('POST', `/web-orders/${order.id}/problems`, {
        reason,
        lines: chosen.map((l) => ({ productId: l.productId, quantity: quantities[l.productId] })),
        note: String(form.get('note') ?? ''),
        resolution,
        ...(resolution === 'refund' ? { refundAmount } : {}),
      });
      onDone();
    } catch (err) {
      setMessage(
        err instanceof ApiError && (err.status === 409 || err.status === 400) && err.message
          ? err.message
          : err instanceof ApiError && err.status === 0
            ? err.message
            : 'The problem was not saved. Try again.',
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
      title={`Record a problem: ${order.orderNumber}`}
      description="What the customer reported (with photos), and how you will settle it."
    >
      <form noValidate onSubmit={submit} className="flex flex-col gap-4">
        <fieldset>
          <legend className="text-body font-semibold">What was wrong?</legend>
          <div className="mt-2 flex flex-wrap gap-3">
            {PROBLEM_REASONS.map((r) => (
              <label key={r} className="inline-flex items-center gap-2 text-body">
                <input
                  type="radio"
                  name="reason"
                  checked={reason === r}
                  onChange={() => setReason(r)}
                  className="h-5 w-5"
                />
                {PROBLEM_REASON_LABELS[r]}
              </label>
            ))}
          </div>
        </fieldset>

        <fieldset>
          <legend className="text-body font-semibold">Which items, and how many?</legend>
          <ul className="mt-2 space-y-2">
            {order.lines.map((l) => (
              <li key={l.productId} className="flex items-center justify-between gap-3">
                <label htmlFor={`qty-${l.productId}`} className="text-body">
                  {l.productName}{' '}
                  <span className="text-caption text-stone">
                    (ordered {l.quantity} × {formatRs(l.unitPrice)})
                  </span>
                </label>
                <input
                  id={`qty-${l.productId}`}
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={l.quantity}
                  value={quantities[l.productId] ?? 0}
                  onChange={(e) =>
                    setQuantities((q) => ({
                      ...q,
                      [l.productId]: Math.max(0, Math.min(l.quantity, Number(e.target.value) || 0)),
                    }))
                  }
                  className="h-11 w-20 rounded-control border border-border px-2 text-right tabular-nums"
                />
              </li>
            ))}
          </ul>
          {errors.lines && (
            <p role="alert" className="mt-1 text-caption text-alarm">
              {errors.lines}
            </p>
          )}
        </fieldset>

        <fieldset>
          <legend className="text-body font-semibold">How will you settle it?</legend>
          <div className="mt-2 flex flex-wrap gap-4">
            <label className="inline-flex items-center gap-2 text-body">
              <input
                type="radio"
                name="resolution"
                checked={resolution === 'replacement'}
                onChange={() => setResolution('replacement')}
                className="h-5 w-5"
              />
              Free replacement
            </label>
            <label className="inline-flex items-center gap-2 text-body">
              <input
                type="radio"
                name="resolution"
                checked={resolution === 'refund'}
                onChange={() => setResolution('refund')}
                className="h-5 w-5"
              />
              Refund
            </label>
          </div>
        </fieldset>

        {resolution === 'refund' && (
          <FormField
            key={suggestedRefund}
            name="refundAmount"
            label="Refund amount (Rs)"
            type="number"
            inputMode="decimal"
            required
            defaultValue={suggestedRefund > 0 ? suggestedRefund.toFixed(2) : ''}
            helperText="Filled in from the items chosen. Add the delivery charge only if the whole order was wrong."
            error={errors.refundAmount}
          />
        )}

        <FormField
          name="note"
          label="Note"
          helperText="Optional, e.g. what the photo showed."
          maxLength={500}
        />

        {message && (
          <p role="alert" className="text-caption text-alarm">
            {message}
          </p>
        )}
        <div className="mt-2 flex justify-end gap-3">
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
            Record problem
          </Button>
        </div>
      </form>
    </Modal>
  );
}
