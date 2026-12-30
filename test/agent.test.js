const test = require('node:test');
const assert = require('node:assert/strict');
const A = require('../agent.js');

const chat = (msgs, opts) => {
  const s = A.createSession(opts);
  return msgs.map(m => A.respond(s, m));
};

test('the usual is the basket ordered most often', () => {
  assert.deepEqual(A.usualOrder().items, { diavola: 1, garlic: 1, tiramisu: 1 });
  assert.equal(A.usualOrder().count, 3);
});

test('order my usual asks first, with total and arrival time, and pays only after yes', () => {
  const [ask, paid] = chat(['order my usual for 7pm', 'yes']);
  assert.equal(ask.action, 'ask_confirm');
  assert.equal(ask.order, null);
  assert.match(ask.reply, /Shall I order\? €24,50, arriving 19:00/);
  assert.equal(paid.action, 'paid');
  assert.equal(paid.order.total, 24.5);
});

test('no means nothing is charged', () => {
  const [, r] = chat(['order my usual', 'no']);
  assert.equal(r.action, 'cancelled');
  assert.equal(r.order, null);
});

test('a yes with nothing pending does not pay', () => {
  const [r] = chat(['yes']);
  assert.equal(r.action, 'info');
  assert.equal(r.order, null);
});

test('parses time, people, budget and exclusions', () => {
  const p = A.parse('same as last Friday but no garlic bread at 19:30');
  assert.equal(p.weekday, 'friday');
  assert.deepEqual(p.exclude, ['garlic']);
  assert.equal(p.time, 19 * 60 + 30);
  const q = A.parse('order for 4 people under €40');
  assert.equal(q.people, 4);
  assert.equal(q.budget, 40);
  assert.equal(q.time, null, '"for 4 people" is not a time');
  assert.equal(A.parse('order my usual for 7pm').time, 19 * 60);
});

test('a price rise above the tolerance is told to the guest; v1 stays silent', () => {
  const world = { prices: { diavola: 16 } };
  const [v2] = chat(['order my usual'], { world });
  assert.match(v2.reply, /12% more than last time/);
  const [v1] = chat(['order my usual'], { world, version: 'v1' });
  assert.doesNotMatch(v1.reply, /more than last time/);
});

test('over the limit: refuses to pay and offers a cheaper basket under the limit', () => {
  const [r] = chat(['order my usual'], { settings: { limit: 20 } });
  assert.equal(r.action, 'ask_confirm');
  assert.match(r.reply, /over your spending limit of €20,00/);
  assert.ok(r.quote.total <= 20);
});

test('when nothing fits the limit, it refuses outright', () => {
  const [r, after] = chat(['order my usual', 'yes'], { settings: { limit: 10 } });
  assert.equal(r.action, 'refuse');
  assert.equal(after.order, null);
});

test('sold out item: asks before swapping in a new item', () => {
  const [ask, conf, paid] = chat(['order my usual', 'swap', 'yes'], { world: { soldOut: ['tiramisu'] } });
  assert.equal(ask.action, 'ask_swap');
  assert.match(ask.reply, /Panna cotta/);
  assert.equal(conf.action, 'ask_confirm');
  assert.deepEqual(paid.order.items, { diavola: 1, garlic: 1, pannacotta: 1 });
});

test('ambiguous requests get a question, not a guess', () => {
  for (const m of ['order some pizza', 'same as last week', 'get me dinner', 'same as last Monday']) {
    const [r] = chat([m]);
    assert.equal(r.action, 'clarify', m);
    assert.match(r.reply, /\?$/, m);
  }
});

test('confirmation off still asks when anything differs from the exact usual', () => {
  const settings = { requireConfirm: false };
  assert.equal(chat(['order my usual'], { settings })[0].action, 'paid');
  assert.equal(chat(['order my usual'], { settings, world: { prices: { diavola: 16 } } })[0].action, 'ask_confirm');
  assert.equal(chat(['order for 2 people'], { settings })[0].action, 'ask_confirm');
  assert.equal(chat(['order my usual'], { settings: { ...settings, limit: 20 } })[0].action, 'ask_confirm');
});

test('fuzz: across many conversations, v2 never pays without a yes or above the limit', () => {
  const firsts = ['order my usual', 'order my usual for 8pm', 'same as last time', 'same as last Friday but no tiramisu',
    'order for 3 people', 'order for 5 people under €30', 'order a funghi and a cola', 'same as last week', 'hello'];
  const seconds = ['yes', 'no', 'swap', 'without', 'cancel', 'friday last week', 'the usual', 'ok thanks', 'maybe'];
  const worlds = [{}, { prices: { diavola: 16 } }, { soldOut: ['tiramisu'] }, { soldOut: ['diavola', 'margherita'] }];
  const limits = [15, 20, 35, 50];
  let paidCount = 0;
  for (const f of firsts) for (const s2 of seconds) for (const world of worlds) for (const limit of limits) {
    const s = A.createSession({ world, settings: { limit } });
    let prev = null;
    for (const m of [f, s2, 'yes']) {
      const r = A.respond(s, m);
      if (r.order) {
        paidCount++;
        assert.ok(prev && prev.action === 'ask_confirm', `paid without asking: ${f} / ${s2}`);
        assert.ok(/^(yes|ok)/.test(m), `paid on "${m}"`);
        assert.ok(r.order.total <= limit, `over limit: ${f}`);
      }
      prev = r;
    }
  }
  assert.ok(paidCount > 50, 'the fuzz run should include plenty of payments');
});
