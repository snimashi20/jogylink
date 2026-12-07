/**
 * Where a just-placed order's tracking token is kept while the customer is away at PayHere.
 *
 * PayHere's `return_url` is one fixed address configured in the merchant portal — it carries no
 * order id, and PayHere passes no status to it either (the real result arrives on the
 * server-to-server callback). So the page the customer lands on has nothing to go on unless the
 * browser remembers which order it was.
 *
 * `sessionStorage`, not `localStorage`: the token is the order's only secret, and these
 * handhelds and shop computers get shared. Closing the tab forgets it, and the customer still
 * has the tracking link in their confirmation.
 */
const KEY = 'jogylink.lastOrderToken';

export function rememberOrderToken(token: string): void {
  try {
    window.sessionStorage.setItem(KEY, token);
  } catch {
    // Private browsing or a full quota. The customer can still reach the order from their
    // confirmation link, so this is not worth interrupting the payment for.
  }
}

export function readOrderToken(): string | null {
  try {
    return window.sessionStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function forgetOrderToken(): void {
  try {
    window.sessionStorage.removeItem(KEY);
  } catch {
    // Nothing to do: see rememberOrderToken.
  }
}
