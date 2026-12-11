import type { ReactNode } from 'react';

/** Title block shared by the admin list pages: a coloured hero band with an action on the right. */
export function PageHeader({
  eyebrow,
  title,
  description,
  action,
}: {
  eyebrow: string;
  title: string;
  description: ReactNode;
  action?: ReactNode;
}) {
  return (
    <section className="relative overflow-hidden rounded-modal bg-linear-to-br from-charcoal via-charcoal to-brand-deep p-6 text-cream shadow-level-2 sm:p-8">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0">
        <div className="absolute -top-16 -right-10 h-56 w-56 rounded-full border-[28px] border-white/5" />
        <div className="absolute -right-24 -bottom-24 h-64 w-64 rounded-full bg-brand/25 blur-2xl" />
      </div>
      <div className="relative flex flex-wrap items-end justify-between gap-4">
        <div className="max-w-2xl">
          <p className="text-caption font-semibold tracking-widest text-gold uppercase">
            {eyebrow}
          </p>
          <h1 className="mt-1 text-h1 font-bold tracking-tight">{title}</h1>
          <p className="mt-2 text-body text-cream/75">{description}</p>
        </div>
        {action}
      </div>
    </section>
  );
}

/** One headline number. */
export function StatTile({
  icon,
  label,
  value,
  hint,
}: {
  icon: ReactNode;
  label: string;
  value: ReactNode;
  hint?: string;
}) {
  return (
    <div className="flex items-center gap-4 rounded-card border border-sand bg-white p-4 shadow-level-1">
      <span
        aria-hidden="true"
        className="grid h-11 w-11 shrink-0 place-items-center rounded-control bg-brand/10 text-brand [&>svg]:size-5"
      >
        {icon}
      </span>
      <div className="min-w-0">
        <p className="text-caption font-semibold text-stone">{label}</p>
        <p className="text-h2 leading-tight font-bold text-charcoal tabular-nums">{value}</p>
        {hint ? <p className="truncate text-caption text-stone">{hint}</p> : null}
      </div>
    </div>
  );
}

/** Round initials badge. Decorative: the name is always written next to it. */
export function Avatar({
  name,
  tone = 'brand',
}: {
  name: string;
  tone?: 'brand' | 'gold' | 'ink';
}) {
  const initials =
    name
      .split(/\s+/)
      .filter(Boolean)
      .map((p) => p[0])
      .join('')
      .slice(0, 2)
      .toUpperCase() || '?';
  const colours = {
    brand: 'bg-brand/10 text-brand-deep',
    gold: 'bg-gold/25 text-charcoal',
    ink: 'bg-charcoal/10 text-charcoal',
  }[tone];
  return (
    <span
      aria-hidden="true"
      className={`grid h-9 w-9 shrink-0 place-items-center rounded-full text-caption font-bold ${colours}`}
    >
      {initials}
    </span>
  );
}

/** Status pill with an icon, so state is never carried by colour alone. */
export function Pill({
  tone,
  icon,
  children,
}: {
  tone: 'safe' | 'muted' | 'brand' | 'gold' | 'alarm';
  icon?: ReactNode;
  children: ReactNode;
}) {
  const colours = {
    safe: 'bg-safe/10 text-safe',
    muted: 'bg-sand/70 text-stone',
    brand: 'bg-brand/10 text-brand-deep',
    gold: 'bg-gold/25 text-charcoal',
    alarm: 'bg-alarm/10 text-alarm',
  }[tone];
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-caption font-semibold ${colours}`}
    >
      {icon ? (
        <span aria-hidden="true" className="[&>svg]:size-3.5">
          {icon}
        </span>
      ) : null}
      {children}
    </span>
  );
}
