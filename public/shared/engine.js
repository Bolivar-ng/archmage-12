/**
 * Archmage 12 – pure rules engine. No I/O, no timers, no DOM.
 * Runs unchanged on the server, in the browser (practice mode) and in tests.
 *
 * A card is one integer:
 *   0..103    number cards, suit * 13 + (rank - 1)
 *   104..111  Wizards, called "mage" in the code (always win)
 *   112..119  Fools (always lose)
 */
export const RANKS = 13;
export const SUITS = ['spade', 'heart', 'diamond', 'club', 'star', 'moon', 'sun', 'crown'];
export const MIN_PLAYERS = 2;
/** Longer hands would not fit on a phone. */
export const MAX_HAND = 12;
export const MAX_PLAYERS = 12;
const MAGE = 104;
const FOOL = 112;

export const isMage = (c) => c >= MAGE && c < FOOL;
export const isFool = (c) => c >= FOOL;
export const isNumber = (c) => c < MAGE;
export const suitOf = (c) => (isNumber(c) ? Math.floor(c / RANKS) : -1);
/** Strength within a suit: 1 (the 2) to 13 (the Ace). 0 for Wizards and Fools. */
export const rankOf = (c) => (isNumber(c) ? (c % RANKS) + 1 : 0);
/** What is printed on the cards of one suit, weakest first. The Ace is the highest. */
export const RANK_LABELS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
export const rankLabel = (c) => RANK_LABELS[rankOf(c) - 1] ?? '';
/** `rank` is the strength from 1 to 13, not the printed number. */
export const numberCard = (suit, rank) => suit * RANKS + rank - 1;
export const mageCard = (i) => MAGE + i;
export const foolCard = (i) => FOOL + i;

/** Number of suits (and also of Mages and of Fools) for a table size. */
export function suitCount(players) {
  if (players <= 6) return 4;
  if (players === 7) return 5;
  if (players <= 8) return 6;
  return players <= 10 ? 7 : 8;
}

export const deckSize = (players) => suitCount(players) * (RANKS + 2);
export const maxRounds = (players) => Math.min(MAX_HAND, Math.floor(deckSize(players) / players));

export function buildDeck(players) {
  const n = suitCount(players);
  const deck = [];
  for (let c = 0; c < n * RANKS; c++) deck.push(c);
  for (let i = 0; i < n; i++) deck.push(mageCard(i), foolCard(i));
  return deck;
}

/** Unbiased random integer in [0, n) from the platform's crypto source. */
export function cryptoInt(n) {
  const limit = Math.floor(0x100000000 / n) * n;
  const buf = new Uint32Array(1);
  do crypto.getRandomValues(buf); while (buf[0] >= limit);
  return buf[0] % n;
}

/** Fisher-Yates shuffle, in place. */
export function shuffle(cards, randInt = cryptoInt) {
  for (let i = cards.length - 1; i > 0; i--) {
    const j = randInt(i + 1);
    [cards[i], cards[j]] = [cards[j], cards[i]];
  }
  return cards;
}

/**
 * The suit that must be followed, or -1 if none.
 * Fools are skipped; a Mage before any number card lifts the obligation.
 */
export function leadSuit(trick) {
  for (const { card } of trick) {
    if (isMage(card)) return -1;
    if (isNumber(card)) return suitOf(card);
  }
  return -1;
}

/** Cards of `hand` that may be played on `trick`. Mages and Fools always may. */
export function legalCards(hand, trick) {
  const lead = leadSuit(trick);
  if (lead < 0 || !hand.some((c) => suitOf(c) === lead)) return hand.slice();
  return hand.filter((c) => !isNumber(c) || suitOf(c) === lead);
}

/** Index in `trick` of the winning play. `trumps` holds 0, 1 or 2 suits. */
export function winningIndex(trick, trumps) {
  const lead = leadSuit(trick);
  let best = 0;
  let bestValue = -1;
  for (let i = 0; i < trick.length; i++) {
    const { card } = trick[i];
    let value = 0; // Fools and off-suit cards: only win if first and nothing beats them
    if (isMage(card)) value = 1000;
    else if (trumps.includes(suitOf(card))) value = 100 + rankOf(card);
    else if (isNumber(card) && suitOf(card) === lead) value = rankOf(card);
    if (value > bestValue) {
      best = i;
      bestValue = value;
    }
  }
  return best;
}

/** +20 and +10 per trick when exact, otherwise -10 per trick of difference. */
export function scoreRound(bid, tricks) {
  return bid === tricks ? 20 + 10 * tricks : -10 * Math.abs(bid - tricks);
}

/** Suits together, then ascending; Fools first, Mages last. */
export function sortHand(hand) {
  const key = (c) => (isFool(c) ? c - 1000 : c);
  return hand.slice().sort((a, b) => key(a) - key(b));
}
