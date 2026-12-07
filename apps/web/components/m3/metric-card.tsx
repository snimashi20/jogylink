import type { ReactNode } from 'react';

/**
 * C7 Metric Card (spec §12): label (Caption), value (Heading 1), comparison (Caption).
 *
 * The arrow shows which way the number moved; its COLOUR shows whether that is good news, and
 * the two are independent. A rising expiry value is bad, so it is an up arrow in Crimson; falling
 * wastage is good, so a down arrow in green. That is why this is not the shared StatCard, whose
 * arrow direction and colour are one switch.
 */
export type MetricDirection = 'up' | 'down' | 'flat';

export interface MetricComparison {
  /** e.g. "Rs 4,200 more than last week". Said in words, so colour is never the only signal. */
  text: string;
  direction: MetricDirection;
  /** Which way is good news for THIS metric. Omit when neither is (the comparison is neutral). */
  goodWhen?: 'up' | 'down';
}

export interface MetricCardProps {
  label: string;
  /** Pre-formatted, so the caller decides rounding and currency. */
  value: ReactNode;
  comparison?: MetricComparison;
  /** A quieter line under the value, e.g. "14 batches". */
  detail?: ReactNode;
  /** Optional link, e.g. to the full expiry screen. */
  href?: string;
  hrefLabel?: string;
}

const ARROWS: Record<MetricDirection, string> = { up: '↑', down: '↓', flat: '→' };

export function comparisonTone(c: MetricComparison): 'good' | 'bad' | 'neutral' {
  if (!c.goodWhen || c.direction === 'flat') return 'neutral';
  return c.direction === c.goodWhen ? 'good' : 'bad';
}

const TONE_CLASS = {
  good: 'text-safe',
  bad: 'text-alarm',
  neutral: 'text-muted-foreground',
} as const;

const TONE_WORD = { good: 'better', bad: 'worse', neutral: 'no change in meaning' } as const;

export function MetricCard({ label, value, comparison, detail, href, hrefLabel }: MetricCardProps) {
  const tone = comparison ? comparisonTone(comparison) : null;
  return (
    <div className="rounded-card border border-border bg-card p-5 shadow-level-1">
      <p className="text-caption text-muted-foreground">{label}</p>
      <p className="mt-1 text-h1 font-bold tabular-nums text-foreground">{value}</p>
      {detail ? <p className="text-caption text-muted-foreground">{detail}</p> : null}
      {comparison && tone ? (
        <p className={`mt-1 text-caption font-semibold ${TONE_CLASS[tone]}`}>
          <span aria-hidden="true">{ARROWS[comparison.direction]} </span>
          {comparison.text}
          {tone !== 'neutral' ? <span className="sr-only"> ({TONE_WORD[tone]})</span> : null}
        </p>
      ) : null}
      {href ? (
        <a
          href={href}
          className="mt-2 inline-block text-caption font-semibold text-brand-deep hover:underline"
        >
          {hrefLabel ?? 'View all'}
        </a>
      ) : null}
    </div>
  );
}
