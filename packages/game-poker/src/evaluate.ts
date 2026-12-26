import { assertDistinctCards, rankValue, type Card } from './cards.js';

const CATEGORIES = [
  'high-card',
  'one-pair',
  'two-pair',
  'three-of-a-kind',
  'straight',
  'flush',
  'full-house',
  'four-of-a-kind',
  'straight-flush',
] as const;

export interface HandRank {
  readonly category: (typeof CATEGORIES)[number];
  readonly tiebreak: readonly number[];
}

export interface EvaluatedHand extends HandRank {
  readonly bestFive: readonly Card[];
}

/** Positive when left wins, negative when right wins, zero for a tie. */
export function compareHands(left: HandRank, right: HandRank): number {
  const category = CATEGORIES.indexOf(left.category) - CATEGORIES.indexOf(right.category);
  if (category !== 0) return category;

  for (let i = 0; i < Math.min(left.tiebreak.length, right.tiebreak.length); i++) {
    const diff = left.tiebreak[i]! - right.tiebreak[i]!;
    if (diff !== 0) return diff;
  }
  return left.tiebreak.length - right.tiebreak.length;
}

/** Returns the strongest five-card combination; equally ranked subsets keep input order. */
export function evaluateHoldemHand(cards: readonly Card[]): EvaluatedHand {
  if (cards.length < 5 || cards.length > 7) {
    throw new RangeError("Hold'em hand evaluation requires five to seven cards");
  }
  assertDistinctCards(cards);

  let best: EvaluatedHand | undefined;
  for (const five of fiveCardHands(cards)) {
    const rank = rankFive(five);
    if (!best || compareHands(rank, best) > 0) best = { ...rank, bestFive: five };
  }
  if (!best) throw new Error('No five-card hand found');
  return best;
}

function* fiveCardHands(cards: readonly Card[], hand: Card[] = [], start = 0): Generator<Card[]> {
  const needed = 5 - hand.length;
  if (needed === 0) {
    yield [...hand];
    return;
  }
  for (let i = start; i <= cards.length - needed; i++) {
    hand.push(cards[i]!);
    yield* fiveCardHands(cards, hand, i + 1);
    hand.pop();
  }
}

function rankFive(cards: readonly Card[]): HandRank {
  const counts = new Map<number, number>();
  for (const card of cards) {
    const value = rankValue(card);
    counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  const groups = [...counts].sort(([a, aCount], [b, bCount]) => bCount - aCount || b - a);
  const ranks = groups.map(([value]) => value);
  const topCount = groups[0]?.[1];
  const secondCount = groups[1]?.[1];
  const flush = cards.every((card) => card.suit === cards[0]?.suit);
  let straight: number | undefined;
  if (ranks.length === 5) {
    const high = ranks[0]!;
    if (high - ranks[4]! === 4) straight = high;
    else if (ranks.join(',') === '14,5,4,3,2') straight = 5;
  }

  if (straight && flush) return { category: 'straight-flush', tiebreak: [straight] };
  if (topCount === 4) return { category: 'four-of-a-kind', tiebreak: ranks };
  if (topCount === 3 && secondCount === 2) return { category: 'full-house', tiebreak: ranks };
  if (flush) return { category: 'flush', tiebreak: ranks };
  if (straight) return { category: 'straight', tiebreak: [straight] };
  if (topCount === 3) return { category: 'three-of-a-kind', tiebreak: ranks };
  if (topCount === 2 && secondCount === 2) return { category: 'two-pair', tiebreak: ranks };
  if (topCount === 2) return { category: 'one-pair', tiebreak: ranks };
  return { category: 'high-card', tiebreak: ranks };
}
