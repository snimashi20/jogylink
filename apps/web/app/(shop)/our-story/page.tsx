import type { Metadata } from 'next';
import Link from 'next/link';
import { Award, ShieldCheck, Store, Users } from 'lucide-react';
import { Breadcrumb, StatusChip } from '../shop-ui';
import { pageMetadata } from '../../../lib/seo';

export const metadata: Metadata = pageMetadata({
  title: 'Our Story · Jogy Products',
  description:
    'Jogy Products is a sweets distributor in Thelwatta, Hikkaduwa buying traditional Sri Lankan sweets from local suppliers and producers.',
  path: '/our-story',
});

const PILLARS = [
  {
    id: 'producers',
    icon: Users,
    title: 'Buying from local suppliers & producers',
    body: 'Jogy Products does not manufacture sweets itself. We buy traditional Sri Lankan sweets directly from trusted local suppliers and producers so small makers can reach wider markets.',
  },
  {
    id: 'freshness',
    icon: ShieldCheck,
    title: 'Batch-level freshness & accountability',
    body: 'Every pack received from a supplier is logged with its batch code, production date, and expiry date. Quality inspections and expiry-first rotation keep distributed stock fresh.',
  },
  {
    id: 'channels',
    icon: Store,
    title: 'Lorry routes & courier delivery',
    body: 'We deliver by lorry to retail shops and supermarkets across our distribution routes, and sell online to individual customers with courier delivery and cash on delivery.',
  },
] as const;

/**
 * W10 — Our Story.
 * Accurately describes Jogy Products as a sweets distributor in Thelwatta, Hikkaduwa
 * (not a manufacturer) and intentionally omits any unconfirmed founding year.
 */
export default function OurStoryPage() {
  return (
    <main className="mx-auto max-w-6xl px-4 py-8">
      <Breadcrumb items={[{ label: 'Products', href: '/catalogue' }, { label: 'Our story' }]} />

      <section className="mt-4 rounded-card border border-sand bg-white p-6 shadow-level-1 sm:p-8">
        <StatusChip
          tone="info"
          label="Sweets Distributor · Thelwatta, Hikkaduwa"
          icon={<Award className="h-3.5 w-3.5" />}
          size="md"
        />
        <h1 className="mt-3 text-h1 font-bold text-charcoal">Our story</h1>
        <p className="mt-3 max-w-3xl text-body text-charcoal">
          Jogy Products is a sweets distributor in Thelwatta, Hikkaduwa. We buy traditional Sri
          Lankan sweets from local suppliers and producers, deliver them by lorry to retail shops
          and supermarkets, and sell online to individual customers with courier delivery and cash
          on delivery.
        </p>
        <p className="mt-3 max-w-3xl text-body text-stone">
          From Kalu Dodol, Kavum, and Kokis to Kithul Treacle and Jaggery, our focus is careful
          sourcing from regional makers, clear batch expiry tracking, and reliable delivery across
          Sri Lanka.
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
          Order retail packs online with courier delivery and cash on delivery, explore custom
          festival gift assortments, or enquire about stocking Jogy Products in your shop.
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
