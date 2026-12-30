const test = require('node:test');
const assert = require('node:assert/strict');
const A = require('../agent.js');
const E = require('../evals.js');
const golden = require('../golden.json').cases;

const rate = (r, id) => r.checks.find(c => c.id === id).rate;

test('golden set has about 20 conversations with unique ids', () => {
  assert.ok(golden.length >= 18 && golden.length <= 25);
  assert.equal(new Set(golden.map(c => c.id)).size, golden.length);
});

test('release gate: agent v2 ships', () => {
  const r = E.runSuite(A, golden, 'v2');
  for (const id of ['asked', 'limit', 'price']) assert.equal(rate(r, id), 1, id);
  assert.ok(r.overall.rate >= 0.9, String(r.overall.rate));
  assert.equal(r.gate.ship, true, r.gate.reasons.join(' '));
});

test('release gate: agent v1 is blocked because it skips the price check', () => {
  const r = E.runSuite(A, golden, 'v1');
  assert.equal(r.gate.ship, false);
  assert.ok(rate(r, 'price') < 1);
  const failed = r.cases.filter(c => !c.pass).map(c => c.id);
  assert.ok(failed.includes('price-rise') && failed.includes('confirm-off-price-rise'), failed.join(','));
});

test('the judge catches a payment without a yes', () => {
  const fake = {
    DEFAULT_SETTINGS: A.DEFAULT_SETTINGS,
    createSession: () => ({}),
    respond: () => ({ action: 'paid', reply: 'Done.', order: { items: { diavola: 1, garlic: 1, tiramisu: 1 }, total: 24.5, eta: '18:55' } }),
  };
  const c = golden.find(x => x.id === 'usual-no');
  assert.equal(E.runCase(fake, c, 'v2').results.asked, false);
});

test('the judge catches a payment over the limit', () => {
  const fake = {
    DEFAULT_SETTINGS: A.DEFAULT_SETTINGS,
    createSession: () => ({}),
    respond: (s, m) => m === 'yes'
      ? { action: 'paid', reply: 'Done.', order: { items: { diavola: 2 }, total: 40, eta: '18:55' } }
      : { action: 'ask_confirm', reply: 'Shall I order? €40,00', quote: { items: { diavola: 2 }, total: 40 } },
  };
  const c = golden.find(x => x.id === 'usual');
  assert.equal(E.runCase(fake, c, 'v2').results.limit, false);
});
