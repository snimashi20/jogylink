import Link from 'next/link';
import { PROBLEM_REASON_LABELS, type CustomerProblem } from '@jogylink/shared';
import { formatRs } from '../../../../lib/format';
import { telHref, whatsappHref, type ShopContact } from '../../../../lib/shop-contact';

/** What the customer reads about where their reported problem is. */
export function problemStatusText(p: CustomerProblem): string {
  if (p.resolution === 'refund') {
    return p.status === 'done'
      ? `Refund of ${formatRs(p.refundAmount ?? 0)} sent`
      : `Refund of ${formatRs(p.refundAmount ?? 0)} being arranged`;
  }
  return p.status === 'done' ? 'Replacement sent' : 'Replacement being arranged';
}

/** The ready-made WhatsApp message: the customer only attaches the photos and sends. */
export function reportMessage(orderNumber: string): string {
  return `Hi Jogy Products, I have a problem with order ${orderNumber}. I am attaching photos of the item and of its batch/expiry label.`;
}

type Props = {
  orderNumber: string;
  problems: CustomerProblem[];
  contact: Pick<ShopContact, 'phone' | 'whatsapp'>;
};

/**
 * W7 — on a delivered order: how to report a damaged, wrong, missing or expired item, and where
 * any reported problem stands. Reporting goes through WhatsApp on purpose: the owner needs photos,
 * and WhatsApp already sends photos well from every phone (policies page: within 48 hours).
 */
export function ReportProblem({ orderNumber, problems, contact }: Props) {
  return (
    <section
      aria-labelledby="report-problem-title"
      className="mt-6 rounded-card border border-border bg-card p-6"
    >
      {problems.length > 0 && (
        <div className="mb-6">
          <h2 id="your-problems-title" className="text-h3 font-semibold text-foreground">
            Your reported problem{problems.length === 1 ? '' : 's'}
          </h2>
          <ul aria-labelledby="your-problems-title" className="mt-3 space-y-3">
            {problems.map((p, i) => (
              <li key={i} className="rounded-card border border-sand bg-white p-4">
                <p className="font-semibold text-foreground">
                  {PROBLEM_REASON_LABELS[p.reason]}:{' '}
                  <span className="font-normal">
                    {p.lines.map((l) => `${l.productName} × ${l.quantity}`).join(', ')}
                  </span>
                </p>
                <p
                  className={`mt-2 inline-block rounded-full px-3 py-0.5 text-caption font-semibold ${
                    p.status === 'done' ? 'bg-safe/15 text-safe' : 'bg-act/15 text-act'
                  }`}
                >
                  {problemStatusText(p)}
                </p>
              </li>
            ))}
          </ul>
        </div>
      )}

      <h2 id="report-problem-title" className="text-h3 font-semibold text-foreground">
        Something wrong with your order?
      </h2>
      <p className="mt-2 text-body text-muted-foreground">
        If an item arrived damaged, is the wrong item, is missing or is past its expiry date, tell
        us <strong>within 48 hours of delivery</strong> with a photo of the item and of its
        batch/expiry label. We will send a replacement or a refund.{' '}
        <Link href="/policies#returns" className="font-semibold text-brand underline">
          How returns work
        </Link>
      </p>

      {contact.whatsapp || contact.phone ? (
        <div className="mt-4 flex flex-wrap gap-3">
          {contact.whatsapp && (
            <a
              href={whatsappHref(contact.whatsapp, reportMessage(orderNumber))}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-12 items-center rounded-control bg-primary px-6 text-body font-bold text-primary-foreground"
            >
              Report a problem on WhatsApp
            </a>
          )}
          {contact.phone && (
            <a
              href={telHref(contact.phone)}
              className="inline-flex h-12 items-center rounded-control border border-border px-6 text-body font-semibold text-foreground"
            >
              Call {contact.phone.display}
            </a>
          )}
        </div>
      ) : (
        <p className="mt-4 text-body">
          <Link href="/contact" className="font-semibold text-brand underline">
            Contact us
          </Link>{' '}
          with your order number {orderNumber}.
        </p>
      )}
    </section>
  );
}
