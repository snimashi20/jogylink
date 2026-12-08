'use client';

import Link from 'next/link';
import { useId, useState, type FormEvent, type ReactElement } from 'react';
import type { BatchResponse } from '@jogylink/shared';
import { Breadcrumb, Button, ConfirmDialog, StatusChip } from '@jogylink/ui';
import { validateBatchNotesForm } from '../../../../lib/batch-form';
import { ApiError, callApi } from '../../../../lib/client-api';
import { formatRs } from '../../../../lib/format';
import { formatBatchQty, formatColomboDateTime } from '../../../../lib/m2-display';

interface BatchDetailViewProps {
  initialBatch: BatchResponse;
}

export function BatchDetailView({ initialBatch }: BatchDetailViewProps): ReactElement {
  const [batch, setBatch] = useState<BatchResponse>(initialBatch);
  const [confirmToggle, setConfirmToggle] = useState(false);
  const [notes, setNotes] = useState(initialBatch.notes ?? '');
  const [notesError, setNotesError] = useState<string | null>(null);
  const [notesNotice, setNotesNotice] = useState<string | null>(null);
  const [notesPending, setNotesPending] = useState(false);

  const notesId = useId();

  async function toggleHold() {
    const updated = await callApi<BatchResponse>('PATCH', `/batches/${batch.id}`, {
      held: !batch.held,
    });
    setBatch(updated);
  }

  async function handleSaveNotes(event: FormEvent) {
    event.preventDefault();
    setNotesNotice(null);

    const checked = validateBatchNotesForm(notes);
    if (!checked.ok) {
      setNotesError(checked.error);
      return;
    }

    setNotesError(null);
    setNotesPending(true);
    try {
      const updated = await callApi<BatchResponse>('PATCH', `/batches/${batch.id}`, checked.value);
      setBatch(updated);
      setNotes(updated.notes ?? '');
      setNotesNotice('Batch notes saved.');
    } catch (error) {
      setNotesError(
        error instanceof ApiError && error.message
          ? error.message
          : 'Could not save notes. Try again.',
      );
    } finally {
      setNotesPending(false);
    }
  }

  return (
    <main className="mx-auto max-w-4xl px-4 py-8">
      <Breadcrumb
        items={[{ label: 'Goods received', href: '/batches' }, { label: batch.batchCode }]}
      />

      <section className="mt-4 rounded-card border border-sand bg-white p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="font-mono text-h1 font-bold">{batch.batchCode}</h1>
              <StatusChip
                tone={batch.held ? 'alarm' : 'safe'}
                label={batch.held ? 'Held' : 'Available'}
                size="md"
              />
            </div>
            <p className="mt-1 text-body text-stone">
              Received {formatColomboDateTime(batch.receivedAt)}
            </p>
          </div>

          <Button
            type="button"
            variant={batch.held ? 'primary' : 'secondary'}
            onClick={() => setConfirmToggle(true)}
          >
            {batch.held ? 'Release batch' : 'Hold batch'}
          </Button>
        </div>

        <dl className="mt-6 grid gap-4 border-t border-sand pt-4 text-body sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <dt className="text-caption font-semibold text-stone">Product</dt>
            <dd className="mt-0.5 font-semibold text-charcoal">{batch.productName}</dd>
            <dd className="font-mono text-caption text-stone">{batch.sku}</dd>
          </div>

          <div>
            <dt className="text-caption font-semibold text-stone">Supplier</dt>
            <dd className="mt-0.5">
              <Link
                href={`/suppliers/${batch.supplierId}`}
                className="font-semibold text-brand-deep hover:underline"
              >
                {batch.supplierName}
              </Link>
            </dd>
            <dd className="font-mono text-caption text-stone">{batch.supplierCode}</dd>
          </div>

          <div>
            <dt className="text-caption font-semibold text-stone">Quantity received</dt>
            <dd className="mt-0.5 font-semibold tabular-nums text-charcoal">
              {formatBatchQty(batch.qtyReceived, batch.unitType)}
            </dd>
          </div>

          <div>
            <dt className="text-caption font-semibold text-stone">Purchase price</dt>
            <dd className="mt-0.5 font-semibold tabular-nums text-charcoal">
              {formatRs(batch.purchasePrice)}
            </dd>
          </div>

          <div>
            <dt className="text-caption font-semibold text-stone">Production date</dt>
            <dd className="mt-0.5 tabular-nums text-charcoal">{batch.productionDate}</dd>
          </div>

          <div>
            <dt className="text-caption font-semibold text-stone">Expiry date</dt>
            <dd className="mt-0.5 font-semibold tabular-nums text-charcoal">{batch.expiryDate}</dd>
          </div>
        </dl>
      </section>

      <section className="mt-6 rounded-card border border-sand bg-white p-6">
        <h2 className="text-h2 font-semibold">Batch notes</h2>
        <p className="mt-1 text-body text-stone">
          Record inspection remarks, quarantine reasons, or storage notes for this batch.
        </p>

        <form onSubmit={handleSaveNotes} noValidate className="mt-4 flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            <label htmlFor={notesId} className="text-body font-semibold text-charcoal">
              Notes
            </label>
            <textarea
              id={notesId}
              rows={3}
              value={notes}
              onChange={(e) => {
                setNotes(e.target.value);
                setNotesError(null);
                setNotesNotice(null);
              }}
              placeholder="Add quality inspection or storage notes…"
              className="rounded-control border border-sand bg-white px-3 py-2 text-body text-charcoal placeholder:text-stone focus:outline-2 focus:outline-brand"
            />
          </div>

          {notesError ? (
            <p role="alert" className="text-body text-alarm">
              {notesError}
            </p>
          ) : null}
          {notesNotice ? (
            <p role="status" className="text-body text-safe">
              {notesNotice}
            </p>
          ) : null}

          <div className="flex justify-end">
            <Button type="submit" loading={notesPending} loadingLabel="Saving…">
              Save notes
            </Button>
          </div>
        </form>
      </section>

      <ConfirmDialog
        open={confirmToggle}
        onOpenChange={setConfirmToggle}
        destructive={!batch.held}
        itemName={batch.batchCode}
        confirmLabel={batch.held ? `Release ${batch.batchCode}` : 'Hold'}
        message={
          batch.held
            ? `Release ${batch.batchCode} so it can be picked and sold again?`
            : 'Holding a batch prevents it from being sold until released again.'
        }
        onConfirm={toggleHold}
        describeError={(err) => (err instanceof ApiError && err.message ? err.message : undefined)}
      />
    </main>
  );
}
