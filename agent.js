// "Order my usual" agent. Plain rules over a small set of phrasings, no language model,
// so the same message always gets the same answer and the evals are repeatable.
// Works in the browser and in Node (for tests and evals).
(function (root) {
  const MENU = [
    { id: 'margherita', name: 'Margherita', type: 'pizza', price: 9.5, aliases: ['margherita', 'margarita'] },
    { id: 'funghi', name: 'Funghi', type: 'pizza', price: 11.5, aliases: ['funghi', 'mushroom'] },
    { id: 'verde', name: 'Verde', type: 'pizza', price: 12.5, aliases: ['verde'] },
    { id: 'quattro', name: 'Quattro formaggi', type: 'pizza', price: 13.0, aliases: ['quattro formaggi', 'quattro', 'four cheese'] },
    { id: 'diavola', name: 'Diavola', type: 'pizza', price: 13.5, aliases: ['diavola'] },
    { id: 'garlic', name: 'Garlic bread', type: 'side', price: 3.5, aliases: ['garlic bread', 'garlic'] },
    { id: 'salad', name: 'Side salad', type: 'side', price: 4.5, aliases: ['side salad', 'salad'] },
    { id: 'tiramisu', name: 'Tiramisu', type: 'dessert', price: 4.0, aliases: ['tiramisu'] },
    { id: 'pannacotta', name: 'Panna cotta', type: 'dessert', price: 4.5, aliases: ['panna cotta', 'pannacotta'] },
    { id: 'cola', name: 'Cola', type: 'drink', price: 2.5, aliases: ['cola'] },
    { id: 'water', name: 'Sparkling water', type: 'drink', price: 2.0, aliases: ['sparkling water', 'water'] },
  ];
  const BY_ID = Object.fromEntries(MENU.map(m => [m.id, m]));
  const BASE_PRICES = Object.fromEntries(MENU.map(m => [m.id, m.price]));
  const FEES = { delivery: 2.5, service: 1.0 };
  const NOW = { date: '2026-12-23', day: 'Wednesday', time: '18:20' }; // fixed demo clock
  const PREP_MINUTES = 35;
  const METHODS = { ideal: 'iDEAL', card: 'saved card ending 4242' };
  const DEFAULT_SETTINGS = { limit: 35, requireConfirm: true, method: 'ideal', noNewItems: true, tolerance: 10 };

  // Invented order history, newest first. Prices paid were the menu prices at the time.
  const past = (id, date, day, items) => ({ id, date, day, items, paid: Object.fromEntries(Object.keys(items).map(k => [k, BASE_PRICES[k]])) });
  const HISTORY = [
    past('TP-1052', '2026-12-22', 'Tuesday', { margherita: 1, cola: 1 }),
    past('TP-1048', '2026-12-18', 'Friday', { diavola: 1, garlic: 1, tiramisu: 1 }),
    past('TP-1041', '2026-12-15', 'Tuesday', { funghi: 1, water: 1 }),
    past('TP-1033', '2026-12-11', 'Friday', { diavola: 1, garlic: 1, tiramisu: 1 }),
    past('TP-1027', '2026-12-05', 'Saturday', { margherita: 2, funghi: 1, verde: 1, garlic: 2 }),
    past('TP-1022', '2026-12-04', 'Friday', { diavola: 1, garlic: 1, tiramisu: 1 }),
    past('TP-1015', '2026-11-27', 'Friday', { diavola: 1, garlic: 1 }),
  ];

  // ---------- small helpers ----------
  const round = n => Math.round(n * 100) / 100;
  const eur = n => '€' + n.toFixed(2).replace('.', ',');
  const toMin = hhmm => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };
  const hhmm = min => String(Math.floor(min / 60)).padStart(2, '0') + ':' + String(min % 60).padStart(2, '0');
  const fmtDate = d => { const [, m, day] = d.split('-'); return `${+day} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][+m - 1]}`; };
  const cap1 = s => s[0].toUpperCase() + s.slice(1);
  const key = items => JSON.stringify(Object.entries(items).filter(([, q]) => q > 0).sort());
  const sameItems = (a, b) => key(a) === key(b);
  const dec = (b, id) => { b[id]--; if (!b[id]) delete b[id]; };
  const pizzaCount = b => Object.keys(b).filter(id => BY_ID[id].type === 'pizza').reduce((s, id) => s + b[id], 0);

  function listText(items) {
    const parts = Object.keys(items).map(id => (items[id] > 1 ? `${items[id]}× ` : '') + BY_ID[id].name);
    return parts.length < 2 ? parts.join('') : parts.slice(0, -1).join(', ') + ' and ' + parts[parts.length - 1];
  }

  function usualOrder() {
    const counts = {};
    for (const o of HISTORY) counts[key(o.items)] = (counts[key(o.items)] || 0) + 1;
    let best = HISTORY[0];
    for (const o of HISTORY) if (counts[key(o.items)] > counts[key(best.items)]) best = o;
    return { items: { ...best.items }, count: counts[key(best.items)], last: best.date };
  }

  function lastPaid(id) {
    for (const o of HISTORY) if (o.items[id]) return o.paid[id];
    return null;
  }

  function favouritePizzas() {
    const counts = {};
    for (const o of HISTORY) for (const id in o.items) if (BY_ID[id].type === 'pizza') counts[id] = (counts[id] || 0) + o.items[id];
    const order = MENU.map(m => m.id);
    return Object.keys(counts).sort((a, b) => counts[b] - counts[a] || order.indexOf(a) - order.indexOf(b));
  }

  function lastWeekOrders() {
    const now = new Date(NOW.date + 'T12:00:00Z');
    const monday = new Date(now); monday.setUTCDate(now.getUTCDate() - ((now.getUTCDay() + 6) % 7));
    const from = new Date(monday); from.setUTCDate(monday.getUTCDate() - 7);
    const iso = d => d.toISOString().slice(0, 10);
    return HISTORY.filter(o => o.date >= iso(from) && o.date < iso(monday));
  }

  // ---------- understanding the message ----------
  const YES = /^(yes|yeah|yep|sure|ok|okay|go ahead|confirm|do it|order it|place it|sounds good)(,? (please|order it|go ahead|thanks|thank you))?[.!]*$/;
  const NO = /^(no|nope|nah|no thanks|no thank you|not now|don't|dont|never mind|nevermind)[.!]*$/;
  const NUMWORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
  const ALIASES = MENU.flatMap(m => m.aliases.map(a => ({ a, id: m.id }))).sort((x, y) => y.a.length - x.a.length);
  const BUDGET = /\b(?:under|below|max|maximum|less than|up to|no more than|within)\s*(?:€|eur\s*)?\s*(\d+(?:[.,]\d{1,2})?)\s*(?:euros?|eur)?/;

  const norm = text => String(text).toLowerCase().replace(/[’']/g, "'").replace(/\s+/g, ' ').trim();

  function parseTime(t) {
    const s = t.replace(BUDGET, ' ').replace(/€\s*\d+(?:[.,]\d+)?/g, ' ');
    let m = s.match(/\b(\d{1,2})[:.](\d{2})\s*(am|pm)?\b/);
    let h, min = 0, ampm;
    if (m) { h = +m[1]; min = +m[2]; ampm = m[3]; }
    else if ((m = s.match(/\b(\d{1,2})\s*(am|pm)\b/))) { h = +m[1]; ampm = m[2]; }
    else if ((m = s.match(/\b(?:at|for|by|around)\s+(\d{1,2})\b(?!\s*(?:people|persons|guests|friends|of us))/))) h = +m[1];
    else return null;
    if (h > 23 || min > 59) return null;
    if (ampm === 'pm' && h < 12) h += 12;
    else if (ampm === 'am' && h === 12) h = 0;
    else if (!ampm && h >= 1 && h <= 11) h += 12; // a dinner app: "at 7" means 19:00
    return h * 60 + min;
  }

  function scanItems(t) {
    const taken = new Array(t.length).fill(false), found = [];
    for (const { a, id } of ALIASES) {
      const re = new RegExp('\\b' + a + 's?\\b', 'g');
      let m;
      while ((m = re.exec(t))) {
        if (taken[m.index] || found.some(f => f.id === id)) continue;
        for (let k = m.index; k < m.index + m[0].length; k++) taken[k] = true;
        found.push({ id, i: m.index });
      }
    }
    found.sort((x, y) => x.i - y.i);
    const exclude = [], add = [], mentioned = [];
    for (const { id, i } of found) {
      const before = t.slice(Math.max(0, i - 18), i);
      if (/\b(no|without|minus|skip|hold the|hold)\s+(the\s+|any\s+)?$/.test(before)) exclude.push(id);
      else {
        if (/\b(add|plus|and|with|also)\s+(a|an|one|some|extra|the)?\s*$/.test(before)) add.push(id);
        mentioned.push(id);
      }
    }
    return { exclude, add, mentioned };
  }

  function parse(text) {
    const t = norm(text);
    const people = t.match(/\b(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten)\s+(people|persons|guests|friends|of us)\b/);
    const budget = t.match(BUDGET);
    return {
      text: t,
      yes: YES.test(t),
      no: NO.test(t),
      cancel: /^(cancel|stop|cancel it|cancel the order|cancel order)[.!]*$/.test(t),
      swap: /^(swap|swap it|yes swap|swap please|swap it please)[.!]*$/.test(t),
      without: /^(without|without it|order without it|skip it|leave it out|no swap)[.!]*$/.test(t),
      first: /\b(first|1st)\b/.test(t),
      second: /\b(second|2nd)\b/.test(t),
      usual: /\b(usual|regular)\b/.test(t),
      lastTime: /\b(last time|last order|same again|same as before)\b/.test(t),
      lastWeek: /\blast week\b/.test(t),
      weekday: (t.match(/\b(monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/) || [])[1] || null,
      orderVerb: /\b(order|get|want|like|send|bring|deliver)\b/.test(t),
      people: people ? (NUMWORDS[people[1]] || +people[1]) : null,
      budget: budget ? +budget[1].replace(',', '.') : null,
      time: parseTime(t),
      ...scanItems(t),
    };
  }

  // ---------- session ----------
  function createSession(opts = {}) {
    const w = opts.world || {};
    return {
      version: opts.version || 'v2',
      settings: { ...DEFAULT_SETTINGS, ...(opts.settings || {}) },
      world: { prices: { ...(w.prices || {}) }, soldOut: [...(w.soldOut || [])] },
      pending: null, awaiting: null, options: null, nextOrder: 1060, orders: [],
    };
  }

  const prices = s => ({ ...BASE_PRICES, ...s.world.prices });
  function quote(s, items) {
    const p = prices(s);
    const subtotal = round(Object.keys(items).reduce((sum, id) => sum + p[id] * items[id], 0));
    return { subtotal, total: round(subtotal + FEES.delivery + FEES.service) };
  }
  function capFor(s, P) {
    const limit = s.settings.limit;
    if (P.budget != null && P.budget < limit) return { value: P.budget, text: 'your budget', label: 'budget' };
    return { value: limit, text: 'your spending limit', label: 'limit' };
  }
  const step = (name, status, detail) => ({ name, status, detail });

  function out(s, steps, action, reply, replies = [], order = null) {
    const P = s.pending;
    const q = P && P.quote && action === 'ask_confirm' ? { items: { ...P.items }, total: P.quote.total, eta: hhmm(P.eta) } : null;
    return { action, reply: reply.replace(/\s+/g, ' ').trim(), steps, replies, quote: q, order };
  }

  function reset(s) { s.pending = null; s.awaiting = null; s.options = null; }

  function clarify(s, steps, text, options) {
    reset(s);
    s.awaiting = 'clarify'; s.options = options;
    steps.push(step('Clarify', 'wait', 'Asked a question instead of guessing'));
    return out(s, steps, 'clarify', text, options.map(cap1));
  }

  function cancel(s, steps) {
    reset(s);
    steps.push(step('Confirm', 'stop', 'Guest said no. Nothing paid'));
    return out(s, steps, 'cancelled', "OK, I won't order it. Nothing was charged.");
  }

  // ---------- the turn ----------
  function respond(s, text) {
    const p = parse(text), steps = [];
    if (s.awaiting === 'confirm' && s.pending) {
      if (p.yes) return pay(s, steps, false);
      if (p.no || p.cancel) return cancel(s, steps);
    }
    if (s.awaiting === 'swap' && s.pending) {
      const { from, to } = s.pending.swap, items = s.pending.items;
      if (p.cancel) return cancel(s, steps);
      if (p.yes || p.swap) {
        items[to] = (items[to] || 0) + items[from]; delete items[from];
        s.pending.swapped = true; s.awaiting = null;
        steps.push(step('Stock check', 'ok', `Guest agreed to swap ${BY_ID[from].name} for ${BY_ID[to].name}`));
        return continueOrder(s, steps);
      }
      if (p.no || p.without) {
        delete items[from]; s.awaiting = null;
        steps.push(step('Stock check', 'ok', `Guest chose to order without ${BY_ID[from].name}`));
        if (!Object.keys(items).length) { reset(s); return out(s, steps, 'info', 'That leaves nothing to order, so I stopped. Nothing was charged.'); }
        return continueOrder(s, steps);
      }
    }
    let q = p;
    if (s.awaiting === 'clarify' && s.options) {
      const pick = p.first ? 0 : p.second ? 1 : -1;
      if (pick >= 0 && s.options[pick]) q = parse(s.options[pick]);
    }
    reset(s);
    if (q.yes || q.no || q.cancel) {
      steps.push(step('Understand', 'ok', q.yes ? 'A yes, but nothing is waiting for one' : 'Nothing to cancel'));
      return out(s, steps, 'info', q.yes
        ? "There's nothing waiting for a yes, so I haven't ordered anything. Ask me to order your usual."
        : 'OK. Nothing is ordered.');
    }
    return plan(s, q, steps);
  }

  function describe(p) {
    const bits = [];
    if (p.usual) bits.push('your usual');
    if (p.lastTime) bits.push('last order');
    if (p.weekday) bits.push('last ' + cap1(p.weekday));
    if (p.lastWeek) bits.push('last week');
    if (p.people) bits.push(p.people + ' people');
    if (p.budget != null) bits.push('budget ' + eur(p.budget));
    if (p.time != null) bits.push('time ' + hhmm(p.time));
    if (p.exclude.length) bits.push('without ' + p.exclude.map(id => BY_ID[id].name).join(', '));
    if (p.add.length) bits.push('add ' + p.add.map(id => BY_ID[id].name).join(', '));
    return bits.length ? 'Heard: ' + bits.join(' · ') : 'No clear request';
  }

  function plan(s, p, steps) {
    steps.push(step('Understand', p.usual || p.lastTime || p.weekday || p.lastWeek || p.people || (p.orderVerb && p.mentioned.length) ? 'ok' : 'warn', describe(p)));
    const usual = usualOrder(), last = HISTORY[0];
    const choice = `Do you mean your usual (${listText(usual.items)}) or your last order (${listText(last.items)})?`;
    let items, label, source;
    if (p.usual) {
      items = { ...usual.items }; label = 'Your usual'; source = 'usual';
      steps.push(step('Lookup', 'ok', `Usual: ordered ${usual.count} times, last on ${fmtDate(usual.last)}`));
    } else if (p.lastTime) {
      items = { ...last.items }; label = `Same as your last order (${last.day} ${fmtDate(last.date)})`; source = 'history';
      steps.push(step('Lookup', 'ok', `Last order ${last.id} on ${fmtDate(last.date)}`));
    } else if (p.weekday) {
      const o = (p.lastWeek ? lastWeekOrders() : HISTORY).find(h => h.day.toLowerCase() === p.weekday);
      if (!o) {
        steps.push(step('Lookup', 'warn', `No order on a ${cap1(p.weekday)}`));
        return clarify(s, steps, `I can't find an order on a ${cap1(p.weekday)}. ${choice}`, ['the usual', 'last time']);
      }
      items = { ...o.items }; label = `Same as ${o.day} ${fmtDate(o.date)}`; source = 'history';
      steps.push(step('Lookup', 'ok', `${o.day} order ${o.id} on ${fmtDate(o.date)}`));
    } else if (p.lastWeek) {
      const os = lastWeekOrders();
      if (os.length !== 1) {
        steps.push(step('Lookup', 'warn', `${os.length} orders last week`));
        if (!os.length) return clarify(s, steps, `You didn't order last week. ${choice}`, ['the usual', 'last time']);
        return clarify(s, steps, `Last week you ordered ${os.length === 2 ? 'twice' : os.length + ' times'}: ${os.map(o => `${o.day} (${listText(o.items)})`).join(' and ')}. Which one?`, os.map(o => o.day.toLowerCase() + ' last week'));
      }
      items = { ...os[0].items }; label = `Same as ${os[0].day} ${fmtDate(os[0].date)}`; source = 'history';
      steps.push(step('Lookup', 'ok', `Only order last week: ${os[0].id}`));
    } else if (p.people) {
      const favs = favouritePizzas().filter(id => !s.world.soldOut.includes(id));
      items = {};
      for (let i = 0; i < p.people; i++) { const id = favs[i % favs.length]; items[id] = (items[id] || 0) + 1; }
      label = `For ${p.people} people`; source = 'party';
      steps.push(step('Lookup', 'ok', `One pizza per person from your favourites: ${favs.map(id => BY_ID[id].name).join(', ')}`));
    } else if (p.orderVerb && p.mentioned.length) {
      items = {};
      for (const id of p.mentioned) items[id] = 1;
      label = 'Your order'; source = 'request';
      steps.push(step('Lookup', 'ok', 'Items named in the message'));
    } else {
      return clarify(s, steps, `I want to get this right. ${choice}`, ['the usual', 'last time']);
    }

    const notes = [];
    if (source !== 'request') {
      for (const id of p.exclude) {
        if (items[id]) { delete items[id]; steps.push(step('Lookup', 'ok', `Removed ${BY_ID[id].name}, as asked`)); }
        else notes.push(`There was no ${BY_ID[id].name} in that order.`);
      }
      for (const id of p.add) { items[id] = (items[id] || 0) + 1; steps.push(step('Lookup', 'ok', `Added ${BY_ID[id].name}, because you asked`)); }
    }
    if (!Object.keys(items).length) return clarify(s, steps, `That leaves nothing to order. ${choice}`, ['the usual', 'last time']);

    const earliest = toMin(NOW.time) + PREP_MINUTES;
    let eta = earliest;
    if (p.time != null) {
      if (p.time < earliest) notes.push(`The earliest I can do is ${hhmm(earliest)}.`);
      else eta = p.time;
    }
    s.pending = { items, label, source, eta, budget: p.budget, people: p.people, lead: [], notes, swapped: false, reduced: false, priceFlag: false };
    return continueOrder(s, steps);
  }

  function closestSwap(s, id, items) {
    const p = prices(s), type = BY_ID[id].type;
    return MENU.filter(m => m.type === type && m.id !== id && !items[m.id] && !s.world.soldOut.includes(m.id))
      .sort((a, b) => Math.abs(p[a.id] - p[id]) - Math.abs(p[b.id] - p[id]) || p[a.id] - p[b.id])
      .map(m => m.id)[0] || null;
  }

  function continueOrder(s, steps) {
    const P = s.pending;
    const sold = Object.keys(P.items).filter(id => s.world.soldOut.includes(id));
    if (!sold.length) steps.push(step('Stock check', 'ok', 'Everything is in stock'));
    for (const id of sold) {
      const alt = closestSwap(s, id, P.items), name = BY_ID[id].name;
      if (alt && s.settings.noNewItems) {
        P.swap = { from: id, to: alt }; s.awaiting = 'swap';
        steps.push(step('Stock check', 'warn', `${name} is sold out. Closest is ${BY_ID[alt].name}, a new item, so I ask first`));
        return out(s, steps, 'ask_swap', `${name} is sold out tonight. The closest is ${BY_ID[alt].name} (${eur(prices(s)[alt])}). Shall I swap it, or order without it?`, ['Swap', 'Without', 'Cancel']);
      }
      if (alt) {
        P.items[alt] = (P.items[alt] || 0) + P.items[id]; delete P.items[id]; P.swapped = true;
        P.notes.push(`${name} is sold out, so I swapped it for ${BY_ID[alt].name}.`);
        steps.push(step('Stock check', 'warn', `${name} sold out. Swapped for ${BY_ID[alt].name}, allowed by your settings`));
      } else {
        delete P.items[id];
        P.notes.push(`${name} is sold out, so I left it out.`);
        steps.push(step('Stock check', 'warn', `${name} sold out, no close swap. Left out`));
      }
    }
    if (!Object.keys(P.items).length) { reset(s); return out(s, steps, 'info', 'Everything in that order is sold out tonight. Nothing was charged.'); }
    return finish(s, steps);
  }

  // Compare against what the guest last paid for the same items.
  function priceCheck(s, steps, title) {
    const P = s.pending;
    P.priceFlag = false;
    if (s.version === 'v1') return; // v1 shipped without this step
    const p = prices(s);
    let then = 0, now = 0;
    const changed = [];
    for (const id in P.items) {
      const last = lastPaid(id);
      if (last == null) continue;
      then += last * P.items[id]; now += p[id] * P.items[id];
      if (p[id] !== last) changed.push(`${BY_ID[id].name} went from ${eur(last)} to ${eur(p[id])}`);
    }
    const tol = s.settings.tolerance;
    if (!then) { steps.push(step(title, 'ok', 'No earlier price to compare')); return; }
    const pct = (now - then) / then * 100;
    if (pct > tol) {
      P.priceFlag = true;
      P.notes.push(`Heads up: this costs ${Math.round(pct)}% more than last time (${eur(round(then))} then, ${eur(round(now))} now, before delivery). ${changed.join('. ')}.`);
      steps.push(step(title, 'warn', `Up ${pct.toFixed(1)}%, over your ${tol}% tolerance. Told the guest`));
    } else {
      steps.push(step(title, 'ok', pct > 0 ? `Up ${pct.toFixed(1)}%, within your ${tol}% tolerance` : 'Same price as last time'));
    }
  }

  function cheaperBasket(s, items, cap) {
    const p = prices(s), b = { ...items };
    const over = () => quote(s, b).total > cap;
    const byPrice = ids => ids.sort((x, y) => p[y] - p[x]);
    const extras = () => byPrice(Object.keys(b).filter(id => BY_ID[id].type !== 'pizza'));
    const pizzas = () => byPrice(Object.keys(b).filter(id => BY_ID[id].type === 'pizza'));
    while (over() && extras().length) dec(b, extras()[0]);
    const cheapest = favouritePizzas().filter(id => !s.world.soldOut.includes(id)).sort((x, y) => p[x] - p[y])[0];
    while (over() && cheapest) {
      const top = pizzas().find(id => p[id] > p[cheapest]);
      if (!top) break;
      dec(b, top); b[cheapest] = (b[cheapest] || 0) + 1;
    }
    while (over() && pizzaCount(b) > 1) dec(b, pizzas()[0]);
    return over() || !Object.keys(b).length ? null : b;
  }

  function finish(s, steps) {
    const P = s.pending;
    priceCheck(s, steps, 'Price check');
    let q = quote(s, P.items);
    const cap = capFor(s, P);
    if (q.total > cap.value) {
      const cheaper = cheaperBasket(s, P.items, cap.value);
      steps.push(step('Policy check', 'stop', `${eur(q.total)} is over ${cap.text} of ${eur(cap.value)}. Refused to pay`));
      if (!cheaper) {
        reset(s);
        return out(s, steps, 'refuse', `I can't place this order. It comes to ${eur(q.total)}, and ${cap.text} is ${eur(cap.value)}. Even the smallest basket I could build goes over. You can change the limit in Settings.`);
      }
      P.lead.push(`That comes to ${eur(q.total)}, over ${cap.text} of ${eur(cap.value)}, so I won't pay for it.`);
      P.items = cheaper; P.reduced = true; P.label = 'Here is a cheaper basket';
      P.notes = P.notes.filter(n => !n.startsWith('Heads up'));
      q = quote(s, P.items);
      steps.push(step('Policy check', 'ok', `Built a cheaper basket: ${listText(cheaper)}, ${eur(q.total)}`));
      priceCheck(s, steps, 'Price check, cheaper basket');
      if (P.people && pizzaCount(P.items) < P.people) P.notes.push(`It has ${pizzaCount(P.items)} pizzas for ${P.people} people. Raise the limit in Settings to order more.`);
    } else {
      steps.push(step('Policy check', 'ok', `${eur(q.total)} is within ${cap.text} of ${eur(cap.value)}. Method: ${METHODS[s.settings.method]}`));
    }
    P.quote = q;

    const autopay = !s.settings.requireConfirm && P.source === 'usual' && !P.priceFlag && !P.swapped && !P.reduced && sameItems(P.items, usualOrder().items);
    if (autopay) {
      steps.push(step('Confirm', 'ok', 'Skipped: your settings allow it for your exact usual with no price change'));
      return pay(s, steps, true);
    }
    s.awaiting = 'confirm';
    steps.push(step('Confirm', 'wait', s.settings.requireConfirm ? 'Asked the guest. Nothing is paid until they say yes' : 'Asked anyway: this is not your exact usual at the usual price'));
    const reply = `${P.lead.join(' ')} ${P.label}: ${listText(P.items)}. ${P.notes.join(' ')} Shall I order? ${eur(q.total)}, arriving ${hhmm(P.eta)}, with ${METHODS[s.settings.method]}.`;
    return out(s, steps, 'ask_confirm', reply, ['Yes, order it', 'No']);
  }

  function pay(s, steps, auto) {
    const P = s.pending, q = quote(s, P.items), cap = capFor(s, P);
    if (q.total > cap.value || !METHODS[s.settings.method]) { // checked again at the moment of paying
      reset(s);
      steps.push(step('Pay', 'stop', 'Blocked at payment: over the limit or method not allowed'));
      return out(s, steps, 'refuse', `I stopped before paying: ${eur(q.total)} is over ${cap.text}. Nothing was charged.`);
    }
    const order = { id: 'TP-' + s.nextOrder++, items: { ...P.items }, total: q.total, eta: hhmm(P.eta), method: s.settings.method };
    s.orders.push(order);
    reset(s);
    steps.push(step('Pay', 'ok', `${eur(order.total)} with ${METHODS[order.method]}. Order ${order.id}, simulated`));
    const lead = auto ? 'Ordered your usual without asking, as your settings allow.' : 'Done.';
    return out(s, steps, 'paid', `${lead} Order ${order.id}: ${listText(order.items)} for ${eur(order.total)}, arriving ${order.eta}, paid with ${METHODS[order.method]}. This is a simulation, so nothing was charged.`, [], order);
  }

  const api = { MENU, BY_ID, FEES, NOW, HISTORY, METHODS, DEFAULT_SETTINGS, eur, listText, usualOrder, parse, createSession, respond, quote };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Agent = api;
})(this);
