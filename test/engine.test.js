import test from 'node:test';
import assert from 'node:assert/strict';
import {
  RANK_LABELS, buildDeck, deckSize, foolCard, leadSuit, legalCards, mageCard, maxRounds, numberCard,
  rankLabel, scoreRound, shuffle, winningIndex,
} from '../public/shared/engine.js';

const [SPADE, HEART, CLUB, MOON] = [0, 1, 3, 5];
const n = numberCard;
const M = mageCard;
const F = foolCard;
const trick = (...cards) => cards.map((card, seat) => ({ seat, card }));

test('deck size and number of rounds per table size', () => {
  const expected = { 2: [60, 12], 3: [60, 12], 4: [60, 12], 5: [60, 12], 6: [60, 10], 7: [75, 10], 8: [90, 11], 9: [105, 11], 10: [105, 10], 11: [120, 10], 12: [120, 10] };
  for (const [players, [size, rounds]] of Object.entries(expected)) {
    const deck = buildDeck(+players);
    assert.equal(deck.length, size);
    assert.equal(new Set(deck).size, size);
    assert.equal(deckSize(+players), size);
    assert.equal(maxRounds(+players), rounds);
  }
});

test('shuffle keeps every card', () => {
  const deck = buildDeck(12);
  assert.deepEqual(shuffle(deck.slice()).sort((a, b) => a - b), deck.slice().sort((a, b) => a - b));
});

test('lead suit skips Fools and is lifted by a Mage', () => {
  assert.equal(leadSuit(trick()), -1);
  assert.equal(leadSuit(trick(F(0), F(1))), -1);
  assert.equal(leadSuit(trick(F(0), n(CLUB, 4))), CLUB);
  assert.equal(leadSuit(trick(M(0), n(CLUB, 4))), -1);
  assert.equal(leadSuit(trick(F(0), M(0), n(CLUB, 4))), -1);
  assert.equal(leadSuit(trick(n(CLUB, 4), M(0))), CLUB);
});

test('you must follow suit, but Mages and Fools are always allowed', () => {
  const hand = [n(CLUB, 2), n(HEART, 9), M(0), F(0)];
  assert.deepEqual(legalCards(hand, trick(n(CLUB, 7))), [n(CLUB, 2), M(0), F(0)]);
  assert.deepEqual(legalCards(hand, trick(n(MOON, 7))), hand);
  assert.deepEqual(legalCards(hand, trick(M(1))), hand);
  assert.deepEqual(legalCards(hand, trick()), hand);
});

test('who wins the trick', () => {
  const win = (trumps, ...cards) => winningIndex(trick(...cards), trumps);
  assert.equal(win([], n(CLUB, 5), n(CLUB, 9), n(HEART, 13)), 1, 'highest of the lead suit');
  assert.equal(win([HEART], n(CLUB, 13), n(HEART, 1)), 1, 'trump beats lead suit');
  assert.equal(win([HEART], n(HEART, 13), M(0), M(1)), 1, 'first Mage wins');
  assert.equal(win([HEART], F(0), F(1), F(2)), 0, 'only Fools: the first wins');
  assert.equal(win([], F(0), n(SPADE, 1), n(HEART, 13)), 1, 'Fool never beats a number');
  assert.equal(win([HEART, MOON], n(HEART, 4), n(MOON, 9), n(CLUB, 13)), 1, 'two trumps: higher number');
  assert.equal(win([HEART, MOON], n(CLUB, 2), n(MOON, 9), n(HEART, 9)), 1, 'two trumps, same number: first played');
});

test('the Ace is the highest card of its suit, the 2 the lowest', () => {
  const card = (suit, label) => n(suit, RANK_LABELS.indexOf(label) + 1);
  const win = (trumps, ...cards) => winningIndex(trick(...cards), trumps);
  assert.equal(rankLabel(card(CLUB, 'A')), 'A');
  for (const label of ['2', '10', 'J', 'Q', 'K']) {
    assert.equal(win([], card(CLUB, label), card(CLUB, 'A')), 1, `A beats ${label}`);
    assert.equal(win([CLUB], card(CLUB, 'A'), card(CLUB, label)), 0, `trump A beats ${label}`);
  }
  assert.equal(win([HEART], card(CLUB, 'A'), card(HEART, '2')), 1, 'small trump beats an Ace');
  assert.equal(win([HEART], card(HEART, 'A'), M(0)), 1, 'Wizard beats the trump Ace');
  assert.equal(win([], card(CLUB, '2'), card(HEART, 'A')), 0, 'Ace of another suit loses');
});

test('scores', () => {
  assert.equal(scoreRound(0, 0), 20);
  assert.equal(scoreRound(3, 3), 50);
  assert.equal(scoreRound(3, 1), -20);
  assert.equal(scoreRound(0, 4), -40);
});
