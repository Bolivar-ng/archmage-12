/**
 * Two ways to sit at a table, with the same interface:
 *   OnlineSession    talks to the server
 *   PracticeSession  runs the very same Room class inside this browser
 */
import { Room } from '../shared/room.js';
import { store } from './dom.js';

function token() {
  let value = store.get('token');
  if (!value) {
    value = Array.from(crypto.getRandomValues(new Uint8Array(20)), (b) => b.toString(16).padStart(2, '0')).join('');
    store.set('token', value);
  }
  return value;
}
const TOKEN = token();
const PING_EVERY = 15000;
const PONG_WITHIN = 6000;

export async function createRoom() {
  const response = await fetch('/api/rooms', { method: 'POST' });
  if (!response.ok) throw new Error('busy');
  return (await response.json()).code;
}

export class OnlineSession {
  /** `events`: message(data), link(isUp), end(reason) */
  constructor(code, me, events) {
    Object.assign(this, { code, me, events, tries: 0, over: false });
    this.wake = () => { if (!document.hidden) this.check(); };
    this.retry = () => { if (!this.isUp()) this.connect(); };
    document.addEventListener('visibilitychange', this.wake);
    window.addEventListener('online', this.retry);
    this.pinger = setInterval(() => this.check(), PING_EVERY);
    this.connect();
  }

  isUp() { return this.ws?.readyState === WebSocket.OPEN; }

  connect() {
    if (this.over) return;
    clearTimeout(this.timer);
    clearTimeout(this.pongTimer);
    if (this.ws) {
      this.ws.onclose = this.ws.onmessage = this.ws.onopen = null;
      this.ws.close();
    }
    const scheme = location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = new WebSocket(`${scheme}://${location.host}/api/rooms/${this.code}/ws`);
    this.ws = ws;
    // A phone changing networks can leave a connection hanging without an error.
    this.timer = setTimeout(() => { if (ws.readyState === WebSocket.CONNECTING) this.lost(); }, 8000);
    ws.onopen = () => {
      clearTimeout(this.timer);
      this.tries = 0;
      ws.send(JSON.stringify({ t: 'join', token: TOKEN, ...this.me }));
    };
    ws.onmessage = ({ data }) => {
      if (data === 'pong') {
        clearTimeout(this.pongTimer);
        return;
      }
      const msg = JSON.parse(data);
      if (msg.t === 'state') this.events.link(true);
      this.events.message(msg);
    };
    ws.onclose = ({ code }) => {
      const reason = { 4000: 'left', 4001: 'replaced', 4003: 'removed', 4004: 'unavailable' }[code];
      if (reason) {
        this.close();
        this.events.end(reason);
      } else this.lost();
    };
  }

  lost() {
    if (this.over) return;
    clearTimeout(this.timer);
    this.events.link(false);
    this.timer = setTimeout(() => this.connect(), Math.min(4000, 400 * 2 ** this.tries++));
  }

  /** Is the connection still alive? If there is no answer, build a new one. */
  check() {
    if (this.over) return;
    if (!this.isUp()) {
      if (this.ws?.readyState !== WebSocket.CONNECTING) this.connect();
      return;
    }
    clearTimeout(this.pongTimer);
    this.ws.send('ping');
    this.pongTimer = setTimeout(() => {
      this.events.link(false);
      this.connect();
    }, PONG_WITHIN);
  }

  send(msg) {
    if (!this.isUp()) return false;
    this.ws.send(JSON.stringify(msg.t === 'claim' ? { ...msg, token: TOKEN, ...this.me } : msg));
    return true;
  }

  close() {
    this.over = true;
    clearTimeout(this.timer);
    clearTimeout(this.pongTimer);
    clearInterval(this.pinger);
    document.removeEventListener('visibilitychange', this.wake);
    window.removeEventListener('online', this.retry);
    if (this.ws) {
      this.ws.onclose = this.ws.onmessage = null;
      this.ws.close();
    }
  }
}

export class PracticeSession {
  constructor(me, events) {
    this.events = events;
    this.practice = true;
    this.room = new Room(Room.create('SOLO'));
    this.room.join('me', me.name, me.avatar, Date.now());
    this.room.handle('me', { t: 'settings', bots: true, players: 6 }, Date.now());
    queueMicrotask(() => this.publish());
  }

  send(msg) {
    if (msg.t === 'react') {
      this.events.message({ t: 'react', seat: 0, e: msg.e });
      return true;
    }
    if (msg.t === 'fahh') {
      const { seat, wait } = this.room.fahh('me', Date.now());
      this.events.message(wait ? { t: 'fahhWait', ms: wait } : { t: 'fahh', seat });
      return true;
    }
    const error = this.room.handle('me', msg, Date.now());
    if (error) this.events.message({ t: 'error', code: error });
    if (msg.t === 'leave') {
      this.close();
      this.events.end('left');
    } else this.publish();
    return true;
  }

  publish() {
    clearTimeout(this.timer);
    if (this.over) return;
    this.events.message(JSON.parse(JSON.stringify(this.room.view('me'))));
    if (this.room.nextAt !== null) {
      this.timer = setTimeout(() => {
        this.room.tick(Math.max(Date.now(), this.room.nextAt));
        this.publish();
      }, Math.max(0, this.room.nextAt - Date.now()));
    }
  }

  close() {
    this.over = true;
    clearTimeout(this.timer);
  }
}
