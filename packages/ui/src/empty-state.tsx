import { Inbox } from 'lucide-react';
import type { ReactNode } from 'react';

/**
 * C12 — Empty State (UI Design Guide, section 5).
 *
 *   +-------------------------------------------+
 *   |                 ( icon )                  |   decorative, hidden from screen readers
 *   |          No returns recorded yet          |   what is empty (Charcoal)
 *   |   Returns captured in the van appear here |   why / what happens next (Stone)
 *   |             [ Clear filters ]             |   optional next action
 *   +-------------------------------------------+
 *
 *  - Never show a blank panel or a bare "No data". Name the missing thing and what to do next.
 *  - Pass `icon={null}` to omit the icon in tight spaces, or pass a custom Lucide icon.
 *  - Use `compact` inside dashboard widgets or secondary panels.
 */
export type EmptyStateProps = {
  title: string;
  /** Plain-language explanation of why the list is empty or how items appear here. */
  description?: string;
  /** Custom icon, `undefined` for the default inbox icon, or `null` to render no icon. */
  icon?: ReactNode | null;
  /** Optional call-to-action button or link (for example, "Add product" or "Clear filters"). */
  action?: ReactNode;
  /** Tighter spacing and smaller heading for dashboard cards and inline panels. */
  compact?: boolean;
  /** Heading tag to fit the surrounding page outline. Defaults to `h2`. */
  headingLevel?: 'h2' | 'h3';
  className?: string;
};

export function EmptyState({
  title,
  description,
  icon,
  action,
  compact = false,
  headingLevel = 'h2',
  className,
}: EmptyStateProps) {
  const Heading = headingLevel;
  const resolvedIcon =
    icon === undefined ? <Inbox className={compact ? 'h-5 w-5' : 'h-6 w-6'} /> : icon;

  return (
    <div
      role="status"
      className={[
        'flex flex-col items-center justify-center rounded-card border border-sand bg-white text-center',
        compact ? 'px-4 py-6' : 'px-6 py-12',
        className ?? '',
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {resolvedIcon !== null && (
        <div
          aria-hidden="true"
          className={[
            'flex items-center justify-center rounded-full bg-cream text-stone',
            compact ? 'mb-3 h-10 w-10' : 'mb-4 h-12 w-12',
          ].join(' ')}
        >
          {resolvedIcon}
        </div>
      )}

      <Heading
        className={['font-semibold text-charcoal', compact ? 'text-h3' : 'text-h2'].join(' ')}
      >
        {title}
      </Heading>

      {description ? <p className="mt-1.5 max-w-md text-body text-stone">{description}</p> : null}

      {action ? <div className={compact ? 'mt-3' : 'mt-5'}>{action}</div> : null}
    </div>
  );
}
