import { describe, expect, it } from 'vitest';
import { PAYMENT_STATUSES, WEB_ORDER_STATUSES } from '@jogylink/shared';
import { ORDER_STEPS, PAYMENT_LABELS, trackerFor } from '../lib/order-tracking';

describe('trackerFor (W7 order tracker mapping)', () => {
  it('puts every normal status on its own step', () => {
    for (const step of ORDER_STEPS) {
      expect(trackerFor(step.key as never)).toEqual({ currentKey: step.key });
    }
  });

  it('shows the three exception states as a banner (failed and returned stop at a real step)', () => {
    const keys: string[] = ORDER_STEPS.map((s) => s.key);
    for (const status of ['cancelled', 'delivery_failed', 'returned'] as const) {
      const t = trackerFor(status);
      if (status !== 'cancelled') expect(keys).toContain(t.currentKey);
      expect(t.exception?.title).toBeTruthy();
    }
    // A cancelled order marks no step: it could have stopped anywhere.
    expect(trackerFor('cancelled').currentKey).toBe('');
    expect(trackerFor('delivery_failed').exception?.tone).toBe('act');
  });

  it('covers every order status and every payment status in words', () => {
    const keys: string[] = ORDER_STEPS.map((s) => s.key);
    for (const status of WEB_ORDER_STATUSES) {
      // Every status maps to a real step, or to '' (no step marked) for cancelled.
      const { currentKey } = trackerFor(status);
      expect(currentKey === '' || keys.includes(currentKey)).toBe(true);
    }
    for (const status of PAYMENT_STATUSES) expect(PAYMENT_LABELS[status]).toBeTruthy();
  });
});
