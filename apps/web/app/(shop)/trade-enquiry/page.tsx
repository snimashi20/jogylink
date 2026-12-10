import type { Metadata } from 'next';
import { shopContact } from '../../../lib/shop-contact';
import { Breadcrumb, StatusChip } from '../shop-ui';
import { TradeEnquiryForm } from './trade-enquiry-form';
import { pageMetadata } from '../../../lib/seo';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = pageMetadata({
  title: 'Trade Enquiry · Jogy Products',
  description:
    'Enquire about stocking Jogy Products in your retail shop, supermarket, or ordering bulk festival gift packs.',
  path: '/trade-enquiry',
});

/**
 * W12 — Trade Enquiry.
 * Client-validated enquiry summary with WhatsApp & email send actions sourced from `shopContact()`.
 */
export default function TradeEnquiryPage() {
  const { whatsapp, email } = shopContact();

  return (
    <main className="mx-auto max-w-4xl px-4 py-8">
      <Breadcrumb items={[{ label: 'Products', href: '/catalogue' }, { label: 'Trade enquiry' }]} />

      <section className="mt-4">
        <StatusChip tone="info" label="Retail Shops · Supermarkets · Corporate Gifts" size="md" />
        <h1 className="mt-3 text-h1 font-bold text-charcoal">Trade &amp; bulk enquiry</h1>
        <p className="mt-2 max-w-2xl text-body text-stone">
          Interested in stocking Jogy Products in your shop or ordering custom bulk festival packs?
          Fill in your details below to generate a clean enquiry summary ready to send on WhatsApp,
          email, or copy.
        </p>
      </section>

      <TradeEnquiryForm whatsapp={whatsapp} email={email} />
    </main>
  );
}
