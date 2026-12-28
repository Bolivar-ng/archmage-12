import test from 'node:test';
import assert from 'node:assert/strict';
import { Room, cleanName } from '../public/shared/room.js';
import { awards } from '../public/shared/awards.js';
import { deckSize, isMage, legalCards, maxRounds, scoreRound } from '../public/shared/engine.js';

/** Reproducible random numbers (mulberry32). */
function seeded(seed) {
  let a = seed;
  return (n) => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) % n;
  };
}

function table({ humans = 1, players = 8, rounds, doubleTrump = false, seed = 1 } = {}) {
  const rand = seeded(seed);
  const room = new Room(Room.create('TEST'), { randInt: rand });
  for (let i = 0; i < humans; i++) assert.equal(room.join(`human-${i}`, `P${i}`, null, 0), null);
  assert.equal(room.handle('human-0', { t: 'settings', bots: true, players }, 0), null);
  assert.equal(room.handle('human-0', { t: 'settings', rounds: rounds ?? maxRounds(players), doubleTrump }, 0), null);
  return { room, rand };
}

/** Plays until the game is over. Humans act at random but legally. */
function playOut({ room, rand }, onStep = () => {}) {
  let now = 0;
  assert.equal(room.handle('human-0', { t: 'start' }, now), null);
  for (let step = 0; step < 20000; step++) {
    const s = room.state;
    onStep(s);
    if (s.phase === 'gameOver') return s;
    if (s.nextAt !== null) {
      now = s.nextAt;
      assert.ok(room.tick(now));
    } else if (s.phase === 'roundEnd') {
      assert.equal(room.handle('human-0', { t: 'next' }, now), null);
    } else if (s.phase === 'trump') {
      assert.equal(room.handle(s.seats[s.dealer].id, { t: 'trump', suit: rand(4) }, now), null);
    } else if (s.phase === 'bidding') {
      const p = s.seats.find((q) => q.bid === null);
      assert.equal(room.handle(p.id, { t: 'bid', n: rand(s.round + 1) }, now), null);
    } else {
      const p = s.seats[s.turn];
      const legal = legalCards(p.hand, s.trick);
      assert.equal(room.handle(p.id, { t: 'play', card: legal[rand(legal.length)] }, now), null);
    }
  }
  throw new Error('game never ended');
}

test('complete games for every table size, all invariants hold', () => {
  for (let players = 2; players <= 12; players++) {
    for (let seed = 1; seed <= 25; seed++) {
      const humans = 1 + (seed % players);
      const t = table({ humans, players, seed: seed * 100 + players, doubleTrump: players > 10 && seed % 2 === 0 });
      const end = playOut(t, (s) => {
        if (s.phase === 'lobby') return;
        const cards = s.seats.flatMap((p) => p.hand).concat(s.trick.map((x) => x.card));
        assert.equal(new Set(cards).size, cards.length, 'no duplicate card');
        if (s.phase === 'roundEnd') assert.equal(s.seats.reduce((a, p) => a + p.tricks, 0), s.round);
        if (s.phase === 'bidding' && s.round * players === deckSize(players)) assert.deepEqual(s.trumps, []);
        assert.equal(new Set(s.trumps).size, s.trumps.length);
      });
      assert.equal(end.history.length, maxRounds(players));
      end.seats.forEach((p, i) => {
        const total = end.history.reduce((a, r) => a + scoreRound(r[i].bid, r[i].tricks), 0);
        assert.equal(p.score, total);
      });
    }
  }
});

test('state survives saving and loading at every step', () => {
  const t = table({ humans: 3, players: 12, rounds: 4, seed: 7 });
  playOut(t, () => { t.room.state = JSON.parse(JSON.stringify(t.room.state)); });
});

test('a view never leaks hands, stock, ids or hidden bids', () => {
  const t = table({ humans: 8, players: 8, rounds: 5, seed: 3 });
  playOut(t, (s) => {
    if (s.phase === 'lobby') return;
    const view = t.room.view('human-2');
    const text = JSON.stringify(view);
    assert.ok(!text.includes('human-'), 'no private ids');
    assert.ok(!('stock' in view));
    assert.deepEqual(view.hand, s.seats[2].hand);
    for (const p of view.seats) {
      assert.ok(!('hand' in p));
      if (s.phase === 'bidding') assert.equal(p.bid, null);
    }
  });
});

test('illegal moves are refused and change nothing', () => {
  const { room } = table({ humans: 8, players: 8, rounds: 3 });
  room.handle('human-0', { t: 'start' }, 0);
  if (room.state.phase === 'trump') room.handle(room.state.seats[room.state.dealer].id, { t: 'trump', suit: 0 }, 0);
  const before = JSON.stringify(room.state);
  const bad = [
    ['human-1', { t: 'bid', n: 2 }], ['human-1', { t: 'bid', n: -1 }], ['human-1', { t: 'bid', n: '1' }],
    ['human-1', { t: 'play', card: 5 }], ['human-1', { t: 'start' }], ['human-1', { t: 'bot', seat: 2 }],
    ['human-1', { t: 'settings', players: 12 }], ['human-0', { t: 'settings', players: 12 }],
    ['stranger', { t: 'bid', n: 0 }], ['human-1', { t: 'nonsense' }], ['human-1', {}],
    ['human-0', { t: 'bot', seat: 'constructor' }], ['human-0', { t: 'kick', seat: 1 }],
  ];
  for (const [id, msg] of bad) assert.ok(room.handle(id, msg, 0), JSON.stringify(msg));
  assert.equal(JSON.stringify(room.state), before);
});

test('no turn timer: the table waits for an absent player', () => {
  const { room } = table({ humans: 8, players: 8 });
  room.handle('human-0', { t: 'start' }, 0);
  room.setOnline('human-3', false, 0);
  assert.equal(room.nextAt, null);
  assert.equal(room.tick(1e12), false);
});

test('reconnecting gives the same hand back', () => {
  const { room } = table({ humans: 8, players: 8 });
  room.handle('human-0', { t: 'start' }, 0);
  const hand = room.view('human-3').hand;
  room.setOnline('human-3', false, 0);
  assert.equal(room.join('human-3', 'Other', null, 5), null);
  assert.deepEqual(room.view('human-3').hand, hand);
});

test('host can hand a seat to a bot, the owner gets it back by returning', () => {
  const { room } = table({ humans: 8, players: 8 });
  room.handle('human-0', { t: 'start' }, 0);
  room.setOnline('human-3', false, 0);
  assert.equal(room.handle('human-0', { t: 'bot', seat: 3 }, 0), null);
  assert.equal(room.state.seats[3].bot, true);
  room.join('human-3', '', null, 1);
  assert.equal(room.state.seats[3].bot, false);
});

test('a newcomer can take over a bot or an offline seat, never an occupied one', () => {
  const { room } = table({ humans: 2, players: 8 });
  room.handle('human-0', { t: 'start' }, 0);
  assert.equal(room.join('late', 'Late', null, 0), 'choose');
  assert.equal(room.claim('late', 1, 'Late', null, 0), 'taken');
  assert.equal(room.claim('late', 4, 'Late', null, 0), null);
  assert.equal(room.state.seats[4].name, 'Late');
  assert.equal(room.state.seats[4].bot, false);
});

test('host role passes on while the host is away and returns with them', () => {
  const { room } = table({ humans: 3 });
  room.setOnline('human-0', false, 0);
  assert.equal(room.hostSeat(), 1);
  room.setOnline('human-0', true, 0);
  assert.equal(room.hostSeat(), 0);
});

test('nothing happens while nobody is online, then the game goes on', () => {
  const { room } = table({ humans: 1 });
  room.handle('human-0', { t: 'start' }, 0);
  room.handle('human-0', { t: 'bid', n: 0 }, 0);
  room.setOnline('human-0', false, 0);
  for (let i = 1; i < 5; i++) room.tick(i * 1e6);
  assert.equal(room.nextAt, null);
  room.join('human-0', '', null, 1e7);
  assert.notEqual(room.nextAt, null);
});

test('leaving mid-game hands the seat to a bot; play again returns to the lobby', () => {
  const t = table({ humans: 4, rounds: 2 });
  playOut(t);
  t.room.handle('human-3', { t: 'leave' }, 0);
  assert.equal(t.room.handle('human-0', { t: 'again' }, 0), null);
  assert.equal(t.room.state.phase, 'lobby');
  assert.equal(t.room.state.seats.length, 3);
});

test('table grows when more people join, twelve is the limit', () => {
  const room = new Room(Room.create('TEST'));
  for (let i = 0; i < 12; i++) assert.equal(room.join(`h${i}`, 'Same', null, 0), null);
  assert.equal(room.state.settings.players, 12);
  assert.equal(new Set(room.state.seats.map((p) => p.name)).size, 12);
  assert.equal(new Set(room.state.seats.map((p) => p.avatar)).size, 12);
  assert.equal(room.join('h12', 'X', null, 0), 'full');
});

test('Fahh: guests wait longer, the host can switch the guests off', () => {
  const { room } = table({ humans: 3 });
  room.handle('human-0', { t: 'start' }, 0);
  assert.deepEqual(room.fahh('human-1', 1000), { seat: 1 });
  assert.deepEqual(room.fahh('human-0', 2000), { wait: 1500 }, 'never two sounds at once');
  assert.deepEqual(room.fahh('human-0', 3500), { seat: 0 });
  assert.deepEqual(room.fahh('human-1', 5900), { wait: 100 }, 'five seconds for a guest');
  assert.deepEqual(room.fahh('human-0', 6000), { seat: 0 }, 'short wait for the host');
  assert.deepEqual(room.fahh('human-2', 8500), { seat: 2 });
  assert.deepEqual(room.fahh('human-2', 11000), { wait: 2500 });
  assert.deepEqual(room.fahh('human-1', 11000), { seat: 1 });
  assert.equal(room.handle('human-1', { t: 'fahhAll', on: false }, 0), 'host');
  assert.equal(room.handle('human-0', { t: 'fahhAll', on: false }, 0), null);
  assert.deepEqual(room.fahh('human-2', 90000), { error: 'host' });
  assert.deepEqual(room.fahh('human-0', 90000), { seat: 0 });
  assert.deepEqual(room.fahh('stranger', 99000), { error: 'seat' });
  delete room.state.settings.fahhAll; // tables saved by an older version
  assert.deepEqual(room.fahh('human-2', 99000), { seat: 2 });
});

test('nicknames at the end of the game', () => {
  const r = (bid, tricks) => ({ bid, tricks, delta: scoreRound(bid, tricks) });
  const total = (history) => history[0].map((_, i) => history.reduce((s, round) => s + round[i].delta, 0));
  const game = [
    [r(1, 1), r(0, 0), r(1, 0), r(0, 0)],
    [r(1, 1), r(2, 2), r(2, 0), r(2, 0)],
    [r(1, 1), r(1, 3), r(2, 1), r(0, 2)],
  ];
  const a = awards(game, total(game)); // 90, 40, -40, -20
  assert.deepEqual(a.seer, [0]);
  assert.deepEqual(a.king, { seat: 1, value: 40, round: 2 });
  assert.deepEqual(a.dreamer, { seat: 2, value: 4 });
  assert.deepEqual(a.lion, [2]);
  const equal = [[r(0, 0), r(0, 0)]];
  assert.deepEqual(awards(equal, [20, 20]), { seer: [0, 1], king: { seat: 0, value: 20, round: 1 }, dreamer: null, lion: [] });
});

test('small groups play without bots', () => {
  const room = new Room(Room.create('TEST'));
  room.join('a', 'A', null, 0);
  assert.equal(room.handle('a', { t: 'start' }, 0), 'alone');
  assert.equal(room.handle('a', { t: 'settings', players: 5 }, 0), 'invalid', 'size follows the people');
  room.join('b', 'B', null, 0);
  assert.equal(room.handle('a', { t: 'settings', rounds: 12 }, 0), null);
  assert.equal(room.handle('a', { t: 'start' }, 0), null);
  assert.equal(room.state.seats.length, 2);
  assert.ok(room.state.seats.every((p) => !p.bot));
});

test('bots can be added and removed in the lobby', () => {
  const room = new Room(Room.create('TEST'));
  room.join('a', 'A', null, 0);
  room.handle('a', { t: 'settings', bots: true }, 0);
  assert.equal(room.state.settings.players, 4);
  room.handle('a', { t: 'settings', players: 12, doubleTrump: true }, 0);
  room.handle('a', { t: 'settings', bots: false }, 0);
  assert.equal(room.state.settings.players, 2);
  assert.equal(room.state.settings.doubleTrump, false);
  for (const id of ['b', 'c', 'd']) room.join(id, id, null, 0);
  assert.equal(room.state.settings.players, 4);
  room.handle('d', { t: 'leave' }, 0);
  assert.equal(room.state.settings.players, 3);
});

test('names are cleaned', () => {
  assert.equal(cleanName('  Ma\u202Erie\n  Jo '), 'Marie Jo');
  assert.equal(cleanName('x'.repeat(50)).length, 12);
  assert.equal(cleanName(5), '');
});

test('bots bid sensibly and hit their target often enough', () => {
  let exact = 0;
  let total = 0;
  let bids = 0;
  let tricks = 0;
  for (const players of (process.env.SIZE ? [+process.env.SIZE] : [2, 4, 6, 8, 10, 12])) {
    for (let seed = 1; seed <= 30; seed++) {
      const end = playOut(table({ players, seed }));
      for (const round of end.history) {
        round.slice(1).forEach((r) => {
          exact += r.bid === r.tricks;
          total += 1;
          bids += r.bid;
          tricks += r.tricks;
        });
      }
    }
  }
  const rate = exact / total;
  console.log(`bots: ${(rate * 100).toFixed(0)}% exact, ${bids} bid for ${tricks} tricks`);
  assert.ok(rate > 0.4);
});

test('a flipped Mage lets the dealer choose', () => {
  for (let seed = 1; seed < 500; seed++) {
    const { room } = table({ humans: 8, seed });
    room.handle('human-0', { t: 'start' }, 0);
    const s = room.state;
    if (!isMage(s.flipped ?? 0)) continue;
    assert.equal(s.phase, 'trump');
    const other = s.seats[(s.dealer + 1) % 8].id;
    assert.equal(room.handle(other, { t: 'trump', suit: 2 }, 0), 'turn');
    assert.equal(room.handle(s.seats[s.dealer].id, { t: 'trump', suit: 7 }, 0), 'invalid');
    assert.equal(room.handle(s.seats[s.dealer].id, { t: 'trump', suit: 2 }, 0), null);
    assert.deepEqual(s.trumps, [2]);
    return;
  }
  assert.fail('no Mage found');
});

test('every language has every text, with the same placeholders', async () => {
  const { LANGUAGES } = await import('../public/js/i18n.js');
  const slots = (text) => (String(text).match(/\{\w+\}/g) ?? []).sort().filter((x, i, a) => a.indexOf(x) === i);
  for (const [code, words] of Object.entries(LANGUAGES)) {
    assert.deepEqual(Object.keys(words).sort(), Object.keys(LANGUAGES.en).sort(), code);
    for (const key of Object.keys(words)) assert.deepEqual(slots(words[key]), slots(LANGUAGES.en[key]), `${code}.${key}`);
  }
});
