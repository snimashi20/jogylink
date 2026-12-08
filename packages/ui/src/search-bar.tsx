'use client';

import { Search, X } from 'lucide-react';
import { forwardRef, useId, useRef, type InputHTMLAttributes } from 'react';

/**
 * C16 — Search Bar (UI Design Guide, section 5).
 *
 * Accessible search input with leading search icon and an explicit clear button that resets
 * the query and returns keyboard focus to the field.
 */
export interface SearchBarProps extends Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'type' | 'value' | 'onChange' | 'size'
> {
  value: string;
  onChange: (value: string) => void;
  /** Accessible field label. Defaults to "Search". */
  label?: string;
  /** Shows the label visibly above the input when true; otherwise screen-reader only. */
  showLabel?: boolean;
  /** Accessible label for the clear button. Defaults to "Clear search". */
  clearLabel?: string;
}

export const SearchBar = forwardRef<HTMLInputElement, SearchBarProps>(function SearchBar(
  {
    value,
    onChange,
    label = 'Search',
    showLabel = false,
    clearLabel = 'Clear search',
    placeholder = 'Search…',
    disabled = false,
    className,
    id,
    ...rest
  },
  forwardedRef,
) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const innerRef = useRef<HTMLInputElement | null>(null);

  function setRefs(node: HTMLInputElement | null) {
    innerRef.current = node;
    if (typeof forwardedRef === 'function') forwardedRef(node);
    else if (forwardedRef) forwardedRef.current = node;
  }

  function handleClear() {
    onChange('');
    innerRef.current?.focus();
  }

  return (
    <div className={['flex flex-col gap-1', className ?? ''].filter(Boolean).join(' ')}>
      <label
        htmlFor={inputId}
        className={showLabel ? 'text-caption font-semibold text-charcoal' : 'sr-only'}
      >
        {label}
      </label>
      <div className="relative flex items-center">
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute left-3 h-4 w-4 text-stone"
        />
        <input
          ref={setRefs}
          id={inputId}
          type="search"
          value={value}
          disabled={disabled}
          placeholder={placeholder}
          onChange={(event) => onChange(event.target.value)}
          className={[
            'h-9 w-full rounded-control border border-sand bg-white pr-9 pl-9 text-body text-charcoal',
            'placeholder:text-stone focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-brand',
            'disabled:cursor-not-allowed disabled:bg-cream disabled:text-stone',
            '[&::-webkit-search-cancel-button]:appearance-none',
          ].join(' ')}
          {...rest}
        />
        {value.length > 0 && !disabled ? (
          <button
            type="button"
            aria-label={clearLabel}
            onClick={handleClear}
            className="absolute right-2 inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-control text-stone hover:bg-cream hover:text-charcoal focus-visible:outline-2 focus-visible:outline-brand"
          >
            <X aria-hidden="true" className="h-3.5 w-3.5" />
          </button>
        ) : null}
      </div>
    </div>
  );
});
