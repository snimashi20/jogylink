import type { ExpiryStage } from '@jogylink/shared';

/**
 * M3 — the expiry stage chip (spec §12): never colour alone, always colour + icon + text.
 *
 *   safe     Fresh Green    ●  Safe
 *   watch    Watch Amber    △  Watch      (dark text only — amber fails contrast with white)
 *   act_now  Act Orange     ▲  Act now
 *   blocked  Danger Crimson ✖  Blocked
 *
 * TODO(M2): contract needed — C2 Status Chip belongs to M2 (`indu/m2-ui-components`, not on
 * main yet). When it lands, render it here instead and keep this component's props, so no screen
 * changes. Until then this is the only place the stage colours are decided.
 */

export const STAGE_STYLE: Readonly<
  Record<ExpiryStage, { icon: string; label: string; className: string }>
> = {
  safe: { icon: '●', label: 'Safe', className: 'bg-safe text-white' },
  watch: { icon: '△', label: 'Watch', className: 'bg-watch text-charcoal' },
  act_now: { icon: '▲', label: 'Act now', className: 'bg-act text-white' },
  blocked: { icon: '✖', label: 'Blocked', className: 'bg-alarm text-white' },
};

/** "84 days left", "1 day left", "expires today", "expired", "expired 3 days ago". */
export function daysLeftText(daysRemaining: number): string {
  if (daysRemaining > 1) return `${daysRemaining} days left`;
  if (daysRemaining === 1) return '1 day left';
  if (daysRemaining === 0) return 'expires today';
  if (daysRemaining === -1) return 'expired yesterday';
  return `expired ${-daysRemaining} days ago`;
}

type ChipTone = { icon: string; label: string; className: string };

/** For things that are not an expiry stage but sit in the same list (a reorder alert). */
export const LOW_STOCK_STYLE: ChipTone = {
  icon: '▼',
  label: 'Low stock',
  className: 'bg-act text-white',
};

export function StageChip({
  stage,
  daysRemaining,
  tone,
}: {
  /** Omit together with passing `tone` for a non-stage chip. */
  stage?: ExpiryStage;
  /** Adds "— 38 days left" after the label. */
  daysRemaining?: number;
  tone?: ChipTone;
}) {
  const style = tone ?? (stage ? STAGE_STYLE[stage] : null);
  if (!style) return null;
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-caption font-semibold ${style.className}`}
    >
      <span aria-hidden="true">{style.icon}</span>
      <span>
        {style.label}
        {daysRemaining !== undefined ? ` — ${daysLeftText(daysRemaining)}` : ''}
      </span>
    </span>
  );
}
