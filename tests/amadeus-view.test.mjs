// Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groupTrips, stopsOf, isScroll, typedLabel, typedSummary, span, money, lowestByTrip, sessionLink, findSession, airlineName, questionText, answerText, cabinLabel, priceNotes, justBookedFrom } from '../src/lib/amadeusView.ts';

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

test('session: lowest in each cabin, one way kept apart from return', () => {
  const q = (total, airline, cabin, part = false) => ({ total: String(total), currency: 'AUD', info: { stops: part ? 'SYD-LON' : 'SYD-LON-SYD', dates: ['2027-03-24'], airline, cabin, part } });
  const [whole, oneWay, ...rest] = lowestByTrip([q(16873, 'BA', 'First'), q(4868, 'EK', 'Business', true), q(12609, 'SQ', 'Business'), q(6372, 'AI', 'Business'), q(16084, 'EK', 'Business + First'), q(12310, 'EK', '')]);
  assert.equal(rest.length, 0);
  assert.deepEqual(whole.best.map(r => r.info.airline), ['AI', 'BA']);
  assert.deepEqual([whole.rows.length, oneWay.oneWay, oneWay.rows[0].total], [5, true, '4868']);
});

test('a session link finds its session, also when the start moved a little', () => {
  const list = [{ device: '4bc8d19e-11e9', at: '2026-12-29T08:56:27.102Z', ended: '2026-12-29T10:53:00Z' }, { device: '4bc8d19e-11e9', at: '2026-12-29T06:23:28Z', ended: '2026-12-29T07:46:00Z' }];
  const id = at => new URL(sessionLink('4bc8d19e-11e9', at), 'https://x').searchParams.get('session');
  assert.equal(findSession(list, id(list[0].at)), list[0]);
  assert.equal(findSession(list, id('2026-12-29T07:00:00Z')), list[1]);
  assert.deepEqual([findSession(list, 'zzz_2026-12-29T07:00:00Z'), findSession(list, 'bad')], [undefined, undefined]);
  assert.equal(airlineName('QF/BA'), 'Qantas + British Airways');
});

test('assistant questions read as plain words', () => {
  assert.equal(questionText({ from: 'syd', to: 'LON', outCabin: 'Business', backCabin: 'First', airline: 'ek' }), 'SYD to LON, Business out, First back, Emirates');
  assert.match(questionText({ from: 'SYD', to: 'LON', cabin: 'Business', departFrom: '2027-03-24', departTo: '2027-03-24', maxPrice: '12000' }), /^SYD to LON, Business, leaving .*up to 12,000$/);
  assert.equal(answerText({ searched: false, matches: 0 }), 'Nobody has searched this trip yet');
  assert.match(answerText({ searched: true, matches: 100, lowest: '16084.96', currency: 'AUD' }), /^100 prices, lowest AUD 16,084.96$/);
  assert.match(answerText({ error: 'from and to are the same city.' }), /same city/);
});

test('cabin by direction, and what to know before using a price', () => {
  const r = (info, x = {}) => ({ currency: 'AUD', total: '14309.32', info, ...x });
  assert.equal(cabinLabel(r({ cabin: 'Business + First', legs: ['Business', 'First'] })), 'Business out, First back');
  assert.equal(cabinLabel(r({ cabin: 'Business', legs: ['Business', 'Business'] })), 'Business');
  assert.equal(cabinLabel(r({ cabin: 'First', unsure: true })), 'First fare, check each flight');
  assert.equal(cabinLabel(r({ cabin: '' })), 'Not shown');
  assert.deepEqual(priceNotes(r({ rebook: false })), []);
  assert.deepEqual(priceNotes(r({ rebook: true, deal: true }, { older: { total: 13000, at: '2026-12-20T01:00:00Z' } })).map(n => n.slice(0, 13)), ['Needs another', 'Needs our dis', 'Was AUD 13,00']);
});
test('a First fare we are not sure of is never the "lowest first"', () => {
  const q = (total, info) => ({ total, currency: 'AUD', info: { stops: 'SYD-LON-SYD', cabin: 'First', airline: 'JL', ...info } });
  assert.deepEqual(lowestByTrip([q(14891, { unsure: true }), q(16873, {})])[0].best.map(x => x.total), [16873]);
});

test('Just Booked form: months only, no price carried over, mixed economy left to choose', () => {
  const info = { stops: 'SYD-LON-SYD', dates: ['2027-05-06', '2027-06-01'], airline: 'SQ/LH', cabin: 'Business + First' };
  assert.deepEqual(justBookedFrom({ total: '8123.10', fare_basis: 'X', info }), { stops: ['SYD', 'LON', 'SYD'], airlines: ['SQ', 'LH'], cabin: 'First & Business Class', depart: '2027-05', back: '2027-06', price: '', rtw: false, private: false });
  assert.equal(justBookedFrom({ info: { ...info, cabin: 'Business + Economy' } }).cabin, '');
  assert.equal(justBookedFrom({ info: { ...info, unsure: true, deal: true } }).private, true);
  assert.equal(justBookedFrom({ info: { ...info, stops: 'SYD-LON', dates: ['2027-05-06'] } }).back, '');
  for (const bad of [{ info: { ...info, part: true } }, { info: { ...info, dates: [] } }, {}]) assert.equal(justBookedFrom(bad), null);
});
