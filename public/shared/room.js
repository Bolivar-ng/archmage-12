/**
 * One table: lobby, rounds, turns, bots and reconnection.
 *
 * The whole state is a plain JSON object (`room.state`), so the server can save it after
 * every change. Time comes in from outside: the owner calls `tick(now)` when `nextAt` is due.
 * There is no turn timer. Humans are always waited for.
 */
import {
  MAX_PLAYERS, MIN_PLAYERS, buildDeck, cryptoInt, isMage, isNumber, legalCards,
  maxRounds, scoreRound, shuffle, sortHand, suitCount, suitOf, winningIndex,
} from './engine.js';
import { botBid, botPlay, botTrump } from './bot.js';

/** One per seat, so everybody at a full table has their own. */
export const AVATARS = ['🦊', '🐼', '🦁', '🐸', '🦉', '🐙', '🦄', '🐯', '🐨', '🐵', '🐰', '🐻'];
export const REACTIONS = ['👏', '😂', '😱', '😭', '🔥', '🎉'];
const BOT_NAMES = ['Merlin', 'Circe', 'Nyx', 'Orion', 'Morgana', 'Zephyr', 'Lyra', 'Osiris', 'Vega', 'Altair', 'Selene', 'Atlas'];

export const DELAY = { trump: 1400, bid: 450, reveal: 3600, play: 900, trick: 2600 };

/** Waiting time between two Fahhs: for the whole table (the sound must end), and for one guest. */
export const FAHH_WAIT = { table: 2500, guest: 5000 };

const isInt = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;

export function cleanName(name) {
  if (typeof name !== 'string') return '';
  // Control and direction-override characters could break other players' screens.
  return Array.from(name.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, '').replace(/\s+/g, ' ').trim())
    .slice(0, 12).join('').trim();
}

export class Room {
  constructor(state, { randInt = cryptoInt, delay = DELAY } = {}) {
    this.state = state;
    this.randInt = randInt;
    this.delay = delay;
  }

  static create(code) {
    return {
      v: 1, code, phase: 'lobby', nextAt: null, host: null, seats: [],
      settings: { players: MIN_PLAYERS, rounds: 6, doubleTrump: false, fahhAll: true, bots: false },
    };
  }

  get nextAt() { return this.state.nextAt; }

  // ---------- people ----------

  seatOf(id) { return id ? this.state.seats.findIndex((p) => p.id === id) : -1; }

  /** The chosen host, or the first person online while the host is away. */
  hostSeat() {
    const { seats, host } = this.state;
    const chosen = this.seatOf(host);
    if (chosen >= 0 && seats[chosen].online) return chosen;
    const stand = seats.findIndex((p) => p.id && p.online);
    return stand >= 0 ? stand : chosen;
  }

  uniqueName(name, except = -1) {
    const taken = this.state.seats.filter((_, i) => i !== except).map((p) => p.name.toLowerCase());
    let result = name;
    for (let i = 2; taken.includes(result.toLowerCase()); i++) {
      result = `${Array.from(name).slice(0, 10).join('')} ${i}`;
    }
    return result;
  }

  freeAvatar(wanted, except = -1) {
    const taken = this.state.seats.filter((_, i) => i !== except).map((p) => p.avatar);
    if (AVATARS.includes(wanted) && !taken.includes(wanted)) return wanted;
    return AVATARS.find((a) => !taken.includes(a)) ?? AVATARS[0];
  }

  /** Returns null when seated, otherwise an error code. `choose` means: pick a seat to take over. */
  join(id, name, avatar, now) {
    const s = this.state;
    if (this.seatOf(id) >= 0) {
      this.setOnline(id, true, now);
      return null;
    }
    if (s.phase !== 'lobby') return this.openSeats().length ? 'choose' : 'started';
    if (s.seats.length >= MAX_PLAYERS) return 'full';
    const clean = cleanName(name);
    if (!clean) return 'name';
    s.seats.push({
      id, name: this.uniqueName(clean), avatar: this.freeAvatar(avatar), online: true, bot: false,
    });
    s.host ??= id;
    this.countPlayers();
    return null;
  }

  /** Seats a newcomer may take over: bots, and people who are not connected. */
  openSeats() {
    return this.state.seats
      .map((p, seat) => ({ seat, name: p.name, avatar: p.avatar, bot: p.bot && !p.id, online: p.online }))
      .filter((p) => p.bot || !p.online);
  }

  claim(id, seat, name, avatar, now) {
    const s = this.state;
    if (this.seatOf(id) >= 0) return null;
    if (s.phase === 'lobby') return this.join(id, name, avatar, now);
    if (!this.openSeats().some((p) => p.seat === seat)) return 'taken';
    const p = s.seats[seat];
    const clean = cleanName(name);
    if (!p.id && clean) {
      p.name = this.uniqueName(clean, seat);
      p.avatar = this.freeAvatar(avatar, seat);
    }
    if (s.host === p.id || !s.host) s.host = id;
    p.id = id;
    this.setOnline(id, true, now);
    return null;
  }

  setOnline(id, online, now) {
    const p = this.state.seats[this.seatOf(id)];
    if (!p) return;
    p.online = online;
    if (online) p.bot = false; // back at the table: you play your own cards again
    this.schedule(now);
  }

  anyoneOnline() { return this.state.seats.some((p) => p.id && p.online); }

  /** Without bots the table is exactly as big as the group. With bots it is at least that big. */
  countPlayers() {
    const { seats, settings } = this.state;
    const people = Math.max(MIN_PLAYERS, seats.length);
    this.setPlayers(settings.bots ? Math.max(people, settings.players) : people);
  }

  setPlayers(n) {
    const { settings } = this.state;
    settings.players = n;
    settings.rounds = Math.min(settings.rounds, maxRounds(n));
    if (n < 11) settings.doubleTrump = false;
  }

  // ---------- messages ----------

  /** Applies one player message. Returns null on success, otherwise an error code. */
  handle(id, msg, now) {
    const s = this.state;
    const seat = this.seatOf(id);
    if (seat < 0) return 'seat';
    const isHost = seat === this.hostSeat();
    switch (msg.t) {
      case 'bid': return this.bid(seat, msg.n, now);
      case 'play': return this.play(seat, msg.card, now);
      case 'trump': return this.chooseTrump(seat, msg.suit, now);
      case 'leave': return this.leave(seat, now);
      case 'settings': return isHost ? this.settings(msg) : 'host';
      case 'start': return isHost ? this.start(now) : 'host';
      case 'next': return isHost ? this.next(now) : 'host';
      case 'again': return isHost ? this.again() : 'host';
      case 'bot': {
        // The host may let a bot play for someone who had to go.
        if (!isHost) return 'host';
        const p = isInt(msg.seat, 0, s.seats.length - 1) && s.seats[msg.seat];
        if (s.phase === 'lobby' || !p || msg.seat === seat) return 'invalid';
        p.bot = true;
        this.schedule(now);
        return null;
      }
      case 'back':
        s.seats[seat].bot = false;
        return null;
      case 'fahhAll': // the host can silence the guests at any time
        if (!isHost) return 'host';
        s.settings.fahhAll = msg.on === true;
        return null;
      case 'kick':
        if (!isHost) return 'host';
        if (s.phase !== 'lobby' || !isInt(msg.seat, 0, s.seats.length - 1) || msg.seat === seat) return 'invalid';
        s.seats.splice(msg.seat, 1);
        this.countPlayers();
        return null;
      default: return 'invalid';
    }
  }

  /** Asks for a Fahh. Returns { seat } if it may sound, otherwise { wait } in ms or { error }. */
  fahh(id, now) {
    const s = this.state;
    const seat = this.seatOf(id);
    if (seat < 0) return { error: 'seat' };
    const isHost = seat === this.hostSeat();
    if (!isHost && s.settings.fahhAll === false) return { error: 'host' };
    const p = s.seats[seat];
    const wait = Math.max(
      (s.fahhAt ?? -Infinity) + FAHH_WAIT.table - now,
      isHost ? 0 : (p.fahhAt ?? -Infinity) + FAHH_WAIT.guest - now,
    );
    if (wait > 0) return { wait };
    s.fahhAt = now;
    p.fahhAt = now;
    return { seat };
  }

  settings(msg) {
    const s = this.state;
    if (s.phase !== 'lobby') return 'invalid';
    if (msg.bots !== undefined) {
      const on = msg.bots === true;
      if (on && !s.settings.bots) s.settings.players = Math.min(MAX_PLAYERS, Math.max(4, s.seats.length + 1));
      s.settings.bots = on;
      this.countPlayers();
    }
    if (msg.players !== undefined) {
      if (!s.settings.bots || !isInt(msg.players, Math.max(MIN_PLAYERS, s.seats.length), MAX_PLAYERS)) return 'invalid';
      this.setPlayers(msg.players);
    }
    if (msg.rounds !== undefined) {
      if (!isInt(msg.rounds, 1, maxRounds(s.settings.players))) return 'invalid';
      s.settings.rounds = msg.rounds;
    }
    if (msg.doubleTrump !== undefined) {
      s.settings.doubleTrump = msg.doubleTrump === true && s.settings.players >= 11;
    }
    return null;
  }

  leave(seat, now) {
    const s = this.state;
    const p = s.seats[seat];
    if (s.phase === 'lobby') {
      s.seats.splice(seat, 1);
      this.countPlayers();
    } else Object.assign(p, { id: null, online: false, bot: true });
    if (this.seatOf(s.host) < 0) s.host = s.seats.find((q) => q.id && q.online)?.id ?? s.seats.find((q) => q.id)?.id ?? null;
    this.schedule(now);
    return null;
  }

  // ---------- game flow ----------

  start(now) {
    const s = this.state;
    if (s.phase !== 'lobby') return 'invalid';
    if (s.seats.length < MIN_PLAYERS && !s.settings.bots) return 'alone';
    this.countPlayers();
    const names = shuffle(BOT_NAMES.slice(), this.randInt);
    while (s.seats.length < s.settings.players) {
      s.seats.push({
        id: null, name: this.uniqueName(names.pop()), avatar: this.freeAvatar(), online: false, bot: true,
      });
    }
    for (const p of s.seats) p.score = 0;
    s.history = [];
    s.round = 0;
    s.dealer = this.randInt(s.seats.length);
    this.deal(now);
    return null;
  }

  deal(now) {
    const s = this.state;
    const n = s.seats.length;
    s.round += 1;
    if (s.round > 1) s.dealer = (s.dealer + 1) % n;
    const deck = shuffle(buildDeck(n), this.randInt);
    for (const p of s.seats) {
      p.hand = sortHand(deck.splice(0, s.round));
      p.bid = null;
      p.tricks = 0;
    }
    s.stock = deck;
    s.trick = [];
    s.winner = null;
    s.trumps = [];
    s.flipped = s.stock.length ? s.stock.shift() : null; // the last round can use the whole deck
    s.leader = (s.dealer + 1) % n;
    s.turn = null;
    s.nextAt = null;
    if (s.flipped !== null && isMage(s.flipped)) s.phase = 'trump';
    else {
      if (s.flipped !== null && isNumber(s.flipped)) this.setTrump(suitOf(s.flipped));
      s.phase = 'bidding';
    }
    this.schedule(now);
  }

  setTrump(suit) {
    const s = this.state;
    s.trumps = [suit];
    if (!s.settings.doubleTrump) return;
    const second = s.stock.find((c) => isNumber(c) && suitOf(c) !== suit);
    if (second !== undefined) s.trumps.push(suitOf(second));
  }

  chooseTrump(seat, suit, now) {
    const s = this.state;
    if (s.phase !== 'trump' || seat !== s.dealer) return 'turn';
    if (!isInt(suit, 0, suitCount(s.seats.length) - 1)) return 'invalid';
    this.setTrump(suit);
    s.phase = 'bidding';
    s.nextAt = null;
    this.schedule(now);
    return null;
  }

  bid(seat, n, now) {
    const s = this.state;
    const p = s.seats[seat];
    if (s.phase !== 'bidding' || p.bid !== null) return 'turn';
    if (!isInt(n, 0, s.round)) return 'invalid';
    p.bid = n;
    if (s.seats.every((q) => q.bid !== null)) {
      s.phase = 'reveal';
      s.nextAt = now + this.delay.reveal;
    } else this.schedule(now);
    return null;
  }

  play(seat, card, now) {
    const s = this.state;
    if (s.phase !== 'playing' || seat !== s.turn) return 'turn';
    const p = s.seats[seat];
    if (!legalCards(p.hand, s.trick).includes(card)) return 'illegal';
    p.hand.splice(p.hand.indexOf(card), 1);
    s.trick.push({ seat, card });
    s.nextAt = null;
    if (s.trick.length === s.seats.length) {
      s.winner = s.trick[winningIndex(s.trick, s.trumps)].seat;
      s.seats[s.winner].tricks += 1;
      s.turn = null;
      s.phase = 'trickEnd';
      s.nextAt = now + this.delay.trick;
    } else {
      s.turn = (seat + 1) % s.seats.length;
      this.schedule(now);
    }
    return null;
  }

  endRound() {
    const s = this.state;
    s.history.push(s.seats.map((p) => {
      const delta = scoreRound(p.bid, p.tricks);
      p.score += delta;
      return { bid: p.bid, tricks: p.tricks, delta };
    }));
    s.phase = s.round >= s.settings.rounds ? 'gameOver' : 'roundEnd';
  }

  next(now) {
    if (this.state.phase !== 'roundEnd') return 'invalid';
    this.deal(now);
    return null;
  }

  /** Same people, new game. Empty and disconnected seats are cleared. */
  again() {
    const s = this.state;
    if (s.phase !== 'gameOver') return 'invalid';
    const seats = s.seats.filter((p) => p.id && p.online)
      .map(({ id, name, avatar }) => ({ id, name, avatar, online: true, bot: false }));
    const { settings, host, code } = s;
    this.state = { ...Room.create(code), settings, seats, host };
    if (this.seatOf(host) < 0) this.state.host = seats[0]?.id ?? null;
    this.countPlayers();
    return null;
  }

  // ---------- time ----------

  /** Plans the next automatic step, if one is due and none is planned. */
  schedule(now) {
    const s = this.state;
    if (s.nextAt !== null || !this.anyoneOnline()) return;
    const wait = {
      trump: s.seats[s.dealer]?.bot && this.delay.trump,
      bidding: s.seats.some((p) => p.bot && p.bid === null) && this.delay.bid,
      playing: s.seats[s.turn]?.bot && this.delay.play,
      reveal: this.delay.reveal,
      trickEnd: this.delay.trick,
    }[s.phase];
    if (wait || wait === 0) s.nextAt = now + wait;
  }

  /** Performs the planned step. Returns true if something changed. */
  tick(now) {
    const s = this.state;
    if (s.nextAt === null || now < s.nextAt) return false;
    s.nextAt = null;
    if (!this.anyoneOnline()) return false; // the table waits until somebody is back
    const n = s.seats.length;
    if (s.phase === 'trump' && s.seats[s.dealer].bot) {
      this.chooseTrump(s.dealer, botTrump(s.seats[s.dealer].hand, suitCount(n)), now);
    } else if (s.phase === 'bidding') {
      const seat = s.seats.findIndex((p) => p.bot && p.bid === null);
      if (seat >= 0) this.bid(seat, botBid(s.seats[seat].hand, s.trumps, n), now);
    } else if (s.phase === 'reveal') {
      s.phase = 'playing';
      s.turn = s.leader;
      this.schedule(now);
    } else if (s.phase === 'playing' && s.seats[s.turn].bot) {
      const p = s.seats[s.turn];
      const card = botPlay({ hand: p.hand, trick: s.trick, trumps: s.trumps, players: n, bid: p.bid, tricks: p.tricks });
      this.play(s.turn, card, now);
    } else if (s.phase === 'trickEnd') {
      s.trick = [];
      if (s.seats[0].hand.length === 0) this.endRound();
      else {
        s.phase = 'playing';
        s.turn = s.winner;
        this.schedule(now);
      }
      s.winner = null;
    }
    return true;
  }

  // ---------- what one player may see ----------

  /** Never contains other hands, the stock, private ids or unrevealed bids. */
  view(id) {
    const s = this.state;
    const you = this.seatOf(id);
    if (you < 0) return null;
    const open = !['trump', 'bidding'].includes(s.phase);
    const base = {
      t: 'state', code: s.code, phase: s.phase, you, host: this.hostSeat(), settings: s.settings,
    };
    if (s.phase === 'lobby') {
      return { ...base, seats: s.seats.map(({ name, avatar, online }) => ({ name, avatar, online })) };
    }
    const mine = s.seats[you];
    return {
      ...base,
      round: s.round,
      dealer: s.dealer,
      leader: s.leader,
      turn: s.turn,
      flipped: s.flipped,
      trumps: s.trumps,
      trick: s.trick,
      winner: s.winner,
      history: s.history,
      hand: mine.hand,
      legal: s.phase === 'playing' && s.turn === you ? legalCards(mine.hand, s.trick) : [],
      myBid: mine.bid,
      seats: s.seats.map((p) => ({
        name: p.name, avatar: p.avatar, online: p.online, human: !!p.id, bot: p.bot,
        ready: p.bid !== null, bid: open ? p.bid : null, tricks: p.tricks, score: p.score,
        cards: p.hand.length,
      })),
    };
  }
}
