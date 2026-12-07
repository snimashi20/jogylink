import type { Metadata } from 'next';
import { Breadcrumb, StatusChip } from '../shop-ui';
import { TradeEnquiryForm } from './trade-enquiry-form';

export const metadata: Metadata = {
  title: 'Trade Enquiry · Jogy Products',
  description:
    'Enquire about stocking Jogy Products in your retail shop, supermarket, or ordering bulk festival gift packs.',
};

/**
 * W12 — Trade Enquiry.
 * Client-validated enquiry summary for retail shops, supermarkets, and corporate gift orders.
 */
export default function TradeEnquiryPage() {
  return (
    <main className="mx-auto max-w-4xl px-4 py-8">
      <Breadcrumb items={[{ label: 'Products', href: '/catalogue' }, { label: 'Trade enquiry' }]} />

      <section className="mt-4">
        <StatusChip tone="info" label="Retail Shops · Supermarkets · Corporate Gifts" size="md" />
        <h1 className="mt-3 text-h1 font-bold text-charcoal">Trade &amp; bulk enquiry</h1>
        <p className="mt-2 max-w-2xl text-body text-stone">
          Interested in stocking Jogy Products in your shop or ordering bulk festival packs? Fill in
          your details below to generate a clean enquiry summary for our distribution team.
        </p>
      </section>

      <TradeEnquiryForm />
    </main>
  );
}
