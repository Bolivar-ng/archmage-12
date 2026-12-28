/** Screens: start, lobby, table. Dialogs: scores, menu, rules. */
import { AVATARS, FAHH_WAIT, cleanName } from '../shared/room.js';
import { awards } from '../shared/awards.js';
import { foolCard, mageCard, maxRounds, numberCard, RANK_LABELS, SUITS } from '../shared/engine.js';
import { h, store, toast, calm } from './dom.js';
import { LANGUAGES, lang, setLang, t } from './i18n.js';
import { OnlineSession, PracticeSession, createRoom } from './session.js';
import { Table, dialFace } from './table.js';
import { cardEl } from './art.js';
import { play as sound, playFahh, setSound, soundOn, unlockSound } from './sound.js';
import qrcode from './qrcode.js';

const app = document.getElementById('app');
const params = new URLSearchParams(location.search);
const DEMO = !!window.ARCHMAGE_DEMO; // the published preview has no server

const codeFrom = (text) => (/^[A-Z]{4}$/.test((text ?? '').trim().toUpperCase()) ? text.trim().toUpperCase() : null);

let session = null;
let table = null;
let view = null;
let inviteCode = DEMO ? null : codeFrom(params.get('t'));
let wakeLock = null;

const me = {
  name: store.get('name') ?? '',
  avatar: AVATARS.includes(store.get('avatar')) ? store.get('avatar') : AVATARS[Math.floor(Math.random() * AVATARS.length)],
};

setLang(store.get('lang') ?? (inviteCode && params.get('l')) ?? 'en'); // an invitation speaks the host's language
store.set('lang', lang());
document.addEventListener('pointerdown', unlockSound);
document.addEventListener('keydown', unlockSound);

// ---------- start ----------

function showStart(message) {
  stop();
  document.title = 'Archmage 12';
  const name = h('input', {
    id: 'name', value: me.name, maxlength: 12, autocomplete: 'off', autocapitalize: 'words', enterkeyhint: 'done', placeholder: t('yourName'), 'aria-label': t('yourName'),
  });
  const big = h('span', { class: 'chosen' }, me.avatar);
  const needle = h('div', { class: 'needle' });
  const seats = AVATARS.map((a, i) => {
    const angle = (i * 30 - 90) * (Math.PI / 180);
    const b = h('button', {
      class: 'hour-seat', 'aria-label': a, 'aria-pressed': String(a === me.avatar), onclick: () => {
        me.avatar = a;
        store.set('avatar', a);
        big.textContent = a;
        seats.forEach((s) => s.setAttribute('aria-pressed', String(s === b)));
        needle.style.transform = `rotate(${i * 30}deg)`;
      },
    }, a);
    b.style.left = `${50 + 42 * Math.cos(angle)}%`;
    b.style.top = `${50 + 42 * Math.sin(angle)}%`;
    return b;
  });
  needle.style.transform = `rotate(${AVATARS.indexOf(me.avatar) * 30}deg)`;

  const ready = () => {
    me.name = cleanName(name.value);
    if (!me.name) {
      toast(t('needName'));
      name.focus();
      return false;
    }
    store.set('name', me.name);
    return true;
  };
  const code = h('input', {
    class: 'code', maxlength: 4, autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', enterkeyhint: 'go', placeholder: 'ABCD', 'aria-label': t('code'),
  });
  const create = h('button', {
    class: 'primary', onclick: async () => {
      if (!ready()) return;
      create.disabled = true;
      try {
        enter(await createRoom());
      } catch (e) {
        toast(t(e.message === 'busy' ? 'busy' : 'offline'));
        create.disabled = false;
      }
    },
  }, t('create'));

  const actions = DEMO ? h('button', { class: 'primary', onclick: () => ready() && practice() }, t('practice')) : inviteCode
    ? [
      h('button', { class: 'primary', onclick: () => ready() && enter(inviteCode) }, t('joinTable', { code: inviteCode })),
      h('button', { class: 'link', onclick: () => { inviteCode = null; history.replaceState(null, '', location.pathname); showStart(); } }, t('otherTable')),
    ]
    : [
      create,
      h('form', {
        class: 'joinrow', onsubmit: (e) => {
          e.preventDefault();
          const c = codeFrom(code.value);
          if (!c) toast(t('needCode'));
          else if (ready()) enter(c);
        },
      }, code, h('button', {}, t('join'))),
    ];

  app.replaceChildren(h('main', { class: 'start' },
    h('div', { class: 'langs', role: 'group', 'aria-label': t('language') }, langButtons(() => {
      me.name = name.value;
      showStart();
    })),
    h('h1', {}, 'Archmage 12'),
    h('p', { class: 'tagline' }, t('tagline')),
    h('div', { class: 'dial startdial', role: 'group', 'aria-label': t('pickAvatar') }, dialFace(), needle, big, seats),
    h('div', { class: 'form' }, name, actions,
      h('div', { class: 'links' },
        !DEMO && h('button', { class: 'link', onclick: () => ready() && practice() }, t('practice')),
        h('button', { class: 'link', onclick: showRules }, t('rules'))))));
  if (message) toast(message);
}

function langButtons(after) {
  return Object.keys(LANGUAGES).map((code) => h('button', {
    class: 'langbtn', lang: code, 'aria-pressed': String(code === lang()), 'aria-label': { en: 'English', fr: 'Français', de: 'Deutsch' }[code], onclick: () => {
      setLang(code);
      store.set('lang', code);
      after();
    },
  }, code.toUpperCase()));
}

// ---------- session ----------

const events = {
  message(msg) {
    if (msg.t === 'state') show(msg);
    else if (msg.t === 'react') table?.react(msg.seat, msg.e);
    else if (msg.t === 'fahh') showFahh(msg.seat);
    else if (msg.t === 'fahhWait') fahhPause(msg.ms, view?.host !== view?.you);
    else if (msg.t === 'choose') showSeats(msg.seats);
    else if (msg.t === 'error') {
      if (['noRoom', 'full', 'started'].includes(msg.code)) {
        inviteCode = null;
        history.replaceState(null, '', location.pathname);
        showStart(t(msg.code));
      } else if (msg.code === 'name') showStart(t('needName'));
      else table?.refused(msg.code);
    }
  },
  link(up) {
    document.querySelector('.offline')?.remove();
    if (!up) document.body.append(h('div', { class: 'offline', role: 'alert' }, t('reconnecting')));
  },
  end(reason) {
    document.querySelector('.offline')?.remove();
    if (reason === 'replaced') {
      const code = view?.code;
      app.replaceChildren(h('main', { class: 'notice' }, h('p', {}, t('replaced')),
        h('button', { class: 'primary', onclick: () => enter(code ?? inviteCode) }, t('useHere'))));
      closeDialogs();
      stop();
    } else if (reason !== 'unavailable') {
      inviteCode = null;
      history.replaceState(null, '', location.pathname);
      showStart(reason === 'removed' ? t('removed') : undefined);
    }
  },
};

function enter(code) {
  stop();
  inviteCode = code;
  history.replaceState(null, '', `${location.pathname}?t=${code}`);
  store.set('last', code);
  app.replaceChildren(h('main', { class: 'notice' }, h('div', { class: 'dial spin' }, dialFace(), h('div', { class: 'needle' }))));
  session = new OnlineSession(code, me, events);
  keepAwake();
}

function practice() {
  stop();
  session = new PracticeSession(me, events);
}

function stop() {
  fahhReady = 0;
  fahhOwn = 0;
  session?.close();
  session = null;
  table?.destroy();
  table = null;
  view = null;
  wakeLock?.release().catch(() => {});
  wakeLock = null;
}

const send = (msg) => {
  const ok = session?.send(msg);
  if (!ok) toast(t('reconnecting'));
  return ok;
};

/** Keeps the screen on, so nobody's phone falls asleep between two turns. */
async function keepAwake() {
  if (!session || document.hidden || !navigator.wakeLock) return;
  try {
    wakeLock = await navigator.wakeLock.request('screen');
  } catch { /* low battery mode: fine without */ }
}
document.addEventListener('visibilitychange', keepAwake);

function show(v) {
  const prev = view;
  view = v;
  if (v.phase === 'lobby') {
    if (prev && prev.phase !== 'lobby') closeDialogs();
    table?.destroy();
    table = null;
    showLobby(v);
    return;
  }
  if (!table) {
    table = new Table({ send, scores: () => showScores(), menu: showMenu, askBot, order: showOrder, fahh });
    app.replaceChildren(table.root);
  }
  table.update(v);
  updateFahh();
  document.title = v.phase === 'playing' && v.turn === v.you ? `● ${t('yourTurn')}` : 'Archmage 12';

  const ended = ['roundEnd', 'gameOver'].includes(v.phase);
  if (ended && prev?.phase !== v.phase) {
    showScores();
    if (v.phase === 'gameOver') celebrate();
  } else if (prev?.phase === 'roundEnd' && !ended) closeDialogs();
  else document.querySelector('dialog.scores')?.refresh?.();
}

// ---------- lobby ----------

function inviteLink() {
  return `${location.origin}${location.pathname}?t=${view.code}&l=${lang()}`;
}

async function invite() {
  const data = { title: 'Archmage 12', text: t('shareText', { code: view.code }), url: inviteLink() };
  try {
    if (navigator.share) await navigator.share(data);
    else {
      await navigator.clipboard.writeText(data.url);
      toast(t('copied'));
    }
  } catch (e) {
    if (e.name !== 'AbortError') prompt(t('invite'), data.url);
  }
}

function qr(text) {
  const code = qrcode(0, 'M');
  code.addData(text);
  code.make();
  const n = code.getModuleCount();
  const canvas = h('canvas', { width: (n + 4) * 6, height: (n + 4) * 6, class: 'qr', role: 'img', 'aria-label': 'QR' });
  const c = canvas.getContext('2d');
  c.fillStyle = '#fff';
  c.fillRect(0, 0, canvas.width, canvas.height);
  c.fillStyle = '#0b1440';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (code.isDark(y, x)) c.fillRect((x + 2) * 6, (y + 2) * 6, 6, 6);
  return canvas;
}

/** 5 seconds per card and 25 seconds per round for bids and scores. */
function minutes({ players, rounds }) {
  return Math.max(5, Math.round(((players * rounds * (rounds + 1)) / 2 * 5 + rounds * 25) / 300) * 5);
}

function stepper(label, hint, value, min, max, change) {
  const b = (text, next) => h('button', { class: 'pill square', disabled: next < min || next > max || !change, 'aria-label': `${label} ${next}`, onclick: () => change(next) }, text);
  return h('div', { class: 'setting' }, h('div', {}, h('strong', {}, label), hint && h('small', {}, hint)),
    h('div', { class: 'stepper' }, b('−', value - 1), h('output', {}, String(value)), b('+', value + 1)));
}

function showLobby(v) {
  const host = v.host === v.you;
  const { players, rounds, doubleTrump, bots } = v.settings;
  const empty = players - v.seats.length;
  const set = (patch) => (host ? send({ t: 'settings', ...patch }) : null);
  const scroll = document.querySelector('.lobby')?.scrollTop ?? 0;
  const online = !session.practice;

  const root = h('main', { class: 'lobby' },
    h('header', { class: 'bar' },
      h('button', { class: 'pill square', 'aria-label': t('menu'), onclick: showMenu }, '☰'),
      h('span', { class: 'round' }, online ? t('lobby', { code: v.code }) : t('practice'))),
    online && h('section', { class: 'invite' },
      h('div', { class: 'bigcode' }, v.code),
      h('button', { class: 'primary', onclick: invite }, t('invite')),
      h('p', { class: 'hint' }, t('inviteAll')),
      h('details', { open: showLobby.qr, ontoggle: (e) => { showLobby.qr = e.target.open; } }, h('summary', {}, t('scan')), qr(inviteLink()))),
    h('section', {},
      h('h2', {}, `${t('atTable')} (${bots ? `${v.seats.length}/${players}` : v.seats.length})`),
      h('ul', { class: 'people' }, v.seats.map((p, i) => h('li', { class: p.online ? '' : 'away' },
        h('span', { class: 'avatar' }, p.avatar), h('span', { class: 'name' }, p.name),
        i === v.host && h('small', {}, t('host')), i === v.you && i !== v.host && h('small', {}, t('you')), !p.online && h('small', {}, t('away')),
        host && i !== v.you && h('button', { class: 'link', 'aria-label': `${t('remove')} ${p.name}`, onclick: () => send({ t: 'kick', seat: i }) }, '✕')))),
      h('p', { class: 'hint' }, !bots && v.seats.length < 2 ? t('alone') : bots && empty > 1 ? t('botsFill', { n: empty }) : bots && empty === 1 ? t('botFill1') : t('justUs'))),
    h('section', { class: 'settings' },
      online && h('label', { class: 'setting' }, h('div', {}, h('strong', {}, t('bots')), h('small', {}, t('botsHint'))),
        checkbox(!!bots, !host, (on) => set({ bots: on }))),
      bots && stepper(t('players'), null, players, Math.max(2, v.seats.length), 12, host && ((n) => set({ players: n }))),
      stepper(t('rounds'), t('roundsHint', { min: minutes(v.settings) }), rounds, 1, maxRounds(players), host && ((n) => set({ rounds: n }))),
      players >= 11 && h('label', { class: 'setting' }, h('div', {}, h('strong', {}, t('double')), h('small', {}, t('doubleHint'))),
        checkbox(doubleTrump, !host, (on) => set({ doubleTrump: on })))),
    h('footer', { class: 'go' }, host
      ? h('button', { class: 'primary', disabled: !bots && v.seats.length < 2, onclick: () => send({ t: 'start' }) }, t('start'))
      : h('p', {}, t('waitHost', { name: v.seats[v.host]?.name }))));
  app.replaceChildren(root);
  root.scrollTop = scroll;
}

function checkbox(checked, disabled, change) {
  const box = h('input', { type: 'checkbox', class: 'switch', role: 'switch', disabled, onchange: (e) => change(e.target.checked) });
  box.checked = checked;
  return box;
}

// ---------- returning to a running game ----------

function showSeats(seats) {
  app.replaceChildren(h('main', { class: 'lobby' },
    h('section', {}, h('h2', {}, t('chooseSeat')), h('p', { class: 'hint' }, t('chooseSeatHint')),
      h('ul', { class: 'people' }, seats.slice().sort((a, b) => a.bot - b.bot).map((p) => h('li', {}, h('button', { class: 'row', onclick: () => send({ t: 'claim', seat: p.seat }) },
        h('span', { class: 'avatar' }, p.avatar), h('span', { class: 'name' }, p.name), h('small', {}, t(p.bot ? 'bot' : 'away')))))),
      h('button', { class: 'link', onclick: () => { inviteCode = null; history.replaceState(null, '', location.pathname); showStart(); } }, t('homeBtn')))));
}

// ---------- dialogs ----------

function closeDialogs() {
  document.querySelectorAll('dialog').forEach((d) => d.close());
}

function dialog(className, title, ...content) {
  const foot = content.at(-1)?.classList?.contains('foot') ? content.pop() : null;
  closeDialogs();
  const d = h('dialog', { class: className, 'aria-label': title },
    h('button', { class: 'x', 'aria-label': t('close'), onclick: () => d.close() }, '✕'),
    h('h2', {}, title), h('div', { class: 'body' }, content), foot);
  d.addEventListener('close', () => d.remove());
  d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
  document.body.append(d);
  d.showModal();
  return d;
}

const signed = (n) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');
const number = (n) => (n < 0 ? `−${-n}` : String(n));

function ranking(v) {
  const order = v.seats.map((p, seat) => ({ ...p, seat })).sort((a, b) => b.score - a.score);
  order.forEach((p) => { p.rank = 1 + order.filter((q) => q.score > p.score).length; });
  return order;
}

function scoreTable(v) {
  const last = v.history[v.history.length - 1];
  return h('table', { class: 'ranking' },
    h('thead', {}, h('tr', {}, h('th', {}), h('th', { class: 'l' }, t('players')), h('th', {}, t('bidTricks')), h('th', {}, t('thisRound')), h('th', {}, t('total')))),
    h('tbody', {}, ranking(v).map((p) => {
      const r = last?.[p.seat];
      const lost = v.phase === 'gameOver' && p.rank > 1 && p.score === Math.min(...v.seats.map((q) => q.score));
      return h('tr', { class: `${p.seat === v.you ? 'mine' : ''}${lost ? ' lost' : ''}` },
        h('td', { class: 'rank' }, String(p.rank)),
        h('td', { class: 'l' }, h('span', { class: 'who' }, h('span', { class: 'emoji' }, p.avatar), h('span', { class: 'name' }, p.name))),
        h('td', {}, r ? `${r.tricks}/${r.bid}` : '–'),
        h('td', { class: r && r.delta > 0 ? 'good' : 'bad' }, r ? signed(r.delta) : '–'),
        h('td', { class: 'sum' }, number(p.score)));
    })));
}

function historyTable(v) {
  return h('div', { class: 'scroll', tabindex: 0 }, h('table', { class: 'history' },
    h('thead', {}, h('tr', {}, h('th', { class: 'l' }), v.history.map((_, i) => h('th', {}, String(i + 1))))),
    h('tbody', {}, ranking(v).map((p) => h('tr', { class: p.seat === v.you ? 'mine' : '' },
      h('th', { class: 'l' }, h('span', { class: 'who' }, h('span', { class: 'emoji' }, p.avatar), h('span', { class: 'name' }, p.name))),
      v.history.map((r) => h('td', { class: r[p.seat].delta > 0 ? 'good' : 'bad' }, signed(r[p.seat].delta))))))));
}

function winnerText(v) {
  const top = ranking(v).filter((p) => p.rank === 1);
  if (top.length > 1) {
    const list = top.map((p) => p.name);
    return t('winners', { names: list.length > 3 ? t('more', { names: list.slice(0, 2).join(', '), n: list.length - 2 }) : list.join(', ') });
  }
  return top[0].seat === v.you ? t('youWinGame') : t('winner', { name: top[0].name });
}

/** The three best on their steps, second place on the left as usual. */
function podium(v, order) {
  const step = (p) => h('div', { class: `step place${p.rank}` },
    h('span', { class: 'face3' }, p.avatar),
    h('strong', {}, p.name),
    p.rank === 1 && h('em', {}, t('alias', { name: t('seer') })),
    h('div', { class: 'block' }, h('b', {}, String(p.rank)), h('span', {}, number(p.score))));
  return h('div', { class: 'podium' }, [order[1], order[0], order[2]].filter(Boolean).map(step));
}

/** Nicknames below the podium; last place stands out in red. */
function nicknames(v) {
  const { king, dreamer, lion } = awards(v.history, v.seats.map((p) => p.score));
  const row = (seat, title, why, extra = '') => h('li', { class: extra },
    h('span', { class: 'emoji' }, v.seats[seat].avatar),
    h('div', {}, h('strong', {}, v.seats[seat].name), ' ', h('em', {}, t('alias', { name: title })), h('small', {}, why)));
  return h('ul', { class: 'nicknames' },
    king && row(king.seat, t('king'), t('kingWhy', { n: king.value, r: king.round })),
    dreamer && row(dreamer.seat, t('dreamer'), t('dreamerWhy', { n: dreamer.value })),
    lion.map((seat) => row(seat, t('lion'), t('lionWhy', { n: number(v.seats[seat].score) }), 'lion')));
}

function showScores() {
  const over = view.phase === 'gameOver';
  const between = view.phase === 'roundEnd';
  const title = over ? winnerText(view) : between ? t('roundDone', { r: view.round }) : t('scores');
  const holder = h('div', {});
  const finale = over ? [podium(view, ranking(view)), nicknames(view)] : [];
  let all = false;
  const tabs = h('div', { class: 'tabs' }, ['thisRound', 'allRounds'].map((key, i) => h('button', {
    'aria-pressed': String(i === 0), onclick: (e) => {
      all = i === 1;
      for (const b of tabs.children) b.setAttribute('aria-pressed', String(b === e.currentTarget));
      draw();
    },
  }, t(key))));
  const draw = () => holder.replaceChildren(all ? historyTable(view) : scoreTable(view));
  draw();
  const isHost = view.host === view.you;
  const hostName = view.seats[view.host]?.name;
  let next = null;
  if (between) next = isHost ? h('button', { class: 'primary', onclick: () => send({ t: 'next' }) }, t('next', { r: view.round + 1 })) : h('p', { class: 'hint' }, t('waitNext', { name: hostName }));
  if (over) next = isHost ? h('button', { class: 'primary', onclick: () => send({ t: 'again' }) }, t('again')) : h('p', { class: 'hint' }, t('waitAgain', { name: hostName }));
  const d = dialog(`scores${over ? ' over' : ''} withfahh`, title, ...finale, view.history.length ? tabs : h('p', { class: 'hint' }, t('noScores')), holder, ...(next ? [h('div', { class: 'foot' }, next)] : []));
  d.append(h('button', { class: 'pill fahhbtn', onclick: fahh }, 'Fahh'));
  updateFahh();
  d.refresh = draw;
}

function showRules() {
  dialog('rules', t('rules'), h('div', { class: 'samples' }, [4, 13 + 12, 4 * 13 + 8, 6 * 13 + 2, mageCard(0), foolCard(0)].map((c) => cardEl(c))),
    h('button', { onclick: showOrder }, t('order')),
    t('rulesText').map(([head, text]) => h('section', {}, h('h3', {}, head), h('p', {}, text))));
}

/** Which card beats which, with this round's trump when a game is running. */
function showOrder() {
  const [HEART, STAR, MOON] = [1, 4, 5];
  const mini = (card, extra) => {
    const el = cardEl(card, { mini: true });
    if (extra) el.classList.add(extra);
    return el;
  };
  const named = (suit, label, extra) => mini(numberCard(suit, RANK_LABELS.indexOf(label) + 1), extra);
  const row = (cards, title, text) => h('li', {}, h('div', { class: 'cards' }, cards), h('div', {}, h('strong', {}, title), h('small', {}, text)));
  const trumps = view?.trumps ?? [];
  const now = trumps.length ? t('orderNow', { suit: trumps.map((s) => t(SUITS[s])).join(' + ') }) : '';
  const shown = trumps.length ? trumps : [HEART];
  dialog('order', t('order'),
    h('p', {}, h('strong', {}, t('orderEqual')), ' ', t('orderEqualWhy')),
    h('ol', { class: 'ladder' },
      row([mini(mageCard(0))], t('mage'), t('orderMage')),
      row(shown.map((s) => named(s, '2')), t('trump'), [t('orderTrump'), now && ` ${now}`]),
      row([named(STAR, '5')], t('orderLed'), t('orderLedWhy')),
      row([named(MOON, 'A')], t('orderOther'), t('orderOtherWhy')),
      row([mini(foolCard(0))], t('fool'), t('orderFool'))),
    h('h3', {}, t('orderSame')),
    h('div', { class: 'cards run' }, Array.from({ length: 13 }, (_, i) => mini(numberCard(STAR, i + 1)))),
    h('p', { class: 'hint' }, t('orderSameWhy')),
    h('h3', {}, t('orderEx')),
    h('div', { class: 'cards example' }, named(STAR, '5', 'yes'), named(MOON, 'A', 'no'), named(STAR, '3', 'no')),
    h('p', { class: 'hint' }, t('orderEx1')),
    h('div', { class: 'cards example' }, named(STAR, '5', 'no'), named(MOON, 'A', 'no'), named(HEART, '2', 'yes')),
    h('p', { class: 'hint' }, t('orderEx2')));
}

function askBot(seat) {
  const { name } = view.seats[seat];
  const d = dialog('small', t('botPlays'), h('p', {}, t('botFor', { name })),
    h('button', { class: 'primary', onclick: () => { d.close(); send({ t: 'bot', seat }); } }, t('botPlays')),
    h('button', { class: 'link', onclick: () => d.close() }, t('cancel')));
}

function showMenu() {
  const playing = view.phase !== 'lobby';
  const redraw = () => {
    closeDialogs();
    show(view);
    showMenu();
  };
  const others = view.seats.map((p, seat) => ({ ...p, seat })).filter((p) => p.human && !p.bot && p.seat !== view.you);
  dialog('menu', t('menu'),
    h('div', { class: 'setting' }, h('strong', {}, t('language')), h('div', { class: 'langs' }, langButtons(redraw))),
    h('label', { class: 'setting' }, h('strong', {}, t('sound')), checkbox(soundOn(), false, (on) => { setSound(on); unlockSound(); })),
    !session.practice && view.host === view.you && h('label', { class: 'setting' }, h('div', {}, h('strong', {}, t('fahhAll')), h('small', {}, t('fahhAllHint', { s: FAHH_WAIT.guest / 1000 }))),
      checkbox(view.settings.fahhAll !== false, false, (on) => send({ t: 'fahhAll', on }))),
    h('button', { onclick: showOrder }, t('order')),
    h('button', { onclick: showRules }, t('rules')),
    playing && !session.practice && h('button', { onclick: invite }, t('invite')),
    playing && view.host === view.you && others.length > 0 && h('details', {}, h('summary', {}, t('botPlays')),
      h('ul', { class: 'people' }, others.map((p) => h('li', {}, h('button', { class: 'row', onclick: () => askBot(p.seat) },
        h('span', { class: 'avatar' }, p.avatar), h('span', { class: 'name' }, p.name), !p.online && h('small', {}, t('away'))))))),
    h('button', { class: 'danger', onclick: askLeave }, t(session.practice ? 'closeGame' : 'leave')));
}

function askLeave() {
  if (session.practice) {
    closeDialogs();
    session.send({ t: 'leave' });
    return;
  }
  dialog('small', t('leave'), h('p', {}, t(view.phase === 'lobby' ? 'leaveLobby' : 'leaveSure')),
    h('button', { class: 'danger', onclick: () => { closeDialogs(); send({ t: 'leave' }); } }, t('leave')),
    h('button', { class: 'link', onclick: closeDialogs }, t('stay')));
}

let fahhReady = 0; // when this phone may ask again
let fahhOwn = 0; // end of the player's own waiting time, shown as a countdown
let fahhTimer;

const fahh = () => { if (Date.now() >= fahhReady) send({ t: 'fahh' }); };

function fahhPause(ms, own = false) {
  if (own) fahhOwn = Date.now() + ms;
  fahhReady = Math.max(fahhReady, Date.now() + ms);
  updateFahh();
}

/** Shows the button to those who may use it, with the seconds left while they have to wait. */
function updateFahh() {
  clearTimeout(fahhTimer);
  if (!view) return;
  const left = fahhReady - Date.now();
  for (const b of document.querySelectorAll('.fahhbtn')) {
    b.hidden = view.host !== view.you && view.settings.fahhAll === false;
    b.disabled = left > 0;
    b.textContent = Date.now() < fahhOwn ? `${Math.ceil((fahhOwn - Date.now()) / 1000)} s` : 'Fahh';
  }
  if (left > 0) fahhTimer = setTimeout(updateFahh, Math.min(left, 250));
}

/** Huge letters over everything, for exactly as long as the sound lasts. */
function showFahh(seat) {
  if (seat === view?.you && seat !== view.host) fahhPause(FAHH_WAIT.guest, true);
  else fahhPause(FAHH_WAIT.table);
  const seconds = playFahh();
  document.querySelector('.fahh')?.remove();
  const line = (text, from) => h('div', {}, Array.from(text).map((c, i) => {
    const letter = h('span', {}, c);
    letter.style.animationDelay = `${(from + i) * seconds * 0.035}s`;
    return letter;
  }));
  const el = h('div', { class: 'fahh', role: 'status', 'aria-label': 'Fahhh!!!!' }, h('div', { class: 'word' }, line('FAHHH', 0), line('!!!!', 5), h('div', { class: 'by' }, view?.seats[seat]?.name ?? '')));
  el.style.setProperty('--time', `${seconds}s`);
  (document.querySelector('dialog[open]') ?? document.body).append(el);
  setTimeout(() => el.remove(), seconds * 1000);
}

function celebrate() {
  sound('win');
  if (calm()) return;
  const d = document.querySelector('dialog.scores');
  const box = h('div', { class: 'confetti', 'aria-hidden': 'true' });
  for (let i = 0; i < 70; i++) {
    const s = h('i', {});
    s.style.left = `${Math.random() * 100}%`;
    s.style.animationDelay = `${Math.random() * 1.8}s`;
    s.style.animationDuration = `${2.2 + Math.random() * 2}s`;
    s.style.background = ['#e9bd5c', '#fff3d1', '#5d86ff', '#e2475f', '#54c07a'][i % 5];
    box.append(s);
  }
  d?.append(box);
  setTimeout(() => box.remove(), 6500);
}

// ---------- go ----------

if (inviteCode && me.name && store.get('last') === inviteCode) enter(inviteCode); // reopened by accident: straight back
else showStart();
