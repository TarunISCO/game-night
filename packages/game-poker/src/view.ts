import type { Card } from './cards.js';
import {
  canShowHoldemCards,
  legalHoldemActions,
  type BettingLimit,
  type BettingStreet,
  type HoldemHand,
  type HoldemLastAction,
  type LegalHoldemAction,
  type ShowdownHand,
  type StartingSeat,
} from './hand.js';
import type { PotSettlement } from './payouts.js';

export interface HoldemView {
  readonly dealerSeat: number;
  readonly limit: BettingLimit;
  readonly street: BettingStreet | 'complete';
  readonly board: readonly Card[];
  readonly players: readonly PublicPlayer[];
  readonly actingSeat: number | null;
  readonly pot: number;
  readonly yourCards: readonly [Card, Card] | null;
  readonly legalActions: readonly LegalHoldemAction[];
  readonly settlement: PotSettlement | null;
  readonly showdown: readonly ShowdownHand[];
  readonly canShowCards: boolean;
}

interface PublicPlayer extends StartingSeat {
  readonly folded: boolean;
  readonly streetCommitted: number;
  readonly lastAction: HoldemLastAction | null;
}

/** Public table data plus the requested player's private cards. Omit the seat for spectators. */
export function getHoldemView(hand: HoldemHand, seat?: number): HoldemView {
  const viewer = hand.players.find((p) => p.seat === seat);
  const complete = hand.street === 'complete';
  return {
    dealerSeat: hand.dealerSeat,
    limit: hand.limit,
    street: hand.street,
    board: hand.board,
    players: hand.players.map(({ seat, stack, folded, streetCommitted, lastAction }) => ({
      seat,
      stack,
      folded,
      streetCommitted: complete ? 0 : streetCommitted,
      lastAction: complete ? null : lastAction,
    })),
    actingSeat: complete ? null : hand.actingSeat,
    pot: complete ? 0 : hand.players.reduce((total, p) => total + p.committed, 0),
    yourCards: viewer?.holeCards ?? null,
    legalActions: viewer ? legalHoldemActions(hand, viewer.seat) : [],
    settlement: complete ? hand.settlement : null,
    showdown: complete ? hand.showdown : [],
    canShowCards: viewer ? canShowHoldemCards(hand, viewer.seat) : false,
  };
}
