import { cva, type VariantProps } from 'class-variance-authority';
import { AlertTriangle, CircleCheck, CircleSlash, CircleX, Clock, Info } from 'lucide-react';
import type { ReactNode } from 'react';

/**
 * C2 — Status Chip (UI Design Guide, section 5).
 *
 * Colour is never the only signal: every status chip pairs a semantic tint from `tokens.css`
 * with an icon and a readable text label. Watch Amber (`watch`) always uses dark charcoal text.
 */
const statusChip = cva(
  'inline-flex items-center gap-1.5 rounded-full border font-semibold whitespace-nowrap',
  {
    variants: {
      tone: {
        safe: 'border-safe/30 bg-safe/10 text-safe',
        watch: 'border-watch/50 bg-watch/20 text-charcoal',
        act: 'border-act/30 bg-act/10 text-act',
        alarm: 'border-alarm/30 bg-alarm/10 text-alarm',
        info: 'border-info/30 bg-info/10 text-info',
        neutral: 'border-sand bg-cream text-stone',
      },
      size: {
        sm: 'px-2 py-0.5 text-caption',
        md: 'px-2.5 py-1 text-caption',
      },
    },
    defaultVariants: {
      tone: 'neutral',
      size: 'sm',
    },
  },
);

export type StatusChipTone = NonNullable<VariantProps<typeof statusChip>['tone']>;
export type StatusChipSize = NonNullable<VariantProps<typeof statusChip>['size']>;

const DEFAULT_ICONS: Record<StatusChipTone, typeof CircleCheck> = {
  safe: CircleCheck,
  watch: Clock,
  act: AlertTriangle,
  alarm: CircleX,
  info: Info,
  neutral: CircleSlash,
};

export interface StatusChipProps {
  tone: StatusChipTone;
  label: string;
  /** Custom icon node, `undefined` for the tone default, or `null` to omit the icon. */
  icon?: ReactNode | null;
  size?: StatusChipSize;
  className?: string;
}

export function StatusChip({ tone, label, icon, size = 'sm', className }: StatusChipProps) {
  const DefaultIcon = DEFAULT_ICONS[tone];
  const resolvedIcon = icon === undefined ? <DefaultIcon className="h-3.5 w-3.5 shrink-0" /> : icon;

  return (
    <span className={[statusChip({ tone, size }), className ?? ''].filter(Boolean).join(' ')}>
      {resolvedIcon !== null ? (
        <span aria-hidden="true" className="inline-flex shrink-0 items-center">
          {resolvedIcon}
        </span>
      ) : null}
      <span>{label}</span>
    </span>
  );
}
