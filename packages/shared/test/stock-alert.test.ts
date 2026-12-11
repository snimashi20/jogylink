import { describe, expect, it } from 'vitest';
import {
  allowedOutcomes,
  compareAlertUrgency,
  expiryDedupeKey,
  isOutcomeAllowed,
  LogAlertOutcomeSchema,
  reconcileAlerts,
  reorderDedupeKey,
  shouldRaiseExpiryAlert,
  type ActiveAlertRef,
  type DesiredAlert,
  type ExpiryStage,
} from '../src';

const expiryDesired = (batchId: string, stage: ExpiryStage): DesiredAlert => ({
  dedupeKey: expiryDedupeKey(batchId, stage),
  type: 'expiry',
  productId: 'kalu-dodol',
  batchId,
  stage,
});

const reorderDesired = (productId: string): DesiredAlert => ({
  dedupeKey: reorderDedupeKey(productId),
  type: 'reorder',
  productId,
  batchId: null,
  stage: null,
});

/** Turns the alerts reconcile told us to create into stored "active" rows. */
function store(created: DesiredAlert[], startId = 1): ActiveAlertRef[] {
  return created.map((d, i) => ({
    alertId: `a${startId + i}`,
    dedupeKey: d.dedupeKey,
    type: d.type,
    batchId: d.batchId,
    stage: d.stage,
  }));
}

describe('dedupe keys', () => {
  it('one reorder key per product, one expiry key per batch and stage', () => {
    expect(reorderDedupeKey('p1')).toBe('REORDER:p1');
    expect(expiryDedupeKey('b1', 'act_now')).toBe('EXPIRY:b1:act_now');
    expect(expiryDedupeKey('b1', 'watch')).not.toBe(expiryDedupeKey('b1', 'act_now'));
  });
});

describe('which batches raise an expiry alert', () => {
  it('watch, act now and blocked batches that still have stock', () => {
    expect(shouldRaiseExpiryAlert('watch', 5)).toBe(true);
    expect(shouldRaiseExpiryAlert('act_now', 1)).toBe(true);
    expect(shouldRaiseExpiryAlert('blocked', 1)).toBe(true);
  });

  it('not safe batches, and not empty ones', () => {
    expect(shouldRaiseExpiryAlert('safe', 100)).toBe(false);
    expect(shouldRaiseExpiryAlert('blocked', 0)).toBe(false);
  });
});

describe('reconcileAlerts', () => {
  it('creates what is missing', () => {
    const desired = [expiryDesired('b1', 'watch'), reorderDesired('p1')];
    const result = reconcileAlerts([], desired);
    expect(result.toCreate).toEqual(desired);
    expect(result.toSupersede).toEqual([]);
    expect(result.toResolve).toEqual([]);
  });

  it('recalculating twice creates no duplicates', () => {
    const desired = [expiryDesired('b1', 'watch'), reorderDesired('p1')];
    const first = reconcileAlerts([], desired);
    const second = reconcileAlerts(store(first.toCreate), desired);
    expect(second).toEqual({ toCreate: [], toSupersede: [], toResolve: [] });
  });

  it('collapses duplicate desired alerts to one', () => {
    const result = reconcileAlerts([], [reorderDesired('p1'), reorderDesired('p1')]);
    expect(result.toCreate).toHaveLength(1);
  });

  it('a worse stage raises a new alert and supersedes the old one', () => {
    const active = store([expiryDesired('b1', 'watch')]);
    const result = reconcileAlerts(active, [expiryDesired('b1', 'act_now')]);
    expect(result.toCreate).toEqual([expiryDesired('b1', 'act_now')]);
    expect(result.toSupersede).toEqual([
      { alertId: 'a1', supersededByKey: expiryDedupeKey('b1', 'act_now') },
    ]);
    expect(result.toResolve).toEqual([]);
  });

  it('an alert the owner has already actioned is kept, not raised again', () => {
    // An actioned alert is still "active", so its key is present and nothing changes.
    const active = store([expiryDesired('b1', 'watch')]);
    expect(reconcileAlerts(active, [expiryDesired('b1', 'watch')]).toCreate).toEqual([]);
  });

  it('resolves an alert whose cause has gone (batch emptied or quarantined)', () => {
    const active = store([expiryDesired('b1', 'act_now'), reorderDesired('p1')]);
    const result = reconcileAlerts(active, []);
    expect(result.toResolve.sort()).toEqual(['a1', 'a2']);
    expect(result.toSupersede).toEqual([]);
  });

  it('resolves rather than supersedes when a policy change makes a batch LESS urgent', () => {
    const active = store([expiryDesired('b1', 'act_now')]);
    const result = reconcileAlerts(active, [expiryDesired('b1', 'watch')]);
    expect(result.toResolve).toEqual(['a1']);
    expect(result.toSupersede).toEqual([]);
    expect(result.toCreate).toEqual([expiryDesired('b1', 'watch')]);
  });

  it('a reorder alert stays open while the product is still below its reorder point', () => {
    const active = store([reorderDesired('p1')]);
    expect(reconcileAlerts(active, [reorderDesired('p1')])).toEqual({
      toCreate: [],
      toSupersede: [],
      toResolve: [],
    });
  });
});

describe('outcomes', () => {
  it('matches the C8 action buttons per stage', () => {
    expect(allowedOutcomes({ type: 'expiry', stage: 'watch' })).toEqual(['marked_sell_first']);
    expect(allowedOutcomes({ type: 'expiry', stage: 'act_now' })).toEqual([
      'discount_decided',
      'claim_started',
    ]);
    expect(allowedOutcomes({ type: 'expiry', stage: 'blocked' })).toEqual([
      'quarantined',
      'claim_started',
      'write_off',
    ]);
  });

  it('refuses an outcome from another stage or alert type', () => {
    expect(isOutcomeAllowed({ type: 'expiry', stage: 'watch' }, 'write_off')).toBe(false);
    expect(isOutcomeAllowed({ type: 'expiry', stage: 'blocked' }, 'marked_sell_first')).toBe(false);
    expect(isOutcomeAllowed({ type: 'reorder', stage: null }, 'quarantined')).toBe(false);
    expect(isOutcomeAllowed({ type: 'reorder', stage: null }, 'po_created')).toBe(true);
  });

  it('po_created must link the purchase order', () => {
    expect(LogAlertOutcomeSchema.safeParse({ outcome: 'po_created' }).success).toBe(false);
    expect(
      LogAlertOutcomeSchema.safeParse({
        outcome: 'po_created',
        poId: '00000000-0000-4000-8000-000000000001',
      }).success,
    ).toBe(true);
    expect(LogAlertOutcomeSchema.safeParse({ outcome: 'write_off', note: 'Mould' }).success).toBe(
      true,
    );
  });
});

describe('urgency order on screens', () => {
  it('blocked → act now → watch, then fewest days left, then oldest; reorder alerts last', () => {
    const t = (iso: string) => new Date(iso);
    const alerts = [
      { id: 'reorder', stage: null, daysRemaining: null, raisedAt: t('2026-12-01') },
      { id: 'watch', stage: 'watch' as const, daysRemaining: 30, raisedAt: t('2026-12-01') },
      { id: 'act-12', stage: 'act_now' as const, daysRemaining: 12, raisedAt: t('2026-12-01') },
      { id: 'blocked', stage: 'blocked' as const, daysRemaining: -2, raisedAt: t('2026-12-03') },
      { id: 'act-9', stage: 'act_now' as const, daysRemaining: 9, raisedAt: t('2026-12-04') },
    ];
    expect(alerts.sort(compareAlertUrgency).map((a) => a.id)).toEqual([
      'blocked',
      'act-9',
      'act-12',
      'watch',
      'reorder',
    ]);
  });
});
