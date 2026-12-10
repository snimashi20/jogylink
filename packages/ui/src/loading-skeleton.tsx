import type { ReactNode } from 'react';

/**
 * C24 — Loading Skeleton (UI Design Guide, section 5).
 *
 * Two pieces with different jobs, because a skeleton has to serve two audiences at once:
 *
 * - `Skeleton` is the grey shape. It is decorative and always `aria-hidden`: a screen reader
 *   gains nothing from hearing "blank, blank, blank" while a table loads.
 * - `LoadingSkeleton` is the announcement. It wraps a group of shapes in one polite live
 *   region with a single readable label, so the screen reader says "Loading sales" once
 *   rather than once per shape.
 *
 * Use them together. A bare `Skeleton` is invisible to assistive technology by design, so a
 * screen that shows only bare skeletons tells a blind user nothing is happening.
 *
 * The pulse is disabled under `prefers-reduced-motion`: a page full of pulsing blocks is a
 * common migraine and vestibular trigger, and the shapes still read as "not loaded yet"
 * without it.
 */
const SHAPES = {
  /** Body copy. The last line is shortened, the way a real paragraph ends mid-width. */
  text: 'h-[15px] rounded-control',
  /** A heading above the text. */
  title: 'h-[24px] w-1/3 rounded-control',
  /** A card, image or chart standing in for a whole panel. */
  block: 'h-24 w-full rounded-card',
  /** An avatar or icon. */
  circle: 'h-10 w-10 rounded-full',
} as const;

export type SkeletonShape = keyof typeof SHAPES;

export interface SkeletonProps {
  shape?: SkeletonShape;
  /** For `shape="text"`: how many lines to draw. Ignored by the other shapes. */
  lines?: number;
  className?: string;
}

const PULSE = 'animate-pulse bg-sand motion-reduce:animate-none';

export function Skeleton({ shape = 'text', lines = 1, className }: SkeletonProps) {
  const base = [PULSE, SHAPES[shape], className ?? ''].filter(Boolean).join(' ');

  if (shape !== 'text' || lines <= 1) {
    return <div aria-hidden="true" className={base} />;
  }

  return (
    <div aria-hidden="true" className="flex flex-col gap-2">
      {Array.from({ length: lines }, (_, i) => (
        <div
          key={i}
          // A paragraph's last line stops short; full-width rows read as a table, not prose.
          className={[base, i === lines - 1 ? 'w-2/3' : 'w-full'].join(' ')}
        />
      ))}
    </div>
  );
}

export interface LoadingSkeletonProps {
  /**
   * What is loading, as a person would say it: "Loading sales", "Loading your cart".
   * Announced once. Keep it short — it is read aloud, not displayed.
   */
  label?: string;
  children: ReactNode;
  className?: string;
}

export function LoadingSkeleton({ label = 'Loading…', children, className }: LoadingSkeletonProps) {
  return (
    <div
      role="status"
      aria-busy="true"
      // Polite, not assertive: nothing has gone wrong, and interrupting whatever the user is
      // reading to say "loading" is worse than telling them a moment later.
      aria-live="polite"
      className={className}
    >
      <span className="sr-only">{label}</span>
      {children}
    </div>
  );
}
