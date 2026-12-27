import { evaluateHoldemHand, rankValue, type Card } from '@game-night/game-poker';

const NAMES: Record<number, [one: string, many: string]> = {
  2: ['Two', 'Twos'],
  3: ['Three', 'Threes'],
  4: ['Four', 'Fours'],
  5: ['Five', 'Fives'],
  6: ['Six', 'Sixes'],
  7: ['Seven', 'Sevens'],
  8: ['Eight', 'Eights'],
  9: ['Nine', 'Nines'],
  10: ['Ten', 'Tens'],
  11: ['Jack', 'Jacks'],
  12: ['Queen', 'Queens'],
  13: ['King', 'Kings'],
  14: ['Ace', 'Aces'],
};
const one = (value: number) => NAMES[value]?.[0] ?? String(value);
const many = (value: number) => NAMES[value]?.[1] ?? String(value);

/** A short, friendly description of the viewer's current best hand. */
export function handHint(hole: readonly Card[], board: readonly Card[]): string {
  const [first, second] = hole;
  if (!first || !second) return '';
  if (board.length < 3) {
    const [high, low] = [rankValue(first), rankValue(second)].sort((a, b) => b - a) as [
      number,
      number,
    ];
    if (high === low) return `Pocket ${many(high)}`;
    const short = (value: number) => 'TJQKA'[value - 10]?.replace('T', '10') ?? String(value);
    return `${short(high)}-${short(low)} ${first.suit === second.suit ? 'suited' : 'offsuit'}`;
  }
  const { category, tiebreak } = evaluateHoldemHand([...hole, ...board]);
  const [a = 0, b = 0] = tiebreak;
  switch (category) {
    case 'straight-flush':
      return a === 14 ? 'Royal flush' : `Straight flush, ${one(a)} high`;
    case 'four-of-a-kind':
      return `Four ${many(a)}`;
    case 'full-house':
      return `${many(a)} full of ${many(b)}`;
    case 'flush':
      return `Flush, ${one(a)} high`;
    case 'straight':
      return `Straight, ${one(a)} high`;
    case 'three-of-a-kind':
      return `Three ${many(a)}`;
    case 'two-pair':
      return `Two pair, ${many(a)} and ${many(b)}`;
    case 'one-pair':
      return `Pair of ${many(a)}`;
    default:
      return `${one(a)} high`;
  }
}
