import { describe, expect, it } from 'vitest';
import { memberSince, validatePasswordChange } from '../lib/profile-form';

describe('validatePasswordChange', () => {
  it('accepts a good change', () => {
    expect(
      validatePasswordChange({
        current: 'old-pass-1',
        next: 'new-pass-22',
        confirm: 'new-pass-22',
      }),
    ).toEqual({});
  });

  it('says how to fix each box', () => {
    const e = validatePasswordChange({ current: '', next: 'short', confirm: 'other' });
    expect(e.current).toMatch(/current password/i);
    expect(e.next).toMatch(/at least 8/i);
    expect(e.confirm).toMatch(/do not match/i);
  });

  it('refuses reusing the current password', () => {
    const e = validatePasswordChange({
      current: 'same-pass-1',
      next: 'same-pass-1',
      confirm: 'same-pass-1',
    });
    expect(e.next).toMatch(/different/i);
  });
});

describe('memberSince', () => {
  it('shows the day in Sri Lanka time', () => {
    expect(memberSince(new Date('2026-12-09T20:00:00Z'))).toBe('10 December 2026');
  });
});
