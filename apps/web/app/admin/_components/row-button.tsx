import {
  forwardRef,
  useId,
  type ButtonHTMLAttributes,
  type MouseEvent,
  type ReactNode,
} from 'react';

/**
 * Compact action button for table rows (Edit, Reset password, Switch on / off).
 *
 * Same accessibility rules as the shared Button: a disabled one must say WHY (`disabledReason`),
 * stays focusable (aria-disabled) and never fires its click.
 *
 *   neutral  Edit, Reset password
 *   danger   Switch off (soft red, not shouting)
 *   success  Switch on
 */
type Tone = 'neutral' | 'danger' | 'success';

const TONES: Record<Tone, string> = {
  neutral: 'border-sand bg-white text-charcoal hover:border-stone hover:bg-cream active:bg-sand/60',
  danger:
    'border-alarm/25 bg-alarm/5 text-alarm hover:border-alarm/50 hover:bg-alarm/10 active:bg-alarm/15',
  success:
    'border-safe/30 bg-safe/5 text-safe hover:border-safe/60 hover:bg-safe/10 active:bg-safe/15',
};

type Props = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'disabled'> & {
  icon?: ReactNode;
  tone?: Tone;
} & ({ disabled?: false; disabledReason?: never } | { disabled: true; disabledReason: string });

export const RowButton = forwardRef<HTMLButtonElement, Props>(function RowButton(
  {
    icon,
    tone = 'neutral',
    disabled = false,
    disabledReason,
    onClick,
    children,
    className,
    ...rest
  },
  ref,
) {
  const reasonId = useId();
  function handleClick(event: MouseEvent<HTMLButtonElement>) {
    if (disabled) {
      event.preventDefault();
      return;
    }
    onClick?.(event);
  }
  return (
    <>
      <button
        ref={ref}
        type="button"
        aria-disabled={disabled || undefined}
        aria-describedby={disabled ? reasonId : undefined}
        title={disabled ? disabledReason : undefined}
        onClick={handleClick}
        className={[
          'inline-flex h-8 items-center gap-1.5 rounded-control border px-2.5 text-caption font-semibold whitespace-nowrap',
          'transition-colors outline-offset-2 focus-visible:outline-2 focus-visible:outline-brand',
          disabled
            ? 'cursor-not-allowed border-sand bg-sand/50 text-stone'
            : `cursor-pointer ${TONES[tone]}`,
          className ?? '',
        ]
          .filter(Boolean)
          .join(' ')}
        {...rest}
      >
        {icon ? (
          <span aria-hidden="true" className="grid place-items-center [&>svg]:size-3.5">
            {icon}
          </span>
        ) : null}
        {children}
      </button>
      {disabled && (
        <span id={reasonId} className="sr-only">
          {disabledReason}
        </span>
      )}
    </>
  );
});
