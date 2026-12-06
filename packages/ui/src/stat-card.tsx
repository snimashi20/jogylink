import type { ElementType, ReactNode } from 'react';
import { cn } from './shadcn/utils';

/**
 * The dashboard KPI tile, ported from OneShop POS's dashboard/StatCard so both projects read
 * the same way: label, large value, delta, supporting line, and a tinted icon square.
 *
 * OneShop passes raw hex through `iconBg`/`iconColor` props. Here the tint is chosen from the
 * JogyLink status palette instead, so a green tile always means "safe" and a crimson one
 * always means "overdue" (tokens.css, "Status colours have fixed meanings").
 */

export type StatCardTone = 'brand' | 'safe' | 'watch' | 'act' | 'alarm' | 'info';

const TONES: Record<StatCardTone, { wrap: string; icon: string }> = {
  brand: { wrap: 'bg-brand/10', icon: 'text-brand' },
  safe: { wrap: 'bg-safe/10', icon: 'text-safe' },
  watch: { wrap: 'bg-watch/15', icon: 'text-charcoal' },
  act: { wrap: 'bg-act/10', icon: 'text-act' },
  alarm: { wrap: 'bg-alarm/10', icon: 'text-alarm' },
  info: { wrap: 'bg-info/10', icon: 'text-info' },
};

export interface StatCardProps {
  /** The metric name, e.g. "Outstanding credit". */
  label: string;
  /** The formatted figure. Pass a string so the caller controls rounding and currency. */
  value: ReactNode;
  /** A lucide icon component. */
  icon?: ElementType;
  /** Fixed-meaning colour. Defaults to brand. */
  tone?: StatCardTone;
  /** Short delta line, e.g. "+12% on last week". */
  change?: string;
  /** True when `change` is good news; drives the arrow and its colour. */
  changeUp?: boolean;
  /** A quieter supporting line under the value. */
  subtext?: ReactNode;
  /** Shown instead of the value when the module has no data yet. */
  empty?: ReactNode;
  className?: string;
}

export function StatCard({
  label,
  value,
  icon: Icon,
  tone = 'brand',
  change,
  changeUp,
  subtext,
  empty,
  className,
}: StatCardProps) {
  const palette = TONES[tone];

  return (
    <div
      className={cn(
        'rounded-card border border-border bg-card p-5 shadow-level-1 transition-shadow hover:shadow-level-2',
        className,
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-caption text-muted-foreground">{label}</p>

          {empty ? (
            <p className="mt-2 text-body text-muted-foreground">{empty}</p>
          ) : (
            <>
              <p className="mt-1 text-[28px] leading-9 font-bold text-foreground">{value}</p>
              {change ? (
                <span
                  className={cn(
                    'text-caption font-semibold',
                    changeUp ? 'text-safe' : 'text-alarm',
                  )}
                >
                  {changeUp ? '↑' : '↓'} {change}
                </span>
              ) : null}
              {subtext ? <p className="mt-1 text-[11px] text-muted-foreground">{subtext}</p> : null}
            </>
          )}
        </div>

        {Icon ? (
          <span
            className={cn('grid h-12 w-12 shrink-0 place-items-center rounded-md', palette.wrap)}
          >
            <Icon className={cn('h-6 w-6', palette.icon)} aria-hidden />
          </span>
        ) : null}
      </div>
    </div>
  );
}
