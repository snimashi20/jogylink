'use client';

import { useState, type FormEvent } from 'react';
import {
  WebOrderStatusUpdateSchema,
  type WebOrderResponse,
  type WebOrderStatus,
} from '@jogylink/shared';
import { Button, FormField, Modal } from '@jogylink/ui';
import { ApiError, callApi } from '../../../lib/client-api';
import {
  ACTION_LABELS,
  isNegative,
  needsCourier,
  needsReason,
} from '../../../lib/web-order-labels';

type Props = {
  order: WebOrderResponse;
  to: WebOrderStatus;
  onClose: () => void;
  onDone: () => void;
};

/**
 * Confirms a status move and collects what that move needs: courier and tracking number to hand
 * over, a reason to cancel or record a failed delivery. Checked with the same shared schema the
 * API uses, so the owner sees the message before anything is sent.
 */
export function StatusChangeDialog({ order, to, onClose, onDone }: Props) {
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState('');
  const [saving, setSaving] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // Enter in a field submits the form without a click: never send a second PATCH.
    if (saving) return;
    const data = new FormData(event.currentTarget);
    const text = (k: string) => String(data.get(k) ?? '').trim() || undefined;
    const body = {
      status: to,
      courierName: text('courierName'),
      trackingNumber: text('trackingNumber'),
      courierTrackingUrl: text('courierTrackingUrl'),
      reason: text('reason'),
    };

    const parsed = WebOrderStatusUpdateSchema.safeParse(body);
    if (!parsed.success) {
      const shown = needsCourier(to)
        ? ['courierName', 'trackingNumber', 'courierTrackingUrl']
        : needsReason(to)
          ? ['reason']
          : [];
      const next: Record<string, string> = {};
      let formMessage = '';
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? '');
        // An issue with no field (or on a field this dialog does not show) goes in the dialog's
        // own message, so it can never fail silently.
        if (shown.includes(key)) next[key] ??= issue.message;
        else formMessage ||= issue.message;
      }
      setErrors(next);
      setMessage(formMessage);
      return;
    }

    setSaving(true);
    setErrors({});
    setMessage('');
    try {
      await callApi('PATCH', `/web-orders/${order.id}/status`, parsed.data);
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
      title={`${ACTION_LABELS[to]}: ${order.orderNumber}?`}
      description={
        needsCourier(to)
          ? 'Enter the courier and its tracking number. The customer sees them on the tracking page.'
          : needsReason(to)
            ? 'Say why. This is kept with the order.'
            : undefined
      }
    >
      <form noValidate onSubmit={submit} className="flex flex-col gap-4">
        {needsCourier(to) && (
          <>
            <FormField name="courierName" label="Courier" required error={errors.courierName} />
            <FormField
              name="trackingNumber"
              label="Tracking number"
              required
              error={errors.trackingNumber}
            />
            <FormField
              name="courierTrackingUrl"
              label="Courier tracking link"
              type="url"
              helperText="Optional. Starts with https://"
              error={errors.courierTrackingUrl}
            />
          </>
        )}
        {needsReason(to) && (
          <FormField name="reason" label="Reason" required error={errors.reason} />
        )}
        {message && (
          <p role="alert" className="text-caption text-alarm">
            {message}
          </p>
        )}
        <div className="mt-2 flex justify-end gap-3">
          {saving ? (
            <Button variant="secondary" disabled disabledReason="Please wait, saving the change">
              Back
            </Button>
          ) : (
            <Button variant="secondary" onClick={onClose}>
              Back
            </Button>
          )}
          <Button
            type="submit"
            variant={isNegative(to) ? 'danger' : 'primary'}
            loading={saving}
            loadingLabel="Saving…"
          >
            {ACTION_LABELS[to]}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
