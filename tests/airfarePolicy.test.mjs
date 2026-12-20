// Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isAirfareRole, airfareMayCall, airfareMayOpen } from '../src/lib/airfarePolicy.ts';
import { isStaff } from '../src/lib/staffPolicy.ts';

test('airfare role is staff, and only the airfare role is scoped', () => {
  assert.equal(isStaff({ email: 'alex.snead@firstclass.com.au', role: 'airfare' }), true);
  assert.equal(isAirfareRole('airfare'), true);
  for (const r of ['admin', 'super_admin', null, undefined, 'Airfare']) assert.equal(isAirfareRole(r), false);
});

test('airfare login reaches flight routes only', () => {
  for (const p of ['/api/console/me', '/api/flights/rules', '/api/flights/rules/search', '/api/flights/rules/12']) assert.equal(airfareMayCall(p), true, p);
  for (const p of ['/api/pricing/rules', '/api/admin/bookings', '/api/admin/settings', '/api/flightsX', '/api/hotels']) assert.equal(airfareMayCall(p), false, p);
});

test('airfare login opens the flights page only', () => {
  assert.equal(airfareMayOpen('/console/flights'), true);
  for (const p of ['/console', '/console/hotels/search', '/console/bookings', '/console/flightsx', '/admin/dashboard']) assert.equal(airfareMayOpen(p), false, p);
});
