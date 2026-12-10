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
  ShieldCheck,
  ShoppingBag,
  Smartphone,
  Store,
  Users,
  Wallet,
  WifiOff,
} from 'lucide-react';
import { ProductIllustration } from '@jogylink/ui';
import { getSession } from '../../lib/session';

export const metadata = {
  title: 'How the system works · JogyLink',
  description: 'A guided tour of the JogyLink business system for Jogy Products admins.',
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
  { icon: LayoutDashboard, title: 'Dashboard', text: 'Today’s sales, credit owed, stock at risk and what needs a call, on one screen.', where: 'Admin › Dashboard' },
  { icon: Package, title: 'Products', text: 'Every sweet with its wholesale and website price side by side. Switch items on or off.', where: 'Admin › Products' },
  { icon: PackageCheck, title: 'Goods received', text: 'Log each delivery as a batch: quantity, purchase price, production and expiry dates.', where: 'Inventory › Goods received' },
  { icon: Boxes, title: 'Stock', text: 'See what is in the store and on the lorry, and move stock between the five places.', where: 'Inventory › Stock' },
  { icon: BellRing, title: 'Expiry alerts', text: 'Alerts stay on screen until you record what you did about them.', where: 'Inventory › Expiry alerts' },
  { icon: Wallet, title: 'Credit', text: 'Who owes what, how old it is, and when it is due. Payments by cash or card.', where: 'Sales › Credit' },
  { icon: RotateCcw, title: 'Returns', text: 'Photo evidence, partial returns and supplier claims, with the proof attached.', where: 'Inventory › Returns' },
  { icon: ShoppingBag, title: 'Website orders', text: 'Online orders, cash on delivery, courier tracking and SMS updates.', where: 'Sales › Website orders' },
  { icon: Store, title: 'Shops & routes', text: 'Shops with credit limits, routes, and a suggested van load from past orders.', where: 'Field › Shops, Routes' },
  { icon: BarChart3, title: 'Reports', text: 'Sales, stock and credit reports for any date range.', where: 'Insights › Reports' },
];

const STAGES = [
  { name: 'Fresh', days: '46+ days', bg: 'bg-safe', note: 'Sell as normal.' },
  { name: 'Watch', days: '45 to 22 days', bg: 'bg-watch', note: 'Push in the next route.' },
  { name: 'Act', days: '21 to 8 days', bg: 'bg-act', note: 'Discount or move it now.' },
  { name: 'Danger', days: 'Under 7 days', bg: 'bg-alarm', note: 'Pull from sale; plan the return.' },
] as const;

const PLACES = [
  { name: 'Store', sellable: true, text: 'Main stock room.' },
  { name: 'Lorry', sellable: true, text: 'Loaded for today’s route.' },
  { name: 'Lorry quarantine', sellable: false, text: 'Returns picked up on the road.' },
  { name: 'Quarantine', sellable: false, text: 'Returned goods waiting for a decision.' },
  { name: 'Disposed', sellable: false, text: 'Written off. History is kept.' },
] as const;

const ROLES = [
  { icon: ShieldCheck, who: 'Owner', where: 'Admin website', text: 'Sets prices, receives goods, manages users and settings, and sees every report.' },
  { icon: Smartphone, who: 'Worker', where: 'POS app on the van', text: 'Loads the van, bills shops, takes payment and signatures. Works with no signal and syncs later.' },
  { icon: ShoppingBag, who: 'Customer', where: 'Public website', text: 'Browses, orders, pays by card or on delivery, and tracks the order. Sees website prices only.' },
] as const;

const GUIDES = [
  { title: 'Add a new product', steps: ['Open Products and press Add product.', 'Enter the code, name and wholesale price.', 'Check the website price shown, then save.'] },
  { title: 'Receive a delivery', steps: ['Open Goods received and add a batch.', 'Enter quantity, purchase price and both dates.', 'Stock appears in the store at once.'] },
  { title: 'Handle an expiry alert', steps: ['Open Expiry alerts and pick the batch.', 'Decide: discount, move, or return it.', 'Record the outcome so the alert clears.'] },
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

function Heading({ eyebrow, title, text, light = false }: { eyebrow: string; title: string; text?: string; light?: boolean }) {
  return (
    <div className="mx-auto max-w-2xl text-center">
      <p className={`text-caption font-semibold tracking-widest uppercase ${light ? 'text-gold' : 'text-brand'}`}>{eyebrow}</p>
      <h2 className={`mt-2 text-display leading-tight font-bold tracking-tight ${light ? 'text-cream' : 'text-charcoal'}`}>{title}</h2>
      {text ? <p className={`mt-3 text-h3 ${light ? 'text-cream/75' : 'text-stone'}`}>{text}</p> : null}
    </div>
  );
}

function Section({ id, className = '', children }: { id?: string; className?: string; children: ReactNode }) {
  return (
    <section id={id} className={`scroll-mt-20 px-4 py-16 sm:py-20 ${className}`}>
      <div className="mx-auto max-w-6xl">{children}</div>
    </section>
  );
}

/* ---------- page ---------- */
export default async function SystemGuidePage() {
  const user = await getSession();
  const cta = user
    ? { href: '/admin', label: 'Open dashboard', Icon: LayoutDashboard }
    : { href: '/login', label: 'Sign in', Icon: LogIn };

  return (
    <div className="bg-cream text-charcoal">
      {/* Top bar */}
      <header className="sticky top-0 z-40 border-b border-sand bg-cream/90 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4">
          <Link href="/system-guide" className="flex items-center gap-2">
            <span aria-hidden="true" className="grid h-9 w-9 place-items-center rounded-control bg-brand font-bold text-white">J</span>
            <span className="text-h3 font-bold tracking-tight uppercase">JogyLink</span>
          </Link>
          <nav aria-label="On this page" className="hidden items-center gap-1 md:flex">
            {NAV.map(([label, href]) => (
              <a key={href} href={href} className="rounded-full px-3 py-1.5 text-body font-medium text-charcoal transition-colors hover:bg-brand/10 hover:text-brand-deep">
                {label}
              </a>
            ))}
          </nav>
          <Link href={cta.href} className="inline-flex h-10 items-center gap-2 rounded-full bg-brand px-5 text-body font-semibold text-white transition-colors hover:bg-brand-deep">
            <cta.Icon aria-hidden className="size-4" /> {cta.label}
          </Link>
        </div>
      </header>

      <main>
        {/* Hero */}
        <section className="relative overflow-hidden bg-linear-to-b from-brand/15 via-cream to-cream px-4 pt-14 pb-20 text-center">
          <div aria-hidden="true" className="pointer-events-none absolute inset-0">
            <div className="absolute -top-24 left-1/2 h-72 w-[40rem] -translate-x-1/2 rounded-full bg-gold/25 blur-3xl" />
          </div>
          <div className="relative mx-auto flex max-w-3xl justify-center gap-3 sm:gap-5">
            {SWEETS.map((name, i) => (
              <div
                key={name}
                style={{ animationDelay: `${i * 140}ms` }}
                className="animate-float size-20 overflow-hidden rounded-full border-4 border-white shadow-level-3 sm:size-32 motion-reduce:animate-none"
              >
                <ProductIllustration name={name} label={name} className="size-full" />
              </div>
            ))}
          </div>
          <h1 className="animate-rise relative mx-auto mt-10 max-w-3xl text-[44px] leading-[1.05] font-bold tracking-tight sm:text-[60px] motion-reduce:animate-none">
            Where every sweet is <span className="text-brand">counted</span>
          </h1>
          <p className="relative mx-auto mt-5 max-w-2xl text-h3 text-stone">
            A guided tour of how the Jogy Products business system works: stock, prices, credit and
            orders, in one place for the owner.
          </p>
          <div className="relative mt-8 flex flex-wrap justify-center gap-3">
            <a href="#modules" className="inline-flex h-12 items-center gap-2 rounded-full bg-brand px-7 text-h3 font-semibold text-white shadow-level-2 transition-colors hover:bg-brand-deep">
              Explore the system <ArrowRight aria-hidden className="size-5" />
            </a>
            <Link href={cta.href} className="inline-flex h-12 items-center gap-2 rounded-full border border-charcoal bg-white px-7 text-h3 font-semibold transition-colors hover:bg-cream">
              {cta.label}
            </Link>
          </div>
        </section>

        {/* Modules: category row + carousel */}
        <Section id="modules">
          <Heading eyebrow="The toolbox" title="Explore the system" text="Ten areas an admin works in every week. Slide through them." />
          <ul className="mt-10 flex snap-x snap-mandatory gap-4 overflow-x-auto pb-4 [scrollbar-width:thin]">
            {MODULES.map(({ icon: Icon, title, text, where }) => (
              <li key={title} className="w-72 shrink-0 snap-start rounded-card border border-sand bg-white p-6 shadow-level-1 transition-shadow hover:shadow-level-3">
                <span aria-hidden="true" className="grid size-14 place-items-center rounded-full bg-brand/10 text-brand">
                  <Icon className="size-7" />
                </span>
                <h3 className="mt-4 text-h2 font-bold">{title}</h3>
                <p className="mt-2 text-body text-stone">{text}</p>
                <p className="mt-4 inline-block rounded-full bg-gold/25 px-3 py-1 text-caption font-semibold">{where}</p>
              </li>
            ))}
          </ul>
        </Section>

        {/* Star feature: expiry */}
        <Scallop colour="var(--color-brand-deep)" />
        <Section id="expiry" className="bg-brand-deep text-cream">
          <Heading light eyebrow="Our star feature" title="Nothing expires by surprise" text="Every batch carries an expiry date, and the system sorts it into four stages. The oldest stock is always sold first (first expiry, first out)." />
          <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {STAGES.map((s, i) => (
              <div key={s.name} className="rounded-card bg-white p-6 text-charcoal shadow-level-3">
                <span className={`grid size-12 place-items-center rounded-full text-h3 font-bold text-white ${s.bg} ${s.name === 'Watch' ? 'text-charcoal' : ''}`} aria-hidden="true">{i + 1}</span>
                <h3 className="mt-4 text-h2 font-bold">{s.name}</h3>
                <p className="text-body font-semibold">{s.days}</p>
                <p className="mt-2 text-body text-stone">{s.note}</p>
              </div>
            ))}
          </div>
          <p className="mx-auto mt-8 flex max-w-2xl items-center justify-center gap-2 text-center text-body text-cream/80">
            <BellRing aria-hidden className="size-5 shrink-0 text-gold" /> An alert stays visible until you log what you did about it.
          </p>
        </Section>
        <Scallop colour="var(--color-brand-deep)" flip />

        {/* Stock locations */}
        <Section id="stock">
          <Heading eyebrow="Where stock lives" title="Five places, one clear trail" text="Only the store and the lorry hold stock that can be sold. Returned goods never go back on sale by accident." />
          <ol className="mt-10 grid gap-3 md:grid-cols-5">
            {PLACES.map((p, i) => (
              <li key={p.name} className={`relative rounded-card border p-5 ${p.sellable ? 'border-safe/40 bg-safe/5' : 'border-sand bg-white'}`}>
                <span aria-hidden="true" className="text-caption font-bold text-stone">0{i + 1}</span>
                <h3 className="text-h3 font-bold">{p.name}</h3>
                <p className="mt-1 text-body text-stone">{p.text}</p>
                <span className={`mt-3 inline-block rounded-full px-2.5 py-0.5 text-caption font-semibold ${p.sellable ? 'bg-safe/15 text-safe' : 'bg-sand text-stone'}`}>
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
              <p className="text-caption font-semibold tracking-widest text-brand uppercase">The pricing rule</p>
              <h2 className="mt-2 text-display leading-tight font-bold tracking-tight">You set one price. The website follows.</h2>
              <p className="mt-4 text-h3 text-stone">
                Only the wholesale price is stored. The website price is worked out as wholesale × markup (1.10 by default), so the two can never drift apart. A product can carry its own markup.
              </p>
              <ul className="mt-6 space-y-3 text-body">
                {['Shops and the POS only ever see wholesale prices.', 'Customers on the website only ever see website prices.', 'The markup can never go below 1.00, so online is never cheaper than a shop.'].map((t) => (
                  <li key={t} className="flex gap-3"><Percent aria-hidden className="mt-0.5 size-5 shrink-0 text-brand" />{t}</li>
                ))}
              </ul>
            </div>
            <div className="rounded-modal bg-linear-to-br from-gold/30 to-brand/10 p-8">
              <div className="flex items-center justify-around gap-2 text-center">
                <div><p className="text-caption font-semibold text-stone">Wholesale</p><p className="text-h1 font-bold tabular-nums">Rs 100.00</p></div>
                <span aria-hidden="true" className="text-h2 font-bold text-brand">× 1.10</span>
                <div><p className="text-caption font-semibold text-stone">Website</p><p className="text-h1 font-bold text-brand-deep tabular-nums">Rs 110.00</p></div>
              </div>
              <p className="mt-6 rounded-card bg-white/70 p-4 text-center text-body">With its own markup of 1.25, the same product is <strong>Rs 125.00</strong> online.</p>
            </div>
          </div>
        </Section>

        {/* Roles */}
        <Section id="roles">
          <Heading eyebrow="Who does what" title="Three kinds of people, three doors in" />
          <div className="mt-10 grid gap-5 md:grid-cols-3">
            {ROLES.map(({ icon: Icon, who, where, text }) => (
              <article key={who} className="rounded-card border border-sand bg-white p-7 shadow-level-1">
                <span aria-hidden="true" className="grid size-12 place-items-center rounded-full bg-gold/30"><Icon className="size-6" /></span>
                <h3 className="mt-4 text-h2 font-bold">{who}</h3>
                <p className="text-body font-semibold text-brand-deep">{where}</p>
                <p className="mt-2 text-body text-stone">{text}</p>
              </article>
            ))}
          </div>
          <p className="mt-6 flex items-center justify-center gap-2 text-center text-body text-stone">
            <WifiOff aria-hidden className="size-4" /> The POS keeps working offline and never loses or doubles a sale when it reconnects.
          </p>
        </Section>

        {/* Guides */}
        <Scallop colour="var(--color-brand)" />
        <Section id="guides" className="bg-brand">
          <Heading light eyebrow="Quick guides" title="Three jobs, three minutes each" />
          <div className="mt-10 grid gap-5 md:grid-cols-3">
            {GUIDES.map((g) => (
              <article key={g.title} className="rounded-card bg-white p-6 text-charcoal shadow-level-3">
                <ClipboardList aria-hidden className="size-6 text-brand" />
                <h3 className="mt-3 text-h2 font-bold">{g.title}</h3>
                <ol className="mt-4 space-y-3">
                  {g.steps.map((s, i) => (
                    <li key={s} className="flex gap-3 text-body">
                      <span aria-hidden="true" className="grid size-6 shrink-0 place-items-center rounded-full bg-gold text-caption font-bold">{i + 1}</span>{s}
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
          <p className="mt-2 text-h3 text-stone">Head to the admin website and start with the dashboard.</p>
          <Link href={cta.href} className="mt-6 inline-flex h-12 items-center gap-2 rounded-full bg-brand px-8 text-h3 font-semibold text-white shadow-level-2 transition-colors hover:bg-brand-deep">
            <cta.Icon aria-hidden className="size-5" /> {cta.label}
          </Link>
        </Section>
      </main>

      <footer className="border-t border-sand bg-white px-4 py-8 text-center text-caption text-stone">
        © Jogy Products · JogyLink business system
      </footer>
    </div>
  );
}
