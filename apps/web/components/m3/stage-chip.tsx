import type { ExpiryStage } from '@jogylink/shared';
import { StatusChip, type StatusChipTone } from '@jogylink/ui';

/**
 * M3 — the expiry stage chip: M2's C2 Status Chip with the words and symbols spec §12 asks for.
 * Never colour alone, always colour + icon + text.
 *
 *   safe     ●  Safe
 *   watch    △  Watch
 *   act_now  ▲  Act now
 *   blocked  ✖  Blocked
 *
 * C2 owns the look; this is the only place a stage is matched to its tone.
 */

type ChipStyle = { icon: string; label: string; tone: StatusChipTone };

export const STAGE_STYLE: Readonly<Record<ExpiryStage, ChipStyle>> = {
  safe: { icon: '●', label: 'Safe', tone: 'safe' },
  watch: { icon: '△', label: 'Watch', tone: 'watch' },
  act_now: { icon: '▲', label: 'Act now', tone: 'act' },
  blocked: { icon: '✖', label: 'Blocked', tone: 'alarm' },
};

/** "84 days left", "1 day left", "expires today", "expired", "expired 3 days ago". */
export function daysLeftText(daysRemaining: number): string {
  if (daysRemaining > 1) return `${daysRemaining} days left`;
  if (daysRemaining === 1) return '1 day left';
  if (daysRemaining === 0) return 'expires today';
  if (daysRemaining === -1) return 'expired yesterday';
  return `expired ${-daysRemaining} days ago`;
}

/** For things that are not an expiry stage but sit in the same list (a reorder alert). */
export const LOW_STOCK_STYLE: ChipStyle = { icon: '▼', label: 'Low stock', tone: 'act' };

export function StageChip({
  stage,
  daysRemaining,
  tone,
}: {
  /** Omit together with passing `tone` for a non-stage chip. */
  stage?: ExpiryStage;
  /** Adds "— 38 days left" after the label. */
  daysRemaining?: number;
  tone?: ChipStyle;
}) {
  const style = tone ?? (stage ? STAGE_STYLE[stage] : null);
  if (!style) return null;
  const days = daysRemaining !== undefined ? ` — ${daysLeftText(daysRemaining)}` : '';
  return <StatusChip tone={style.tone} icon={style.icon} label={`${style.label}${days}`} />;
}
