/**
 * Plays a complete game through real WebSockets, with phones that keep losing their connection.
 *   npm run dev                       (first terminal)
 *   npm run test:online               (second terminal)
 * Options: node test/online.js [url] [players] [rounds]
 */
import WebSocket from 'ws';

const url = process.argv[2] ?? 'http://localhost:8787';
const players = Number(process.argv[3] ?? 12);
const rounds = Number(process.argv[4] ?? 3);

const { code } = await (await fetch(`${url}/api/rooms`, { method: 'POST' })).json();
console.log(`room ${code}, ${players} players, ${rounds} rounds`);

let done;
const finished = new Promise((resolve) => { done = resolve; });
let messages = 0;
let drops = 0;
let last = Date.now();
const problems = [];
const pick = (list) => list[Math.floor(Math.random() * list.length)];

class Phone {
  constructor(i) {
    this.i = i;
    this.token = `test-token-${code}-${i}-${'x'.repeat(10)}`;
    this.connect();
  }

  connect() {
    this.ws = new WebSocket(`${url.replace('http', 'ws')}/api/rooms/${code}/ws`);
    this.ws.on('open', () => this.send({ t: 'join', token: this.token, name: `Player ${this.i}`, avatar: null }));
    this.ws.on('message', (data) => this.receive(JSON.parse(data)));
    this.ws.on('error', (e) => problems.push(String(e)));
  }

  send(msg) {
    messages += 1;
    if (this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }

  receive(v) {
    if (v.t === 'error') problems.push(`player ${this.i}: ${v.code}`);
    if (v.t !== 'state') return;
    last = Date.now();
    if (this.hand && v.round === this.round && v.hand.some((c) => !this.hand.includes(c))) problems.push('hand changed');
    if (v.phase === 'bidding' && v.seats.some((p) => p.bid !== null)) problems.push('bid leaked');
    Object.assign(this, { hand: v.hand, round: v.round });
    const key = `${v.phase}|${v.round}|${v.hand?.length}|${v.trick?.length}|${v.seats.length}|${v.seats.map((p) => p.ready)}`;
    if (key === this.acted) return;
    this.acted = key;
    if (v.phase === 'gameOver') {
      done(v);
      return;
    }
    setTimeout(() => {
      if (v.phase === 'trump' && v.dealer === v.you) this.send({ t: 'trump', suit: 1 });
      if (v.phase === 'bidding' && v.myBid === null && !this.bidding) {
        this.bidding = true;
        this.send({ t: 'bid', n: Math.floor(Math.random() * 3) % (v.round + 1) });
      }
      if (v.phase !== 'bidding') this.bidding = false;
      if (v.phase === 'playing' && v.turn === v.you) this.send({ t: 'play', card: pick(v.legal) });
      if (v.phase === 'roundEnd' && v.you === v.host) this.send({ t: 'next' });
    }, 10);
  }

  /** What a locked phone or a tunnel does. */
  drop() {
    drops += 1;
    this.ws.removeAllListeners();
    this.ws.on('error', () => {});
    this.ws.terminate();
    this.acted = null;
    this.bidding = false;
    setTimeout(() => this.connect(), 100 + Math.random() * 500);
  }
}

const phones = [];
for (let i = 0; i < players; i++) {
  phones.push(new Phone(i));
  await new Promise((r) => { setTimeout(r, 40); });
}
await new Promise((r) => { setTimeout(r, 500); });
phones[0].send({ t: 'settings', players, rounds });
phones[0].send({ t: 'start' });
const chaos = setInterval(() => pick(phones.slice(1)).drop(), 1500);
const watch = setInterval(() => {
  if (Date.now() - last > 15000) {
    problems.push('the game is stuck');
    done(null);
  }
}, 1000);
const end = await finished;
clearInterval(chaos);
clearInterval(watch);
phones.forEach((p) => p.ws.terminate());
console.log(`${messages} messages sent, ${drops} lost connections`);
if (end) console.log(end.seats.map((p) => `${p.name}: ${p.score}`).join(', '));
if (problems.length) {
  console.error('PROBLEMS', [...new Set(problems)]);
  process.exit(1);
}
console.log('OK');
process.exit(0);
