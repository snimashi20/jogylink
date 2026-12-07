'use client';

import { useId, useState, type FormEvent } from 'react';
import { Button } from '@jogylink/ui';
import type { PoCallOutcome, ReorderSupplierGroup } from '@jogylink/shared';

/**
 * C21 Supplier Call Card (spec §12, UI guide §6.6): one card per supplier on the reorder screen.
 *
 *   ITEMS NEEDED   what is low, with an editable order quantity and the price agreed on the call
 *   STEP 2         the big CALL button — a tel: link, and the ONLY red action on the screen
 *   STEP 3         log the result: Agreed / Partly available / Cannot supply
 *
 * The phone call is mandatory (V2 §7), so step 3 stays locked ("Not yet") until the call button
 * has been pressed: the screen enforces the process instead of trusting it.
 *
 * The card only collects. `onLogCall` gets the result and the screen creates the purchase order
 * and logs the call through the API.
 *
 * Step 1 (send an SMS to the supplier) is optional in the spec (§14) and not built yet.
 */

/** What M2 records about the supplier. Every field may still be unknown. */
export interface SupplierCallDetails {
  phone: string | null;
  deliveryMethod?: 'doorstep' | 'courier' | null;
  leadTimeDays?: number | null;
  returnTerms?: string | null;
  /** 1–5. */
  qualityRating?: number | null;
}

export interface SupplierCallResult {
  supplierId: string;
  outcome: PoCallOutcome;
  /** Required unless the supplier cannot supply. */
  expectedDate: string | null;
  notes: string | null;
  lines: Array<{ productId: string; orderedQty: number; agreedUnitPrice: number | null }>;
}

export interface SupplierCallCardProps {
  group: ReorderSupplierGroup;
  supplier: SupplierCallDetails;
  /** Today in Colombo, `YYYY-MM-DD` — the earliest allowed delivery date. */
  today: string;
  onLogCall: (result: SupplierCallResult) => void | Promise<void>;
  /** The screen is saving the result. */
  saving?: boolean;
  /** The screen could not save it; shown on the card. */
  error?: string | null;
  /** Injected for tests; defaults to the real clock. */
  now?: () => Date;
}

const OUTCOMES: ReadonlyArray<{ value: PoCallOutcome; label: string }> = [
  { value: 'agreed', label: 'Agreed' },
  { value: 'partly_available', label: 'Partly available' },
  { value: 'cannot_supply', label: 'Cannot supply' },
];

/** Digits and a leading + only, for the tel: link. */
export const telHref = (phone: string) => `tel:${phone.replace(/[^\d+]/g, '')}`;

const timeOfDay = (d: Date) =>
  d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Colombo' });

export function SupplierCallCard({
  group,
  supplier,
  today,
  onLogCall,
  saving = false,
  error = null,
  now = () => new Date(),
}: SupplierCallCardProps) {
  const id = useId();
  const [qty, setQty] = useState<Record<string, string>>(() =>
    Object.fromEntries(group.lines.map((l) => [l.productId, String(l.suggestedQty)])),
  );
  const [price, setPrice] = useState<Record<string, string>>({});
  const [calledAt, setCalledAt] = useState<Date | null>(null);
  const [outcome, setOutcome] = useState<PoCallOutcome | null>(null);
  const [expectedDate, setExpectedDate] = useState('');
  const [notes, setNotes] = useState('');
  const [problems, setProblems] = useState<string[]>([]);

  const name = group.supplierName ?? 'No supplier recorded';
  const leadTime = supplier.leadTimeDays ?? group.lines[0]?.leadTimeDays ?? null;
  const canCall = Boolean(group.supplierId && supplier.phone);
  const delivers = outcome !== null && outcome !== 'cannot_supply';

  function validate(): string[] {
    const found: string[] = [];
    if (!outcome) found.push('Choose how the call went.');
    if (delivers) {
      if (!expectedDate) found.push('Enter the expected delivery date agreed on the call.');
      else if (expectedDate < today) found.push('The expected delivery date is in the past.');
      for (const line of group.lines) {
        const q = Number(qty[line.productId]);
        if (!Number.isInteger(q) || q < 1) {
          found.push(`Enter a whole-number quantity of at least 1 for ${line.productName}.`);
        }
        const p = price[line.productId];
        if (p === undefined || p.trim() === '' || !(Number(p) >= 0)) {
          found.push(`Enter the price agreed for ${line.productName}.`);
        }
      }
    }
    return found;
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const found = validate();
    setProblems(found);
    if (found.length > 0 || !outcome || !group.supplierId) return;
    await onLogCall({
      supplierId: group.supplierId,
      outcome,
      expectedDate: delivers ? expectedDate : null,
      notes: notes.trim() || null,
      lines: group.lines.map((l) => ({
        productId: l.productId,
        orderedQty: Number(qty[l.productId]),
        agreedUnitPrice: delivers ? Number(price[l.productId]) : null,
      })),
    });
  }

  return (
    <section
      aria-labelledby={`${id}-title`}
      className="rounded-card border border-border bg-card p-5 shadow-level-1"
    >
      <h2 id={`${id}-title`} className="text-h2 font-bold text-foreground">
        Reorder — {name}
      </h2>
      <dl className="mt-2 grid grid-cols-1 gap-x-6 gap-y-1 text-caption text-muted-foreground sm:grid-cols-2">
        <Detail label="Delivery method" value={supplier.deliveryMethod ?? null} />
        <Detail label="Lead time" value={leadTime !== null ? `${leadTime} days` : null} />
        <Detail label="Return terms" value={supplier.returnTerms ?? null} />
        <Detail
          label="Quality rating"
          value={supplier.qualityRating != null ? `${supplier.qualityRating}/5` : null}
        />
      </dl>

      <form onSubmit={submit} noValidate className="mt-4 space-y-5">
        {/* Items needed */}
        <div>
          <h3 className="text-caption font-bold tracking-wide text-charcoal uppercase">
            Items needed
          </h3>
          <ul className="mt-2 divide-y divide-sand">
            {group.lines.map((line) => (
              <li
                key={line.productId}
                className="grid grid-cols-1 items-center gap-2 py-2 sm:grid-cols-[1fr_auto_auto]"
              >
                <div>
                  <p className="text-body font-semibold text-foreground">{line.productName}</p>
                  <p className="text-caption text-muted-foreground tabular-nums">
                    {line.inventoryPosition} left (reorder at {line.reorderPoint})
                  </p>
                </div>
                <label className="flex items-center gap-2 text-caption">
                  Order
                  <input
                    type="number"
                    inputMode="numeric"
                    min={1}
                    step={1}
                    aria-label={`Order quantity for ${line.productName}`}
                    value={qty[line.productId] ?? ''}
                    onChange={(e) => setQty({ ...qty, [line.productId]: e.target.value })}
                    className="h-9 w-24 rounded-control border border-border px-2 text-right tabular-nums"
                  />
                </label>
                <label className="flex items-center gap-2 text-caption">
                  Rs
                  <input
                    type="number"
                    inputMode="decimal"
                    min={0}
                    step="0.01"
                    placeholder="price"
                    aria-label={`Agreed price for ${line.productName}`}
                    value={price[line.productId] ?? ''}
                    onChange={(e) => setPrice({ ...price, [line.productId]: e.target.value })}
                    className="h-9 w-28 rounded-control border border-border px-2 text-right tabular-nums"
                  />
                </label>
              </li>
            ))}
          </ul>
        </div>

        {/* Step 2: the call */}
        <div>
          <h3 className="text-caption font-bold tracking-wide text-charcoal uppercase">
            Step 2 · Call the supplier
          </h3>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            {canCall ? (
              <a
                href={telHref(supplier.phone!)}
                onClick={() => setCalledAt(now())}
                className="inline-flex h-12 items-center rounded-control bg-brand px-6 text-h3 font-bold text-white hover:bg-brand-deep"
              >
                Call {supplier.phone}
              </a>
            ) : (
              <p className="text-body font-semibold text-alarm">
                {group.supplierId
                  ? 'No phone number recorded for this supplier. Add it on the supplier page first.'
                  : 'Choose a supplier for these items before calling.'}
              </p>
            )}
            <p aria-live="polite" className="text-body font-semibold">
              {calledAt ? (
                <span className="text-safe">✓ Called at {timeOfDay(calledAt)}</span>
              ) : (
                <span className="text-act">(!) Not yet</span>
              )}
            </p>
          </div>
          <p className="mt-1 text-caption text-muted-foreground">
            You must call to confirm quantity and price.
          </p>
        </div>

        {/* Step 3: the result — locked until the call has been made */}
        <fieldset disabled={!calledAt || saving} className="space-y-3 disabled:opacity-60">
          <legend className="text-caption font-bold tracking-wide text-charcoal uppercase">
            Step 3 · Log the call result
          </legend>
          {!calledAt ? (
            <p className="text-caption text-muted-foreground">
              Unlocks after you press Call.
            </p>
          ) : null}
          <div role="radiogroup" aria-label="Call result" className="flex flex-wrap gap-2">
            {OUTCOMES.map((o) => (
              <button
                key={o.value}
                type="button"
                role="radio"
                aria-checked={outcome === o.value}
                onClick={() => setOutcome(o.value)}
                className={`h-9 rounded-control border px-3 text-body font-semibold ${
                  outcome === o.value
                    ? 'border-charcoal bg-charcoal text-white'
                    : 'border-charcoal bg-white text-charcoal hover:bg-cream'
                }`}
              >
                {o.label}
              </button>
            ))}
          </div>
          {outcome !== 'cannot_supply' ? (
            <label className="flex flex-wrap items-center gap-2 text-caption">
              Expected delivery
              <input
                type="date"
                min={today}
                value={expectedDate}
                onChange={(e) => setExpectedDate(e.target.value)}
                className="h-9 rounded-control border border-border px-2"
              />
            </label>
          ) : null}
          <label className="block text-caption">
            Notes (optional)
            <textarea
              value={notes}
              maxLength={1000}
              onChange={(e) => setNotes(e.target.value)}
              rows={2}
              className="mt-1 block w-full rounded-control border border-border px-2 py-1 text-body"
            />
          </label>

          {problems.length > 0 ? (
            <ul role="alert" className="list-disc pl-5 text-caption font-semibold text-alarm">
              {problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          ) : null}
          {error ? (
            <p role="alert" className="text-caption font-semibold text-alarm">
              {error}
            </p>
          ) : null}

          <Button type="submit" variant="secondary" loading={saving} loadingLabel="Logging…">
            Log this call
          </Button>
        </fieldset>
      </form>
    </section>
  );
}

function Detail({ label, value }: { label: string; value: string | null }) {
  return (
    <div className="flex gap-1">
      <dt>{label}:</dt>
      <dd className="font-semibold text-foreground">{value ?? 'not recorded'}</dd>
    </div>
  );
}
