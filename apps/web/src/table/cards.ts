export type Suit = 's' | 'h' | 'd' | 'c';
export interface Card {
  rank: string;
  suit: Suit;
}

const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K', 'A'];
const SUITS: Suit[] = ['s', 'h', 'd', 'c'];

export const SUIT_SYMBOL: Record<Suit, string> = { s: '♠', h: '♥', d: '♦', c: '♣' };
export const SUIT_COLOR: Record<Suit, string> = {
  s: '#16181d',
  h: '#c8102e',
  d: '#c8102e',
  c: '#16181d',
};
export const FOUR_COLOR_SUITS: Record<Suit, string> = {
  ...SUIT_COLOR,
  d: '#0758b5',
  c: '#087337',
};

export function rankLabel(rank: string): string {
  return rank === 'T' ? '10' : rank;
}

// Demo only: the real game shuffles on the server with crypto RNG.
export function shuffledDeck(): Card[] {
  const deck = RANKS.flatMap((rank) => SUITS.map((suit) => ({ rank, suit })));
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j]!, deck[i]!];
  }
  return deck;
}
