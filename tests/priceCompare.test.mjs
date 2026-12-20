import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EMPTY_FORM, formFrom, formProblem, includes, oursNote, toCsv, toEntry } from '../src/lib/priceCompare.ts';

const row = (theirs) => ({ place: 1, hotelId: 1, name: 'Made Up, Island', rowIds: [], ours: null, theirs, card: null, stays: [], trend: null, result: { status: 'no_entry', headline: 'No price entered yet', gapAud: null } });

test('CSV: commas and quotes survive, a note cannot run as a formula, nothing private', () => {
  const t = { priceTotal: 5000, currency: 'AUD', note: '=HYPERLINK("http://x","y")', enteredBy: 'a@b.c', enteredAt: '2026-12-20T00:00:00Z', source: 'manual' };
  const [head, line] = toCsv({ competitor: 'Some Site', rows: [row(t)] }).split('\r\n');
  assert.ok(line.startsWith('1,"Made Up, Island",'));
  assert.ok(line.includes(`"'=HYPERLINK(""http://x"",""y"")"`));
  assert.ok(head.includes('Some Site member price'));
  assert.ok(!/supplier|\bnet\b|markup/i.test(head));
  assert.equal(oursNote(row(null)), 'No price saved for this hotel');
});

test('a form: what is empty is sent as not stated, "no" is sent as no', () => {
  const f = formFrom({ priceTotal: 5000, flights: false, currency: 'AUD', hotelId: 9 });
  assert.equal('hotelId' in f, false);
  const e = toEntry(f, { hotelId: 1, name: 'A' }, 'Some Site', 'paste');
  assert.deepEqual([e.priceTotal, e.memberPrice, e.flights, e.transfer, e.nights, e.source, e.hotelId], [5000, null, false, null, null, 'paste', 1]);
  assert.equal(toEntry({ ...f, priceTotal: '$12,500' }, { hotelId: 1, name: 'A' }, 'S', 'manual').priceTotal, 12500);
});

test('a form needs a price and a currency', () => {
  assert.equal(formProblem(EMPTY_FORM), 'Enter a price.');
  assert.equal(formProblem({ ...EMPTY_FORM, priceTotal: 'lots' }), 'The price must be a number.');
  assert.equal(formProblem({ ...EMPTY_FORM, memberPrice: '5000' }), 'Choose the currency.');
  assert.equal(formProblem({ ...EMPTY_FORM, memberPrice: '5000', currency: 'AUD' }), '');
});

test('what is included, only what is known', () => {
  assert.equal(includes({ meals: 'half_board', transfer: true, transferType: 'return seaplane transfer', flights: false, refundable: true }), 'Half board, return seaplane transfer, no flights, refundable');
  assert.equal(includes({ meals: null, transfer: null, transferType: null, flights: true, refundable: null }), 'flights');
});
