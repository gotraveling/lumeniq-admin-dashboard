// Run: npm test  (node --test, TypeScript stripped by Node itself)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isStaff } from '../src/lib/staffPolicy.ts';
import { isCertifierEmail, certifierMayCall } from '../src/lib/certifierPolicy.ts';

// Shapes taken from the real lumeniq-platform users (Dec 2026).
const tokens = {
  admin:       { email: 'admin@firstclass.com.au', email_verified: false, role: 'admin' },
  tina:        { email: 'tina@firstclass.com.au', email_verified: false, role: 'admin' },
  superAdmin:  { email: 'admin@equationx.ai', email_verified: true, role: 'super_admin' },
  consultant:  { email: 'tanmay@firstclass.com.au', email_verified: true },
  consultant2: { email: 'kathleen.c@firstclass.com.au', email_verified: true },
  testLogin:   { email: 'test@firstclass.com.au', email_verified: false }, // admin-made, on the allowlist
};

test('every current staff login passes', () => {
  for (const [name, t] of Object.entries(tokens)) assert.equal(isStaff(t), true, name);
});

test('a self-signed-up outsider is refused', () => {
  assert.equal(isStaff({ email: 'probe@example.com', email_verified: false }), false);
  assert.equal(isStaff({ email: 'someone@gmail.com', email_verified: true }), false);
  assert.equal(isStaff({}), false);
});

test('an unverified @firstclass.com.au address is refused', () => {
  // An account can rename itself to any address; only verification proves the mailbox.
  assert.equal(isStaff({ email: 'tina@firstclass.com.au', email_verified: false }), false);
  assert.equal(isStaff({ email: 'x@firstclass.com.au', email_verified: 'true' }), false);
});

test('look-alike domains are refused', () => {
  assert.equal(isStaff({ email: 'a@notfirstclass.com.au.evil.com', email_verified: true }), false);
  assert.equal(isStaff({ email: 'a@evilfirstclass.com.au', email_verified: true }), false);
});

test('an empty role claim does not count', () => {
  assert.equal(isStaff({ email: 'a@example.com', role: '' }), false);
  assert.equal(isStaff({ email: 'a@example.com', role: 7 }), false);
});

test('certifier stays limited to the Hotelbeds routes', () => {
  assert.equal(isCertifierEmail('hotelbeds-cert@firstclass.com.au'), true);
  assert.equal(certifierMayCall('/api/admin/hotelbeds/search'), true);
  assert.equal(certifierMayCall('/api/console/me'), true);
  for (const p of ['/api/admin/bookings', '/api/bookings/1', '/api/bookings/1/payment',
    '/api/admin/rebook/x', '/api/pricing/rules', '/api/pricing/markup', '/api/admin/fx-rate']) {
    assert.equal(certifierMayCall(p), false, p);
  }
});
