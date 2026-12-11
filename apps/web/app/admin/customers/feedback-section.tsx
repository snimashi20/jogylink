import { Star } from 'lucide-react';
import type { FeedbackSummaryResponse } from '@jogylink/shared';
import { BUSINESS_TIMEZONE } from '../../../lib/date-range';

const date = (d: Date) =>
  d.toLocaleDateString('en-GB', { dateStyle: 'medium', timeZone: BUSINESS_TIMEZONE });

function Stars({ rating }: { rating: number }) {
  return (
    <span aria-label={`${rating} out of 5 stars`} className="inline-flex gap-0.5">
      {[1, 2, 3, 4, 5].map((n) => (
        <Star
          key={n}
          aria-hidden="true"
          className={`h-4 w-4 ${n <= rating ? 'fill-gold text-gold' : 'text-border'}`}
        />
      ))}
    </span>
  );
}

/**
 * M8 CRM — what customers said about delivered orders. A rating of 1 or 2 is marked so the owner
 * calls that customer: the complaint path the Solution Design asks for.
 */
export function FeedbackSection({ data }: { data: FeedbackSummaryResponse }) {
  const responseRate =
    data.deliveredOrders > 0 ? Math.round((data.ratedOrders / data.deliveredOrders) * 100) : 0;

  return (
    <section aria-labelledby="feedback-heading" className="mt-10">
      <h2 id="feedback-heading" className="text-h2 font-bold">
        Customer feedback
      </h2>
      <p className="mt-1 text-body text-stone">
        Customers rate a delivered order from their tracking link. A low rating is a reason to call
        them.
      </p>

      <div className="mt-4 grid gap-4 sm:grid-cols-3">
        <div className="rounded-card border border-border bg-card p-4 shadow-level-1">
          <p className="text-caption font-semibold text-muted-foreground">Average rating</p>
          <p className="mt-1 text-h2 font-bold tabular-nums">
            {data.ratedOrders > 0 ? `${data.averageRating.toFixed(1)} / 5` : '-'}
          </p>
        </div>
        <div className="rounded-card border border-border bg-card p-4 shadow-level-1">
          <p className="text-caption font-semibold text-muted-foreground">Orders rated</p>
          <p className="mt-1 text-h2 font-bold tabular-nums">{data.ratedOrders}</p>
          <p className="text-caption text-stone">
            {responseRate}% of {data.deliveredOrders} delivered
          </p>
        </div>
        <div className="rounded-card border border-border bg-card p-4 shadow-level-1">
          <p className="text-caption font-semibold text-muted-foreground">Ratings</p>
          <ul aria-label="Ratings by stars" className="mt-1 space-y-0.5 text-caption">
            {[5, 4, 3, 2, 1].map((n) => (
              <li key={n} className="flex justify-between gap-3">
                <span>
                  {n} {n === 1 ? 'star' : 'stars'}
                </span>
                <span className="font-semibold tabular-nums">{data.starCounts[n - 1]}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      {data.recent.length === 0 ? (
        <p className="mt-4 rounded-card border border-sand bg-white p-6 text-body text-stone">
          No ratings yet. Customers can rate an order once it is delivered.
        </p>
      ) : (
        <ul aria-label="Latest feedback" className="mt-4 space-y-3">
          {data.recent.map((f) => (
            <li
              key={f.orderNumber}
              className={`rounded-card border bg-white p-4 ${
                f.rating <= 2 ? 'border-alarm' : 'border-sand'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex items-center gap-2">
                  <Stars rating={f.rating} />
                  {f.rating <= 2 ? (
                    <span className="rounded-full bg-alarm/10 px-2 py-0.5 text-caption font-semibold text-alarm">
                      Call this customer
                    </span>
                  ) : null}
                </span>
                <span className="text-caption text-stone">{date(f.createdAt)}</span>
              </div>
              <p className="mt-2 text-body">
                <span className="font-semibold">{f.orderNumber}</span> · {f.customerName} ·{' '}
                <a href={`tel:${f.phone}`} className="font-semibold text-brand underline">
                  {f.phone}
                </a>
              </p>
              {f.comment ? (
                <p className="mt-1 text-body text-charcoal">&ldquo;{f.comment}&rdquo;</p>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
