import type { HTMLAttributes, ReactNode } from 'react';

const toCents = (rs: number): number => Math.round(rs * 100);
const fromCents = (cents: number): number => cents / 100;

export interface MoneyDisplayProps extends HTMLAttributes<HTMLSpanElement> {
  /** Amount in Rupees (e.g. 5000 -> Rs 5,000.00, -600 -> -Rs 600.00) */
  amount: number;
  /** Size variant. 'display' is reserved for the outstanding balance (Rule 2). */
  size?: 'display' | 'h1' | 'h2' | 'body' | 'strong' | 'caption';
  /** Right-align in table columns so the last digit lines up. */
  align?: 'left' | 'right';
}

const SIZE_CLASSES: Record<NonNullable<MoneyDisplayProps['size']>, string> = {
  display: 'text-display font-bold',
  h1: 'text-h1 font-bold',
  h2: 'text-h2 font-semibold',
  body: 'text-body font-normal',
  strong: 'text-body font-semibold',
  caption: 'text-caption font-normal',
};

/**
 * C3 — Money Display (UI Design System, section 5).
 *   - Always "Rs " prefix, two decimals, thousands separators, tabular figures.
 *   - Negative values use Danger Crimson (#8B0010 / text-alarm) with "-Rs ", never brand red.
 */
export function MoneyDisplay({
  amount,
  size = 'body',
  align = 'left',
  className,
  ...rest
}: MoneyDisplayProps): ReactNode {
  const cents = toCents(amount);
  const isNegative = cents < 0;
  const formatted = fromCents(Math.abs(cents)).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

  const text = isNegative ? `-Rs ${formatted}` : `Rs ${formatted}`;

  return (
    <span
      className={[
        'tabular-nums whitespace-nowrap',
        SIZE_CLASSES[size],
        isNegative ? 'text-alarm font-semibold' : 'text-charcoal',
        align === 'right' ? 'block text-right' : 'inline-block',
        className ?? '',
      ]
        .filter(Boolean)
        .join(' ')}
      {...rest}
    >
      {text}
    </span>
  );
}
