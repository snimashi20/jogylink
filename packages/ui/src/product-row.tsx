import type { ReactNode } from 'react';
import { MoneyDisplay } from './money-display';

export type ExpiryStage = 'safe' | 'watch' | 'act_now' | 'blocked';

export interface ProductRowProps {
  productId: string;
  name: string;
  wholesalePrice: number;
  batchCode: string;
  expiryStage: ExpiryStage;
  daysLeft: number;
  quantity: number;
  maxQuantity?: number;
  imageUrl?: string | null;
  onQuantityChange: (nextQuantity: number) => void;
  className?: string;
}

const EXPIRY_BADGE_CONFIG: Record<
  ExpiryStage,
  { symbol: string; label: string; badgeClass: string }
> = {
  safe: {
    symbol: '●',
    label: 'Safe',
    badgeClass: 'bg-safe text-white',
  },
  watch: {
    symbol: '△',
    label: 'Watch',
    // Accessibility rule (Section 2.3): Watch Amber takes dark text (#231F20) only, never white
    badgeClass: 'bg-watch text-charcoal',
  },
  act_now: {
    symbol: '▲',
    label: 'Act now',
    badgeClass: 'bg-act text-white',
  },
  blocked: {
    symbol: '✖',
    label: 'Blocked',
    badgeClass: 'bg-alarm text-white',
  },
};

/**
 * C5 — Product Row (POS) (UI Design System, section 5).
 * Shows product, wholesale price, FEFO batch, 3-signal expiry status chip, and 64x64px steppers.
 */
export function ProductRow({
  name,
  wholesalePrice,
  batchCode,
  expiryStage,
  daysLeft,
  quantity,
  maxQuantity,
  imageUrl,
  onQuantityChange,
  className,
}: ProductRowProps): ReactNode {
  const status = EXPIRY_BADGE_CONFIG[expiryStage];
  const isBlocked = expiryStage === 'blocked';
  const canDecrement = quantity > 0;
  const canIncrement = !isBlocked && (maxQuantity === undefined || quantity < maxQuantity);

  const daysText =
    isBlocked || daysLeft <= 0 ? 'expired' : `${daysLeft} ${daysLeft === 1 ? 'day' : 'days'} left`;

  return (
    <div
      className={[
        'flex flex-col gap-3 rounded-card border border-sand bg-white p-4 shadow-level-1 sm:flex-row sm:items-center sm:justify-between',
        isBlocked ? 'border-alarm/50 bg-alarm/5' : '',
        className ?? '',
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <div className="flex items-start gap-3">
        {imageUrl ? (
          <img
            src={imageUrl}
            alt={name}
            className="h-14 w-14 shrink-0 rounded-[10px] object-cover"
          />
        ) : (
          <div
            aria-hidden="true"
            className="flex h-14 w-14 shrink-0 items-center justify-center rounded-[10px] bg-cream text-h3 font-bold text-charcoal"
          >
            {name.slice(0, 2).toUpperCase()}
          </div>
        )}

        <div>
          <p className="text-[18px] font-semibold text-charcoal">{name}</p>
          <p className="mt-0.5 text-[15px] text-stone">
            <MoneyDisplay amount={wholesalePrice} size="strong" />
            <span className="mx-2 text-sand">|</span>
            <span>Batch {batchCode}</span>
          </p>

          <div className="mt-1.5">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-0.5 text-caption font-semibold ${status.badgeClass}`}
            >
              <span aria-hidden="true">{status.symbol}</span>
              <span>
                {status.label} — {daysText}
              </span>
            </span>
          </div>
        </div>
      </div>

      {/* 64x64px touch targets with >= 12px spacing (gap-3) per Section 4.4 */}
      <div className="flex items-center gap-3 self-end sm:self-center">
        <button
          type="button"
          aria-label={`Decrease quantity of ${name}`}
          disabled={!canDecrement}
          onClick={() => canDecrement && onQuantityChange(quantity - 1)}
          className="flex h-16 w-16 items-center justify-center rounded-control border border-charcoal bg-white text-[24px] font-bold text-charcoal transition-colors hover:bg-cream disabled:cursor-not-allowed disabled:border-sand disabled:bg-sand disabled:text-stone"
        >
          −
        </button>

        <span
          aria-live="polite"
          aria-label={`${name} quantity`}
          className="min-w-12 text-center text-[24px] font-bold tabular-nums text-charcoal"
        >
          {quantity}
        </span>

        <button
          type="button"
          aria-label={`Increase quantity of ${name}`}
          disabled={!canIncrement}
          title={
            isBlocked
              ? 'BLOCKED — this batch is expired or under 7 days and cannot be sold'
              : undefined
          }
          onClick={() => canIncrement && onQuantityChange(quantity + 1)}
          className="flex h-16 w-16 items-center justify-center rounded-control bg-brand text-[24px] font-bold text-white transition-colors hover:bg-brand-deep disabled:cursor-not-allowed disabled:bg-sand disabled:text-stone"
        >
          +
        </button>
      </div>
    </div>
  );
}
