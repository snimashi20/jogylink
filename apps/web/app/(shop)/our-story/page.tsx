import type { Metadata } from 'next';
import Link from 'next/link';
import { Award, ShieldCheck, Store, Users } from 'lucide-react';
import { Breadcrumb, StatusChip } from '../shop-ui';

export const metadata: Metadata = {
  title: 'Our Story · Jogy Products',
  description:
    'How Jogy Products connects local Sri Lankan sweet producers with retail shops and households with batch-tracked freshness.',
};

const PILLARS = [
  {
    id: 'producers',
    icon: Users,
    title: 'Supporting small local producers',
    body: 'Small and rural sweet makers produce traditional Sri Lankan favourites in focused batches. Jogy Products connects their craft to hundreds of retail shelves and online buyers without requiring producers to manage software or delivery fleets.',
  },
  {
    id: 'freshness',
    icon: ShieldCheck,
    title: 'Batch-level freshness & accountability',
    body: 'Every pack received from a producer is tracked with its batch code, production date, and expiry date. Quality inspections and first-expiry-first-out stock handling help ensure sweets arrive fresh.',
  },
  {
    id: 'channels',
    icon: Store,
    title: 'Serving retail shops and families fairly',
    body: 'Retail shops across our distribution routes remain the heart of our business. Online retail packs are priced separately above shop trade rates so individual buyers enjoy home courier delivery while local shops stay competitive.',
  },
] as const;

/** W10 — Our Story. Uses verified Jogy Products business facts without inventing unverified history. */
export default function OurStoryPage() {
  return (
    <main className="mx-auto max-w-6xl px-4 py-8">
      <Breadcrumb items={[{ label: 'Products', href: '/catalogue' }, { label: 'Our story' }]} />

      <section className="mt-4 rounded-card border border-sand bg-white p-6 shadow-level-1 sm:p-8">
        <StatusChip
          tone="info"
          label="Sri Lankan Traditional Sweets"
          icon={<Award className="h-3.5 w-3.5" />}
          size="md"
        />
        <h1 className="mt-3 text-h1 font-bold text-charcoal">Our story</h1>
        <p className="mt-3 max-w-3xl text-body text-charcoal">
          Jogy Products is a Sri Lankan sweets distribution business built around a simple promise:
          bring authentic sweets made by small local producers to retail shops and households with
          consistent freshness and dependable delivery.
        </p>
        <p className="mt-3 max-w-3xl text-body text-stone">
          From Kalu Dodol, Kavum, and Kokis to Kithul Treacle and Jaggery, our team coordinates
          between independent sweet producers, retail shopkeepers, and direct online customers
          across Sri Lanka.
        </p>
      </section>

      <section aria-labelledby="how-we-work-heading" className="mt-8">
        <h2 id="how-we-work-heading" className="text-h2 font-semibold text-charcoal">
          How Jogy Products works
        </h2>
        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-3">
          {PILLARS.map(({ id, icon: Icon, title, body }) => (
            <article
              key={id}
              className="rounded-card border border-sand bg-white p-6 shadow-level-1"
            >
              <div className="inline-flex h-10 w-10 items-center justify-center rounded-control bg-cream text-brand-deep">
                <Icon aria-hidden="true" className="h-5 w-5" />
              </div>
              <h3 className="mt-4 text-h3 font-semibold text-charcoal">{title}</h3>
              <p className="mt-2 text-body text-stone">{body}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="mt-8 rounded-card border border-sand bg-white p-6">
        <h2 className="text-h2 font-semibold text-charcoal">Explore Jogy Products</h2>
        <p className="mt-1 text-body text-stone">
          Order retail packs directly to your door, explore seasonal gift boxes, or reach out about
          stocking Jogy Products in your shop.
        </p>
        <div className="mt-5 flex flex-wrap gap-3">
          <Link
            href="/catalogue"
            className="inline-flex h-12 items-center justify-center rounded-control bg-brand px-5 text-body font-semibold text-white transition-colors hover:bg-brand-deep focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
          >
            Shop sweets online
          </Link>
          <Link
            href="/gift-packs"
            className="inline-flex h-12 items-center justify-center rounded-control border border-charcoal bg-white px-5 text-body font-semibold text-charcoal transition-colors hover:bg-cream focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
          >
            Festival &amp; gift packs
          </Link>
          <Link
            href="/trade-enquiry"
            className="inline-flex h-12 items-center justify-center rounded-control border border-sand bg-cream px-5 text-body font-semibold text-charcoal transition-colors hover:bg-sand/50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
          >
            Wholesale / trade enquiry
          </Link>
        </div>
      </section>
    </main>
  );
}
