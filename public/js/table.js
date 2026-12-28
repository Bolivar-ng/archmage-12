/**
 * The playing table: a clock face whose golden hand points at the player to move.
 * Elements are kept between updates, so cards can travel instead of being redrawn.
 */
import { AVATARS, REACTIONS } from '../shared/room.js';
import { SUITS, leadSuit, suitCount } from '../shared/engine.js';
import { calm, h, svg, toast } from './dom.js';
import { cardEl, cardName, icon } from './art.js';
import { play as sound } from './sound.js';
import { t } from './i18n.js';

/** Opponents on the left, top and right, by number of opponents. */
const SPLIT = {
  1: [0, 1, 0], 2: [1, 0, 1], 3: [1, 1, 1], 4: [1, 2, 1], 5: [1, 3, 1], 6: [2, 2, 2],
  7: [2, 3, 2], 8: [3, 2, 3], 9: [3, 3, 3], 10: [4, 2, 4], 11: [4, 3, 4] };

const names = (list) => (list.length > 3
  ? t('more', { names: list.slice(0, 2).join(', '), n: list.length - 2 })
  : list.join(', '));

export class Table {
  /** `actions`: send(msg), scores(), menu(), askBot(seat), order(), fahh() */
  constructor(actions) {
    this.actions = actions;
    this.view = null;
    this.selected = null;
    this.sent = null;
    this.seatEls = [];
    this.played = new Map();
    this.handEls = new Map();
    this.angle = null;

    this.roundLabel = h('span', { class: 'round' });
    this.fahhBtn = h('button', { class: 'pill fahhbtn', onclick: () => actions.fahh() }, 'Fahh');
    this.scoreBtn = h('button', { class: 'pill', onclick: () => actions.scores() });
    this.menuBtn = h('button', { class: 'pill square', onclick: () => actions.menu() }, svg('svg', { viewBox: '0 0 24 24', class: 'icon' }, svg('path', { d: 'M3 5h18v2.6H3zM3 10.7h18v2.6H3zM3 16.4h18V19H3z' })));
    this.needle = h('div', { class: 'needle' });
    this.medal = h('button', { class: 'medal', onclick: () => actions.order() });
    this.dial = h('div', { class: 'dial' }, dialFace(), this.needle, this.medal);
    this.panel = h('div', { class: 'panel', hidden: true });
    this.banner = h('div', { class: 'banner', role: 'status', hidden: true });
    this.felt = h('div', { class: 'felt' }, this.dial, this.panel, this.banner);
    this.chip = h('span', { class: 'chip big' });
    this.myAvatar = h('span', { class: 'avatar' });
    this.status = h('div', { class: 'status', 'aria-live': 'polite' });
    this.action = h('div', { class: 'action' });
    this.reactBtn = h('button', { class: 'pill square react', 'aria-label': 'Emoji', onclick: () => this.toggleReactions() }, '😀');
    this.me = h('div', { class: 'me' }, this.myAvatar, this.chip, this.status, this.action, this.reactBtn);
    this.hand = h('div', { class: 'hand' });
    this.upright = h('div', { class: 'upright' });
    this.root = h('main', { class: 'table' },
      h('header', { class: 'bar' }, this.menuBtn, this.roundLabel, this.fahhBtn, this.scoreBtn),
      this.felt, this.me, this.hand, this.upright);

    this.hand.addEventListener('pointerdown', (e) => this.handDown(e));
    this.hand.addEventListener('pointermove', (e) => this.handMove(e));
    this.hand.addEventListener('pointerup', (e) => this.handUp(e));
    this.hand.addEventListener('pointercancel', () => { this.drag = null; });
    this.resizer = new ResizeObserver(() => { if (this.view) this.layout(); });
    this.resizer.observe(this.felt);
    this.resizer.observe(this.hand);
  }

  destroy() { this.resizer.disconnect(); }

  // ---------- update ----------

  update(v) {
    const prev = this.view;
    this.view = v;
    this.sent = null;
    const newRound = !prev || prev.round !== v.round || prev.seats.length !== v.seats.length;
    if (!v.hand.includes(this.selected)) this.selected = null;
    if (newRound) this.bidPick = null;

    this.roundLabel.textContent = t('roundOf', { r: v.round, n: v.settings.rounds });
    this.upright.textContent = t('upright');
    this.scoreBtn.textContent = t('scores');
    this.menuBtn.setAttribute('aria-label', t('menu'));
    this.updateSeats(v, prev);
    this.updateMedal(v);
    this.updateHand(v, newRound && !!prev);
    this.layout();
    this.updateTrick(v, prev);
    this.updatePanel(v);
    this.updateStatus(v);
    this.updateBanner(v, prev);
    this.updateSounds(v, prev, newRound);
  }

  updateSeats(v) {
    const n = v.seats.length;
    if (this.seatEls.length !== n || this.you !== v.you) {
      this.seatEls.forEach((s) => s?.el.remove());
      this.you = v.you;
      this.seatEls = v.seats.map((_, seat) => {
        if (seat === v.you) return null;
        const avatar = h('span', { class: 'avatar' });
        const chip = h('span', { class: 'chip' });
        const name = h('span', { class: 'name' });
        const el = h('div', { class: 'seat' }, h('div', { class: 'top' }, avatar, chip), name);
        this.felt.append(el);
        return { el, avatar, chip, name };
      });
    }
    v.seats.forEach((p, seat) => {
      const s = this.seatEls[seat] ?? { el: this.me, avatar: this.myAvatar, chip: this.chip };
      s.avatar.textContent = p.avatar;
      if (s.name) s.name.textContent = p.name;
      s.el.classList.toggle('active', this.isActing(v, seat));
      s.el.classList.toggle('winner', v.phase === 'trickEnd' && v.winner === seat);
      s.el.classList.toggle('away', p.human && !p.online && !p.bot);
      s.el.classList.toggle('isbot', p.bot);
      this.setChip(s.chip, v, p, seat);
      if (s.name) s.el.setAttribute('aria-label', `${p.name}, ${s.chip.textContent}`);
    });
  }

  isActing(v, seat) {
    if (v.phase === 'trump') return seat === v.dealer;
    if (v.phase === 'bidding') return seat === v.you && !v.seats[seat].ready;
    return v.phase === 'playing' && v.turn === seat;
  }

  setChip(el, v, p, seat) {
    let text;
    let state = '';
    if (v.phase === 'trump') text = '–';
    else if (v.phase === 'bidding') {
      const own = seat === v.you && v.myBid !== null;
      text = own ? `0/${v.myBid}` : p.ready ? '✓' : '…';
      state = p.ready ? 'ready' : 'wait';
    } else {
      text = `${p.tricks}/${p.bid}`;
      if (p.tricks === p.bid) state = 'exact';
      else if (p.tricks > p.bid) state = 'over';
    }
    if (el.textContent !== text && v.phase === 'reveal' && !calm()) {
      el.animate([{ transform: 'rotateX(90deg) scale(1.5)' }, { transform: 'rotateX(0) scale(1.35)', offset: 0.5 }, { transform: 'none' }], { duration: 700, easing: 'ease-out' });
    }
    el.textContent = text;
    el.className = `chip ${this.chip === el ? 'big ' : ''}${state}`;
  }

  updateMedal(v) {
    const key = `${v.phase === 'trump'}|${v.trumps}|${t('trump')}`;
    if (this.medalKey === key) return;
    this.medalKey = key;
    const icons = v.trumps.map((s) => h('span', { class: `suit c-${SUITS[s]}` }, icon(SUITS[s])));
    const none = v.phase === 'trump' ? '?' : '–';
    this.medal.classList.toggle('two', v.trumps.length > 1);
    const label = v.trumps.length ? `${t('trump')}: ${v.trumps.map((s) => t(SUITS[s])).join(' + ')}` : t('noTrump');
    this.medal.setAttribute('aria-label', label);
    this.medal.replaceChildren(h('div', { class: 'suits' }, icons.length ? icons : h('span', { class: 'suit none' }, none)),
      h('small', {}, v.trumps.length || v.phase === 'trump' ? t('trump') : t('noTrump')));
  }

  updateHand(v, deal) {
    const lead = v.phase === 'playing' && v.turn === v.you;
    for (const [card, el] of this.handEls) {
      if (!v.hand.includes(card)) {
        el.remove();
        this.handEls.delete(card);
      }
    }
    v.hand.forEach((card, i) => {
      let el = this.handEls.get(card);
      if (!el) {
        el = cardEl(card, { tag: 'button' });
        el.dataset.card = card;
        // Mouse and touch go through the hand itself; this is for the keyboard.
        el.addEventListener('click', (e) => { if (e.detail === 0) this.tap(card); });
        this.handEls.set(card, el);
        if (deal && !calm()) {
          el.animate([{ transform: 'translateY(-260px) scale(0.4)', opacity: 0 }, { transform: 'none', opacity: 1 }],
            { duration: 380, delay: i * 45, easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'backwards' });
        }
      }
      this.hand.append(el);
      el.classList.toggle('blocked', lead && !v.legal.includes(card));
    });
    this.markSelected();
  }

  updateTrick(v, prev) {
    const live = new Set(v.trick.map((p) => p.seat));
    for (const [seat, el] of this.played) {
      if (live.has(seat) && +el.dataset.card === v.trick.find((p) => p.seat === seat).card) continue;
      this.played.delete(seat);
      this.collect(el, prev?.winner);
    }
    const winner = v.phase === 'trickEnd' ? v.winner : null;
    for (const { seat, card } of v.trick) {
      let el = this.played.get(seat);
      if (!el) {
        el = cardEl(card, { mini: true });
        el.dataset.card = card;
        this.played.set(seat, el);
        this.felt.append(el);
        this.placeCard(el, seat);
        if (prev && prev.round === v.round && !calm()) this.flyIn(el, seat);
      }
      el.classList.toggle('best', seat === winner);
      el.classList.toggle('beaten', winner !== null && seat !== winner);
    }
  }

  flyIn(el, seat) {
    const p = this.spots[seat];
    const dx = p.sx - p.cx;
    const dy = seat === this.view.you ? 120 : p.sy - p.cy;
    el.animate([
      { transform: `translate(-50%,-50%) translate(${dx}px,${dy}px) scale(${seat === this.view.you ? 1.8 : 0.5})`, opacity: 0.3 },
      { transform: 'translate(-50%,-50%)', opacity: 1 },
    ], { duration: 320, easing: 'cubic-bezier(.2,.8,.3,1)' });
  }

  /** The trick flies to its winner, each card with a golden tail. */
  collect(el, winner) {
    const p = this.spots?.[winner];
    if (!p || calm()) {
      el.remove();
      return;
    }
    const x = parseFloat(el.style.left);
    const y = parseFloat(el.style.top);
    const dx = p.sx - x;
    const dy = (winner === this.view.you ? p.cy + 60 : p.sy) - y;
    const length = Math.hypot(dx, dy);
    const timing = { duration: 560, easing: 'cubic-bezier(.5,0,.8,.6)', fill: 'forwards' };
    if (length > 40) {
      const tail = h('i', { class: 'tail' });
      tail.style.left = el.style.left;
      tail.style.top = el.style.top;
      tail.style.width = `${Math.min(150, length * 0.7)}px`;
      const turn = `rotate(${Math.atan2(dy, dx)}rad)`;
      this.felt.append(tail);
      // Same list of functions in every step, otherwise the browser jumps instead of gliding.
      const at = (part, size) => `translate(${dx * part}px,${dy * part}px) ${turn} scaleX(${size}) translateX(-100%)`;
      tail.animate([
        { transform: at(0, 0.05), opacity: 0 },
        { transform: at(0.3, 0.7), opacity: 1, offset: 0.3 },
        { transform: at(0.75, 1), opacity: 1, offset: 0.75 },
        { transform: at(1, 0.4), opacity: 0 },
      ], timing).finished.catch(() => {}).then(() => tail.remove());
    }
    el.classList.remove('beaten');
    el.style.zIndex = 4;
    el.animate([
      { transform: 'translate(-50%,-50%)', opacity: 1 },
      { opacity: 1, offset: 0.8 },
      { transform: `translate(-50%,-50%) translate(${dx}px,${dy}px) scale(.3)`, opacity: 0 },
    ], timing).finished.catch(() => {}).then(() => el.remove());
    this.catchTrick(winner);
  }

  /** The winner's place lights up when the cards arrive. */
  catchTrick(winner) {
    if (this.catching) return;
    this.catching = true;
    const place = this.seatEls[winner]?.el ?? this.me;
    place.animate([
      { boxShadow: '0 0 0 0 #ffd76a00' },
      { boxShadow: '0 0 26px 9px #ffd76a', offset: 0.35 },
      { boxShadow: '0 0 0 0 #ffd76a00' },
    ], { duration: 700, delay: 430 }).finished.catch(() => {}).then(() => { this.catching = false; });
  }

  updatePanel(v) {
    const bidding = v.phase === 'bidding' && v.myBid === null;
    const choosing = v.phase === 'trump' && v.dealer === v.you;
    this.panel.hidden = !bidding && !choosing;
    this.felt.classList.toggle('asking', !this.panel.hidden);
    const key = `${bidding}|${choosing}|${v.round}|${v.trumps}|${t('bidQ')}`;
    if (this.panel.hidden || this.panelKey === key) {
      if (this.panel.hidden) this.panelKey = null;
      return;
    }
    this.panelKey = key;
    if (choosing) {
      this.panel.replaceChildren(h('h2', {}, t('chooseTrump')), h('div', { class: 'grid suits' },
        SUITS.slice(0, suitCount(v.seats.length)).map((s, i) => h('button', {
          class: `suitbtn c-${s}`, onclick: () => this.actions.send({ t: 'trump', suit: i }),
        }, icon(s), t(s)))));
      return;
    }
    const go = h('button', {
      class: 'primary', disabled: this.bidPick === null, onclick: () => {
        if (this.actions.send({ t: 'bid', n: this.bidPick })) {
          go.disabled = true;
          sound('bid');
        }
      },
    });
    const label = () => { go.textContent = this.bidPick === null ? t('bidPick') : t('bidGo', { n: this.bidPick }); };
    label();
    const grid = h('div', { class: 'grid' }, Array.from({ length: v.round + 1 }, (_, n) => h('button', {
      'aria-pressed': String(n === this.bidPick), onclick: (e) => {
        this.bidPick = n;
        for (const b of grid.children) b.setAttribute('aria-pressed', String(b === e.currentTarget));
        go.disabled = false;
        label();
      },
    }, String(n))));
    const trump = v.trumps.length
      ? h('p', { class: 'trumpline' }, t('trump'), v.trumps.map((s) => h('span', { class: `suit c-${SUITS[s]}` }, icon(SUITS[s]))), v.trumps.map((s) => t(SUITS[s])).join(' + '))
      : h('p', { class: 'trumpline' }, t('noTrump'));
    this.panel.replaceChildren(h('h2', {}, t('bidQ')), trump, grid, go);
  }

  updateStatus(v) {
    const { seats, you } = v;
    const nameOf = (i) => seats[i]?.name ?? '';
    const isHost = v.host === you;
    let text = '';
    let button = null;
    const waitFor = (list) => {
      const gone = list.find((i) => seats[i].human && !seats[i].online && !seats[i].bot);
      if (gone === undefined) return false;
      text = t('awayNow', { name: nameOf(gone) });
      if (isHost) button = h('button', { class: 'pill', onclick: () => this.actions.askBot(gone) }, t('botPlays'));
      return true;
    };

    if (seats[you].bot) {
      text = t('botIsYou');
      button = h('button', { class: 'primary', onclick: () => this.actions.send({ t: 'back' }) }, t('takeBack'));
    } else if (v.phase === 'trump') {
      if (v.dealer === you) text = t('yourTurn');
      else if (!waitFor([v.dealer])) text = t('waitTrump', { name: nameOf(v.dealer) });
    } else if (v.phase === 'bidding') {
      const open = seats.map((_, i) => i).filter((i) => !seats[i].ready && i !== you);
      if (v.myBid !== null && !waitFor(open)) text = t('waitBids', { names: names(open.map(nameOf)) });
      if (v.myBid === null) text = t('yourTurn');
    } else if (v.phase === 'reveal') {
      text = t('bidDone', { n: v.myBid });
    } else if (v.phase === 'playing') {
      if (v.turn === you) {
        text = t('yourTurn');
        if (this.selected !== null) {
          const card = this.selected;
          const legal = v.legal.includes(card);
          if (legal) button = h('button', { class: 'primary', disabled: this.sent !== null, onclick: () => this.playCard(card) }, t('play', { card: cardName(card) }));
          else text = t('follow', { suit: t(SUITS[leadSuit(v.trick)]) });
        }
      } else if (!waitFor([v.turn])) text = t('turnOf', { name: nameOf(v.turn) });
    } else if (v.phase === 'trickEnd') {
      text = v.winner === you ? t('youWin') : t('wins', { name: nameOf(v.winner) });
    } else if (v.phase === 'roundEnd') {
      text = isHost ? t('roundDone', { r: v.round }) : t('waitNext', { name: nameOf(v.host) });
      if (isHost) button = h('button', { class: 'primary', onclick: () => this.actions.send({ t: 'next' }) }, t('next', { r: v.round + 1 }));
    } else if (v.phase === 'gameOver') {
      text = isHost ? t('final') : t('waitAgain', { name: nameOf(v.host) });
      if (isHost) button = h('button', { class: 'primary', onclick: () => this.actions.send({ t: 'again' }) }, t('again'));
    }
    this.status.textContent = text;
    this.action.replaceChildren(...(button ? [button] : []));
    this.me.classList.toggle('acting', !!button);
  }

  updateBanner(v) {
    const show = v.phase === 'reveal';
    this.banner.hidden = !show;
    if (!show) return;
    const sum = v.seats.reduce((a, p) => a + p.bid, 0);
    const key = sum > v.round ? 'sumOver' : sum < v.round ? 'sumUnder' : 'sumEven';
    this.banner.textContent = t(key, { sum, n: v.round });
  }

  updateSounds(v, prev, newRound) {
    if (!prev) return;
    const mine = (x) => x && this.isActing(x, x.you) && x.phase !== 'bidding';
    if (newRound) sound('deal');
    if (v.phase === 'reveal' && prev.phase !== 'reveal') sound('reveal');
    if (v.trick.length > prev.trick.length) sound('card');
    if (v.phase === 'trickEnd' && prev.phase !== 'trickEnd' && v.winner === v.you) sound('trick');
    if (mine(v) && !mine(prev)) {
      sound('turn');
      navigator.vibrate?.(60);
    }
  }

  // ---------- geometry ----------

  layout() {
    const v = this.view;
    const W = this.felt.clientWidth;
    const H = this.felt.clientHeight;
    if (!W || !H) return;
    const n = v.seats.length;
    const [left, top] = SPLIT[n - 1];
    const wide = Math.min(W, 900);
    const few = n <= 5; // room for bigger cards and names
    this.felt.classList.toggle('few', few);
    const seatW = Math.max(58, Math.min(few ? 120 : 96, wide * (few ? 0.205 : 0.172)));
    const rows = Math.max(left, SPLIT[n - 1][2], few && top > 1 ? 4 : 3);
    const cardEm = Math.max(6.4, Math.min(15, wide / (few ? 29 : n <= 7 ? 36 : 46), (H - 30) / (rows * 6 + 4)));
    const cw = cardEm * 4;
    const ch = cardEm * 5.8;
    const seatH = this.seatEls.find(Boolean)?.el.offsetHeight ?? 52;
    this.felt.style.setProperty('--seat', `${seatW}px`);
    this.felt.style.setProperty('--em', `${cardEm}px`);
    this.spots = [];
    const sideTop = seatH + ch / 2 + 6;
    for (let k = 1; k < n; k++) {
      const seat = (v.you + k) % n;
      let spot;
      if (k <= left) {
        const y = H - (H / left) * (k - 0.5);
        spot = { sx: seatW / 2, sy: y, cx: seatW + cw / 2 + 3, cy: Math.max(y, sideTop) };
      } else if (k <= left + top) {
        // Keep the top row clear of the first cards on both sides.
        const room = ((W / 2 - seatW - cw * 1.5 - 8) * 2) / (top - 1);
        const gap = Math.max(seatW + 2, Math.min((W - 2 * seatW) / top, room));
        const x = W / 2 + gap * (k - left - (top + 1) / 2);
        spot = { sx: x, sy: seatH / 2 + 2, cx: x, cy: seatH + ch / 2 + 6 };
      } else {
        const right = n - 1 - left - top;
        const y = (H / right) * (k - left - top - 0.5);
        spot = { sx: W - seatW / 2, sy: y, cx: W - seatW - cw / 2 - 3, cy: Math.max(y, sideTop) };
      }
      this.spots[seat] = spot;
      const { el } = this.seatEls[seat];
      el.style.left = `${spot.sx}px`;
      el.style.top = `${spot.sy}px`;
    }
    this.spots[v.you] = { sx: W / 2, sy: H, cx: W / 2, cy: H - ch / 2 - 3 };
    for (const [seat, el] of this.played) this.placeCard(el, seat);

    const topEdge = seatH + ch + 10;
    const bottomEdge = H - ch - 8;
    const radius = Math.max(34, Math.min(W / 2 - seatW - cw - 8, (bottomEdge - topEdge) / 2));
    const cy = Math.max(topEdge + radius, (topEdge + bottomEdge) / 2);
    this.dial.style.width = this.dial.style.height = `${radius * 2}px`;
    this.dial.style.left = `${W / 2}px`;
    this.dial.style.top = `${cy}px`;
    this.dial.style.fontSize = `${radius / 5}px`;
    this.felt.style.setProperty('--panel-top', `${seatH + 6}px`);
    this.pointNeedle(W / 2, cy);
    this.layoutHand();
  }

  placeCard(el, seat) {
    el.style.left = `${this.spots[seat].cx}px`;
    el.style.top = `${this.spots[seat].cy}px`;
  }

  pointNeedle(x, y) {
    const v = this.view;
    const seat = v.phase === 'trump' ? v.dealer : v.phase === 'playing' ? v.turn : v.phase === 'trickEnd' ? v.winner : null;
    this.needle.classList.toggle('rest', seat === null);
    const spot = seat === null ? null : this.spots[seat];
    const target = spot ? (Math.atan2(spot.cy - y, spot.cx - x) * 180) / Math.PI + 90 : 0;
    // Always turn clockwise, like the game itself.
    if (this.angle === null) this.angle = target;
    else this.angle += (((target - this.angle) % 360) + 360) % 360;
    this.needle.style.transform = `rotate(${this.angle}deg)`;
  }

  layoutHand() {
    const cards = this.view.hand;
    const W = this.hand.clientWidth;
    const em = Math.max(14, Math.min(20, W / 24.5));
    this.hand.style.setProperty('--em', `${em}px`);
    const cw = em * 4;
    const step = cards.length > 1 ? Math.min(cw + 6, (W - cw) / (cards.length - 1)) : 0;
    const start = (W - (cw + step * (cards.length - 1))) / 2;
    this.step = step;
    this.start = start;
    this.cardW = cw;
    cards.forEach((card, i) => { this.handEls.get(card).style.left = `${start + i * step}px`; });
  }

  // ---------- hand: slide a thumb across, lift to choose, tap again to play ----------

  cardAt(e) {
    const cards = this.view.hand;
    if (!cards.length) return null;
    const x = e.clientX - this.hand.getBoundingClientRect().left - this.start;
    if (x < -20 || x > this.step * (cards.length - 1) + this.cardW + 20) return null;
    if (this.step > this.cardW && x % this.step > this.cardW) return null;
    return cards[Math.max(0, Math.min(cards.length - 1, Math.floor(x / (this.step || 1))))];
  }

  handDown(e) {
    if (e.button) return;
    const card = this.cardAt(e);
    if (card === null) return;
    this.drag = { from: card, was: this.selected, moved: false };
    this.hand.setPointerCapture(e.pointerId);
    this.select(card);
  }

  handMove(e) {
    if (!this.drag) return;
    const card = this.cardAt(e);
    if (card === null || card === this.selected) return;
    this.drag.moved = true;
    this.select(card);
  }

  handUp() {
    const { drag } = this;
    this.drag = null;
    if (drag && !drag.moved && drag.was === drag.from) this.tap(drag.from);
  }

  tap(card) {
    if (this.selected !== card) this.select(card);
    else if (this.view.legal.includes(card)) this.playCard(card);
    else this.select(null);
  }

  select(card) {
    this.selected = card;
    this.markSelected();
    if (this.view) this.updateStatus(this.view);
  }

  markSelected() {
    for (const [card, el] of this.handEls) el.classList.toggle('up', card === this.selected);
  }

  playCard(card) {
    if (this.sent !== null) return;
    if (this.actions.send({ t: 'play', card })) {
      this.sent = card;
      this.updateStatus(this.view);
    }
  }

  /** The server said no: allow another try. */
  refused(code) {
    this.sent = null;
    if (code === 'illegal' && this.view) {
      const lead = leadSuit(this.view.trick);
      if (lead >= 0) toast(t('follow', { suit: t(SUITS[lead]) }));
    }
  }

  // ---------- reactions ----------

  toggleReactions() {
    if (this.reactBar) {
      this.reactBar.remove();
      this.reactBar = null;
      return;
    }
    this.reactBar = h('div', { class: 'reactions' }, REACTIONS.map((e) => h('button', {
      onclick: () => {
        this.actions.send({ t: 'react', e });
        this.toggleReactions();
      },
    }, e)));
    this.me.append(this.reactBar);
  }

  react(seat, emoji) {
    const spot = this.spots?.[seat];
    if (!spot || !REACTIONS.includes(emoji)) return;
    const el = h('span', { class: 'emote' }, emoji);
    el.style.left = `${spot.sx}px`;
    el.style.top = `${Math.min(spot.sy, this.felt.clientHeight - 30)}px`;
    this.felt.append(el);
    setTimeout(() => el.remove(), 2200);
  }
}

/** Clock face with twelve marks, one per possible player. */
export function dialFace() {
  const marks = Array.from({ length: AVATARS.length * 5 }, (_, i) => svg('line', {
    x1: 50, x2: 50, y1: 3.5, y2: i % 5 ? 6 : 10, transform: `rotate(${i * 6} 50 50)`, class: i % 5 ? 'minute' : 'hour',
  }));
  return svg('svg', { viewBox: '0 0 100 100', class: 'face', 'aria-hidden': 'true' },
    svg('circle', { cx: 50, cy: 50, r: 48.8 }), svg('circle', { cx: 50, cy: 50, r: 34, class: 'inner' }), ...marks);
}
