import { test } from 'node:test';
import assert from 'node:assert/strict';
import { markupForPrice, priceAtMarkup } from '../src/lib/priceMarkup.ts';

test('charges paid at the resort carry no markup (Huvafen Fushi)', () => {
  assert.equal(markupForPrice(9936, 8416.06, 1143.06, 1.7), 18.9);
  assert.ok(Math.abs(priceAtMarkup(18.9, 8416.06, 1143.06, 1.7) - 9936) < 5);
  assert.equal(Math.round(priceAtMarkup(16.1, 8416.06, 1143.06, 1.7)), 9731);
});
test('nothing paid at the resort: price over net, card fee backed out', () => {
  assert.equal(markupForPrice(8499.94, 7598.05, 0, 1.7), 10);
  assert.equal(markupForPrice(110, 100), 10);
});
test('below cost is a real answer; no cost gives none', () => {
  assert.equal(markupForPrice(90, 100), -10);
  assert.equal(markupForPrice(100, 0), null);
  assert.equal(markupForPrice(100, 50, 60), null);
});
