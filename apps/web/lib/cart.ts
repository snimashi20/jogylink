/**
 * M8 — the shopping cart (W4). Kept in the customer's own browser; nothing is sent until checkout.
 * Only product IDs and quantities are stored: prices always come fresh from the server, and the
 * server works them out again at checkout anyway.
 */
export type CartItem = { productId: string; quantity: number };

export const CART_KEY = 'jogylink_cart';
export const CART_EVENT = 'jogylink-cart-changed';
export const MAX_QUANTITY = 50; // same limit as the checkout contract
export const MAX_LINES = 30;

function isItem(value: unknown): value is CartItem {
  const v = value as CartItem;
  return (
    typeof v?.productId === 'string' &&
    Number.isInteger(v.quantity) &&
    v.quantity >= 1 &&
    v.quantity <= MAX_QUANTITY
  );
}

/** Reads the cart. Broken or blocked storage gives an empty cart instead of an error. */
export function readCart(): CartItem[] {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(CART_KEY) ?? '[]');
    if (!Array.isArray(parsed)) return [];
    // One line per product: a hand-edited cart with a product twice would fail the order schema.
    const seen = new Set<string>();
    return parsed
      .filter(isItem)
      .filter((i) => !seen.has(i.productId) && seen.add(i.productId))
      .slice(0, MAX_LINES);
  } catch {
    return [];
  }
}

export function writeCart(items: CartItem[]): void {
  try {
    window.localStorage.setItem(CART_KEY, JSON.stringify(items));
  } catch {
    // Private mode or full storage: the cart just will not survive a reload.
  }
  window.dispatchEvent(new Event(CART_EVENT));
}

/** Adds one, or more, of a product. Quantities are capped at MAX_QUANTITY. */
export function addItem(items: CartItem[], productId: string, quantity = 1): CartItem[] {
  const existing = items.find((i) => i.productId === productId);
  if (existing) {
    return items.map((i) =>
      i.productId === productId
        ? { ...i, quantity: Math.min(MAX_QUANTITY, i.quantity + quantity) }
        : i,
    );
  }
  if (items.length >= MAX_LINES) return items;
  return [...items, { productId, quantity: Math.min(MAX_QUANTITY, quantity) }];
}

/**
 * Adds a product to the saved cart and returns an honest sentence for a screen reader's live
 * region: what was really added, or why nothing was (shared by the catalogue and product pages).
 */
export function addToCart(product: { id: string; name: string }, quantity = 1): string {
  const before = readCart();
  const after = addItem(before, product.id, quantity);
  writeCart(after);
  const added = countItems(after) - countItems(before);
  if (added === quantity) {
    return quantity === 1
      ? `Added ${product.name} to your cart.`
      : `Added ${quantity} × ${product.name} to your cart.`;
  }
  if (added > 0) {
    return `Added ${added} × ${product.name} to your cart: one order can take at most ${MAX_QUANTITY}.`;
  }
  return before.some((i) => i.productId === product.id)
    ? `You already have the most of ${product.name} one order can take (${MAX_QUANTITY}).`
    : `Your cart is full (${MAX_LINES} different products). Go to your cart to change it.`;
}

/** Sets a quantity; 0 or less removes the line. */
export function setQuantity(items: CartItem[], productId: string, quantity: number): CartItem[] {
  if (quantity <= 0) return items.filter((i) => i.productId !== productId);
  return items.map((i) =>
    i.productId === productId ? { ...i, quantity: Math.min(MAX_QUANTITY, quantity) } : i,
  );
}

export function countItems(items: CartItem[]): number {
  return items.reduce((sum, i) => sum + i.quantity, 0);
}

/** Subtotal in CENTS, so money never goes through floating-point sums. */
export function subtotalCents(items: CartItem[], prices: Map<string, number>): number {
  return items.reduce(
    (sum, i) => sum + Math.round((prices.get(i.productId) ?? 0) * 100) * i.quantity,
    0,
  );
}
