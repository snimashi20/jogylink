'use client';

import { useState, type FormEvent } from 'react';
import { Star } from 'lucide-react';
import { FEEDBACK_COMMENT_MAX, type WebOrderFeedback } from '@jogylink/shared';
import { giveFeedback } from './actions';

const LABELS = ['Poor', 'Not great', 'OK', 'Good', 'Excellent'] as const;

function Stars({ rating }: { rating: number }) {
  return (
    <span aria-label={`${rating} out of 5 stars`} className="inline-flex gap-0.5">
      {[1, 2, 3, 4, 5].map((n) => (
        <Star
          key={n}
          aria-hidden="true"
          className={`h-5 w-5 ${n <= rating ? 'fill-gold text-gold' : 'text-border'}`}
        />
      ))}
    </span>
  );
}

type Props = {
  token: string;
  canGiveFeedback: boolean;
  feedback: Pick<WebOrderFeedback, 'rating' | 'comment'> | null;
};

/** W7 — "How was your order?" once it is delivered. One rating per order, no login. */
export function FeedbackForm({ token, canGiveFeedback, feedback }: Props) {
  const [given, setGiven] = useState(feedback);
  const [rating, setRating] = useState(0);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);

  if (given) {
    return (
      <section
        aria-labelledby="feedback-title"
        className="mt-6 rounded-card border border-safe bg-safe/10 p-6"
      >
        <h2 id="feedback-title" className="text-h3 font-semibold text-foreground">
          Thank you for your feedback
        </h2>
        <p className="mt-2 flex items-center gap-2 text-body text-foreground">
          You rated this order <Stars rating={given.rating} />
        </p>
        {given.comment ? (
          <p className="mt-2 text-body text-muted-foreground">&ldquo;{given.comment}&rdquo;</p>
        ) : null}
      </section>
    );
  }
  if (!canGiveFeedback) return null;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending) return;
    const comment = String(new FormData(event.currentTarget).get('comment') ?? '');
    setSending(true);
    setErrors({});
    setMessage('');
    const result = await giveFeedback({ token, rating, comment });
    setSending(false);
    if (result.ok) {
      setGiven({ rating: result.rating, comment: result.comment });
    } else {
      setErrors(result.fieldErrors);
      setMessage(result.message ?? '');
    }
  }

  return (
    <section
      aria-labelledby="feedback-title"
      className="mt-6 rounded-card border border-border bg-card p-6"
    >
      <h2 id="feedback-title" className="text-h3 font-semibold text-foreground">
        How was your order?
      </h2>
      <p className="mt-1 text-body text-muted-foreground">
        Your rating helps us choose the best sweets and makers. It takes a few seconds.
      </p>

      <form noValidate onSubmit={submit} className="mt-4 flex flex-col gap-4">
        <fieldset>
          <legend className="text-body font-semibold text-foreground">Your rating</legend>
          <div className="mt-2 flex gap-1">
            {[1, 2, 3, 4, 5].map((n) => (
              <label key={n} className="cursor-pointer">
                <input
                  type="radio"
                  name="rating"
                  value={n}
                  checked={rating === n}
                  onChange={() => setRating(n)}
                  className="peer sr-only"
                  aria-label={`${n} ${n === 1 ? 'star' : 'stars'}: ${LABELS[n - 1]}`}
                />
                <Star
                  aria-hidden="true"
                  className={`h-9 w-9 rounded-sm peer-focus-visible:outline-2 peer-focus-visible:outline-ring ${
                    n <= rating ? 'fill-gold text-gold' : 'text-border'
                  }`}
                />
              </label>
            ))}
          </div>
          <p className="mt-1 text-caption text-muted-foreground" aria-live="polite">
            {rating > 0 ? LABELS[rating - 1] : 'Tap a star'}
          </p>
          {errors.rating ? (
            <p role="alert" className="mt-1 text-caption text-alarm">
              {errors.rating}
            </p>
          ) : null}
        </fieldset>

        <label className="flex flex-col gap-1 text-body font-semibold text-foreground">
          Anything to tell us? (optional)
          <textarea
            name="comment"
            rows={3}
            maxLength={FEEDBACK_COMMENT_MAX}
            className="rounded-control border border-border bg-white p-3 font-normal"
          />
          {errors.comment ? (
            <span role="alert" className="text-caption text-alarm">
              {errors.comment}
            </span>
          ) : null}
        </label>

        {message ? (
          <p role="alert" className="text-body text-alarm">
            {message}
          </p>
        ) : null}

        <button
          type="submit"
          disabled={sending}
          className="h-12 self-start rounded-control bg-primary px-6 text-body font-bold text-primary-foreground disabled:opacity-60"
        >
          {sending ? 'Sending…' : 'Send rating'}
        </button>
      </form>
    </section>
  );
}
