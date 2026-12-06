// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import {
  addItem,
  CART_KEY,
  countItems,
  MAX_QUANTITY,
  readCart,
  setQuantity,
  subtotalCents,
  writeCart,
} from '../lib/cart';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';

beforeEach(() => window.localStorage.clear());

describe('cart (W4)', () => {
  it('adds, increases and caps quantities', () => {
    let cart = addItem([], A);
    cart = addItem(cart, A, 2);
    cart = addItem(cart, B);
    expect(cart).toEqual([
      { productId: A, quantity: 3 },
      { productId: B, quantity: 1 },
    ]);
    expect(addItem(cart, A, 999)[0]!.quantity).toBe(MAX_QUANTITY);
    expect(countItems(cart)).toBe(4);
  });

  it('removes a line when its quantity reaches 0', () => {
    expect(setQuantity([{ productId: A, quantity: 1 }], A, 0)).toEqual([]);
  });

  it('adds money in cents (165 x 3 + 49.99 = 544.99, no float drift)', () => {
    const prices = new Map([
      [A, 165],
      [B, 49.99],
    ]);
    const cart = [
      { productId: A, quantity: 3 },
      { productId: B, quantity: 1 },
    ];
    expect(subtotalCents(cart, prices)).toBe(54499);
  });

  it('survives a round trip and ignores broken or tampered storage', () => {
    writeCart([{ productId: A, quantity: 2 }]);
    expect(readCart()).toEqual([{ productId: A, quantity: 2 }]);

    window.localStorage.setItem(CART_KEY, 'not json');
    expect(readCart()).toEqual([]);

    window.localStorage.setItem(
      CART_KEY,
      JSON.stringify([{ productId: A, quantity: -5 }, { productId: B, quantity: 1.5 }, 'x']),
    );
    expect(readCart()).toEqual([]);
  });

  it('keeps one line per product when the stored cart was edited by hand', () => {
    const id = '11111111-1111-4111-8111-111111111111';
    window.localStorage.setItem(
      CART_KEY,
      JSON.stringify([
        { productId: id, quantity: 2 },
        { productId: id, quantity: 5 },
      ]),
    );
    expect(readCart()).toEqual([{ productId: id, quantity: 2 }]);
  });
});
