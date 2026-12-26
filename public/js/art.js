/** Original card art in the classic style: white cards, eight suits, Jack, Queen, King, Wizard and Fool. */
import { SUITS, isFool, isMage, rankLabel, rankOf, suitOf } from '../shared/engine.js';
import { h, svg } from './dom.js';
import { t } from './i18n.js';

const ray = (deg) => {
  const p = (r, d) => {
    const a = (d * Math.PI) / 180;
    return `${(12 + r * Math.cos(a)).toFixed(2)} ${(12 + r * Math.sin(a)).toFixed(2)}`;
  };
  return `M${p(7, deg - 13)}L${p(11.6, deg)}L${p(7, deg + 13)}z`;
};
const dot = (x, y, r) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0z`;

const SHAPES = {
  spade: 'M12 1.8C9 7 3 10 3 14.6a4.5 4.5 0 0 0 7.8 3C10.6 19.6 9.8 21 8.5 22.2h7c-1.3-1.2-2.1-2.6-2.3-4.6a4.5 4.5 0 0 0 7.8-3C21 10 15 7 12 1.8z',
  heart: 'M12 21.5C5 16 1.8 12.3 1.8 8.3A5.3 5.3 0 0 1 12 6a5.3 5.3 0 0 1 10.2 2.3C22.2 12.3 19 16 12 21.5z',
  diamond: 'M12 1.2 20.5 12 12 22.8 3.5 12z',
  club: 'M12 1.8a4.7 4.7 0 0 0-4 7.2 4.8 4.8 0 1 0 2.9 7.3c-.2 2.4-1 4.5-2.4 5.9h7c-1.4-1.4-2.2-3.5-2.4-5.9A4.8 4.8 0 1 0 16 9a4.7 4.7 0 0 0-4-7.2z',
  star: 'M12 1.3l3.1 7.2 7.8.7-5.9 5.2 1.8 7.6L12 18l-6.8 4 1.8-7.6L1.1 9.2l7.8-.7z',
  moon: 'M15.8 1.9A10.2 10.2 0 1 0 22.2 15 8.6 8.6 0 0 1 15.8 1.9z',
  sun: dot(12, 12, 5.2) + [0, 45, 90, 135, 180, 225, 270, 315].map(ray).join(''),
  crown: 'M1.8 6.2l5.2 4.5L12 2.8l5 7.9 5.2-4.5-2 11.3H3.8zM4 19h16v2.8H4z',
  mage: 'M.8 4h5l2.3 10.2L10.3 4h3.4l2.2 10.2L18.2 4h5L18.6 20.5h-5L12 13.8l-1.6 6.7h-5z',
  fool: `M12 4.5C6.5 1.5 1.5 6 2.3 12.6 4 10.4 6 10.4 6.8 12.3h10.4c.8-1.9 2.8-1.9 4.5.3C22.5 6 17.5 1.5 12 4.5zM6.9 13.8h10.2v3a5.1 5.4 0 0 1-10.2 0zM9 18q3 3.2 6 0-3 1.2-6 0z${dot(2.3, 14.6, 1.7)}${dot(21.7, 14.6, 1.7)}${dot(9.9, 16, 0.8)}${dot(14.1, 16, 0.8)}`,
};

export function icon(name) {
  return svg('svg', { viewBox: '0 0 24 24', class: 'icon', 'aria-hidden': 'true' },
    svg('path', { d: SHAPES[name], 'fill-rule': name === 'fool' ? 'evenodd' : 'nonzero' }));
}

/** Court figures on a 48 x 48 grid: [colour, path], drawn back to front with a thin outline. */
const GOLD = '#f2b632';
const RED = '#d3222a';
const SKIN = '#b87a4b';
const HAIR = '#3a2418';
const BLUE = '#2456b8';
const eyes = (y) => [HAIR, dot(19.5, y, 1.3) + dot(28.5, y, 1.3), 0];
const COURT = {
  // Young man with a feathered cap. Not a jester, because that is the Fool.
  J: [
    [BLUE, 'M11 47c1-7 6-10 13-10s12 3 13 10z'],
    [HAIR, 'M12 18h24v14c0 3-2 5-4 5H16c-2 0-4-2-4-5z'],
    [SKIN, 'M15 19h18v11c0 6-4 10-9 10s-9-4-9-10z'],
    [RED, 'M8 19c0-8 7-13 17-13 9 0 15 5 15 13-10-3-22-3-32 0z'],
    [GOLD, 'M31 12c1-7 6-10 13-10-1 7-5 12-11 13z'],
    eyes(26), [HAIR, 'M20 33.5q4 2.5 8 0-4 .8-8 0z', 0],
  ],
  Q: [
    [RED, 'M8 47c1-7 7-10 16-10s15 3 16 10z'],
    [HAIR, 'M9 40c-2-14 1-25 15-25s17 11 15 25c-4 2-8 1-9-2H18c-1 3-5 4-9 2z'],
    [SKIN, 'M15 23c5 0 8-2 10-4 2 2 5 4 8 4v7c0 6-4 10-9 10s-9-4-9-10z'],
    [GOLD, `M12 17 10 5l7 5 7-8 7 8 7-5-2 12c-8-2-16-2-24 0z`],
    [RED, dot(24, 11.5, 1.8), 0],
    eyes(28), [RED, 'M20.5 34q3.5-1.5 7 0-3.5 3-7 0z', 0],
  ],
  K: [
    [HAIR, 'M10 18h28v13c0 8-6 16-14 16S10 39 10 31z'],
    [SKIN, 'M14.5 18h19v9c0 4-3 6-9.5 6s-9.5-2-9.5-6z'],
    [HAIR, 'M15 32c3-3 6-3 9-1.5 3-1.5 6-1.5 9 1.5-3 2.5-6 2.5-9 1-3 1.5-6 1.5-9-1z'],
    [GOLD, 'M9 19 6 5l9 6 9-10 9 10 9-6-3 14c-10-2.5-20-2.5-30 0z'],
    [RED, `${dot(24, 12.5, 2.2)}${dot(14.5, 14.5, 1.4)}${dot(33.5, 14.5, 1.4)}`, 0],
    eyes(25.5), [RED, 'M21 36q3 1.8 6 0-3-1-6 0z', 0],
  ],
};

function figure(letter) {
  return svg('svg', { viewBox: '0 0 48 48', class: 'figure', 'aria-hidden': 'true' },
    ...COURT[letter].map(([fill, d, line = 1.2]) => svg('path', { d, fill, stroke: '#1b1310', 'stroke-width': line, 'stroke-linejoin': 'round' })));
}

export const kindOf = (card) => (isMage(card) ? 'mage' : isFool(card) ? 'fool' : SUITS[suitOf(card)]);

export function cardName(card) {
  const kind = kindOf(card);
  return rankOf(card) ? `${rankLabel(card)} ${t(kind)}` : t(kind);
}

/** Sized by font-size: a card is 4em wide and 5.8em high. */
export function cardEl(card, { mini = false, tag = 'div' } = {}) {
  const kind = kindOf(card);
  const label = rankLabel(card);
  const el = h(tag, { class: `card c-${kind}${mini ? ' mini' : ''}`, 'aria-label': cardName(card) });
  if (tag === 'div') el.setAttribute('role', 'img');
  if (mini) {
    el.append(h('b', {}, label), icon(kind));
    return el;
  }
  const corner = (extra) => h('span', { class: `corner${extra}` }, label && h('b', {}, label), icon(kind));
  el.append(corner(''), COURT[label] ? figure(label) : icon(kind), corner(' turned'));
  return el;
}
