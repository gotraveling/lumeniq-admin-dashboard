// Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isApprover } from '../src/lib/approverPolicy.ts';

test('admins approve; consultants, the test login and certifiers do not', () => {
  assert.equal(isApprover({ role: 'admin', certifier: false }), true);        // tina@, admin@
  assert.equal(isApprover({ role: 'super_admin', certifier: false }), true);  // admin@equationx.ai
  assert.equal(isApprover({ role: null, certifier: false }), false);          // tanmay@, kathleen.c@, test@
  assert.equal(isApprover({ role: 'consultant', certifier: false }), false);
  assert.equal(isApprover({ role: 'admin', certifier: true }), false);
});
