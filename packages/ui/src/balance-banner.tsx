import type { ReactNode } from 'react';
import { MoneyDisplay } from './money-display';

export interface BalanceBannerProps {
  shopName: string;
  shopCode: string;
  locality?: string | null;
  outstandingBalance: number;
  lastPaidAmount?: number | null;
  lastPaidDate?: string | null;
  overdueDays?: number;
  className?: string;
}

/**
 * C4 — Balance Banner (UI Design System, section 5).
 * The most important component in the system: shows the shop's outstanding balance first.
 * When overdue, applies a 4px Danger Crimson left bar and pale crimson tint (never a full red fill).
 */
export function BalanceBanner({
  shopName,
  shopCode,
  locality,
  outstandingBalance,
  lastPaidAmount,
  lastPaidDate,
  overdueDays = 0,
  className,
}: BalanceBannerProps): ReactNode {
  const isOverdue = overdueDays > 0 && outstandingBalance > 0;
  const headerTitle = locality ? `${shopName}, ${locality}` : shopName;

  return (
    <section
      aria-label={`Outstanding balance for ${shopName}`}
      className={[
        'rounded-card border border-sand p-4 shadow-level-1',
        isOverdue ? 'border-l-4 border-l-alarm bg-alarm/5' : 'bg-white',
        className ?? '',
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-h3 font-bold uppercase tracking-tight text-charcoal">{headerTitle}</h2>
        <span className="text-caption font-semibold text-stone">{shopCode}</span>
      </div>

      <p className="mt-3 text-caption font-semibold uppercase tracking-wide text-stone">
        Outstanding Balance
      </p>

      <div className="mt-1">
        <MoneyDisplay amount={outstandingBalance} size="display" />
      </div>

      {(lastPaidAmount != null && lastPaidDate) || isOverdue ? (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          {lastPaidAmount != null && lastPaidDate ? (
            <p className="text-caption text-stone">
              Last paid: <MoneyDisplay amount={lastPaidAmount} size="caption" /> on {lastPaidDate}
            </p>
          ) : (
            <span />
          )}

          {isOverdue ? (
            <span
              role="status"
              className="inline-flex items-center gap-1.5 rounded-full bg-alarm px-3 py-1 text-caption font-semibold text-white"
            >
              <span aria-hidden="true">✖</span>
              <span>
                {overdueDays} {overdueDays === 1 ? 'day' : 'days'} overdue
              </span>
            </span>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
