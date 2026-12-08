import { TrackingTokenSchema } from '@jogylink/shared';

/**
 * The tracking token from what a customer pastes into "Track your order" on the home page:
 * either the whole link from their order SMS (https://…/track/<token>?placed=1) or the token on
 * its own. Null when it is neither. There is no order-number lookup on purpose (V2), so the
 * token is the only way in.
 */
export function trackingTokenFrom(input: string): string | null {
  const text = input.trim();
  if (!text) return null;
  const inLink = /\/track\/([^/?#\s]+)/.exec(text);
  const parsed = TrackingTokenSchema.safeParse(inLink ? inLink[1] : text);
  return parsed.success ? parsed.data : null;
}
