'use server';

import { WebOrderFeedbackCreateSchema, WebOrderFeedbackSchema } from '@jogylink/shared';
import { publicPost } from '../../../../lib/public-api';

export type GiveFeedbackResult =
  | { ok: true; rating: number; comment: string | null }
  | { ok: false; fieldErrors: Record<string, string>; message?: string };

/**
 * W7 — the customer rates a delivered order. Sent from the web server, so the browser never
 * talks to the API; checked with the same shared schema the API checks again.
 */
export async function giveFeedback(input: unknown): Promise<GiveFeedbackResult> {
  const parsed = WebOrderFeedbackCreateSchema.safeParse(input);
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      fieldErrors[String(issue.path[0] ?? 'form')] ??= issue.message;
    }
    return { ok: false, fieldErrors };
  }

  const res = await publicPost('/web-orders/feedback', parsed.data);
  if (res.ok) {
    const saved = WebOrderFeedbackSchema.parse(res.body);
    return { ok: true, rating: saved.rating, comment: saved.comment };
  }
  const apiMessage = (res.body as { message?: unknown }).message;
  return {
    ok: false,
    fieldErrors: {},
    message:
      res.status === 409 && typeof apiMessage === 'string'
        ? apiMessage
        : res.status === 429
          ? 'Too many tries. Please wait a few minutes and try again.'
          : 'Your rating was not sent. Please try again.',
  };
}
