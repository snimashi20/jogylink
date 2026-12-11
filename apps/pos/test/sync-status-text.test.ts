import { describe, expect, it } from 'vitest';
import {
  describePhase,
  describeRetry,
  describeType,
  describeWhen,
} from '../src/screens/sync-status-text';

const NOW = new Date(Date.UTC(2026, 11, 7, 10, 0, 0));
const minutesAgo = (n: number) => new Date(NOW.getTime() - n * 60_000);

describe('describePhase', () => {
  it('says what the engine is doing, in words a worker can act on', () => {
    expect(describePhase('syncing', 3)).toBe('Sending now…');
    expect(describePhase('retrying', 3)).toBe('Will try again by itself.');
  });

  it('never tells a worker with unsent sales that nothing is waiting', () => {
    expect(describePhase('offline', 2)).toMatch(/Saved on this phone/);
    expect(describePhase('idle', 2)).toMatch(/Waiting for the next attempt/);
    expect(describePhase('offline', 0)).toMatch(/Nothing is waiting/);
    expect(describePhase('idle', 0)).toBe('Nothing is waiting.');
  });
});

describe('describeWhen', () => {
  it('reads as a person would say it', () => {
    expect(describeWhen(null, NOW)).toBe('Never');
    expect(describeWhen(minutesAgo(0), NOW)).toBe('Just now');
    expect(describeWhen(minutesAgo(1), NOW)).toBe('1 minute ago');
    expect(describeWhen(minutesAgo(12), NOW)).toBe('12 minutes ago');
    expect(describeWhen(minutesAgo(60), NOW)).toBe('1 hour ago');
    expect(describeWhen(minutesAgo(5 * 60), NOW)).toBe('5 hours ago');
    expect(describeWhen(minutesAgo(26 * 60), NOW)).toBe('Yesterday');
    expect(describeWhen(minutesAgo(3 * 24 * 60), NOW)).toBe('3 days ago');
  });

  it('says "Never" rather than a date when nothing has ever been sent', () => {
    // A brand new phone on its first morning: the honest answer is that nothing has gone up.
    expect(describeWhen(null, NOW)).toBe('Never');
  });
});

describe('describeRetry', () => {
  it('tells the worker to wait rather than to do something', () => {
    expect(describeRetry(new Date(NOW.getTime() + 500), NOW)).toBe('in a moment');
    expect(describeRetry(new Date(NOW.getTime() + 15_000), NOW)).toBe('in 15 seconds');
    expect(describeRetry(new Date(NOW.getTime() + 60_000), NOW)).toBe('in about a minute');
    expect(describeRetry(new Date(NOW.getTime() + 300_000), NOW)).toBe('in about 5 minutes');
  });

  it('does not count backwards when the moment has already passed', () => {
    expect(describeRetry(new Date(NOW.getTime() - 9_000), NOW)).toBe('in a moment');
  });
});

describe('describeType', () => {
  it("uses the worker's word, not the table's", () => {
    expect(describeType('sale')).toBe('Sale');
    expect(describeType('payment')).toBe('Payment received');
    expect(describeType('return')).toBe('Return');
  });

  it('shows an unknown type as it is rather than hiding the row', () => {
    expect(describeType('van_load')).toBe('van_load');
  });
});
