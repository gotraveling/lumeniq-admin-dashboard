// Pricing rules: what the console reads, edits and writes back.
//
// Rules are what we charge, so the one thing that must never happen is a save
// that changes a rule nobody meant to change. Every shape below is one that is
// live (24 Dec 2026): the global rule, hotel rules from Manage hotel, meal
// plan and room rules, the per-hotel member rule, plus the member-rates rules
// the New rule form can now write at broader levels.
//
// Set LIVE_RULES=/path/to/rules.json (the list_pricing_rules output) to run
// the same round trip over every live rule.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { toConsole, toBackend, withRates, autoPriority, isMemberOnly, tierOf, TIER_PRIORITY } from '../src/lib/pricingRulesMap.ts';

const be = (id, priority, hotel_filter, room_filter = null, pct = '12.00') => ({
  id, tenant_id: 'default', rule_type: 'percentage', rule_name: `Rule ${id}`, hotel_filter, room_filter,
  markup_percentage: pct, markup_fixed_amount: null, priority, is_active: true,
});

const LIVE_SHAPES = [
  be(1, 5, {}),
  be(2, 100, { hotel_id: 999267359, hotel_name: 'Conrad', canonical_id: 752135 }),
  be(3, 110, { hotel_id: 999267359, canonical_id: 752135 }, { ratePlan: ['breakfast'] }),
  be(4, 115, { hotel_id: 999267359, canonical_id: 752135 }, { roomNameContains: 'The Muraka' }),
  be(5, 120, { hotel_id: 999276621 }, { roomName: 'Deluxe Twin room with canal view (twin beds)' }),
  be(6, 112, { hotel_id: 999267359, supplier: 'ratehawk' }, { rateAccount: 'cug' }),
  be(7, 30, { country: 'MV' }),
  be(8, 20, { supplier: 'ratehawk' }),
  be(9, 20, { star_rating: 5 }),
  { ...be(10, 100, { hotel_id: 1 }), rule_type: 'fixed_amount', markup_percentage: null, markup_fixed_amount: '50.00' },
];

// What the edit form sends when Tina opens a rule and presses Save without
// changing anything.
function saveUnchanged(row) {
  const r = toConsole(row);
  return toBackend({
    id: r.id, name: r.name, markup_type: r.markup_type, markup_value: r.markup_value,
    priority: r.priority, is_active: r.is_active, conditions: r.conditions,
    room_filter: withRates(r.room_filter, isMemberOnly(r.room_filter)),
  });
}
const norm = (f) => (f && Object.keys(f).length ? f : null);

function assertSameRule(row, out) {
  assert.deepEqual(out.hotel_filter, row.hotel_filter || {}, `hotel_filter of #${row.id}`);
  assert.deepEqual(norm(out.room_filter), norm(row.room_filter), `room_filter of #${row.id}`);
  assert.equal(out.priority, row.priority, `priority of #${row.id}`);
  assert.equal(out.rule_type, row.rule_type, `type of #${row.id}`);
  const want = row.rule_type === 'fixed_amount' ? Number(row.markup_fixed_amount) : Number(row.markup_percentage);
  const got = row.rule_type === 'fixed_amount' ? out.markup_fixed_amount : out.markup_percentage;
  assert.equal(Number(got), want, `markup of #${row.id}`);
}

test('saving any live rule unchanged writes back exactly the same rule', () => {
  for (const row of LIVE_SHAPES) assertSameRule(row, saveUnchanged(row));
});

test('LIVE_RULES: every live rule survives an unchanged save', { skip: !process.env.LIVE_RULES }, () => {
  const rows = JSON.parse(readFileSync(process.env.LIVE_RULES, 'utf8')).rules;
  assert.ok(rows.length > 0);
  for (const row of rows) assertSameRule(row, saveUnchanged(row));
});

test('Rates choice: only the member part changes, meal plan and room limits stay', () => {
  assert.equal(withRates(null, false), null);
  assert.deepEqual(withRates(null, true), { rateAccount: 'cug' });
  assert.equal(withRates({ rateAccount: 'cug' }, false), null);
  assert.deepEqual(withRates({ ratePlan: ['breakfast'] }, false), { ratePlan: ['breakfast'] });
  assert.deepEqual(withRates({ ratePlan: ['breakfast'] }, true), { ratePlan: ['breakfast'], rateAccount: 'cug' });
  assert.deepEqual(withRates({ roomNameContains: 'Reef', rateAccount: 'cug' }, false), { roomNameContains: 'Reef' });
});

test('auto priority: all-rates rules keep the old numbers; member rules sit just above their level', () => {
  for (const t of ['hotel', 'destination', 'supplier', 'stars', 'global']) assert.equal(autoPriority(t, false), TIER_PRIORITY[t]);
  assert.equal(autoPriority('global', true), 12);
  assert.equal(autoPriority('supplier', true), 22);
  assert.equal(autoPriority('destination', true), 32);
  assert.equal(autoPriority('hotel', true), 112); // same as the Compare suppliers member box
});

test('a new rule with no priority typed gets the auto priority for its Rates choice', () => {
  const make = (conditions, memberOnly) => toBackend({ markup_type: 'percentage', markup_value: 7, conditions, room_filter: withRates(null, memberOnly) });
  assert.equal(make({ supplier: 'ratehawk' }, true).priority, 22);
  assert.deepEqual(make({ supplier: 'ratehawk' }, true).room_filter, { rateAccount: 'cug' });
  assert.equal(make({ supplier: 'ratehawk' }, false).priority, 20);
  assert.equal(make({ supplier: 'ratehawk' }, false).room_filter, null);
  assert.equal(make({ country: 'MV' }, true).priority, 32);
  assert.equal(make({}, true).priority, 12);
  assert.equal(make({}, true).rule_name, 'Global markup — member rates');
  assert.equal(tierOf({ hotel_id: 1 }), 'hotel');
});
