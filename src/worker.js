/**
 * Cloudflare entry point.
 *   POST /api/rooms            creates a room, returns { code }
 *   GET  /api/rooms/:code/ws   WebSocket to that room
 *   everything else            static files from /public
 *
 * Each room is one Durable Object: one place that owns the truth of one table.
 */
import { DurableObject } from 'cloudflare:workers';
import { REACTIONS, Room } from '../public/shared/room.js';
import { cryptoInt } from '../public/shared/engine.js';

const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ'; // no I, L, O: they are easy to misread
const CODE_LENGTH = 4;
const KEEP_IDLE_MS = 24 * 60 * 60 * 1000;
const MAX_MESSAGE = 1024;
const MAX_SOCKETS = 40;
const FAHH_EVERY_MS = 2500;
const TOKEN = /^[\w-]{16,64}$/;

const json = (data, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      const origin = request.headers.get('Origin');
      if (origin && new URL(origin).host !== url.host) return json({ error: 'origin' }, 403);
    }
    if (url.pathname === '/api/rooms' && request.method === 'POST') {
      for (let i = 0; i < 8; i++) {
        const code = Array.from({ length: CODE_LENGTH }, () => ALPHABET[cryptoInt(ALPHABET.length)]).join('');
        if (await env.ROOMS.get(env.ROOMS.idFromName(code)).create(code)) return json({ code });
      }
      return json({ error: 'busy' }, 503);
    }
    const match = url.pathname.match(/^\/api\/rooms\/([A-Z]{4})\/ws$/);
    if (match) {
      if (request.headers.get('Upgrade') !== 'websocket') return json({ error: 'upgrade' }, 426);
      return env.ROOMS.get(env.ROOMS.idFromName(match[1])).fetch(request);
    }
    if (url.pathname.startsWith('/api/')) return json({ error: 'notFound' }, 404);
    return env.ASSETS.fetch(request);
  },
};

export class RoomObject extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.room = null;
    ctx.blockConcurrencyWhile(async () => {
      const state = await ctx.storage.get('room');
      if (state) this.room = new Room(state);
    });
    // Answered by the platform without waking the room.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  async create(code) {
    if (this.room) return false;
    this.room = new Room(Room.create(code));
    await this.save();
    return true;
  }

  async fetch() {
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    if (!this.room || this.ctx.getWebSockets().length > MAX_SOCKETS) {
      server.send(JSON.stringify({ t: 'error', code: this.room ? 'full' : 'noRoom' }));
      server.close(4004, 'unavailable');
    }
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws, raw) {
    if (!this.room) return;
    let msg;
    try {
      if (typeof raw !== 'string' || raw.length > MAX_MESSAGE) throw new Error('size');
      msg = JSON.parse(raw);
      if (!msg || typeof msg !== 'object') throw new Error('shape');
    } catch {
      this.send(ws, { t: 'error', code: 'invalid' });
      return;
    }
    const now = Date.now();
    let id = ws.deserializeAttachment()?.id;

    if (msg.t === 'join' || msg.t === 'claim') {
      if (typeof msg.token !== 'string' || !TOKEN.test(msg.token)) {
        this.send(ws, { t: 'error', code: 'invalid' });
        return;
      }
      id = msg.token;
      const error = msg.t === 'join'
        ? this.room.join(id, msg.name, msg.avatar, now)
        : this.room.claim(id, msg.seat, msg.name, msg.avatar, now);
      if (error === 'choose' || error === 'taken') {
        this.send(ws, { t: 'choose', seats: this.room.openSeats() });
        return;
      }
      if (error) {
        this.send(ws, { t: 'error', code: error });
        return;
      }
      // One screen per player: the newest connection wins.
      for (const other of this.ctx.getWebSockets()) {
        if (other !== ws && other.deserializeAttachment()?.id === id) {
          other.serializeAttachment({});
          other.close(4001, 'replaced');
        }
      }
      ws.serializeAttachment({ id });
      await this.publish();
      return;
    }

    if (msg.t === 'react') {
      const seat = this.room.seatOf(id);
      const last = ws.deserializeAttachment()?.reacted ?? 0;
      if (seat < 0 || !REACTIONS.includes(msg.e) || now - last < 700) return;
      ws.serializeAttachment({ id, reacted: now });
      for (const other of this.ctx.getWebSockets()) {
        if (other.deserializeAttachment()?.id) this.send(other, { t: 'react', seat, e: msg.e });
      }
      return;
    }

    if (msg.t === 'fahh') {
      // Only the host may do this, and not faster than the sound can play.
      const seat = this.room.seatOf(id);
      if (seat < 0 || seat !== this.room.hostSeat() || now - (this.fahhAt ?? 0) < FAHH_EVERY_MS) return;
      this.fahhAt = now;
      for (const other of this.ctx.getWebSockets()) {
        if (other.deserializeAttachment()?.id) this.send(other, { t: 'fahh' });
      }
      return;
    }

    const kicked = msg.t === 'kick' && Number.isInteger(msg.seat) ? this.room.state.seats[msg.seat]?.id : null;
    const error = this.room.handle(id, msg, now);
    if (error) {
      // Send the truth along, so a phone that was out of step corrects itself.
      this.send(ws, { t: 'error', code: error });
      const view = this.room.view(id);
      if (view) this.send(ws, view);
      return;
    }
    if (msg.t === 'leave') {
      ws.serializeAttachment({});
      ws.close(4000, 'left');
    }
    if (kicked) {
      for (const other of this.ctx.getWebSockets()) {
        if (other.deserializeAttachment()?.id === kicked) {
          other.serializeAttachment({});
          other.close(4003, 'removed');
        }
      }
    }
    await this.publish();
  }

  async webSocketClose(ws) { await this.gone(ws); }

  async webSocketError(ws) { await this.gone(ws); }

  async gone(ws) {
    const id = ws.deserializeAttachment()?.id;
    if (!id || !this.room) return;
    ws.serializeAttachment({});
    this.room.setOnline(id, false, Date.now());
    await this.publish();
  }

  async alarm() {
    if (!this.room) return;
    const now = Date.now();
    if (this.room.nextAt === null) {
      const idle = now - ((await this.ctx.storage.get('usedAt')) ?? 0);
      if (idle >= KEEP_IDLE_MS && this.ctx.getWebSockets().length === 0) {
        this.room = null;
        await this.ctx.storage.deleteAll();
        return;
      }
    }
    if (this.room.tick(now)) await this.publish();
    else await this.setAlarm();
  }

  /** Save first, then tell everyone: nobody ever sees a state that could be lost. */
  async publish() {
    await this.save();
    for (const ws of this.ctx.getWebSockets()) {
      const id = ws.deserializeAttachment()?.id;
      const view = id && this.room.view(id);
      if (view) this.send(ws, view);
    }
  }

  async save() {
    this.ctx.storage.put({ room: this.room.state, usedAt: Date.now() });
    await this.setAlarm();
  }

  async setAlarm() {
    await this.ctx.storage.setAlarm(this.room.nextAt ?? Date.now() + KEEP_IDLE_MS);
  }

  send(ws, data) {
    try {
      ws.send(JSON.stringify(data));
    } catch {
      // The socket is closing; its close event will update the seat.
    }
  }
}
