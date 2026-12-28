import test from 'node:test';
import assert from 'node:assert/strict';
import { pageAfterSignIn, signInPath } from '../src/lib/signInReturn.ts';

const back = (pathname, search = '', hash = '') => pageAfterSignIn(new URL(signInPath({ pathname, search, hash }), 'https://x.test').search);

test('returns to the page that was opened, with its filters', () => {
  assert.equal(back('/console/flights/amadeus'), '/console/flights/amadeus');
  assert.equal(back('/console/hotels/search', '?q=Bali%20%26%20Lombok&stars=5', '#rooms'), '/console/hotels/search?q=Bali%20%26%20Lombok&stars=5#rooms');
  assert.equal(back('/admin/dashboard'), '/admin/dashboard');
  assert.equal(back('/assistant/connect', '?request=a.b%2Bc'), '/assistant/connect?request=a.b%2Bc');
  assert.equal(back('/assistant/keys'), '/assistant/keys');
});
test('goes to the console home when no page was asked for', () => {
  assert.equal(pageAfterSignIn(''), '/console');
  assert.equal(signInPath({ pathname: '/console', search: '', hash: '' }), '/auth/login');
});
test('never leaves our own pages', () => {
  for (const bad of ['https://evil.test/console', '//evil.test/console', '/\\evil.test/console', '/console/..//evil.test', 'javascript:alert(1)', '/consolex', '/auth/login?next=/console', '/api/x', 'http://', '/']) {
    assert.equal(pageAfterSignIn(`?next=${encodeURIComponent(bad)}`), '/console', bad);
  }
});
