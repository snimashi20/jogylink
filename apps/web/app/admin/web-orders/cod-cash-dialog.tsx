'use client';

import { useState } from 'react';
import type { CodCashStatus, WebOrderResponse } from '@jogylink/shared';
import { Button, Modal } from '@jogylink/ui';
import { formatRs } from '../../../lib/format';
import { ApiError, callApi } from '../../../lib/client-api';

/** The button text for each COD cash step. */
export const COD_CASH_ACTIONS: Record<CodCashStatus, string> = {
  collected: 'Mark cash collected',
  remitted: 'Mark cash paid to Jogy',
};

const EXPLAIN: Record<CodCashStatus, string> = {
  collected: 'The courier has taken the cash from the customer.',
  remitted: 'The courier has paid this cash to Jogy.',
};

type Props = {
  order: WebOrderResponse;
  to: CodCashStatus;
  onClose: () => void;
  onDone: () => void;
};

/** Confirms one COD cash step for an order (M8). */
export function CodCashDialog({ order, to, onClose, onDone }: Props) {
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');

  async function confirm() {
    if (saving) return;
    setSaving(true);
    setMessage('');
    try {
      await callApi('PATCH', `/web-orders/${order.id}/cod-cash`, { status: to });
      onDone();
    } catch (err) {
      setMessage(
        err instanceof ApiError && err.status === 409
          ? 'This order was changed somewhere else. Close this and look at it again.'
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
      title={`${COD_CASH_ACTIONS[to]}: ${order.orderNumber}?`}
      description={`${EXPLAIN[to]} Amount: ${formatRs(order.total)}.`}
    >
      <div className="flex flex-col gap-4">
        {message && (
          <p role="alert" className="text-caption text-alarm">
            {message}
          </p>
        )}
        <div className="flex justify-end gap-3">
          {saving ? (
            <Button variant="secondary" disabled disabledReason="Please wait, saving the change">
              Back
            </Button>
          ) : (
            <Button variant="secondary" onClick={onClose}>
              Back
            </Button>
          )}
          <Button onClick={confirm} loading={saving} loadingLabel="Saving…">
            {COD_CASH_ACTIONS[to]}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
