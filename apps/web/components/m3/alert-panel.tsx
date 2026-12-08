import type { ReactNode } from 'react';
import {
  compareAlertUrgency,
  daysRemaining,
  type ExpiryStage,
  type StockAlertResponse,
} from '@jogylink/shared';
import { LOW_STOCK_STYLE, StageChip } from './stage-chip';

/**
 * C8 Alert Panel (spec §12): a title with [View all]; each row is a status chip, a description
 * and ONE direct action button; most urgent first (blocked → act now → watch, fewest days left,
 * oldest; low-stock rows after expiry rows).
 *
 * Used for the A1 dashboard widgets ("Items expiring soon", "Low stock: reorder needed") and as
 * the head of the expiry alert screen. It only shows; what an action does is the caller's.
 */

export interface AlertPanelAction {
  label: string;
  /** A link (e.g. to the supplier reorder screen), or… */
  href?: string;
  /** …a handler (e.g. open the outcome dialog). */
  onClick?: () => void;
}

export interface AlertPanelRow {
  id: string;
  /** Null for a low-stock (reorder) row. */
  stage: ExpiryStage | null;
  /** Days to expiry, counted from today; null for low-stock rows. */
  daysRemaining: number | null;
  raisedAt: Date;
  description: ReactNode;
  action?: AlertPanelAction;
}

export interface AlertPanelProps {
  title: string;
  rows: readonly AlertPanelRow[];
  /** The full list (the expiry alert screen). */
  viewAllHref?: string;
  /** Rows shown before "View all" takes over. Default 5. */
  limit?: number;
  /** What to say when there is nothing to act on. */
  emptyText?: string;
}

export function sortAlertRows(rows: readonly AlertPanelRow[]): AlertPanelRow[] {
  return [...rows].sort(
    (a, b) =>
      compareAlertUrgency(
        { stage: a.stage, daysRemaining: a.daysRemaining, raisedAt: a.raisedAt },
        { stage: b.stage, daysRemaining: b.daysRemaining, raisedAt: b.raisedAt },
      ) || a.id.localeCompare(b.id),
  );
}

export function AlertPanel({
  title,
  rows,
  viewAllHref,
  limit = 5,
  emptyText = 'Nothing needs attention.',
}: AlertPanelProps) {
  const sorted = sortAlertRows(rows);
  const shown = sorted.slice(0, limit);
  const headingId = `alert-panel-${title.replace(/\W+/g, '-').toLowerCase()}`;

  return (
    <section
      aria-labelledby={headingId}
      className="rounded-card border border-border bg-card p-5 shadow-level-1"
    >
      <div className="flex items-baseline justify-between gap-3">
        <h2 id={headingId} className="text-h3 font-bold text-foreground">
          {title}
        </h2>
        {viewAllHref ? (
          <a
            href={viewAllHref}
            className="text-caption font-semibold text-brand-deep hover:underline"
          >
            View all{sorted.length > shown.length ? ` (${sorted.length})` : ''}
          </a>
        ) : null}
      </div>

      {shown.length === 0 ? (
        <p className="mt-3 text-body text-muted-foreground">{emptyText}</p>
      ) : (
        <ul className="mt-3 divide-y divide-sand">
          {shown.map((row) => (
            <li key={row.id} className="flex flex-wrap items-center gap-3 py-2.5">
              {row.stage ? (
                <StageChip stage={row.stage} daysRemaining={row.daysRemaining ?? undefined} />
              ) : (
                <StageChip tone={LOW_STOCK_STYLE} />
              )}
              <span className="min-w-0 flex-1 text-body text-foreground">{row.description}</span>
              {row.action ? <RowAction action={row.action} /> : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const ACTION_CLASS =
  'inline-flex h-9 items-center rounded-control border border-charcoal bg-white px-3 text-body font-semibold text-charcoal hover:bg-cream';

/** A secondary button: on a screen the single red button belongs to something else. */
function RowAction({ action }: { action: AlertPanelAction }) {
  if (action.href) {
    return (
      <a href={action.href} className={ACTION_CLASS}>
        {action.label}
      </a>
    );
  }
  return (
    <button type="button" onClick={action.onClick} className={ACTION_CLASS}>
      {action.label}
    </button>
  );
}

// ---------------------------------------------------------------------------------------------
// From the API's alerts to panel rows
// ---------------------------------------------------------------------------------------------

/** The direct action per stage (spec §9.2); the dialog behind it offers the allowed outcomes. */
export const ALERT_ACTION_LABEL: Readonly<Record<ExpiryStage | 'reorder', string>> = {
  safe: 'View',
  watch: 'Sell first',
  act_now: 'Discount / Return',
  blocked: 'Return / write-off',
  reorder: 'Reorder',
};

const num = (v: unknown): number | null => (typeof v === 'number' ? v : null);

/**
 * One panel row from a `GET /api/stock-alerts` item. Days left are counted from `today` (the
 * Colombo date), not taken from the snapshot made when the alert was raised.
 */
export function alertRowFromStockAlert(
  alert: StockAlertResponse,
  today: string,
  action?: (alert: StockAlertResponse) => Omit<AlertPanelAction, 'label'>,
): AlertPanelRow {
  const d = alert.details;
  const expiryDate = typeof d.expiryDate === 'string' ? d.expiryDate : null;
  const left = alert.type === 'expiry' && expiryDate ? daysRemaining(expiryDate, today) : null;

  let description: string;
  if (alert.type === 'expiry') {
    const qty = num(d.qtyOnHand);
    description = [
      alert.productName,
      alert.batchCode ? `batch ${alert.batchCode}` : null,
      qty !== null ? `${qty} ${qty === 1 ? 'unit' : 'units'}` : null,
    ]
      .filter(Boolean)
      .join(' · ');
  } else {
    const position = num(d.inventoryPosition);
    const reorderPoint = num(d.reorderPoint);
    description =
      position !== null && reorderPoint !== null
        ? `${alert.productName} · ${position} left (reorder at ${reorderPoint})`
        : alert.productName;
  }

  const label = ALERT_ACTION_LABEL[alert.type === 'reorder' ? 'reorder' : (alert.stage ?? 'safe')];
  return {
    id: alert.id,
    stage: alert.type === 'expiry' ? alert.stage : null,
    daysRemaining: left,
    raisedAt: alert.raisedAt,
    description,
    action: action ? { label, ...action(alert) } : undefined,
  };
}
