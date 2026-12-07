import { useId } from 'react';

/**
 * C17 — Filter Chips (UI Design Guide, section 5).
 *
 * Single-select chip bar for quick list filtering (for example, delivery method, active status,
 * or expiry stage) using semantic JogyLink tokens and `aria-pressed` state.
 */
export interface FilterChipOption<T extends string = string> {
  value: T;
  label: string;
  count?: number;
  disabled?: boolean;
}

export interface FilterChipsProps<T extends string = string> {
  label: string;
  showLabel?: boolean;
  options: ReadonlyArray<FilterChipOption<T>>;
  value: T;
  onChange: (value: T) => void;
  className?: string;
}

export function FilterChips<T extends string = string>({
  label,
  showLabel = false,
  options,
  value,
  onChange,
  className,
}: FilterChipsProps<T>) {
  const labelId = useId();

  return (
    <div className={['flex flex-col gap-1.5', className ?? ''].filter(Boolean).join(' ')}>
      {showLabel ? (
        <span id={labelId} className="text-caption font-semibold text-charcoal">
          {label}
        </span>
      ) : null}
      <div
        role="group"
        aria-label={showLabel ? undefined : label}
        aria-labelledby={showLabel ? labelId : undefined}
        className="flex flex-wrap items-center gap-2"
      >
        {options.map((option) => {
          const selected = option.value === value;
          return (
            <button
              key={option.value}
              type="button"
              aria-pressed={selected}
              disabled={option.disabled}
              onClick={() => onChange(option.value)}
              className={[
                'inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-caption font-semibold transition-colors',
                'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand',
                option.disabled
                  ? 'cursor-not-allowed border-sand bg-sand text-stone'
                  : selected
                    ? 'cursor-pointer border-brand bg-brand text-white'
                    : 'cursor-pointer border-sand bg-white text-charcoal hover:bg-cream',
              ].join(' ')}
            >
              <span>{option.label}</span>
              {option.count !== undefined ? (
                <span
                  className={[
                    'rounded-full px-1.5 text-[11px] leading-4 tabular-nums',
                    selected ? 'bg-white/20 text-white' : 'bg-cream text-stone',
                  ].join(' ')}
                >
                  {option.count}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}
