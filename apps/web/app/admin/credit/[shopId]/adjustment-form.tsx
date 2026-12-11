'use client';

import { useRef, useState, type FormEvent } from 'react';
import {
  PostedEntryResponseSchema,
  RecordAdjustmentSchema,
  type RecordAdjustment,
  type ShopLedgerResponse,
} from '@jogylink/shared';
import { Button, FormField, Modal } from '@jogylink/ui';
import { ApiError, callApi } from '../../../../lib/client-api';
import { describeBalance } from '../../../../lib/credit-display';

interface Props {
  ledger: Pick<ShopLedgerResponse, 'shopId' | 'name' | 'balance'>;
  onClose: () => void;
  onResult: (message: string) => void;
}

export function AdjustmentForm({ ledger, onClose, onResult }: Props) {
  const [direction, setDirection] = useState('');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const [sourceUuid] = useState(() => crypto.randomUUID());
  // Keep the exact request on an uncertain response, including its reason and idempotency key.
  const [attempt, setAttempt] = useState<RecordAdjustment | null>(null);
  const sending = useRef(false);

  function close() {
    if (sending.current) return;
    if (attempt) onResult('Check the statement for this adjustment before entering it again.');
    else onClose();
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (sending.current) return;
    let body = attempt;
    if (!body) {
      if (direction !== 'increase' && direction !== 'decrease') {
        setError('Choose whether the shop should owe more or less.');
        return;
      }
      if (!/^\d+(\.\d{1,2})?$/.test(amount.trim()) || Number(amount) <= 0) {
        setError('Enter an amount greater than zero with up to two decimal places.');
        return;
      }
      if (!reason.trim()) {
        setError('Enter the reason for this adjustment.');
        return;
      }
      const parsed = RecordAdjustmentSchema.safeParse({
        shopId: ledger.shopId,
        amount: Number(amount) * (direction === 'increase' ? 1 : -1),
        sourceUuid,
        note: reason.trim(),
      });
      if (!parsed.success) {
        setError('Check the adjustment amount and reason.');
        return;
      }
      body = parsed.data;
      setAttempt(body);
    }
    sending.current = true;
    setPending(true);
    setError('');
    try {
      const result = PostedEntryResponseSchema.parse(
        await callApi('POST', '/credit/adjustments', body),
      );
      onResult(
        `${result.created ? 'Adjustment recorded' : 'Adjustment already recorded'}. ${describeBalance(result.balance)}.`,
      );
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        onResult(
          'An entry already uses this adjustment reference. Check the statement before making another correction.',
        );
      } else if (
        err instanceof ApiError &&
        err.status >= 400 &&
        err.status < 500 &&
        err.status !== 408
      ) {
        // After an uncertain earlier attempt, even a rejected retry cannot clear that uncertainty.
        if (!attempt) setAttempt(null);
        setError(
          err.status === 403
            ? 'Only the owner can adjust a balance.'
            : err.message || 'The server declined this adjustment. Check the details.',
        );
      } else {
        setError(
          'The server has not confirmed the adjustment. Retry to check or record the same entry.',
        );
      }
    } finally {
      sending.current = false;
      setPending(false);
    }
  }

  return (
    <Modal
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
      title={`Adjust balance for ${ledger.name}`}
      description={`${describeBalance(ledger.balance)} before this adjustment. Your reason will appear on the statement.`}
    >
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <fieldset disabled={Boolean(attempt)} className="flex flex-col gap-4">
          <label className="flex flex-col gap-1 text-body font-semibold">
            Balance change
            <select
              required
              value={direction}
              onChange={(event) => setDirection(event.target.value)}
              className="min-h-11 rounded border border-sand bg-white px-3"
            >
              <option value="">Choose a direction</option>
              <option value="increase">Increase what the shop owes</option>
              <option value="decrease">Decrease what the shop owes</option>
            </select>
          </label>
          <FormField
            label="Adjustment amount (Rs)"
            required
            inputMode="decimal"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
          />
          <FormField
            label="Reason"
            required
            maxLength={500}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
        </fieldset>
        {error && (
          <p role="alert" className="text-caption text-alarm">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-3">
          {pending ? (
            <Button variant="secondary" disabled disabledReason="Recording the adjustment">
              Close
            </Button>
          ) : (
            <Button variant="secondary" onClick={close}>
              Close
            </Button>
          )}
          <Button type="submit" loading={pending} loadingLabel="Recording…">
            {attempt ? 'Retry adjustment' : 'Record adjustment'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
