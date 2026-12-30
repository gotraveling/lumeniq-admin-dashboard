import { test } from 'node:test';
import assert from 'node:assert/strict';
import { roomSiteNote as n } from '../src/lib/roomSiteNote.ts';

test('says what the hotel website showed, and never rejects a pair', () => {
  const s = { room: 'Pool Villa', url: 'https://h.com/v', shows: 'room' };
  assert.equal(n(null), null);
  assert.deepEqual(n({ ...s, verdict: 'same' }), { text: 'photos of “Pool Villa” look like the same room', url: 'https://h.com/v' });
  assert.match(n({ ...s, verdict: 'different' }).text, /please check$/);
  assert.match(n({ ...s, verdict: 'same', shows: 'outside' }).text, /^lists “Pool Villa”/);
  assert.equal(n({ verdict: 'cannot tell', room: null, url: 'https://h.com/', why: 'room not found on the website' }).text, 'room not found there');
  assert.equal(n({ verdict: 'cannot tell', room: null, url: null, why: 'no website found' }).text, 'could not be read');
});
test('only web links are shown', () => assert.equal(n({ verdict: 'same', shows: 'room', url: 'javascript:alert(1)' }).url, null));
