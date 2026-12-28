// Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groupTrips, stopsOf, isScroll, typedLabel, typedSummary, span, money } from '../src/lib/amadeusView.ts';

const seg = (from, to, date, connection = false) => ({ from, to, date, connection, flight: 'MU1', class: 'I' });
const viaNKG = { currency: 'AUD', total: '6357.7', segments: [seg('SYD', 'SHA', '2027-05-06', true), seg('SHA', 'PAR', '2027-05-07'), seg('PAR', 'NKG', '2027-05-12', true), seg('NKG', 'SYD', '2027-05-13')] };
const viaSHA = { currency: 'AUD', total: '5733.7', segments: [seg('SYD', 'SHA', '2027-05-06', true), seg('SHA', 'PAR', '2027-05-07'), seg('PAR', 'SHA', '2027-05-12', true), seg('SHA', 'SYD', '2027-05-13')] };

test('connections are left out of the trip', () => assert.deepEqual(stopsOf(viaNKG), ['SYD', 'PAR', 'SYD']));
test('a gap travelled another way keeps both places', () => assert.deepEqual(stopsOf({ segments: [seg('SYD', 'BOS', 'x'), seg('MCO', 'SYD', 'y')] }), ['SYD', 'BOS', 'MCO', 'SYD']));
test('same places and dates are one trip, cheapest first', () => {
  const [t, ...rest] = groupTrips([viaNKG, viaSHA, { ...viaNKG, total: null }]);
  assert.equal(rest.length, 0);
  assert.deepEqual([t.low, t.rows.length, t.dates, t.rows[2].total], [5733.7, 3, ['2027-05-06', '2027-05-12'], null]);
});
test('other dates or another currency are other trips', () => {
  assert.equal(groupTrips([viaNKG, { ...viaNKG, currency: 'USD' }, { ...viaNKG, segments: viaNKG.segments.map((s) => ({ ...s, date: '2027-06-01' })) }]).length, 3);
});
test('no flights at all still shows', () => assert.deepEqual(groupTrips([{ route: 'SYD-LON', total: 5 }])[0].stops, ['SYD-LON']));
test('commands: scrolling is hidden, the rest is named', () => {
  for (const c of ['MD', 'MU', 'MDR', 'PDN/-MU', 'PD1', 'MT', 'M']) assert.ok(isScroll(c), c);
  for (const c of ['FXP', 'FQN2*PE', 'FQDSYDPAR/AMU', 'AN06MAYSYDPAR', 'RTABC123', 'SS1I1']) assert.ok(!isScroll(c), c);
  assert.deepEqual(['FXX', 'FXD', 'FQN2*PE', 'AN06MAY', 'ZZZ'].map(typedLabel), ['Price', 'Fare search', 'Fare rules', 'Seat search', 'Typed']);
});
test('what was typed, counted', () => assert.equal(typedSummary(['FQDSYDLON', 'FQN2*PE', 'MD', 'FQN1*VC', 'ZZ']), 'Fare list, Fare rules ×2, Other'));
test('time and money', () => {
  assert.match(span('2026-12-28T17:25:00Z', '2026-12-28T17:54:30Z'), /\(30 min\)$/);
  assert.match(span('2026-12-28T17:00:00Z', '2026-12-28T18:05:00Z'), /\(1 h 5 min\)$/);
  assert.equal(money('AUD', '5733.7'), 'AUD 5,733.70'); assert.equal(money('AUD', null), '');
});
