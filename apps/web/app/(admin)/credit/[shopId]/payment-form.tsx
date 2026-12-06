'use client';

import { useEffect, useRef, useState, type FormEvent, type ReactElement } from 'react';
import { PostedEntryResponseSchema } from '@jogylink/shared';
import { Button, FormField, Modal } from '@jogylink/ui';
import { ApiError, callApi } from '../../../../lib/client-api';
import { describeBalance, paymentProblem } from '../../../../lib/credit-display';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  shopId: string;
  shopName: string;
  /** What the shop owes before this payment, so the form can offer "settle in full". */
  balance: number;
  onRecorded: (balance: number) => void;
  /**
   * This form's key is already in the ledger against a DIFFERENT payment, so the statement on
   * screen is out of date and the owner is about to be sent to read it. Re-read the ledger.
   */
  onConflict: () => void;
}

/**
 * A9 — record a payment the owner collected.
 *
 * THE IDEMPOTENCY KEY IS THE POINT OF THIS FORM. A `sourceUuid` is generated once when the form
 * opens and reused for every attempt, so a double-tap, a slow connection or a retry after a
 * timeout all post the SAME payment. The API answers `created: false` for a repeat, returning
 * the entry already in the ledger and the balance either way, which is why a retry shows success
 * rather than an error: the money did reach the ledger, the first time.
 *
 * A new key is generated only when the form is opened again, which is a genuinely new payment.
 */
export function PaymentForm({
  open,
  onOpenChange,
  shopId,
  shopName,
  balance,
  onRecorded,
  onConflict,
}: Props): ReactElement {
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const sourceUuid = useRef<string>('');
  const wasOpen = useRef(false);

  /*
   * Only an OPENING starts a new payment. Reacting to `balance` as well would hand a retry a
   * fresh key whenever the statement behind the form is re-read — which is exactly what happens
   * after a timed-out attempt — and the same money could then reach the ledger twice.
   */
  useEffect(() => {
    if (open && !wasOpen.current) {
      setAmount(balance > 0 ? balance.toFixed(2) : '');
      setNote('');
      setError(null);
      setFormError(null);
      setPending(false);
      sourceUuid.current = crypto.randomUUID();
    }
    wasOpen.current = open;
  }, [open, balance]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending) return;

    const problem = paymentProblem(amount);
    if (problem) {
      setError(problem);
      return;
    }

    setError(null);
    setFormError(null);
    setPending(true);
    try {
      const response = PostedEntryResponseSchema.parse(
        await callApi('POST', '/credit/payments', {
          shopId,
          amount: Number(amount.trim()),
          sourceUuid: sourceUuid.current,
          note: note.trim() === '' ? null : note.trim(),
        }),
      );
      onRecorded(response.balance);
      onOpenChange(false);
    } catch (caught) {
      const status = caught instanceof ApiError ? caught.status : -1;
      if (status === 403) {
        setFormError('Only the owner can record a payment. Sign in as the owner and try again.');
      } else if (status === 404) {
        setFormError('This shop no longer exists. Go back to the ledger and open it again.');
      } else if (status === 409) {
        /*
         * The key is in the ledger already, against a different amount: an earlier attempt from
         * this form DID reach the server, even if its answer did not come back. Nothing was
         * posted now. Recording again under a fresh key would credit the shop twice, so send the
         * owner to the statement instead of inviting a retry.
         */
        setFormError(
          'A payment from this form was already recorded, for a different amount. Nothing was ' +
            'recorded just now. Close this and check the statement before recording another.',
        );
        onConflict();
      } else if (status === 0) {
        /*
         * The request never left the browser, so nothing was posted. Saying "try again" is safe
         * here, and the same key is reused if they do — one payment either way.
         */
        setFormError(
          caught instanceof ApiError
            ? caught.message
            : 'Could not reach the server. Check the connection and try again.',
        );
      } else {
        setFormError('Could not record this payment. Try again; it cannot be recorded twice.');
      }
      setPending(false);
    }
  }

  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        if (!pending) onOpenChange(next);
      }}
      title={`Record a payment from ${shopName}`}
      description={`${describeBalance(balance)} before this payment. The ledger keeps every payment; a mistake is corrected with an adjustment, not by deleting it.`}
    >
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <FormField
          label="Amount received (Rs)"
          required
          inputMode="decimal"
          autoFocus
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
          error={error ?? undefined}
          helperText={
            balance > 0
              ? 'Filled in with the full balance. Change it for a part payment.'
              : 'A shop with nothing owing can still pay in advance.'
          }
        />
        <FormField
          label="Note"
          value={note}
          maxLength={500}
          onChange={(event) => setNote(event.target.value)}
          helperText="Optional, for example a receipt number or who collected it."
        />

        {formError ? (
          <p role="alert" className="text-caption text-alarm">
            {formError}
          </p>
        ) : null}

        <div className="mt-2 flex justify-end gap-3">
          {pending ? (
            <Button
              variant="secondary"
              disabled
              disabledReason="Please wait while this payment is recorded."
            >
              Cancel
            </Button>
          ) : (
            <Button variant="secondary" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
          )}
          <Button type="submit" loading={pending} loadingLabel="Recording…">
            Record payment
          </Button>
        </div>
      </form>
    </Modal>
  );
}
