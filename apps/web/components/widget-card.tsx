import type { ReactNode } from 'react';
import { WidgetIcon, type WidgetIconName } from './widget-icon';

type Tone = 'brand' | 'safe' | 'watch' | 'act' | 'alarm' | 'info';

const TONES: Record<Tone, { wrap: string; icon: string }> = {
  brand: { wrap: 'bg-brand/10', icon: 'text-brand' },
  safe: { wrap: 'bg-safe/10', icon: 'text-safe' },
  watch: { wrap: 'bg-watch/20', icon: 'text-charcoal' },
  act: { wrap: 'bg-act/10', icon: 'text-act' },
  alarm: { wrap: 'bg-alarm/10', icon: 'text-alarm' },
  info: { wrap: 'bg-info/10', icon: 'text-info' },
};

type Props = {
  title: string;
  /** Which module's code fills this card, so people know who to ask. */
  owner?: string;
  /** Wide cards take two grid columns. */
  wide?: boolean;
  /** Optional icon, shown in a tinted square like OneShop's StatCard. A NAME, not a
   *  component — see components/widget-icon.tsx for why. */
  icon?: WidgetIconName;
  /** Optional fixed-meaning tint for that square. Defaults to brand. */
  tone?: Tone;
} & (
  | { state?: 'ready'; children: ReactNode }
  | { state: 'empty'; children: ReactNode } // say what is missing and how to fix it
  | { state: 'error'; children: ReactNode } // say what failed and what to do
  | { state: 'not-built'; children?: never }
);

/**
 * One card on the dashboard. Every widget uses this, so they all look and fail the same way:
 *   ready      the numbers
 *   empty      nothing in this date range, with a sentence saying so
 *   error      the data could not load: this card says so, the rest of the page still works
 *   not-built  the owning module has not been built yet
 *
 * Styling follows OneShop POS's dashboard card (tinted icon square, soft shadow, hover lift).
 * The props are unchanged apart from the two optional ones above, so every module's existing
 * <WidgetCard> call keeps working untouched.
 */
export function WidgetCard(props: Props) {
  const { title, owner, wide, icon, tone = 'brand' } = props;
  const state = props.state ?? 'ready';
  const palette = TONES[tone];

  return (
    <section
      aria-label={title}
      className={`flex break-inside-avoid flex-col rounded-card border border-border bg-card p-5 shadow-level-1 transition-shadow hover:shadow-level-2 ${
        wide ? 'md:col-span-2 lg:col-span-3' : ''
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <h2 className="text-h3 font-bold text-foreground">{title}</h2>
        {icon ? (
          <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-md ${palette.wrap}`}>
            <WidgetIcon name={icon} className={`h-5 w-5 ${palette.icon}`} />
          </span>
        ) : null}
      </div>

      <div className="mt-3">
        {state === 'not-built' ? (
          <p className="text-body text-muted-foreground">
            Not built yet{owner ? ` (${owner} adds this)` : ''}.
          </p>
        ) : state === 'error' ? (
          <p role="alert" className="text-body font-semibold text-alarm">
            {props.children}
          </p>
        ) : state === 'empty' ? (
          <p className="text-body text-muted-foreground">{props.children}</p>
        ) : (
          props.children
        )}
      </div>
    </section>
  );
}

/** A big number with a label, the usual widget body. */
export function BigNumber({ value, caption }: { value: string; caption?: string }) {
  return (
    <div>
      <p className="text-[28px] leading-9 font-bold text-foreground">{value}</p>
      {caption ? <p className="text-caption text-muted-foreground">{caption}</p> : null}
    </div>
  );
}
