import test from 'node:test';
import assert from 'node:assert/strict';
import { clean, answeredBy, badDraft, decide } from '../src/lib/enquiries/draft.ts';

const trip = { from: 'Perth', to: 'Tokyo', dates: 'early May', travellers: '1', cabin: 'business', budget: null };
const out = (o = {}) => ({ summary: 's', trip, missing: [], needsPerson: false, knowledgeId: null, reason: 'r', draft: 'Hi Sam,\n\nCould you send a phone number?\n\nKind regards,\nFirstClass', ...o });

test('contact details are taken out, dates stay', () => {
  const r = clean('Phone\n0400 123 456\nEmail a.b@example.com\nDeparture 2027-06-08 to 2027-06-22\nReceived: 29/12/2026, 10:14:54 pm');
  assert.equal(r.phone, true);
  assert.ok(!/0400|example\.com/.test(r.text));
  assert.ok(r.text.includes('2027-06-08 to 2027-06-22') && r.text.includes('29/12/2026'));
});
test('no phone, and a budget is not a phone', () => {
  assert.equal(clean('Around A$5,000 return, 3 May to 12 May 2027, 2 people').phone, false);
  assert.equal(clean('+61 (0)400 123 456').phone, true);
});
test('the JSON copy of a form is dropped', () => assert.equal(clean('Hello\n{"Your_Name":"X","Phone":"0400123456"}').text, 'Hello'));

test('a consultant note after the enquiry counts as answered', () => {
  const first = { from: 'FirstClass Support', kind: 'internal note', text: 'Hi', date: '' };
  assert.equal(answeredBy([first], 'A'), null);
  assert.equal(answeredBy([{ ...first, from: 'Pat Consultant' }, first], 'A'), 'Pat Consultant');
  assert.equal(answeredBy([{ ...first, from: 'A', kind: 'message' }, first], 'A'), null);
  assert.equal(answeredBy([], null), null);
});

test('drafts with prices, links, private details or availability are refused', () => {
  for (const d of ['From $5,000', 'about 9.5k', 'AUD 5000 return', 'see https://x.com', 'send your passport number', 'seats are available']) assert.ok(badDraft(d), d);
  assert.equal(badDraft(out().draft), null);
});

test('asks only when something is missing', () => {
  assert.equal(decide(out(), 'text', false).action, 'ask');
  assert.deepEqual(decide(out(), 'text', false).missing, ['phone number']);
  assert.equal(decide(out(), 'text', true).action, 'leave');
});
test('a missing basic the model also filled in is not asked for', () => assert.equal(decide(out({ missing: ['dates'] }), 'text', true).action, 'leave'));
test('refunds, bookings and call backs go to a person even if the model disagrees', () => {
  for (const t of ['I want a refund', 'change my booking', 'please phone Sam']) assert.equal(decide(out(), t, false).draft, null, t);
});
test('an invented fact id cannot become an answer', () => assert.equal(decide(out({ knowledgeId: 'made-up' }), 'text', true).action, 'leave'));
test('a phone written like a date is still a phone', () => {
  assert.equal(clean('Sam, 0400-12-3456.').phone, true);
  assert.equal(clean('16-09-2027 to 30-09-2027').phone, false);
});
test('asking about refund rules is a normal enquiry', () => assert.equal(decide(out(), 'please list change and refund conditions', false).action, 'ask'));
