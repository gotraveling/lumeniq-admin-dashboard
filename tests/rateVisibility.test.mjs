import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hideDearer } from '../src/lib/rateVisibility.ts';

const has = (s) => s === 'ratehawk';
const price = (r) => r.room + (r.atHotel ?? 0);
const ids = (l) => hideDearer(l, price, has).map((r) => r.id);
const rate = (id, room, atHotel, refundable, extra = {}) => ({ id, room, atHotel, refundable, supplier: 'ratehawk', ratePlan: 'breakfast', _channel: 'cug', ...extra });

test('a rate with the transfer inside is compared with the transfer added to the others (Niyama)', () => {
  assert.deepEqual(ids([rate('incl', 7373, 148, false), rate('flex', 5470, 2551, true)]), ['incl', 'flex']);
});
test('a non-refundable rate that really costs more stays hidden', () => {
  assert.deepEqual(ids([rate('a', 6000, 2551, false), rate('flex', 5470, 2551, true)]), ['flex']);
});
test('a member non-refundable rate is hidden behind a cheaper public one, all-in', () => {
  const pub = rate('pub', 5000, 2551, false, { _channel: 'b2c' });
  assert.deepEqual(ids([rate('m1', 7373, 148, false), pub]), ['m1', 'pub']);
  assert.deepEqual(ids([rate('m2', 7600, 148, false), pub]), ['pub']);
});
test('another meal plan never hides a rate, and a room is never emptied', () => {
  assert.deepEqual(ids([rate('a', 9000, 0, false, { ratePlan: 'half-board' }), rate('b', 100, 0, true)]), ['a', 'b']);
  assert.deepEqual(ids([rate('x', 0, 0, false)]), ['x']);
});
