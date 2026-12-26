const RANK_VALUE = {
  '2': 2,
  '3': 3,
  '4': 4,
  '5': 5,
  '6': 6,
  '7': 7,
  '8': 8,
  '9': 9,
  T: 10,
  J: 11,
  Q: 12,
  K: 13,
  A: 14,
} as const;
const SUITS = ['s', 'h', 'd', 'c'] as const;

export interface Card {
  readonly rank: keyof typeof RANK_VALUE;
  readonly suit: (typeof SUITS)[number];
}

export const rankValue = (card: Card): number => RANK_VALUE[card.rank];

const isRank = (rank: string): rank is Card['rank'] =>
  typeof rank === 'string' && Object.hasOwn(RANK_VALUE, rank);

export function createHoldemDeck(): Card[] {
  return Object.keys(RANK_VALUE)
    .filter(isRank)
    .flatMap((rank) => SUITS.map((suit) => ({ rank, suit })));
}

export function assertDistinctCards(cards: readonly Card[]): void {
  const seen = new Set<string>();
  for (const { rank, suit } of cards) {
    if (!isRank(rank) || !SUITS.includes(suit)) {
      throw new RangeError('Invalid card rank or suit');
    }
    const key = `${rank}${suit}`;
    if (seen.has(key)) throw new RangeError('Duplicate card in poker hand');
    seen.add(key);
  }
}
