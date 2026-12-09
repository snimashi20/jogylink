'use client';

import { useState, type FormEvent } from 'react';
import { WebOrderCourierUpdateSchema, type WebOrderResponse } from '@jogylink/shared';
import { Button, FormField, Modal } from '@jogylink/ui';
import { ApiError, callApi } from '../../../lib/client-api';

type Props = { order: WebOrderResponse; onClose: () => void; onDone: () => void };

/**
 * Corrects courier details after handover: a mistyped tracking number, or the parcel moved to
 * another courier. Clearing the link removes it; the customer sees the change on the tracking page.
 */
export function CourierEditDialog({ order, onClose, onDone }: Props) {
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState('');
  const [saving, setSaving] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // Enter in a field submits the form without a click: never send a second PATCH.
    if (saving) return;
    const data = new FormData(event.currentTarget);
    const text = (k: string) => String(data.get(k) ?? '').trim();
    const name = text('courierName');
    const number = text('trackingNumber');
    const link = text('courierTrackingUrl');
    // Send only what changed, so a stale screen never overwrites a field it didn't touch.
    const body = {
      courierName: name !== (order.courierName ?? '') ? name : undefined,
      trackingNumber: number !== (order.trackingNumber ?? '') ? number : undefined,
      courierTrackingUrl:
        link !== (order.courierTrackingUrl ?? '') ? (link === '' ? null : link) : undefined,
    };

    const parsed = WebOrderCourierUpdateSchema.safeParse(body);
    if (!parsed.success) {
      const next: Record<string, string> = {};
      let formMessage = '';
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? '');
        if (key) next[key] ??= issue.message;
        else formMessage = 'Nothing has changed. Edit a detail, or go back.';
      }
      setErrors(next);
      setMessage(formMessage);
      return;
    }

    setSaving(true);
    setErrors({});
    setMessage('');
    try {
      await callApi('PATCH', `/web-orders/${order.id}/courier`, parsed.data);
      onDone();
    } catch (err) {
      setMessage(
        err instanceof ApiError && err.status === 409
          ? 'This order is not with a courier any more. Close this and look at it again.'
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
      title={`Edit courier details: ${order.orderNumber}`}
      description="The customer sees these on the tracking page."
    >
      <form noValidate onSubmit={submit} className="flex flex-col gap-4">
        <FormField
          name="courierName"
          label="Courier"
          required
          defaultValue={order.courierName ?? ''}
          error={errors.courierName}
        />
        <FormField
          name="trackingNumber"
          label="Tracking number"
          required
          defaultValue={order.trackingNumber ?? ''}
          error={errors.trackingNumber}
        />
        <FormField
          name="courierTrackingUrl"
          label="Courier tracking link"
          type="url"
          helperText="Optional. Starts with https://. Leave empty to remove it."
          defaultValue={order.courierTrackingUrl ?? ''}
          error={errors.courierTrackingUrl}
        />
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
          <Button type="submit" loading={saving} loadingLabel="Saving…">
            Save courier details
          </Button>
        </div>
      </form>
    </Modal>
  );
}
