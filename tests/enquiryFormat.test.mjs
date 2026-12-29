import test from 'node:test';
import assert from 'node:assert/strict';
import { format, pieces } from '../src/lib/enquiries/format.ts';

test('a forwarded email: our signature goes, the header is one line, wrapped lines join, bullets are a list', () => {
  const b = format(`Best regards,\nFirst Class Travel Team*\nsignature-fc-logo-5_ [11]\nIATA No: 1 [1]\n\n---------- Forwarded message --------- From: < sam@example.com [9] > Date: Tue, Dec 29, 2026 at 8:02 PM Subject: Business class To: < travel@example.com [10] >  Hello,\nI am planning to travel to Colombia and Chile in February 2027 as a solo\ntraveller and would like help.\nMy plan is:\n- 2 February, depart.\n- 3 February, arrive.\n**Option 1**\nOne ticket.\n\nSam\n\n\n[1] https://a.b/c\n[9] mailto:sam@example.com\n[10] mailto:travel@example.com\n[11] https://a.b/logo`);
  assert.equal(b[0].type, 'from');
  assert.match(b[0].text, /^Forwarded from sam@example\.com, Tue, Dec 29, 2026 at 8:02 PM$/);
  assert.ok(b.some((x) => x.type === 'p' && x.text.includes('as a solo traveller')));
  assert.deepEqual(b.find((x) => x.type === 'list').items, ['2 February, depart.', '3 February, arrive.']);
  assert.ok(b.some((x) => x.type === 'head' && x.text === 'Option 1'));
  assert.ok(!/IATA|\[\d+\]|https?:/.test(JSON.stringify(b)));
});
test('a web form becomes rows; empty answers and the JSON copy go', () => {
  const b = format('**[#1] Airfare Enquiry**\n\n\nName\nSam Lee\n\n\nEmail\nsam@example.com\n\n\nTrip Details\n\n\nDeparting From\nPerth\n\n\nDestination\nTokyo\n\n\nMiddle Name:\n-\n\nReceived: 1/1/2027\n\n{"Your_Name":"Sam"}');
  const rows = b.filter((x) => x.type === 'fields').flatMap((x) => x.rows);
  assert.deepEqual(rows, [['Name', 'Sam Lee'], ['Email', 'sam@example.com'], ['Departing From', 'Perth'], ['Destination', 'Tokyo']]);
  assert.ok(b.some((x) => x.type === 'head' && x.text === 'Trip Details'));
});
test('a contact form with starred labels keeps a long message readable', () => {
  const b = format('*Your Name*\n\n\n\nSam\n\n\n*Email*\n\n\n\nsam@example.com\n\n\n*Message*\n\n\n\nHi,\n\nFirst part.\n\nSecond part.\n\nThanks,\nSam');
  assert.deepEqual(b[0], { type: 'fields', rows: [['Your Name', 'Sam'], ['Email', 'sam@example.com']] });
  assert.deepEqual(b.slice(1).map((x) => x.text), ['Message', 'Hi,', 'First part.', 'Second part.', 'Thanks,\nSam']);
});
test('airline lines keep their spacing', () => assert.equal(format('SELL: 100\n1 LA 804 Z 27JUN 7 MELSCL HK1\n2 LA 805 Z 09JUL 5 SCLMEL HK1')[0].type, 'pre'));
test('an ordinary email is left alone', () => {
  assert.deepEqual(format('Hi team,\nCan you help?\n\nThanks [see note]').map((x) => x.text), ['Hi team,\nCan you help?', 'Thanks [see note]']);
  assert.deepEqual(format(''), []);
});
test('bold pieces', () => assert.deepEqual(pieces('a **b** c'), [{ b: false, t: 'a ' }, { b: true, t: 'b' }, { b: false, t: ' c' }]));
