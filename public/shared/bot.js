/** Simple, honest bot: it only looks at its own hand and at the open table. */
import { deckSize, isFool, isMage, legalCards, rankOf, suitOf, winningIndex, SUITS } from './engine.js';

/** Rough chance that a card takes a trick at a table of `players`. */
function strength(card, trumps, players, cards) {
  if (isFool(card)) return 0;
  const inPlay = (cards * players) / deckSize(players); // share of the deck that was dealt
  const small = Math.max(0, (8 - players) / 6); // with few opponents, middle cards win too
  if (isMage(card)) return 0.95 - 0.3 * inPlay;
  const r = rankOf(card) / 13;
  if (trumps.includes(suitOf(card))) return Math.min(0.97, (0.1 + 0.4 * small + 0.75 * r ** 2) * (1 - 0.4 * inPlay));
  // The more players and the longer the round, the more likely someone beats or trumps it.
  return r ** Math.min(9, players + 1) * Math.min(0.8, (cards <= 2 ? 0.35 : 0.5) * (8 / players));
}

export function botBid(hand, trumps, players) {
  const sum = hand.reduce((s, c) => s + strength(c, trumps, players, hand.length), 0);
  return Math.min(hand.length, Math.round(sum));
}

export function botTrump(hand, suits) {
  let best = 0;
  let bestValue = -1;
  for (let s = 0; s < Math.min(suits, SUITS.length); s++) {
    const value = hand.filter((c) => suitOf(c) === s).reduce((v, c) => v + 5 + rankOf(c), 0);
    if (value > bestValue) [best, bestValue] = [s, value];
  }
  return best;
}

export function botPlay({ hand, trick, trumps, players, bid, tricks }) {
  const legal = legalCards(hand, trick);
  const power = (c) => strength(c, trumps, players, hand.length) + rankOf(c) / 1000;
  const byPower = legal.slice().sort((a, b) => power(a) - power(b));
  const wins = (c) => winningIndex([...trick, { card: c }], trumps) === trick.length;
  const winners = byPower.filter(wins);
  const losers = byPower.filter((c) => !wins(c));
  const isLast = trick.length === players - 1;

  if (tricks < bid) {
    if (winners.length) return isLast ? winners[0] : winners[winners.length - 1];
    return byPower[0];
  }
  // Target reached: throw the most dangerous card that still loses.
  if (losers.length) return losers[losers.length - 1];
  return byPower[0];
}
