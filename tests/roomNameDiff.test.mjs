import { test } from 'node:test';
import assert from 'node:assert/strict';
import { roomNameDiff as d } from '../src/lib/roomNameDiff.ts';

test('says what only one supplier mentions', () => {
  assert.equal(d('Beachfront One-Bedroom Butler Villa Suite with Private Pool', '1 Bedroom Double Butler Villa Suite Beachfront (full double bed)'), 'Only Hummingbird says private pool');
  assert.equal(d('Butler Villa Suite with Patio Tranquility Soaking Tub', 'Tranquility Soaking Tub Double Butler Villa Suite (full double bed)'), 'Only Hummingbird says patio');
  assert.equal(d('Beach Villa', 'Sunset Beach Villa with Pool'), 'Only RateHawk says pool, sunset');
});
test('different bedroom counts', () => {
  assert.equal(d('Two Bedroom Villa', '3 Bedrooms Villa'), 'Hummingbird says 2 bedrooms, RateHawk says 3 bedrooms');
  assert.equal(d('Family Villa', '2 Bedrooms Family Villa'), 'Hummingbird says no number of bedrooms, RateHawk says 2 bedrooms');
});
test('quiet when only wording or beds differ', () => {
  for (const [a, b] of [
    ['Two Bedroom Water Villa With Pool', '2 Bedrooms Water Double Villa with Pool (full double bed)'],
    ['1 Br. Villa w/Pool', 'One Bedroom Villa with private pool'],
    ['Overwater Villa', 'Over Water Villa'], ['Ocean Front Suite', 'Oceanfront King Suite'],
    ['Sea View Room', 'Ocean View Double Room'], ['Swim-Up Suite', 'Swim up Suite'],
    ['Villa', '1 Bedroom Villa'], ['Beach Cottage', 'Cottage beachfront'], ['Swim-up Suite', 'Double Swip-up Suite'],
    ['Two Bedroom Residence (2 storey)', '2 Bedrooms Duplex Residence'], ['Villa with Pool', 'Villa (private pool, king size bed)'], [null, 'Villa'], ['', '']]) assert.equal(d(a, b), null, `${a} / ${b}`);
});
