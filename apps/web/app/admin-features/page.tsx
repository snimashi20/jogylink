import Link from 'next/link';
import type { ElementType, ReactNode, CSSProperties } from 'react';
import {
  ArrowRight,
  BarChart3,
  BellRing,
  Boxes,
  ClipboardList,
  LayoutDashboard,
  LogIn,
  Package,
  PackageCheck,
  Percent,
  RotateCcw,
  Sparkles,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
  Store,
  Users,
  Wallet,
  WifiOff,
} from 'lucide-react';
import { ExpirySimulator, FloatingSweets, PriceSimulator, Reveal } from './interactive';

export const metadata = {
  title: 'Admin features · JogyLink',
  description:
    'See what the JogyLink admin can do: stock, expiry, prices, credit and orders for Jogy Products.',
};

/* ---------- content (edit here) ---------- */
const NAV = [
  ['Modules', '#modules'],
  ['Expiry', '#expiry'],
  ['Stock', '#stock'],
  ['Pricing', '#pricing'],
  ['Roles', '#roles'],
  ['Guides', '#guides'],
] as const;

const SWEETS = ['Kavum', 'Aluwa', 'Kalu Dodol', 'Athirasa'];

const MODULES: { icon: ElementType; title: string; text: string; where: string }[] = [
  {
    icon: LayoutDashboard,
    title: 'Dashboard',
    text: 'Today’s sales, credit owed, stock at risk and what needs a call, on one screen.',
    where: 'Admin › Dashboard',
  },
  {
    icon: Package,
    title: 'Products',
    text: 'Every sweet with its wholesale and website price side by side. Switch items on or off.',
    where: 'Admin › Products',
  },
  {
    icon: PackageCheck,
    title: 'Goods received',
    text: 'Log each delivery as a batch: quantity, purchase price, production and expiry dates.',
    where: 'Inventory › Goods received',
  },
  {
    icon: Boxes,
    title: 'Stock',
    text: 'See what is in the store and on the lorry, and move stock between the five places.',
    where: 'Inventory › Stock',
  },
  {
    icon: BellRing,
    title: 'Expiry alerts',
    text: 'Alerts stay on screen until you record what you did about them.',
    where: 'Inventory › Expiry alerts',
  },
  {
    icon: Wallet,
    title: 'Credit',
    text: 'Who owes what, how old it is, and when it is due. Payments by cash or card.',
    where: 'Sales › Credit',
  },
  {
    icon: RotateCcw,
    title: 'Returns',
    text: 'Photo evidence, partial returns and supplier claims, with the proof attached.',
    where: 'Inventory › Returns',
  },
  {
    icon: ShoppingBag,
    title: 'Website orders',
    text: 'Online orders, cash on delivery, courier tracking and SMS updates.',
    where: 'Sales › Website orders',
  },
  {
    icon: Store,
    title: 'Shops & routes',
    text: 'Shops with credit limits, routes, and a suggested van load from past orders.',
    where: 'Field › Shops, Routes',
  },
  {
    icon: BarChart3,
    title: 'Reports',
    text: 'Sales, stock and credit reports for any date range.',
    where: 'Insights › Reports',
  },
];

const STAGES = [
  { name: 'Fresh', days: '46+ days', bg: 'bg-safe', note: 'Sell as normal.' },
  { name: 'Watch', days: '45 to 22 days', bg: 'bg-watch', note: 'Push in the next route.' },
  { name: 'Act', days: '21 to 8 days', bg: 'bg-act', note: 'Discount or move it now.' },
  {
    name: 'Danger',
    days: 'Under 7 days',
    bg: 'bg-alarm',
    note: 'Pull from sale; plan the return.',
  },
] as const;

const PLACES = [
  { name: 'Store', sellable: true, text: 'Main stock room.' },
  { name: 'Lorry', sellable: true, text: 'Loaded for today’s route.' },
  { name: 'Lorry quarantine', sellable: false, text: 'Returns picked up on the road.' },
  { name: 'Quarantine', sellable: false, text: 'Returned goods waiting for a decision.' },
  { name: 'Disposed', sellable: false, text: 'Written off. History is kept.' },
] as const;

const ROLES = [
  {
    icon: ShieldCheck,
    who: 'Owner',
    where: 'Admin website',
    text: 'Sets prices, receives goods, manages users and settings, and sees every report.',
  },
  {
    icon: Smartphone,
    who: 'Worker',
    where: 'POS app on the van',
    text: 'Loads the van, bills shops, takes payment and signatures. Works with no signal and syncs later.',
  },
  {
    icon: ShoppingBag,
    who: 'Customer',
    where: 'Public website',
    text: 'Browses, orders, pays by card or on delivery, and tracks the order. Sees website prices only.',
  },
] as const;

const GUIDES = [
  {
    title: 'Add a new product',
    steps: [
      'Open Products and press Add product.',
      'Enter the code, name and wholesale price.',
      'Check the website price shown, then save.',
    ],
  },
  {
    title: 'Receive a delivery',
    steps: [
      'Open Goods received and add a batch.',
      'Enter quantity, purchase price and both dates.',
      'Stock appears in the store at once.',
    ],
  },
  {
    title: 'Handle an expiry alert',
    steps: [
      'Open Expiry alerts and pick the batch.',
      'Decide: discount, move, or return it.',
      'Record the outcome so the alert clears.',
    ],
  },
] as const;

/* ---------- small building blocks ---------- */
/** A scalloped edge, like the reference pages: a row of round bumps in the colour of the section above. */
function Scallop({ colour, flip = false }: { colour: string; flip?: boolean }) {
  const style: CSSProperties = {
    backgroundImage: `radial-gradient(circle at 20px ${flip ? '20px' : '0'}, transparent 19px, ${colour} 20px)`,
    backgroundSize: '40px 20px',
    backgroundRepeat: 'repeat-x',
  };
  return <div aria-hidden="true" className="h-5 w-full" style={style} />;
}

function Heading({
  eyebrow,
  title,
  text,
  light = false,
}: {
  eyebrow: string;
  title: string;
  text?: string;
  light?: boolean;
}) {
  return (
    <div className="mx-auto max-w-2xl text-center">
      <p
        className={`text-caption font-semibold tracking-widest uppercase ${light ? 'text-gold' : 'text-brand'}`}
      >
        {eyebrow}
      </p>
      <h2
        className={`mt-2 text-display leading-tight font-bold tracking-tight ${light ? 'text-cream' : 'text-charcoal'}`}
      >
        {title}
      </h2>
      {text ? (
        <p className={`mt-3 text-h3 ${light ? 'text-cream/75' : 'text-stone'}`}>{text}</p>
      ) : null}
    </div>
  );
}

function Section({
  id,
  className = '',
  children,
}: {
  id?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section id={id} className={`scroll-mt-20 px-4 py-16 sm:py-20 ${className}`}>
      <div className="mx-auto max-w-6xl">
        <Reveal>{children}</Reveal>
      </div>
    </section>
  );
}

/* ---------- page ---------- */
const CSS = `
@keyframes af-sprinkle{0%{transform:translateY(0) rotate(0);opacity:0}10%{opacity:.9}100%{transform:translateY(-620px) rotate(360deg);opacity:0}}
.af-sprinkle{position:absolute;bottom:-12px;border-radius:9999px;animation:af-sprinkle linear infinite}
@keyframes af-blink{0%,92%,100%{transform:scaleY(1)}96%{transform:scaleY(.1)}}
.af-blink{transform-box:fill-box;transform-origin:center;animation:af-blink 4s infinite}
@keyframes af-shake{0%,100%{transform:translateX(0) rotate(0)}25%{transform:translateX(-3px) rotate(-2deg)}75%{transform:translateX(3px) rotate(2deg)}}
.af-shake{transform-box:fill-box;transform-origin:center bottom;animation:af-shake .35s infinite}
@keyframes af-drop{0%{transform:translateY(0);opacity:0}20%{opacity:1}100%{transform:translateY(26px);opacity:0}}
.af-drop{animation:af-drop 1.4s infinite}
@keyframes af-pulse{0%,35%,100%{box-shadow:0 0 0 0 rgba(228,0,43,0);transform:none}12%{box-shadow:0 0 0 6px rgba(228,0,43,.22);transform:translateY(-4px)}}
.af-pulse{animation:af-pulse 6s ease-in-out infinite}
@media (prefers-reduced-motion:reduce){.af-sprinkle,.af-blink,.af-shake,.af-drop,.af-pulse{animation:none}}
`;

export default function AdminFeaturesPage() {
  const cta = { href: '/login', label: 'Sign in to admin', Icon: LogIn };

  return (
    <div className="bg-cream text-charcoal">
      <style dangerouslySetInnerHTML={{ __html: CSS }} />
      {/* Top bar */}
      <header className="sticky top-0 z-40 border-b border-sand bg-cream/90 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4">
          <Link href="/admin-features" className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className="grid h-9 w-9 place-items-center rounded-control bg-brand font-bold text-white"
            >
              J
            </span>
            <span className="text-h3 font-bold tracking-tight uppercase">JogyLink</span>
          </Link>
          <nav aria-label="On this page" className="hidden items-center gap-1 md:flex">
            {NAV.map(([label, href]) => (
              <a
                key={href}
                href={href}
                className="rounded-full px-3 py-1.5 text-body font-medium text-charcoal transition-colors hover:bg-brand/10 hover:text-brand-deep"
              >
                {label}
              </a>
            ))}
          </nav>
          <Link
            href={cta.href}
            className="inline-flex h-10 items-center gap-2 rounded-full bg-brand px-5 text-body font-semibold text-white transition-colors hover:bg-brand-deep"
          >
            <cta.Icon aria-hidden className="size-4" /> {cta.label}
          </Link>
        </div>
      </header>

      <main>
        {/* Hero */}
        <section className="relative isolate overflow-hidden bg-linear-to-b from-brand/20 via-cream to-cream px-4 pt-20 pb-32 text-center">
          <FloatingSweets />
          <div className="relative mx-auto max-w-3xl">
            <p className="inline-flex items-center gap-2 rounded-full bg-white/80 px-4 py-1.5 text-caption font-semibold tracking-widest text-brand uppercase shadow-level-1 backdrop-blur">
              <Sparkles aria-hidden className="size-4" /> Admin features
            </p>
            <h1 className="animate-rise mt-6 text-[44px] leading-[1.05] font-bold tracking-tight sm:text-[68px] motion-reduce:animate-none">
              Run every sweet from <span className="text-brand">one screen</span>
            </h1>
            <p className="mx-auto mt-5 max-w-2xl text-h3 text-stone">
              Stock, expiry, prices, credit and orders for Jogy Products. Scroll down, play with the
              sweets, and see what the admin can do before you sign in.
            </p>
            <div className="mt-8 flex flex-wrap justify-center gap-3">
              <Link
                href={cta.href}
                className="inline-flex h-13 items-center gap-2 rounded-full bg-brand px-8 text-h3 font-semibold text-white shadow-level-3 transition-all hover:-translate-y-0.5 hover:bg-brand-deep"
              >
                <cta.Icon aria-hidden className="size-5" /> {cta.label}
              </Link>
              <a
                href="#expiry"
                className="inline-flex h-13 items-center gap-2 rounded-full border border-charcoal bg-white px-8 text-h3 font-semibold transition-colors hover:bg-cream"
              >
                Watch it work <ArrowRight aria-hidden className="size-5" />
              </a>
            </div>
          </div>
        </section>

        {/* Modules: category row + carousel */}
        <Section id="modules">
          <Heading
            eyebrow="The toolbox"
            title="Explore the system"
            text="Ten areas an admin works in every week. Slide through them."
          />
          <ul className="mt-10 flex snap-x snap-mandatory gap-4 overflow-x-auto pb-4 [scrollbar-width:thin]">
            {MODULES.map(({ icon: Icon, title, text, where }) => (
              <li
                key={title}
                className="w-72 shrink-0 snap-start rounded-card border border-sand bg-white p-6 shadow-level-1 transition-shadow hover:shadow-level-3"
              >
                <span
                  aria-hidden="true"
                  className="grid size-14 place-items-center rounded-full bg-brand/10 text-brand"
                >
                  <Icon className="size-7" />
                </span>
                <h3 className="mt-4 text-h2 font-bold">{title}</h3>
                <p className="mt-2 text-body text-stone">{text}</p>
                <p className="mt-4 inline-block rounded-full bg-gold/25 px-3 py-1 text-caption font-semibold">
                  {where}
                </p>
              </li>
            ))}
          </ul>
        </Section>

        {/* Star feature: expiry */}
        <Scallop colour="var(--color-brand-deep)" />
        <Section id="expiry" className="bg-brand-deep text-cream">
          <Heading
            light
            eyebrow="Our star feature"
            title="Nothing expires by surprise"
            text="Drag the slider, or press play, and watch how a sweet feels as its expiry date gets closer. The system sorts every batch the same way and always sells the oldest first."
          />
          <ExpirySimulator />
        </Section>
        <Scallop colour="var(--color-brand-deep)" flip />

        {/* Stock locations */}
        <Section id="stock">
          <Heading
            eyebrow="Where stock lives"
            title="Five places, one clear trail"
            text="Only the store and the lorry hold stock that can be sold. Returned goods never go back on sale by accident."
          />
          <ol className="mt-10 grid gap-3 md:grid-cols-5">
            {PLACES.map((p, i) => (
              <li
                key={p.name}
                style={{ animationDelay: `${i * 1.1}s` }}
                className={`af-pulse relative rounded-card border p-5 ${p.sellable ? 'border-safe/40 bg-safe/5' : 'border-sand bg-white'}`}
              >
                <span aria-hidden="true" className="text-caption font-bold text-stone">
                  0{i + 1}
                </span>
                <h3 className="text-h3 font-bold">{p.name}</h3>
                <p className="mt-1 text-body text-stone">{p.text}</p>
                <span
                  className={`mt-3 inline-block rounded-full px-2.5 py-0.5 text-caption font-semibold ${p.sellable ? 'bg-safe/15 text-safe' : 'bg-sand text-stone'}`}
                >
                  {p.sellable ? 'Can be sold' : 'Not for sale'}
                </span>
              </li>
            ))}
          </ol>
        </Section>

        {/* Pricing */}
        <Section id="pricing" className="bg-white">
          <div className="grid items-center gap-10 lg:grid-cols-2">
            <div>
              <p className="text-caption font-semibold tracking-widest text-brand uppercase">
                The pricing rule
              </p>
              <h2 className="mt-2 text-display leading-tight font-bold tracking-tight">
                You set one price. The website follows.
              </h2>
              <p className="mt-4 text-h3 text-stone">
                Only the wholesale price is stored. The website price is worked out as wholesale ×
                markup (1.10 by default), so the two can never drift apart. A product can carry its
                own markup.
              </p>
              <ul className="mt-6 space-y-3 text-body">
                {[
                  'Shops and the POS only ever see wholesale prices.',
                  'Customers on the website only ever see website prices.',
                  'The markup can never go below 1.00, so online is never cheaper than a shop.',
                ].map((t) => (
                  <li key={t} className="flex gap-3">
                    <Percent aria-hidden className="mt-0.5 size-5 shrink-0 text-brand" />
                    {t}
                  </li>
                ))}
              </ul>
            </div>
            <PriceSimulator />
          </div>
        </Section>

        {/* Roles */}
        <Section id="roles">
          <Heading eyebrow="Who does what" title="Three kinds of people, three doors in" />
          <div className="mt-10 grid gap-5 md:grid-cols-3">
            {ROLES.map(({ icon: Icon, who, where, text }) => (
              <article
                key={who}
                className="rounded-card border border-sand bg-white p-7 shadow-level-1"
              >
                <span
                  aria-hidden="true"
                  className="grid size-12 place-items-center rounded-full bg-gold/30"
                >
                  <Icon className="size-6" />
                </span>
                <h3 className="mt-4 text-h2 font-bold">{who}</h3>
                <p className="text-body font-semibold text-brand-deep">{where}</p>
                <p className="mt-2 text-body text-stone">{text}</p>
              </article>
            ))}
          </div>
          <p className="mt-6 flex items-center justify-center gap-2 text-center text-body text-stone">
            <WifiOff aria-hidden className="size-4" /> The POS keeps working offline and never loses
            or doubles a sale when it reconnects.
          </p>
        </Section>

        {/* Guides */}
        <Scallop colour="var(--color-brand)" />
        <Section id="guides" className="bg-brand">
          <Heading light eyebrow="Quick guides" title="Three jobs, three minutes each" />
          <div className="mt-10 grid gap-5 md:grid-cols-3">
            {GUIDES.map((g) => (
              <article
                key={g.title}
                className="rounded-card bg-white p-6 text-charcoal shadow-level-3"
              >
                <ClipboardList aria-hidden className="size-6 text-brand" />
                <h3 className="mt-3 text-h2 font-bold">{g.title}</h3>
                <ol className="mt-4 space-y-3">
                  {g.steps.map((s, i) => (
                    <li key={s} className="flex gap-3 text-body">
                      <span
                        aria-hidden="true"
                        className="grid size-6 shrink-0 place-items-center rounded-full bg-gold text-caption font-bold"
                      >
                        {i + 1}
                      </span>
                      {s}
                    </li>
                  ))}
                </ol>
              </article>
            ))}
          </div>
        </Section>
        <Scallop colour="var(--color-brand)" flip />

        {/* Final call to action */}
        <Section className="text-center">
          <Users aria-hidden className="mx-auto size-10 text-brand" />
          <h2 className="mt-3 text-display font-bold tracking-tight">Ready to run the day?</h2>
          <p className="mt-2 text-h3 text-stone">Sign in and start with the dashboard.</p>
          <Link
            href={cta.href}
            className="mt-6 inline-flex h-12 items-center gap-2 rounded-full bg-brand px-8 text-h3 font-semibold text-white shadow-level-2 transition-colors hover:bg-brand-deep"
          >
            <cta.Icon aria-hidden className="size-5" /> {cta.label}
          </Link>
        </Section>
      </main>

      <footer className="border-t border-sand bg-white px-4 py-8 text-center text-caption text-stone">
        © Jogy Products · JogyLink
      </footer>
    </div>
  );
}
