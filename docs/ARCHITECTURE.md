# Architecture

```
phone ── WebSocket ──┐
phone ── WebSocket ──┼── Worker (src/worker.js) ── Durable Object "RoomObject", one per table
phone ── WebSocket ──┘        │                          └── Room (public/shared/room.js)
                              └── static files (public/)         └── rules (public/shared/engine.js)
```

| File | Job |
|---|---|
| `public/shared/engine.js` | Pure rules: deck, legal cards, trick winner, score |
| `public/shared/bot.js` | Bot decisions, using only what a player could see |
| `public/shared/room.js` | Lobby, rounds, turns, reconnection, and what each player may see |
| `public/shared/awards.js` | Nicknames at the end of the game |
| `src/worker.js` | Room codes, WebSockets, saving, alarms |
| `public/js/session.js` | Online connection; practice mode runs `Room` in the browser |
| `public/js/table.js` | The playing table |
| `public/js/app.js` | Start, lobby and dialogs |

## Decisions

**The server decides everything.** A phone sends intentions such as `{ t: 'play', card: 42 }`. The room checks turn and rules, then sends every player their own view. A changed client cannot see or play anything it should not.

**Full state instead of changes.** Each update contains the whole view, a few kilobytes. A phone that missed messages is correct again after the next one, so there is no catch-up logic.

**Time comes from outside.** `Room` never starts a timer. It exposes `nextAt`, and the owner calls `tick()`. On the server this is a Durable Object alarm, which survives restarts. In tests, a full game takes milliseconds.

**No turn timer.** The table waits for people. If somebody really has to go, the host can let a bot play for them; they get their cards back as soon as they return.

**Reconnection.** Each browser keeps a random token, which identifies its seat. The page pings every 15 seconds and when it becomes visible again, because phones often drop connections silently. Tables are deleted after 24 hours without activity.

## Messages

From the phone: `join`, `claim`, `settings`, `start`, `trump`, `bid`, `play`, `next`, `again`, `bot`, `back`, `kick`, `leave`, `react`, `fahh`, `fahhAll` (host only).

From the server: `state` (your view), `choose` (seats you may take over), `react`, `fahh`, `fahhWait`, `error`.

## Known limits

- Whoever has the table link can take over an **offline** seat and then sees its cards. This lets people return from another phone without an account. It suits friends and family, not strangers.
- Phones must be held upright. The table is drawn for screens at least 360 pixels wide.

## Tests

`npm test` plays 125 complete games over all table sizes and checks after every step that no card is duplicated, no secret leaks and all scores add up. `npm run test:online` plays through real WebSockets with twelve connections that keep dropping; start `npm run dev` first.
