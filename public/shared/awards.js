/**
 * Nicknames for the end of the game. Pure function of the scores.
 *   seer     best total score (everyone who shares first place)
 *   king     best score in a single round
 *   dreamer  most tricks announced but not won
 *   lion     last place (everyone who shares it), unless all are equal
 */
export function awards(history, scores) {
  const best = Math.max(...scores);
  const worst = Math.min(...scores);
  const seats = scores.map((_, seat) => seat);
  const seer = seats.filter((i) => scores[i] === best);
  const lion = worst < best ? seats.filter((i) => scores[i] === worst) : [];
  const named = new Set([...seer, ...lion]);

  /** Highest value; on a tie somebody without a nickname, then the better total. */
  const pick = (values) => {
    const top = Math.max(...values);
    const seat = seats.filter((i) => values[i] === top)
      .sort((a, b) => named.has(a) - named.has(b) || scores[b] - scores[a])[0];
    named.add(seat);
    return { seat, value: top };
  };

  const king = pick(seats.map((i) => Math.max(...history.map((round) => round[i].delta))));
  king.round = 1 + history.findIndex((round) => round[king.seat].delta === king.value);
  const dreamer = pick(seats.map((i) => history.reduce((sum, round) => sum + Math.max(0, round[i].bid - round[i].tricks), 0)));
  return { seer, king: king.value > 0 ? king : null, dreamer: dreamer.value > 0 ? dreamer : null, lion };
}
