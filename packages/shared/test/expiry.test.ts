import { describe, expect, it } from 'vitest';
import {
  classify,
  compareStageUrgency,
  daysRemaining,
  DEFAULT_EXPIRY_POLICY,
  expiryToday,
  isSellableLocation,
  isWebEligible,
  isWorseStage,
  resolveExpiryPolicy,
  SETTING_DEFINITIONS,
  STOCK_LOCATIONS,
  type ExpiryStage,
} from '../src';

const TODAY = '2026-12-05';

/** A YYYY-MM-DD date `days` after TODAY. */
function inDays(days: number): string {
  const d = new Date(`${TODAY}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

const stageAt = (days: number) =>
  classify({ expiryDate: inDays(days), today: TODAY, policy: DEFAULT_EXPIRY_POLICY });

describe('daysRemaining', () => {
  it('counts whole calendar days, negative once expired', () => {
    expect(daysRemaining('2026-12-05', TODAY)).toBe(0);
    expect(daysRemaining('2026-12-06', TODAY)).toBe(1);
    expect(daysRemaining('2026-12-04', TODAY)).toBe(-1);
    expect(daysRemaining('2027-01-19', TODAY)).toBe(45);
  });

  it('crosses month, year and leap-day boundaries correctly', () => {
    expect(daysRemaining('2028-03-01', '2028-02-28')).toBe(2); // 2028 is a leap year
    expect(daysRemaining('2027-01-01', '2026-12-31')).toBe(1);
  });

  it('refuses a date that is not a real YYYY-MM-DD calendar day', () => {
    expect(() => daysRemaining('2026-02-30', TODAY)).toThrow(RangeError);
    expect(() => daysRemaining('05/12/2026', TODAY)).toThrow(RangeError);
    expect(() => daysRemaining(TODAY, '2026-13-01')).toThrow(RangeError);
  });
});

describe('expiryToday uses the Sri Lanka date, not UTC', () => {
  it('at 23:30 UTC it is already 05:00 the next day in Colombo', () => {
    expect(expiryToday(new Date('2026-12-04T23:30:00.000Z'))).toBe('2026-12-05');
  });

  it('just before 18:30 UTC it is still the same Colombo day', () => {
    expect(expiryToday(new Date('2026-12-05T18:29:59.000Z'))).toBe('2026-12-05');
    expect(expiryToday(new Date('2026-12-05T18:30:00.000Z'))).toBe('2026-12-06');
  });

  it('so a batch expiring "tomorrow" in UTC terms is classified from the Colombo date', () => {
    const today = expiryToday(new Date('2026-12-04T23:30:00.000Z'));
    // Against the UTC date (Dec 4) this would be 8 days → act_now; against Colombo it is 7 → blocked.
    const result = classify({ expiryDate: '2026-12-12', today, policy: DEFAULT_EXPIRY_POLICY });
    expect(result).toEqual({ stage: 'blocked', daysRemaining: 7, reason: 'near_expiry' });
  });
});

describe('classify — default V2 thresholds', () => {
  it('uses the same defaults as M1 settings (46 / 22 / 8)', () => {
    expect(DEFAULT_EXPIRY_POLICY).toEqual({
      greenMinDays: SETTING_DEFINITIONS.expiry_green_min_days.default,
      yellowMinDays: SETTING_DEFINITIONS.expiry_yellow_min_days.default,
      orangeMinDays: SETTING_DEFINITIONS.expiry_orange_min_days.default,
    });
    expect(DEFAULT_EXPIRY_POLICY).toEqual({
      greenMinDays: 46,
      yellowMinDays: 22,
      orangeMinDays: 8,
    });
  });

  it.each<[number, ExpiryStage]>([
    [120, 'safe'],
    [46, 'safe'],
    [45, 'watch'],
    [22, 'watch'],
    [21, 'act_now'],
    [8, 'act_now'],
    [7, 'blocked'],
    [3, 'blocked'],
    [0, 'blocked'],
    [-1, 'blocked'],
    [-5, 'blocked'],
  ])('%i days left → %s', (days, stage) => {
    expect(stageAt(days).stage).toBe(stage);
    expect(stageAt(days).daysRemaining).toBe(days);
  });

  it('covers every whole day with no gap: day 7 is blocked, day 8 is act now', () => {
    for (let d = -10; d <= 200; d++) {
      expect(['safe', 'watch', 'act_now', 'blocked']).toContain(stageAt(d).stage);
    }
    expect(stageAt(7).stage).toBe('blocked');
    expect(stageAt(8).stage).toBe('act_now');
  });

  it('labels near-expiry and expired stock with different reasons', () => {
    expect(stageAt(7).reason).toBe('near_expiry');
    expect(stageAt(0).reason).toBe('near_expiry');
    expect(stageAt(-1).reason).toBe('expired');
  });

  it('gives no reason for a stage that is not blocked', () => {
    expect(stageAt(46).reason).toBeNull();
    expect(stageAt(21).reason).toBeNull();
  });
});

describe('classify — overrides that block regardless of days', () => {
  it('a held batch is blocked even with months left', () => {
    expect(
      classify({
        expiryDate: inDays(120),
        today: TODAY,
        policy: DEFAULT_EXPIRY_POLICY,
        held: true,
      }),
    ).toEqual({ stage: 'blocked', daysRemaining: 120, reason: 'held' });
  });

  it.each(['LORRY-QUARANTINE', 'QUARANTINE', 'DISPOSED'] as const)(
    'stock in %s is blocked',
    (location) => {
      const result = classify({
        expiryDate: inDays(120),
        today: TODAY,
        policy: DEFAULT_EXPIRY_POLICY,
        location,
      });
      expect(result).toEqual({
        stage: 'blocked',
        daysRemaining: 120,
        reason: 'non_sellable_location',
      });
    },
  );

  it.each(['STORE', 'LORRY'] as const)('stock in %s is classified by its days', (location) => {
    const result = classify({
      expiryDate: inDays(30),
      today: TODAY,
      policy: DEFAULT_EXPIRY_POLICY,
      location,
    });
    expect(result.stage).toBe('watch');
  });
});

describe('per-product policy', () => {
  it('an override replaces only the fields it sets', () => {
    const policy = resolveExpiryPolicy(DEFAULT_EXPIRY_POLICY, {
      greenMinDays: 20,
      yellowMinDays: 10,
      orangeMinDays: null,
    });
    expect(policy).toEqual({ greenMinDays: 20, yellowMinDays: 10, orangeMinDays: 8 });
  });

  it('is applied by the classifier (a short shelf-life product is safe at 25 days)', () => {
    const shortLife = resolveExpiryPolicy(DEFAULT_EXPIRY_POLICY, {
      greenMinDays: 20,
      yellowMinDays: 10,
      orangeMinDays: 4,
    });
    expect(classify({ expiryDate: inDays(25), today: TODAY, policy: shortLife }).stage).toBe(
      'safe',
    );
    expect(classify({ expiryDate: inDays(5), today: TODAY, policy: shortLife }).stage).toBe(
      'act_now',
    );
    expect(classify({ expiryDate: inDays(3), today: TODAY, policy: shortLife }).stage).toBe(
      'blocked',
    );
    // The same 25 days under the default policy is only "watch".
    expect(stageAt(25).stage).toBe('watch');
  });

  it('no override means the global policy', () => {
    expect(resolveExpiryPolicy(DEFAULT_EXPIRY_POLICY, null)).toEqual(DEFAULT_EXPIRY_POLICY);
    expect(resolveExpiryPolicy(DEFAULT_EXPIRY_POLICY)).toEqual(DEFAULT_EXPIRY_POLICY);
  });

  it('refuses an override that puts the stages out of order', () => {
    expect(() => resolveExpiryPolicy(DEFAULT_EXPIRY_POLICY, { yellowMinDays: 50 })).toThrow(
      RangeError,
    );
    expect(() => resolveExpiryPolicy(DEFAULT_EXPIRY_POLICY, { orangeMinDays: 22 })).toThrow(
      RangeError,
    );
  });
});

describe('stage ordering', () => {
  it('sorts most urgent first', () => {
    const stages: ExpiryStage[] = ['safe', 'watch', 'blocked', 'act_now'];
    expect(stages.sort(compareStageUrgency)).toEqual(['blocked', 'act_now', 'watch', 'safe']);
  });

  it('knows when a stage got worse', () => {
    expect(isWorseStage('watch', 'act_now')).toBe(true);
    expect(isWorseStage('act_now', 'blocked')).toBe(true);
    expect(isWorseStage('act_now', 'watch')).toBe(false);
    expect(isWorseStage('watch', 'watch')).toBe(false);
  });
});

describe('locations', () => {
  it('only STORE and LORRY are sellable', () => {
    expect(STOCK_LOCATIONS.filter(isSellableLocation)).toEqual(['STORE', 'LORRY']);
  });
});

describe('website eligibility', () => {
  const rule = { transitDays: 3, minCustomerUseDays: 50 };
  const at = (days: number) =>
    classify({ expiryDate: inDays(days), today: TODAY, policy: DEFAULT_EXPIRY_POLICY });

  it('needs a safe batch with at least transit + customer-use days left', () => {
    expect(isWebEligible({ classification: at(53), location: 'STORE', rule })).toBe(true);
    expect(isWebEligible({ classification: at(52), location: 'STORE', rule })).toBe(false);
  });

  it('a safe batch can still fail the freshness rule', () => {
    expect(at(46).stage).toBe('safe');
    expect(isWebEligible({ classification: at(46), location: 'STORE', rule })).toBe(false);
  });

  it('a non-safe batch never qualifies, whatever the rule', () => {
    const lenient = { transitDays: 0, minCustomerUseDays: 0 };
    expect(isWebEligible({ classification: at(45), location: 'STORE', rule: lenient })).toBe(false);
  });

  it('only STORE stock qualifies — never the lorry or quarantine', () => {
    expect(isWebEligible({ classification: at(100), location: 'LORRY', rule })).toBe(false);
    expect(isWebEligible({ classification: at(100), location: 'QUARANTINE', rule })).toBe(false);
  });
});
