import { describe, expect, it } from 'vitest';
import {
  describeBalance,
  describeKind,
  describeOverdue,
  formatDay,
  formatMovement,
  paymentProblem,
} from '../lib/credit-display';

describe('describeBalance', () => {
  it('says who owes whom, because a minus sign in front of money is read wrongly', () => {
    expect(describeBalance(1350)).toBe('Rs 1,350.00 owed');
    expect(describeBalance(-200)).toBe('Rs 200.00 in credit');
    expect(describeBalance(0)).toBe('Settled');
  });
});

describe('formatMovement', () => {
  it('spells out the direction of every statement line', () => {
    expect(formatMovement(1200)).toBe('+Rs 1,200.00');
    expect(formatMovement(-500)).toBe('−Rs 500.00');
  });

  it('uses a true minus sign, not a hyphen, so the column lines up', () => {
    expect(formatMovement(-500).startsWith('−')).toBe(true);
  });
});

describe('describeOverdue', () => {
  it('reads as a sentence, and counts one day in the singular', () => {
    expect(describeOverdue(null)).toBe('Nothing overdue');
    expect(describeOverdue(1)).toBe('Oldest debt 1 day overdue');
    expect(describeOverdue(47)).toBe('Oldest debt 47 days overdue');
  });
});

describe('describeKind', () => {
  it('names a movement the way the owner would, not the way the table stores it', () => {
    expect(describeKind('sale')).toBe('Credit sale');
    expect(describeKind('payment')).toBe('Payment');
    expect(describeKind('return')).toBe('Return credit');
    expect(describeKind('adjustment')).toBe('Adjustment');
  });
});

describe('formatDay', () => {
  it('shows the business day, not the browser day', () => {
    // 22:30 UTC is already the next morning in Colombo (UTC+5:30), and the statement must agree
    // with the receipt the shop was given.
    expect(formatDay(new Date('2026-11-25T22:30:00Z'))).toBe('26 Nov 2026');
  });
});

describe('paymentProblem', () => {
  it('accepts whole rupees and two decimals', () => {
    expect(paymentProblem('1500')).toBeNull();
    expect(paymentProblem('1500.50')).toBeNull();
    expect(paymentProblem(' 1500.5 ')).toBeNull();
  });

  it('refuses an amount the ledger cannot hold exactly', () => {
    // Three decimals would be rounded somewhere, and a cent lost per visit becomes a dispute.
    expect(paymentProblem('1500.555')).toMatch(/two decimals/);
  });

  it('refuses nothing, zero and text, and says what to do instead', () => {
    expect(paymentProblem('')).toBe('Enter the amount the shop paid.');
    expect(paymentProblem('0')).toBe('The amount must be more than zero.');
    expect(paymentProblem('0.00')).toBe('The amount must be more than zero.');
    expect(paymentProblem('abc')).toMatch(/rupees/);
    expect(paymentProblem('-50')).toMatch(/rupees/);
  });
});
