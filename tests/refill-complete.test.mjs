import test from 'node:test';
import assert from 'node:assert/strict';
import { refillRequestsFulfilledByDelivery, isOpenRefillStatus } from '../src/lib/refill-complete.ts';

// Delivery on Nov 28 Manila = 2026-11-27T16:00:00.000Z
const DAY = '2026-11-27T16:00:00.000Z';
const ts = (iso) => ({ toDate: () => new Date(iso) });

test('open statuses are the three the customer app gates on', () => {
  for (const s of ['Requested', 'In Production', 'Out for Delivery']) assert.equal(isOpenRefillStatus(s), true);
  for (const s of ['Completed', 'Cancelled', undefined]) assert.equal(isOpenRefillStatus(s), false);
});

test('a Delivered delivery closes open requests made up to the end of its Manila day', () => {
  const ids = refillRequestsFulfilledByDelivery([
    { id: 'old', status: 'Requested', requestedAt: ts('2026-11-20T02:00:00.000Z') },
    { id: 'sameDayLate', status: 'In Production', requestedAt: ts('2026-11-28T15:30:00.000Z') }, // Nov 28 23:30 Manila
    { id: 'nextDay', status: 'Requested', requestedAt: ts('2026-11-28T16:00:01.000Z') },          // Nov 29 00:00:01 Manila
    { id: 'alreadyDone', status: 'Completed', requestedAt: ts('2026-11-20T02:00:00.000Z') },
    { id: 'noTimestamp', status: 'Requested' },
    { id: 'seconds', status: 'Out for Delivery', requestedAt: { seconds: Date.parse('2026-11-25T00:00:00Z') / 1000 } },
  ], DAY);
  assert.deepEqual(ids.sort(), ['old', 'sameDayLate', 'seconds']);
});

test('bad delivery date closes nothing', () => {
  assert.deepEqual(refillRequestsFulfilledByDelivery([{ id: 'a', status: 'Requested', requestedAt: ts('2026-11-20T00:00:00Z') }], 'nope'), []);
});
